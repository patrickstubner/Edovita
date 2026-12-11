import { describe, expect, it } from '@rstest/core';
import {
  SHARE_IMPORT_ROUTE,
  adaptIngredientsForAntiInflammatory,
  adaptQuantifiedIngredients,
  adaptableAntiInflammatoryChanges,
  aggregateSharedMealQuantities,
  antiInflammatoryInfoSchema,
  applyReceivedShare,
  asCuisineId,
  asFoodId,
  asRecipeId,
  buildDayShare,
  buildPlanExportBundle,
  buildRecipeShare,
  buildWeekShare,
  coercePlan,
  coerceShoppingItem,
  emptyShareHistory,
  encodeShareImport,
  isAntiInflammatoryMatch,
  parsePlanExportBundle,
  parseShareImport,
  payloadForShare,
  refreshPlanQuantitiesInDomain,
  resolveShareImport,
  shareContentHash,
  togglePlanItemEaten,
  upsertPlanItem,
  type AntiInflammatoryChange,
  type MealPlan,
  type Recipe,
  type ScaledIngredient,
  type SharedMealCatalog,
} from './index.ts';

function scaled(
  food: string,
  amount: number,
  unit: ScaledIngredient['unit'],
  grams: number,
  extra: Partial<ScaledIngredient> = {},
): ScaledIngredient {
  return {
    food: asFoodId(food),
    amount,
    unit,
    grams,
    scaledAmount: amount,
    scaledGrams: grams,
    ...extra,
  };
}

function makeAdaptableRecipe(): Recipe {
  return {
    format: 1,
    id: asRecipeId('thai_curry'),
    cuisine: asCuisineId('th'),
    meal: 'dinner',
    minutes: 25,
    servings: 4,
    tags: ['quick'],
    ingredients: [
      { food: asFoodId('chicken_breast'), amount: 400, unit: 'g', grams: 400 },
      { food: asFoodId('jasmine_rice'), amount: 280, unit: 'g', grams: 280 },
      { food: asFoodId('sugar'), amount: 8, unit: 'g', grams: 8 },
    ],
    steps: 3,
    allergens: [],
    allergensToCheck: [],
    nutritionPerServing: {
      values: {
        kcal: 500,
        protein: 30,
        fat: 15,
        satFat: 5,
        carbs: 60,
        sugars: 5,
        fiber: 4,
        salt: 1.2,
      },
      isMinimum: false,
      notIncluded: [],
      proxies: [],
      basis: 'per serving',
    },
    antiInflammatory: {
      status: 'fits_with_changes',
      reasons: [
        { rule: 'refined_grain', food: asFoodId('jasmine_rice') },
        { rule: 'added_sugar', food: asFoodId('sugar') },
      ],
      changes: [
        {
          kind: 'replace',
          fromFood: asFoodId('jasmine_rice'),
          toFood: asFoodId('brown_rice'),
          hint: 'swap_whole_grain',
        },
        {
          kind: 'omit',
          fromFood: asFoodId('sugar'),
          hint: 'omit_sugar',
        },
      ],
    },
    review: {
      status: 'ok',
      checkedAt: '2026-12-01',
      by: 'editorial',
      sources: [
        'https://naehrwertdaten.ch/en/',
        'https://www.sge-ssn.ch/en/',
      ],
    },
  };
}

describe('anti-inflammatory domain logic', () => {
  it('matches only fits and fits_with_changes statuses', () => {
    expect(isAntiInflammatoryMatch('fits')).toBe(true);
    expect(isAntiInflammatoryMatch('fits_with_changes')).toBe(true);
    expect(isAntiInflammatoryMatch('not_suitable')).toBe(false);
    expect(isAntiInflammatoryMatch(undefined)).toBe(false);
  });

  it('applies replace, omit, reduce, and method changes without mutating input', () => {
    const base: readonly ScaledIngredient[] = [
      scaled('jasmine_rice', 150, 'g', 150, { noteKey: 'r.rice' }),
      scaled('cooking_cream', 100, 'ml', 100),
      scaled('sugar', 8, 'g', 8),
      scaled('honey', 2, 'tbsp', 40),
      scaled('broccoli', 300, 'g', 300),
    ];
    const snapshot = structuredClone(base);

    const changes: readonly AntiInflammatoryChange[] = [
      {
        kind: 'replace',
        fromFood: asFoodId('jasmine_rice'),
        toFood: asFoodId('brown_rice'),
        hint: 'swap_whole_grain',
      },
      {
        kind: 'replace',
        fromFood: asFoodId('cooking_cream'),
        toFood: asFoodId('greek_yogurt'),
        toUnit: 'g',
        hint: 'swap_plain_yogurt',
      },
      {
        kind: 'omit',
        fromFood: asFoodId('sugar'),
        hint: 'omit_sugar',
      },
      {
        kind: 'reduce',
        fromFood: asFoodId('honey'),
        amountFactor: 0.5,
        hint: 'reduce_sugar',
      },
      {
        kind: 'method',
        hint: 'oven_instead_of_frying',
      },
    ];

    const adapted = adaptIngredientsForAntiInflammatory(base, changes);
    expect(base).toEqual(snapshot);
    expect(adapted).toHaveLength(4);
    expect(adapted[0]).toMatchObject({
      food: 'brown_rice',
      originalFood: 'jasmine_rice',
      scaledAmount: 150,
      unit: 'g',
      noteKey: undefined,
      adapted: 'replaced',
      changeHint: 'swap_whole_grain',
    });
    expect(adapted[1]).toMatchObject({
      food: 'greek_yogurt',
      originalFood: 'cooking_cream',
      scaledAmount: 100,
      unit: 'g',
      adapted: 'replaced',
    });
    expect(adapted[2]).toMatchObject({
      food: 'honey',
      scaledAmount: 1,
      scaledGrams: 20,
      unit: 'tbsp',
      adapted: 'reduced',
      changeHint: 'reduce_sugar',
    });
    expect(adapted[3]).toMatchObject({
      food: 'broccoli',
      scaledAmount: 300,
    });
    expect(adapted[3]?.adapted).toBeUndefined();
  });

  it('returns clean copies when no changes are provided', () => {
    const base = [scaled('salmon', 300, 'g', 300)];
    const out = adaptIngredientsForAntiInflammatory(base, undefined);
    expect(out).toEqual(base);
    expect(out[0]).not.toBe(base[0]);
  });

  it('validates antiInflammatoryInfoSchema strictly and rejects invalid shapes', () => {
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits',
        reasons: [{ rule: 'recommended_veg_base', food: 'broccoli' }],
      }).success,
    ).toBe(true);

    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits_with_changes',
        reasons: [{ rule: 'refined_grain', food: 'jasmine_rice' }],
        changes: [
          {
            kind: 'replace',
            fromFood: 'jasmine_rice',
            toFood: 'brown_rice',
            hint: 'swap_whole_grain',
          },
        ],
      }).success,
    ).toBe(true);

    // not_suitable with concrete change hints is accepted; without changes is rejected
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'not_suitable',
        reasons: [{ rule: 'processed_meat', food: 'bresaola' }],
        changes: [
          {
            kind: 'replace',
            fromFood: 'bresaola',
            toFood: 'chicken_breast',
            hint: 'swap_processed_meat',
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'not_suitable',
        reasons: [{ rule: 'processed_meat', food: 'bresaola' }],
      }).success,
    ).toBe(false);

    // cured_smoked_fish rule is accepted
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits_with_changes',
        reasons: [{ rule: 'cured_smoked_fish', food: 'smoked_salmon' }],
        changes: [
          {
            kind: 'replace',
            fromFood: 'smoked_salmon',
            toFood: 'salmon',
            hint: 'swap_less_processed',
          },
        ],
      }).success,
    ).toBe(true);

    // fits_with_changes without changes is rejected
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits_with_changes',
        reasons: [{ rule: 'added_sugar', food: 'sugar' }],
      }).success,
    ).toBe(false);

    // fits with changes is rejected
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits',
        reasons: [{ rule: 'recommended_veg_base', food: 'broccoli' }],
        changes: [{ kind: 'method', hint: 'oven_instead_of_frying' }],
      }).success,
    ).toBe(false);

    // replace targeting same food is rejected
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits_with_changes',
        reasons: [{ rule: 'refined_grain', food: 'brown_rice' }],
        changes: [
          {
            kind: 'replace',
            fromFood: 'brown_rice',
            toFood: 'brown_rice',
            hint: 'swap_whole_grain',
          },
        ],
      }).success,
    ).toBe(false);

    // omit with toFood is rejected
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits_with_changes',
        reasons: [{ rule: 'added_sugar', food: 'sugar' }],
        changes: [
          {
            kind: 'omit',
            fromFood: 'sugar',
            toFood: 'apple',
            hint: 'omit_sugar',
          },
        ],
      }).success,
    ).toBe(false);

    // reduce with factor >= 1 is rejected
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits_with_changes',
        reasons: [{ rule: 'added_sugar', food: 'honey' }],
        changes: [
          {
            kind: 'reduce',
            fromFood: 'honey',
            amountFactor: 1,
            hint: 'reduce_sugar',
          },
        ],
      }).success,
    ).toBe(false);

    // method with fromFood is rejected
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits_with_changes',
        reasons: [{ rule: 'fried_cooking' }],
        changes: [
          {
            kind: 'method',
            fromFood: 'tofu_firm',
            hint: 'oven_instead_of_frying',
          },
        ],
      }).success,
    ).toBe(false);

    // unknown status or rule is rejected
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'unknown',
        reasons: [{ rule: 'recommended_veg_base' }],
      }).success,
    ).toBe(false);
    expect(
      antiInflammatoryInfoSchema.safeParse({
        status: 'fits',
        reasons: [{ rule: 'constructor' }],
      }).success,
    ).toBe(false);
  });

  it('adapts quantified ingredients only when variant is anti_inflammatory', () => {
    const recipe = makeAdaptableRecipe();
    const original = adaptQuantifiedIngredients(
      recipe.ingredients,
      recipe.antiInflammatory?.changes,
      'original',
    );
    expect(original.map((i) => i.food)).toEqual([
      'chicken_breast',
      'jasmine_rice',
      'sugar',
    ]);

    const adapted = adaptQuantifiedIngredients(
      recipe.ingredients,
      recipe.antiInflammatory?.changes,
      'anti_inflammatory',
    );
    expect(adapted.map((i) => i.food)).toEqual([
      'chicken_breast',
      'brown_rice',
    ]);
  });

  it('persists variant on PlanItem, preserves it through eaten toggle and plan export, and builds adapted shopping items', () => {
    const now = new Date(2026, 11, 11, 10, 0, 0);
    const today = '2026-12-11';
    const recipe = makeAdaptableRecipe();
    const knownRecipeIds = new Set<string>(['thai_curry']);
    const knownFoodIds = new Set<string>([
      'chicken_breast',
      'jasmine_rice',
      'brown_rice',
      'sugar',
    ]);

    const basePlan: MealPlan = { days: 5, items: [] };
    const withAdapted = upsertPlanItem(
      basePlan,
      {
        id: 'padapt1',
        date: today,
        slot: 'dinner',
        recipeId: asRecipeId('thai_curry'),
        portions: 4,
        variant: 'anti_inflammatory',
      },
      { knownRecipeIds, now },
    );
    expect(withAdapted.items[0]?.variant).toBe('anti_inflammatory');

    const toggled = togglePlanItemEaten(withAdapted, 'padapt1', true);
    expect(toggled.items[0]?.variant).toBe('anti_inflammatory');
    expect(toggled.items[0]?.eaten).toBe(true);

    // Plan -> shopping uses adapted ingredients and tags rows
    const shopItems = refreshPlanQuantitiesInDomain(
      [],
      withAdapted,
      (id) => (id === 'thai_curry' ? recipe : undefined),
      { now, nowIso: '2026-12-11T10:00:00.000Z' },
    );
    expect(shopItems.map((i) => i.food).sort()).toEqual([
      'brown_rice',
      'chicken_breast',
    ]);
    expect(shopItems.every((i) => i.variant === 'anti_inflammatory')).toBe(true);
    expect(coerceShoppingItem(shopItems[0])?.variant).toBe('anti_inflammatory');

    // Switching back to original restores jasmine_rice + sugar and clears variant
    const asOriginal = upsertPlanItem(
      withAdapted,
      {
        id: 'padapt1',
        date: today,
        slot: 'dinner',
        recipeId: asRecipeId('thai_curry'),
        portions: 4,
        variant: 'original',
      },
      { knownRecipeIds, now },
    );
    expect(asOriginal.items[0]?.variant).toBeUndefined();
    const origShop = refreshPlanQuantitiesInDomain(
      shopItems,
      asOriginal,
      (id) => (id === 'thai_curry' ? recipe : undefined),
      { now, nowIso: '2026-12-11T10:00:00.000Z' },
    );
    expect(origShop.map((i) => i.food).sort()).toEqual([
      'chicken_breast',
      'jasmine_rice',
      'sugar',
    ]);
    expect(origShop.every((i) => i.variant === undefined)).toBe(true);

    // Export / import bundle round-trips variant and rejects unknown variant values
    const exported = buildPlanExportBundle(toggled, { knownRecipeIds, now });
    expect(exported.plan?.items[0]?.variant).toBe('anti_inflammatory');
    expect(exported.plan?.items[0]?.eaten).toBeUndefined();
    const parsed = parsePlanExportBundle(JSON.stringify(exported), {
      knownRecipeIds,
      knownFoodIds,
      now,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.plan?.items[0]?.variant).toBe('anti_inflammatory');
    }

    const badBundle = JSON.stringify({
      v: 1,
      kind: 'edovita-prototype-export',
      plan: {
        days: 5,
        items: [
          {
            id: 'padapt1',
            date: today,
            slot: 'dinner',
            recipeId: 'thai_curry',
            portions: 4,
            variant: 'bogus',
          },
        ],
      },
    });
    expect(
      parsePlanExportBundle(badBundle, { knownRecipeIds, knownFoodIds, now }),
    ).toEqual({ ok: false, error: 'schema' });

    // Coerce drops unknown variant values silently to original
    const coerced = coercePlan(
      {
        days: 5,
        items: [
          {
            id: 'padapt2',
            date: today,
            slot: 'dinner',
            recipeId: 'thai_curry',
            portions: 2,
            variant: 'unknown',
          },
        ],
      },
      { knownRecipeIds, now },
    );
    expect(coerced.items[0]?.variant).toBeUndefined();
  });

  it('encodes and parses share payloads with variant, treats legacy shares without variant as original, and aggregates adapted ingredients', () => {
    const recipe = makeAdaptableRecipe();
    const draftAdapted = buildRecipeShare('thai_curry', 4, 'anti_inflammatory');
    const draftOriginal = buildRecipeShare('thai_curry', 4, 'original');
    expect(draftAdapted.draft.hash).not.toBe(draftOriginal.draft.hash);

    const payloadAdapted = payloadForShare(
      draftAdapted.draft,
      { sid: 'svariant001', rev: 1 },
      'Kitchen',
    );
    expect(payloadAdapted.kind === 'recipe' && payloadAdapted.variant).toBe(
      'anti_inflammatory',
    );
    const payloadOriginal = payloadForShare(
      draftOriginal.draft,
      { sid: 'svariant002', rev: 1 },
      'Kitchen',
    );
    expect(payloadOriginal.kind === 'recipe' && payloadOriginal.variant).toBe(
      'original',
    );

    const encodedAdapted = encodeShareImport(payloadAdapted);
    expect(encodedAdapted.ok).toBe(true);
    if (!encodedAdapted.ok) return;
    const parsedAdapted = parseShareImport(encodedAdapted.value.fragment);
    expect(parsedAdapted.ok).toBe(true);
    if (!parsedAdapted.ok) return;
    const resolvedAdapted = resolveShareImport(
      parsedAdapted.value,
      (id) => id === 'thai_curry',
    );
    expect(resolvedAdapted.meals).toEqual([
      {
        date: null,
        day: 0,
        s: 'dinner',
        r: 'thai_curry',
        p: 4,
        variant: 'anti_inflammatory',
      },
    ]);

    // Legacy share without variant field is valid and treated as original
    const legacyJson = JSON.stringify({
      v: 1,
      kind: 'recipe',
      sid: 'slegacy0001',
      rev: 1,
      r: 'thai_curry',
      p: 4,
    });
    const legacyFrag = `${SHARE_IMPORT_ROUTE}${Buffer.from(legacyJson, 'utf8').toString('base64url')}`;
    const parsedLegacy = parseShareImport(legacyFrag);
    expect(parsedLegacy.ok).toBe(true);
    if (!parsedLegacy.ok) return;
    const resolvedLegacy = resolveShareImport(
      parsedLegacy.value,
      (id) => id === 'thai_curry',
    );
    expect(resolvedLegacy.meals).toEqual([
      { date: null, day: 0, s: 'dinner', r: 'thai_curry', p: 4 },
    ]);

    // Invalid variant in wire payload is rejected with schema error
    const badJson = JSON.stringify({
      v: 1,
      kind: 'recipe',
      sid: 'sbadvar0001',
      rev: 1,
      r: 'thai_curry',
      p: 4,
      variant: 'keto',
    });
    const badFrag = `${SHARE_IMPORT_ROUTE}${Buffer.from(badJson, 'utf8').toString('base64url')}`;
    expect(parseShareImport(badFrag)).toEqual({ ok: false, error: 'schema' });

    // Day & week shares carry item-level variant and alter hash
    const dayAdapted = buildDayShare('2026-12-11', [
      {
        id: 'p1',
        date: '2026-12-11',
        slot: 'dinner',
        recipeId: 'thai_curry',
        portions: 2,
        variant: 'anti_inflammatory',
      },
    ]);
    const dayOrig = buildDayShare('2026-12-11', [
      {
        id: 'p1',
        date: '2026-12-11',
        slot: 'dinner',
        recipeId: 'thai_curry',
        portions: 2,
      },
    ]);
    expect(dayAdapted?.draft.hash).not.toBe(dayOrig?.draft.hash);
    const weekAdapted = buildWeekShare(
      ['2026-12-11', '2026-12-12', '2026-12-13'],
      [
        {
          id: 'p1',
          date: '2026-12-11',
          slot: 'dinner',
          recipeId: 'thai_curry',
          portions: 2,
          variant: 'anti_inflammatory',
        },
      ],
    );
    expect(
      weekAdapted &&
        payloadForShare(weekAdapted.draft, { sid: 'sweek000001', rev: 1 }, '')
          .kind === 'week',
    ).toBe(true);
    expect(
      shareContentHash('recipe', { r: 'thai_curry', p: 4, variant: 'original' }),
    ).toBe(shareContentHash('recipe', { r: 'thai_curry', p: 4 }));

    // Shared meal quantity aggregation uses adapted ingredients for adapted variant
    const catalog: SharedMealCatalog = {
      recipes: {
        thai_curry: {
          servings: recipe.servings,
          ingredients: recipe.ingredients,
          antiInflammatoryChanges: recipe.antiInflammatory?.changes,
        },
      },
      foodIds: new Set(['chicken_breast', 'jasmine_rice', 'brown_rice', 'sugar']),
    };

    const aggAdapted = aggregateSharedMealQuantities(
      [{ recipeId: 'thai_curry', portions: 4, variant: 'anti_inflammatory' }],
      catalog,
    );
    expect(aggAdapted.lines.map((l) => l.food).sort()).toEqual([
      'brown_rice',
      'chicken_breast',
    ]);
    expect(aggAdapted.lines.every((l) => l.variant === 'anti_inflammatory')).toBe(
      true,
    );

    const aggLegacy = aggregateSharedMealQuantities(
      [{ recipeId: 'thai_curry', portions: 4 }],
      catalog,
    );
    expect(aggLegacy.lines.map((l) => l.food).sort()).toEqual([
      'chicken_breast',
      'jasmine_rice',
      'sugar',
    ]);
    expect(aggLegacy.lines.every((l) => l.variant === undefined)).toBe(true);

    // applyReceivedShare tags confirmed shopping items with anti_inflammatory variant
    const received = applyReceivedShare([], emptyShareHistory(), {
      sid: 'svariant001',
      rev: 1,
      mode: 'confirm',
      lines: aggAdapted.lines.map((l) => ({
        food: l.food,
        unit: l.unit,
        amount: l.amount,
        variant: l.variant,
      })),
    });
    expect(received.action).toBe('wrote');
    expect(
      received.items.find((i) => i.food === 'brown_rice')?.variant,
    ).toBe('anti_inflammatory');
  });

  it('does not apply change hints from not_suitable recipes to shopping lists', () => {
    const now = new Date(2026, 11, 11, 10, 0, 0);
    const today = '2026-12-11';
    const base = makeAdaptableRecipe();
    const notSuitableRecipe: Recipe = {
      ...base,
      id: asRecipeId('pho'),
      antiInflammatory: {
        status: 'not_suitable',
        reasons: [{ rule: 'refined_grain', food: asFoodId('jasmine_rice') }],
        changes: [
          {
            kind: 'replace',
            fromFood: asFoodId('jasmine_rice'),
            toFood: asFoodId('brown_rice'),
            hint: 'swap_whole_grain',
          },
        ],
      },
    };

    expect(adaptableAntiInflammatoryChanges(base)).toBeDefined();
    expect(adaptableAntiInflammatoryChanges(notSuitableRecipe)).toBeUndefined();

    const plan: MealPlan = {
      days: 7,
      items: [
        {
          id: 'p_not_suit',
          date: today,
          slot: 'dinner',
          recipeId: asRecipeId('pho'),
          portions: 2,
          variant: 'anti_inflammatory',
        },
      ],
    };
    const items = refreshPlanQuantitiesInDomain(
      [],
      plan,
      (id) => (id === 'pho' ? notSuitableRecipe : undefined),
      { now, nowIso: '2026-12-11T10:00:00.000Z' },
    );
    expect(items.map((i) => i.food).sort()).toEqual([
      'chicken_breast',
      'jasmine_rice',
      'sugar',
    ]);
    expect(items.every((i) => i.variant === undefined)).toBe(true);
  });
});
