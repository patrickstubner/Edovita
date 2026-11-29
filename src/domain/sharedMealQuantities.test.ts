import { describe, expect, it } from '@rstest/core';
import { getRecipe, listFoods } from '../catalog/index.ts';
import {
  UNITS,
  aggregateSharedMealQuantities,
  asRecipeId,
  type CatalogRecipeQuantities,
  type SharedMealCatalog,
} from './index.ts';

function catalog(
  recipes: Record<string, CatalogRecipeQuantities>,
  foodIds: readonly string[],
): SharedMealCatalog {
  return { recipes, foodIds: new Set(foodIds) };
}

const ZERO_SKIPS = {
  unknownRecipes: 0,
  unknownFoods: 0,
  incompleteRecipes: 0,
  invalidMeals: 0,
  invalidIngredients: 0,
};

describe('aggregateSharedMealQuantities (E15b)', () => {
  it('sums two meals that share a food and unit, scaled from catalog amount and servings', () => {
    const recipes = {
      alpha: {
        servings: 2,
        ingredients: [
          { food: 'tomato', amount: 100, unit: 'g' },
          { food: 'salt', amount: 1, unit: 'pinch' },
        ],
      },
      beta: {
        servings: 4,
        ingredients: [
          { food: 'tomato', amount: 80, unit: 'g' },
          { food: 'salt', amount: 2, unit: 'g' },
          { food: 'oil', amount: 10, unit: 'ml', optional: true, grams: 999 },
        ],
      },
    };
    const result = aggregateSharedMealQuantities(
      [
        { recipeId: 'alpha', portions: 2 },
        { recipeId: 'beta', portions: 2 },
      ],
      catalog(recipes, ['tomato', 'salt', 'oil']),
    );

    expect(result.skipped).toEqual(ZERO_SKIPS);
    expect(result.lines).toEqual([
      {
        food: 'tomato',
        unit: 'g',
        amount: 140,
        recipeIds: [asRecipeId('alpha'), asRecipeId('beta')],
      },
      {
        food: 'salt',
        unit: 'pinch',
        amount: 1,
        recipeIds: [asRecipeId('alpha')],
      },
      {
        food: 'salt',
        unit: 'g',
        amount: 1,
        recipeIds: [asRecipeId('beta')],
      },
      {
        food: 'oil',
        unit: 'ml',
        amount: 5,
        recipeIds: [asRecipeId('beta')],
      },
    ]);
  });

  it('rounds the summed raw total once and keeps a repeated recipe id once', () => {
    const result = aggregateSharedMealQuantities(
      [
        { recipeId: 'gamma', portions: 1 },
        { recipeId: 'gamma', portions: 1 },
      ],
      catalog(
        {
          gamma: {
            servings: 3,
            ingredients: [{ food: 'pepper', amount: 1, unit: 'g' }],
          },
        },
        ['pepper'],
      ),
    );

    expect(result.skipped).toEqual(ZERO_SKIPS);
    expect(result.lines).toEqual([
      {
        food: 'pepper',
        unit: 'g',
        amount: 0.7,
        recipeIds: [asRecipeId('gamma')],
      },
    ]);
  });

  it('accepts every catalog unit and the portion and serving bounds', () => {
    const ingredients = UNITS.map((unit) => ({
      food: `food_${unit}`,
      amount: 2,
      unit,
    }));
    const foodIds = ingredients.map((row) => row.food);
    const result = aggregateSharedMealQuantities(
      [
        { recipeId: 'bounds_low', portions: 1 },
        { recipeId: 'bounds_high', portions: 8 },
        { recipeId: 'all_units', portions: 1 },
      ],
      catalog(
        {
          bounds_low: {
            servings: 1,
            ingredients: [{ food: 'food_g', amount: 3, unit: 'g' }],
          },
          bounds_high: {
            servings: 12,
            ingredients: [{ food: 'food_g', amount: 12, unit: 'g' }],
          },
          all_units: { servings: 2, ingredients },
        },
        foodIds,
      ),
    );

    expect(result.skipped).toEqual(ZERO_SKIPS);
    const grams = result.lines.find((line) => line.food === 'food_g' && line.unit === 'g');
    expect(grams?.amount).toBe(3 + 8 + 1);
    expect(result.lines).toHaveLength(UNITS.length);
    for (const unit of UNITS) {
      expect(result.lines.some((line) => line.unit === unit)).toBe(true);
    }
  });

  it('omits and counts unknown recipes, unknown foods, and incomplete recipes', () => {
    const inherited = Object.create({
      servings: 2,
      ingredients: [{ food: 'salt', amount: 9, unit: 'g' }],
    }) as CatalogRecipeQuantities;
    const result = aggregateSharedMealQuantities(
      [
        { recipeId: 'missing_recipe', portions: 1 },
        { recipeId: 'also_missing', portions: 2 },
        { recipeId: 'inherited_recipe', portions: 1 },
        { recipeId: 'empty_ings', portions: 1 },
        { recipeId: 'no_servings', portions: 1 },
        { recipeId: 'string_servings', portions: 1 },
        { recipeId: 'fractional_servings', portions: 1 },
        { recipeId: 'zero_servings', portions: 1 },
        { recipeId: 'huge_servings', portions: 1 },
        { recipeId: 'ings_string', portions: 1 },
        { recipeId: 'undefined_body', portions: 1 },
        { recipeId: 'known', portions: 1 },
      ],
      catalog(
        {
          inherited_recipe: inherited,
          empty_ings: { servings: 2, ingredients: [] },
          no_servings: { ingredients: [{ food: 'salt', amount: 1, unit: 'g' }] } as unknown as CatalogRecipeQuantities,
          string_servings: { servings: '2', ingredients: [{ food: 'salt', amount: 1, unit: 'g' }] } as unknown as CatalogRecipeQuantities,
          fractional_servings: { servings: 2.5, ingredients: [{ food: 'salt', amount: 1, unit: 'g' }] },
          zero_servings: { servings: 0, ingredients: [{ food: 'salt', amount: 1, unit: 'g' }] },
          huge_servings: { servings: 13, ingredients: [{ food: 'salt', amount: 1, unit: 'g' }] },
          ings_string: { servings: 2, ingredients: 'salt' } as unknown as CatalogRecipeQuantities,
          undefined_body: undefined as unknown as CatalogRecipeQuantities,
          known: {
            servings: 1,
            ingredients: [
              { food: 'salt', amount: 4, unit: 'g' },
              { food: 'not_in_foods', amount: 3, unit: 'g' },
              { food: 'also_missing_food', amount: 1, unit: 'pc' },
            ],
          },
        },
        ['salt'],
      ),
    );

    expect(result.lines).toEqual([
      {
        food: 'salt',
        unit: 'g',
        amount: 4,
        recipeIds: [asRecipeId('known')],
      },
    ]);
    expect(result.skipped).toEqual({
      unknownRecipes: 2,
      unknownFoods: 2,
      incompleteRecipes: 9,
      invalidMeals: 0,
      invalidIngredients: 0,
    });
  });

  it('rejects unsafe ids, bad portions, bad units, and non-finite amounts', () => {
    const meals = [
      null,
      { portions: 1 },
      { recipeId: 12, portions: 1 },
      { recipeId: '', portions: 1 },
      { recipeId: 'a'.repeat(41), portions: 1 },
      { recipeId: 'Bad-Id', portions: 1 },
      { recipeId: 'constructor', portions: 1 },
      { recipeId: 'prototype', portions: 1 },
      { recipeId: '__proto__', portions: 1 },
      { recipeId: 'alpha', portions: '2' },
      { recipeId: 'alpha', portions: 1.5 },
      { recipeId: 'alpha', portions: 0 },
      { recipeId: 'alpha', portions: 9 },
      Object.create({ recipeId: 'alpha', portions: 2 }),
      { recipeId: 'alpha', portions: 1 },
    ];
    const result = aggregateSharedMealQuantities(meals, catalog(
      {
        alpha: {
          servings: 1,
          ingredients: [
            null,
            { amount: 1, unit: 'g' },
            { food: 4, amount: 1, unit: 'g' },
            { food: 'Nope', amount: 1, unit: 'g' },
            { food: 'constructor', amount: 1, unit: 'g' },
            { food: 'salt', unit: 'g' },
            { food: 'salt', amount: '10', unit: 'g' },
            { food: 'salt', amount: Number.POSITIVE_INFINITY, unit: 'g' },
            { food: 'salt', amount: 0, unit: 'g' },
            { food: 'salt', amount: 1_000_001, unit: 'g' },
            { food: 'salt', amount: 2, unit: 1 },
            { food: 'salt', amount: 2, unit: 'cup' },
            Object.create({ food: 'salt', amount: 8, unit: 'g' }),
            { food: 'salt', amount: 2, unit: 'g', grams: 50 },
          ],
        },
        constructor: {
          servings: 1,
          ingredients: [{ food: 'salt', amount: 99, unit: 'g' }],
        },
      },
      ['salt'],
    ));

    expect(result.lines).toEqual([
      {
        food: 'salt',
        unit: 'g',
        amount: 2,
        recipeIds: [asRecipeId('alpha')],
      },
    ]);
    expect(result.skipped).toEqual({
      unknownRecipes: 0,
      unknownFoods: 0,
      incompleteRecipes: 0,
      invalidMeals: 14,
      invalidIngredients: 13,
    });
    expect((Object.prototype as { polluted?: unknown }).polluted).toBeUndefined();
  });

  it('fail-closes when the meal list or catalog shape is unusable', () => {
    const validMeal = [{ recipeId: 'alpha', portions: 1 }];
    const usableRecipe = {
      alpha: {
        servings: 2,
        ingredients: [{ food: 'salt', amount: 4, unit: 'g' }],
      },
    };

    expect(aggregateSharedMealQuantities(null, catalog(usableRecipe, ['salt'])).skipped).toEqual({
      ...ZERO_SKIPS,
      invalidMeals: 1,
    });
    expect(aggregateSharedMealQuantities('alpha', null).lines).toEqual([]);

    const missingCatalog = aggregateSharedMealQuantities(validMeal, null);
    expect(missingCatalog.lines).toEqual([]);
    expect(missingCatalog.skipped.unknownRecipes).toBe(1);
    expect(missingCatalog.skipped.invalidMeals).toBe(0);

    const arrayRecipes = aggregateSharedMealQuantities(validMeal, {
      recipes: [],
      foodIds: new Set(['salt']),
    });
    expect(arrayRecipes.skipped.unknownRecipes).toBe(1);

    const inheritedRecipes = Object.create({
      alpha: usableRecipe.alpha,
    }) as SharedMealCatalog['recipes'];
    const inherited = aggregateSharedMealQuantities(validMeal, {
      recipes: inheritedRecipes,
      foodIds: new Set(['salt']),
    });
    expect(inherited.lines).toEqual([]);
    expect(inherited.skipped.unknownRecipes).toBe(1);

    const noFoodSet = aggregateSharedMealQuantities(validMeal, {
      recipes: usableRecipe,
      foodIds: ['salt'] as unknown as ReadonlySet<string>,
    });
    expect(noFoodSet.lines).toEqual([]);
    expect(noFoodSet.skipped.unknownFoods).toBe(1);

    const empty = aggregateSharedMealQuantities([], catalog(usableRecipe, ['salt']));
    expect(empty.lines).toEqual([]);
    expect(empty.skipped).toEqual(ZERO_SKIPS);
  });

  it('drops a contribution above the amount ceiling and a total that rounds away', () => {
    const tooBig = aggregateSharedMealQuantities(
      [{ recipeId: 'big', portions: 2 }],
      catalog(
        {
          big: {
            servings: 1,
            ingredients: [{ food: 'salt', amount: 1_000_000, unit: 'g' }],
          },
        },
        ['salt'],
      ),
    );
    expect(tooBig.lines).toEqual([]);
    expect(tooBig.skipped.invalidIngredients).toBe(1);

    const summedOver = aggregateSharedMealQuantities(
      [
        { recipeId: 'cap', portions: 1 },
        { recipeId: 'cap', portions: 1 },
      ],
      catalog(
        {
          cap: {
            servings: 1,
            ingredients: [{ food: 'salt', amount: 1_000_000, unit: 'g' }],
          },
        },
        ['salt'],
      ),
    );
    expect(summedOver.lines).toEqual([]);
    expect(summedOver.skipped.invalidIngredients).toBe(1);

    const kept = aggregateSharedMealQuantities(
      [{ recipeId: 'cap', portions: 1 }],
      catalog(
        {
          cap: {
            servings: 1,
            ingredients: [{ food: 'salt', amount: 1_000_000, unit: 'g' }],
          },
        },
        ['salt'],
      ),
    );
    expect(kept.lines[0]?.amount).toBe(1_000_000);

    const dust = aggregateSharedMealQuantities(
      [{ recipeId: 'dust', portions: 1 }],
      catalog(
        {
          dust: {
            servings: 1,
            ingredients: [{ food: 'salt', amount: Number.MIN_VALUE, unit: 'g' }],
          },
        },
        ['salt'],
      ),
    );
    expect(dust.lines).toEqual([]);
    expect(dust.skipped.invalidIngredients).toBe(1);
  });

  it('does not mutate the meal list or the catalog', () => {
    const meals = [{ recipeId: 'alpha', portions: 2, note: 'ignored' }];
    const source = catalog(
      {
        alpha: {
          servings: 2,
          ingredients: [{ food: 'salt', amount: 6, unit: 'g' }],
        },
      },
      ['salt'],
    );
    const before = structuredClone(source);
    Object.freeze(meals);
    Object.freeze(meals[0]);
    const result = aggregateSharedMealQuantities(meals, source);
    expect(result.lines[0]?.amount).toBe(6);
    expect(source).toEqual(before);
  });

  it('scales real catalog recipes and does not replace them with per-serving demo units', () => {
    const salmon = getRecipe('oven_salmon');
    const curry = getRecipe('lentil_curry');
    expect(salmon).toBeDefined();
    expect(curry).toBeDefined();
    if (salmon === undefined || curry === undefined) {
      throw new Error('Catalog recipes oven_salmon and lentil_curry are required.');
    }

    const oil = salmon.ingredients.find((ingredient) => ingredient.food === 'olive_oil');
    const salmonGarlic = salmon.ingredients.find((ingredient) => ingredient.food === 'garlic');
    const curryGarlic = curry.ingredients.find((ingredient) => ingredient.food === 'garlic');
    const lentils = curry.ingredients.find((ingredient) => ingredient.food === 'red_lentils');
    expect(oil).toMatchObject({ amount: 25, unit: 'g' });
    expect(salmon.servings).toBe(2);
    expect(curry.servings).toBe(2);
    expect(salmonGarlic).toMatchObject({ amount: 2, unit: 'pc' });
    expect(curryGarlic).toMatchObject({ amount: 2, unit: 'pc' });
    expect(lentils).toMatchObject({ amount: 150, unit: 'g' });

    const foodIds = new Set(listFoods().map((food) => food.id));
    const result = aggregateSharedMealQuantities(
      [
        { recipeId: salmon.id, portions: 4 },
        { recipeId: curry.id, portions: 2 },
        { recipeId: 'not_in_catalog', portions: 1 },
      ],
      {
        recipes: {
          [salmon.id]: {
            servings: salmon.servings,
            ingredients: salmon.ingredients.map((ingredient) => ({
              food: ingredient.food,
              amount: ingredient.amount,
              unit: ingredient.unit,
            })),
          },
          [curry.id]: {
            servings: curry.servings,
            ingredients: curry.ingredients.map((ingredient) => ({
              food: ingredient.food,
              amount: ingredient.amount,
              unit: ingredient.unit,
            })),
          },
        },
        foodIds,
      },
    );

    expect(result.skipped.unknownRecipes).toBe(1);
    expect(result.skipped.unknownFoods).toBe(0);
    expect(result.skipped.incompleteRecipes).toBe(0);
    expect(result.skipped.invalidMeals).toBe(0);
    expect(result.skipped.invalidIngredients).toBe(0);
    expect(result.lines).toContainEqual({
      food: 'olive_oil',
      unit: 'g',
      amount: 50,
      recipeIds: [asRecipeId(salmon.id)],
    });
    expect(result.lines).toContainEqual({
      food: 'garlic',
      unit: 'pc',
      amount: 6,
      recipeIds: [asRecipeId(salmon.id), asRecipeId(curry.id)],
    });
    expect(result.lines).toContainEqual({
      food: 'red_lentils',
      unit: 'g',
      amount: 150,
      recipeIds: [asRecipeId(curry.id)],
    });
    expect(result.lines.some((line) => line.food === 'olive_oil' && line.unit === 'ml')).toBe(false);
    expect(result.lines.some((line) => line.food === 'lentils')).toBe(false);
  });
});
