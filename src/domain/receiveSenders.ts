/**
 * Groups confirmed shares by sender name for the recipe, plan, and shopping filters.
 * Names are display text only. They are not verified.
 */

import type { ReceivedEntry } from './receivedShare.ts';
import { resolveShareImport } from './parseShareImport.ts';
import type { ShareReceiveKind } from './types.ts';
import type { ShareHistoryStore, ShareReceiveLine } from './shareHistory.ts';

export interface SenderGroup {
  readonly name: string;
  readonly kinds: readonly ShareReceiveKind[];
  readonly recipes: readonly string[];
  readonly lines: readonly ShareReceiveLine[];
}

interface MutableSenderGroup {
  kinds: ShareReceiveKind[];
  recipes: string[];
  lines: ShareReceiveLine[];
}

function addKind(group: MutableSenderGroup, kind: ShareReceiveKind): void {
  if (!group.kinds.includes(kind)) {
    group.kinds.push(kind);
  }
}

function addRecipe(group: MutableSenderGroup, recipeId: string): void {
  if (!group.recipes.includes(recipeId)) {
    group.recipes.push(recipeId);
  }
}

function addLine(group: MutableSenderGroup, line: ShareReceiveLine): void {
  const known = group.lines.some(
    (item) => item.food === line.food && item.unit === line.unit,
  );
  if (!known) {
    group.lines.push({ food: line.food, unit: line.unit, amount: line.amount });
  }
}

function ensureGroup(
  order: string[],
  byName: Map<string, MutableSenderGroup>,
  name: string,
): MutableSenderGroup {
  let group = byName.get(name);
  if (!group) {
    group = { kinds: [], recipes: [], lines: [] };
    byName.set(name, group);
    order.push(name);
  }
  return group;
}

export function senderGroups(store: ShareHistoryStore): readonly SenderGroup[] {
  const order: string[] = [];
  const byName = new Map<string, MutableSenderGroup>();
  for (const entry of store.rx) {
    const name = entry.from;
    if (!name) {
      continue;
    }
    const group = ensureGroup(order, byName, name);
    if (entry.kind) {
      addKind(group, entry.kind);
    }
    for (const id of entry.recipes ?? []) {
      addRecipe(group, id);
    }
    for (const line of entry.lines ?? []) {
      addLine(group, line);
    }
  }
  return order.map((name) => {
    const group = byName.get(name);
    return {
      name,
      kinds: group?.kinds ?? [],
      recipes: group?.recipes ?? [],
      lines: group?.lines ?? [],
    };
  });
}

/**
 * Adds in-place received shares so a landing sender chip exists before confirm.
 * Anonymous shares use an empty name. Names stay unverified display text.
 */
export function senderGroupsWithReceived(
  store: ShareHistoryStore,
  entries: readonly ReceivedEntry[],
  isKnownRecipe: (recipeId: string) => boolean = () => true,
): readonly SenderGroup[] {
  const order: string[] = [];
  const byName = new Map<string, MutableSenderGroup>();
  for (const group of senderGroups(store)) {
    const next = ensureGroup(order, byName, group.name);
    for (const kind of group.kinds) {
      addKind(next, kind);
    }
    for (const id of group.recipes) {
      addRecipe(next, id);
    }
    for (const line of group.lines) {
      addLine(next, line);
    }
  }
  for (const entry of entries) {
    const name = entry.value.from ?? '';
    const group = ensureGroup(order, byName, name);
    addKind(group, entry.value.kind);
    if (entry.value.kind === 'recipe') {
      if (isKnownRecipe(entry.value.r)) {
        addRecipe(group, entry.value.r);
      }
      continue;
    }
    if (entry.value.kind === 'list') {
      for (const item of entry.value.items) {
        addLine(group, { food: item.i, unit: item.u, amount: item.a });
      }
      continue;
    }
    const resolved = resolveShareImport(entry.value, isKnownRecipe);
    for (const meal of resolved.meals) {
      addRecipe(group, meal.r);
    }
  }
  return order.map((name) => {
    const group = byName.get(name);
    return {
      name,
      kinds: group?.kinds ?? [],
      recipes: group?.recipes ?? [],
      lines: group?.lines ?? [],
    };
  });
}

export function senderNamesFor(
  groups: readonly SenderGroup[],
  screen: 'recipes' | 'plan' | 'shopping',
): readonly string[] {
  return groups
    .filter((group) => {
      if (screen === 'recipes') {
        return group.recipes.length > 0;
      }
      if (screen === 'plan') {
        return (
          group.kinds.includes('day') ||
          group.kinds.includes('week') ||
          group.kinds.includes('dates')
        );
      }
      return group.lines.length > 0;
    })
    .map((group) => group.name);
}
