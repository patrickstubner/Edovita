/**
 * Shopping-list take-over for a `#/geteilt` list share.
 * Pure: no React, no storage. Unknown catalog ids are skipped and counted.
 * A matching own line with the same unit is a quantity question; other lines
 * are added without asking. Nothing is written until the caller applies.
 */

import { asFoodId, type ShoppingItem, type Unit } from '../domain/index.ts';
import { addCatalogItem } from './merge.ts';
import { shopNeedOf } from './have.ts';

export type ListShareUnit = 'g' | 'ml' | 'pc';

export interface SharedListLine {
  readonly i: string;
  readonly a: number;
  readonly u: ListShareUnit;
}

export interface ListTakeOverConflict {
  readonly key: string;
  readonly food: string;
  readonly unit: ListShareUnit;
  readonly ownAmount: number;
  readonly sharedAmount: number;
  readonly sum: number;
}

export interface ListTakeOverPlan {
  readonly conflicts: readonly ListTakeOverConflict[];
  readonly plain: readonly SharedListLine[];
  readonly skipped: number;
}

export type ListQtyChoice = 'keep' | 'add';

const LIST_UNITS = new Set<string>(['g', 'ml', 'pc']);

function roundTenth(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function listLineKey(food: string, unit: string): string {
  return `${food}|${unit}`;
}

function ownAmountOf(item: ShoppingItem): number | null {
  const need = shopNeedOf(item);
  if (need !== null && need > 0) {
    return need;
  }
  if (typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0) {
    return item.amount;
  }
  return null;
}

/** Catalog shopping rows that can go into a list share. Omits `qtyHave`. */
export function shoppingItemsToListShare(
  items: readonly ShoppingItem[],
  isKnownFood: (foodId: string) => boolean,
): SharedListLine[] {
  const merged = new Map<string, SharedListLine>();
  for (const item of items) {
    if (!item.unit || !LIST_UNITS.has(item.unit) || !isKnownFood(item.food)) {
      continue;
    }
    const amount = ownAmountOf(item);
    if (amount === null) {
      continue;
    }
    const rounded = roundTenth(amount);
    if (!(rounded > 0) || rounded > 100_000) {
      continue;
    }
    const unit = item.unit as ListShareUnit;
    const key = listLineKey(item.food, unit);
    const prev = merged.get(key);
    if (prev) {
      const next = roundTenth(prev.a + rounded);
      if (next <= 100_000) {
        merged.set(key, { i: item.food, a: next, u: unit });
      }
      continue;
    }
    if (merged.size >= 40) {
      continue;
    }
    merged.set(key, { i: item.food, a: rounded, u: unit });
  }
  return [...merged.values()];
}

export function planListTakeOver(
  shared: readonly SharedListLine[],
  own: readonly ShoppingItem[],
  isKnownFood: (foodId: string) => boolean,
): ListTakeOverPlan {
  const conflicts: ListTakeOverConflict[] = [];
  const plain: SharedListLine[] = [];
  let skipped = 0;
  for (const line of shared) {
    if (!isKnownFood(line.i) || !LIST_UNITS.has(line.u) || !(line.a > 0)) {
      skipped += 1;
      continue;
    }
    const mine = own.find((item) => item.food === line.i && item.unit === line.u);
    const ownAmount = mine ? ownAmountOf(mine) : null;
    if (mine && ownAmount !== null) {
      conflicts.push({
        key: listLineKey(line.i, line.u),
        food: line.i,
        unit: line.u,
        ownAmount,
        sharedAmount: line.a,
        sum: roundTenth(ownAmount + line.a),
      });
      continue;
    }
    plain.push(line);
  }
  return { conflicts, plain, skipped };
}

/**
 * Applies a planned take-over. `keep` leaves that own line unchanged.
 * `add` sums the shared amount onto the own line. Plain lines are added.
 */
export function applyListTakeOver(
  own: readonly ShoppingItem[],
  plan: ListTakeOverPlan,
  choices: Readonly<Record<string, ListQtyChoice>>,
  nowIso?: string,
): { readonly items: ShoppingItem[]; readonly added: number } {
  let next = own.map((item) => ({ ...item, fromRecipes: [...item.fromRecipes] }));
  let added = 0;
  const stamp = nowIso ?? new Date().toISOString();
  for (const line of plan.plain) {
    next = addCatalogItem(next, asFoodId(line.i), {
      amount: line.a,
      unit: line.u as Unit,
      nowIso: stamp,
    });
    added += 1;
  }
  for (const conflict of plan.conflicts) {
    if (choices[conflict.key] !== 'add') {
      continue;
    }
    next = addCatalogItem(next, asFoodId(conflict.food), {
      amount: conflict.sharedAmount,
      unit: conflict.unit as Unit,
      nowIso: stamp,
    });
    added += 1;
  }
  return { items: next, added };
}
