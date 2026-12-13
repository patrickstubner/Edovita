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
  RecipeIngredient,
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
  readonly adapted?: 'replaced' | 'reduced';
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

function roundTenth(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function roundGrams(rawGrams: number): number {
  return Math.max(0.1, Math.round((rawGrams + Number.EPSILON) * 10) / 10);
}

function mergeAdaptedFlag(
  a: 'replaced' | 'reduced' | undefined,
  b: 'replaced' | 'reduced' | undefined,
): 'replaced' | 'reduced' | undefined {
  if (a === 'replaced' || b === 'replaced') return 'replaced';
  if (a === 'reduced' || b === 'reduced') return 'reduced';
  return undefined;
}

function canMergeUnits(a: Unit, b: Unit): Unit | null {
  if (a === b) return a;
  if ((a === 'tsp' && b === 'tbsp') || (a === 'tbsp' && b === 'tsp')) {
    return 'tsp';
  }
  return null;
}

function toMergedAmount(amount: number, fromUnit: Unit, targetUnit: Unit): number {
  if (fromUnit === targetUnit) return amount;
  if (fromUnit === 'tbsp' && targetUnit === 'tsp') return amount * 3;
  return amount;
}

function mergeDuplicateAdaptedIngredients(
  rows: readonly AdaptedIngredient[],
): AdaptedIngredient[] {
  const merged: AdaptedIngredient[] = [];
  for (const row of rows) {
    let targetIdx = -1;
    let targetUnit: Unit | null = null;
    for (let i = 0; i < merged.length; i += 1) {
      const existing = merged[i]!;
      if (
        existing.food === row.food &&
        Boolean(existing.optional) === Boolean(row.optional) &&
        Boolean(existing.strained) === Boolean(row.strained)
      ) {
        const unit = canMergeUnits(existing.unit, row.unit);
        if (unit !== null) {
          targetIdx = i;
          targetUnit = unit;
          break;
        }
      }
    }
    if (targetIdx === -1 || targetUnit === null) {
      merged.push(row);
      continue;
    }
    const existing = merged[targetIdx]!;
    const sumAmount = roundTenth(
      toMergedAmount(existing.amount, existing.unit, targetUnit) +
        toMergedAmount(row.amount, row.unit, targetUnit),
    );
    const sumScaledAmount = roundTenth(
      toMergedAmount(existing.scaledAmount, existing.unit, targetUnit) +
        toMergedAmount(row.scaledAmount, row.unit, targetUnit),
    );
    const sumGrams = roundGrams(existing.grams + row.grams);
    const sumScaledGrams = roundGrams(existing.scaledGrams + row.scaledGrams);
    const adapted = mergeAdaptedFlag(existing.adapted, row.adapted);
    const originalFood = existing.originalFood ?? row.originalFood;
    const changeHint = existing.changeHint ?? row.changeHint;
    merged[targetIdx] = {
      ...existing,
      unit: targetUnit,
      amount: sumAmount,
      grams: sumGrams,
      scaledAmount: sumScaledAmount,
      scaledGrams: sumScaledGrams,
      noteKey: existing.noteKey ?? row.noteKey,
      ...(adapted ? { adapted } : {}),
      ...(originalFood ? { originalFood } : {}),
      ...(changeHint ? { changeHint } : {}),
    };
  }
  return merged;
}

/**
 * Applies concrete anti-inflammatory ingredient substitutions to a scaled ingredient list
 * and merges duplicate ingredient rows produced by swaps (N1).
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
      const amount =
        factor === 1
          ? ing.amount
          : roundAdaptedAmount(ing.amount * factor, unit);
      const grams =
        factor === 1 ? ing.grams : roundGrams(ing.grams * factor);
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
        amount,
        grams,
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
        amount: roundAdaptedAmount(ing.amount * change.amountFactor, ing.unit),
        grams: roundGrams(ing.grams * change.amountFactor),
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

  return mergeDuplicateAdaptedIngredients(adapted);
}

/**
 * Applies concrete anti-inflammatory substitutions to base `RecipeIngredient[]`
 * (used for adapted nutrition calculation, M2) and merges duplicate rows (N1).
 */
export function adaptRecipeIngredients(
  ingredients: readonly RecipeIngredient[],
  changes: readonly AntiInflammatoryChange[] | undefined,
): RecipeIngredient[] {
  if (!changes || changes.length === 0) {
    return ingredients.map((ing) => ({ ...ing }));
  }
  const scaledLike: ScaledIngredient[] = ingredients.map((ing) => ({
    ...ing,
    scaledAmount: ing.amount,
    scaledGrams: ing.grams,
  }));
  return adaptIngredientsForAntiInflammatory(scaledLike, changes).map(
    ({ food, amount, unit, grams, optional, strained, noteKey }) => ({
      food,
      amount,
      unit,
      grams,
      ...(optional ? { optional } : {}),
      ...(strained ? { strained } : {}),
      ...(noteKey ? { noteKey } : {}),
    }),
  );
}

/**
 * Applies anti-inflammatory substitutions to base quantified ingredients when
 * `variant === 'anti_inflammatory'`, merging duplicate `(food, unit)` rows (N1)
 * and tagging only replaced or reduced rows with `adapted` (L4).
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

  const raw: QuantifiedIngredient[] = [];
  for (const ing of ingredients) {
    const change = byFood.get(ing.food);
    if (!change) {
      raw.push({ food: ing.food, amount: ing.amount, unit: ing.unit });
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
      raw.push({ food: change.toFood, amount, unit, adapted: 'replaced' });
      continue;
    }

    if (
      change.kind === 'reduce' &&
      change.amountFactor !== undefined &&
      Number.isFinite(change.amountFactor) &&
      change.amountFactor > 0 &&
      change.amountFactor < 1
    ) {
      raw.push({
        food: ing.food,
        amount: roundAdaptedAmount(ing.amount * change.amountFactor, ing.unit),
        unit: ing.unit,
        adapted: 'reduced',
      });
      continue;
    }

    raw.push({ food: ing.food, amount: ing.amount, unit: ing.unit });
  }

  const merged: QuantifiedIngredient[] = [];
  const indexByKey = new Map<string, number>();
  for (const row of raw) {
    const key = `${row.food}\0${row.unit}`;
    const existingIdx = indexByKey.get(key);
    if (existingIdx === undefined) {
      indexByKey.set(key, merged.length);
      merged.push(row);
      continue;
    }
    const existing = merged[existingIdx]!;
    const adapted = mergeAdaptedFlag(existing.adapted, row.adapted);
    merged[existingIdx] = {
      food: existing.food,
      unit: existing.unit,
      amount: roundTenth(existing.amount + row.amount),
      ...(adapted ? { adapted } : {}),
    };
  }

  return merged;
}
