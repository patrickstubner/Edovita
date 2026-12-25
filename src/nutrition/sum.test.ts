import { describe, expect, it } from '@rstest/core';
import { getRecipe, listRecipes } from '../catalog/index.ts';
import { NUTRIENT_KEYS } from '../domain/index.ts';
import {
  dayPlanNutrition,
  nutrientsForServings,
  nutrientsPerServing,
} from './sum.ts';

describe('nutrientsPerServing', () => {
  it('stimmt für alle 200 Rezepte mit den geprüften Rezept-Nährwerten überein (±2 %)', () => {
    const recipes = listRecipes();
    expect(recipes.length).toBe(200);

    for (const recipe of recipes) {
      const computed = nutrientsPerServing(recipe);
      for (const key of NUTRIENT_KEYS) {
        const expected = recipe.nutritionPerServing.values[key];
        const actual = computed.values[key];
        const tolerance = Math.max(key === 'kcal' ? 1 : 0.1, expected * 0.02);
        expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
      }
      expect(computed.isMinimum).toBe(recipe.nutritionPerServing.isMinimum);
      expect(computed.notIncluded).toEqual(
        recipe.nutritionPerServing.notIncluded,
      );
      expect(computed.proxies).toEqual(recipe.nutritionPerServing.proxies);
    }
  });

  it('rechnet Birchermüesli (vollständige CH-NWD-Werte) ohne fehlende Zutaten exakt nach', () => {
    const muesli = getRecipe('birchermuesli')!;
    const sum = nutrientsPerServing(muesli);
    expect(sum.isMinimum).toBe(false);
    expect(sum.notIncluded).toEqual([]);
    expect(sum.proxies).toEqual([]);
    expect(sum.values.kcal).toBe(443);
    expect(sum.values.protein).toBe(14.4);
    expect(sum.values.fiber).toBe(7.9);
  });

  it('klammert abgesiebte Zutaten bei Pho aus und markiert fehlende/Näherungswerte', () => {
    const pho = getRecipe('pho')!;
    const sum = nutrientsPerServing(pho);
    expect(sum.isMinimum).toBe(true);
    expect(sum.proxies).toEqual(['rice_noodles', 'thai_basil']);
    expect(sum.notIncluded).toContain('fish_sauce');
    expect(sum.notIncluded).not.toContain('star_anise'); // abgesiebt -> zählt nicht
    expect(sum.notIncluded).not.toContain('cloves'); // abgesiebt -> zählt nicht
    expect(sum.values.kcal).toBe(452);
    expect(sum.values.salt).toBe(5.7);
  });

  it('skaliert Nährwerte für mehrere Portionen über nutrientsForServings', () => {
    const salmon = getRecipe('oven_salmon')!;
    const two = nutrientsForServings(salmon, 2);
    expect(two.kcal).toBe(1442);
    expect(two.protein).toBe(84.6);
    expect(() => nutrientsForServings(salmon, 0)).toThrow(RangeError);
  });

  it('M2: computes adapted nutrition from substituted/omitted ingredients for bresaola_rolls, caldo_verde_beans, and dayPlanNutrition', () => {
    const bresaola = getRecipe('bresaola_rolls')!;
    const bresaolaOrig = nutrientsPerServing(bresaola, undefined, 'original');
    const bresaolaAdapted = nutrientsPerServing(
      bresaola,
      undefined,
      'anti_inflammatory',
    );
    expect(bresaolaOrig.values.kcal).toBe(216);
    expect(bresaolaOrig.values.salt).toBe(5);
    expect(bresaolaAdapted.values.kcal).toBeLessThan(bresaolaOrig.values.kcal);
    expect(bresaolaAdapted.values.salt).toBeLessThan(1);

    const caldo = getRecipe('caldo_verde_beans')!;
    const caldoOrig = nutrientsPerServing(caldo, undefined, 'original');
    const caldoAdapted = nutrientsPerServing(
      caldo,
      undefined,
      'anti_inflammatory',
    );
    // Omitting chorizo drops calories and salt significantly
    expect(caldoAdapted.values.kcal).toBeLessThan(caldoOrig.values.kcal - 50);
    expect(caldoAdapted.values.salt).toBeLessThan(caldoOrig.values.salt);

    // Non-adaptable recipes keep original nutrition even if anti_inflammatory is requested
    const bulgogi = getRecipe('bulgogi')!;
    expect(
      nutrientsPerServing(bulgogi, undefined, 'anti_inflammatory').values,
    ).toEqual(nutrientsPerServing(bulgogi, undefined, 'original').values);

    // dayPlanNutrition sums adapted nutrition when item.variant === 'anti_inflammatory'
    const dayOrig = dayPlanNutrition(
      [
        { recipeId: 'bresaola_rolls', portions: 1 },
        { recipeId: 'caldo_verde_beans', portions: 2 },
      ],
      getRecipe,
    );
    const dayAdapted = dayPlanNutrition(
      [
        {
          recipeId: 'bresaola_rolls',
          portions: 1,
          variant: 'anti_inflammatory',
        },
        {
          recipeId: 'caldo_verde_beans',
          portions: 2,
          variant: 'anti_inflammatory',
        },
      ],
      getRecipe,
    );
    expect(dayAdapted.kcal).toBe(
      nutrientsForServings(bresaola, 1, undefined, 'anti_inflammatory').kcal +
        nutrientsForServings(caldo, 2, undefined, 'anti_inflammatory').kcal,
    );
    expect(dayAdapted.kcal).toBeLessThan(dayOrig.kcal - 100);
  });
});
