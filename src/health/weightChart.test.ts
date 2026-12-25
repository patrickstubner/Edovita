import { describe, expect, it } from '@rstest/core';
import {
  addDaysIso,
  buildWeightChart,
  daysBefore,
  measurementDateKind,
  remainingToTarget,
  weightJourneySummary,
  weightRangeDelta,
} from './weightChart.ts';

const TODAY = '2026-11-29';

describe('E17f weight chart geometry', () => {
  it('keeps a heavier point higher on the chart and draws the target inside the 3 month window', () => {
    const older = addDaysIso(TODAY, -10);
    const mid = addDaysIso(TODAY, -5);
    expect(older).toBeTruthy();
    expect(mid).toBeTruthy();
    const geometry = buildWeightChart({
      entries: [
        { date: older!, kg: 80 },
        { date: mid!, kg: 79 },
        { date: TODAY, kg: 78 },
      ],
      range: '3m',
      today: TODAY,
      heightCm: 180,
      targetKg: 75,
    });
    expect(geometry).not.toBeNull();
    const points = geometry!.points;
    expect(points).toHaveLength(3);
    expect(points[0]!.y).toBeLessThan(points[2]!.y);
    expect(points[0]!.x).toBeLessThan(points[2]!.x);
    expect(geometry!.target).not.toBeNull();
    expect(geometry!.guides.some((guide) => guide.bmi === 25)).toBe(true);
    expect(geometry!.bands.length).toBeGreaterThan(0);
    const delta = weightRangeDelta(
      [
        { date: older!, kg: 80 },
        { date: TODAY, kg: 78 },
      ],
      '3m',
      TODAY,
    );
    expect(delta?.deltaKg).toBe(-2);
  });

  it('drops points older than 3 months from that range and keeps them in all', () => {
    const old = addDaysIso(TODAY, -120);
    expect(daysBefore(TODAY, old!)).toBe(120);
    const entries = [
      { date: old!, kg: 90 },
      { date: TODAY, kg: 80 },
    ];
    const three = buildWeightChart({
      entries,
      range: '3m',
      today: TODAY,
      heightCm: 170,
    });
    const all = buildWeightChart({
      entries,
      range: 'all',
      today: TODAY,
      heightCm: 170,
    });
    expect(three?.points.map((point) => point.date)).toEqual([old, TODAY]);
    expect(three?.startDate).toBe(old);
    expect(three?.currentDate).toBe(TODAY);
    expect(all?.points.map((point) => point.date)).toEqual([old, TODAY]);
  });

  it('counts the change from the journey start, not from the selected 3 month window', () => {
    const start = addDaysIso(TODAY, -120);
    const midWindow = addDaysIso(TODAY, -100);
    const recent = addDaysIso(TODAY, -10);
    const entries = [
      { date: start!, kg: 90 },
      { date: midWindow!, kg: 86 },
      { date: recent!, kg: 82 },
      { date: TODAY, kg: 80 },
    ];
    const three = buildWeightChart({
      entries,
      range: '3m',
      today: TODAY,
      heightCm: 170,
    });
    expect(three?.points.map((point) => point.date)).toEqual([
      start,
      recent,
      TODAY,
    ]);
    expect(weightRangeDelta(entries, '3m', TODAY)?.deltaKg).toBe(-2);
    expect(weightJourneySummary(entries, TODAY)).toEqual({
      startDate: start,
      startKg: 90,
      nowDate: TODAY,
      nowKg: 80,
      deltaKg: -10,
    });
    expect(weightJourneySummary([], TODAY)).toBeNull();
    expect(
      weightJourneySummary([{ date: 'not-a-date', kg: 80 }], TODAY),
    ).toBeNull();
  });

  it('labels today only for the real current day and never calls an older latest item today', () => {
    const yesterday = addDaysIso(TODAY, -1);
    expect(measurementDateKind(TODAY, TODAY, TODAY)).toBe('today');
    expect(measurementDateKind(yesterday!, TODAY, yesterday!)).toBe('latest');
    expect(measurementDateKind(yesterday!, TODAY, TODAY)).toBe('dated');
    expect(measurementDateKind('2026-13-01', TODAY, TODAY)).toBeNull();
    expect(measurementDateKind(TODAY, 'bad', TODAY)).toBeNull();
    const tomorrow = addDaysIso(TODAY, 1);
    expect(measurementDateKind(tomorrow!, TODAY, TODAY)).toBeNull();
  });

  it('uses goal-dependent remaining kilograms and never a downward remainder for gain', () => {
    expect(remainingToTarget(80, 74, 'lose')).toEqual({ kind: 'down', kg: 6 });
    expect(remainingToTarget(60, 66, 'gain')).toEqual({ kind: 'up', kg: 6 });
    expect(remainingToTarget(70, 66, 'gain')).toEqual({ kind: 'at', kg: 0 });
    expect(remainingToTarget(72, 70, 'keep')).toEqual({ kind: 'keep', kg: 2 });
    expect(remainingToTarget(70, 70, 'keep')).toEqual({ kind: 'at', kg: 0 });
    expect(remainingToTarget(Number.NaN, 70, 'lose')).toBeNull();
  });

  it('keeps y-axis labels from stacking on a wide range', () => {
    const geometry = buildWeightChart({
      entries: [
        { date: '2020-01-01', kg: 40 },
        { date: '2026-11-29', kg: 140 },
      ],
      range: 'all',
      today: '2026-11-29',
      heightCm: 180,
      targetKg: 70,
    });
    expect(geometry).not.toBeNull();
    const ticks = geometry!.yTicks;
    expect(ticks.length).toBeGreaterThan(1);
    for (let i = 1; i < ticks.length; i += 1) {
      expect(Math.abs(ticks[i]!.y - ticks[i - 1]!.y)).toBeGreaterThanOrEqual(16);
    }
  });

  it('returns null when the range has no points', () => {
    expect(
      buildWeightChart({ entries: [], range: '3m', today: TODAY }),
    ).toBeNull();
    expect(weightRangeDelta([], 'all', TODAY)).toBeNull();
  });
});
