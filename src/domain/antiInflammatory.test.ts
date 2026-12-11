import { describe, expect, it } from '@rstest/core';
import {
  adaptIngredientsForAntiInflammatory,
  antiInflammatoryInfoSchema,
  asFoodId,
  isAntiInflammatoryMatch,
  type AntiInflammatoryChange,
  type ScaledIngredient,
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
});
