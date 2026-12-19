/**
 * View-only shared plan days derived from the device receive log.
 * Pure domain: no storage, no React. Take-over stays a separate action.
 */

import {
  isPlanSlot,
  isValidIsoDate,
  planDateBounds,
} from './plan.ts';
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
    if (entry.kind !== 'day' && entry.kind !== 'week') {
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
