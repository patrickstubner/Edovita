import type { Meal } from '../domain/types.ts';
import { isGoalType, type GoalType } from './constants.ts';

/**
 * Upper bound copied from prototype `renderAdapt` (`prototype/app.js`):
 * at most 150 kcal off each remaining meal.
 */
export const ADAPT_PER_MEAL_CAP_KCAL = 150;

/**
 * Step copied from prototype `renderAdapt`:
 * `Math.ceil(over / remaining / 10) * 10`.
 */
export const ADAPT_KCAL_STEP = 10;

/** Same bounds as the plan portion stepper (`PLAN_PORTIONS_MIN` / `PLAN_PORTIONS_MAX`). */
export const ADAPT_PORTIONS_MIN = 1;
export const ADAPT_PORTIONS_MAX = 8;

export type AdaptKind = 'none' | 'reduce' | 'gain_reached' | 'gain_room';

export interface AdaptMealInput {
  readonly id: string;
  readonly recipeId: string;
  readonly slot: Meal;
  readonly eaten: boolean;
  /** Current servings, integer 1–8. */
  readonly portions: number;
  /** Rounded kcal at `portions` (same rounding as `nutrientsForServings`). */
  readonly kcal: number;
  /** Unrounded kcal of one serving. */
  readonly kcalPerServing: number;
}

export interface AdaptSuggestionInput {
  readonly goal: GoalType;
  readonly goalKcal: number;
  /** E17a floor from `sexForCalc` (`1500` m / `1200` f). Never invented here. */
  readonly kcalFloor: number;
  /**
   * Gain surplus ceiling (`calcCustomKcalMax`). Portion increases stay at or
   * under `min(goalKcal, surplusCapKcal)`.
   */
  readonly surplusCapKcal: number;
  /** Slots among breakfast/lunch/dinner/snack that have no item today. */
  readonly openSlotCount: number;
  readonly meals: readonly AdaptMealInput[];
}

export interface AdaptPortionChange {
  readonly id: string;
  readonly recipeId: string;
  readonly slot: Meal;
  readonly fromPortions: number;
  readonly toPortions: number;
  readonly fromKcal: number;
  readonly toKcal: number;
}

export interface AdaptSuggestion {
  readonly kind: AdaptKind;
  /**
   * Planned uneaten kcal plus eaten kcal. Eaten rows are a subset of the plan,
   * so this is the day's plan total and is not double-counted.
   */
  readonly projectedKcal: number;
  /** `projectedKcal - goalKcal` (negative when the day is under the target). */
  readonly overKcal: number;
  /** Prototype per-meal reduction, 0 when no gentle cut is safe. */
  readonly perMealKcal: number;
  readonly remainingMealCount: number;
  /** True when `perMealKcal * remainingMealCount` covers `overKcal`. */
  readonly spreadCoversOver: boolean;
  readonly kcalFloor: number;
  readonly surplusCapKcal: number;
  /** Room up to `min(goal, surplus cap)` for a gain portion increase. */
  readonly roomKcal: number;
  readonly openSlotCount: number;
  /**
   * Serving edits that stay inside 1–8, inside the per-meal cap (cuts) or the
   * surplus ceiling (gain), and never drop the day below `kcalFloor`.
   * Empty means nothing may be rewritten.
   */
  readonly changes: readonly AdaptPortionChange[];
  readonly resultingKcal: number;
}

const SLOT_ORDER: Readonly<Record<Meal, number>> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2,
  snack: 3,
};

function finiteNonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function clampPortions(value: number): number {
  if (!Number.isFinite(value)) {
    return ADAPT_PORTIONS_MIN;
  }
  return Math.max(
    ADAPT_PORTIONS_MIN,
    Math.min(ADAPT_PORTIONS_MAX, Math.round(value)),
  );
}

function roundedServingsKcal(kcalPerServing: number, portions: number): number {
  if (!Number.isFinite(kcalPerServing) || kcalPerServing <= 0 || portions <= 0) {
    return 0;
  }
  return Math.round(kcalPerServing * portions);
}

function emptySuggestion(): AdaptSuggestion {
  return {
    kind: 'none',
    projectedKcal: 0,
    overKcal: 0,
    perMealKcal: 0,
    remainingMealCount: 0,
    spreadCoversOver: false,
    kcalFloor: 0,
    surplusCapKcal: 0,
    roomKcal: 0,
    openSlotCount: 0,
    changes: [],
    resultingKcal: 0,
  };
}

/**
 * Prototype `renderAdapt` per-meal figure, spread across today's remaining
 * meals instead of the prototype's fixed "next 3 days":
 *
 * ```
 * per = min(150, ceil(over / remaining / 10) * 10)
 * per = max(0, min(per, goalKcal - kcalFloor))
 * ```
 *
 * Then `per` is lowered in 10 kcal steps so `per * remaining` cannot pull the
 * day under `kcalFloor`.
 */
export function adaptPerMealKcal(input: {
  readonly overKcal: number;
  readonly remainingMeals: number;
  readonly goalKcal: number;
  readonly kcalFloor: number;
  readonly dayKcal: number;
}): number {
  const over = finiteNonNeg(input.overKcal);
  const remaining = Math.max(0, Math.floor(finiteNonNeg(input.remainingMeals)));
  const goal = finiteNonNeg(input.goalKcal);
  const floor = finiteNonNeg(input.kcalFloor);
  const day = finiteNonNeg(input.dayKcal);
  if (over <= 0 || remaining <= 0 || goal <= 0 || floor <= 0) {
    return 0;
  }

  let per = Math.min(
    ADAPT_PER_MEAL_CAP_KCAL,
    Math.ceil(over / remaining / ADAPT_KCAL_STEP) * ADAPT_KCAL_STEP,
  );
  const roomAboveFloor = Math.max(0, goal - floor);
  per = Math.max(0, Math.min(per, roomAboveFloor));

  const maxTotalCut = Math.max(0, day - floor);
  if (per * remaining > maxTotalCut) {
    per =
      Math.floor(maxTotalCut / remaining / ADAPT_KCAL_STEP) * ADAPT_KCAL_STEP;
  }
  return Math.max(0, Math.min(ADAPT_PER_MEAL_CAP_KCAL, per));
}

interface NormalizedMeal extends AdaptMealInput {
  readonly portions: number;
  readonly kcal: number;
}

function normalizeMeals(meals: readonly AdaptMealInput[]): NormalizedMeal[] {
  const seen = new Set<string>();
  const next: NormalizedMeal[] = [];
  for (const meal of meals) {
    if (!meal || typeof meal.id !== 'string' || meal.id.length === 0) {
      continue;
    }
    if (seen.has(meal.id)) {
      continue;
    }
    seen.add(meal.id);
    const portions = clampPortions(meal.portions);
    const kcalPerServing = finiteNonNeg(meal.kcalPerServing);
    const provided = Number.isFinite(meal.kcal) && meal.kcal >= 0 ? Math.round(meal.kcal) : 0;
    const kcal =
      provided > 0 ? provided : roundedServingsKcal(kcalPerServing, portions);
    next.push({
      id: meal.id,
      recipeId: typeof meal.recipeId === 'string' ? meal.recipeId : '',
      slot: meal.slot,
      eaten: meal.eaten === true,
      portions,
      kcal,
      kcalPerServing,
    });
  }
  next.sort((a, b) => {
    const slotDelta = (SLOT_ORDER[a.slot] ?? 9) - (SLOT_ORDER[b.slot] ?? 9);
    if (slotDelta !== 0) {
      return slotDelta;
    }
    if (a.id < b.id) {
      return -1;
    }
    if (a.id > b.id) {
      return 1;
    }
    return 0;
  });
  return next;
}

function reduceMeals(
  meals: readonly NormalizedMeal[],
  perMealKcal: number,
  kcalFloor: number,
  dayKcal: number,
): { readonly changes: AdaptPortionChange[]; readonly resultingKcal: number } {
  if (perMealKcal <= 0) {
    return { changes: [], resultingKcal: dayKcal };
  }
  let running = dayKcal;
  const changes: AdaptPortionChange[] = [];
  for (const meal of meals) {
    if (meal.eaten || meal.kcalPerServing <= 0 || meal.portions <= ADAPT_PORTIONS_MIN) {
      continue;
    }
    let chosen = meal.portions;
    let chosenKcal = meal.kcal;
    for (let next = meal.portions - 1; next >= ADAPT_PORTIONS_MIN; next -= 1) {
      const nextKcal = roundedServingsKcal(meal.kcalPerServing, next);
      const cut = meal.kcal - nextKcal;
      if (cut <= 0) {
        continue;
      }
      // A whole serving larger than the prototype per-meal cap is not applied.
      if (cut > perMealKcal) {
        break;
      }
      if (running - cut < kcalFloor) {
        break;
      }
      chosen = next;
      chosenKcal = nextKcal;
    }
    if (chosen !== meal.portions) {
      const cut = meal.kcal - chosenKcal;
      running -= cut;
      changes.push({
        id: meal.id,
        recipeId: meal.recipeId,
        slot: meal.slot,
        fromPortions: meal.portions,
        toPortions: chosen,
        fromKcal: meal.kcal,
        toKcal: chosenKcal,
      });
    }
  }
  return { changes, resultingKcal: running };
}

function gainIncrease(
  meals: readonly NormalizedMeal[],
  roomKcal: number,
  surplusCeiling: number,
  dayKcal: number,
): { readonly changes: AdaptPortionChange[]; readonly resultingKcal: number } {
  if (roomKcal < ADAPT_KCAL_STEP) {
    return { changes: [], resultingKcal: dayKcal };
  }
  for (const meal of meals) {
    if (
      meal.eaten ||
      meal.kcalPerServing <= 0 ||
      meal.portions >= ADAPT_PORTIONS_MAX
    ) {
      continue;
    }
    const next = meal.portions + 1;
    const nextKcal = roundedServingsKcal(meal.kcalPerServing, next);
    const added = nextKcal - meal.kcal;
    if (added <= 0 || added > roomKcal) {
      continue;
    }
    const resulting = dayKcal + added;
    if (resulting > surplusCeiling) {
      continue;
    }
    return {
      changes: [
        {
          id: meal.id,
          recipeId: meal.recipeId,
          slot: meal.slot,
          fromPortions: meal.portions,
          toPortions: next,
          fromKcal: meal.kcal,
          toKcal: nextKcal,
        },
      ],
      resultingKcal: resulting,
    };
  }
  return { changes: [], resultingKcal: dayKcal };
}

/**
 * Pure plan-adaptation suggestion (E17e, ADR-001 Rule 3).
 * Ports prototype `renderAdapt` and does not rewrite a plan.
 * Lose and keep, when the day is over the target, suggest a capped cut.
 * Gain never proposes a cut: over target keeps the goal; under target points
 * at one larger later portion that stays inside the surplus cap.
 */
export function suggestPlanAdaptation(
  input: AdaptSuggestionInput,
): AdaptSuggestion {
  if (
    !isGoalType(input.goal) ||
    !Number.isFinite(input.goalKcal) ||
    input.goalKcal <= 0 ||
    !Number.isFinite(input.kcalFloor) ||
    input.kcalFloor <= 0
  ) {
    return emptySuggestion();
  }

  const meals = normalizeMeals(input.meals);
  const projectedKcal = meals.reduce((sum, meal) => sum + meal.kcal, 0);
  const overKcal = projectedKcal - input.goalKcal;
  const remaining = meals.filter((meal) => !meal.eaten);
  const openSlotCount =
    Number.isFinite(input.openSlotCount) && input.openSlotCount > 0
      ? Math.floor(input.openSlotCount)
      : 0;
  const surplusCap = finiteNonNeg(input.surplusCapKcal);
  const ceiling =
    surplusCap > 0 ? Math.min(input.goalKcal, surplusCap) : input.goalKcal;
  const roomKcal = Math.max(0, ceiling - projectedKcal);

  if (input.goal === 'gain') {
    if (overKcal > 0) {
      return {
        kind: 'gain_reached',
        projectedKcal,
        overKcal,
        perMealKcal: 0,
        remainingMealCount: remaining.length,
        spreadCoversOver: false,
        kcalFloor: input.kcalFloor,
        surplusCapKcal: surplusCap,
        roomKcal: 0,
        openSlotCount,
        changes: [],
        resultingKcal: projectedKcal,
      };
    }
    if (projectedKcal < input.goalKcal && (roomKcal >= ADAPT_KCAL_STEP || openSlotCount > 0)) {
      const increased = gainIncrease(remaining, roomKcal, ceiling, projectedKcal);
      return {
        kind: 'gain_room',
        projectedKcal,
        overKcal,
        perMealKcal: 0,
        remainingMealCount: remaining.length,
        spreadCoversOver: false,
        kcalFloor: input.kcalFloor,
        surplusCapKcal: surplusCap,
        roomKcal,
        openSlotCount,
        changes: increased.changes,
        resultingKcal: increased.resultingKcal,
      };
    }
    return {
      kind: 'none',
      projectedKcal,
      overKcal,
      perMealKcal: 0,
      remainingMealCount: remaining.length,
      spreadCoversOver: false,
      kcalFloor: input.kcalFloor,
      surplusCapKcal: surplusCap,
      roomKcal,
      openSlotCount,
      changes: [],
      resultingKcal: projectedKcal,
    };
  }

  if (overKcal <= 0) {
    return {
      kind: 'none',
      projectedKcal,
      overKcal,
      perMealKcal: 0,
      remainingMealCount: remaining.length,
      spreadCoversOver: false,
      kcalFloor: input.kcalFloor,
      surplusCapKcal: surplusCap,
      roomKcal,
      openSlotCount,
      changes: [],
      resultingKcal: projectedKcal,
    };
  }

  const perMealKcal = adaptPerMealKcal({
    overKcal,
    remainingMeals: remaining.length,
    goalKcal: input.goalKcal,
    kcalFloor: input.kcalFloor,
    dayKcal: projectedKcal,
  });
  const reduced = reduceMeals(
    remaining,
    perMealKcal,
    input.kcalFloor,
    projectedKcal,
  );
  const spreadCoversOver =
    perMealKcal > 0 && perMealKcal * remaining.length >= overKcal;

  return {
    kind: 'reduce',
    projectedKcal,
    overKcal,
    perMealKcal,
    remainingMealCount: remaining.length,
    spreadCoversOver,
    kcalFloor: input.kcalFloor,
    surplusCapKcal: surplusCap,
    roomKcal: 0,
    openSlotCount,
    changes: reduced.changes,
    resultingKcal: reduced.resultingKcal,
  };
}

/**
 * Kcal still available today for a recipe that should be preferred, not hidden.
 * Gain stops at the surplus ceiling. Lose and keep stop at the daily target.
 */
export function remainingBudgetKcal(input: {
  readonly goal: GoalType;
  readonly goalKcal: number;
  readonly projectedKcal: number;
  readonly surplusCapKcal: number;
}): number {
  const goal = finiteNonNeg(input.goalKcal);
  const projected = Number.isFinite(input.projectedKcal) && input.projectedKcal > 0
    ? input.projectedKcal
    : 0;
  if (!isGoalType(input.goal) || goal <= 0) {
    return 0;
  }
  if (input.goal === 'gain') {
    const surplus = finiteNonNeg(input.surplusCapKcal);
    const ceiling = surplus > 0 ? Math.min(goal, surplus) : goal;
    return Math.max(0, ceiling - projected);
  }
  return Math.max(0, goal - projected);
}

/** True when a recipe's kcal fits the remaining budget. Never used to hide a recipe. */
export function recipeKcalFitsBudget(
  recipeKcal: number,
  remainingKcal: number,
): boolean {
  return (
    Number.isFinite(recipeKcal) &&
    Number.isFinite(remainingKcal) &&
    recipeKcal > 0 &&
    remainingKcal > 0 &&
    recipeKcal <= remainingKcal
  );
}

/**
 * Stable split: budget-fitting rows first, every other row kept after them.
 * Does not drop, replace, or reorder rows inside either group.
 */
export function stablePartitionBudgetFit<T extends { readonly id: string }>(
  items: readonly T[],
  fitIds: ReadonlySet<string>,
): T[] {
  const fit: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    if (fitIds.has(item.id)) {
      fit.push(item);
    } else {
      rest.push(item);
    }
  }
  return [...fit, ...rest];
}
