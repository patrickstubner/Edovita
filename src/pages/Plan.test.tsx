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
import {
  PLAN_EXPORT_KIND,
  SHARE_IMPORT_ROUTE,
  addDaysIso,
  asRecipeId,
  encodeShareImport,
  todayIso,
} from '../domain/index.ts';
import { createMemoryStorage } from '../storage/index.ts';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

describe('Paket E10: Essensplan-Screen, PlanSheet & Datenschutz-Export/Import (Issue #35)', () => {
  it('startet als datierte Tagesliste ohne 3–7-Tage-Schalter, plant über leere Slots, tauscht und entfernt Einträge', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    const yesterday = addDaysIso(today, -1);
    window.location.hash = '#/plan';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByRole('heading', { name: 'Plan' }),
    ).toBeInTheDocument();

    expect(screen.getByTestId('plan-list')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-days-group')).toBeNull();
    expect(screen.queryByTestId('plan-days-5')).toBeNull();
    expect(screen.getByTestId(`plan-day-${yesterday}`)).toBeInTheDocument();
    expect(screen.getByTestId(`plan-day-${today}`)).toBeInTheDocument();
    expect(screen.getByTestId(`plan-day-rel-${today}`)).toHaveTextContent('Heute');
    expect(screen.getByTestId(`plan-day-rel-${yesterday}`)).toHaveTextContent(
      'Gestern',
    );
    expect(screen.getByTestId(`plan-add-${today}-dinner`)).toHaveTextContent(
      'Noch nichts geplant',
    );
    expect(screen.getByTestId('plan-make-shop-btn')).toHaveTextContent(
      'Einkaufsliste erstellen',
    );
    expect(screen.queryByTestId('plan-jump-today')).toBeNull();

    // Über «+ Rezept» in Abendessen heute ein Rezept wählen
    fireEvent.click(screen.getByTestId(`plan-add-${today}-dinner`));
    expect(screen.getByTestId('plan-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('plan-pick-oven_salmon')).toBeInTheDocument();

    // Escape schliesst das Sheet ohne Änderung
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('plan-sheet')).toBeNull();

    // Erneut öffnen, Ofen-Lachs wählen, Portionen auf 3 erhöhen und übernehmen
    fireEvent.click(screen.getByTestId(`plan-add-${today}-dinner`));
    fireEvent.click(screen.getByTestId('plan-pick-oven_salmon'));
    expect(screen.getByTestId('plan-form')).toBeInTheDocument();
    expect(screen.getByTestId('plan-portions-output')).toHaveTextContent('2');
    fireEvent.click(screen.getByTestId('plan-portions-inc'));
    expect(screen.getByTestId('plan-portions-output')).toHaveTextContent('3');
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));

    await waitFor(async () => {
      expect((await storage.plan.get()).items).toHaveLength(1);
    });

    const savedItem = (await storage.plan.get()).items[0]!;
    expect(savedItem.recipeId).toBe(asRecipeId('oven_salmon'));
    expect(savedItem.portions).toBe(3);

    // Eintrag und Tagestotal erscheinen; Abendessen zeigt keinen zweiten «+ Rezept»-Knopf
    expect(screen.getByTestId(`plan-item-${savedItem.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`plan-day-total-${today}`)).toHaveTextContent('kcal');
    expect(screen.queryByTestId(`plan-add-${today}-dinner`)).toBeNull();

    // Zwei Snacks am selben Tag sind erlaubt («+ Rezept» bleibt sichtbar)
    fireEvent.click(screen.getByTestId(`plan-add-${today}-snack`));
    fireEvent.click(screen.getByTestId('plan-pick-birchermuesli'));
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));
    await waitFor(async () => {
      expect((await storage.plan.get()).items).toHaveLength(2);
    });
    expect(screen.getByTestId(`plan-add-${today}-snack`)).toBeInTheDocument();

    // Tauschen des Abendessens auf Dal mit roten Linsen (gleiche ID wird aktualisiert)
    fireEvent.click(screen.getByTestId(`plan-swap-${savedItem.id}`));
    fireEvent.click(screen.getByTestId('plan-pick-lentil_curry'));
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));
    await waitFor(async () => {
      const updated = (await storage.plan.get()).items.find(
        (it) => it.id === savedItem.id,
      );
      expect(updated?.recipeId).toBe(asRecipeId('lentil_curry'));
    });

    // Einkaufsliste erstellen -> füllt Liste, wechselt auf #/einkauf und zeigt #shopSub + Toast
    fireEvent.click(screen.getByTestId('plan-make-shop-btn'));
    expect(
      await screen.findByRole('heading', { name: 'Einkaufsliste' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('shop-sub')).toHaveTextContent(
      'Aus dem Plan für 1 Tag erstellt',
    );
    expect(await screen.findByTestId('toast')).toHaveTextContent(
      'Einkaufsliste aktualisiert',
    );
    const createdShop = await storage.shopping.list();
    expect(createdShop.some((it) => it.food === 'red_lentils')).toBe(true);

    // Zurück auf #/plan -> Entfernen des Abendessens aktualisiert auch die Einkaufsliste sofort
    fireEvent.click(screen.getByTestId('tab-plan'));
    expect(
      await screen.findByRole('heading', { name: 'Plan' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`plan-remove-${savedItem.id}`));
    await waitFor(() => {
      expect(screen.queryByTestId(`plan-item-${savedItem.id}`)).toBeNull();
      expect(screen.getByTestId(`plan-add-${today}-dinner`)).toBeInTheDocument();
    });
    await waitFor(async () => {
      const afterRemove = await storage.shopping.list();
      expect(afterRemove.some((it) => it.food === 'red_lentils')).toBe(false);
    });
  });

  it('übernimmt aus der Rezept-Detailseite in den Plan und öffnet das Rezept per Titelklick wieder', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    const tomorrow = addDaysIso(today, 1);
    window.location.hash = '#/rezept/oven_salmon';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    const addBtn = await screen.findByTestId('add-to-plan-btn');
    fireEvent.click(addBtn);

    expect(screen.getByTestId('plan-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('plan-slot-opt-dinner')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Auf Morgen und 4 Portionen stellen
    fireEvent.click(screen.getByTestId(`plan-day-opt-${tomorrow}`));
    fireEvent.click(screen.getByTestId('plan-portions-inc'));
    fireEvent.click(screen.getByTestId('plan-portions-inc'));
    expect(screen.getByTestId('plan-portions-output')).toHaveTextContent('4');

    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));

    // Navigiert zu #/plan und zeigt Toast + Eintrag
    expect(
      await screen.findByRole('heading', { name: 'Plan' }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId('toast')).toHaveTextContent('Ofenlachs');
    expect(screen.getByTestId('toast')).toHaveTextContent('Abendessen');

    const saved = (await storage.plan.get()).items[0]!;
    expect(saved.date).toBe(tomorrow);
    expect(saved.slot).toBe('dinner');
    expect(saved.portions).toBe(4);

    // Klick auf Titel öffnet das Rezept wieder
    fireEvent.click(screen.getByTestId(`plan-open-${saved.id}`));
    expect(
      await screen.findByRole('heading', { level: 1, name: /Ofenlachs/ }),
    ).toBeInTheDocument();
  });

  it('Datenschutz-Seite: Export ohne Körperdaten, Ungültig-Ablehnung, Import-Vorschau mit Abbrechen und Übernahme', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    await storage.plan.set({
      days: 4,
      items: [
        {
          id: 'pinit01',
          date: today,
          slot: 'breakfast',
          recipeId: asRecipeId('birchermuesli'),
          portions: 2,
        },
      ],
    });

    // Blob-URL-Helfer in jsdom stubben
    let exportedBlob: Blob | null = null;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      if (blob instanceof Blob) {
        exportedBlob = blob;
      }
      return 'blob:edovita-test';
    };
    URL.revokeObjectURL = () => {};

    try {
      window.location.hash = '#/profil';
      render(<App navigatorLanguages={['de-CH']} storage={storage} />);

      fireEvent.click(await screen.findByTestId('profil-datenschutz-btn'));
      expect(
        await screen.findByRole('heading', { name: 'Datenschutz' }),
      ).toBeInTheDocument();

      // Export auslösen
      fireEvent.click(screen.getByTestId('data-export-btn'));
      expect(await screen.findByTestId('toast')).toHaveTextContent(
        'Datei gespeichert',
      );
      expect(exportedBlob).not.toBeNull();
      const exportedText = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('read failed'));
        reader.readAsText(exportedBlob!);
      });
      const exportedJson = JSON.parse(exportedText) as Record<string, unknown>;
      expect(exportedJson.v).toBe(1);
      expect(exportedJson.kind).toBe(PLAN_EXPORT_KIND);
      expect('settings' in exportedJson).toBe(false);
      expect('profile' in exportedJson).toBe(false);

      // Ungültige Datei -> Fehler-Toast, Bestand bleibt unverändert
      const fileInput = screen.getByTestId('data-import-file') as HTMLInputElement;
      const badFile = new File(['{ungültig'], 'bad.json', {
        type: 'application/json',
      });
      fireEvent.change(fileInput, { target: { files: [badFile] } });
      await waitFor(() => {
        expect(screen.getByTestId('toast')).toHaveTextContent(
          'Datei ungültig, nichts geändert',
        );
      });
      expect((await storage.plan.get()).days).toBe(4);

      // Gültige Datei -> Bestätigungs-Sheet mit Vorschau -> Abbrechen ändert nichts
      const validPayload = JSON.stringify({
        v: 1,
        kind: PLAN_EXPORT_KIND,
        plan: {
          days: 6,
          items: [
            {
              id: 'pimp001',
              date: today,
              slot: 'dinner',
              recipeId: 'oven_salmon',
              portions: 3,
            },
          ],
        },
        shopItems: [],
        shopStatus: {},
      });
      const validFile = new File([validPayload], 'edovita-plan-einkauf.json', {
        type: 'application/json',
      });
      fireEvent.change(fileInput, { target: { files: [validFile] } });

      expect(await screen.findByTestId('data-import-sheet')).toBeInTheDocument();
      expect(screen.getByTestId('data-import-preview-plan')).toHaveTextContent(
        'Plan: 1 Einträge, 6 Tage',
      );
      fireEvent.click(screen.getByTestId('data-import-cancel'));
      expect(screen.queryByTestId('data-import-sheet')).toBeNull();
      expect((await storage.plan.get()).days).toBe(4);

      // Erneut laden -> Übernehmen speichert den neuen Plan
      fireEvent.change(fileInput, { target: { files: [validFile] } });
      expect(await screen.findByTestId('data-import-sheet')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('data-import-apply'));

      await waitFor(async () => {
        const nextPlan = await storage.plan.get();
        expect(nextPlan.days).toBe(6);
        expect(nextPlan.items).toHaveLength(1);
        expect(nextPlan.items[0]?.recipeId).toBe(asRecipeId('oven_salmon'));
      });
      await waitFor(() => {
        expect(screen.getByTestId('toast')).toHaveTextContent(
          'Daten übernommen',
        );
      });
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('E12: PlanSheet (Modus pick) filtert 200 Rezepte per Titelsuche (Treffer, leere Suche, kein Treffer)', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    window.location.hash = '#/plan';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByRole('heading', { name: 'Plan' }),
    ).toBeInTheDocument();

    // «+ Rezept» im Snack-Slot zeigt alle 200 Rezepte
    fireEvent.click(screen.getByTestId(`plan-add-${today}-snack`));
    const searchInput = screen.getByTestId('plan-pick-search');
    const pickList = screen.getByTestId('plan-pick-list');
    expect(within(pickList).getAllByRole('button')).toHaveLength(200);

    // Gross-/Kleinschreibung und Leerzeichen ignorieren -> Treffer Skyr-Bowl
    fireEvent.change(searchInput, { target: { value: '  skyr-bowl  ' } });
    expect(screen.getByTestId('plan-pick-skyr_berry_bowl')).toBeInTheDocument();
    expect(within(pickList).getAllByRole('button').length).toBeLessThan(10);

    // Kein Treffer -> kurzer Leer-Hinweis (plan.pick.empty)
    fireEvent.change(searchInput, { target: { value: 'xyz_nicht_vorhanden_999' } });
    expect(screen.getByTestId('plan-pick-empty')).toHaveTextContent(
      'Keine passenden Rezepte gefunden.',
    );
    expect(within(pickList).queryAllByRole('button')).toHaveLength(0);

    // Leere Eingabe stellt vollständige Liste wieder her
    fireEvent.change(searchInput, { target: { value: '' } });
    expect(within(pickList).getAllByRole('button')).toHaveLength(200);

    // Gefiltertes Rezept auswählen -> wechselt sauber in Modus form
    fireEvent.change(searchInput, { target: { value: 'skyr-bowl' } });
    fireEvent.click(screen.getByTestId('plan-pick-skyr_berry_bowl'));
    expect(screen.getByTestId('plan-form')).toBeInTheDocument();
  });

  it('keeps a dated meal 30 days ahead after reload and shows a confirmed shared day as view only', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    const later = addDaysIso(today, 30);
    await storage.plan.set({
      days: 5,
      items: [
        {
          id: 'pfuture1',
          date: later,
          slot: 'dinner',
          recipeId: asRecipeId('oven_salmon'),
          portions: 2,
        },
      ],
    });
    await storage.shareHistory.replace({
      from: '',
      labels: [],
      hist: [],
      rx: [
        {
          sid: 'sreceive01',
          rev: 1,
          kind: 'day',
          from: 'Kitchen',
          meals: [
            {
              date: today,
              slot: 'lunch',
              recipeId: 'pho',
              portions: 2,
            },
          ],
        },
      ],
    });

    window.location.hash = '#/plan';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(
      await screen.findByRole('heading', { name: 'Plan' }),
    ).toBeInTheDocument();

    const saved = await storage.plan.get();
    expect(saved.items).toHaveLength(1);
    expect(saved.items[0]?.date).toBe(later);

    expect(screen.getByTestId(`plan-shared-${today}`)).toHaveTextContent(
      'Von Kitchen · Nur Ansicht',
    );
    expect(screen.getByTestId(`plan-shared-${today}`)).toHaveTextContent('Pho');
    expect(screen.queryByTestId('plan-jump-today')).toBeNull();
  });

  it('offers lunch and dinner recipes in both lunch and dinner slot pickers (#140)', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    window.location.hash = '#/plan';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(
      await screen.findByRole('heading', { name: 'Plan' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId(`plan-add-${today}-lunch`));
    const lunchList = screen.getByTestId('plan-pick-list');
    expect(screen.getByTestId('plan-pick-hummus_wrap')).toBeInTheDocument();
    expect(screen.getByTestId('plan-pick-oven_salmon')).toBeInTheDocument();
    expect(screen.getByTestId('plan-pick-apple_skyr_pb_dip')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-pick-birchermuesli')).toBeNull();
    expect(within(lunchList).getAllByRole('button')).toHaveLength(155);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('plan-sheet')).toBeNull();

    fireEvent.click(screen.getByTestId(`plan-add-${today}-dinner`));
    const dinnerList = screen.getByTestId('plan-pick-list');
    expect(screen.getByTestId('plan-pick-oven_salmon')).toBeInTheDocument();
    expect(screen.getByTestId('plan-pick-hummus_wrap')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-pick-birchermuesli')).toBeNull();
    expect(within(dinnerList).getAllByRole('button')).toHaveLength(155);

    fireEvent.keyDown(window, { key: 'Escape' });

    fireEvent.click(screen.getByTestId(`plan-add-${today}-breakfast`));
    const breakfastList = screen.getByTestId('plan-pick-list');
    expect(screen.getByTestId('plan-pick-birchermuesli')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-pick-oven_salmon')).toBeNull();
    expect(screen.queryByTestId('plan-pick-hummus_wrap')).toBeNull();
    expect(within(breakfastList).getAllByRole('button')).toHaveLength(80);
  });

  it('takes over shared meals one by one, asks on a filled slot, and keeps remaining shared rows', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    await storage.plan.set({
      days: 5,
      items: [
        {
          id: 'pownlunch1',
          date: today,
          slot: 'lunch',
          recipeId: asRecipeId('hummus_wrap'),
          portions: 2,
        },
      ],
    });
    const encoded = encodeShareImport({
      v: 1,
      kind: 'day',
      sid: 'sdaytake01',
      rev: 1,
      from: 'Kitchen',
      date: today,
      items: [
        { s: 'lunch', r: 'pho', p: 2 },
        { s: 'dinner', r: 'oven_salmon', p: 2 },
      ],
    });
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    await storage.receivedShares.accept(
      encoded.value.fragment.slice(SHARE_IMPORT_ROUTE.length),
      Date.now(),
    );

    window.location.hash = '#/plan';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(
      await screen.findByRole('heading', { name: 'Plan' }),
    ).toBeInTheDocument();

    expect(screen.getByTestId(`plan-shared-${today}`)).toHaveTextContent(
      'Von Kitchen · Nur Ansicht',
    );
    expect(screen.queryByRole('button', { name: /ganzen Plan|alles übernehmen/i })).toBeNull();
    expect(
      screen.getByTestId(`plan-take-${today}-lunch-pho`),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId(`plan-take-${today}-dinner-oven_salmon`),
    ).toBeInTheDocument();
    expect(screen.getByTestId(`plan-yours-${today}-lunch`)).toHaveTextContent(
      'Deins:',
    );

    fireEvent.click(screen.getByTestId(`plan-take-${today}-lunch-pho`));
    expect(screen.getByTestId('slot-conflict-dialog')).toHaveTextContent(
      'Platz bereits belegt',
    );
    fireEvent.click(screen.getByTestId('slot-conflict-keep'));
    await waitFor(async () => {
      const kept = await storage.plan.get();
      expect(kept.items).toHaveLength(1);
      expect(kept.items[0]?.recipeId).toBe('hummus_wrap');
    });
    expect((await storage.receivedShares.get()).entries).toHaveLength(1);
    expect((await storage.shareHistory.get()).rx).toEqual([]);

    fireEvent.click(screen.getByTestId(`plan-take-${today}-lunch-pho`));
    fireEvent.click(screen.getByTestId('slot-conflict-overwrite'));
    await waitFor(async () => {
      const overwritten = await storage.plan.get();
      expect(
        overwritten.items.some(
          (item) => item.slot === 'lunch' && item.recipeId === 'pho',
        ),
      ).toBe(true);
    });
    expect(await screen.findByTestId('toast')).toHaveTextContent('Pho');
    expect(
      await screen.findByTestId(`plan-taken-${today}-lunch-pho`),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId(`plan-take-${today}-dinner-oven_salmon`),
    ).toBeInTheDocument();
    expect(screen.getByTestId(`plan-shared-${today}`)).toHaveTextContent(
      'Von Kitchen · Nur Ansicht',
    );
    expect((await storage.receivedShares.get()).entries[0]?.value.kind).toBe(
      'day',
    );
    expect((await storage.shareHistory.get()).rx).toEqual([]);
  });
});
