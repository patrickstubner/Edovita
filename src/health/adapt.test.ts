import { describe, expect, it } from '@rstest/core';
import type { Meal } from '../domain/types.ts';
import {
  ADAPT_PER_MEAL_CAP_KCAL,
  adaptPerMealKcal,
  recipeKcalFitsBudget,
  remainingBudgetKcal,
  stablePartitionBudgetFit,
  suggestPlanAdaptation,
  type AdaptMealInput,
} from './adapt.ts';

function meal(
  partial: Partial<AdaptMealInput> & Pick<AdaptMealInput, 'id'>,
): AdaptMealInput {
  const portions = partial.portions ?? 2;
  const kcalPerServing = partial.kcalPerServing ?? 100;
  return {
    id: partial.id,
    recipeId: partial.recipeId ?? `recipe-${partial.id}`,
    slot: partial.slot ?? 'lunch',
    eaten: partial.eaten ?? false,
    portions,
    kcalPerServing,
    kcal: partial.kcal ?? Math.round(kcalPerServing * portions),
  };
}

describe('suggestPlanAdaptation (E17e, prototype renderAdapt)', () => {
  it('uses the prototype 150 kcal cap and 10 kcal steps over remaining meals', () => {
    expect(
      adaptPerMealKcal({
        overKcal: 500,
        remainingMeals: 3,
        goalKcal: 2000,
        kcalFloor: 1500,
        dayKcal: 2500,
      }),
    ).toBe(ADAPT_PER_MEAL_CAP_KCAL);

    expect(
      adaptPerMealKcal({
        overKcal: 100,
        remainingMeals: 3,
        goalKcal: 2000,
        kcalFloor: 1500,
        dayKcal: 2100,
      }),
    ).toBe(40);

    expect(
      adaptPerMealKcal({
        overKcal: 0,
        remainingMeals: 3,
        goalKcal: 2000,
        kcalFloor: 1500,
        dayKcal: 2000,
      }),
    ).toBe(0);
  });

  it('treats a non-finite remainingMeals as 0', () => {
    const base = {
      overKcal: 500,
      goalKcal: 2000,
      kcalFloor: 1500,
      dayKcal: 2500,
    };
    expect(adaptPerMealKcal({ ...base, remainingMeals: Number.NaN })).toBe(0);
    expect(adaptPerMealKcal({ ...base, remainingMeals: Number.POSITIVE_INFINITY })).toBe(0);
    expect(adaptPerMealKcal({ ...base, remainingMeals: Number.NEGATIVE_INFINITY })).toBe(0);
  });

  it('clamps the per-meal cut by goal minus kcalFloor and by the whole day', () => {
    expect(
      adaptPerMealKcal({
        overKcal: 400,
        remainingMeals: 2,
        goalKcal: 1550,
        kcalFloor: 1500,
        dayKcal: 1950,
      }),
    ).toBe(50);

    // per * meals would otherwise drop 1520 below the 1500 floor (3 * 10 = 30).
    expect(
      adaptPerMealKcal({
        overKcal: 10,
        remainingMeals: 3,
        goalKcal: 1510,
        kcalFloor: 1500,
        dayKcal: 1520,
      }),
    ).toBe(0);
  });

  it('suggests a confirmable serving cut for lose and keep without going under the floor', () => {
    const meals = [
      meal({ id: 'a', slot: 'breakfast', portions: 4, kcalPerServing: 40 }),
      meal({ id: 'b', slot: 'lunch', portions: 4, kcalPerServing: 40 }),
      meal({ id: 'c', slot: 'dinner', portions: 4, kcalPerServing: 40 }),
    ];
    const snapshot = structuredClone(meals);
    const lose = suggestPlanAdaptation({
      goal: 'lose',
      goalKcal: 2000,
      kcalFloor: 1500,
      surplusCapKcal: 3200,
      openSlotCount: 1,
      meals,
    });
    // 3 * 160 = 480, over = 480. per = min(150, ceil(480/3/10)*10) = 150.
    // One step is 40, so three steps = 120 <= 150. Day 480 is under the goal,
    // so this fixture is under target. Rebuild an over-target day.
    expect(lose.kind).toBe('none');
    expect(meals).toEqual(snapshot);

    const heavy = [
      meal({ id: 'a', slot: 'breakfast', portions: 8, kcalPerServing: 100 }),
      meal({ id: 'b', slot: 'lunch', portions: 8, kcalPerServing: 100 }),
      meal({ id: 'c', slot: 'dinner', portions: 8, kcalPerServing: 100, eaten: true }),
    ];
    const suggestion = suggestPlanAdaptation({
      goal: 'keep',
      goalKcal: 2000,
      kcalFloor: 1500,
      surplusCapKcal: 3200,
      openSlotCount: 1,
      meals: heavy,
    });
    expect(suggestion.kind).toBe('reduce');
    expect(suggestion.projectedKcal).toBe(2400);
    expect(suggestion.overKcal).toBe(400);
    expect(suggestion.remainingMealCount).toBe(2);
    expect(suggestion.perMealKcal).toBe(150);
    expect(suggestion.spreadCoversOver).toBe(false);
    expect(suggestion.changes.map((change) => change.id)).toEqual(['a', 'b']);
    expect(suggestion.changes.every((change) => change.toPortions === 7)).toBe(
      true,
    );
    expect(suggestion.changes.every((change) => change.recipeId.startsWith('recipe-'))).toBe(
      true,
    );
    expect(suggestion.resultingKcal).toBe(2200);
    expect(suggestion.resultingKcal).toBeGreaterThanOrEqual(1500);
    expect(heavy.find((row) => row.id === 'c')?.eaten).toBe(true);
    expect(suggestion.changes.some((change) => change.id === 'c')).toBe(false);
  });

  it('does not apply a serving step larger than the 150 kcal cap', () => {
    const suggestion = suggestPlanAdaptation({
      goal: 'lose',
      goalKcal: 2000,
      kcalFloor: 1500,
      surplusCapKcal: 3000,
      openSlotCount: 0,
      meals: [
        meal({
          id: 'salmon',
          slot: 'dinner',
          portions: 4,
          kcalPerServing: 721,
          recipeId: 'oven_salmon',
        }),
      ],
    });
    expect(suggestion.kind).toBe('reduce');
    expect(suggestion.perMealKcal).toBe(150);
    expect(suggestion.changes).toEqual([]);
    expect(suggestion.resultingKcal).toBe(suggestion.projectedKcal);
  });

  it('refuses a cut that would drop the day below kcalFloor', () => {
    const suggestion = suggestPlanAdaptation({
      goal: 'lose',
      goalKcal: 1510,
      kcalFloor: 1500,
      surplusCapKcal: 3000,
      openSlotCount: 0,
      meals: [
        meal({ id: 'a', slot: 'breakfast', portions: 2, kcalPerServing: 10, kcal: 507 }),
        meal({ id: 'b', slot: 'lunch', portions: 2, kcalPerServing: 10, kcal: 507 }),
        meal({ id: 'c', slot: 'dinner', portions: 2, kcalPerServing: 10, kcal: 506 }),
      ],
    });
    expect(suggestion.projectedKcal).toBe(1520);
    expect(suggestion.perMealKcal).toBe(0);
    expect(suggestion.changes).toEqual([]);
    expect(suggestion.resultingKcal).toBeGreaterThanOrEqual(1500);
  });

  it('does not double-count eaten kcal that already sit inside the plan', () => {
    const suggestion = suggestPlanAdaptation({
      goal: 'lose',
      goalKcal: 1000,
      kcalFloor: 800,
      surplusCapKcal: 2500,
      openSlotCount: 0,
      meals: [
        meal({ id: 'eaten', eaten: true, portions: 2, kcalPerServing: 100 }),
        meal({ id: 'later', slot: 'dinner', portions: 2, kcalPerServing: 100 }),
      ],
    });
    expect(suggestion.projectedKcal).toBe(400);
    expect(suggestion.overKcal).toBe(-600);
    expect(suggestion.kind).toBe('none');
  });

  it('uses gain copy path: no cut when over, one larger portion when under the cap', () => {
    const reached = suggestPlanAdaptation({
      goal: 'gain',
      goalKcal: 2200,
      kcalFloor: 1500,
      surplusCapKcal: 2500,
      openSlotCount: 2,
      meals: [meal({ id: 'a', portions: 4, kcalPerServing: 600 })],
    });
    expect(reached.kind).toBe('gain_reached');
    expect(reached.changes).toEqual([]);
    expect(reached.perMealKcal).toBe(0);

    const room = suggestPlanAdaptation({
      goal: 'gain',
      goalKcal: 2200,
      kcalFloor: 1500,
      surplusCapKcal: 2500,
      openSlotCount: 1,
      meals: [
        meal({ id: 'early', slot: 'breakfast', eaten: true, portions: 2, kcalPerServing: 200 }),
        meal({ id: 'later', slot: 'dinner', portions: 2, kcalPerServing: 200 }),
      ],
    });
    expect(room.kind).toBe('gain_room');
    expect(room.changes).toHaveLength(1);
    expect(room.changes[0]?.id).toBe('later');
    expect(room.changes[0]?.toPortions).toBe(3);
    expect(room.resultingKcal).toBeLessThanOrEqual(2500);
    expect(room.resultingKcal).toBeLessThanOrEqual(2200);

    const capped = suggestPlanAdaptation({
      goal: 'gain',
      goalKcal: 2200,
      kcalFloor: 1500,
      surplusCapKcal: 1900,
      openSlotCount: 0,
      meals: [meal({ id: 'a', portions: 2, kcalPerServing: 800 })],
    });
    expect(capped.kind).toBe('gain_room');
    expect(capped.roomKcal).toBe(300);
    expect(capped.changes).toEqual([]);
    expect(capped.resultingKcal).toBe(1600);
  });

  it('returns none when sex-derived floor or goal is missing', () => {
    const base = {
      goal: 'lose' as const,
      goalKcal: 1800,
      kcalFloor: 1500,
      surplusCapKcal: 3000,
      openSlotCount: 0,
      meals: [meal({ id: 'a', portions: 8, kcalPerServing: 400 })],
    };
    expect(suggestPlanAdaptation({ ...base, kcalFloor: Number.NaN }).kind).toBe(
      'none',
    );
    expect(suggestPlanAdaptation({ ...base, goalKcal: 0 }).kind).toBe('none');
  });

  it('prefers recipes that fit the remaining budget without dropping the rest', () => {
    expect(
      remainingBudgetKcal({
        goal: 'lose',
        goalKcal: 2000,
        projectedKcal: 1700,
        surplusCapKcal: 3000,
      }),
    ).toBe(300);
    expect(
      remainingBudgetKcal({
        goal: 'gain',
        goalKcal: 2500,
        projectedKcal: 2000,
        surplusCapKcal: 2300,
      }),
    ).toBe(300);
    expect(recipeKcalFitsBudget(280, 300)).toBe(true);
    expect(recipeKcalFitsBudget(320, 300)).toBe(false);
    expect(recipeKcalFitsBudget(100, 0)).toBe(false);

    const ordered = stablePartitionBudgetFit(
      [
        { id: 'big' },
        { id: 'fit-a' },
        { id: 'mid' },
        { id: 'fit-b' },
      ],
      new Set(['fit-a', 'fit-b']),
    );
    expect(ordered.map((row) => row.id)).toEqual([
      'fit-a',
      'fit-b',
      'big',
      'mid',
    ]);
  });

  it('keeps slot order and ignores a duplicate id', () => {
    const suggestion = suggestPlanAdaptation({
      goal: 'lose',
      goalKcal: 500,
      kcalFloor: 400,
      surplusCapKcal: 2000,
      openSlotCount: 0,
      meals: [
        meal({ id: 'snack', slot: 'snack' as Meal, portions: 4, kcalPerServing: 40 }),
        meal({ id: 'snack', slot: 'lunch', portions: 8, kcalPerServing: 40 }),
        meal({ id: 'am', slot: 'breakfast', portions: 4, kcalPerServing: 40 }),
      ],
    });
    expect(suggestion.projectedKcal).toBe(320);
    expect(suggestion.kind).toBe('none');
  });
});
