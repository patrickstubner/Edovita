/**
 * View-only shared plan days derived from the device receive log.
 * Pure domain: no storage, no React. Take-over stays a separate action.
 */

import {
  isPlanSlot,
  isValidIsoDate,
  planDateBounds,
} from './plan.ts';
import { resolveShareImport } from './parseShareImport.ts';
import type { ReceivedEntry } from './receivedShare.ts';
import {
  sanitizeStore,
  type ShareHistoryStore,
  type ShareReceiveMeal,
} from './shareHistory.ts';

export interface SharedPlanMeal {
  readonly date: string;
  readonly slot: ShareReceiveMeal['slot'];
  readonly recipeId: string;
  readonly portions: number;
  readonly variant?: ShareReceiveMeal['variant'];
  readonly sid: string;
}

export interface SharedPlanSenderBlock {
  readonly from: string;
  readonly meals: readonly SharedPlanMeal[];
}

export interface SharedPlanDay {
  readonly date: string;
  readonly senders: readonly SharedPlanSenderBlock[];
}

/**
 * Groups confirmed day/week meals by date and sender.
 * Unknown recipes are dropped. Dates outside ±400 days are dropped.
 * Names are already cleaned by `sanitizeStore` and stay unverified.
 */
export function sharedPlanDaysFromHistory(
  store: unknown,
  knownRecipeIds: ReadonlySet<string>,
  now: Date = new Date(),
  senderFilter: string | null = null,
): SharedPlanDay[] {
  const safe: ShareHistoryStore = sanitizeStore(store);
  const { minDate, maxDate } = planDateBounds(now);
  const byDate = new Map<string, Map<string, SharedPlanMeal[]>>();

  for (const entry of safe.rx) {
    if (entry.kind !== 'day' && entry.kind !== 'week' && entry.kind !== 'dates') {
      continue;
    }
    const from = entry.from ?? '';
    if (senderFilter !== null && from !== senderFilter) {
      continue;
    }
    const meals = entry.meals ?? [];
    for (const meal of meals) {
      if (
        !isValidIsoDate(meal.date) ||
        meal.date < minDate ||
        meal.date > maxDate ||
        !isPlanSlot(meal.slot) ||
        !knownRecipeIds.has(meal.recipeId)
      ) {
        continue;
      }
      let senders = byDate.get(meal.date);
      if (!senders) {
        senders = new Map();
        byDate.set(meal.date, senders);
      }
      const list = senders.get(from) ?? [];
      list.push({
        date: meal.date,
        slot: meal.slot,
        recipeId: meal.recipeId,
        portions: meal.portions,
        sid: entry.sid,
        ...(meal.variant === 'anti_inflammatory'
          ? { variant: 'anti_inflammatory' as const }
          : {}),
      });
      senders.set(from, list);
    }
  }

  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, senders]) => ({
      date,
      senders: [...senders.entries()].map(([from, meals]) => ({
        from,
        meals,
      })),
    }));
}

function groupSharedMeals(
  rows: readonly { from: string; meal: SharedPlanMeal }[],
): SharedPlanDay[] {
  const byDate = new Map<string, Map<string, SharedPlanMeal[]>>();
  for (const row of rows) {
    let senders = byDate.get(row.meal.date);
    if (!senders) {
      senders = new Map();
      byDate.set(row.meal.date, senders);
    }
    const list = senders.get(row.from) ?? [];
    list.push(row.meal);
    senders.set(row.from, list);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, senders]) => ({
      date,
      senders: [...senders.entries()].map(([from, meals]) => ({
        from,
        meals,
      })),
    }));
}

/**
 * View-only day and week meals from shares stored on this device.
 * Recipe shares are not plan rows. A sid already shown from the receive log
 * is skipped by `mergeSharedPlanDays`.
 */
export function sharedPlanDaysFromReceived(
  entries: readonly ReceivedEntry[],
  knownRecipeIds: ReadonlySet<string>,
  now: Date = new Date(),
  senderFilter: string | null = null,
): SharedPlanDay[] {
  const { minDate, maxDate } = planDateBounds(now);
  const rows: { from: string; meal: SharedPlanMeal }[] = [];
  for (const entry of entries) {
    if (
      entry.value.kind !== 'day' &&
      entry.value.kind !== 'week' &&
      entry.value.kind !== 'dates'
    ) {
      continue;
    }
    const from = entry.value.from ?? '';
    if (senderFilter !== null && from !== senderFilter) {
      continue;
    }
    const resolved = resolveShareImport(entry.value, (recipeId) =>
      knownRecipeIds.has(recipeId),
    );
    for (const meal of resolved.meals) {
      if (
        meal.date === null ||
        !isValidIsoDate(meal.date) ||
        meal.date < minDate ||
        meal.date > maxDate ||
        !isPlanSlot(meal.s)
      ) {
        continue;
      }
      rows.push({
        from,
        meal: {
          date: meal.date,
          slot: meal.s,
          recipeId: meal.r,
          portions: meal.p,
          sid: entry.sid,
          ...(meal.variant === 'anti_inflammatory'
            ? { variant: 'anti_inflammatory' as const }
            : {}),
        },
      });
    }
  }
  return groupSharedMeals(rows);
}

/** Receive-log days first. A received sid already in that log is not added again. */
export function mergeSharedPlanDays(
  fromHistory: readonly SharedPlanDay[],
  fromReceived: readonly SharedPlanDay[],
): SharedPlanDay[] {
  const seen = new Set<string>();
  for (const day of fromHistory) {
    for (const block of day.senders) {
      for (const meal of block.meals) {
        seen.add(meal.sid);
      }
    }
  }
  const extra = fromReceived
    .map((day) => ({
      date: day.date,
      senders: day.senders
        .map((block) => ({
          from: block.from,
          meals: block.meals.filter((meal) => !seen.has(meal.sid)),
        }))
        .filter((block) => block.meals.length > 0),
    }))
    .filter((day) => day.senders.length > 0);
  const byDate = new Map<string, SharedPlanSenderBlock[]>();
  for (const day of [...fromHistory, ...extra]) {
    const current = byDate.get(day.date) ?? [];
    byDate.set(day.date, [...current, ...day.senders]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, senders]) => ({ date, senders }));
}
