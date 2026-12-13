/**
 * Catalog quantities for shared meals (E15b, issue #62).
 *
 * Pure function: no UI, no storage, no network. Each catalog row is scaled by
 * `amount * portions / servings`, equal `(food, unit)` pairs are summed, and
 * the total is rounded once to one decimal place. Units come only from the
 * catalog allow-list. Unknown recipe ids, unknown food ids, and recipes that
 * are missing usable `servings` or `ingredients` are omitted and counted.
 *
 * Do not import `prototype/data/share-data.js`. Those per-serving figures are
 * click-prototype demo data and are not a source for this function.
 *
 * Follow-up (E15a, issue #61): map the resolved meal list `{ r, p }` onto
 * `{ recipeId, portions }` and pass the device catalog. This module does not
 * encode or parse share links, and it does not embed amounts in a payload.
 */

import { adaptQuantifiedIngredients, isRecipeVariant } from './antiInflammatory.ts';
import { FOOD_ID_RE, RECIPE_ID_RE, isSafeRecordKey } from './schemas.ts';
import {
  UNITS,
  asFoodId,
  asRecipeId,
  type AntiInflammatoryChange,
  type FoodId,
  type RecipeId,
  type RecipeVariant,
  type Unit,
} from './types.ts';

/** Same bounds as plan portions and the E15a share payload: integer 1–8. */
const PORTIONS_MIN = 1;
const PORTIONS_MAX = 8;

/** Same bounds as `recipeSchema` servings. Anything else fails closed. */
const SERVINGS_MIN = 1;
const SERVINGS_MAX = 12;

/** Share payloads cap recipe ids at 40 characters. Food ids use the same ceiling. */
const CATALOG_ID_MAX_LENGTH = 40;

/**
 * Shopping quantities are stored up to 1_000_000 (`qtyPlan` / `qtyExtra`).
 * Larger catalog or summed totals are omitted rather than emitted.
 */
const AMOUNT_MAX = 1_000_000;

const UNIT_SET: ReadonlySet<string> = new Set<Unit>(UNITS);

export interface SharedMealQuantityInput {
  readonly recipeId: string;
  readonly portions: number;
  readonly variant?: RecipeVariant;
}

export interface CatalogIngredientQuantity {
  readonly food: string;
  readonly amount: number;
  readonly unit: string;
}

export interface CatalogRecipeQuantities {
  readonly servings: number;
  readonly ingredients: readonly CatalogIngredientQuantity[];
  readonly antiInflammatoryChanges?: readonly AntiInflammatoryChange[];
}

export interface SharedMealCatalog {
  readonly recipes: Readonly<Record<string, CatalogRecipeQuantities>>;
  readonly foodIds: ReadonlySet<string>;
}

export interface SharedIngredientLine {
  readonly food: FoodId;
  readonly unit: Unit;
  readonly amount: number;
  /** Catalog recipe ids that contributed, first-seen order, no duplicates. */
  readonly recipeIds: readonly RecipeId[];
  /** Set to `'anti_inflammatory'` when an adapted shared meal contributed to this line. */
  readonly variant?: RecipeVariant;
}

export interface SharedMealSkipCounts {
  /** Meal recipe id is well-formed but not an own key of the catalog. */
  readonly unknownRecipes: number;
  /** Ingredient food id is well-formed but not in the catalog food set. */
  readonly unknownFoods: number;
  /** Recipe id was found, but servings or ingredients cannot be used. */
  readonly incompleteRecipes: number;
  /** Meal was missing, mistyped, or outside the id and portion allow-lists. */
  readonly invalidMeals: number;
  /** Ingredient row or summed line was unsafe to emit (unit, amount, or total). */
  readonly invalidIngredients: number;
}

export interface SharedMealQuantityResult {
  readonly lines: readonly SharedIngredientLine[];
  readonly skipped: SharedMealSkipCounts;
}

interface MutableSkipCounts {
  unknownRecipes: number;
  unknownFoods: number;
  incompleteRecipes: number;
  invalidMeals: number;
  invalidIngredients: number;
}

interface LineAccumulator {
  readonly food: FoodId;
  readonly unit: Unit;
  raw: number;
  readonly recipeIds: RecipeId[];
  readonly seenRecipes: Set<string>;
  hasAdapted: boolean;
}

type ParsedIngredient =
  | { readonly status: 'ok'; readonly food: string; readonly unit: Unit; readonly amount: number }
  | { readonly status: 'unknown-food' }
  | { readonly status: 'invalid' };

function emptySkipped(): MutableSkipCounts {
  return {
    unknownRecipes: 0,
    unknownFoods: 0,
    incompleteRecipes: 0,
    invalidMeals: 0,
    invalidIngredients: 0,
  };
}

function roundTenth(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function ownValue(record: object, key: string): unknown {
  if (!Object.hasOwn(record, key)) {
    return undefined;
  }
  return (record as Record<string, unknown>)[key];
}

function isCatalogId(value: string, pattern: RegExp): boolean {
  return (
    value.length >= 1 &&
    value.length <= CATALOG_ID_MAX_LENGTH &&
    pattern.test(value) &&
    isSafeRecordKey(value)
  );
}

function isUnit(value: string): value is Unit {
  return UNIT_SET.has(value);
}

function isValidMeal(value: unknown): value is SharedMealQuantityInput {
  if (!isPlainRecord(value)) {
    return false;
  }
  const recipeId = ownValue(value, 'recipeId');
  const portions = ownValue(value, 'portions');
  const variant = ownValue(value, 'variant');
  if (typeof recipeId !== 'string' || !isCatalogId(recipeId, RECIPE_ID_RE)) {
    return false;
  }
  if (typeof portions !== 'number' || !Number.isInteger(portions)) {
    return false;
  }
  if (portions < PORTIONS_MIN || portions > PORTIONS_MAX) {
    return false;
  }
  if (variant !== undefined && !isRecipeVariant(variant)) {
    return false;
  }
  return true;
}

function recipeRecord(catalog: unknown): Record<string, unknown> | null {
  if (!isPlainRecord(catalog)) {
    return null;
  }
  const recipes = ownValue(catalog, 'recipes');
  if (!isPlainRecord(recipes)) {
    return null;
  }
  return recipes;
}

function foodIdSet(catalog: unknown): ReadonlySet<string> | null {
  if (!isPlainRecord(catalog)) {
    return null;
  }
  const foodIds = ownValue(catalog, 'foodIds');
  if (!(foodIds instanceof Set)) {
    return null;
  }
  return foodIds;
}

function isUsableRecipe(
  value: unknown,
): value is {
  servings: number;
  ingredients: readonly unknown[];
  antiInflammatoryChanges?: readonly AntiInflammatoryChange[];
} {
  if (!isPlainRecord(value)) {
    return false;
  }
  const servings = ownValue(value, 'servings');
  if (typeof servings !== 'number' || !Number.isInteger(servings)) {
    return false;
  }
  if (servings < SERVINGS_MIN || servings > SERVINGS_MAX) {
    return false;
  }
  const ingredients = ownValue(value, 'ingredients');
  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    return false;
  }
  return true;
}

function parseIngredient(
  value: unknown,
  foodIds: ReadonlySet<string> | null,
): ParsedIngredient {
  if (!isPlainRecord(value)) {
    return { status: 'invalid' };
  }
  const food = ownValue(value, 'food');
  const amount = ownValue(value, 'amount');
  const unit = ownValue(value, 'unit');
  if (typeof food !== 'string' || !isCatalogId(food, FOOD_ID_RE)) {
    return { status: 'invalid' };
  }
  if (foodIds === null || !foodIds.has(food)) {
    return { status: 'unknown-food' };
  }
  if (typeof unit !== 'string' || !isUnit(unit)) {
    return { status: 'invalid' };
  }
  if (
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > AMOUNT_MAX
  ) {
    return { status: 'invalid' };
  }
  return { status: 'ok', food, unit, amount };
}

/**
 * Aggregate shopping quantities for a resolved meal list.
 *
 * `meals` is the only share input this function reads (`recipeId`, `portions`, optional `variant`).
 * `catalog` is the on-device recipe and food catalog. Nothing is written.
 */
export function aggregateSharedMealQuantities(
  meals: readonly SharedMealQuantityInput[],
  catalog: SharedMealCatalog,
): SharedMealQuantityResult;
export function aggregateSharedMealQuantities(
  meals: unknown,
  catalog: unknown,
): SharedMealQuantityResult;
export function aggregateSharedMealQuantities(
  meals: unknown,
  catalog: unknown,
): SharedMealQuantityResult {
  const skipped = emptySkipped();
  const lines: SharedIngredientLine[] = [];
  if (!Array.isArray(meals)) {
    skipped.invalidMeals = 1;
    return { lines, skipped };
  }

  const recipes = recipeRecord(catalog);
  const foodIds = foodIdSet(catalog);
  const totals = new Map<string, LineAccumulator>();

  for (const meal of meals) {
    if (!isValidMeal(meal)) {
      skipped.invalidMeals += 1;
      continue;
    }
    if (recipes === null || !Object.hasOwn(recipes, meal.recipeId)) {
      skipped.unknownRecipes += 1;
      continue;
    }
    const recipe = ownValue(recipes, meal.recipeId);
    if (!isUsableRecipe(recipe)) {
      skipped.incompleteRecipes += 1;
      continue;
    }

    const factor = meal.portions / recipe.servings;
    const rawValid: Array<{ readonly food: FoodId; readonly amount: number; readonly unit: Unit }> = [];
    for (const ingredient of recipe.ingredients) {
      const parsed = parseIngredient(ingredient, foodIds);
      if (parsed.status === 'unknown-food') {
        skipped.unknownFoods += 1;
        continue;
      }
      if (parsed.status === 'invalid') {
        skipped.invalidIngredients += 1;
        continue;
      }
      rawValid.push({
        food: asFoodId(parsed.food),
        amount: parsed.amount,
        unit: parsed.unit,
      });
    }

    const changesRaw = ownValue(recipe, 'antiInflammatoryChanges');
    const changes =
      Array.isArray(changesRaw) && changesRaw.length > 0
        ? (changesRaw as readonly AntiInflammatoryChange[])
        : undefined;
    const isAdapted =
      meal.variant === 'anti_inflammatory' && changes !== undefined;
    const effectiveIngredients = isAdapted
      ? adaptQuantifiedIngredients(rawValid, changes, 'anti_inflammatory')
      : rawValid;

    for (const ingredient of effectiveIngredients) {
      const parsed = parseIngredient(ingredient, foodIds);
      if (parsed.status === 'unknown-food') {
        skipped.unknownFoods += 1;
        continue;
      }
      if (parsed.status === 'invalid') {
        skipped.invalidIngredients += 1;
        continue;
      }
      const raw = parsed.amount * factor;
      if (raw > AMOUNT_MAX) {
        skipped.invalidIngredients += 1;
        continue;
      }
      const key = `${parsed.food}\0${parsed.unit}`;
      let line = totals.get(key);
      if (!line) {
        line = {
          food: asFoodId(parsed.food),
          unit: parsed.unit,
          raw: 0,
          recipeIds: [],
          seenRecipes: new Set<string>(),
          hasAdapted: false,
        };
        totals.set(key, line);
      }
      line.raw += raw;
      if (
        isAdapted &&
        'adapted' in ingredient &&
        (ingredient.adapted === 'replaced' || ingredient.adapted === 'reduced')
      ) {
        line.hasAdapted = true;
      }
      if (!line.seenRecipes.has(meal.recipeId)) {
        line.seenRecipes.add(meal.recipeId);
        line.recipeIds.push(asRecipeId(meal.recipeId));
      }
    }
  }

  for (const line of totals.values()) {
    const amount = roundTenth(line.raw);
    if (amount <= 0 || amount > AMOUNT_MAX) {
      skipped.invalidIngredients += 1;
      continue;
    }
    lines.push({
      food: line.food,
      unit: line.unit,
      amount,
      recipeIds: line.recipeIds,
      ...(line.hasAdapted ? { variant: 'anti_inflammatory' as const } : {}),
    });
  }

  return { lines, skipped };
}
