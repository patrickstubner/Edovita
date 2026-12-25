/**
 * Groups confirmed shares by sender name for the recipe, plan, and shopping filters.
 * Names are display text only. They are not verified.
 */

import type { ShareKind } from './types.ts';
import type { ShareHistoryStore, ShareReceiveLine } from './shareHistory.ts';

export interface SenderGroup {
  readonly name: string;
  readonly kinds: readonly ShareKind[];
  readonly recipes: readonly string[];
  readonly lines: readonly ShareReceiveLine[];
}

export function senderGroups(store: ShareHistoryStore): readonly SenderGroup[] {
  const order: string[] = [];
  const byName = new Map<
    string,
    { kinds: ShareKind[]; recipes: string[]; lines: ShareReceiveLine[] }
  >();
  for (const entry of store.rx) {
    const name = entry.from;
    if (!name) {
      continue;
    }
    let group = byName.get(name);
    if (!group) {
      group = { kinds: [], recipes: [], lines: [] };
      byName.set(name, group);
      order.push(name);
    }
    if (entry.kind && !group.kinds.includes(entry.kind)) {
      group.kinds.push(entry.kind);
    }
    for (const id of entry.recipes ?? []) {
      if (!group.recipes.includes(id)) {
        group.recipes.push(id);
      }
    }
    for (const line of entry.lines ?? []) {
      const known = group.lines.some(
        (item) => item.food === line.food && item.unit === line.unit,
      );
      if (!known) {
        group.lines.push({ food: line.food, unit: line.unit, amount: line.amount });
      }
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
        return group.kinds.includes('day') || group.kinds.includes('week');
      }
      return group.lines.length > 0;
    })
    .map((group) => group.name);
}
