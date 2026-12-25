import { describe, expect, it } from '@rstest/core';
import { addShareDays } from './parseShareImport.ts';
import {
  SHARE_MAX_DATES,
  pickNearestDates,
  sanitizeShareFromDate,
} from './sharePlanLength.ts';

describe('sanitizeShareFromDate', () => {
  const today = '2026-12-07';

  it('treats empty values as no start date and rejects invalid or future dates', () => {
    expect(sanitizeShareFromDate('', today)).toEqual({ ok: true, value: null });
    expect(sanitizeShareFromDate('   ', today)).toEqual({ ok: true, value: null });
    expect(sanitizeShareFromDate(null, today)).toEqual({ ok: true, value: null });
    expect(sanitizeShareFromDate('2026-02-30', today)).toEqual({
      ok: false,
      reason: 'invalid',
      value: null,
    });
    expect(sanitizeShareFromDate('not-a-date', today).ok).toBe(false);
    expect(sanitizeShareFromDate('2026-12-08', today)).toEqual({
      ok: false,
      reason: 'future',
      value: null,
    });
    expect(sanitizeShareFromDate(today, today)).toEqual({ ok: true, value: today });
    expect(sanitizeShareFromDate('2026-12-01', today)).toEqual({
      ok: true,
      value: '2026-12-01',
    });
  });
});

describe('pickNearestDates', () => {
  const today = '2026-12-07';
  const future = Array.from({ length: 5 }, (_, index) => addShareDays(today, index));
  const past = Array.from({ length: 10 }, (_, index) => addShareDays(today, -(index + 1)));
  const all = future.concat(past);

  it('fills today and future first, then the most recent past days', () => {
    expect(SHARE_MAX_DATES).toBe(12);
    expect(pickNearestDates([], today, 12, false)).toEqual({ dates: [], omitted: [] });

    const manyFuture = Array.from({ length: 15 }, (_, index) => addShareDays(today, index));
    const onlyFuture = pickNearestDates(all.concat(manyFuture), today, 12, false);
    expect(onlyFuture.dates).toEqual(manyFuture.slice(0, 12));
    expect(onlyFuture.omitted.length).toBeGreaterThan(0);
    expect(onlyFuture.dates.every((date) => date >= today)).toBe(true);

    const withPast = pickNearestDates(manyFuture.concat(past), today, 12, true);
    expect(withPast.dates).toEqual(manyFuture.slice(0, 12));
    expect(withPast.omitted).toEqual(manyFuture.slice(12).concat(past).sort());

    const fewFuture = [today, addShareDays(today, 1), addShareDays(today, 2)];
    const mixed = pickNearestDates(fewFuture.concat(past), today, 12, true);
    expect(mixed.dates).toEqual(past.slice(0, 9).sort().concat(fewFuture).sort());
    expect(mixed.omitted).toEqual(past.slice(9).sort());
  });

  it('applies a valid from-date and ignores empty, invalid, or future values', () => {
    const noFrom = pickNearestDates(all, today, 12, true);
    expect(pickNearestDates(all, today, 12, true, '')).toEqual(noFrom);
    expect(pickNearestDates(all, today, 12, true, 'nope')).toEqual(noFrom);
    expect(pickNearestDates(all, today, 12, true, '2026-12-08')).toEqual(noFrom);

    const from1 = pickNearestDates(all, today, 12, true, '2026-12-01');
    expect(from1.dates.every((date) => date >= '2026-12-01')).toBe(true);
    expect(from1.dates).not.toContain('2026-11-30');
    expect(pickNearestDates(all, today, 12, false, '2026-12-01').dates).toEqual(future);
  });

  it('names omitted days as a sorted list rather than a count', () => {
    const manyFuture = Array.from({ length: 15 }, (_, index) => addShareDays(today, index));
    const capped = pickNearestDates(manyFuture.concat(past), today, 12, true, '');
    expect(capped.omitted).toEqual([...capped.omitted].sort());
    expect(capped.omitted.length).toBe(manyFuture.length + past.length - 12);
    expect(capped.omitted[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
