/**
 * Pure anti-inflammatory classification matching and ingredient adaptation logic.
 * Imports only from `./types.ts` (ADR-001 Rule 1, zero cycles).
 */

import type {
  AntiInflammatoryChange,
  AntiInflammatoryHint,
  AntiInflammatoryInfo,
  AntiInflammatoryStatus,
  FoodId,
  RecipeVariant,
  ScaledIngredient,
  Unit,
} from './types.ts';

export interface AdaptedIngredient extends ScaledIngredient {
  readonly adapted?: 'replaced' | 'reduced';
  readonly originalFood?: FoodId;
  readonly changeHint?: AntiInflammatoryHint;
}

export interface QuantifiedIngredient {
  readonly food: FoodId;
  readonly amount: number;
  readonly unit: Unit;
}

/** Strict allow-list check for recipe preparation variants. */
export function isRecipeVariant(value: unknown): value is RecipeVariant {
  return value === 'original' || value === 'anti_inflammatory';
}

/** True when a recipe declares concrete anti-inflammatory substitutions for an adapted variant. */
export function canAdaptForAntiInflammatory(
  recipe: { readonly antiInflammatory?: AntiInflammatoryInfo } | undefined,
): boolean {
  return (
    recipe?.antiInflammatory?.status === 'fits_with_changes' &&
    (recipe.antiInflammatory.changes?.length ?? 0) > 0
  );
}

/**
 * Returns a recipe's substitution list only when it supports an adapted variant
 * (`fits_with_changes`). Change hints on `not_suitable` recipes are informational
 * and must not be applied to shopping lists or shared-meal quantities.
 */
export function adaptableAntiInflammatoryChanges(
  recipe: { readonly antiInflammatory?: AntiInflammatoryInfo } | undefined,
): readonly AntiInflammatoryChange[] | undefined {
  return canAdaptForAntiInflammatory(recipe)
    ? recipe?.antiInflammatory?.changes
    : undefined;
}

/** Resolves an optional variant to `'original'` when absent or not applicable. */
export function normalizeRecipeVariant(
  variant: unknown,
): RecipeVariant {
  return variant === 'anti_inflammatory' ? 'anti_inflammatory' : 'original';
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

/**
 * Applies anti-inflammatory substitutions to base quantified ingredients when
 * `variant === 'anti_inflammatory'`. Returns original ingredients otherwise.
 * Shared across plan-to-shopping sync, source summaries, and shared-meal aggregation.
 */
export function adaptQuantifiedIngredients(
  ingredients: readonly QuantifiedIngredient[],
  changes: readonly AntiInflammatoryChange[] | undefined,
  variant: RecipeVariant | undefined,
): QuantifiedIngredient[] {
  if (variant !== 'anti_inflammatory' || !changes || changes.length === 0) {
    return ingredients.map((ing) => ({
      food: ing.food,
      amount: ing.amount,
      unit: ing.unit,
    }));
  }

  const byFood = new Map<FoodId, AntiInflammatoryChange>();
  for (const change of changes) {
    if (change.fromFood && !byFood.has(change.fromFood)) {
      byFood.set(change.fromFood, change);
    }
  }

  const out: QuantifiedIngredient[] = [];
  for (const ing of ingredients) {
    const change = byFood.get(ing.food);
    if (!change) {
      out.push({ food: ing.food, amount: ing.amount, unit: ing.unit });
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
      const amount =
        factor === 1
          ? ing.amount
          : roundAdaptedAmount(ing.amount * factor, unit);
      out.push({ food: change.toFood, amount, unit });
      continue;
    }

    if (
      change.kind === 'reduce' &&
      change.amountFactor !== undefined &&
      Number.isFinite(change.amountFactor) &&
      change.amountFactor > 0 &&
      change.amountFactor < 1
    ) {
      out.push({
        food: ing.food,
        amount: roundAdaptedAmount(ing.amount * change.amountFactor, ing.unit),
        unit: ing.unit,
      });
      continue;
    }

    out.push({ food: ing.food, amount: ing.amount, unit: ing.unit });
  }

  return out;
}
