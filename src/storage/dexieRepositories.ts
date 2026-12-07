import { RECIPES } from '../../content/generated/catalog-index.ts';
import { LANGUAGES_REGISTRY } from '../../content/generated/locales-index.ts';
import {
  RECIPE_ID_RE,
  asRecipeId,
  coercePlan,
  coerceProfile,
  coerceRating,
  coerceSettings,
  coerceShoppingItem,
  coerceWeightLog,
  isSafeRecordKey,
  type LanguagesRegistry,
  type MealPlan,
  type RecipeId,
  type Settings,
  type ShoppingItem,
} from '../domain/index.ts';
import { DEFAULT_DB_NAME, EdovitaDb } from './db.ts';
import {
  DexieJournalRepository,
  DexieProfileRepository,
} from './dexieHealthRepositories.ts';
import { toGenericStorageError } from './errors.ts';
import { confirmReceivedShareDexie } from './receiveConfirm.ts';
import { DexieReceivedShareRepository } from './receivedShareRepository.ts';
import { DexieShareHistoryRepository } from './shareHistoryRepository.ts';
import {
  applyWeightDayChange,
  saveProfileAndTodayWeight,
} from './weightDay.ts';
import type {
  PlanRepository,
  RatingsRepository,
  SettingsRepository,
  ShoppingRepository,
  StorageBundle,
  StorageSnapshotPatch,
} from './repositories.ts';

const DEFAULT_KNOWN_RECIPE_IDS: ReadonlySet<string> = new Set(
  RECIPES.map((r) => r.id),
);

function isValidRecipeKey(id: string): boolean {
  return RECIPE_ID_RE.test(id) && isSafeRecordKey(id);
}

export class DexieSettingsRepository implements SettingsRepository {
  private readonly db: EdovitaDb;
  private readonly registry: LanguagesRegistry;

  constructor(
    db: EdovitaDb,
    registry: LanguagesRegistry = LANGUAGES_REGISTRY,
  ) {
    this.db = db;
    this.registry = registry;
  }

  async get(): Promise<Settings> {
    const row = await this.db.settings.get('current');
    return coerceSettings(row?.value, this.registry);
  }

  async getStored(): Promise<Settings | null> {
    const row = await this.db.settings.get('current');
    if (!row) {
      return null;
    }
    return coerceSettings(row.value, this.registry);
  }

  async set(next: Settings): Promise<Settings> {
    const safe = coerceSettings(next, this.registry);
    await this.db.settings.put({ key: 'current', value: safe });
    return { ...safe };
  }

  async update(patch: Partial<Settings>): Promise<Settings> {
    const current = await this.get();
    return this.set({ ...current, ...patch });
  }

  async clear(): Promise<void> {
    await this.db.settings.clear();
  }
}

export class DexieShoppingRepository implements ShoppingRepository {
  private readonly db: EdovitaDb;

  constructor(db: EdovitaDb) {
    this.db = db;
  }

  async list(): Promise<ShoppingItem[]> {
    const rows = await this.db.shopping.toArray();
    const out: ShoppingItem[] = [];
    for (const row of rows) {
      const coerced = coerceShoppingItem(row);
      if (coerced) {
        out.push(coerced);
      }
    }
    return out;
  }

  async get(id: string): Promise<ShoppingItem | undefined> {
    if (!isSafeRecordKey(id)) {
      return undefined;
    }
    const row = await this.db.shopping.get(id);
    if (!row) return undefined;
    return coerceShoppingItem(row) ?? undefined;
  }

  async upsert(item: ShoppingItem): Promise<ShoppingItem> {
    const safe = coerceShoppingItem(item);
    if (!safe) {
      throw new Error('Ungültiger Einkaufsartikel.');
    }
    await this.db.shopping.put(safe);
    return structuredClone(safe);
  }

  async replaceAll(items: readonly ShoppingItem[]): Promise<ShoppingItem[]> {
    const valid: ShoppingItem[] = [];
    for (const item of items) {
      const safe = coerceShoppingItem(item);
      if (safe) {
        valid.push(safe);
      }
    }
    await this.db.transaction('rw', this.db.shopping, async () => {
      await this.db.shopping.clear();
      if (valid.length > 0) {
        await this.db.shopping.bulkPut(valid);
      }
    });
    return valid.map((it) => structuredClone(it));
  }

  async remove(id: string): Promise<void> {
    if (!isSafeRecordKey(id)) return;
    await this.db.shopping.delete(id);
  }

  async clear(): Promise<void> {
    await this.db.shopping.clear();
  }
}

export class DexieRatingsRepository implements RatingsRepository {
  private readonly db: EdovitaDb;

  constructor(db: EdovitaDb) {
    this.db = db;
  }

  async getRating(recipeId: RecipeId | string): Promise<number | null> {
    if (typeof recipeId !== 'string' || !isValidRecipeKey(recipeId)) {
      return null;
    }
    const row = await this.db.ratings.get(recipeId);
    return coerceRating(row?.stars);
  }

  async setRating(
    recipeId: RecipeId | string,
    stars: number | null,
  ): Promise<void> {
    if (typeof recipeId !== 'string' || !isValidRecipeKey(recipeId)) {
      return;
    }
    if (stars === null) {
      await this.db.ratings.delete(recipeId);
      return;
    }
    const safe = coerceRating(stars);
    if (safe === null) {
      throw new Error('Bewertung muss eine ganze Zahl zwischen 1 und 5 sein.');
    }
    await this.db.ratings.put({ recipeId, stars: safe });
  }

  async listRatings(): Promise<Record<string, number>> {
    const rows = await this.db.ratings.toArray();
    const out: Record<string, number> = {};
    for (const row of rows) {
      const safe = coerceRating(row?.stars);
      if (
        typeof row?.recipeId === 'string' &&
        isValidRecipeKey(row.recipeId) &&
        safe !== null
      ) {
        out[row.recipeId] = safe;
      }
    }
    return out;
  }

  async isSaved(recipeId: RecipeId | string): Promise<boolean> {
    if (typeof recipeId !== 'string' || !isValidRecipeKey(recipeId)) {
      return false;
    }
    const row = await this.db.saved.get(recipeId);
    return row !== undefined;
  }

  async setSaved(recipeId: RecipeId | string, saved: boolean): Promise<void> {
    if (typeof recipeId !== 'string' || !isValidRecipeKey(recipeId)) {
      return;
    }
    if (saved) {
      await this.db.saved.put({
        recipeId,
        savedAt: new Date().toISOString(),
      });
    } else {
      await this.db.saved.delete(recipeId);
    }
  }

  async listSaved(): Promise<RecipeId[]> {
    const rows = await this.db.saved.toArray();
    return rows
      .map((r) => r.recipeId)
      .filter((id): id is string => typeof id === 'string' && isValidRecipeKey(id))
      .sort()
      .map((id) => asRecipeId(id));
  }

  async clear(): Promise<void> {
    await this.db.transaction('rw', this.db.ratings, this.db.saved, async () => {
      await this.db.ratings.clear();
      await this.db.saved.clear();
    });
  }
}

export class DexiePlanRepository implements PlanRepository {
  private readonly db: EdovitaDb;
  private readonly knownRecipeIds: ReadonlySet<string>;

  constructor(
    db: EdovitaDb,
    knownRecipeIds: ReadonlySet<string> = DEFAULT_KNOWN_RECIPE_IDS,
  ) {
    this.db = db;
    this.knownRecipeIds = knownRecipeIds;
  }

  async get(now?: Date): Promise<MealPlan> {
    const row = await this.db.plan.get('current');
    return coercePlan(row?.value, {
      knownRecipeIds: this.knownRecipeIds,
      now,
    });
  }

  async set(plan: MealPlan, now?: Date): Promise<MealPlan> {
    const safe = coercePlan(plan, {
      knownRecipeIds: this.knownRecipeIds,
      now,
    });
    await this.db.plan.put({ key: 'current', value: safe });
    return structuredClone(safe);
  }

  async clear(): Promise<void> {
    await this.db.plan.clear();
  }
}

export interface DexieStorageBundle extends StorageBundle {
  readonly db: EdovitaDb;
}

export function createDexieStorage(
  dbName: string = DEFAULT_DB_NAME,
  registry: LanguagesRegistry = LANGUAGES_REGISTRY,
  knownRecipeIds: ReadonlySet<string> = DEFAULT_KNOWN_RECIPE_IDS,
): DexieStorageBundle {
  const db = new EdovitaDb(dbName);
  const profile = new DexieProfileRepository(db);
  const journal = new DexieJournalRepository(db);
  return {
    db,
    settings: new DexieSettingsRepository(db, registry),
    profile,
    journal,
    shopping: new DexieShoppingRepository(db),
    ratings: new DexieRatingsRepository(db),
    plan: new DexiePlanRepository(db, knownRecipeIds),
    shareHistory: new DexieShareHistoryRepository(db),
    receivedShares: new DexieReceivedShareRepository(db),
    applyImport: async (
      patch: StorageSnapshotPatch,
      now?: Date,
    ): Promise<void> => {
      await db.transaction(
        'rw',
        [
          db.settings,
          db.profile,
          db.weightLog,
          db.shopping,
          db.ratings,
          db.saved,
          db.plan,
        ],
        async () => {
          if (patch.settings !== undefined) {
            const safeSettings = coerceSettings(patch.settings, registry);
            await db.settings.put({ key: 'current', value: safeSettings });
          }

          if (patch.profile !== undefined) {
            if (patch.profile === null) {
              await db.profile.clear();
            } else {
              const safeProfile = coerceProfile(patch.profile, { now });
              await db.profile.put({ key: 'current', value: safeProfile });
            }
          }

          if (patch.weightLog !== undefined) {
            const safeWeights = coerceWeightLog(patch.weightLog, { now });
            await db.weightLog.clear();
            if (safeWeights.length > 0) {
              await db.weightLog.bulkPut(safeWeights);
            }
          }

          if (patch.shopping !== undefined) {
            const validItems: ShoppingItem[] = [];
            for (const item of patch.shopping) {
              const safe = coerceShoppingItem(item);
              if (safe) {
                validItems.push(safe);
              }
            }
            await db.shopping.clear();
            if (validItems.length > 0) {
              await db.shopping.bulkPut(validItems);
            }
          }

          if (patch.ratings !== undefined || patch.saved !== undefined) {
            await db.ratings.clear();
            await db.saved.clear();

            if (patch.ratings !== undefined) {
              const ratingRows: Array<{ recipeId: string; stars: number }> = [];
              for (const [recipeId, stars] of Object.entries(patch.ratings)) {
                const safeStars = coerceRating(stars);
                if (isValidRecipeKey(recipeId) && safeStars !== null) {
                  ratingRows.push({ recipeId, stars: safeStars });
                }
              }
              if (ratingRows.length > 0) {
                await db.ratings.bulkPut(ratingRows);
              }
            }

            if (patch.saved !== undefined) {
              const nowIso = new Date().toISOString();
              const savedRows = patch.saved
                .filter((id) => isValidRecipeKey(id))
                .map((recipeId) => ({ recipeId, savedAt: nowIso }));
              if (savedRows.length > 0) {
                await db.saved.bulkPut(savedRows);
              }
            }
          }

          if (patch.plan !== undefined) {
            const safePlan = coercePlan(patch.plan, { knownRecipeIds, now });
            await db.plan.put({ key: 'current', value: safePlan });
          }
        },
      );
    },
    commitWeightDay: (change, now) =>
      db.transaction('rw', db.profile, db.weightLog, () =>
        applyWeightDayChange(profile, journal, change, now),
      ),
    saveProfileWithTodayWeight: (next, today, now) =>
      db.transaction('rw', db.profile, db.weightLog, () =>
        saveProfileAndTodayWeight(profile, journal, next, today, now),
      ),
    confirmReceivedShare: (input) => confirmReceivedShareDexie(db, input),
    wipeAll: async (): Promise<void> => {
      try {
        await db.transaction(
          'rw',
          [
            db.settings,
            db.profile,
            db.weightLog,
            db.shopping,
            db.ratings,
            db.saved,
            db.plan,
            db.shareHistory,
            db.receivedShares,
          ],
          async () => {
            await db.settings.clear();
            await db.profile.clear();
            await db.weightLog.clear();
            await db.shopping.clear();
            await db.ratings.clear();
            await db.saved.clear();
            await db.plan.clear();
            await db.shareHistory.clear();
            await db.receivedShares.clear();
          },
        );
      } catch (err) {
        throw toGenericStorageError(err, 'write');
      }
    },
    close: () => db.close(),
  };
}
