import { afterEach, describe, expect, it, rstest } from '@rstest/core';
import {
  DEFAULT_PROFILE,
  WEIGHT_LOG_MAX_ENTRIES,
  asFoodId,
  asRecipeId,
  coerceQtyHave,
  coerceShoppingItem,
  SHARE_IMPORT_ROUTE,
  emptyReceivedDocument,
  emptyShareHistory,
  encodeShareImport,
  parsePlanExportBundle,
  parseShopImport,
  todayLocalIso,
  type Profile,
  type Settings,
  type ShoppingItem,
} from '../domain/index.ts';
import {
  encodeShoppingListFragment,
  formatShareText,
  groupItems,
} from '../shopping/index.ts';
import {
  CURRENT_DB_VERSION,
  EDOVITA_MIGRATIONS,
  EDOVITA_SCHEMA_V1,
  DexieJournalRepository,
  DexieProfileRepository,
  EdovitaDb,
  MemoryJournalRepository,
  MemoryProfileRepository,
  StorageOperationError,
  coerceSettings,
  createDexieStorage,
  createMemoryStorage,
  exportAll,
  exportPlanTransferBundle,
  importAll,
  importPlanTransferBundle,
  isStorageQuotaError,
  settingsSchema,
  toGenericStorageError,
  wipeAll,
  type DexieStorageBundle,
  type SchemaMigration,
  type StorageBundle,
} from './index.ts';

const createdDbs: EdovitaDb[] = [];
let seq = 0;

function nextDbName(prefix: string): string {
  seq += 1;
  return `edovita_${prefix}_${seq}_${Date.now()}`;
}

afterEach(async () => {
  if (rstest.isFakeTimers()) {
    rstest.useRealTimers();
  }
  window.localStorage.clear();
  while (createdDbs.length > 0) {
    const db = createdDbs.pop()!;
    await db.delete();
  }
});

describe('Speicher: Neuladen, Coercion, Export/Import/Wipe und Migrationen (E3)', () => {
  it('Daten überleben Neuladen (IndexedDB schliessen und neu öffnen)', async () => {
    const dbName = nextDbName('reload');
    const first: DexieStorageBundle = createDexieStorage(dbName);

    const item: ShoppingItem = {
      id: 'item_1',
      food: asFoodId('salmon'),
      amount: 300,
      unit: 'g',
      state: 'cart',
      fromRecipes: [asRecipeId('oven_salmon')],
      addedAt: '2026-11-23T12:00:00.000Z',
    };

    await first.settings.set({
      uiLang: 'de',
      secondLang: 'ja',
      theme: 'dark',
      sound: false,
      hymn: 'H4',
    });
    await first.shopping.upsert(item);
    await first.ratings.setRating('oven_salmon', 5);
    await first.ratings.setSaved('oven_salmon', true);

    first.db.close();

    // Simuliertes Neuladen: neue Dexie-Instanz auf derselben IndexedDB
    const reopened: DexieStorageBundle = createDexieStorage(dbName);
    createdDbs.push(reopened.db);

    expect(await reopened.settings.get()).toEqual({
      uiLang: 'de',
      secondLang: 'ja',
      theme: 'dark',
      sound: false,
      hymn: 'H4',
    });
    expect(await reopened.shopping.list()).toEqual([item]);
    expect(await reopened.ratings.getRating('oven_salmon')).toBe(5);
    expect(await reopened.ratings.isSaved('oven_salmon')).toBe(true);
  });

  it('coerceSettings normalisiert manipulierte DB-Werte sicher auf Standardwerte (F1, F3a)', async () => {
    const dbName = nextDbName('coerce');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    // Direkt manipulierte Rohdaten in IndexedDB schreiben
    await storage.db.settings.put({
      key: 'current',
      value: {
        uiLang: 'ja', // not legalApproved -> fallback en
        secondLang: 'vi', // nicht in registry.secondary -> null
        theme: 'invalid-theme',
        sound: 'nein',
        hymn: 'H99',
      } as unknown as Settings,
    });

    expect(await storage.settings.get()).toEqual({
      uiLang: 'en',
      secondLang: null,
      theme: 'system',
      sound: true,
      hymn: 'H1',
    });

    // Auch direkte Funktionsprüfung inklusive Prototype-Schlüsseln
    expect(
      coerceSettings({
        uiLang: 'constructor',
        secondLang: '__proto__',
        theme: 'light',
        sound: false,
        hymn: 'H5',
      }),
    ).toEqual({
      uiLang: 'en',
      secondLang: null,
      theme: 'light',
      sound: false,
      hymn: 'H5',
    });

    expect(
      coerceSettings({
        uiLang: 'fr',
        secondLang: null,
        theme: 'light',
        sound: false,
        hymn: 'H5',
      }),
    ).toMatchObject({ uiLang: 'fr' });

    expect(
      settingsSchema.safeParse({
        uiLang: 'fr',
        secondLang: null,
        theme: 'system',
        sound: true,
        hymn: 'H1',
      }).success,
    ).toBe(true);
    expect(
      settingsSchema.safeParse({
        uiLang: 'ja',
        secondLang: null,
        theme: 'system',
        sound: true,
        hymn: 'H1',
      }).success,
    ).toBe(false);
    expect(
      settingsSchema.safeParse({
        uiLang: 'de',
        secondLang: 'vi',
        theme: 'system',
        sound: true,
        hymn: 'H1',
      }).success,
    ).toBe(false);
  });

  it('Export -> Alles löschen (wipeAll) -> Import stellt alle Daten wieder her', async () => {
    const dbName = nextDbName('roundtrip');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    window.localStorage.setItem('edovita.theme', 'dark');
    window.localStorage.setItem('edovita.lang', 'de');
    window.localStorage.setItem('unrelated.key', 'keep-me');

    const item: ShoppingItem = {
      id: 'item_oats',
      food: asFoodId('oats'),
      amount: 120,
      unit: 'g',
      state: 'home',
      fromRecipes: [asRecipeId('birchermuesli')],
      addedAt: '2026-11-23T08:00:00.000Z',
    };

    await storage.settings.set({
      uiLang: 'de',
      secondLang: 'pt',
      theme: 'dark',
      sound: false,
      hymn: 'H5',
    });
    await storage.shopping.upsert(item);
    await storage.ratings.setRating('birchermuesli', 5);
    await storage.ratings.setSaved('birchermuesli', true);

    const exported = await exportAll(storage, {
      now: () => new Date('2026-11-23T12:00:00.000Z'),
    });
    expect(exported.format).toBe(1);
    expect(exported.exportedAt).toBe('2026-11-23T12:00:00.000Z');
    const serialized = JSON.stringify(exported);

    // Alles löschen (IndexedDB + edovita.* in localStorage)
    await wipeAll(storage, { db: storage.db });

    expect(window.localStorage.getItem('edovita.theme')).toBeNull();
    expect(window.localStorage.getItem('edovita.lang')).toBeNull();
    expect(window.localStorage.getItem('unrelated.key')).toBe('keep-me');
    expect(await storage.shopping.list()).toEqual([]);
    expect(await storage.ratings.listRatings()).toEqual({});
    expect(await storage.ratings.listSaved()).toEqual([]);
    expect(await storage.settings.get()).toEqual({
      uiLang: 'en',
      secondLang: null,
      theme: 'system',
      sound: true,
      hymn: 'H1',
    });

    // Import stellt alles wieder her
    const imported = await importAll(storage, serialized);
    expect(imported.ok).toBe(true);
    expect(await storage.settings.get()).toEqual({
      uiLang: 'de',
      secondLang: 'pt',
      theme: 'dark',
      sound: false,
      hymn: 'H5',
    });
    expect(await storage.shopping.list()).toEqual([item]);
    expect(await storage.ratings.listRatings()).toEqual({ birchermuesli: 5 });
    expect(await storage.ratings.listSaved()).toEqual(['birchermuesli']);
  });

  it('lehnt ungültige Importe ab ohne bestehende Daten zu verändern', async () => {
    const dbName = nextDbName('invalid_import');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    await storage.settings.set({
      uiLang: 'de',
      secondLang: 'ja',
      theme: 'light',
      sound: true,
      hymn: 'H1',
    });

    // Kaputtes JSON
    expect(await importAll(storage, '{ungültiges json')).toEqual({
      ok: false,
      error: 'parse',
    });

    // Falsche Format-Version
    expect(
      await importAll(storage, {
        format: 99,
        exportedAt: '2026-11-23T12:00:00.000Z',
        data: {},
      }),
    ).toEqual({ ok: false, error: 'schema' });

    // Unfreigegebene UI-Sprache (F1)
    expect(
      await importAll(storage, {
        format: 1,
        exportedAt: '2026-11-23T12:00:00.000Z',
        data: {
          settings: {
            uiLang: 'ja',
            secondLang: null,
            theme: 'dark',
            sound: false,
            hymn: 'H1',
          },
        },
      }),
    ).toEqual({ ok: false, error: 'schema' });

    // Ungültige Zweitsprache nicht in registry.secondary (F3a)
    expect(
      await importAll(storage, {
        format: 1,
        exportedAt: '2026-11-23T12:00:00.000Z',
        data: {
          settings: {
            uiLang: 'de',
            secondLang: 'vi',
            theme: 'dark',
            sound: false,
            hymn: 'H1',
          },
        },
      }),
    ).toEqual({ ok: false, error: 'schema' });

    // Prototype-Schlüssel in ratings
    expect(
      await importAll(
        storage,
        '{"format":1,"exportedAt":"2026-11-23T12:00:00.000Z","data":{"ratings":{"__proto__":5}}}',
      ),
    ).toEqual({ ok: false, error: 'schema' });

    // Bestehende Daten blieben vollständig unberührt
    expect(await storage.settings.get()).toEqual({
      uiLang: 'de',
      secondLang: 'ja',
      theme: 'light',
      sound: true,
      hymn: 'H1',
    });
  });

  it('Migrationstest-Gerüst: führt Dexie version(1) -> version(2).upgrade() sauber auf Altdaten aus', async () => {
    const dbName = nextDbName('migration');

    // 1. Altdaten in v1 anlegen
    const v1Db = new EdovitaDb(dbName, [
      { version: 1, stores: { ...EDOVITA_SCHEMA_V1 } },
    ]);
    await v1Db.settings.put({
      key: 'current',
      value: {
        uiLang: 'de',
        secondLang: null,
        theme: 'system',
        sound: true,
        hymn: 'H1',
      },
    });
    v1Db.close();

    // 2. Beispiel-v2-Migration über das Gerüst anwenden (z. B. Standard-Zweitsprache auf Altdatensatz setzen)
    const migrationsV2: SchemaMigration[] = [
      { version: 1, stores: { ...EDOVITA_SCHEMA_V1 } },
      {
        version: 2,
        stores: { ...EDOVITA_SCHEMA_V1 },
        upgrade: async (tx) => {
          await tx
            .table('settings')
            .toCollection()
            .modify((row: { key: string; value: Settings }) => {
              if (row.value.secondLang === null) {
                row.value.secondLang = 'en';
              }
            });
        },
      },
    ];

    const v2Db = new EdovitaDb(dbName, migrationsV2);
    createdDbs.push(v2Db);

    const migrated = await v2Db.settings.get('current');
    expect(migrated?.value.uiLang).toBe('de');
    expect(migrated?.value.secondLang).toBe('en');
  });

  it('E5b Dexie-Migration v1 -> v2: ergänzt fehlendes qtyHave mit 0 und deckelt/bereinigt Altwerte (Issue #31)', async () => {
    const dbName = nextDbName('migration_v2_qtyhave');

    // 1. Altdaten in v1 (ohne qtyHave sowie mit ungültigen/übergrossen Werten) schreiben
    const v1Db = new EdovitaDb(dbName, [
      { version: 1, stores: { ...EDOVITA_SCHEMA_V1 } },
    ]);
    await v1Db.shopping.bulkPut([
      {
        id: 'old_no_have',
        food: asFoodId('broccoli'),
        amount: 400,
        unit: 'g',
        state: 'open',
        fromRecipes: [asRecipeId('oven_salmon')],
        addedAt: '2026-11-23T08:00:00.000Z',
      },
      {
        id: 'old_over_cap',
        food: asFoodId('oats'),
        amount: 100,
        unit: 'g',
        qtyHave: 999,
        state: 'open',
        fromRecipes: [],
        addedAt: '2026-11-23T08:01:00.000Z',
      },
      {
        id: 'old_negative',
        food: asFoodId('garlic'),
        amount: 4,
        unit: 'pc',
        qtyHave: -5,
        state: 'open',
        fromRecipes: [],
        addedAt: '2026-11-23T08:02:00.000Z',
      },
      {
        id: 'old_corrupt',
        food: asFoodId('salt'),
        amount: 10,
        unit: 'g',
        qtyHave: 'kaputt' as unknown as number,
        state: 'open',
        fromRecipes: [],
        addedAt: '2026-11-23T08:03:00.000Z',
      },
    ]);
    v1Db.close();

    // 2. Mit produktiven EDOVITA_MIGRATIONS (v2) öffnen
    expect(EDOVITA_MIGRATIONS.some((m) => m.version === 2)).toBe(true);
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    const list = await storage.shopping.list();
    const byId = new Map(list.map((it) => [it.id, it]));
    expect(byId.get('old_no_have')?.qtyHave).toBe(0);
    expect(byId.get('old_over_cap')?.qtyHave).toBe(100);
    expect(byId.get('old_negative')?.qtyHave).toBe(0);
    expect(byId.get('old_corrupt')?.qtyHave).toBe(0);
  });

  it('E5b coerceQtyHave & coerceShoppingItem bereinigen negative Werte, NaN, Strings und 1e9 und deckeln auf Bedarf', () => {
    expect(coerceQtyHave(undefined)).toBe(0);
    expect(coerceQtyHave(-5, 100)).toBe(0);
    expect(coerceQtyHave(Number.NaN, 100)).toBe(0);
    expect(coerceQtyHave(Number.POSITIVE_INFINITY, 100)).toBe(0);
    expect(coerceQtyHave('50', 100)).toBe(0);
    expect(coerceQtyHave(1e9, 100)).toBe(0);
    expect(coerceQtyHave(1e9)).toBe(0);
    expect(coerceQtyHave(250, 100)).toBe(100);
    expect(coerceQtyHave(50, 100)).toBe(50);

    const coercedNeg = coerceShoppingItem({
      id: 'item_neg',
      food: 'oats',
      amount: 100,
      unit: 'g',
      qtyHave: -10,
      state: 'open',
      fromRecipes: [],
      addedAt: '2026-11-24T10:00:00.000Z',
    });
    expect(coercedNeg?.qtyHave).toBe(0);

    const coercedStr = coerceShoppingItem({
      id: 'item_str',
      food: 'oats',
      amount: 100,
      unit: 'g',
      qtyHave: 'abc',
      state: 'open',
      fromRecipes: [],
      addedAt: '2026-11-24T10:00:00.000Z',
    });
    expect(coercedStr?.qtyHave).toBe(0);

    const coercedHuge = coerceShoppingItem({
      id: 'item_huge',
      food: 'oats',
      amount: 100,
      unit: 'g',
      qtyHave: 1e9,
      state: 'open',
      fromRecipes: [],
      addedAt: '2026-11-24T10:00:00.000Z',
    });
    expect(coercedHuge?.qtyHave).toBe(0);

    const coercedOverCap = coerceShoppingItem({
      id: 'item_over',
      food: 'oats',
      amount: 100,
      unit: 'g',
      qtyHave: 250,
      state: 'open',
      fromRecipes: [],
      addedAt: '2026-11-24T10:00:00.000Z',
    });
    expect(coercedOverCap?.qtyHave).toBe(100);

    const coercedNan = coerceShoppingItem({
      id: 'item_nan',
      food: 'oats',
      amount: 100,
      unit: 'g',
      qtyHave: Number.NaN,
      state: 'open',
      fromRecipes: [],
      addedAt: '2026-11-24T10:00:00.000Z',
    });
    expect(coercedNan?.qtyHave).toBe(0);
  });

  it('G2: importAll läuft atomar in einer Dexie-Transaktion – Fehler mitten im Import lässt Altbestand unverändert', async () => {
    const dbName = nextDbName('tx_rollback');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    const existingItem: ShoppingItem = {
      id: 'item_keep',
      food: asFoodId('broccoli'),
      amount: 400,
      unit: 'g',
      state: 'home',
      fromRecipes: [asRecipeId('oven_salmon')],
      addedAt: '2026-11-23T08:00:00.000Z',
    };

    await storage.settings.set({
      uiLang: 'de',
      secondLang: 'pt',
      theme: 'dark',
      sound: false,
      hymn: 'H5',
    });
    await storage.shopping.upsert(existingItem);
    await storage.ratings.setRating('oven_salmon', 5);
    await storage.ratings.setSaved('oven_salmon', true);

    // Fehler mitten in der Transaktion (nach settings/shopping/ratings, beim Schreiben von saved) erzwingen
    const origBulkPut = storage.db.saved.bulkPut.bind(storage.db.saved);
    storage.db.saved.bulkPut = (() => {
      const err = new Error('Simulated QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    }) as typeof storage.db.saved.bulkPut;

    try {
      const res = await importAll(storage, {
        format: 1,
        exportedAt: '2026-11-23T15:00:00.000Z',
        data: {
          settings: {
            uiLang: 'en',
            secondLang: 'ja',
            theme: 'light',
            sound: true,
            hymn: 'H1',
          },
          shopping: [
            {
              id: 'item_new',
              food: asFoodId('salmon'),
              amount: 300,
              unit: 'g',
              state: 'open',
              fromRecipes: [asRecipeId('oven_salmon')],
              addedAt: '2026-11-23T15:00:00.000Z',
            },
          ],
          ratings: { pho: 4 },
          saved: ['pho'],
        },
      });

      expect(res).toEqual({ ok: false, error: 'write' });
    } finally {
      storage.db.saved.bulkPut = origBulkPut;
    }

    // Alle vier Tabellen müssen durch das Dexie-Transaktions-Rollback vollständig unverändert sein
    expect(await storage.settings.get()).toEqual({
      uiLang: 'de',
      secondLang: 'pt',
      theme: 'dark',
      sound: false,
      hymn: 'H5',
    });
    expect(await storage.shopping.list()).toEqual([existingItem]);
    expect(await storage.ratings.listRatings()).toEqual({ oven_salmon: 5 });
    expect(await storage.ratings.listSaved()).toEqual(['oven_salmon']);
  });

  it('migriert Bestandsdaten von Schema-Version 2 sauber auf Version 4 (plan-Tabelle leer, Altbestand erhalten)', async () => {
    const dbName = nextDbName('mig_v2_v4');

    // Altdatenbank in Version 2 anlegen
    const oldDb = new EdovitaDb(
      dbName,
      EDOVITA_MIGRATIONS.filter((m) => m.version <= 2),
    );
    await oldDb.settings.put({
      key: 'current',
      value: {
        uiLang: 'de',
        secondLang: 'pt',
        theme: 'dark',
        sound: true,
        hymn: 'H1',
      },
    });
    await oldDb.ratings.put({ recipeId: 'pho', stars: 5 });
    oldDb.close();

    // Open with current v5 schema
    const upgraded = createDexieStorage(dbName);
    createdDbs.push(upgraded.db);

    expect(upgraded.db.verno).toBe(CURRENT_DB_VERSION);
    expect((await upgraded.settings.get()).uiLang).toBe('de');
    expect(await upgraded.ratings.getRating('pho')).toBe(5);
    expect(await upgraded.plan.get()).toEqual({ days: 5, items: [] });
  });

  it('migriert Bestandsdaten von Schema-Version 3 auf Version 4 (qtyExtra/recipesExtra & qtyHave-Deckelung)', async () => {
    const dbName = nextDbName('mig_v3_v4');

    const oldDb = new EdovitaDb(
      dbName,
      EDOVITA_MIGRATIONS.filter((m) => m.version <= 3),
    );
    await oldDb.shopping.put({
      id: 'potato__g',
      food: asFoodId('potato'),
      amount: 300,
      unit: 'g',
      qtyHave: 500, // grösser als Bedarf -> wird in v4 auf 300 gedeckelt
      state: 'open',
      fromRecipes: [asRecipeId('oven_salmon')],
      addedAt: '2026-11-24T12:00:00.000Z',
    });
    oldDb.close();

    const upgraded = createDexieStorage(dbName);
    createdDbs.push(upgraded.db);

    expect(upgraded.db.verno).toBe(CURRENT_DB_VERSION);
    const list = await upgraded.shopping.list();
    expect(list).toHaveLength(1);
    const potato = list[0]!;
    expect(potato.qtyPlan).toBe(0);
    expect(potato.qtyExtra).toBe(300);
    expect(potato.recipesPlan).toEqual([]);
    expect(potato.recipesExtra).toEqual([asRecipeId('oven_salmon')]);
    expect(potato.qtyHave).toBe(300);
    expect(potato.state).toBe('home');
  });

  it('F1b: importPlanTransferBundle läuft echt transaktional über Dexie für Plan + Liste + Status und lässt Altbestand bei Fehler unverändert', async () => {
    const dbName = nextDbName('f1b_plan_tx');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    const fixedNow = new Date();
    const today = `${fixedNow.getFullYear()}-${String(fixedNow.getMonth() + 1).padStart(2, '0')}-${String(fixedNow.getDate()).padStart(2, '0')}`;

    const initialPlan = {
      days: 4,
      items: [
        {
          id: 'pinit01',
          date: today,
          slot: 'breakfast' as const,
          recipeId: asRecipeId('birchermuesli'),
          portions: 2,
        },
      ],
    };
    const initialShopping = [
      {
        id: 'oats__g',
        food: asFoodId('oats'),
        amount: 100,
        unit: 'g' as const,
        qtyPlan: 100,
        qtyExtra: 0,
        qtyHave: 40,
        state: 'open' as const,
        fromRecipes: [asRecipeId('birchermuesli')],
        recipesPlan: [asRecipeId('birchermuesli')],
        recipesExtra: [],
        addedAt: fixedNow.toISOString(),
      },
    ];
    await storage.plan.set(initialPlan, fixedNow);
    await storage.shopping.replaceAll(initialShopping);

    // Rundreise: Export erzeugt edovita-prototype-export mit Plan + shopItems + shopStatus ohne Körperdaten
    const exported = await exportPlanTransferBundle(storage, { now: fixedNow });
    expect(exported.v).toBe(1);
    expect(exported.kind).toBe('edovita-prototype-export');
    expect(exported.plan).toEqual(initialPlan);
    expect(exported.shopItems).toHaveLength(1);
    expect(exported.shopItems?.[0]?.id).toBe('oats');
    expect(exported.shopItems?.[0]?.qtyHave).toBe(40);
    expect(exported.shopStatus?.['oats\0g']).toBe('open');
    expect('settings' in exported).toBe(false);
    expect('profile' in exported).toBe(false);

    // Altes Bündel ohne `plan`, aber mit gültigen `shopItems` aktualisiert die Liste und lässt Plan unberührt
    const legacyShopOnly = JSON.stringify({
      v: 1,
      kind: 'edovita-prototype-export',
      shopItems: [
        {
          id: 'broccoli',
          unit: 'g',
          qtyPlan: 0,
          qtyExtra: 200,
          qtyHave: 0,
          recipesPlan: [],
          recipesExtra: ['oven_salmon'],
        },
      ],
      shopStatus: { 'broccoli\0g': 'cart' },
    });
    const legacyRes = await importPlanTransferBundle(storage, legacyShopOnly, {
      now: fixedNow,
    });
    expect(legacyRes.ok).toBe(true);
    expect(await storage.plan.get(fixedNow)).toEqual(initialPlan);
    const afterLegacyShop = await storage.shopping.list();
    expect(afterLegacyShop.find((it) => it.food === 'broccoli')?.state).toBe(
      'cart',
    );

    // Altbestand vor Rollback-Test wieder herstellen
    await storage.shopping.replaceAll(initialShopping);

    // Simulierter Fehler mitten in der Dexie-Transaktion -> Rollback lässt Plan UND Einkaufsliste unverändert
    const nextBundle = JSON.stringify({
      v: 1,
      kind: 'edovita-prototype-export',
      plan: {
        days: 7,
        items: [
          {
            id: 'pnext01',
            date: today,
            slot: 'dinner',
            recipeId: 'oven_salmon',
            portions: 4,
          },
        ],
      },
      shopItems: [
        {
          id: 'potato',
          unit: 'g',
          qtyPlan: 1000,
          qtyExtra: 0,
          qtyHave: 250,
          recipesPlan: ['oven_salmon'],
          recipesExtra: [],
        },
      ],
      shopStatus: { 'potato\0g': 'open' },
    });

    const origPut = storage.db.plan.put.bind(storage.db.plan);
    storage.db.plan.put = (() => {
      const err = new Error('Simulated Dexie write error');
      err.name = 'QuotaExceededError';
      throw err;
    }) as typeof storage.db.plan.put;

    try {
      const failed = await importPlanTransferBundle(storage, nextBundle, {
        now: fixedNow,
      });
      expect(failed).toEqual({ ok: false, error: 'write' });
    } finally {
      storage.db.plan.put = origPut;
    }

    expect(await storage.plan.get(fixedNow)).toEqual(initialPlan);
    expect(await storage.shopping.list()).toEqual(initialShopping);

    // Ohne Fehler übernimmt der Import Plan + Einkaufsliste + Teilmenge atomar
    const applied = await importPlanTransferBundle(storage, nextBundle, {
      now: fixedNow,
    });
    expect(applied.ok).toBe(true);
    expect(await storage.plan.get(fixedNow)).toEqual({
      days: 7,
      items: [
        {
          id: 'pnext01',
          date: today,
          slot: 'dinner',
          recipeId: asRecipeId('oven_salmon'),
          portions: 4,
        },
      ],
    });
    const importedShop = await storage.shopping.list();
    const importedPotato = importedShop.find((it) => it.food === 'potato');
    expect(importedPotato?.qtyPlan).toBe(1000);
    expect(importedPotato?.qtyHave).toBe(250);
  });
});

describe('E17b: Profile & weight journal storage, v4 -> v5 migration, G1/G2 safety, and G-data isolation', () => {
  const fixedNow = new Date(2026, 10, 29, 12, 0, 0);

  const sampleProfile: Profile = {
    id: 'primary',
    name: 'Test Profile',
    birthDate: '1991-06-18',
    sexForCalc: 'f',
    heightCm: 168,
    currentWeightKg: 71.5,
    targetWeightKg: 64,
    goal: 'lose',
    pace: 'custom_kcal',
    customKcal: 1150,
    customKcalConfirmedAt: '2026-11-28T08:30:00.000Z',
    customKcalConfirmedAtKcal: 1150,
    proteinTargetG: 120,
    onboardingComplete: true,
    pregnancySelfReport: true,
    eatingDisorderRiskSelfReport: false,
  };

  it('migrates Dexie v4 through the current schema: preserves v4 tables and starts profile, weightLog, and shareHistory empty', async () => {
    const dbName = nextDbName('mig_v4_v5');
    const today = todayLocalIso(fixedNow);

    // 1. Seed a v4 database with settings, shopping, ratings, saved, and plan
    const v4Db = new EdovitaDb(
      dbName,
      EDOVITA_MIGRATIONS.filter((m) => m.version <= 4),
    );
    await v4Db.settings.put({
      key: 'current',
      value: {
        uiLang: 'de',
        secondLang: 'ja',
        theme: 'dark',
        sound: false,
        hymn: 'H5',
      },
    });
    await v4Db.shopping.put({
      id: 'oats__g',
      food: asFoodId('oats'),
      amount: 200,
      unit: 'g',
      qtyPlan: 200,
      qtyExtra: 0,
      qtyHave: 50,
      state: 'open',
      fromRecipes: [asRecipeId('birchermuesli')],
      recipesPlan: [asRecipeId('birchermuesli')],
      recipesExtra: [],
      addedAt: '2026-11-28T10:00:00.000Z',
    });
    await v4Db.ratings.put({ recipeId: 'birchermuesli', stars: 5 });
    await v4Db.saved.put({
      recipeId: 'birchermuesli',
      savedAt: '2026-11-28T10:00:00.000Z',
    });
    await v4Db.plan.put({
      key: 'current',
      value: {
        days: 5,
        items: [
          {
            id: 'pv4001',
            date: today,
            slot: 'breakfast',
            recipeId: asRecipeId('birchermuesli'),
            portions: 2,
          },
        ],
      },
    });
    v4Db.close();

    // 2. Open with the current schema (v5 health tables, then v6 share history).
    const upgraded = createDexieStorage(dbName);
    createdDbs.push(upgraded.db);

    expect(upgraded.db.verno).toBe(CURRENT_DB_VERSION);
    expect(await upgraded.settings.get()).toEqual({
      uiLang: 'de',
      secondLang: 'ja',
      theme: 'dark',
      sound: false,
      hymn: 'H5',
    });
    expect(await upgraded.shopping.list()).toHaveLength(1);
    expect(await upgraded.ratings.getRating('birchermuesli')).toBe(5);
    expect(await upgraded.ratings.isSaved('birchermuesli')).toBe(true);
    expect((await upgraded.plan.get(fixedNow)).items).toHaveLength(1);

    // New v5 tables start empty / incomplete profile
    expect(await upgraded.profile.getStored(fixedNow)).toBeNull();
    expect(await upgraded.profile.get(fixedNow)).toEqual(DEFAULT_PROFILE);
    expect(await upgraded.journal.listWeights(fixedNow)).toEqual([]);
    expect(await upgraded.shareHistory.get()).toEqual(emptyShareHistory());

    // Writing G-data onto the migrated DB persists cleanly across reload
    await upgraded.profile.set(sampleProfile, fixedNow);
    await upgraded.journal.putWeight({ date: today, kg: 71.5 }, fixedNow);
    upgraded.db.close();

    const reopened = createDexieStorage(dbName);
    createdDbs.push(reopened.db);
    expect(await reopened.profile.getStored(fixedNow)).toEqual(sampleProfile);
    expect(await reopened.journal.listWeights(fixedNow)).toEqual([
      { date: today, kg: 71.5 },
    ]);
    // Health data must NEVER touch localStorage
    expect(window.localStorage.length).toBe(0);
  });

  it('exportAll -> wipeAll -> importAll round-trips profile and weightLog atomically and clears IndexedDB & localStorage', async () => {
    const dbName = nextDbName('e17b_roundtrip');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    window.localStorage.setItem('edovita.lang', 'de');
    window.localStorage.setItem('other.app', 'stay');

    await storage.profile.set(sampleProfile, fixedNow);
    await storage.journal.putWeight({ date: '2026-11-27', kg: 72.1 }, fixedNow);
    await storage.journal.putWeight({ date: '2026-11-29', kg: 71.5 }, fixedNow);

    // Health data never written to localStorage
    expect(window.localStorage.getItem('edovita.profile')).toBeNull();
    expect(window.localStorage.getItem('edovita.weightLog')).toBeNull();

    const exported = await exportAll(storage, { now: () => fixedNow });
    expect(exported.data.profile).toEqual(sampleProfile);
    expect(exported.data.weightLog).toEqual([
      { date: '2026-11-27', kg: 72.1 },
      { date: '2026-11-29', kg: 71.5 },
    ]);

    await wipeAll(storage, { db: storage.db });
    expect(await storage.profile.getStored(fixedNow)).toBeNull();
    expect(await storage.profile.get(fixedNow)).toEqual(DEFAULT_PROFILE);
    expect(await storage.journal.listWeights(fixedNow)).toEqual([]);
    expect(window.localStorage.getItem('edovita.lang')).toBeNull();
    expect(window.localStorage.getItem('other.app')).toBe('stay');

    // Import restores profile and weightLog
    const restored = await importAll(
      storage,
      JSON.stringify(exported),
      undefined,
      { now: fixedNow },
    );
    expect(restored.ok).toBe(true);
    expect(await storage.profile.getStored(fixedNow)).toEqual(sampleProfile);
    expect(await storage.journal.listWeights(fixedNow)).toEqual([
      { date: '2026-11-27', kg: 72.1 },
      { date: '2026-11-29', kg: 71.5 },
    ]);

    // Importing profile: null clears the stored profile cleanly
    const clearProfileRes = await importAll(
      storage,
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: { profile: null, weightLog: [] },
      },
      undefined,
      { now: fixedNow },
    );
    expect(clearProfileRes.ok).toBe(true);
    expect(await storage.profile.getStored(fixedNow)).toBeNull();
    expect(await storage.journal.listWeights(fixedNow)).toEqual([]);
  });

  it('rejects invalid G-data on importAll (sexForCalc "na", standalone age, blocked lose, future weight) without mutating existing data', async () => {
    const dbName = nextDbName('e17b_reject_invalid');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    await storage.profile.set(sampleProfile, fixedNow);
    await storage.journal.putWeight({ date: '2026-11-28', kg: 71.8 }, fixedNow);

    const invalidPayloads: unknown[] = [
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: { profile: { ...sampleProfile, sexForCalc: 'na' } },
      },
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: { profile: { ...sampleProfile, age: 35 } },
      },
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: { profile: { ...sampleProfile, activityLevel: 1.6 } },
      },
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: {
            ...sampleProfile,
            heightCm: 180,
            currentWeightKg: 54,
            goal: 'lose',
          },
        },
      },
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: { weightLog: [{ date: '2026-11-30', kg: 71.0 }] },
      },
      JSON.stringify({
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: { profile: sampleProfile, weightLog: [{ date: '2026-11-28', kg: 10 }] },
      }),
      // L1: unpaired customKcalConfirmedAt without customKcalConfirmedAtKcal
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: {
            ...sampleProfile,
            customKcalConfirmedAt: '2026-11-28T08:30:00.000Z',
            customKcalConfirmedAtKcal: undefined,
          },
        },
      },
      // L1: unpaired customKcalConfirmedAtKcal without customKcalConfirmedAt
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: {
            ...sampleProfile,
            customKcalConfirmedAt: undefined,
            customKcalConfirmedAtKcal: 1150,
          },
        },
      },
      // I1: confirmation timestamp beyond 5-minute clock skew
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: {
            ...sampleProfile,
            customKcalConfirmedAt: new Date(
              fixedNow.getTime() + 6 * 60 * 1000,
            ).toISOString(),
            customKcalConfirmedAtKcal: 1150,
          },
        },
      },
    ];

    for (const payload of invalidPayloads) {
      expect(
        await importAll(storage, payload, undefined, { now: fixedNow }),
      ).toEqual({ ok: false, error: 'schema' });
    }

    expect(await storage.profile.getStored(fixedNow)).toEqual(sampleProfile);
    expect(await storage.journal.listWeights(fixedNow)).toEqual([
      { date: '2026-11-28', kg: 71.8 },
    ]);
  });

  it('G2 atomic rollback leaves profile and weightLog untouched on Dexie, Memory, and fallback import failures', async () => {
    // 1. Dexie transaction rollback when weightLog.bulkPut throws QuotaExceededError
    const dbName = nextDbName('e17b_dexie_rollback');
    const dexie = createDexieStorage(dbName);
    createdDbs.push(dexie.db);

    await dexie.profile.set(sampleProfile, fixedNow);
    await dexie.journal.putWeight({ date: '2026-11-28', kg: 71.8 }, fixedNow);

    const origBulkPut = dexie.db.weightLog.bulkPut.bind(dexie.db.weightLog);
    dexie.db.weightLog.bulkPut = (() => {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }) as typeof dexie.db.weightLog.bulkPut;

    try {
      const res = await importAll(
        dexie,
        {
          format: 1,
          exportedAt: fixedNow.toISOString(),
          data: {
            profile: { ...sampleProfile, name: 'Changed' },
            weightLog: [{ date: '2026-11-29', kg: 70.0 }],
          },
        },
        undefined,
        { now: fixedNow },
      );
      expect(res).toEqual({ ok: false, error: 'write' });
    } finally {
      dexie.db.weightLog.bulkPut = origBulkPut;
    }

    expect(await dexie.profile.getStored(fixedNow)).toEqual(sampleProfile);
    expect(await dexie.journal.listWeights(fixedNow)).toEqual([
      { date: '2026-11-28', kg: 71.8 },
    ]);

    // 2. MemoryStorageBundle applyImport rollback (both when prevProfile is set and when null)
    const mem = createMemoryStorage();
    await mem.profile.set(sampleProfile, fixedNow);
    await mem.journal.putWeight({ date: '2026-11-28', kg: 71.8 }, fixedNow);
    const origReplaceWeights = mem.journal.replaceWeights.bind(mem.journal);
    let failOnce = true;
    mem.journal.replaceWeights = async (entries, now) => {
      if (failOnce) {
        failOnce = false;
        throw new StorageOperationError('storage.error.quota');
      }
      return origReplaceWeights(entries, now);
    };
    const memFail = await importAll(
      mem,
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: null,
          weightLog: [{ date: '2026-11-29', kg: 70.0 }],
        },
      },
      undefined,
      { now: fixedNow },
    );
    expect(memFail).toEqual({ ok: false, error: 'write' });
    expect(await mem.profile.getStored(fixedNow)).toEqual(sampleProfile);
    expect(await mem.journal.listWeights(fixedNow)).toEqual([
      { date: '2026-11-28', kg: 71.8 },
    ]);

    // Also test Memory rollback when prevProfile was null
    await mem.profile.clear();
    failOnce = true;
    const memFailFromNull = await importAll(
      mem,
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: sampleProfile,
          weightLog: [{ date: '2026-11-29', kg: 70.0 }],
        },
      },
      undefined,
      { now: fixedNow },
    );
    expect(memFailFromNull).toEqual({ ok: false, error: 'write' });
    expect(await mem.profile.getStored(fixedNow)).toBeNull();

    // 3. Fallback importAll without applyImport: success + rollback
    const memBase = createMemoryStorage();
    const fallbackBundle: StorageBundle = {
      settings: memBase.settings,
      profile: memBase.profile,
      journal: memBase.journal,
      shopping: memBase.shopping,
      ratings: memBase.ratings,
      plan: memBase.plan,
      shareHistory: memBase.shareHistory,
      receivedShares: memBase.receivedShares,
      confirmReceivedShare: (input) => memBase.confirmReceivedShare(input),
    };
    const fallbackOk = await importAll(
      fallbackBundle,
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: sampleProfile,
          weightLog: [{ date: '2026-11-28', kg: 71.8 }],
        },
      },
      undefined,
      { now: fixedNow },
    );
    expect(fallbackOk.ok).toBe(true);
    expect(await fallbackBundle.profile.getStored(fixedNow)).toEqual(
      sampleProfile,
    );

    const fallbackClearProfile = await importAll(
      fallbackBundle,
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: { profile: null },
      },
      undefined,
      { now: fixedNow },
    );
    expect(fallbackClearProfile.ok).toBe(true);
    expect(await fallbackBundle.profile.getStored(fixedNow)).toBeNull();

    // Rollback on fallback when prevProfile is null and when prevProfile is set
    const origFallbackReplace = fallbackBundle.journal.replaceWeights.bind(
      fallbackBundle.journal,
    );
    let failFallback = true;
    fallbackBundle.journal.replaceWeights = async (entries, now) => {
      if (failFallback) {
        failFallback = false;
        throw new Error('Write failed');
      }
      return origFallbackReplace(entries, now);
    };
    const fbFailNull = await importAll(
      fallbackBundle,
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: sampleProfile,
          weightLog: [{ date: '2026-11-29', kg: 70 }],
        },
      },
      undefined,
      { now: fixedNow },
    );
    expect(fbFailNull).toEqual({ ok: false, error: 'write' });
    expect(await fallbackBundle.profile.getStored(fixedNow)).toBeNull();

    await fallbackBundle.profile.set(sampleProfile, fixedNow);
    failFallback = true;
    const fbFailSet = await importAll(
      fallbackBundle,
      {
        format: 1,
        exportedAt: fixedNow.toISOString(),
        data: {
          profile: null,
          weightLog: [{ date: '2026-11-29', kg: 70 }],
        },
      },
      undefined,
      { now: fixedNow },
    );
    expect(fbFailSet).toEqual({ ok: false, error: 'write' });
    expect(await fallbackBundle.profile.getStored(fixedNow)).toEqual(
      sampleProfile,
    );
  });

  it('G1 generic storage errors never expose raw health values or stacks (errors.ts, Dexie*, Memory*)', async () => {
    // errors.ts branch coverage
    expect(isStorageQuotaError(null)).toBe(false);
    expect(isStorageQuotaError('boom')).toBe(false);
    expect(isStorageQuotaError(new Error('normal'))).toBe(false);
    expect(isStorageQuotaError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isStorageQuotaError({ code: 22 })).toBe(true);
    expect(
      isStorageQuotaError({ inner: { name: 'QuotaExceededError' } }),
    ).toBe(true);
    expect(isStorageQuotaError({ inner: { code: 22 } })).toBe(true);
    expect(isStorageQuotaError({ inner: { name: 'OtherError' } })).toBe(false);

    const existing = new StorageOperationError('storage.error.invalid');
    expect(toGenericStorageError(existing, 'write')).toBe(existing);
    expect(toGenericStorageError({ name: 'QuotaExceededError' }, 'write')).toMatchObject({
      code: 'storage.error.quota',
      name: 'QuotaExceededError',
      message: 'storage.error.quota',
    });
    expect(toGenericStorageError(new Error('RAW_SENSITIVE_DOB_1991'), 'read')).toMatchObject({
      code: 'storage.error.read',
      name: 'StorageOperationError',
      message: 'storage.error.read',
    });
    expect(toGenericStorageError(new Error('RAW_SENSITIVE_KG_71.5'), 'write')).toMatchObject({
      code: 'storage.error.write',
      name: 'StorageOperationError',
      message: 'storage.error.write',
    });

    // Memory constructors coerce initial raw data & enforce cap
    const memProfileInit = new MemoryProfileRepository({
      ...sampleProfile,
      sexForCalc: 'na',
    });
    expect((await memProfileInit.getStored(fixedNow))?.sexForCalc).toBeUndefined();

    const oversizedInit = Array.from(
      { length: WEIGHT_LOG_MAX_ENTRIES + 3 },
      (_, idx) => ({
        date: todayLocalIso(new Date(2024, 0, 1 + idx)),
        kg: 72,
      }),
    );
    const memJournalInit = new MemoryJournalRepository([
      ...oversizedInit,
      { date: 'invalid', kg: 999 },
    ]);
    expect(await memJournalInit.listWeights(fixedNow)).toHaveLength(
      WEIGHT_LOG_MAX_ENTRIES,
    );
    // Corrupt raw row in MemoryJournalRepository returns undefined on getWeight
    (
      memJournalInit as unknown as { weights: Map<string, unknown> }
    ).weights.set('2026-11-28', { date: '2026-11-28', kg: 999 });
    expect(await memJournalInit.getWeight('2026-11-28', fixedNow)).toBeUndefined();

    // DexieProfileRepository & DexieJournalRepository wrap DB failures generically
    const dbName = nextDbName('e17b_g1_errors');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    // Corrupt weightLog row in IndexedDB -> getWeight returns undefined safely
    await storage.db.weightLog.put({ date: '2026-11-28', kg: 999 });
    expect(await storage.journal.getWeight('2026-11-28', fixedNow)).toBeUndefined();

    const leakErr = new Error('SECRET_HEALTH_PAYLOAD_71.5kg_1991-06-18');
    const quotaErr = Object.assign(new Error('SECRET_QUOTA_DATA'), {
      name: 'QuotaExceededError',
    });

    // Profile getStored / set / clear failures
    const origProfileGet = storage.db.profile.get.bind(storage.db.profile);
    const origProfilePut = storage.db.profile.put.bind(storage.db.profile);
    const origProfileClear = storage.db.profile.clear.bind(storage.db.profile);

    try {
      storage.db.profile.get = (() => {
        throw leakErr;
      }) as typeof storage.db.profile.get;
      await expect(storage.profile.getStored(fixedNow)).rejects.toMatchObject({
        code: 'storage.error.read',
        message: 'storage.error.read',
      });
      storage.db.profile.get = origProfileGet;

      storage.db.profile.put = (() => {
        throw quotaErr;
      }) as typeof storage.db.profile.put;
      await expect(
        storage.profile.set(sampleProfile, fixedNow),
      ).rejects.toMatchObject({
        code: 'storage.error.quota',
        message: 'storage.error.quota',
      });
      storage.db.profile.put = origProfilePut;

      storage.db.profile.clear = (() => {
        throw leakErr;
      }) as typeof storage.db.profile.clear;
      await expect(storage.profile.clear()).rejects.toMatchObject({
        code: 'storage.error.write',
        message: 'storage.error.write',
      });
    } finally {
      storage.db.profile.get = origProfileGet;
      storage.db.profile.put = origProfilePut;
      storage.db.profile.clear = origProfileClear;
    }

    // Journal listWeights / getWeight / putWeight / replaceWeights / removeWeight / clear failures
    const origToArray = storage.db.weightLog.toArray.bind(storage.db.weightLog);
    const origWeightGet = storage.db.weightLog.get.bind(storage.db.weightLog);
    const origWeightDelete = storage.db.weightLog.delete.bind(
      storage.db.weightLog,
    );
    const origWeightClear = storage.db.weightLog.clear.bind(
      storage.db.weightLog,
    );
    const origTx = storage.db.transaction.bind(storage.db);

    storage.db.weightLog.toArray = (() => {
      throw leakErr;
    }) as typeof storage.db.weightLog.toArray;
    storage.db.weightLog.get = (() => {
      throw leakErr;
    }) as typeof storage.db.weightLog.get;
    storage.db.weightLog.delete = (() => {
      throw leakErr;
    }) as typeof storage.db.weightLog.delete;
    storage.db.weightLog.clear = (() => {
      throw leakErr;
    }) as typeof storage.db.weightLog.clear;
    storage.db.transaction = (() => {
      throw quotaErr;
    }) as typeof storage.db.transaction;

    try {
      await expect(storage.journal.listWeights(fixedNow)).rejects.toMatchObject({
        code: 'storage.error.read',
        message: 'storage.error.read',
      });
      await expect(
        storage.journal.getWeight('2026-11-28', fixedNow),
      ).rejects.toMatchObject({
        code: 'storage.error.read',
        message: 'storage.error.read',
      });
      await expect(
        storage.journal.putWeight({ date: '2026-11-28', kg: 71.5 }, fixedNow),
      ).rejects.toMatchObject({
        code: 'storage.error.quota',
        message: 'storage.error.quota',
      });
      await expect(
        storage.journal.replaceWeights(
          [{ date: '2026-11-28', kg: 71.5 }],
          fixedNow,
        ),
      ).rejects.toMatchObject({
        code: 'storage.error.quota',
        message: 'storage.error.quota',
      });
      await expect(storage.journal.removeWeight('2026-11-28')).rejects.toMatchObject({
        code: 'storage.error.write',
        message: 'storage.error.write',
      });
      await expect(storage.journal.clear()).rejects.toMatchObject({
        code: 'storage.error.write',
        message: 'storage.error.write',
      });
    } finally {
      storage.db.weightLog.toArray = origToArray;
      storage.db.weightLog.get = origWeightGet;
      storage.db.weightLog.delete = origWeightDelete;
      storage.db.weightLog.clear = origWeightClear;
      storage.db.transaction = origTx;
    }
  });

  it('ADR-004 G-data exclusion: plan-transfer, shopping share, and QR reject or omit all health fields', async () => {
    const dbName = nextDbName('e17b_gdata_exclusion');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);

    const today = todayLocalIso(fixedNow);
    await storage.profile.set(sampleProfile, fixedNow);
    await storage.journal.putWeight({ date: today, kg: 71.5 }, fixedNow);
    await storage.plan.set(
      {
        days: 5,
        items: [
          {
            id: 'pexcl1',
            date: today,
            slot: 'breakfast',
            recipeId: asRecipeId('birchermuesli'),
            portions: 2,
          },
        ],
      },
      fixedNow,
    );
    const shopItem: ShoppingItem = {
      id: 'oats__g',
      food: asFoodId('oats'),
      amount: 120,
      unit: 'g',
      qtyPlan: 120,
      qtyExtra: 0,
      qtyHave: 0,
      state: 'open',
      fromRecipes: [asRecipeId('birchermuesli')],
      recipesPlan: [asRecipeId('birchermuesli')],
      recipesExtra: [],
      addedAt: fixedNow.toISOString(),
    };
    await storage.shopping.upsert(shopItem);

    const forbiddenGKeys = [
      'profile',
      'weightLog',
      'birthDate',
      'sexForCalc',
      'heightCm',
      'currentWeightKg',
      'targetWeightKg',
      'goal',
      'pace',
      'customKcal',
      'proteinTargetG',
      'pregnancySelfReport',
      'eatingDisorderRiskSelfReport',
      '1991-06-18',
      '71.5',
    ];

    // 1. Plan-transfer export contains zero G-fields even when profile & weightLog are stored
    const planTransfer = await exportPlanTransferBundle(storage, {
      now: fixedNow,
    });
    const planTransferJson = JSON.stringify(planTransfer);
    for (const token of forbiddenGKeys) {
      expect(planTransferJson).not.toContain(token);
    }

    // 2. Plan-transfer parser strictly rejects any G-fields injected into edovita-plan-einkauf.json
    const knownRecipeIds = new Set(['birchermuesli']);
    const knownFoodIds = new Set(['oats']);
    for (const gPatch of [
      { profile: sampleProfile },
      { weightLog: [{ date: today, kg: 71.5 }] },
      { birthDate: '1991-06-18' },
      { pregnancySelfReport: true },
      { eatingDisorderRiskSelfReport: true },
      { goal: 'lose', currentWeightKg: 71.5, heightCm: 168 },
    ]) {
      const injected = JSON.stringify({ ...planTransfer, ...gPatch });
      expect(
        parsePlanExportBundle(injected, {
          knownRecipeIds,
          knownFoodIds,
          now: fixedNow,
        }),
      ).toEqual({ ok: false, error: 'schema' });
    }

    // 3. Shopping share text contains zero G-data
    const grouped = groupItems([shopItem], () => 'pantry');
    const shareText = formatShareText(grouped, {
      title: 'Shopping list',
      groupLabel: () => 'Pantry',
      cartHeading: 'In cart',
      homeHeading: 'At home',
      itemName: () => 'Oats',
      itemAmount: () => '120 g',
      stateLabels: { open: ' ', cart: 'x', home: 'h' },
    });
    for (const token of forbiddenGKeys) {
      expect(shareText).not.toContain(token);
    }

    // 4. QR encode emits zero G-fields, and QR parser omits any G-fields injected into payload
    const qrFragment = encodeShoppingListFragment([shopItem], () => 'Oats');
    const decodedQr = parseShopImport(qrFragment);
    expect(decodedQr.ok).toBe(true);
    if (decodedQr.ok) {
      expect(JSON.stringify(decodedQr.value)).not.toContain('birthDate');
      expect(JSON.stringify(decodedQr.value)).not.toContain('weightLog');
    }

    const craftedQrPayload = {
      v: 1,
      profile: sampleProfile,
      weightLog: [{ date: today, kg: 71.5 }],
      birthDate: '1991-06-18',
      pregnancySelfReport: true,
      items: [
        {
          id: 'oats',
          n: 'Oats',
          st: 'open',
          a: 120,
          u: 'g',
          goal: 'lose',
          currentWeightKg: 71.5,
          eatingDisorderRiskSelfReport: true,
        },
      ],
    };
    const b64 = Buffer.from(JSON.stringify(craftedQrPayload), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const parsedCrafted = parseShopImport(`#/einkauf#import=${b64}`);
    expect(parsedCrafted.ok).toBe(true);
    if (parsedCrafted.ok) {
      expect(parsedCrafted.value).toEqual([
        { id: 'oats', name: 'Oats', st: 'open', amount: 120, unit: 'g' },
      ]);
      const serializedParsed = JSON.stringify(parsedCrafted.value);
      for (const token of forbiddenGKeys) {
        expect(serializedParsed).not.toContain(token);
      }
    }
  });

  it('L2: wipeAll clears all 9 tables atomically and rolls back completely on failure without clearing localStorage', async () => {
    // MemoryStorage.wipeAll snapshots via plan.get() without an injected now.
    // Freeze only Date so coercePlan keeps seed items once the real calendar
    // has moved past fixedNow (2026-11-29); leave async timers real for Dexie.
    rstest.useFakeTimers({ toFake: ['Date'] });
    rstest.setSystemTime(fixedNow);
    try {
      const dbName = nextDbName('e17b_l2_atomic_wipe');
      const storage = createDexieStorage(dbName);
      createdDbs.push(storage.db);

      const today = todayLocalIso(fixedNow);
      const seedSettings: Settings = {
        uiLang: 'de',
        secondLang: 'ja',
        theme: 'dark',
        sound: false,
        hymn: 'H5',
      };
      const seedItem: ShoppingItem = {
        id: 'oats__g',
        food: asFoodId('oats'),
        amount: 200,
        unit: 'g',
        qtyPlan: 200,
        qtyExtra: 0,
        qtyHave: 50,
        state: 'open',
        fromRecipes: [asRecipeId('birchermuesli')],
        recipesPlan: [asRecipeId('birchermuesli')],
        recipesExtra: [],
        addedAt: fixedNow.toISOString(),
      };
      const seedPlan = {
        days: 5,
        items: [
          {
            id: 'pwipe01',
            date: today,
            slot: 'breakfast' as const,
            recipeId: asRecipeId('birchermuesli'),
            portions: 2,
          },
        ],
      };

      await storage.settings.set(seedSettings);
      await storage.profile.set(sampleProfile, fixedNow);
      await storage.journal.putWeight({ date: today, kg: 71.5 }, fixedNow);
      await storage.shopping.upsert(seedItem);
      await storage.ratings.setRating('birchermuesli', 5);
      await storage.ratings.setSaved('birchermuesli', true);
      await storage.plan.set(seedPlan, fixedNow);
      const seededShare = await storage.shareHistory.recordShare({
        kind: 'recipe',
        tk: 'birchermuesli',
        label: 'Person A',
        from: 'Person X',
        h: 'ab',
        now: fixedNow.getTime(),
      });
      const seededSid = seededShare.entry?.sid ?? '';
      window.localStorage.setItem('edovita.lang', 'de');
      window.localStorage.setItem('unrelated.keep', 'yes');

      // 1. Force error on the final table (plan.clear) inside wipeAll(storage, { db })
      const origPlanClear = storage.db.plan.clear.bind(storage.db.plan);
      storage.db.plan.clear = (() => {
        throw new Error('SECRET_WIPE_PAYLOAD_LEAK');
      }) as typeof storage.db.plan.clear;

      try {
        await expect(wipeAll(storage, { db: storage.db })).rejects.toMatchObject({
          code: 'storage.error.write',
          message: 'storage.error.write',
        });
        // 2. Also verify storage.wipeAll() path (no options.db) rolls back atomically
        await expect(wipeAll(storage)).rejects.toMatchObject({
          code: 'storage.error.write',
          message: 'storage.error.write',
        });
      } finally {
        storage.db.plan.clear = origPlanClear;
      }

      // All 9 tables AND localStorage remain untouched after rollback
      expect(await storage.settings.get()).toEqual(seedSettings);
      expect(await storage.profile.getStored(fixedNow)).toEqual(sampleProfile);
      expect(await storage.journal.listWeights(fixedNow)).toEqual([
        { date: today, kg: 71.5 },
      ]);
      expect(await storage.shopping.list()).toEqual([seedItem]);
      expect(await storage.ratings.listRatings()).toEqual({ birchermuesli: 5 });
      expect(await storage.ratings.listSaved()).toEqual(['birchermuesli']);
      expect(await storage.plan.get(fixedNow)).toEqual(seedPlan);
      expect((await storage.shareHistory.get()).hist[0]?.sid).toBe(seededSid);
      expect(window.localStorage.getItem('edovita.lang')).toBe('de');

      // Without error, wipeAll(storage) clears all 9 tables and edovita.* localStorage
      await wipeAll(storage);
      expect(await storage.settings.get()).toEqual({
        uiLang: 'en',
        secondLang: null,
        theme: 'system',
        sound: true,
        hymn: 'H1',
      });
      expect(await storage.profile.getStored(fixedNow)).toBeNull();
      expect(await storage.journal.listWeights(fixedNow)).toEqual([]);
      expect(await storage.shopping.list()).toEqual([]);
      expect(await storage.ratings.listRatings()).toEqual({});
      expect(await storage.ratings.listSaved()).toEqual([]);
      expect(await storage.plan.get(fixedNow)).toEqual({ days: 5, items: [] });
      expect(await storage.shareHistory.get()).toEqual(emptyShareHistory());
      expect(window.localStorage.getItem('edovita.lang')).toBeNull();
      expect(window.localStorage.getItem('unrelated.keep')).toBe('yes');

      // 3. MemoryStorageBundle wipeAll atomic rollback & success parity
      const mem = createMemoryStorage();
      await mem.settings.set(seedSettings);
      await mem.profile.set(sampleProfile, fixedNow);
      await mem.journal.putWeight({ date: today, kg: 71.5 }, fixedNow);
      await mem.shopping.upsert(seedItem);
      await mem.ratings.setRating('birchermuesli', 5);
      await mem.ratings.setSaved('birchermuesli', true);
      await mem.plan.set(seedPlan, fixedNow);
      const memShare = await mem.shareHistory.recordShare({
        kind: 'recipe',
        tk: 'birchermuesli',
        label: 'Person A',
        from: 'Person X',
        h: 'ab',
        now: fixedNow.getTime(),
      });
      const memSid = memShare.entry?.sid ?? '';
      window.localStorage.setItem('edovita.theme', 'dark');

      const origMemPlanClear = mem.plan.clear.bind(mem.plan);
      let failMemOnce = true;
      mem.plan.clear = async () => {
        if (failMemOnce) {
          failMemOnce = false;
          throw new Error('Simulated memory wipe failure');
        }
        return origMemPlanClear();
      };
      await expect(wipeAll(mem)).rejects.toMatchObject({
        code: 'storage.error.write',
        message: 'storage.error.write',
      });
      expect(await mem.settings.get()).toEqual(seedSettings);
      expect(await mem.profile.getStored(fixedNow)).toEqual(sampleProfile);
      expect(await mem.journal.listWeights(fixedNow)).toEqual([
        { date: today, kg: 71.5 },
      ]);
      expect(await mem.shopping.list()).toEqual([seedItem]);
      expect(await mem.ratings.listRatings()).toEqual({ birchermuesli: 5 });
      expect(await mem.ratings.listSaved()).toEqual(['birchermuesli']);
      expect(await mem.plan.get(fixedNow)).toEqual(seedPlan);
      expect((await mem.shareHistory.get()).hist[0]?.sid).toBe(memSid);
      expect(window.localStorage.getItem('edovita.theme')).toBe('dark');

      // Memory rollback when settings and profile were previously null
      await mem.settings.clear();
      await mem.profile.clear();
      failMemOnce = true;
      await expect(wipeAll(mem)).rejects.toMatchObject({
        code: 'storage.error.write',
      });
      expect(await mem.profile.getStored(fixedNow)).toBeNull();
      expect(await mem.shopping.list()).toEqual([seedItem]);

      // Clean memory wipeAll succeeds
      await wipeAll(mem);
      expect(await mem.shopping.list()).toEqual([]);
      expect(await mem.shareHistory.get()).toEqual(emptyShareHistory());
      expect(window.localStorage.getItem('edovita.theme')).toBeNull();

      // 4. Fallback custom bundle without wipeAll / db
      const memFallback = createMemoryStorage();
      await memFallback.profile.set(sampleProfile, fixedNow);
      const plainBundle: StorageBundle = {
        settings: memFallback.settings,
        profile: memFallback.profile,
        journal: memFallback.journal,
        shopping: memFallback.shopping,
        ratings: memFallback.ratings,
        plan: memFallback.plan,
        shareHistory: memFallback.shareHistory,
        receivedShares: memFallback.receivedShares,
        confirmReceivedShare: (input) => memFallback.confirmReceivedShare(input),
      };
      await wipeAll(plainBundle);
      expect(await plainBundle.profile.getStored(fixedNow)).toBeNull();
    } finally {
      rstest.useRealTimers();
    }
  });

  it('L3: exportAll uses safeParse and throws a generic StorageOperationError without raw ZodError or leaked values', async () => {
    const base = createMemoryStorage();
    const corruptBundle: StorageBundle = {
      ...base,
      profile: {
        ...base.profile,
        getStored: async () =>
          ({
            id: 'primary',
            name: 'SECRET_LEAK_TOKEN_1991_71KG',
            birthDate: '1991-06-18',
            sexForCalc: 'na',
            heightCm: 168,
            currentWeightKg: 71.5,
            targetWeightKg: 64,
            goal: 'lose',
            pace: 'sustainable',
            onboardingComplete: true,
          }) as unknown as Profile,
      },
    };

    let caught: unknown;
    try {
      await exportAll(corruptBundle, { now: () => fixedNow });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(StorageOperationError);
    const storageErr = caught as StorageOperationError;
    expect(storageErr.name).toBe('StorageOperationError');
    expect(storageErr.code).toBe('storage.error.invalid');
    expect(storageErr.message).toBe('storage.error.invalid');
    expect(String(storageErr)).not.toContain('ZodError');
    expect(String(storageErr)).not.toContain('SECRET_LEAK_TOKEN');
    expect(String(storageErr)).not.toContain('sexForCalc');
    expect(String(storageErr)).not.toContain('1991-06-18');
  });
});

describe('E15c: device-only share history', () => {
  const fixedNow = new Date(2026, 10, 29, 12, 0, 0);
  const sampleProfile: Profile = {
    id: 'primary',
    name: 'Test Profile',
    birthDate: '1991-06-18',
    sexForCalc: 'f',
    heightCm: 168,
    currentWeightKg: 71.5,
    targetWeightKg: 64,
    goal: 'lose',
    pace: 'custom_kcal',
    customKcal: 1150,
    customKcalConfirmedAt: '2026-11-28T08:30:00.000Z',
    customKcalConfirmedAtKcal: 1150,
    proteinTargetG: 120,
    onboardingComplete: true,
    pregnancySelfReport: true,
    eatingDisorderRiskSelfReport: false,
  };

  it('migrates v5 to v6 without touching health data, reloads history, and keeps it out of exports', async () => {
    const dbName = nextDbName('mig_v5_v6');
    const v5Db = new EdovitaDb(
      dbName,
      EDOVITA_MIGRATIONS.filter((migration) => migration.version <= 5),
    );
    await v5Db.profile.put({ key: 'current', value: sampleProfile });
    await v5Db.weightLog.put({ date: '2026-11-27', kg: 71.5 });
    await v5Db.settings.put({
      key: 'current',
      value: {
        uiLang: 'de',
        secondLang: 'ja',
        theme: 'dark',
        sound: false,
        hymn: 'H5',
      },
    });
    v5Db.close();

    const upgraded = createDexieStorage(dbName);
    createdDbs.push(upgraded.db);
    expect(upgraded.db.verno).toBe(CURRENT_DB_VERSION);
    expect(await upgraded.receivedShares.get()).toEqual({
      entries: [],
      landingSid: null,
    });
    expect(await upgraded.profile.getStored(fixedNow)).toEqual(sampleProfile);
    expect(await upgraded.journal.listWeights(fixedNow)).toEqual([
      { date: '2026-11-27', kg: 71.5 },
    ]);
    expect(await upgraded.settings.get()).toMatchObject({ uiLang: 'de' });
    expect(await upgraded.shareHistory.get()).toEqual(emptyShareHistory());

    const recorded = await upgraded.shareHistory.recordShare({
      kind: 'week',
      tk: '2026-11-30+5',
      label: 'Person A',
      from: 'Person X',
      h: 'ab12cd34',
      now: fixedNow.getTime(),
    });
    const sid = recorded.entry?.sid ?? '';
    expect(sid).toMatch(/^s[a-z0-9]{8,16}$/);
    expect(window.localStorage.getItem('edovita.share.v1')).toBeNull();
    expect(window.localStorage.getItem(sid)).toBeNull();

    upgraded.db.close();
    const reopened = createDexieStorage(dbName);
    createdDbs.push(reopened.db);
    const loaded = await reopened.shareHistory.get();
    expect(loaded.from).toBe('Person X');
    expect(loaded.labels).toEqual(['Person A']);
    expect(loaded.hist[0]?.sid).toBe(sid);
    expect(loaded.hist[0]?.rev).toBe(1);

    const exported = await exportAll(reopened, { now: () => fixedNow });
    const exportedJson = JSON.stringify(exported);
    expect(Object.keys(exported.data)).not.toContain('shareHistory');
    expect(exportedJson).not.toContain('Person A');
    expect(exportedJson).not.toContain('Person X');
    expect(exportedJson).not.toContain(sid);
    expect(exportedJson).not.toContain('shareHistory');

    const planTransfer = await exportPlanTransferBundle(reopened, {
      now: fixedNow,
    });
    const planJson = JSON.stringify(planTransfer);
    expect(planJson).not.toContain('Person A');
    expect(planJson).not.toContain('Person X');
    expect(planJson).not.toContain(sid);
    expect(planJson).not.toContain('shareHistory');

    const restored = await importAll(reopened, exported, undefined, {
      now: fixedNow,
    });
    expect(restored.ok).toBe(true);
    expect((await reopened.shareHistory.get()).hist[0]?.sid).toBe(sid);
    expect(await reopened.profile.getStored(fixedNow)).toEqual(sampleProfile);

    await reopened.db.shareHistory.put({
      key: 'current',
      value: {
        from: '<script>alert(1)</script>',
        labels: ['<b>Person A</b>'],
        hist: [{ sid: 'bad', rev: 1 }],
        rx: [{ sid: 'sabcdefghij', rev: 2 }],
      } as never,
    });
    const sanitized = await reopened.shareHistory.get();
    expect(sanitized.from.includes('<')).toBe(false);
    expect(sanitized.from.includes('>')).toBe(false);
    expect(sanitized.labels).toEqual(['b Person A /b']);
    expect(sanitized.hist).toEqual([]);
    expect(sanitized.rx).toEqual([{ sid: 'sabcdefghij', rev: 2 }]);
    expect(JSON.stringify(sanitized).includes('<')).toBe(false);

    await reopened.db.shareHistory.put({
      key: 'current',
      value: { from: 5, labels: 'nope', hist: { bad: true }, rx: null } as never,
    });
    await expect(reopened.shareHistory.get()).resolves.toEqual(emptyShareHistory());

    await wipeAll(reopened, { db: reopened.db });
    expect(await reopened.shareHistory.get()).toEqual(emptyShareHistory());
    expect(await reopened.profile.getStored(fixedNow)).toBeNull();
  });

  it('an older tab opening a v6 database does not surface VersionError and can still read profile and weight', async () => {
    const dbName = nextDbName('old_tab_v5_on_v6');
    const current = createDexieStorage(dbName);
    createdDbs.push(current.db);
    await current.profile.set(sampleProfile, fixedNow);
    await current.journal.putWeight({ date: '2026-11-27', kg: 71.5 }, fixedNow);
    const recorded = await current.shareHistory.recordShare({
      kind: 'recipe',
      tk: 'oats',
      label: 'Person A',
      from: 'Person X',
      h: 'ab',
      now: fixedNow.getTime(),
    });
    const sid = recorded.entry?.sid ?? '';
    current.db.close();

    const oldTab = new EdovitaDb(
      dbName,
      EDOVITA_MIGRATIONS.filter((migration) => migration.version <= 5),
    );
    createdDbs.push(oldTab);
    const profileRepo = new DexieProfileRepository(oldTab);
    const journalRepo = new DexieJournalRepository(oldTab);
    let surfaced = '';
    let profile: Profile | null = null;
    let weights: { date: string; kg: number }[] = [];
    try {
      profile = await profileRepo.getStored(fixedNow);
      weights = await journalRepo.listWeights(fixedNow);
    } catch (err) {
      surfaced = err instanceof Error ? `${err.name} ${err.message}` : String(err);
    }
    expect(surfaced).not.toContain('VersionError');
    expect(profile).toEqual(sampleProfile);
    expect(weights).toEqual([{ date: '2026-11-27', kg: 71.5 }]);
    oldTab.close();

    const again = createDexieStorage(dbName);
    createdDbs.push(again.db);
    expect(await again.profile.getStored(fixedNow)).toEqual(sampleProfile);
    expect(await again.journal.listWeights(fixedNow)).toEqual([
      { date: '2026-11-27', kg: 71.5 },
    ]);
    expect((await again.shareHistory.get()).hist[0]?.sid).toBe(sid);
  });

  it('rolls back a received share when the receive-log write fails', async () => {
    const nowIso = '2026-11-29T08:00:00.000Z';
    const salt: ShoppingItem = {
      id: 'salt__g',
      food: asFoodId('salt'),
      amount: 4,
      unit: 'g',
      qtyHave: 4,
      qtyPlan: 0,
      qtyExtra: 4,
      state: 'home',
      fromRecipes: [],
      recipesPlan: [],
      recipesExtra: [],
      addedAt: nowIso,
    };
    const input = {
      sid: 'srollback1',
      rev: 1,
      lines: [{ food: 'rice', unit: 'g' as const, amount: 100 }],
      mode: 'confirm' as const,
      nowIso,
    };

    const memory = createMemoryStorage();
    await memory.shopping.replaceAll([salt]);
    memory.shareHistory.replace = async () => {
      throw new Error('boom');
    };
    await expect(memory.confirmReceivedShare(input)).rejects.toMatchObject({
      code: 'storage.error.write',
    });
    const memoryItems = await memory.shopping.list();
    expect(memoryItems).toHaveLength(1);
    expect(memoryItems[0]).toMatchObject({ food: 'salt', amount: 4, qtyHave: 4, state: 'home' });
    expect((await memory.shareHistory.get()).rx).toEqual([]);

    const dexie = createDexieStorage(nextDbName('rx-rollback'));
    createdDbs.push(dexie.db);
    await dexie.shopping.replaceAll([salt]);
    const table = dexie.db.shareHistory;
    table.put = (() => Promise.reject(new Error('boom'))) as unknown as typeof table.put;
    await expect(dexie.confirmReceivedShare(input)).rejects.toMatchObject({
      code: 'storage.error.write',
    });
    const dexieItems = await dexie.shopping.list();
    expect(dexieItems).toHaveLength(1);
    expect(dexieItems[0]).toMatchObject({ food: 'salt', amount: 4, qtyHave: 4 });
    expect((await dexie.shareHistory.get()).rx).toEqual([]);
  });
});

describe('E17f weight day commits (M1, L1)', () => {
  const now = new Date('2026-11-29T12:00:00');
  const profile: Profile = {
    ...DEFAULT_PROFILE,
    name: 'Log',
    birthDate: '1990-05-01',
    sexForCalc: 'f',
    heightCm: 175,
    currentWeightKg: 80,
    targetWeightKg: 70,
    goal: 'lose',
    onboardingComplete: true,
  };

  it('keeps the profile when a past entry is the only log row', async () => {
    const dbName = nextDbName('weight_day_past');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);
    await storage.saveProfileWithTodayWeight!(profile, '2026-11-29', now);
    await storage.db.weightLog.clear();

    const past = await storage.commitWeightDay!(
      { date: '2025-01-10', kg: 95, today: '2026-11-29' },
      now,
    );
    expect(past.applied).toBe(false);
    expect(past.profile.currentWeightKg).toBe(80);
    expect(past.profile.goal).toBe('lose');

    const lower = await storage.commitWeightDay!(
      { date: '2024-03-01', kg: 52, today: '2026-11-29' },
      now,
    );
    expect(lower.applied).toBe(false);
    expect(lower.switchedToKeep).toBe(false);
    expect(lower.profile.currentWeightKg).toBe(80);
    expect(lower.profile.goal).toBe('lose');
    expect(await storage.journal.listWeights(now)).toEqual([
      { date: '2024-03-01', kg: 52 },
      { date: '2025-01-10', kg: 95 },
    ]);
  });

  it('does not let an older tab erase another tab’s day or write a stale profile', async () => {
    const dbName = nextDbName('weight_two_tabs');
    const tabA = createDexieStorage(dbName);
    const tabB = createDexieStorage(dbName);
    createdDbs.push(tabA.db, tabB.db);
    await tabA.saveProfileWithTodayWeight!(profile, '2026-11-29', now);

    const fromB = await tabB.commitWeightDay!(
      { date: '2025-01-10', kg: 95, today: '2026-11-29' },
      now,
    );
    expect(fromB.applied).toBe(false);

    const fromA = await tabA.commitWeightDay!(
      { date: '2026-11-29', kg: 81, today: '2026-11-29' },
      now,
    );
    expect(fromA.applied).toBe(true);
    expect(fromA.profile.currentWeightKg).toBe(81);
    expect(fromA.profile.goal).toBe('lose');
    expect(await tabB.journal.listWeights(now)).toEqual([
      { date: '2025-01-10', kg: 95 },
      { date: '2026-11-29', kg: 81 },
    ]);
    expect((await tabB.profile.getStored(now))?.currentWeightKg).toBe(81);
  });

  it('does not let deleting an older unlogged day replace the profile weight', async () => {
    const seed = async (storage: StorageBundle, newestKg: number) => {
      await storage.profile.set(profile, now);
      await storage.journal.putWeight({ date: '2024-01-15', kg: 70 }, now);
      await storage.journal.putWeight({ date: '2025-06-01', kg: newestKg }, now);
    };
    const removeOlder = (storage: StorageBundle) =>
      storage.commitWeightDay!(
        { date: '2024-01-15', kg: null, today: '2026-11-29' },
        now,
      );

    const memory = createMemoryStorage();
    await seed(memory, 93);
    const memoryHeavier = await removeOlder(memory);
    expect(memoryHeavier.applied).toBe(false);
    expect(memoryHeavier.profile.currentWeightKg).toBe(80);
    expect(memoryHeavier.profile.goal).toBe('lose');
    expect(await memory.journal.listWeights(now)).toEqual([
      { date: '2025-06-01', kg: 93 },
    ]);

    const memoryLow = createMemoryStorage();
    await seed(memoryLow, 52);
    const memoryBlocked = await removeOlder(memoryLow);
    expect(memoryBlocked.applied).toBe(false);
    expect(memoryBlocked.switchedToKeep).toBe(false);
    expect(memoryBlocked.profile.currentWeightKg).toBe(80);
    expect(memoryBlocked.profile.goal).toBe('lose');

    const dexie = createDexieStorage(nextDbName('weight_delete_older'));
    createdDbs.push(dexie.db);
    await seed(dexie, 93);
    const dexieHeavier = await removeOlder(dexie);
    expect(dexieHeavier.applied).toBe(false);
    expect(dexieHeavier.profile.currentWeightKg).toBe(80);
    expect(dexieHeavier.profile.goal).toBe('lose');

    const dexieLow = createDexieStorage(nextDbName('weight_delete_older_low'));
    createdDbs.push(dexieLow.db);
    await seed(dexieLow, 52);
    const dexieBlocked = await removeOlder(dexieLow);
    expect(dexieBlocked.applied).toBe(false);
    expect(dexieBlocked.switchedToKeep).toBe(false);
    expect(dexieBlocked.profile.currentWeightKg).toBe(80);
    expect(dexieBlocked.profile.goal).toBe('lose');
    expect(dexieBlocked.profile.goalBeforeLoseBlock).toBeUndefined();
  });
});

describe('received shares (schema v7)', () => {
  const now = 1_700_000_000_000;

  function recipeToken(sid: string, rev: number): string {
    const encoded = encodeShareImport({
      v: 1,
      kind: 'recipe',
      sid,
      rev,
      from: 'Kitchen',
      r: 'oven_salmon',
      p: 2,
    });
    if (!encoded.ok) {
      throw new Error(encoded.error);
    }
    return encoded.value.fragment.slice(SHARE_IMPORT_ROUTE.length);
  }

  it('migrates v6 to v7 without touching share history and starts received shares empty', async () => {
    const dbName = nextDbName('mig_v6_v7');
    const v6 = new EdovitaDb(
      dbName,
      EDOVITA_MIGRATIONS.filter((migration) => migration.version <= 6),
    );
    await v6.shareHistory.put({
      key: 'current',
      value: {
        from: 'Kitchen',
        labels: ['Kitchen'],
        hist: [],
        rx: [{ sid: 'sreceive01', rev: 1 }],
      },
    });
    await v6.settings.put({
      key: 'current',
      value: {
        uiLang: 'de',
        secondLang: null,
        theme: 'light',
        sound: true,
        hymn: 'H1',
      },
    });
    v6.close();

    const upgraded = createDexieStorage(dbName);
    createdDbs.push(upgraded.db);
    expect(upgraded.db.verno).toBe(7);
    expect(await upgraded.receivedShares.get()).toEqual(emptyReceivedDocument());
    expect((await upgraded.shareHistory.get()).rx).toEqual([{ sid: 'sreceive01', rev: 1 }]);
    expect((await upgraded.shareHistory.get()).from).toBe('Kitchen');
    const exported = await exportAll(upgraded);
    expect(JSON.stringify(exported)).not.toContain('sreceive01');
    expect(JSON.stringify(exported)).not.toContain('receivedShares');
  });

  it('re-validates on load, replaces a newer revision, ignores an older one, and stays out of the shopping list', async () => {
    const dbName = nextDbName('received_reload');
    const storage = createDexieStorage(dbName);
    createdDbs.push(storage.db);
    const token = recipeToken('sreceive01', 1);
    const first = await storage.receivedShares.accept(token, now);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(first.status).toBe('new');
    expect(await storage.shopping.list()).toEqual([]);

    await storage.db.receivedShares.put({
      key: 'current',
      value: {
        entries: [
          { sid: 'sreceive01', at: now, token },
          { sid: 'sbadtoken', at: now, token: '<script>' },
          { sid: 'sreceive01', at: now, token, constructor: 'nope' },
        ],
        landingSid: 'missing01',
      },
    });
    const reloaded = await storage.receivedShares.get();
    expect(reloaded.entries.map((entry) => entry.sid)).toEqual(['sreceive01']);
    expect(reloaded.landingSid).toBeNull();
    expect(reloaded.entries[0]?.value.from).toBe('Kitchen');

    const older = await storage.receivedShares.accept(recipeToken('sreceive01', 1), now + 5);
    expect(older.ok).toBe(true);
    if (!older.ok) {
      return;
    }
    expect(older.status).toBe('same');

    const replaced = await storage.receivedShares.accept(recipeToken('sreceive01', 2), now + 10);
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) {
      return;
    }
    expect(replaced.status).toBe('updated');
    expect(replaced.document.entries[0]?.value.rev).toBe(2);
    const ignored = await storage.receivedShares.accept(recipeToken('sreceive01', 1), now + 20);
    expect(ignored.ok).toBe(true);
    if (!ignored.ok) {
      return;
    }
    expect(ignored.status).toBe('older');
    expect((await storage.receivedShares.get()).entries[0]?.value.rev).toBe(2);
    expect(await storage.shopping.list()).toEqual([]);
    expect((await storage.plan.get()).items).toEqual([]);

    const memory = createMemoryStorage();
    const memFirst = await memory.receivedShares.accept(token, now);
    expect(memFirst.ok).toBe(true);
    await memory.receivedShares.replace({
      entries: [{ sid: 'sreceive01', at: now, token: '%%%' }],
      landingSid: 'sreceive01',
    });
    expect(await memory.receivedShares.get()).toEqual(emptyReceivedDocument());
  });
});
