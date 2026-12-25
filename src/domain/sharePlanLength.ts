/**
 * Plan-share length helpers for «Alle geplanten Tage».
 * Pure domain: no React, no storage, no network.
 * Invalid or future «Ab» values are treated as empty and are not used.
 */

import { addShareDays, isShareIsoDate } from './parseShareImport.ts';

export const SHARE_MAX_DATES = 12;
export const SHARE_RANGE_DAYS_MIN = 2;
export const SHARE_RANGE_DAYS_MAX = 7;

export type ShareFromDateReason = 'invalid' | 'future';

export interface ShareFromDateResult {
  readonly ok: boolean;
  readonly value: string | null;
  readonly reason?: ShareFromDateReason;
}

export interface ShareDatePick {
  readonly dates: readonly string[];
  readonly omitted: readonly string[];
}

function diffShareDays(from: string, to: string): number {
  const start = Date.UTC(
    Number(from.slice(0, 4)),
    Number(from.slice(5, 7)) - 1,
    Number(from.slice(8, 10)),
  );
  const end = Date.UTC(
    Number(to.slice(0, 4)),
    Number(to.slice(5, 7)) - 1,
    Number(to.slice(8, 10)),
  );
  return Math.round((end - start) / 86_400_000);
}

/**
 * Empty, invalid, or future values are ignored (treated as no start date).
 * A usable value is a real ISO calendar date on or before `today`.
 */
export function sanitizeShareFromDate(raw: unknown, today: string): ShareFromDateResult {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  const text = String(raw).trim();
  if (text === '') {
    return { ok: true, value: null };
  }
  if (!isShareIsoDate(text)) {
    return { ok: false, reason: 'invalid', value: null };
  }
  if (!isShareIsoDate(today) || diffShareDays(today, text) > 0) {
    return { ok: false, reason: 'future', value: null };
  }
  return { ok: true, value: text };
}

/**
 * Keep up to `cap` dates. Today and later days come first, then the most
 * recent past days when `includePast` is true. `fromDate` applies only with
 * `includePast`; empty, invalid, or future values are treated as no start.
 * `omitted` is the sorted list of planned days that did not fit the cap.
 */
export function pickNearestDates(
  dates: readonly string[],
  today: string,
  cap: number = SHARE_MAX_DATES,
  includePast = false,
  fromDate?: unknown,
): ShareDatePick {
  const limit =
    typeof cap === 'number' && Number.isInteger(cap) && cap >= 0 ? cap : SHARE_MAX_DATES;
  const from = includePast ? sanitizeShareFromDate(fromDate, today).value : null;
  const seen = new Set<string>();
  const future: string[] = [];
  const past: string[] = [];
  for (const date of dates) {
    if (!isShareIsoDate(date) || seen.has(date)) {
      continue;
    }
    seen.add(date);
    const delta = diffShareDays(today, date);
    if (!includePast && delta < 0) {
      continue;
    }
    if (includePast && from && diffShareDays(from, date) < 0) {
      continue;
    }
    if (delta >= 0) {
      future.push(date);
    } else {
      past.push(date);
    }
  }
  future.sort();
  past.sort((left, right) => {
    const byRecent =
      Math.abs(diffShareDays(today, left)) - Math.abs(diffShareDays(today, right));
    if (byRecent !== 0) {
      return byRecent;
    }
    return left < right ? -1 : left > right ? 1 : 0;
  });
  const ranked = includePast ? future.concat(past) : future;
  return {
    dates: ranked.slice(0, limit).sort(),
    omitted: ranked.slice(limit).sort(),
  };
}

/** Consecutive ISO dates from `start` for `count` days. Empty when the start is invalid. */
export function shareRangeDates(start: string, count: number): string[] {
  if (!isShareIsoDate(start) || !Number.isInteger(count) || count < 1) {
    return [];
  }
  const dates: string[] = [];
  for (let index = 0; index < count; index += 1) {
    dates.push(addShareDays(start, index));
  }
  return dates;
}
