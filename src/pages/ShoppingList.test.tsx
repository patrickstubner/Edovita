import { afterEach, describe, expect, it } from '@rstest/core';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from '../app/App.tsx';
import { getRecipe } from '../catalog/index.ts';
import {
  SHARE_IMPORT_ROUTE,
  encodeShareImport,
  encodeShopImport,
  type SharePayload,
} from '../domain/index.ts';
import { addRecipe } from '../shopping/index.ts';
import { createMemoryStorage } from '../storage/index.ts';
import { resetPendingShareHash } from './ShareReceivePage.tsx';

function toBase64Url(str: string): string {
  return Buffer.from(str, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

afterEach(() => {
  cleanup();
  resetPendingShareHash();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

describe('Paket E5 + E5b: Einkaufsliste v5.9 (ⓘ-Sheet, «Hab ich»-Sheet, Teilmenge, Hausmarken, Teilen & QR-Import)', () => {
  it('zeigt keine Rezept-Chips, bietet ⓘ-Herkunfts-Sheet (ohne Abhaken, mit Summe & Fokus-Rückkehr), «Hab ich»-Sheet mit Teilmenge und Katalog-Suche', async () => {
    const storage = createMemoryStorage();
    const salmon = getRecipe('oven_salmon')!;
    const lentil = getRecipe('lentil_curry')!;
    const combined = addRecipe(addRecipe([], salmon, 2), lentil, 2);
    await storage.shopping.replaceAll(combined);
    window.location.hash = '#/einkauf';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByRole('heading', { name: 'Einkaufsliste' }),
    ).toBeInTheDocument();

    // 1) Keine Rezept-Chips mehr in der Einkaufsliste (v5.9)
    expect(screen.queryByTestId('shop-recipe-chips')).toBeNull();

    // Artikel in Gruppen: Kartoffeln, Broccoli, Knoblauch (4 Stk. aus 2 Rezepten)
    const vegGroup = await screen.findByTestId('shop-group-veg');
    expect(vegGroup).toHaveTextContent('Kartoffeln');
    expect(vegGroup).toHaveTextContent('500 g');
    expect(vegGroup).toHaveTextContent('4 Stk.');

    // 2) ⓘ-Knopf auf Knoblauch: löst KEIN Abhaken aus, zeigt beide Gerichte + Summe, Escape gibt Fokus zurück
    const garlicSrcBtn = screen.getByTestId('shop-src-garlic__pc');
    const garlicToggleBtn = screen.getByTestId('shop-toggle-garlic__pc');
    expect(garlicToggleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(garlicSrcBtn).toHaveAttribute('aria-haspopup', 'dialog');
    expect(garlicSrcBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(garlicSrcBtn);
    expect(garlicToggleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(garlicSrcBtn).toHaveAttribute('aria-expanded', 'true');

    const srcSheet = await screen.findByTestId('shop-src-sheet');
    expect(srcSheet).toHaveAttribute('role', 'dialog');
    expect(srcSheet).toHaveAttribute('aria-modal', 'true');
    expect(within(srcSheet).getByRole('heading', { name: /Knoblauch/ })).toBeInTheDocument();
    const srcItems = srcSheet.querySelectorAll('.edo-shop-src-item');
    expect(srcItems).toHaveLength(2);
    expect(srcItems[0]).toHaveTextContent('Ofenlachs mit Broccoli und Kartoffeln');
    expect(srcItems[0]).toHaveTextContent('2 Stk.');
    expect(srcItems[1]).toHaveTextContent('Linsen-Curry mit Kokosmilch und Spinat');
    expect(srcItems[1]).toHaveTextContent('2 Stk.');
    expect(screen.getByTestId('shop-src-sum')).toHaveTextContent('Summe: 4 Stk.');

    // Escape schliesst Sheet und gibt Fokus ans ⓘ zurück
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('shop-src-sheet')).toBeNull();
    expect(document.activeElement).toBe(garlicSrcBtn);

    // 3) Antippen -> liegt im Korb; im Korb gibt es KEINEN «Hab ich»-Knopf
    fireEvent.click(screen.getByTestId('shop-toggle-potato__g'));
    const cartSec = await screen.findByTestId('shop-section-cart');
    expect(within(cartSec).getByTestId('shop-row-potato__g')).toHaveAttribute(
      'data-state',
      'cart',
    );
    expect(screen.queryByTestId('shop-have-potato__g')).toBeNull();

    // 4) «Hab ich» auf Broccoli (400 g) öffnet Sheet mit vorausgewähltem «Alles vorhanden»
    const brocHaveBtn = screen.getByTestId('shop-have-broccoli__g');
    fireEvent.click(brocHaveBtn);
    const haveSheet = await screen.findByTestId('shop-have-sheet');
    expect(haveSheet).toHaveAttribute('role', 'dialog');
    expect(screen.getByTestId('shop-have-all')).toHaveAttribute('aria-checked', 'true');

    // Verwerfen mit Escape ändert nichts
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('shop-have-sheet')).toBeNull();
    expect(screen.getByTestId('shop-row-broccoli__g')).toHaveAttribute('data-state', 'open');
    expect(document.activeElement).toBe(brocHaveBtn);

    // Erneut öffnen -> Teilmenge 150 g per Schieber einstellen -> «Übernehmen»
    fireEvent.click(brocHaveBtn);
    await screen.findByTestId('shop-have-sheet');
    fireEvent.change(screen.getByTestId('shop-have-range'), {
      target: { value: '150' },
    });
    expect(screen.getByTestId('shop-have-all')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('shop-have-out')).toHaveTextContent('150 g');
    fireEvent.click(screen.getByTestId('shop-have-apply'));

    // Teilmenge bleibt offen: Kaufmenge 250 g, Bedarf 400 g durchgestrichen, Screenreader-Label, oranger «Teilweise»-Knopf
    await waitFor(() => {
      const brocRow = screen.getByTestId('shop-row-broccoli__g');
      expect(brocRow).toHaveAttribute('data-state', 'open');
      expect(brocRow).toHaveAttribute('data-partial', 'true');
    });
    const brocQty = screen.getByTestId('shop-qty-broccoli__g');
    expect(brocQty).toHaveAttribute('aria-label', 'kaufen 250 g von 400 g');
    expect(brocQty).toHaveTextContent('250 g');
    expect(brocQty).toHaveTextContent('400 g');
    expect(
      screen.getByTestId('shop-toggle-broccoli__g').getAttribute('aria-label'),
    ).toContain('kaufen 250 g von 400 g');
    const partialBtn = screen.getByTestId('shop-have-broccoli__g');
    expect(partialBtn).toHaveTextContent('Teilweise');
    expect(partialBtn).toHaveClass('edo-havebtn-partial');

    // «Teilweise» erneut öffnen -> «Alles vorhanden» aktivieren -> «Übernehmen» -> «Schon zu Hause»
    fireEvent.click(partialBtn);
    await screen.findByTestId('shop-have-sheet');
    fireEvent.click(screen.getByTestId('shop-have-all'));
    expect(screen.getByTestId('shop-have-all')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('shop-have-apply'));

    const homeSec = await screen.findByTestId('shop-section-home');
    expect(within(homeSec).getByTestId('shop-row-broccoli__g')).toHaveAttribute(
      'data-state',
      'home',
    );

    // «Doch kaufen» in «Schon zu Hause» öffnet dasselbe Sheet -> «Zurücksetzen» holt Artikel zurück in die offene Liste
    const homeHaveBtn = within(homeSec).getByTestId('shop-have-broccoli__g');
    expect(homeHaveBtn).toHaveTextContent('Doch kaufen');
    fireEvent.click(homeHaveBtn);
    await screen.findByTestId('shop-have-sheet');
    fireEvent.click(screen.getByTestId('shop-have-reset'));

    await waitFor(() => {
      expect(screen.getByTestId('shop-row-broccoli__g')).toHaveAttribute(
        'data-state',
        'open',
      );
      expect(screen.getByTestId('shop-have-broccoli__g')).toHaveTextContent('Hab ich');
    });

    // 5) Katalog-Suche (bewusste Ergänzung): Haferflocken manuell hinzufügen -> KEIN ⓘ-Knopf, aber «Hab ich» mit Teilmenge
    fireEvent.change(screen.getByTestId('catalog-search-input'), {
      target: { value: 'Hafer' },
    });
    fireEvent.click(await screen.findByTestId('catalog-add-oats'));
    const oatsRow = await screen.findByTestId('shop-row-oats__g');
    expect(oatsRow).toHaveTextContent('Haferflocken');
    expect(screen.queryByTestId('shop-src-oats__g')).toBeNull();

    fireEvent.click(screen.getByTestId('shop-have-oats__g'));
    await screen.findByTestId('shop-have-sheet');
    fireEvent.change(screen.getByTestId('shop-have-range'), {
      target: { value: '100' },
    });
    fireEvent.click(screen.getByTestId('shop-have-apply'));
    await waitFor(() => {
      expect(screen.getByTestId('shop-have-oats__g')).toHaveTextContent('Teilweise');
      expect(screen.getByTestId('shop-qty-oats__g')).toHaveAttribute(
        'aria-label',
        'kaufen 100 g von 200 g',
      );
    });

    // 6) Hausmarken-Info-Dialog oben
    fireEvent.click(screen.getByTestId('brands-info-btn'));
    const brandsSheet = await screen.findByTestId('brands-sheet');
    expect(brandsSheet).toHaveTextContent('Migros');
    expect(brandsSheet).toHaveTextContent('Coop');
    fireEvent.click(screen.getByTestId('brands-sheet-close'));
    expect(screen.queryByTestId('brands-sheet')).toBeNull();

    // 7) QR-Einkaufsliste-Dialog mit lokalem React-SVG (kein innerHTML)
    fireEvent.click(screen.getByTestId('shop-qr-btn'));
    const qrSheet = await screen.findByTestId('qr-sheet');
    const qrSvg = qrSheet.querySelector('svg.edo-qr-svg');
    expect(qrSvg).not.toBeNull();
    expect(qrSvg?.querySelector('path')?.getAttribute('d')).toContain('M');
    fireEvent.click(screen.getByTestId('qr-sheet-close'));
    expect(screen.queryByTestId('qr-sheet')).toBeNull();
  });

  it('J7: lehnt bösartige QR-Fragmente (41 Items, <script>, ungültiger st) ab und zeigt Bestätigungsdialog für gültiges Fragment', async () => {
    const storage = createMemoryStorage();

    // 1) Bösartiges Fragment mit <script> im Namen -> abgelehnt, nichts übernommen
    const xssFrag = `#/einkauf#import=${toBase64Url(
      JSON.stringify({
        v: 1,
        items: [{ id: 'milk', n: '<script>alert(1)</script>', st: 'open' }],
      }),
    )}`;
    window.location.hash = xssFrag;

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    const errBanner = await screen.findByTestId('qr-import-error');
    expect(errBanner).toHaveTextContent('name');
    expect(screen.queryByTestId('qr-import-dialog')).toBeNull();
    expect(await storage.shopping.list()).toHaveLength(0);

    cleanup();

    // 2) Gültiges Fragment -> zeigt Bestätigungsdialog mit Vorschau; Übernehmen fügt Artikel hinzu
    const validFrag = encodeShopImport([
      { id: 'broccoli', name: 'Broccoli', st: 'open', amount: 300, unit: 'g' },
      { id: 'apple', name: 'Äpfel', st: 'home' },
    ]);
    window.location.hash = validFrag;

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    const dialog = await screen.findByTestId('qr-import-dialog');
    expect(dialog).toHaveTextContent('2 Artikel übernehmen?');
    expect(screen.getByTestId('qr-import-preview')).toHaveTextContent(
      'Broccoli',
    );
    expect(screen.getByTestId('qr-import-preview')).toHaveTextContent('Äpfel');

    // Noch NICHT übernommen vor Klick
    expect(await storage.shopping.list()).toHaveLength(0);

    // Bestätigen («Ergänzen»)
    fireEvent.click(screen.getByTestId('qr-import-merge'));
    expect(await screen.findByTestId('shop-row-broccoli__g')).toBeInTheDocument();
    expect(await screen.findByTestId('shop-section-home')).toHaveTextContent(
      'Äpfel',
    );
    expect(await storage.shopping.list()).toHaveLength(2);
  });

  it('shares a #/geteilt list link and keeps qtyHave and health data out of the payload', async () => {
    const storage = createMemoryStorage();
    const salmon = getRecipe('oven_salmon')!;
    const initial = addRecipe([], salmon, 2).map((it) =>
      it.id === 'potato__g' ? { ...it, qtyHave: 200 } : it,
    );
    await storage.shopping.replaceAll(initial);
    window.location.hash = '#/einkauf';

    const sharedPayloads: ShareData[] = [];
    const originalShare = navigator.share;
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        sharedPayloads.push(data);
      },
    });

    try {
      render(<App navigatorLanguages={['de-CH']} storage={storage} />);
      expect(await screen.findByTestId('shop-group-veg')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('shop-share-btn'));
      const sheet = await screen.findByTestId('share-sheet');
      fireEvent.change(screen.getByTestId('share-label'), { target: { value: 'Kitchen' } });
      fireEvent.click(screen.getByTestId('share-submit'));
      await waitFor(() => {
        expect(sheet.getAttribute('data-share-url') ?? '').toContain('#/geteilt#import=');
      });
      const url = sheet.getAttribute('data-share-url') ?? '';
      const body = url.slice(url.indexOf(SHARE_IMPORT_ROUTE) + SHARE_IMPORT_ROUTE.length);
      const padded = body.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (body.length % 4)) % 4);
      const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as SharePayload;
      expect(payload.kind).toBe('list');
      if (payload.kind === 'list') {
        expect(payload.items.every((item) => Object.keys(item).sort().join() === 'a,i,u')).toBe(
          true,
        );
        expect(payload.items.some((item) => item.i === 'potato' && item.u === 'g')).toBe(true);
      }
      fireEvent.click(screen.getByTestId('share-system'));
      await waitFor(() => {
        expect(sharedPayloads).toHaveLength(1);
      });
      const text = sharedPayloads[0]?.text ?? '';
      expect(text).toContain('Kartoffeln');
      expect(text).toContain('#/geteilt#import=');
      expect(text).not.toContain('qtyHave');
      expect(text).not.toMatch(/BMI|kcal|Gewicht|Geburtsdatum|Profil/i);
    } finally {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: originalShare,
      });
    }
  });

  it('E11: zeigt zweisprachigen Plan-Untertitel #shopSub, Plan-Slot im ⓘ-Sheet und verwirft unbekannte QR-Import-IDs', async () => {
    const storage = createMemoryStorage();
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const salmon = getRecipe('oven_salmon')!;
    await storage.plan.set({
      days: 5,
      items: [
        {
          id: 'p1',
          date: iso,
          slot: 'dinner',
          recipeId: salmon.id,
          portions: 2,
        },
      ],
    });
    const planItems = addRecipe([], salmon, 2).map((it) => ({
      ...it,
      qtyPlan: it.amount ?? 0,
      qtyExtra: 0,
      recipesPlan: [salmon.id],
      recipesExtra: [],
    }));
    await storage.shopping.replaceAll(planItems);
    await storage.settings.set({
      uiLang: 'de',
      secondLang: 'pt',
      theme: 'light',
      sound: true,
      hymn: 'H1',
    });

    // 1) Zweisprachiger Plan-Untertitel #shopSub (DE + PT) und ⓘ-Sheet mit Plan-Slot
    window.location.hash = '#/einkauf';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    const shopSub = await screen.findByTestId('shop-sub');
    expect(shopSub).toHaveTextContent('Aus dem Plan für 1 Tag erstellt');
    expect(shopSub).toHaveTextContent('Criada a partir do plano de 1 dia');

    fireEvent.click(screen.getByTestId('shop-src-potato__g'));
    const sheet = await screen.findByTestId('shop-src-sheet');
    expect(sheet).toHaveTextContent('Abend · 500 g');
    expect(sheet).toHaveTextContent('Summe: 500 g');
    expect(sheet).toHaveTextContent('Total: 500 g');

    cleanup();

    // 2) Unbekannte QR-IDs werden über resolveQrImportItems verworfen und nicht im Dialog gezeigt
    const unknownOnlyFrag = encodeShopImport([
      { id: 'unbekannt_123', name: 'Geisterartikel', st: 'open' },
    ]);
    window.location.hash = unknownOnlyFrag;
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('qr-import-error')).toBeInTheDocument();
    expect(screen.queryByTestId('qr-import-dialog')).toBeNull();
  });
});

describe('list share take-over and remove confirm', () => {
  function fragmentOf(payload: SharePayload): string {
    const encoded = encodeShareImport(payload);
    if (!encoded.ok) {
      throw new Error(encoded.error);
    }
    return encoded.value.fragment;
  }

  it('asks keep or add before writing a matching line, and remove stays device-only', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set({
      id: 'primary',
      name: 'User',
      birthDate: '1988-03-10',
      sexForCalc: 'm',
      heightCm: 180,
      currentWeightKg: 85,
      targetWeightKg: 75,
      goal: 'lose',
      pace: 'sustainable',
      proteinTargetG: 110,
      onboardingComplete: true,
    });
    await storage.shopping.replaceAll([
      {
        id: 'eggs__pc',
        food: 'eggs' as never,
        amount: 4,
        unit: 'pc',
        qtyPlan: 0,
        qtyExtra: 4,
        state: 'open',
        fromRecipes: [],
        addedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);
    window.location.hash = fragmentOf({
      v: 1,
      kind: 'list',
      sid: 'slisttake1',
      rev: 1,
      from: 'Kitchen',
      items: [
        { i: 'eggs', a: 4, u: 'pc' },
        { i: 'salmon', a: 150, u: 'g' },
      ],
    });
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(await screen.findByTestId('received-share-card')).toHaveTextContent(
      'Geteilte Einkaufsliste',
    );
    expect(await storage.shopping.list()).toHaveLength(1);

    fireEvent.click(screen.getByTestId('received-take-slisttake1'));
    const dialog = await screen.findByTestId('list-qty-dialog');
    expect(dialog).toHaveTextContent('In die Einkaufsliste übernehmen?');
    expect(await storage.shopping.list()).toHaveLength(1);
    fireEvent.click(screen.getByTestId('list-qty-add-eggs|pc'));
    fireEvent.click(screen.getByTestId('list-qty-confirm'));
    await waitFor(async () => {
      const rows = await storage.shopping.list();
      expect(rows.find((row) => row.food === 'eggs')?.amount).toBe(8);
      expect(rows.find((row) => row.food === 'salmon')?.amount).toBe(150);
    });

    fireEvent.click(screen.getByTestId('received-remove-slisttake1'));
    expect(await screen.findByTestId('remove-share-dialog')).toHaveTextContent(
      'Wirklich entfernen?',
    );
    fireEvent.click(screen.getByTestId('remove-share-cancel'));
    expect(screen.queryByTestId('remove-share-dialog')).toBeNull();
    expect(screen.getByTestId('received-share-card')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('received-remove-slisttake1'));
    fireEvent.click(screen.getByTestId('remove-share-confirm'));
    await waitFor(() => {
      expect(screen.queryByTestId('received-share-card')).toBeNull();
    });
    const kept = await storage.shopping.list();
    expect(kept.find((row) => row.food === 'eggs')?.amount).toBe(8);
    expect(kept.find((row) => row.food === 'salmon')?.amount).toBe(150);
  });
});
