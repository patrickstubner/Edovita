/**
 * Pure anti-inflammatory classification matching and ingredient adaptation logic.
 * Imports only from `./types.ts` (ADR-001 Rule 1, zero cycles).
 */

import type {
  AntiInflammatoryChange,
  AntiInflammatoryHint,
  AntiInflammatoryStatus,
  FoodId,
  ScaledIngredient,
  Unit,
} from './types.ts';

export interface AdaptedIngredient extends ScaledIngredient {
  readonly adapted?: 'replaced' | 'reduced';
  readonly originalFood?: FoodId;
  readonly changeHint?: AntiInflammatoryHint;
}

/**
 * Filter matcher for the anti-inflammatory option:
 * keeps only "fits" and "fits_with_changes"; rejects "not_suitable" or missing.
 */
export function isAntiInflammatoryMatch(
  status: AntiInflammatoryStatus | undefined,
): boolean {
  return status === 'fits' || status === 'fits_with_changes';
}

function roundAdaptedAmount(rawAmount: number, unit: Unit): number {
  switch (unit) {
    case 'g':
      if (rawAmount < 10) {
        return Math.max(1, Math.round(rawAmount));
      }
      return Math.max(5, Math.round(rawAmount / 5) * 5);
    case 'ml':
      if (rawAmount < 10) {
        return Math.max(5, Math.round(rawAmount / 5) * 5);
      }
      return Math.max(10, Math.round(rawAmount / 10) * 10);
    case 'pc':
    case 'tbsp':
    case 'tsp':
      return Math.max(0.5, Math.round(rawAmount * 2) / 2);
    case 'pinch':
      return Math.max(1, Math.round(rawAmount));
  }
}

function roundGrams(rawGrams: number): number {
  return Math.max(0.1, Math.round((rawGrams + Number.EPSILON) * 10) / 10);
}

/**
 * Applies concrete anti-inflammatory ingredient substitutions to a scaled ingredient list.
 * - `replace`: substitutes `fromFood` with `toFood` (and optional `toUnit` / `amountFactor`).
 * - `omit`: removes `fromFood` from the adapted list.
 * - `reduce`: scales `fromFood` down by `amountFactor`.
 * - `method`: cooking-method hint only; leaves ingredients unchanged.
 */
export function adaptIngredientsForAntiInflammatory(
  ingredients: readonly ScaledIngredient[],
  changes: readonly AntiInflammatoryChange[] | undefined,
): AdaptedIngredient[] {
  if (!changes || changes.length === 0) {
    return ingredients.map((ing) => ({ ...ing }));
  }

  const byFood = new Map<FoodId, AntiInflammatoryChange>();
  for (const change of changes) {
    if (change.fromFood && !byFood.has(change.fromFood)) {
      byFood.set(change.fromFood, change);
    }
  }

  const adapted: AdaptedIngredient[] = [];
  for (const ing of ingredients) {
    const change = byFood.get(ing.food);
    if (!change) {
      adapted.push({ ...ing });
      continue;
    }

    if (change.kind === 'omit') {
      continue;
    }

    if (change.kind === 'replace' && change.toFood) {
      const unit = change.toUnit ?? ing.unit;
      const factor =
        change.amountFactor !== undefined &&
        Number.isFinite(change.amountFactor) &&
        change.amountFactor > 0
          ? change.amountFactor
          : 1;
      const scaledAmount =
        factor === 1
          ? ing.scaledAmount
          : roundAdaptedAmount(ing.scaledAmount * factor, unit);
      const scaledGrams =
        factor === 1 ? ing.scaledGrams : roundGrams(ing.scaledGrams * factor);
      adapted.push({
        ...ing,
        food: change.toFood,
        unit,
        noteKey: undefined,
        scaledAmount,
        scaledGrams,
        adapted: 'replaced',
        originalFood: ing.food,
        changeHint: change.hint,
      });
      continue;
    }

    if (
      change.kind === 'reduce' &&
      change.amountFactor !== undefined &&
      Number.isFinite(change.amountFactor) &&
      change.amountFactor > 0 &&
      change.amountFactor < 1
    ) {
      adapted.push({
        ...ing,
        scaledAmount: roundAdaptedAmount(
          ing.scaledAmount * change.amountFactor,
          ing.unit,
        ),
        scaledGrams: roundGrams(ing.scaledGrams * change.amountFactor),
        adapted: 'reduced',
        changeHint: change.hint,
      });
      continue;
    }

    adapted.push({ ...ing });
  }

  return adapted;
}
