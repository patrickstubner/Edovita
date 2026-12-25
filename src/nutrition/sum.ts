import { getFoodsMap } from '../catalog/index.ts';
import {
  adaptRecipeIngredients,
  adaptableAntiInflammatoryChanges,
  computeRecipeNutrition,
  type Food,
  type FoodId,
  type Nutrients,
  type NutritionSummary,
  type Recipe,
  type RecipeVariant,
} from '../domain/index.ts';
import { MAX_SERVINGS, MIN_SERVINGS } from './scale.ts';

function toFoodMap(
  foods?: ReadonlyMap<FoodId, Food> | readonly Food[],
): ReadonlyMap<FoodId, Food> {
  if (!foods) {
    return getFoodsMap();
  }
  if (Array.isArray(foods)) {
    return new Map(foods.map((food) => [food.id, food]));
  }
  return foods as ReadonlyMap<FoodId, Food>;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Computes per-serving nutrition from ingredients (`grams × per100g`) per ADR-005.
 * When `variant === 'anti_inflammatory'` and the recipe defines adaptable changes,
 * computes nutrition from the adapted ingredient list.
 */
export function nutrientsPerServing(
  recipe: Recipe,
  foods?: ReadonlyMap<FoodId, Food> | readonly Food[],
  variant?: RecipeVariant,
): NutritionSummary {
  const foodMap = toFoodMap(foods);
  const changes =
    variant === 'anti_inflammatory'
      ? adaptableAntiInflammatoryChanges(recipe)
      : undefined;
  if (!changes) {
    return computeRecipeNutrition(recipe, foodMap);
  }
  return computeRecipeNutrition(
    {
      servings: recipe.servings,
      ingredients: adaptRecipeIngredients(recipe.ingredients, changes),
      nutritionPerServing: recipe.nutritionPerServing,
    },
    foodMap,
  );
}

/**
 * Scales per-serving nutrition to the selected number of servings (1–12),
 * respecting an optional recipe variant (`original` vs `anti_inflammatory`).
 */
export function nutrientsForServings(
  recipe: Recipe,
  servings: number,
  foods?: ReadonlyMap<FoodId, Food> | readonly Food[],
  variant?: RecipeVariant,
): Nutrients {
  if (
    !Number.isInteger(servings) ||
    servings < MIN_SERVINGS ||
    servings > MAX_SERVINGS
  ) {
    throw new RangeError(
      `Portionszahl muss ganzzahlig zwischen ${MIN_SERVINGS} und ${MAX_SERVINGS} liegen (erhalten: ${servings}).`,
    );
  }
  const per = nutrientsPerServing(recipe, foods, variant).values;
  return {
    kcal: Math.round(per.kcal * servings),
    fat: roundTo(per.fat * servings, 1),
    satFat: roundTo(per.satFat * servings, 1),
    carbs: roundTo(per.carbs * servings, 1),
    sugars: roundTo(per.sugars * servings, 1),
    fiber: roundTo(per.fiber * servings, 1),
    protein: roundTo(per.protein * servings, 1),
    salt: roundTo(per.salt * servings, 1),
  };
}

export interface DayPlanNutritionTotal {
  readonly kcal: number;
  readonly protein: number;
  readonly hasValues: boolean;
}

/**
 * Computes daily totals (`kcal` and `protein`) for a meal plan via
 * `nutrientsForServings`, applying adapted ingredients when an item uses
 * `variant: 'anti_inflammatory'` (E10 / ADR-005 / M2).
 */
export function dayPlanNutrition(
  items: ReadonlyArray<{
    readonly recipeId: string;
    readonly portions: number;
    readonly variant?: RecipeVariant;
  }>,
  getRecipeById: (id: string) => Recipe | undefined,
  foods?: ReadonlyMap<FoodId, Food> | readonly Food[],
): DayPlanNutritionTotal {
  let kcal = 0;
  let protein = 0;
  let count = 0;

  for (const item of items) {
    const recipe = getRecipeById(item.recipeId);
    if (!recipe) {
      continue;
    }
    const totals = nutrientsForServings(
      recipe,
      item.portions,
      foods,
      item.variant,
    );
    kcal += totals.kcal;
    protein += totals.protein;
    count += 1;
  }

  return {
    kcal: Math.round(kcal),
    protein: Math.round(protein),
    hasValues: count > 0,
  };
}
