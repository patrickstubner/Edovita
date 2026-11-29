import { useEffect, useState } from 'react';
import { todayIso } from '../domain/index.ts';

export interface TodayDateState {
  readonly todayDate: Date;
  readonly todayKey: string;
}

function msUntilNextLocalMidnight(now: Date): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    1,
    0,
  );
  return Math.max(1000, nextMidnight.getTime() - now.getTime());
}

/**
 * Tracks the current local calendar day and refreshes automatically at local midnight
 * as well as on window focus / visibility change so age-derived calorie targets and
 * today's meal plan always stay in sync when a new day starts (issue #80).
 */
export function useTodayDate(initialDate?: Date): TodayDateState {
  const [todayDate, setTodayDate] = useState<Date>(
    () => initialDate ?? new Date(),
  );
  const todayKey = todayIso(todayDate);

  useEffect(() => {
    if (initialDate !== undefined) {
      return;
    }

    const syncIfDateChanged = () => {
      const now = new Date();
      setTodayDate((prev) => (todayIso(prev) === todayIso(now) ? prev : now));
    };

    const timer = window.setTimeout(
      syncIfDateChanged,
      msUntilNextLocalMidnight(new Date()),
    );

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncIfDateChanged();
      }
    };

    window.addEventListener('focus', syncIfDateChanged);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', syncIfDateChanged);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [initialDate, todayKey]);

  return { todayDate, todayKey };
}
