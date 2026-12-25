import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  EXPECTED_GLOSSARY_LANGS,
  EXPECTED_RECIPE_TITLE_LANGS,
  EXPECTED_RECIPE_UI_LANGS,
  PREFERENCE_TAGS,
  RECIPE_IMAGE_BUDGET_BYTES,
  adaptRecipeIngredients,
  blankCatalogStringKeys,
  blankRecipeLocaleParts,
  recipeSchema,
  validateContentBundle,
  validateRecipeImages,
  type RawContentBundle,
  type RawRecipeImagesBundle,
} from '../../src/domain/index.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const CONTENT_DIR = resolve(ROOT, 'content');
const IMAGES_DIR = resolve(CONTENT_DIR, 'images/recipes');
const SOURCE_XLSX = resolve(
  ROOT,
  'docs/architektur/inhalte/quelle/Schweizer_Nahrwertdatenbank_V7.1.xlsx',
);

const ORIGINAL_5_RECIPES = [
  'birchermuesli',
  'lentil_curry',
  'oven_salmon',
  'pho',
  'thai_curry',
] as const;

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function loadRawContentBundle(): RawContentBundle {
  const foodsFile = readJson(resolve(CONTENT_DIR, 'foods/foods.json'));

  const glossaries: Record<string, unknown> = {};
  for (const lang of EXPECTED_GLOSSARY_LANGS) {
    const p = resolve(CONTENT_DIR, `foods/glossary/${lang}.json`);
    if (existsSync(p)) {
      glossaries[lang] = readJson(p);
    }
  }

  const recipeTitles: Record<string, unknown> = {};
  for (const lang of EXPECTED_RECIPE_TITLE_LANGS) {
    const p = resolve(CONTENT_DIR, `locales/${lang}/recipes.json`);
    if (existsSync(p)) {
      recipeTitles[lang] = readJson(p);
    }
  }

  const recipesDir = resolve(CONTENT_DIR, 'recipes');
  const recipeFolders = readdirSync(recipesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const recipes = recipeFolders.map((folderName) => {
    const rDir = resolve(recipesDir, folderName);
    const locales: Record<string, unknown> = {};
    for (const lang of EXPECTED_RECIPE_UI_LANGS) {
      const lp = resolve(rDir, `${lang}.json`);
      if (existsSync(lp)) {
        locales[lang] = readJson(lp);
      }
    }
    return {
      folderName,
      recipe: readJson(resolve(rDir, 'recipe.json')),
      locales,
    };
  });

  return { foodsFile, glossaries, recipes, recipeTitles };
}

function cloneBundle(bundle: RawContentBundle): RawContentBundle {
  return structuredClone(bundle);
}

describe('blank catalog strings (E16b)', () => {
  it('ignores non-objects and reports only empty or whitespace strings', () => {
    expect(blankCatalogStringKeys(null)).toEqual([]);
    expect(blankCatalogStringKeys(1)).toEqual([]);
    expect(blankCatalogStringKeys(['  '])).toEqual([]);
    expect(
      blankCatalogStringKeys({ ok: 'quinoa', n: 1, empty: '  ', tab: '\t' }),
    ).toEqual(['empty', 'tab']);

    expect(blankRecipeLocaleParts(null)).toEqual([]);
    expect(blankRecipeLocaleParts(4)).toEqual([]);
    expect(blankRecipeLocaleParts([])).toEqual([]);
    expect(
      blankRecipeLocaleParts({ title: 1, steps: 'nope', notes: null }),
    ).toEqual([]);
    expect(
      blankRecipeLocaleParts({ title: 'Ok', steps: ['cook'], notes: [] }),
    ).toEqual([]);
    expect(
      blankRecipeLocaleParts({ title: 'Ok', steps: ['cook'], notes: 'nope' }),
    ).toEqual([]);
    expect(
      blankRecipeLocaleParts({
        title: '  ',
        steps: ['cook', '  ', 2],
        notes: { a: ' ', b: 'keep', c: 3 },
      }),
    ).toEqual(['title', 'step 2', 'note "a"']);
    expect(
      blankRecipeLocaleParts({
        title: 'Soup',
        steps: ['Stir'],
        notes: { a: 'salt' },
      }),
    ).toEqual([]);
  });
});

describe('Inhaltsprüfung content/ (Port von validate.py, ADR-005, ADR-006, E12 & E13)', () => {
  it('prüft alle 199 Lebensmittel, 7 Glossare, 200 Rezepte (Schritte & Hinweise in allen 7 UI-Sprachen + 7 Titel-Sprachen) fehlerfrei inklusive xlsx-SHA-256', () => {
    const bundle = loadRawContentBundle();
    const report = validateContentBundle(bundle);

    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.validated).not.toBeNull();
    expect(report.validated!.catalog.foods.length).toBe(199);
    expect(report.validated!.recipes.length).toBe(200);
    expect([...EXPECTED_RECIPE_UI_LANGS].sort()).toEqual([
      'de',
      'en',
      'es',
      'fr',
      'it',
      'ja',
      'pt',
    ]);
    expect(Object.keys(report.validated!.glossaries).sort()).toEqual([
      'de',
      'en',
      'es',
      'fr',
      'it',
      'ja',
      'pt',
    ]);
    expect(Object.keys(report.validated!.recipeTitles ?? {}).sort()).toEqual([
      'de',
      'en',
      'es',
      'fr',
      'it',
      'ja',
      'pt',
    ]);

    // Alle 200 Rezepte tragen gültige preferenceTags aus der 4er-Whitelist,
    // haben in allen 7 UI-Sprachen Schritte == recipe.steps und stimmen im Titel mit locales/<lang>/recipes.json überein
    const originalSet = new Set<string>(ORIGINAL_5_RECIPES);
    const prefSet = new Set<string>(PREFERENCE_TAGS);
    for (const entry of report.validated!.recipes) {
      expect(Array.isArray(entry.recipe.preferenceTags)).toBe(true);
      for (const p of entry.recipe.preferenceTags ?? []) {
        expect(prefSet.has(p)).toBe(true);
      }
      if (!originalSet.has(entry.recipe.id)) {
        expect(entry.recipe.steps).toBeGreaterThanOrEqual(3);
      }
      for (const lang of EXPECTED_RECIPE_UI_LANGS) {
        const loc = entry.locales[lang];
        expect(loc).toBeDefined();
        expect(loc!.steps).toHaveLength(entry.recipe.steps);
        expect(loc!.title).toBe(
          report.validated!.recipeTitles?.[lang]?.[entry.recipe.id],
        );
      }
    }

    // Bestehende 5 Rezepte behalten ihre CH-NWD-Basis
    const byId = new Map(
      report.validated!.recipes.map((entry) => [entry.recipe.id as string, entry]),
    );
    expect(byId.get('oven_salmon')?.recipe.nutritionPerServing.values.kcal).toBe(721);
    expect(byId.get('birchermuesli')?.recipe.nutritionPerServing.values.kcal).toBe(443);
    expect(byId.get('lentil_curry')?.recipe.nutritionPerServing.values.kcal).toBe(582);
    expect(byId.get('pho')?.recipe.nutritionPerServing.values.kcal).toBe(452);
    expect(byId.get('thai_curry')?.recipe.nutritionPerServing.values.kcal).toBe(800);

    // SHA-256 der archivierten Schweizer Nährwertdatenbank V7.1 verifizieren
    expect(existsSync(SOURCE_XLSX)).toBe(true);
    const actualSha = createHash('sha256')
      .update(readFileSync(SOURCE_XLSX))
      .digest('hex');
    expect(actualSha).toBe(report.validated!.catalog.source.sha256);
  });

  it('Negativtest: unbekannte FoodId in einem Rezept bricht content:check', () => {
    const broken = cloneBundle(loadRawContentBundle());
    const firstRecipe = broken.recipes[0]!.recipe as {
      ingredients: Array<{ food: string }>;
    };
    firstRecipe.ingredients[0]!.food = 'unbekannte_zutat_xyz';

    const report = validateContentBundle(broken);
    expect(report.ok).toBe(false);
    expect(
      report.errors.some((e) => e.includes('unbekannte_zutat_xyz')),
    ).toBe(true);
  });

  it('Negativtest: Rezept mit nur 1 Quelle bricht content:check', () => {
    const broken = cloneBundle(loadRawContentBundle());
    const firstRecipe = broken.recipes[0]!.recipe as {
      review: { sources: string[] };
    };
    firstRecipe.review.sources = ['https://example.org/only-one'];

    const report = validateContentBundle(broken);
    expect(report.ok).toBe(false);
    expect(
      report.errors.some((e) => e.includes('review.sources')),
    ).toBe(true);
  });

  it('Negativtest: falscher kcal-Wert oder manipulierte Allergene brechen content:check', () => {
    const brokenKcal = cloneBundle(loadRawContentBundle());
    const firstRecipe = brokenKcal.recipes[0]!.recipe as {
      nutritionPerServing: { values: { kcal: number } };
    };
    firstRecipe.nutritionPerServing.values.kcal = 999;

    const kcalReport = validateContentBundle(brokenKcal);
    expect(kcalReport.ok).toBe(false);
    expect(
      kcalReport.errors.some((e) => e.includes('nutritionPerServing.kcal')),
    ).toBe(true);

    const brokenAllergens = cloneBundle(loadRawContentBundle());
    const salmonEntry = brokenAllergens.recipes.find(
      (entry) => entry.folderName === 'oven_salmon',
    )!;
    (salmonEntry.recipe as { allergens: string[] }).allergens = [];

    const algReport = validateContentBundle(brokenAllergens);
    expect(algReport.ok).toBe(false);
    expect(
      algReport.errors.some((e) => e.includes('Allergene nicht aus Katalog abgeleitet')),
    ).toBe(true);
  });

  it('Negativtest: HTML-Zeichen oder fehlender Glossareintrag brechen content:check', () => {
    const brokenHtml = cloneBundle(loadRawContentBundle());
    (brokenHtml.glossaries.de as Record<string, string>).broccoli =
      '<script>alert(1)</script>';

    const htmlReport = validateContentBundle(brokenHtml);
    expect(htmlReport.ok).toBe(false);
    expect(
      htmlReport.errors.some((e) => e.includes('Glossar de')),
    ).toBe(true);

    const brokenMissing = cloneBundle(loadRawContentBundle());
    delete (brokenMissing.glossaries.fr as Record<string, string>).broccoli;

    const missReport = validateContentBundle(brokenMissing);
    expect(missReport.ok).toBe(false);
    expect(
      missReport.errors.some((e) => e.includes('Glossar fr: broccoli fehlt')),
    ).toBe(true);
  });

  it('Negativtest (N1 + F3b): review.sources lehnt javascript:, data:, http:, file: und Userinfo-URLs ab', () => {
    const unsafeUrls = [
      `${'javascript'}:alert(1)`,
      'data:text/html,<script>alert(1)</script>',
      'http://example.org/rezept',
      'file:///etc/passwd',
      'https://user:pw@example.org/rezept',
      'https://user@example.org/rezept',
    ];

    for (const badUrl of unsafeUrls) {
      const broken = cloneBundle(loadRawContentBundle());
      const firstRecipe = broken.recipes[0]!.recipe as {
        review: { sources: string[] };
      };
      firstRecipe.review.sources = [
        'https://example.org/valid-source',
        badUrl,
      ];

      const report = validateContentBundle(broken);
      expect(report.ok).toBe(false);
      expect(
        report.errors.some((e) => e.includes('review.sources')),
      ).toBe(true);
    }
  });

  it('E12 Negativtests: fehlende Schritte/Sprache, abweichende Schrittzahl, falsche Dichte/Gramm, unbekannte Küche, ungültige ID, preferenceTags und Prototype-Schlüssel brechen content:check', () => {
    const base = loadRawContentBundle();

    // 1) Fehlende Sprache (en)
    const missingLang = cloneBundle(base);
    delete missingLang.recipes[0]!.locales.en;
    const missingLangReport = validateContentBundle(missingLang);
    expect(missingLangReport.ok).toBe(false);
    expect(
      missingLangReport.errors.some((e) => e.includes('Übersetzungsdatei fehlt')),
    ).toBe(true);

    // 2) Abweichende Schrittzahl
    const wrongSteps = cloneBundle(base);
    (wrongSteps.recipes[0]!.locales.de as { steps: string[] }).steps.pop();
    const wrongStepsReport = validateContentBundle(wrongSteps);
    expect(wrongStepsReport.ok).toBe(false);
    expect(
      wrongStepsReport.errors.some((e) => e.includes('Schrittzahl')),
    ).toBe(true);

    // 3) Falsche Dichte / Gramm (unit=g und unit=ml)
    const wrongGrams = cloneBundle(base);
    const gEntry = wrongGrams.recipes.find((r) =>
      (r.recipe as { ingredients: Array<{ unit: string }> }).ingredients.some(
        (i) => i.unit === 'g',
      ),
    )!;
    const gIng = (
      gEntry.recipe as { ingredients: Array<{ unit: string; grams: number }> }
    ).ingredients.find((i) => i.unit === 'g')!;
    gIng.grams += 50;
    const wrongGramsReport = validateContentBundle(wrongGrams);
    expect(wrongGramsReport.ok).toBe(false);
    expect(
      wrongGramsReport.errors.some((e) => e.includes('unit=g aber grams')),
    ).toBe(true);

    const wrongMl = cloneBundle(base);
    const mlEntry = wrongMl.recipes.find((r) =>
      (r.recipe as { ingredients: Array<{ unit: string }> }).ingredients.some(
        (i) => i.unit === 'ml',
      ),
    )!;
    const mlIng = (
      mlEntry.recipe as { ingredients: Array<{ unit: string; grams: number }> }
    ).ingredients.find((i) => i.unit === 'ml')!;
    mlIng.grams += 50;
    const wrongMlReport = validateContentBundle(wrongMl);
    expect(wrongMlReport.ok).toBe(false);
    expect(
      wrongMlReport.errors.some((e) => e.includes('ml × Dichte weicht von grams ab')),
    ).toBe(true);

    // 4) Unbekannte Küche, ungültige ID und unzulässige preferenceTags
    const badMeta = cloneBundle(base);
    (badMeta.recipes[0]!.recipe as { cuisine: string }).cuisine = 'atlantis';
    (badMeta.recipes[1]!.recipe as { id: string }).id = 'Invalid-ID!';
    (badMeta.recipes[2]!.recipe as { preferenceTags: string[] }).preferenceTags = [
      'fish',
    ];
    const badMetaReport = validateContentBundle(badMeta);
    expect(badMetaReport.ok).toBe(false);
    expect(badMetaReport.errors.some((e) => e.includes('cuisine'))).toBe(true);
    expect(badMetaReport.errors.some((e) => e.includes('Ungültiges RecipeId'))).toBe(
      true,
    );
    expect(badMetaReport.errors.some((e) => e.includes('preferenceTags'))).toBe(
      true,
    );

    // 5) Fehlender Titel in einer der 7 Titel-Sprachen
    const missingTitle = cloneBundle(base);
    delete (missingTitle.recipeTitles!.pt as Record<string, string>).oven_salmon;
    const missingTitleReport = validateContentBundle(missingTitle);
    expect(missingTitleReport.ok).toBe(false);
    expect(
      missingTitleReport.errors.some((e) =>
        e.includes('Rezepttitel pt: oven_salmon fehlt'),
      ),
    ).toBe(true);

    // 6) Prototype-Pollution-Schlüssel (`__proto__`)
    const protoBundle = cloneBundle(base);
    protoBundle.recipes[0]!.recipe = JSON.parse(
      `{"__proto__":{"polluted":true},${JSON.stringify(protoBundle.recipes[0]!.recipe).slice(1)}`,
    );
    const protoReport = validateContentBundle(protoBundle);
    expect(protoReport.ok).toBe(false);
    expect(
      protoReport.errors.some((e) =>
        e.includes('reservierter Prototype-Schlüssel'),
      ),
    ).toBe(true);
  });

  it('E16b: a blank recipe step, title, note or glossary entry fails against the English catalog', () => {
    const base = loadRawContentBundle();

    const blankStep = cloneBundle(base);
    const phoPt = blankStep.recipes.find((entry) => entry.folderName === 'pho')!;
    (phoPt.locales.pt as { steps: string[] }).steps[0] = '   ';
    const stepReport = validateContentBundle(blankStep);
    expect(stepReport.ok).toBe(false);
    expect(
      stepReport.errors.some((error) =>
        error.includes('pho/pt: step 1 is empty or whitespace'),
      ),
    ).toBe(true);

    const blankTitle = cloneBundle(base);
    const birch = blankTitle.recipes.find(
      (entry) => entry.folderName === 'birchermuesli',
    )!;
    (birch.locales.es as { title: string }).title = ' \t';
    (blankTitle.recipeTitles!.es as Record<string, string>).birchermuesli = '  ';
    const titleReport = validateContentBundle(blankTitle);
    expect(titleReport.ok).toBe(false);
    expect(
      titleReport.errors.some((error) =>
        error.includes('birchermuesli/es: title is empty or whitespace'),
      ),
    ).toBe(true);
    expect(
      titleReport.errors.some((error) =>
        error.includes('Recipe titles es: birchermuesli is empty or whitespace'),
      ),
    ).toBe(true);

    const blankNote = cloneBundle(base);
    const salmon = blankNote.recipes.find(
      (entry) => entry.folderName === 'oven_salmon',
    )!;
    (salmon.locales.it as { notes: Record<string, string> }).notes[
      'oven_salmon.ing.salmon'
    ] = ' ';
    const noteReport = validateContentBundle(blankNote);
    expect(noteReport.ok).toBe(false);
    expect(
      noteReport.errors.some((error) =>
        error.includes(
          'oven_salmon/it: note "oven_salmon.ing.salmon" is empty or whitespace',
        ),
      ),
    ).toBe(true);

    const blankGlossary = cloneBundle(base);
    (blankGlossary.glossaries.fr as Record<string, string>).quinoa = '  ';
    const glossReport = validateContentBundle(blankGlossary);
    expect(glossReport.ok).toBe(false);
    expect(
      glossReport.errors.some((error) =>
        error.includes('Glossary fr: quinoa is empty or whitespace'),
      ),
    ).toBe(true);

    const shortSteps = cloneBundle(base);
    (
      shortSteps.recipes.find((entry) => entry.folderName === 'pho')!
        .locales.es as { steps: string[] }
    ).steps.pop();
    const countReport = validateContentBundle(shortSteps);
    expect(countReport.ok).toBe(false);
    expect(
      countReport.errors.some(
        (error) =>
          error.includes('pho/es:') && error.includes('differs from en'),
      ),
    ).toBe(true);

    const missingNote = cloneBundle(base);
    delete (
      missingNote.recipes.find((entry) => entry.folderName === 'oven_salmon')!
        .locales.fr as { notes: Record<string, string> }
    ).notes['oven_salmon.ing.salmon'];
    const keyReport = validateContentBundle(missingNote);
    expect(keyReport.ok).toBe(false);
    expect(
      keyReport.errors.some((error) =>
        error.includes('oven_salmon/fr: note keys differ from en'),
      ),
    ).toBe(true);
  });

  it('E13 Negativtests: fehlende fr/ja-Rezeptdatei, abweichende Schrittzahl, fehlender noteKey und unsichere Zeichen in fr/ja brechen content:check', () => {
    const base = loadRawContentBundle();

    // 1) Fehlende fr- und ja-Sprachdatei
    for (const lang of ['fr', 'ja'] as const) {
      const missing = cloneBundle(base);
      delete missing.recipes[0]!.locales[lang];
      const report = validateContentBundle(missing);
      expect(report.ok).toBe(false);
      expect(
        report.errors.some(
          (e) => e.includes(`/${lang}`) && e.includes('Übersetzungsdatei fehlt'),
        ),
      ).toBe(true);
    }

    // 2) Abweichende Schrittzahl in fr und ja
    for (const lang of ['fr', 'ja'] as const) {
      const badSteps = cloneBundle(base);
      (badSteps.recipes[0]!.locales[lang] as { steps: string[] }).steps.pop();
      const report = validateContentBundle(badSteps);
      expect(report.ok).toBe(false);
      expect(
        report.errors.some(
          (e) => e.includes(`/${lang}:`) && e.includes('Schrittzahl'),
        ),
      ).toBe(true);
    }

    // 3) Fehlender noteKey in fr und ja (auf oven_salmon)
    for (const lang of ['fr', 'ja'] as const) {
      const badNote = cloneBundle(base);
      const salmon = badNote.recipes.find((r) => r.folderName === 'oven_salmon')!;
      delete (salmon.locales[lang] as { notes: Record<string, string> }).notes[
        'oven_salmon.ing.salmon'
      ];
      const report = validateContentBundle(badNote);
      expect(report.ok).toBe(false);
      expect(
        report.errors.some(
          (e) =>
            e.includes(`oven_salmon/${lang}:`) &&
            e.includes('Hinweis-Schlüssel stimmen nicht überein'),
        ),
      ).toBe(true);
    }

    // 4) Unzulässige Zeichen (UNSAFE_TEXT_RE: <, >, &, ") in fr und ja
    for (const [lang, badText] of [
      ['fr', 'Préchauffer le "four" à 200 °C.'],
      ['ja', 'オーブンを200 °Cに予熱<script>する。'],
    ] as const) {
      const unsafe = cloneBundle(base);
      (unsafe.recipes[0]!.locales[lang] as { steps: string[] }).steps[0] = badText;
      const report = validateContentBundle(unsafe);
      expect(report.ok).toBe(false);
      expect(
        report.errors.some((e) => e.includes(`/${lang}`)),
      ).toBe(true);
    }
  });

  function loadRawRecipeImagesBundle(): RawRecipeImagesBundle {
    const contentReport = validateContentBundle(loadRawContentBundle());
    const recipes = contentReport.validated!.recipes;
    const knownRecipeIds = recipes.map((r) => r.recipe.id);
    const recipeImageFields: Record<string, string | undefined> = {};
    for (const r of recipes) {
      recipeImageFields[r.recipe.id] = r.recipe.image;
    }
    const manifest = readJson(resolve(IMAGES_DIR, 'manifest.json'));
    const files: Record<string, Uint8Array> = {};
    for (const name of readdirSync(IMAGES_DIR)) {
      if (name === 'manifest.json') continue;
      files[name] = new Uint8Array(readFileSync(resolve(IMAGES_DIR, name)));
    }
    return { manifest, files, knownRecipeIds, recipeImageFields };
  }

  function appendSyntheticExifChunk(webpBytes: Uint8Array): Uint8Array {
    const exifPayload = new TextEncoder().encode('Exif\0\0GPSInfo');
    const pad = exifPayload.length % 2;
    const chunkTotal = 8 + exifPayload.length + pad;
    const out = new Uint8Array(webpBytes.length + chunkTotal);
    out.set(webpBytes, 0);
    // RIFF-Gesamtgrösse (Bytes 4..7, little-endian) erhöhen
    const dv = new DataView(out.buffer);
    dv.setUint32(4, out.length - 8, true);
    const offset = webpBytes.length;
    out[offset] = 0x45; // E
    out[offset + 1] = 0x58; // X
    out[offset + 2] = 0x49; // I
    out[offset + 3] = 0x46; // F
    dv.setUint32(offset + 4, exifPayload.length, true);
    out.set(exifPayload, offset + 8);
    return out;
  }

  it('E8 + E14: prüft alle 400 WebP-Rezeptbilder (alle 200 Paare, 0 Platzhalter) gegen Manifest, Lizenz (Pexels/Unsplash), fixes 7,4-MB-Budget und 0 EXIF/GPS', () => {
    const bundle = loadRawRecipeImagesBundle();
    const report = validateRecipeImages(bundle);

    expect(RECIPE_IMAGE_BUDGET_BYTES).toBe(7_400_000);
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.validated).not.toBeNull();
    expect(report.validated!.budgetBytes).toBe(7_400_000);
    expect(report.validated!.images).toHaveLength(200);
    expect(report.validated!.placeholders).toEqual([]);
    expect(report.totalBytes).toBe(7_313_344);
    expect(report.totalBytes).toBeLessThanOrEqual(RECIPE_IMAGE_BUDGET_BYTES);

    // Alle 200 Rezepte haben ein geprüftes Foto und das passende image-Feld
    const imageIds = new Set(report.validated!.images.map((i) => i.recipeId));
    expect(imageIds.size).toBe(200);
    for (const id of bundle.knownRecipeIds) {
      expect(imageIds.has(id)).toBe(true);
      expect(bundle.recipeImageFields?.[id]).toBe(id);
    }
  });

  it('E8 Negativtests: Bild ohne Manifest, falsche Lizenz, unbekannte Rezept-ID, EXIF/GPS und freie Bildpfade brechen content:check', () => {
    // 1) Bild ohne Manifest-Eintrag
    const extraFileBundle = loadRawRecipeImagesBundle();
    const withExtraFile: RawRecipeImagesBundle = {
      ...extraFileBundle,
      files: {
        ...extraFileBundle.files,
        'unregistriert.webp': extraFileBundle.files['oven_salmon.webp']!,
      },
    };
    const extraReport = validateRecipeImages(withExtraFile);
    expect(extraReport.ok).toBe(false);
    expect(
      extraReport.errors.some((e) => e.includes('ohne Eintrag in manifest.json')),
    ).toBe(true);

    // 2) Falsche Lizenz (CC-BY / Wikimedia abgelehnt)
    const badLicenseBundle = loadRawRecipeImagesBundle();
    const badLicenseManifest = structuredClone(badLicenseBundle.manifest) as {
      images: Array<{ license: string }>;
    };
    badLicenseManifest.images[0]!.license = 'CC-BY 4.0';
    const licenseReport = validateRecipeImages({
      ...badLicenseBundle,
      manifest: badLicenseManifest,
    });
    expect(licenseReport.ok).toBe(false);
    expect(
      licenseReport.errors.some((e) => e.includes('license')),
    ).toBe(true);

    // 3) Unbekannte Rezept-ID im Manifest
    const unknownIdBundle = loadRawRecipeImagesBundle();
    const unknownIdManifest = structuredClone(unknownIdBundle.manifest) as {
      images: Array<{
        recipeId: string;
        files: { full: string; thumb: string };
      }>;
    };
    unknownIdManifest.images[0]!.recipeId = 'nicht_im_katalog';
    unknownIdManifest.images[0]!.files = {
      full: 'nicht_im_katalog.webp',
      thumb: 'nicht_im_katalog-thumb.webp',
    };
    const unknownReport = validateRecipeImages({
      ...unknownIdBundle,
      manifest: unknownIdManifest,
    });
    expect(unknownReport.ok).toBe(false);
    expect(
      unknownReport.errors.some((e) => e.includes('unbekannte Rezept-ID')),
    ).toBe(true);

    // 4) EXIF/GPS-Chunk im WebP
    const exifBundle = loadRawRecipeImagesBundle();
    const withExifBytes = appendSyntheticExifChunk(
      exifBundle.files['oven_salmon.webp']!,
    );
    const exifManifest = structuredClone(exifBundle.manifest) as {
      images: Array<{ recipeId: string; bytes: { full: number } }>;
    };
    const salmonEntry = exifManifest.images.find(
      (i) => i.recipeId === 'oven_salmon',
    )!;
    salmonEntry.bytes.full = withExifBytes.length;
    const exifReport = validateRecipeImages({
      ...exifBundle,
      manifest: exifManifest,
      files: {
        ...exifBundle.files,
        'oven_salmon.webp': withExifBytes,
      },
    });
    expect(exifReport.ok).toBe(false);
    expect(
      exifReport.errors.some((e) => e.includes('EXIF/XMP/GPS')),
    ).toBe(true);

    // 5) Rezept-Schema lehnt freie Bildpfade und URLs strikt ab
    const validRecipe = loadRawContentBundle().recipes[0]!.recipe as Record<
      string,
      unknown
    >;
    for (const badPath of [
      '../oven_salmon.webp',
      '/images/oven_salmon.webp',
      'https://images.pexels.com/photos/1/a.webp',
      'oven_salmon.webp',
    ]) {
      const parsed = recipeSchema.safeParse({ ...validRecipe, image: badPath });
      expect(parsed.success).toBe(false);
    }
  });

  it('verifies antiInflammatory classification on all 200 recipes and rejects broken references', () => {
    const base = loadRawContentBundle();
    const report = validateContentBundle(base);
    expect(report.ok).toBe(true);

    const counts = { fits: 0, fits_with_changes: 0, not_suitable: 0 };
    for (const entry of report.validated!.recipes) {
      const ai = entry.recipe.antiInflammatory;
      expect(ai).toBeDefined();
      expect(ai!.reasons.length).toBeGreaterThanOrEqual(1);
      counts[ai!.status] += 1;
      if (ai!.status === 'fits') {
        expect(ai!.changes ?? []).toHaveLength(0);
      } else {
        expect((ai!.changes ?? []).length).toBeGreaterThanOrEqual(1);
      }
    }
    expect(counts.fits).toBeGreaterThan(0);
    expect(counts.fits_with_changes).toBeGreaterThan(0);
    expect(counts.not_suitable).toBeGreaterThan(0);
    expect(counts.fits + counts.fits_with_changes + counts.not_suitable).toBe(
      200,
    );

    // Negative: unknown toFood breaks content:check
    const badToFood = cloneBundle(base);
    const thai = badToFood.recipes.find(
      (entry) => entry.folderName === 'thai_curry',
    )!;
    (
      thai.recipe as {
        antiInflammatory: {
          changes: Array<{ kind: string; toFood?: string }>;
        };
      }
    ).antiInflammatory.changes.find((c) => c.kind === 'replace')!.toFood =
      'unknown_superfood';
    const toFoodReport = validateContentBundle(badToFood);
    expect(toFoodReport.ok).toBe(false);
    expect(
      toFoodReport.errors.some((e) => e.includes('unknown_superfood')),
    ).toBe(true);

    // Negative: fromFood not present in recipe ingredients breaks content:check
    const badFromFood = cloneBundle(base);
    const oven = badFromFood.recipes.find(
      (entry) => entry.folderName === 'oven_salmon',
    )!;
    (
      oven.recipe as {
        antiInflammatory: {
          changes: Array<{ fromFood?: string }>;
        };
      }
    ).antiInflammatory.changes[0]!.fromFood = 'jasmine_rice';
    const fromFoodReport = validateContentBundle(badFromFood);
    expect(fromFoodReport.ok).toBe(false);
    expect(
      fromFoodReport.errors.some((e) => e.includes('not an ingredient')),
    ).toBe(true);

    // Negative: fits_with_changes with empty changes breaks content:check
    const emptyChanges = cloneBundle(base);
    const bircher = emptyChanges.recipes.find(
      (entry) => entry.folderName === 'birchermuesli',
    )!;
    (
      bircher.recipe as {
        antiInflammatory: { changes: unknown[] };
      }
    ).antiInflammatory.changes = [];
    const emptyReport = validateContentBundle(emptyChanges);
    expect(emptyReport.ok).toBe(false);
    expect(
      emptyReport.errors.some((e) => e.includes('antiInflammatory.changes')),
    ).toBe(true);

    // Negative: not_suitable without changes breaks content:check
    const emptyNotSuitable = cloneBundle(base);
    const bulgogi = emptyNotSuitable.recipes.find(
      (entry) => entry.folderName === 'bulgogi',
    )!;
    (
      bulgogi.recipe as {
        antiInflammatory: { changes: unknown[] };
      }
    ).antiInflammatory.changes = [];
    const notSuitableReport = validateContentBundle(emptyNotSuitable);
    expect(notSuitableReport.ok).toBe(false);
    expect(
      notSuitableReport.errors.some((e) =>
        e.includes('antiInflammatory.changes'),
      ),
    ).toBe(true);
  });

  it('enforces consistent anti-inflammatory treatment for every flagged food across all 200 recipes', () => {
    const report = validateContentBundle(loadRawContentBundle());
    expect(report.ok).toBe(true);
    const recipes = report.validated!.recipes.map((entry) => entry.recipe);
    const byId = new Map(recipes.map((r) => [r.id as string, r]));
    const violations: string[] = [];

    const isNegativeRule = (rule: string): boolean =>
      !rule.startsWith('recommended_');

    // Collect every flagged food's canonical (rule, change signature) across all recipes
    const foodRule = new Map<string, string>();
    const foodChange = new Map<string, string>();

    const serializeChange = (c: {
      readonly kind: string;
      readonly toFood?: string;
      readonly toUnit?: string;
      readonly amountFactor?: number;
      readonly hint: string;
    }): string =>
      JSON.stringify({
        kind: c.kind,
        toFood: c.toFood ?? null,
        toUnit: c.toUnit ?? null,
        amountFactor: c.amountFactor ?? null,
        hint: c.hint,
      });

    for (const recipe of recipes) {
      const ai = recipe.antiInflammatory!;
      const negReasons = ai.reasons.filter((r) => isNegativeRule(r.rule));
      const changeByFrom = new Map(
        (ai.changes ?? [])
          .filter((c) => c.fromFood !== undefined)
          .map((c) => [c.fromFood as string, c]),
      );

      for (const reason of negReasons) {
        if (!reason.food) continue;
        const fid = reason.food as string;
        const prevRule = foodRule.get(fid);
        if (prevRule !== undefined && reason.rule !== prevRule) {
          violations.push(
            `${recipe.id}: food "${fid}" rule mismatch (${reason.rule} vs ${prevRule})`,
          );
        } else if (prevRule === undefined) {
          foodRule.set(fid, reason.rule);
        }

        const ch = changeByFrom.get(fid);
        if (!ch) {
          violations.push(
            `${recipe.id}: flagged food "${fid}" must declare a concrete change`,
          );
          continue;
        }
        const sig = serializeChange(ch);
        const prevSig = foodChange.get(fid);
        if (prevSig !== undefined && sig !== prevSig) {
          violations.push(
            `${recipe.id}: food "${fid}" change mismatch (${sig} vs ${prevSig})`,
          );
        } else if (prevSig === undefined) {
          foodChange.set(fid, sig);
        }
      }
    }

    // Verify every recipe applies the exact same rule, change, and status derivation
    for (const recipe of recipes) {
      const ai = recipe.antiInflammatory!;
      const negReasons = ai.reasons.filter((r) => isNegativeRule(r.rule));
      const negByFood = new Map(
        negReasons
          .filter((r) => r.food !== undefined)
          .map((r) => [r.food as string, r.rule]),
      );
      const changeByFrom = new Map(
        (ai.changes ?? [])
          .filter((c) => c.fromFood !== undefined)
          .map((c) => [c.fromFood as string, c]),
      );

      const uniqueIngredients = new Set(
        recipe.ingredients.map((i) => i.food as string),
      );
      for (const fid of uniqueIngredients) {
        const expectedRule = foodRule.get(fid);
        if (expectedRule !== undefined) {
          if (negByFood.get(fid) !== expectedRule) {
            violations.push(
              `${recipe.id}: contains flagged food "${fid}" and must flag it with "${expectedRule}"`,
            );
          }
          const ch = changeByFrom.get(fid);
          if (!ch) {
            violations.push(
              `${recipe.id}: contains flagged food "${fid}" and must include its change`,
            );
          } else if (serializeChange(ch) !== foodChange.get(fid)) {
            violations.push(
              `${recipe.id}: food "${fid}" change differs from canonical treatment`,
            );
          }
        }
      }

      // fried_cooking reason <-> method change 1:1
      const hasFried = negReasons.some((r) => r.rule === 'fried_cooking');
      const methodChanges = (ai.changes ?? []).filter(
        (c) => c.kind === 'method',
      );
      if (methodChanges.length !== (hasFried ? 1 : 0)) {
        violations.push(
          `${recipe.id}: fried_cooking must match method change count`,
        );
      }

      // Consistent status derivation from negative reasons:
      // processed meat or red meat alone stays adaptable (fits_with_changes);
      // not_suitable only when processed meat + 2+ other issues OR red meat + added sugar/frying + 1+ other issue
      const hasProcessedMeat = negReasons.some(
        (r) => r.rule === 'processed_meat',
      );
      const hasRedMeat = negReasons.some((r) => r.rule === 'red_meat');
      const hasSugarOrFried = negReasons.some(
        (r) => r.rule === 'added_sugar' || r.rule === 'fried_cooking',
      );
      const expectedStatus =
        negReasons.length === 0
          ? 'fits'
          : (hasProcessedMeat && negReasons.length >= 3) ||
              (hasRedMeat && negReasons.length >= 3 && hasSugarOrFried)
            ? 'not_suitable'
            : 'fits_with_changes';
      if (ai.status !== expectedStatus) {
        violations.push(
          `${recipe.id}: expected ${expectedStatus} (got ${ai.status}) for reasons ${JSON.stringify(negReasons)}`,
        );
      }

      // Lean protein swaps only (never swap to chicken_thigh)
      for (const ch of ai.changes ?? []) {
        if (ch.toFood === 'chicken_thigh') {
          violations.push(
            `${recipe.id}: avoid swapping to fattier cut chicken_thigh`,
          );
        }
      }
    }

    expect(violations).toEqual([]);

    // Gluten-free rice-noodle / rice-cake dishes without other negative flags are "fits"
    for (const id of ['tom_yum_shrimp', 'edamame_hummus', 'tuna_rice_cakes']) {
      const recipe = byId.get(id);
      expect(recipe).toBeDefined();
      expect(recipe!.antiInflammatory!.status).toBe('fits');
    }

    // Spot-check previously inconsistent pairs, cured/smoked fish, plain whey protein,
    // and adaptable processed/fatty-meat recipes reclassified as fits_with_changes
    for (const id of [
      'crepioca_chicken',
      'tapioca_egg_cheese',
      'skyr_berry_bowl',
      'skyr_berry_bark',
      'thai_curry',
      'ca_kho',
      'pho',
      'beef_fajita_bowl',
      'beef_kofta_yogurt',
      'beef_steak_vegetables',
      'smoked_salmon_bread',
      'salmon_cucumber_bites',
      'trout_potato_salad',
      'bacalhau_grao',
      'banana_protein_shake',
      'cocoa_protein_milk',
      'protein_energy_balls',
      'buckwheat_galette',
      'caldo_verde_beans',
      'feijoada_light',
      'veggie_egg_muffins',
      'kung_pao_chicken',
      'pad_kra_pao',
      'mapo_tofu',
      'bresaola_rolls',
      'bresaola_rocket_toast',
      'bundnerfleisch_crispbread',
      'mozzarella_tomato_skewers',
    ]) {
      const recipe = byId.get(id);
      expect(recipe).toBeDefined();
      expect(recipe!.antiInflammatory!.status).toBe('fits_with_changes');
    }

    // Dishes that would no longer be the same dish remain not_suitable with hints
    for (const id of [
      'alpler_magronen_light',
      'bundner_barley_soup',
      'bulgogi',
    ]) {
      const recipe = byId.get(id);
      expect(recipe).toBeDefined();
      expect(recipe!.antiInflammatory!.status).toBe('not_suitable');
      expect((recipe!.antiInflammatory!.changes ?? []).length).toBeGreaterThan(
        0,
      );
    }

    // Cured/smoked fish is never classified as "fits"
    for (const curedFish of ['smoked_salmon', 'trout_smoked', 'salt_cod']) {
      expect(foodRule.get(curedFish)).toBe('cured_smoked_fish');
    }
    expect(foodRule.get('whey_protein')).toBe('ultra_processed');
    expect(foodRule.has('rice_noodles')).toBe(false);
    expect(foodRule.has('rice_cakes')).toBe(false);
  });

  it('M1: no adapted variant or change introduces an allergen the original recipe does not have, and rice noodles / rice cakes stay untouched', () => {
    const report = validateContentBundle(loadRawContentBundle());
    expect(report.ok).toBe(true);
    const foodsById = new Map(
      report.validated!.catalog.foods.map((food) => [food.id as string, food]),
    );
    const recipesById = new Map(
      report.validated!.recipes.map((entry) => [
        entry.recipe.id as string,
        entry.recipe,
      ]),
    );
    const regressions: string[] = [];

    for (const entry of report.validated!.recipes) {
      const recipe = entry.recipe;
      const origAllergens = new Set<string>();
      const origCheck = new Set<string>();
      for (const ing of recipe.ingredients) {
        const food = foodsById.get(ing.food as string);
        for (const a of food?.allergens ?? []) origAllergens.add(a);
        for (const a of food?.allergensToCheck ?? []) origCheck.add(a);
      }

      for (const ch of recipe.antiInflammatory?.changes ?? []) {
        if (!ch.toFood) continue;
        const target = foodsById.get(ch.toFood as string);
        expect(target).toBeDefined();
        const addedAllergens = (target?.allergens ?? []).filter(
          (a) => !origAllergens.has(a),
        );
        const addedCheck = (target?.allergensToCheck ?? []).filter(
          (a) => !origAllergens.has(a) && !origCheck.has(a),
        );
        if (addedAllergens.length > 0 || addedCheck.length > 0) {
          regressions.push(
            `${recipe.id}: ${ch.fromFood}->${ch.toFood} adds allergens=${JSON.stringify(addedAllergens)} check=${JSON.stringify(addedCheck)}`,
          );
        }
      }
    }

    expect(regressions).toEqual([]);

    // Rice noodles and rice cakes are already gluten-free and must NOT be swapped in these 8 recipes
    const riceNoodleRecipes = [
      'summer_rolls',
      'pho',
      'pad_thai_chicken',
      'tom_yum_shrimp',
      'bun_chay_tofu',
      'miso_salmon',
    ] as const;
    const riceCakeRecipes = ['edamame_hummus', 'tuna_rice_cakes'] as const;

    for (const [ids, keptFood] of [
      [riceNoodleRecipes, 'rice_noodles'],
      [riceCakeRecipes, 'rice_cakes'],
    ] as const) {
      for (const rid of ids) {
        const recipe = recipesById.get(rid)!;
        expect(recipe).toBeDefined();
        const changes = recipe.antiInflammatory?.changes ?? [];
        expect(
          changes.some((ch) => ch.fromFood === keptFood),
          `${rid} must not swap ${keptFood}`,
        ).toBe(false);
        expect(
          recipe.antiInflammatory?.reasons.some((r) => r.food === keptFood),
          `${rid} must not flag ${keptFood}`,
        ).toBe(false);

        const origRow = recipe.ingredients.find((i) => i.food === keptFood);
        expect(origRow).toBeDefined();
        const adapted = adaptRecipeIngredients(
          recipe.ingredients,
          recipe.antiInflammatory?.changes,
        );
        const adaptedRow = adapted.find((i) => i.food === keptFood);
        expect(adaptedRow).toEqual(origRow);
      }
    }

    // Remaining adaptations on the 5 adaptable rice-noodle recipes still apply
    const adaptById = (rid: string) => {
      const r = recipesById.get(rid)!;
      return adaptRecipeIngredients(r.ingredients, r.antiInflammatory?.changes);
    };
    expect(adaptById('summer_rolls').some((i) => i.food === 'sugar')).toBe(
      false,
    );
    expect(
      adaptById('bun_chay_tofu').some((i) => i.food === 'maple_syrup'),
    ).toBe(false);
    expect(adaptById('miso_salmon').some((i) => i.food === 'honey')).toBe(
      false,
    );
    expect(adaptById('pad_thai_chicken').some((i) => i.food === 'sugar')).toBe(
      false,
    );
    const adaptedPho = adaptById('pho');
    expect(adaptedPho.some((i) => i.food === 'sugar')).toBe(false);
    expect(adaptedPho.some((i) => i.food === 'beef_sirloin')).toBe(false);
    expect(adaptedPho.some((i) => i.food === 'chicken_breast')).toBe(true);
    expect(adaptedPho.some((i) => i.food === 'rice_noodles')).toBe(true);
  });

  it('M3 & N2: adapted steps cover all affected recipes in 7 languages, omit removed ingredients, cook raw poultry/fish, and hint yoghurt off heat', () => {
    const report = validateContentBundle(loadRawContentBundle());
    expect(report.ok).toBe(true);
    const byId = new Map(
      report.validated!.recipes.map((entry) => [
        entry.recipe.id as string,
        entry,
      ]),
    );

    // Every M3 recipe + cured-fish & hot-yoghurt recipes carry adaptedSteps across all 7 UI languages
    const forbiddenByRecipe: Readonly<Record<string, readonly RegExp[]>> = {
      bresaola_rolls: [/\bbresaola\b/i],
      bresaola_rocket_toast: [/\bbresaola\b/i],
      mozzarella_tomato_skewers: [/\bbresaola\b/i],
      bundnerfleisch_crispbread: [/\bdried beef\b/i, /\bbündnerfleisch\b/i],
      caldo_verde_beans: [/\bchouri[cç]o\b/i, /\bchorizo\b/i, /(?<!sweet )\bpotato(?:es)?\b/i, /(?<!süss)kartoffel/i],
      feijoada_light: [/\bpork\b/i, /\bschwein/i, /\bchouri[cç]o\b/i, /\bchorizo\b/i],
      picadinho: [/\bbeef\b/i, /\brind/i, /\b30\s*(?:min|Minuten)/i],
      pad_kra_pao: [/\boyster\b/i, /\bausternsauce\b/i, /\bsugar\b/i, /\bzucker\b/i],
      pho: [/\bbeef\b/i, /\brind/i, /\bsugar\b/i, /\bzucker\b/i],
      smoked_salmon_bread: [/\bsmoked\b/i, /\bgeräuchert/i],
      salmon_cucumber_bites: [/\bsmoked\b/i, /\bgeräuchert/i],
      trout_potato_salad: [/\btrout\b/i, /\bforelle\b/i, /(?<!sweet )\bpotato(?:es)?\b/i, /(?<!süss)kartoffel/i],
      tikka_masala_light: [/\bcream\b/i, /\brahm\b/i],
      zurich_geschnetzeltes: [/\bcream\b/i, /\brahm\b/i, /\bcornflour\b/i, /\bmaisstärke\b/i],
    };

    for (const [rid, patterns] of Object.entries(forbiddenByRecipe)) {
      const entry = byId.get(rid);
      expect(entry).toBeDefined();
      for (const lang of EXPECTED_RECIPE_UI_LANGS) {
        const adapted = entry!.locales[lang]?.adaptedSteps;
        expect(adapted, `${rid}/${lang} adaptedSteps`).toBeDefined();
        expect(adapted!.length).toBeGreaterThanOrEqual(3);
      }
      const combinedEnDe = [
        ...(entry!.locales.en?.adaptedSteps ?? []),
        ...(entry!.locales.de?.adaptedSteps ?? []),
      ].join('\n');
      for (const pat of patterns) {
        expect(combinedEnDe, `${rid} should not match ${pat}`).not.toMatch(pat);
      }
    }

    // No-cook chicken swaps explicitly instruct cooking the chicken thoroughly first
    for (const rid of [
      'bresaola_rolls',
      'bresaola_rocket_toast',
      'mozzarella_tomato_skewers',
      'bundnerfleisch_crispbread',
    ]) {
      const enFirst = byId.get(rid)!.locales.en!.adaptedSteps![0]!;
      expect(enFirst).toMatch(/cook/i);
      expect(enFirst).toMatch(/chicken/i);
      const deFirst = byId.get(rid)!.locales.de!.adaptedSteps![0]!;
      expect(deFirst).toMatch(/durchgaren/i);
    }

    // N2: hot-sauce yoghurt swaps carry the off-heat hint across all 3 recipes
    for (const rid of [
      'tikka_masala_light',
      'zurich_geschnetzeltes',
      'bundner_barley_soup',
    ]) {
      const ch = byId
        .get(rid)!
        .recipe.antiInflammatory!.changes!.find(
          (c) => c.fromFood === 'cooking_cream',
        );
      expect(ch?.toFood).toBe('greek_yogurt');
      expect(ch?.hint).toBe('swap_yogurt_off_heat');
    }
  });
});
