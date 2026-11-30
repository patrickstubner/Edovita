import { afterEach, describe, expect, it } from '@rstest/core';
import {
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  WEIGHT_LOG_MAX_ENTRIES,
  asFoodId,
  asRecipeId,
  todayLocalIso,
  type Profile,
  type Settings,
  type ShoppingItem,
  type WeightEntry,
} from '../domain/index.ts';
import {
  StorageOperationError,
  createDexieStorage,
  createMemoryStorage,
  type DexieStorageBundle,
  type StorageBundle,
} from './index.ts';

function runRepositoryContractSuite(
  label: string,
  createBundle: () => { bundle: StorageBundle; teardown: () => Promise<void> },
) {
  let activeTeardown: (() => Promise<void>) | null = null;

  afterEach(async () => {
    if (activeTeardown) {
      await activeTeardown();
      activeTeardown = null;
    }
  });

  function setup(): StorageBundle {
    const { bundle, teardown } = createBundle();
    activeTeardown = teardown;
    return bundle;
  }

  describe(`Repository-Vertragstest (${label})`, () => {
    it('SettingsRepository: liefert Defaults, speichert, aktualisiert und normalisiert ungültige Werte', async () => {
      const { settings } = setup();

      expect(await settings.get()).toEqual(DEFAULT_SETTINGS);

      const saved = await settings.set({
        uiLang: 'de',
        secondLang: 'pt',
        theme: 'dark',
        sound: false,
        hymn: 'H5',
      });
      expect(saved).toEqual({
        uiLang: 'de',
        secondLang: 'pt',
        theme: 'dark',
        sound: false,
        hymn: 'H5',
      });
      expect(await settings.get()).toEqual(saved);

      const kept = await settings.update({
        uiLang: 'fr',
        secondLang: 'xx',
      } as Partial<Settings>);
      expect(kept.uiLang).toBe('fr');
      expect(kept.secondLang).toBeNull();
      expect(kept.theme).toBe('dark');

      const updated = await settings.update({
        uiLang: 'ja',
      } as Partial<Settings>);
      expect(updated.uiLang).toBe('en');
      expect(updated.secondLang).toBeNull();
      expect(updated.theme).toBe('dark');

      const reserved = await settings.update({
        uiLang: 'constructor',
      } as Partial<Settings>);
      expect(reserved.uiLang).toBe('en');

      await settings.clear();
      expect(await settings.get()).toEqual(DEFAULT_SETTINGS);
    });

    it('ShoppingRepository: CRUD, replaceAll, clear und Schutz gegen Prototype-Schlüssel', async () => {
      const { shopping } = setup();

      expect(await shopping.list()).toEqual([]);

      const broccoli: ShoppingItem = {
        id: 'shop_broccoli_g',
        food: asFoodId('broccoli'),
        amount: 400,
        unit: 'g',
        state: 'open',
        fromRecipes: [asRecipeId('oven_salmon')],
        addedAt: '2026-11-23T10:00:00.000Z',
      };
      const milk: ShoppingItem = {
        id: 'shop_milk_ml',
        food: asFoodId('milk'),
        amount: 250,
        unit: 'ml',
        state: 'home',
        fromRecipes: [asRecipeId('birchermuesli')],
        addedAt: '2026-11-23T10:05:00.000Z',
      };

      await shopping.upsert(broccoli);
      await shopping.upsert(milk);

      const fetched = await shopping.get('shop_broccoli_g');
      expect(fetched).toEqual(broccoli);
      expect(await shopping.get('constructor')).toBeUndefined();
      expect(await shopping.get('__proto__')).toBeUndefined();

      const listed = await shopping.list();
      expect(listed.length).toBe(2);

      // Zustand aktualisieren (offen -> im Korb)
      await shopping.upsert({ ...broccoli, state: 'cart' });
      expect((await shopping.get('shop_broccoli_g'))?.state).toBe('cart');

      await shopping.remove('shop_milk_ml');
      expect((await shopping.list()).map((i) => i.id)).toEqual([
        'shop_broccoli_g',
      ]);

      await shopping.replaceAll([milk]);
      expect((await shopping.list()).map((i) => i.id)).toEqual([
        'shop_milk_ml',
      ]);

      await shopping.clear();
      expect(await shopping.list()).toEqual([]);
    });

    it('RatingsRepository: Sterne (1–5), Merkliste, Validierung und Schutz gegen Prototype-Schlüssel', async () => {
      const { ratings } = setup();

      expect(await ratings.getRating('oven_salmon')).toBeNull();
      expect(await ratings.isSaved('oven_salmon')).toBe(false);
      expect(await ratings.listRatings()).toEqual({});
      expect(await ratings.listSaved()).toEqual([]);

      await ratings.setRating('oven_salmon', 5);
      await ratings.setRating('pho', 4);
      expect(await ratings.getRating('oven_salmon')).toBe(5);
      expect(await ratings.listRatings()).toEqual({
        oven_salmon: 5,
        pho: 4,
      });

      // Ungültige Bewertung ablehnen
      await expect(ratings.setRating('oven_salmon', 6)).rejects.toThrow();
      await expect(ratings.setRating('oven_salmon', 0)).rejects.toThrow();

      // Löschen via null
      await ratings.setRating('pho', null);
      expect(await ratings.getRating('pho')).toBeNull();
      expect(await ratings.listRatings()).toEqual({ oven_salmon: 5 });

      // Merkliste
      await ratings.setSaved('birchermuesli', true);
      await ratings.setSaved('oven_salmon', true);
      expect(await ratings.isSaved('birchermuesli')).toBe(true);
      expect(await ratings.listSaved()).toEqual([
        'birchermuesli',
        'oven_salmon',
      ]);

      await ratings.setSaved('birchermuesli', false);
      expect(await ratings.isSaved('birchermuesli')).toBe(false);
      expect(await ratings.listSaved()).toEqual(['oven_salmon']);

      // Prototype-Schlüssel werden ignoriert
      await ratings.setRating('constructor', 5);
      await ratings.setSaved('__proto__', true);
      expect(await ratings.getRating('constructor')).toBeNull();
      expect(await ratings.isSaved('__proto__')).toBe(false);

      await ratings.clear();
      expect(await ratings.listRatings()).toEqual({});
      expect(await ratings.listSaved()).toEqual([]);
    });

    it('PlanRepository: leerer Startzustand, Speichern/Lesen, Bereinigung ungültiger Daten und clear', async () => {
      const { plan } = setup();
      const fixedNow = new Date(2026, 10, 25, 10, 0, 0);

      expect(await plan.get(fixedNow)).toEqual({ days: 5, items: [] });

      const saved = await plan.set(
        {
          days: 7,
          items: [
            {
              id: 'pitem01',
              date: '2026-11-25',
              slot: 'dinner',
              recipeId: asRecipeId('oven_salmon'),
              portions: 3,
            },
            {
              // Ungültiges Rezept & XSS-Payload wird beim Speichern verworfen
              id: 'pitem02',
              date: '2026-11-25',
              slot: 'lunch',
              recipeId: asRecipeId('<script>alert(1)</script>'),
              portions: 2,
            },
          ],
        },
        fixedNow,
      );

      expect(saved.days).toBe(7);
      expect(saved.items).toHaveLength(1);
      expect(saved.items[0]?.recipeId).toBe('oven_salmon');
      expect(await plan.get(fixedNow)).toEqual(saved);

      await plan.clear();
      expect(await plan.get(fixedNow)).toEqual({ days: 5, items: [] });
    });

    it('ProfileRepository: empty default, CRUD, update, sexForCalc "na" rejection, prototype guard, and clear (E17b)', async () => {
      const { profile } = setup();
      const fixedNow = new Date(2026, 10, 29, 12, 0, 0);

      expect(await profile.getStored(fixedNow)).toBeNull();
      expect(await profile.get(fixedNow)).toEqual(DEFAULT_PROFILE);

      const saved = await profile.set(
        {
          id: 'primary',
          name: 'Profile One',
          birthDate: '1991-04-12',
          sexForCalc: 'f',
          heightCm: 168,
          currentWeightKg: 70.4,
          targetWeightKg: 64,
          goal: 'lose',
          pace: 'sustainable',
          proteinTargetG: 120,
          onboardingComplete: true,
          pregnancySelfReport: true,
          eatingDisorderRiskSelfReport: false,
        },
        fixedNow,
      );
      expect(saved.onboardingComplete).toBe(true);
      expect(saved.goal).toBe('lose'); // pregnancy never blocks lose
      expect(await profile.getStored(fixedNow)).toEqual(saved);
      expect(await profile.get(fixedNow)).toEqual(saved);

      // Partial update with 'na' strips sexForCalc and marks profile incomplete
      const patched = await profile.update(
        {
          sexForCalc: 'na' as unknown as Profile['sexForCalc'],
          onboardingComplete: true,
        },
        fixedNow,
      );
      expect(patched.sexForCalc).toBeUndefined();
      expect(patched.onboardingComplete).toBe(false);

      // Prototype-polluted or non-object inputs reject with generic G1 StorageOperationError
      const polluted = JSON.parse('{"__proto__":{"x":1},"goal":"keep"}');
      await expect(profile.set(polluted, fixedNow)).rejects.toMatchObject({
        code: 'storage.error.invalid',
        message: 'storage.error.invalid',
      });
      await expect(
        profile.set(null as unknown as Profile, fixedNow),
      ).rejects.toBeInstanceOf(StorageOperationError);
      await expect(
        profile.update(polluted as Partial<Profile>, fixedNow),
      ).rejects.toMatchObject({
        code: 'storage.error.invalid',
        message: 'storage.error.invalid',
      });

      await profile.clear();
      expect(await profile.getStored(fixedNow)).toBeNull();
      expect(await profile.get(fixedNow)).toEqual(DEFAULT_PROFILE);
    });

    it('ProfileRepository (L1/I1): preserves confirmation when customKcal is unchanged and clears it whenever customKcal changes', async () => {
      const { profile } = setup();
      const fixedNow = new Date('2026-11-29T12:00:00.000Z');
      const confirmedAt = '2026-11-29T11:55:00.000Z';

      const confirmed = await profile.set(
        {
          id: 'primary',
          name: 'Profile One',
          birthDate: '1991-04-12',
          sexForCalc: 'f',
          heightCm: 168,
          currentWeightKg: 70.4,
          targetWeightKg: 64,
          goal: 'lose',
          pace: 'custom_kcal',
          customKcal: 1150,
          customKcalConfirmedAt: confirmedAt,
          customKcalConfirmedAtKcal: 1150,
          proteinTargetG: 120,
          onboardingComplete: true,
        },
        fixedNow,
      );
      expect(confirmed.customKcalConfirmedAt).toBe(confirmedAt);
      expect(confirmed.customKcalConfirmedAtKcal).toBe(1150);

      // Updating an unrelated field keeps the confirmation pair intact
      const renamed = await profile.update({ name: 'Profile Two' }, fixedNow);
      expect(renamed.customKcal).toBe(1150);
      expect(renamed.customKcalConfirmedAt).toBe(confirmedAt);
      expect(renamed.customKcalConfirmedAtKcal).toBe(1150);

      // Changing customKcal via update() clears the old confirmation stamp (L1)
      const lowered = await profile.update({ customKcal: 1050 }, fixedNow);
      expect(lowered.customKcal).toBe(1050);
      expect(lowered.customKcalConfirmedAt).toBeUndefined();
      expect(lowered.customKcalConfirmedAtKcal).toBeUndefined();

      // Re-confirm at 1050, then change customKcal via set() carrying old stamp -> cleared (L1)
      const reconfirmedAt = '2026-11-29T11:58:00.000Z';
      const reconfirmed = await profile.update(
        {
          customKcalConfirmedAt: reconfirmedAt,
          customKcalConfirmedAtKcal: 1050,
        },
        fixedNow,
      );
      expect(reconfirmed.customKcalConfirmedAt).toBe(reconfirmedAt);
      expect(reconfirmed.customKcalConfirmedAtKcal).toBe(1050);

      const changedViaSet = await profile.set(
        {
          ...reconfirmed,
          customKcal: 1100,
        },
        fixedNow,
      );
      expect(changedViaSet.customKcal).toBe(1100);
      expect(changedViaSet.customKcalConfirmedAt).toBeUndefined();
      expect(changedViaSet.customKcalConfirmedAtKcal).toBeUndefined();

      // Changing customKcal WITH a fresh confirmation pair keeps the new confirmation
      const freshAt = '2026-11-29T11:59:00.000Z';
      const freshConfirmed = await profile.set(
        {
          ...reconfirmed,
          customKcal: 1000,
          customKcalConfirmedAt: freshAt,
          customKcalConfirmedAtKcal: 1000,
        },
        fixedNow,
      );
      expect(freshConfirmed.customKcal).toBe(1000);
      expect(freshConfirmed.customKcalConfirmedAt).toBe(freshAt);
      expect(freshConfirmed.customKcalConfirmedAtKcal).toBe(1000);

      // Unpaired confirmation (missing customKcalConfirmedAtKcal) is dropped (L1)
      const unpaired = await profile.set(
        {
          ...reconfirmed,
          customKcal: 1050,
          customKcalConfirmedAt: freshAt,
          customKcalConfirmedAtKcal: undefined,
        },
        fixedNow,
      );
      expect(unpaired.customKcalConfirmedAt).toBeUndefined();
      expect(unpaired.customKcalConfirmedAtKcal).toBeUndefined();

      // Future confirmation timestamp (> 5 min clock skew) is dropped (I1)
      const futureStamp = await profile.set(
        {
          ...reconfirmed,
          customKcal: 1050,
          customKcalConfirmedAt: '2026-11-29T12:06:00.000Z',
          customKcalConfirmedAtKcal: 1050,
        },
        fixedNow,
      );
      expect(futureStamp.customKcalConfirmedAt).toBeUndefined();
      expect(futureStamp.customKcalConfirmedAtKcal).toBeUndefined();
    });

    it('JournalRepository: daily last-write-wins, sorting, validation, cap enforcement, replaceWeights, removeWeight, and clear (E17b)', async () => {
      const { journal } = setup();
      const fixedNow = new Date(2026, 10, 29, 12, 0, 0);

      expect(await journal.listWeights(fixedNow)).toEqual([]);
      expect(await journal.getWeight('2026-11-29', fixedNow)).toBeUndefined();
      expect(await journal.getWeight('not-a-date', fixedNow)).toBeUndefined();

      await journal.putWeight({ date: '2026-11-29', kg: 72.46 }, fixedNow);
      await journal.putWeight({ date: '2026-11-27', kg: 73.1 }, fixedNow);
      // Same local day overwrites previous entry (last write wins)
      const updated = await journal.putWeight(
        { date: '2026-11-29', kg: 72.1 },
        fixedNow,
      );
      expect(updated).toEqual({ date: '2026-11-29', kg: 72.1 });
      expect(await journal.getWeight('2026-11-29', fixedNow)).toEqual({
        date: '2026-11-29',
        kg: 72.1,
      });
      expect(await journal.listWeights(fixedNow)).toEqual([
        { date: '2026-11-27', kg: 73.1 },
        { date: '2026-11-29', kg: 72.1 },
      ]);

      // Invalid entries throw generic G1 error without leaking raw input values
      await expect(
        journal.putWeight({ date: '2026-11-30', kg: 71.2 }, fixedNow),
      ).rejects.toMatchObject({
        code: 'storage.error.invalid',
        message: 'storage.error.invalid',
      });
      await expect(
        journal.putWeight({ date: '2026-11-28', kg: 12.3 }, fixedNow),
      ).rejects.toMatchObject({
        code: 'storage.error.invalid',
        message: 'storage.error.invalid',
      });

      // Invalid removeWeight date is a no-op; valid date deletes entry
      await journal.removeWeight('invalid');
      expect(await journal.listWeights(fixedNow)).toHaveLength(2);
      await journal.removeWeight('2026-11-27');
      expect(await journal.listWeights(fixedNow)).toEqual([
        { date: '2026-11-29', kg: 72.1 },
      ]);

      // replaceWeights rejects non-array / polluted inputs with generic G1 error
      await expect(
        journal.replaceWeights(
          'bad' as unknown as readonly WeightEntry[],
          fixedNow,
        ),
      ).rejects.toMatchObject({ code: 'storage.error.invalid' });
      await expect(
        journal.replaceWeights(
          [JSON.parse('{"__proto__":{"p":1},"date":"2026-11-28","kg":70}')],
          fixedNow,
        ),
      ).rejects.toMatchObject({ code: 'storage.error.invalid' });

      // replaceWeights handles empty array and cap enforcement
      expect(await journal.replaceWeights([], fixedNow)).toEqual([]);
      const bulk = Array.from(
        { length: WEIGHT_LOG_MAX_ENTRIES },
        (_, idx) => ({
          date: todayLocalIso(new Date(2024, 0, 1 + idx)),
          kg: 75,
        }),
      );
      await journal.replaceWeights(bulk, fixedNow);
      expect(await journal.listWeights(fixedNow)).toHaveLength(
        WEIGHT_LOG_MAX_ENTRIES,
      );
      // Adding one more entry prunes the oldest entry to maintain cap
      await journal.putWeight({ date: '2026-11-29', kg: 74.5 }, fixedNow);
      const afterCap = await journal.listWeights(fixedNow);
      expect(afterCap).toHaveLength(WEIGHT_LOG_MAX_ENTRIES);
      expect(afterCap[0]?.date).toBe('2024-01-02');
      expect(afterCap[afterCap.length - 1]).toEqual({
        date: '2026-11-29',
        kg: 74.5,
      });

      await journal.clear();
      expect(await journal.listWeights(fixedNow)).toEqual([]);
    });

    it('ShareHistoryRepository: versions one sid per recipient, reloads names, and replaces the receive log by sid', async () => {
      const { shareHistory } = setup();
      expect(await shareHistory.get()).toEqual({
        from: '',
        labels: [],
        hist: [],
        rx: [],
      });

      const info = {
        kind: 'recipe' as const,
        tk: 'oats',
        label: ' Person A ',
        from: '<Person X>',
        h: 'ab',
        now: 10,
      };
      const first = await shareHistory.recordShare(info);
      expect(info.label).toBe(' Person A ');
      expect(first.entry).toMatchObject({
        rev: 1,
        label: 'Person A',
        from: 'Person X',
        tk: 'oats',
      });

      const second = await shareHistory.recordShare({
        kind: 'recipe',
        tk: 'oats',
        label: 'Person A',
        from: 'Person X',
        h: 'cd',
        now: 20,
      });
      expect(second.entry?.sid).toBe(first.entry?.sid);
      expect(second.entry?.rev).toBe(2);

      const other = await shareHistory.recordShare({
        kind: 'recipe',
        tk: 'oats',
        label: 'Person B',
        from: 'Person X',
        h: 'cd',
        now: 30,
      });
      expect(other.entry?.sid).not.toBe(first.entry?.sid);

      const loaded = await shareHistory.get();
      expect(loaded.from).toBe('Person X');
      expect(loaded.labels).toEqual(['Person B', 'Person A']);
      expect(loaded.hist).toHaveLength(2);
      expect(window.localStorage.getItem('edovita.share.v1')).toBeNull();

      const sid = first.entry?.sid ?? '';
      await shareHistory.rxRecord(sid, 2);
      const replaced = await shareHistory.rxRecord(sid, 3);
      expect(replaced.rx).toEqual([{ sid, rev: 3 }]);
      expect((await shareHistory.get()).rx).toEqual([{ sid, rev: 3 }]);

      await shareHistory.clear();
      expect(await shareHistory.get()).toEqual({
        from: '',
        labels: [],
        hist: [],
        rx: [],
      });
    });

    it('confirmReceivedShare writes the list and the log once, then diffs a higher revision', async () => {
      const bundle = setup();
      const sid = 'scontract1';
      const nowIso = '2026-11-29T08:00:00.000Z';
      const kept: ShoppingItem = {
        id: 'broccoli__g',
        food: asFoodId('broccoli'),
        amount: 20,
        unit: 'g',
        qtyHave: 8,
        qtyPlan: 0,
        qtyExtra: 20,
        state: 'home',
        fromRecipes: [],
        recipesPlan: [],
        recipesExtra: [],
        addedAt: nowIso,
      };
      await bundle.shopping.replaceAll([kept]);
      const first = await bundle.confirmReceivedShare({
        sid,
        rev: 1,
        lines: [
          { food: 'rice', unit: 'g', amount: 300 },
          { food: 'salmon', unit: 'g', amount: 200 },
        ],
        mode: 'confirm',
        nowIso,
      });
      expect(first.action).toBe('wrote');
      expect(first.items.find((entry) => entry.food === 'rice')?.amount).toBe(300);
      expect(first.items.find((entry) => entry.food === 'broccoli')).toMatchObject({
        amount: 20,
        qtyHave: 8,
        state: 'home',
      });
      expect((await bundle.shareHistory.get()).rx[0]).toMatchObject({ sid, rev: 1 });

      const snapshot = await bundle.shopping.list();
      const second = await bundle.confirmReceivedShare({
        sid,
        rev: 1,
        lines: [
          { food: 'rice', unit: 'g', amount: 300 },
          { food: 'salmon', unit: 'g', amount: 200 },
        ],
        mode: 'confirm',
        nowIso,
      });
      expect(second.action).toBe('noop');
      expect(await bundle.shopping.list()).toEqual(snapshot);
      expect((await bundle.shareHistory.get()).rx[0]?.rev).toBe(1);

      const bumped = await bundle.confirmReceivedShare({
        sid,
        rev: 2,
        lines: [
          { food: 'rice', unit: 'g', amount: 300 },
          { food: 'salmon', unit: 'g', amount: 50 },
        ],
        mode: 'confirm',
        nowIso,
      });
      expect(bumped.action).toBe('wrote');
      expect(bumped.items.find((entry) => entry.food === 'rice')?.amount).toBe(300);
      expect(bumped.items.find((entry) => entry.food === 'salmon')?.amount).toBe(50);
      expect((await bundle.shopping.list()).find((entry) => entry.food === 'salmon')?.amount).toBe(
        50,
      );
      expect(
        (await bundle.shopping.list()).find((entry) => entry.food === 'broccoli')?.qtyHave,
      ).toBe(8);
      expect((await bundle.shareHistory.get()).rx[0]?.rev).toBe(2);
    });

    it('keeps an apostrophe in a recipient label and diacritics in the sender name', async () => {
      const { shareHistory } = setup();
      const saved = await shareHistory.recordShare({
        kind: 'recipe',
        tk: 'oats',
        label: "O'Brien",
        from: 'naïve',
        h: 'ab',
        now: 40,
      });
      expect(saved.entry?.label).toBe("O'Brien");
      expect(saved.entry?.from).toBe('naïve');
      expect((await shareHistory.get()).from).toBe('naïve');
      await shareHistory.replace({
        from: "O'Brien",
        labels: ['Kitchen'],
        hist: [],
        rx: [],
      });
      expect(await shareHistory.get()).toEqual({
        from: "O'Brien",
        labels: ['Kitchen'],
        hist: [],
        rx: [],
      });
    });
  });
}

runRepositoryContractSuite('Memory*Repository', () => {
  const bundle = createMemoryStorage();
  return {
    bundle,
    teardown: async () => {
      await bundle.settings.clear();
      await bundle.profile.clear();
      await bundle.journal.clear();
      await bundle.shopping.clear();
      await bundle.ratings.clear();
      await bundle.plan.clear();
      await bundle.shareHistory.clear();
    },
  };
});

let dbCounter = 0;
runRepositoryContractSuite('Dexie*Repository', () => {
  dbCounter += 1;
  const dbName = `edovita_contract_${dbCounter}_${Date.now()}`;
  const dexieBundle: DexieStorageBundle = createDexieStorage(dbName);
  return {
    bundle: dexieBundle,
    teardown: async () => {
      await dexieBundle.db.delete();
    },
  };
});
