import { describe, expect, it } from '@rstest/core';
import { FILTER_FOOD_FLAGS, KCAL_MAX, KCAL_MIN } from '../domain/index.ts';
import { listFoods, listRecipes } from './index.ts';

describe('recipe filter facets', () => {
  it('calorie slider bounds are the catalog rounded outwards to 50', () => {
    const values = listRecipes().map(
      (recipe) => recipe.nutritionPerServing.values.kcal,
    );
    const min = Math.min(...values);
    const max = Math.max(...values);
    expect(Math.floor(min / 50) * 50).toBe(KCAL_MIN);
    expect(Math.ceil(max / 50) * 50).toBe(KCAL_MAX);
  });

  it('every vegan recipe is also tagged vegetarian', () => {
    const missing = listRecipes()
      .filter(
        (recipe) =>
          recipe.tags.includes('vegan') && !recipe.tags.includes('vegetarian'),
      )
      .map((recipe) => recipe.id);
    expect(missing).toEqual([]);
  });

  it('ingredient flags only name foods that exist in the catalog', () => {
    const ids = new Set<string>(listFoods().map((food) => food.id));
    for (const foods of Object.values(FILTER_FOOD_FLAGS)) {
      for (const id of foods) {
        expect(ids.has(id)).toBe(true);
      }
    }
  });
});
