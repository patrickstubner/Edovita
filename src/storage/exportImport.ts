import { FOODS, RECIPES } from '../../content/generated/catalog-index.ts';
import { LANGUAGES_REGISTRY } from '../../content/generated/locales-index.ts';
import {
  RECIPE_ID_RE,
  asRecipeId,
  buildPlanExportBundle,
  coercePlan,
  coerceProfile,
  coerceWeightLog,
  createExportBundleV1Schema,
  createSettingsSchema,
  hasForbiddenOwnKey,
  isSafeRecordKey,
  parsePlanExportBundle,
  shoppingItemsToTransferExport,
  transferBundleToShoppingItems,
  type ExportBundleV1,
  type FoodGroup,
  type LanguagesRegistry,
  type ParsedPlanExportBundle,
  type PlanExportBundle,
  type PlanExportErrorCode,
  type Recipe,
  type Result,
} from '../domain/index.ts';
import type { EdovitaDb } from './db.ts';
import { StorageOperationError, toGenericStorageError } from './errors.ts';
import type { StorageBundle } from './repositories.ts';

const KNOWN_RECIPE_IDS: ReadonlySet<string> = new Set(RECIPES.map((r) => r.id));
const KNOWN_FOOD_IDS: ReadonlySet<string> = new Set(FOODS.map((f) => f.id));
const RECIPES_BY_ID: ReadonlyMap<string, Recipe> = new Map(
  RECIPES.map((r) => [r.id, r]),
);
const FOOD_GROUP_BY_ID: ReadonlyMap<string, FoodGroup> = new Map(
  FOODS.map((f) => [f.id, f.group]),
);

/** Registry-gebundenes Settings-Schema (F1/F3a: nur freigegebene UI-Sprachen & registry.secondary). */
export const settingsSchema = createSettingsSchema(LANGUAGES_REGISTRY);

/** Registry-gebundenes Export-Bundle-Schema Format 1 (ADR-002). */
export const exportBundleV1Schema =
  createExportBundleV1Schema(LANGUAGES_REGISTRY);

export type ImportErrorCode = 'parse' | 'schema' | 'write';
export type PlanTransferImportErrorCode = PlanExportErrorCode | 'write';

const MAX_IMPORT_JSON_BYTES = 1_000_000;
const LOCAL_STORAGE_PREFIX = 'edovita.';

/**
 * Exports local user data (including device-only profile and weight log) as a
 * versioned JSON bundle (`format: 1`, ADR-002, ADR-004, E17b). Stays on device.
 * Share history (E15c) is intentionally omitted: it never leaves the device in a file.
 * Uses `safeParse` and throws only a generic G1 `StorageOperationError` (never raw `ZodError`; L3).
 */
export async function exportAll(
  storage: StorageBundle,
  options?: {
    now?: () => Date;
    registry?: LanguagesRegistry;
  },
): Promise<ExportBundleV1> {
  const registry = options?.registry ?? LANGUAGES_REGISTRY;
  const nowDate = (options?.now ?? (() => new Date()))();
  const [settings, profile, weightLog, shopping, ratings, saved, plan] =
    await Promise.all([
      storage.settings.get(),
      storage.profile.getStored(nowDate),
      storage.journal.listWeights(nowDate),
      storage.shopping.list(),
      storage.ratings.listRatings(),
      storage.ratings.listSaved(),
      storage.plan.get(nowDate),
    ]);

  const bundle: ExportBundleV1 = {
    format: 1,
    exportedAt: nowDate.toISOString(),
    data: {
      settings,
      profile,
      weightLog,
      shopping,
      ratings,
      saved,
      plan: {
        days: plan.days,
        items: plan.items.map((it) => ({ ...it })),
      },
    },
  };

  const parsed = createExportBundleV1Schema(registry, nowDate).safeParse(bundle);
  if (!parsed.success) {
    throw new StorageOperationError('storage.error.invalid');
  }
  return parsed.data;
}

/**
 * Validates an ExportBundleV1 (`format: 1`) strictly with zod (including F1/F3a language gates,
 * E17b health profile & weight log rules, and `hasForbiddenOwnKey`) and replaces existing data
 * atomically in a single transaction (G2). On validation or write errors, existing data stays intact.
 */
export async function importAll(
  storage: StorageBundle,
  rawInput: unknown,
  registry: LanguagesRegistry = LANGUAGES_REGISTRY,
  options?: { now?: Date },
): Promise<Result<ExportBundleV1, ImportErrorCode>> {
  let candidate: unknown = rawInput;
  if (typeof rawInput === 'string') {
    if (rawInput.length > MAX_IMPORT_JSON_BYTES) {
      return { ok: false, error: 'parse' };
    }
    try {
      candidate = JSON.parse(rawInput);
    } catch {
      return { ok: false, error: 'parse' };
    }
  }

  if (hasForbiddenOwnKey(candidate)) {
    return { ok: false, error: 'schema' };
  }

  const now = options?.now;
  const parsed = createExportBundleV1Schema(registry, now).safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, error: 'schema' };
  }

  const bundle = parsed.data;
  const { settings, profile, weightLog, shopping, ratings, saved, plan } =
    bundle.data;

  const safeProfile =
    profile === undefined
      ? undefined
      : profile === null
        ? null
        : coerceProfile(profile, { now });

  const safeWeightLog =
    weightLog === undefined
      ? undefined
      : coerceWeightLog(weightLog, { now });

  const safeRatings: Record<string, number> | undefined =
    ratings === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(ratings).filter(
            ([recipeId]) =>
              RECIPE_ID_RE.test(recipeId) && isSafeRecordKey(recipeId),
          ),
        );

  const safeSaved =
    saved === undefined
      ? undefined
      : saved
          .filter(
            (recipeId) =>
              RECIPE_ID_RE.test(recipeId) && isSafeRecordKey(recipeId),
          )
          .map(asRecipeId);

  const safePlan =
    plan === undefined
      ? undefined
      : coercePlan(plan, { knownRecipeIds: KNOWN_RECIPE_IDS, now });

  if (storage.applyImport) {
    try {
      await storage.applyImport(
        {
          settings,
          profile: safeProfile,
          weightLog: safeWeightLog,
          shopping,
          ratings: safeRatings,
          saved: safeSaved,
          plan: safePlan,
        },
        now,
      );
      return { ok: true, value: bundle };
    } catch {
      return { ok: false, error: 'write' };
    }
  }

  // Fallback for custom StorageBundle implementations without applyImport: snapshot + rollback
  const prevSettings = storage.settings.getStored
    ? await storage.settings.getStored()
    : await storage.settings.get();
  const prevProfile = await storage.profile.getStored(now);
  const prevWeights = await storage.journal.listWeights(now);
  const prevShopping = await storage.shopping.list();
  const prevRatings = await storage.ratings.listRatings();
  const prevSaved = await storage.ratings.listSaved();
  const prevPlan = await storage.plan.get(now);

  try {
    if (settings !== undefined) {
      await storage.settings.set(settings);
    }
    if (safeProfile !== undefined) {
      if (safeProfile === null) {
        await storage.profile.clear();
      } else {
        await storage.profile.set(safeProfile, now);
      }
    }
    if (safeWeightLog !== undefined) {
      await storage.journal.replaceWeights(safeWeightLog, now);
    }
    if (shopping !== undefined) {
      await storage.shopping.replaceAll(shopping);
    }
    if (safeRatings !== undefined || safeSaved !== undefined) {
      await storage.ratings.clear();
      if (safeRatings !== undefined) {
        for (const [recipeId, stars] of Object.entries(safeRatings)) {
          await storage.ratings.setRating(recipeId, stars);
        }
      }
      if (safeSaved !== undefined) {
        for (const recipeId of safeSaved) {
          await storage.ratings.setSaved(recipeId, true);
        }
      }
    }
    if (safePlan !== undefined) {
      await storage.plan.set(safePlan, now);
    }
    return { ok: true, value: bundle };
  } catch {
    try {
      if (prevSettings === null) {
        await storage.settings.clear();
      } else {
        await storage.settings.set(prevSettings);
      }
      if (prevProfile === null) {
        await storage.profile.clear();
      } else {
        await storage.profile.set(prevProfile, now);
      }
      await storage.journal.replaceWeights(prevWeights, now);
      await storage.shopping.replaceAll(prevShopping);
      await storage.ratings.clear();
      for (const [recipeId, stars] of Object.entries(prevRatings)) {
        await storage.ratings.setRating(recipeId, stars);
      }
      for (const recipeId of prevSaved) {
        await storage.ratings.setSaved(recipeId, true);
      }
      await storage.plan.set(prevPlan, now);
    } catch {
      // Never leak rollback errors outward
    }
    return { ok: false, error: 'write' };
  }
}

/**
 * Erzeugt das Austausch-Bündel für `edovita-plan-einkauf.json` (Prototyp v5.10/v5.10.1, E10 + E11).
 * Enthält Plan, Einkaufsliste und Listenstatus (inkl. `qtyHave`) – niemals Körper-,
 * Gesundheits- oder Einstellungsdaten (ADR-004).
 */
export async function exportPlanTransferBundle(
  storage: StorageBundle,
  options?: { now?: Date },
): Promise<PlanExportBundle> {
  const [plan, shopping] = await Promise.all([
    storage.plan.get(options?.now),
    storage.shopping.list(),
  ]);
  const { shopItems, shopStatus } = shoppingItemsToTransferExport(shopping, {
    knownFoodIds: KNOWN_FOOD_IDS,
    knownRecipeIds: KNOWN_RECIPE_IDS,
    lookupFoodGroup: (id) => FOOD_GROUP_BY_ID.get(id),
  });
  return buildPlanExportBundle(plan, {
    knownRecipeIds: KNOWN_RECIPE_IDS,
    now: options?.now,
    shopItems,
    shopStatus,
  });
}

/**
 * Prüft und übernimmt eine `edovita-plan-einkauf.json`-Datei echt transaktional über Dexie (F1b / G2 / E11).
 * Übernimmt `plan`, `shopItems` und `shopStatus` gemeinsam (inkl. `refreshPlanQuantities` + `capHaveToNeed`)
 * in einer einzigen Dexie-`rw`-Transaktion; bei Validierungs- oder Schreibfehlern bleiben bestehende Daten
 * vollständig unverändert (alles oder nichts).
 */
export async function importPlanTransferBundle(
  storage: StorageBundle,
  rawText: string,
  options?: { now?: Date },
): Promise<Result<ParsedPlanExportBundle, PlanTransferImportErrorCode>> {
  const parsed = parsePlanExportBundle(rawText, {
    knownRecipeIds: KNOWN_RECIPE_IDS,
    knownFoodIds: KNOWN_FOOD_IDS,
    now: options?.now,
  });
  if (!parsed.ok) {
    return parsed;
  }

  const bundle = parsed.value;
  const now = options?.now ?? new Date();
  const existingShopping = await storage.shopping.list();
  const nextShopping = transferBundleToShoppingItems(bundle, existingShopping, {
    lookupRecipe: (id) => RECIPES_BY_ID.get(id),
    now,
  });

  if (storage.applyImport) {
    try {
      await storage.applyImport({
        ...(bundle.plan !== null ? { plan: bundle.plan } : {}),
        shopping: nextShopping,
      });
      return { ok: true, value: bundle };
    } catch {
      return { ok: false, error: 'write' };
    }
  }

  const prevPlan = await storage.plan.get(now);
  try {
    if (bundle.plan !== null) {
      await storage.plan.set(bundle.plan, now);
    }
    await storage.shopping.replaceAll(nextShopping);
    return { ok: true, value: bundle };
  } catch {
    try {
      await storage.plan.set(prevPlan, now);
      await storage.shopping.replaceAll(existingShopping);
    } catch {
      // Rollback-Fehler nicht nach aussen lecken
    }
    return { ok: false, error: 'write' };
  }
}

export function clearEdovitaLocalStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(LOCAL_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Privates Fenster / eingeschränkter Speicherzugriff
  }
}

/**
 * "Delete all" per ADR-004: clears all repositories atomically in a single transaction
 * across all 9 tables (L2 / G2, including device-only health profile, weight log,
 * share history, and received shares), then removes all `edovita.*` keys in
 * `localStorage`. Share history and received shares are wiped here and are not
 * part of `exportAll` or plan transfer.
 */
export async function wipeAll(
  storage: StorageBundle,
  options?: {
    clearLocalStorage?: boolean;
    db?: EdovitaDb;
  },
): Promise<void> {
  try {
    if (options?.db) {
      const db = options.db;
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
    } else if (storage.wipeAll) {
      await storage.wipeAll();
    } else {
      await Promise.all([
        storage.settings.clear(),
        storage.profile.clear(),
        storage.journal.clear(),
        storage.shopping.clear(),
        storage.ratings.clear(),
        storage.plan.clear(),
        storage.shareHistory.clear(),
        storage.receivedShares.clear(),
      ]);
    }
  } catch (err) {
    throw toGenericStorageError(err, 'write');
  }

  if (options?.clearLocalStorage !== false) {
    clearEdovitaLocalStorage();
  }
}
