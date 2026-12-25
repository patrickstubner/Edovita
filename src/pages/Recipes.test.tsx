import { afterEach, describe, expect, it } from '@rstest/core';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import { App } from '../app/App.tsx';
import { I18nContext } from '../app/I18nProvider.tsx';
import { PlanProvider } from '../app/PlanProvider.tsx';
import { RatingsProvider } from '../app/RatingsProvider.tsx';
import { SecondLangProvider } from '../app/SecondLangProvider.tsx';
import { ShareHistoryProvider } from '../app/ShareHistoryProvider.tsx';
import { ShoppingProvider } from '../app/ShoppingProvider.tsx';
import { getRecipe } from '../catalog/index.ts';
import { resetRecipeFilterSession } from '../hooks/useRecipeFilters.ts';
import {
  NutritionPanel,
  RecipeCard,
  RecipeHeader,
} from '../components/index.ts';
import {
  asRecipeId,
  isSafeHttpsUrl,
  sanitizeExternalHttpsUrl,
  todayIso,
  type LanguagesRegistry,
} from '../domain/index.ts';
import {
  LANGUAGES_REGISTRY,
  createI18nInstance,
  fmtAmount,
  fmtNumber,
} from '../i18n/index.ts';
import { nutrientsForServings, scaleIngredients } from '../nutrition/index.ts';
import { createMemoryStorage } from '../storage/index.ts';
import { RecipeDetailPage } from './RecipeDetailPage.tsx';

afterEach(() => {
  cleanup();
  resetRecipeFilterSession();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

describe('Paket E4: Rezeptliste, Rezept-Detailseite & F3b (Issue #10)', () => {
  it('zeigt alle Rezepte, filtert nach Mahlzeit und Eigenschaften und speichert Sterne/Merken persistent', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezepte';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeInTheDocument();

    const list = screen.getByTestId('recipe-list');
    expect(list.querySelectorAll('article')).toHaveLength(200);

    const openFilters = () => {
      fireEvent.click(screen.getByTestId('recipe-filters-open'));
    };
    const applyFilters = () => {
      fireEvent.click(screen.getByTestId('recipe-filter-apply'));
    };

    // Mahlzeit-Filter: Frühstück -> mehrere Rezepte inkl. Birchermüesli
    openFilters();
    fireEvent.click(screen.getByTestId('filter-meal-breakfast'));
    applyFilters();
    const breakfastArticles = list.querySelectorAll('article');
    expect(breakfastArticles.length).toBeGreaterThan(10);
    expect(breakfastArticles.length).toBeLessThan(200);
    expect(
      screen.getByTestId('recipe-card-birchermuesli'),
    ).toBeInTheDocument();

    // Mahlzeit-Filter: Zwischenmahlzeit -> enthält Snacks
    openFilters();
    fireEvent.click(screen.getByTestId('filter-meal-breakfast'));
    fireEvent.click(screen.getByTestId('filter-meal-snack'));
    applyFilters();
    expect(list.querySelectorAll('article').length).toBeGreaterThan(5);

    // Zurücksetzen + «bis 15 Min.» -> enthält Birchermüesli
    openFilters();
    fireEvent.click(screen.getByRole('button', { name: 'Zurücksetzen' }));
    fireEvent.click(screen.getByTestId('filter-time-15'));
    applyFilters();
    expect(list.querySelectorAll('article').length).toBeGreaterThan(10);
    expect(
      screen.getByTestId('recipe-card-birchermuesli'),
    ).toBeInTheDocument();

    // Merken & 5 Sterne auf Birchermüesli -> persistent im RatingsRepository
    const card = screen.getByTestId('recipe-card-birchermuesli');
    fireEvent.click(within(card).getByRole('button', { name: 'Merken' }));
    fireEvent.click(
      within(card).getByRole('button', { name: 'Mit 5 von 5 Sternen bewerten' }),
    );

    expect(await screen.findByTestId('toast')).toBeInTheDocument();
    expect(await storage.ratings.isSaved('birchermuesli')).toBe(true);
    expect(await storage.ratings.getRating('birchermuesli')).toBe(5);

    // Filter «bis 15 Min.» aus, «Gemerkt» an -> genau Birchermüesli bleibt
    openFilters();
    fireEvent.click(screen.getByTestId('filter-time-15'));
    fireEvent.click(screen.getByTestId('filter-prop-saved'));
    applyFilters();
    expect(list.querySelectorAll('article')).toHaveLength(1);

    // «Gemerkt» aus, «Fleisch» und «Pilze» (ohne) blenden betroffene Rezepte aus
    openFilters();
    fireEvent.click(screen.getByTestId('filter-prop-saved'));
    applyFilters();
    expect(screen.getByTestId('recipe-card-thai_curry')).toBeInTheDocument();
    expect(screen.getByTestId('recipe-card-pho')).toBeInTheDocument();
    expect(screen.getByTestId('recipe-card-mushroom_polenta')).toBeInTheDocument();

    openFilters();
    fireEvent.click(screen.getByTestId('filter-item-meat'));
    fireEvent.click(screen.getByTestId('filter-item-meat'));
    applyFilters();
    expect(screen.queryByTestId('recipe-card-thai_curry')).toBeNull();
    expect(screen.queryByTestId('recipe-card-pho')).toBeNull();
    expect(screen.getByTestId('recipe-card-birchermuesli')).toBeInTheDocument();

    openFilters();
    fireEvent.click(screen.getByTestId('filter-item-mushrooms'));
    fireEvent.click(screen.getByTestId('filter-item-mushrooms'));
    applyFilters();
    expect(screen.queryByTestId('recipe-card-mushroom_polenta')).toBeNull();

    // Kombination «Gemerkt» + «Abendessen» -> leerer Zustand
    openFilters();
    fireEvent.click(screen.getByTestId('filter-item-meat'));
    fireEvent.click(screen.getByTestId('filter-item-mushrooms'));
    fireEvent.click(screen.getByTestId('filter-prop-saved'));
    fireEvent.click(screen.getByTestId('filter-meal-dinner'));
    applyFilters();
    expect(screen.getByTestId('recipes-empty')).toBeInTheDocument();
  }, 15_000);

  it('Rezept-Detailseite (#/rezept/oven_salmon): Mengen & Nährwerte für 1, 2, 4 Portionen exakt gemäss Unit-Tests, Tastatur-Stepper, Einkaufsliste + Rückgängig', async () => {
    const storage = createMemoryStorage();
    const salmon = getRecipe('oven_salmon')!;
    window.location.hash = '#/rezept/oven_salmon';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByRole('heading', {
        name: 'Ofenlachs mit Broccoli und Kartoffeln',
      }),
    ).toBeInTheDocument();

    const output = screen.getByTestId('servings-output');
    expect(output).toHaveAttribute('aria-live', 'polite');
    expect(output).toHaveTextContent('2 Portionen');

    // Hilfsprüfung: gerenderte Mengen & kcal müssen exakt zu scaleIngredients / nutrientsForServings passen
    const expectMatchesDomain = (servings: number) => {
      const scaled = scaleIngredients(salmon, servings);
      const potato = scaled.find((i) => i.food === 'potato')!;
      const fish = scaled.find((i) => i.food === 'salmon')!;
      expect(screen.getByTestId('ingredient-potato-0')).toHaveTextContent(
        fmtAmount(potato.scaledAmount, potato.unit, 'de-CH'),
      );
      expect(screen.getByTestId('ingredient-salmon-2')).toHaveTextContent(
        fmtAmount(fish.scaledAmount, fish.unit, 'de-CH'),
      );

      const tot = nutrientsForServings(salmon, servings);
      if (servings > 1) {
        expect(screen.getByTestId('nutrition-total-kcal')).toHaveTextContent(
          `${fmtNumber(Math.round(tot.kcal), 'de-CH')} kcal`,
        );
        expect(screen.getByTestId('nutrition-total-protein')).toHaveTextContent(
          `${fmtNumber(tot.protein, 'de-CH', 1)} g`,
        );
      } else {
        expect(screen.getByTestId('nutrition-per-kcal')).toHaveTextContent(
          `${fmtNumber(Math.round(tot.kcal), 'de-CH')} kcal`,
        );
      }
    };

    // 2 Portionen (Standard)
    expectMatchesDomain(2);

    // Tastatur-Bedienung: ArrowLeft -> 1 Portion
    const spinbutton = screen.getByTestId('servings-spinbutton');
    fireEvent.keyDown(spinbutton, { key: 'ArrowLeft' });
    expect(output).toHaveTextContent('1 Portion');
    expect(screen.getByTestId('servings-dec')).toBeDisabled();
    expectMatchesDomain(1);

    // Tastatur-Bedienung: 3× ArrowRight -> 4 Portionen
    fireEvent.keyDown(spinbutton, { key: 'ArrowRight' });
    fireEvent.keyDown(spinbutton, { key: 'ArrowRight' });
    fireEvent.keyDown(spinbutton, { key: 'ArrowRight' });
    expect(output).toHaveTextContent('4 Portionen');
    expectMatchesDomain(4);

    // Quellenvermerk CH-NWD V7.1 und «mindestens» sichtbar
    expect(screen.getByTestId('nutrition-source')).toHaveTextContent(
      'Schweizer Nährwertdatenbank',
    );
    expect(screen.getByTestId('nutrition-minimum-badge')).toHaveTextContent(
      'mindestens',
    );

    // Zur Einkaufsliste hinzufügen -> plant automatisch in nächsten freien Slot + Toast mit «Rückgängig»
    fireEvent.click(screen.getByTestId('add-to-shopping-btn'));

    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent(/Auf Liste und für .* eingeplant/);

    const storedItems = await storage.shopping.list();
    expect(storedItems).toHaveLength(8);
    const storedPotato = storedItems.find((i) => i.food === 'potato');
    expect(storedPotato?.amount).toBe(1000);
    expect(storedPotato?.unit).toBe('g');
    expect((await storage.plan.get()).items).toHaveLength(1);

    // Rückgängig stellt vorherige leere Liste UND leeren Plan wieder her (und bricht Weiterleitung ab)
    fireEvent.click(screen.getByTestId('toast-undo'));
    expect(await screen.findByTestId('toast')).toHaveTextContent(
      'Hinzufügen rückgängig gemacht.',
    );
    expect(await storage.shopping.list()).toHaveLength(0);
    expect((await storage.plan.get()).items).toHaveLength(0);
  });

  it('E11 Entscheid 25.11.: Top-Karte auf #/rezepte zeigt «Zur Einkaufsliste hinzufügen» (nur auf Top-Karte), plant ein und bietet Rückgängig', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezepte';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeInTheDocument();

    // Genau ein Knopf auf der Top-Karte (nicht auf kompakten Karten)
    const addButtons = screen.getAllByTestId('top-card-add-to-list-btn');
    expect(addButtons).toHaveLength(1);
    expect(addButtons[0]).toHaveTextContent('Zur Einkaufsliste hinzufügen');

    // Klick löst Einplanung + Einkaufsliste aus (öffnet nicht Detail und setzt keine Sterne)
    fireEvent.click(addButtons[0]!);
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent(/Auf Liste und für .* eingeplant/);
    expect((await storage.plan.get()).items).toHaveLength(1);
    expect((await storage.shopping.list()).length).toBeGreaterThan(0);
    expect(await storage.ratings.listRatings()).toEqual({});

    // Rückgängig stellt Plan und Liste wieder leer her
    fireEvent.click(screen.getByTestId('toast-undo'));
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Hinzufügen rückgängig gemacht.',
      );
    });
    expect((await storage.plan.get()).items).toHaveLength(0);
    expect(await storage.shopping.list()).toHaveLength(0);
  });

  it('zeigt Allergene inkl. «Kann enthalten» für allergensToCheck (#/rezept/pho)', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezept/pho';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('allergen-summary')).toHaveTextContent(
      'Enthält: Fisch',
    );
    expect(screen.getByTestId('allergen-summary')).toHaveTextContent(
      'Kann enthalten: Sellerie',
    );
  });

  it('zeigt bei unbekannter Rezept-ID «Rezept nicht gefunden» mit Zurück-Navigation zur Rezeptliste', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezept/existiert_nicht';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('recipe-not-found')).toHaveTextContent(
      'Rezept nicht gefunden',
    );

    const backButtons = screen.getAllByRole('button', {
      name: 'Zurück zu Rezepten',
    });
    expect(backButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(backButtons[0]!);
    expect(
      await screen.findByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeInTheDocument();
  });

  it('F3b: verwirft Userinfo-URLs (https://user:pw@host) in review.sources und setzt rel="noopener noreferrer"', () => {
    expect(isSafeHttpsUrl('https://example.org/rezept')).toBe(true);
    expect(isSafeHttpsUrl('https://user:pw@example.org/rezept')).toBe(false);
    expect(isSafeHttpsUrl('https://user@example.org/rezept')).toBe(false);
    expect(sanitizeExternalHttpsUrl('https://user:pw@evil.example/x')).toBeNull();
    expect(sanitizeExternalHttpsUrl('http://example.org/x')).toBeNull();
    expect(sanitizeExternalHttpsUrl('https://example.org/ok')).toBe(
      'https://example.org/ok',
    );

    render(
      <NutritionPanel
        heading="Nährwerte"
        perServingLabel="Pro Portion"
        rows={[{ key: 'kcal', label: 'Energie', perServing: '480 kcal' }]}
        isMinimum={false}
        minimumBadgeLabel="mindestens"
        minimumNoteLabel="Hinweis"
        sourceLabel="Quelle: CH-NWD V7.1"
        reviewSourcesHeading="Rezept-Quellen"
        reviewSources={[
          'https://user:secret@evil.example/phish',
          'https://onlyuser@evil.example/phish2',
          'http://insecure.example/a',
          `${'javascript'}:alert(1)`,
          'https://www.bbc.co.uk/food/recipes/baked_salmon_00289',
        ]}
      />,
    );

    const sourcesBox = screen.getByTestId('recipe-sources');
    const links = within(sourcesBox).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute(
      'href',
      'https://www.bbc.co.uk/food/recipes/baked_salmon_00289',
    );
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(sourcesBox.textContent).not.toContain('evil.example');
    expect(sourcesBox.textContent).not.toContain('secret');
  });

  it('F2 + E13: zeigt übersetzte Rezeptschritte in fr/it/es/pt/ja und meldet bei fehlender Sprache (xx) fehlenden Rezepttext und fehlende Lebensmittelnamen sichtbar ohne EN-Fallback', async () => {
    const storage = createMemoryStorage();
    const renderDetailInLang = (
      langCode: 'fr' | 'it' | 'es' | 'pt' | 'ja',
      recipeId = 'oven_salmon',
      enablePseudoRtl = false,
    ) => {
      const meta = {
        ...LANGUAGES_REGISTRY.meta[langCode]!,
        active: true,
        legalApproved: true,
      };
      const reg: LanguagesRegistry = {
        ...LANGUAGES_REGISTRY,
        meta: {
          ...LANGUAGES_REGISTRY.meta,
          [langCode]: meta,
        },
      };
      const instance = createI18nInstance({
        initialLang: langCode,
        registry: reg,
      });

      return render(
        <I18nextProvider i18n={instance}>
          <I18nContext.Provider
            value={{
              lang: langCode,
              meta,
              locale: meta.locale,
              detected: { code: langCode, device: meta.locale, matched: true },
              uiLanguages: reg.ui,
              isApproved: (c) => c === langCode,
              metaFor: (c) => reg.meta[c],
              setLang: () => false,
              fmtNumber: (v, d) => fmtNumber(v, meta.locale, d),
              fmtAmount: (v, u) => fmtAmount(v, u, meta.locale),
              fmtDate: (d) => d.toISOString(),
            }}
          >
            <SecondLangProvider enablePseudoRtl={enablePseudoRtl}>
              <ShoppingProvider repository={storage.shopping}>
                <PlanProvider repository={storage.plan}>
                  <ShareHistoryProvider repository={storage.shareHistory}>
                  <RatingsProvider repository={storage.ratings}>
                    <MemoryRouter initialEntries={[`/rezept/${recipeId}`]}>
                      <Routes>
                        <Route
                          path="/rezept/:id"
                          element={<RecipeDetailPage />}
                        />
                      </Routes>
                    </MemoryRouter>
                  </RatingsProvider>
                  </ShareHistoryProvider>
                </PlanProvider>
              </ShoppingProvider>
            </SecondLangProvider>
          </I18nContext.Provider>
        </I18nextProvider>,
      );
    };

    // E13: Stichprobe über alle 5 neuen Rezept-Sprachen (fr, it, es, pt, ja) inkl. langer romanischer & japanischer Schritte
    const samples: ReadonlyArray<{
      lang: 'fr' | 'it' | 'es' | 'pt' | 'ja';
      titleFragment: string;
      stepFragment: string;
      foodFragment: string;
    }> = [
      {
        lang: 'fr',
        titleFragment: 'Saumon au four',
        stepFragment: 'Préchauffer le four à 200 °C',
        foodFragment: 'pommes de terre',
      },
      {
        lang: 'it',
        titleFragment: 'Salmone al forno',
        stepFragment: 'Preriscaldare il forno a 200 °C',
        foodFragment: 'patate',
      },
      {
        lang: 'es',
        titleFragment: 'Salmón al horno',
        stepFragment: 'Precalentar el horno a 200 °C',
        foodFragment: 'patatas',
      },
      {
        lang: 'pt',
        titleFragment: 'Salmão assado',
        stepFragment: 'Preaqueça o forno a 200 °C',
        foodFragment: 'batatas',
      },
      {
        lang: 'ja',
        titleFragment: 'サーモン',
        stepFragment: '200 °C',
        foodFragment: 'じゃがいも',
      },
    ];

    for (const sample of samples) {
      cleanup();
      renderDetailInLang(sample.lang);
      expect(await screen.findByTestId('step-list')).toHaveTextContent(
        sample.stepFragment,
      );
      expect(screen.getByTestId('step-list').querySelectorAll('li')).toHaveLength(
        5,
      );
      expect(screen.queryByTestId('missing-recipe-text')).toBeNull();
      expect(document.body.textContent).toContain(sample.titleFragment);
      expect(document.body.textContent).toContain(sample.foodFragment);
      expect(document.body.textContent).not.toContain('Preheat the oven');
      expect(document.body.textContent).not.toContain('Potatoes');
    }

    // E13 + ar-XB-Kontext: Zweitsprache ar-XB isoliert Zutaten per <bdi dir="rtl">, während StepList in ja ungestört bleibt
    cleanup();
    window.localStorage.setItem('edovita.secondLang', 'ar-XB');
    renderDetailInLang('ja', 'oven_salmon', true);
    const jaSteps = await screen.findByTestId('step-list');
    expect(jaSteps.querySelectorAll('li')).toHaveLength(5);
    expect(screen.getByTestId('second-lang-steps-hint')).toBeInTheDocument();
    expect(
      screen.getByTestId('ingredient-potato-0').querySelector('bdi[dir="rtl"]'),
    ).not.toBeNull();

    // F2-Gegenprobe für eine Sprache ohne Rezepttext und ohne Glossar (`xx`):
    // beide Lücken werden sichtbar ausgewiesen (kein stiller EN-Fallback)
    cleanup();
    window.localStorage.clear();
    const frMeta = {
      ...LANGUAGES_REGISTRY.meta.fr!,
      active: true,
      legalApproved: true,
    };
    const frRegistry: LanguagesRegistry = {
      ...LANGUAGES_REGISTRY,
      meta: {
        ...LANGUAGES_REGISTRY.meta,
        fr: frMeta,
      },
    };
    const frInstance = createI18nInstance({
      initialLang: 'fr',
      registry: frRegistry,
    });
    const xxMeta = {
      ...frMeta,
      code: 'xx',
      locale: 'xx',
    };
    render(
      <I18nextProvider i18n={frInstance}>
        <I18nContext.Provider
          value={{
            lang: 'xx',
            meta: xxMeta,
            locale: xxMeta.locale,
            detected: { code: 'xx', device: 'xx', matched: true },
            uiLanguages: frRegistry.ui,
            isApproved: (c) => c === 'xx',
            metaFor: (c) => (c === 'xx' ? xxMeta : frRegistry.meta[c]),
            setLang: () => false,
            fmtNumber: (v, d) => fmtNumber(v, 'fr-CH', d),
            fmtAmount: (v, u) => fmtAmount(v, u, 'fr-CH'),
            fmtDate: (d) => d.toISOString(),
          }}
        >
          <SecondLangProvider>
            <ShoppingProvider repository={storage.shopping}>
              <PlanProvider repository={storage.plan}>
                <ShareHistoryProvider repository={storage.shareHistory}>
                <RatingsProvider repository={storage.ratings}>
                  <MemoryRouter initialEntries={['/rezept/oven_salmon']}>
                    <Routes>
                      <Route
                        path="/rezept/:id"
                        element={<RecipeDetailPage />}
                      />
                    </Routes>
                  </MemoryRouter>
                </RatingsProvider>
                </ShareHistoryProvider>
              </PlanProvider>
            </ShoppingProvider>
          </SecondLangProvider>
        </I18nContext.Provider>
      </I18nextProvider>,
    );
    const missingBanner = await screen.findByTestId('missing-recipe-text');
    expect(missingBanner).toHaveTextContent('xx');
    expect(screen.queryByTestId('step-list')).toBeNull();
    expect(document.body.textContent).not.toContain('Preheat the oven');
    const missingPotato = await screen.findByTestId('missing-food-potato-0');
    expect(missingPotato).toHaveTextContent('potato');
    expect(missingPotato).toHaveTextContent('Nom manquant');
    expect(document.body.textContent).not.toContain('Potatoes');
  });

  it('E8 + E14: zeigt alle 200 lokalen Rezeptbilder in Liste (lazy) und Detail (eager, 4:3) ohne Manifest-/Fotografenangaben', async () => {
    const storage = createMemoryStorage();
    // Ofenlachs auf 5 Sterne setzen, damit er als Top-Karte (featured 800x600) erscheint
    await storage.ratings.setRating(asRecipeId('oven_salmon'), 5);
    window.location.hash = '#/rezepte';

    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    const list = await screen.findByTestId('recipe-list');
    const listImgs = list.querySelectorAll('img');
    expect(listImgs).toHaveLength(200);
    // Top-Karte: Vollbild 800x600, loading="lazy"
    expect(listImgs[0]).toHaveAttribute('loading', 'lazy');
    expect(listImgs[0]).toHaveAttribute('width', '800');
    expect(listImgs[0]).toHaveAttribute('height', '600');
    expect(listImgs[0]!.getAttribute('alt')!.length).toBeGreaterThan(3);
    // Kompakte Karten: Miniatur 400x300, loading="lazy"
    expect(listImgs[1]).toHaveAttribute('loading', 'lazy');
    expect(listImgs[1]).toHaveAttribute('width', '400');
    expect(listImgs[1]).toHaveAttribute('height', '300');
    // Neues v5.11-Foto-Rezept hat lokales Thumb-Bild
    const skyrCard = screen.getByTestId('recipe-card-skyr_berry_bowl');
    const skyrImg = skyrCard.querySelector('img');
    expect(skyrImg).not.toBeNull();
    expect(skyrImg).toHaveAttribute('loading', 'lazy');
    expect(skyrImg).toHaveAttribute('width', '400');
    expect(skyrImg).toHaveAttribute('height', '300');
    // E14 (#41): bisheriges Platzhalter-Rezept zeigt nun lokales 400x300-WebP-Bild
    const polentaCard = screen.getByTestId('recipe-card-mushroom_polenta');
    const polentaImg = polentaCard.querySelector('img');
    expect(polentaImg).not.toBeNull();
    expect(polentaImg).toHaveAttribute('loading', 'lazy');
    expect(polentaImg).toHaveAttribute('width', '400');
    expect(polentaImg).toHaveAttribute('height', '300');
    // Kein Fotografenname und keine Pexels-URL in der UI
    expect(document.body.textContent).not.toContain('Pexels');
    expect(document.body.textContent).not.toContain('pexels.com');

    // Detailseite: Titelbild 800x600, loading="eager", alt = Rezepttitel
    const salmonCard = screen.getByTestId('recipe-card-oven_salmon');
    fireEvent.click(
      within(salmonCard).getAllByRole('button', { name: /Ofenlachs/i })[0]!,
    );
    const hero = await screen.findByTestId('recipe-detail-hero');
    const heroImg = hero.querySelector('img');
    expect(heroImg).not.toBeNull();
    expect(heroImg).toHaveAttribute('loading', 'eager');
    expect(heroImg).toHaveAttribute(
      'alt',
      'Ofenlachs mit Broccoli und Kartoffeln',
    );
    expect(heroImg).toHaveAttribute('width', '800');
    expect(heroImg).toHaveAttribute('height', '600');
    expect(document.body.textContent).not.toContain('Pexels');
  });

  it('E8: zeigt ohne Foto den neutralen Platzhalter (role="img", aria-label, Blatt-Icon) in Liste und Detail', () => {
    render(
      <div>
        <RecipeCard
          id={asRecipeId('platzhalter_rezept')}
          title="Ohne Foto"
          mealLabel="Mittagessen"
          cuisineLabel="Schweizerisch"
          kcalLabel="420 kcal"
          minutesLabel="15 Min."
          proteinLabel="30 g Protein"
          imageLabel="Rezeptbild"
          photo={null}
          openLabel="Rezept öffnen: Ohne Foto"
          featured
          tone="c2"
          rating={null}
          saved={false}
          ratingGroupLabel="Bewerten"
          starLabel={(n) => `${n} Sterne`}
          saveLabel="Merken"
          unsaveLabel="Entfernen"
          onOpen={() => {}}
          onRate={() => {}}
          onToggleSave={() => {}}
        />
        <RecipeHeader
          title="Ohne Foto"
          mealLabel="Mittagessen"
          cuisineLabel="Schweizerisch"
          kcalLabel="420 kcal"
          minutesLabel="15 Min."
          proteinLabel="30 g Protein"
          imageLabel="Rezeptbild"
          photo={null}
          tone="c3"
          rating={null}
          saved={false}
          ratingGroupLabel="Bewerten"
          starLabel={(n) => `${n} Sterne`}
          saveLabel="Merken"
          unsaveLabel="Entfernen"
          onRate={() => {}}
          onToggleSave={() => {}}
        />
      </div>,
    );

    const card = screen.getByTestId('recipe-card-platzhalter_rezept');
    expect(card.querySelector('img')).toBeNull();
    expect(within(card).getByRole('img', { name: 'Rezeptbild' })).toBeInTheDocument();
    expect(card.querySelector('.edo-rimg-ph')).not.toBeNull();

    const hero = screen.getByTestId('recipe-detail-hero');
    expect(hero.querySelector('img')).toBeNull();
    expect(hero).toHaveAttribute('role', 'img');
    expect(hero).toHaveAttribute('aria-label', 'Rezeptbild');
    expect(hero.className).toContain('edo-rimg-ph');
  });

  it('opens the shared PlanSheet from a recipe card, marks filled days, and toasts recipe, day, and meal', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    await storage.plan.set({
      days: 5,
      items: [
        {
          id: 'pfilleddin',
          date: today,
          slot: 'dinner',
          recipeId: asRecipeId('pho'),
          portions: 2,
        },
      ],
    });
    await storage.ratings.setSaved('oven_salmon', true);
    window.location.hash = '#/rezepte';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(
      await screen.findByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('recipe-filters-open'));
    fireEvent.click(screen.getByTestId('filter-prop-saved'));
    fireEvent.click(screen.getByTestId('recipe-filter-apply'));
    expect(screen.getByTestId('recipe-card-oven_salmon')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('recipe-card-add-plan-oven_salmon'));
    expect(screen.getByTestId('plan-sheet')).toBeInTheDocument();
    expect(screen.getByTestId(`plan-day-opt-${today}`)).toHaveTextContent(
      'Belegt',
    );
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));
    expect(screen.getByTestId('slot-conflict-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('slot-conflict-keep'));
    await waitFor(async () => {
      expect((await storage.plan.get()).items[0]?.recipeId).toBe('pho');
    });

    fireEvent.click(screen.getByTestId('recipe-card-add-plan-oven_salmon'));
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));
    fireEvent.click(screen.getByTestId('slot-conflict-overwrite'));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Ofenlachs');
    expect(screen.getByTestId('toast')).toHaveTextContent('Abendessen');
    await waitFor(async () => {
      expect((await storage.plan.get()).items[0]?.recipeId).toBe('oven_salmon');
    });
  });
});
