import { bmiOf, isValidHeightCm, kgOf } from '../domain/healthPrimitives.ts';
import type { Goal } from '../domain/types.ts';
import { bmiBandOf } from './bmi.ts';
import { BMI_BANDS, type BmiBandId } from './constants.ts';

/**
 * Pure weight-chart geometry (E17f). Hand-drawn SVG only; no chart library.
 * Coordinates are in a fixed viewBox. Labels stay numeric so the UI can format them.
 */

export const WEIGHT_CHART_WIDTH = 320;
export const WEIGHT_CHART_HEIGHT = 250;
export const WEIGHT_CHART_3M_DAYS = 90;

const PLOT_X0 = 44;
const PLOT_X1 = 276;
const PLOT_Y0 = 22;
const PLOT_Y1 = 206;

export const BMI_GUIDE_VALUES = [18.5, 25, 30, 35, 40] as const;

export type WeightChartRangeId = '3m' | 'all';

export interface WeightChartEntry {
  readonly date: string;
  readonly kg: number;
}

export interface WeightChartPoint {
  readonly date: string;
  readonly kg: number;
  readonly daysAgo: number;
  readonly x: number;
  readonly y: number;
}

export interface WeightChartBand {
  readonly id: BmiBandId;
  readonly y: number;
  readonly height: number;
}

export interface WeightChartGuide {
  readonly bmi: number;
  readonly y: number;
}

export interface WeightChartTick {
  readonly kg: number;
  readonly y: number;
}

export interface WeightChartXLabel {
  readonly date: string;
  readonly x: number;
  readonly anchor: 'start' | 'middle' | 'end';
}

export interface WeightChartGeometry {
  readonly width: number;
  readonly height: number;
  readonly plotX0: number;
  readonly plotY0: number;
  readonly plotX1: number;
  readonly plotY1: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly points: readonly WeightChartPoint[];
  readonly yTicks: readonly WeightChartTick[];
  readonly bands: readonly WeightChartBand[];
  readonly guides: readonly WeightChartGuide[];
  readonly target: { readonly kg: number; readonly y: number } | null;
  readonly xLabels: readonly WeightChartXLabel[];
  readonly fromDate: string;
  readonly toDate: string;
  readonly startDate: string;
  readonly currentDate: string;
}

export interface WeightRangeDelta {
  readonly fromDate: string;
  readonly toDate: string;
  readonly fromKg: number;
  readonly toKg: number;
  /** Latest minus earliest in the range. Negative means the weight went down. */
  readonly deltaKg: number;
}

export interface WeightJourneySummary {
  readonly startDate: string;
  readonly startKg: number;
  readonly nowDate: string;
  readonly nowKg: number;
  /** Latest minus start. Negative means the weight went down. */
  readonly deltaKg: number;
}

export type MeasurementDateKind = 'today' | 'latest' | 'dated';

export type WeightRemainKind = 'down' | 'up' | 'keep' | 'at';

export interface WeightRemaining {
  readonly kind: WeightRemainKind;
  readonly kg: number;
}

interface DatedEntry {
  readonly date: string;
  readonly kg: number;
  readonly daysAgo: number;
}

function parseIsoParts(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    return null;
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1 || d > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return { y, m, d };
}

/** Whole local days from `date` until `today`. Negative when `date` is in the future. */
export function daysBefore(today: string, date: string): number | null {
  const a = parseIsoParts(today);
  const b = parseIsoParts(date);
  if (!a || !b) {
    return null;
  }
  const utcA = Date.UTC(a.y, a.m - 1, a.d);
  const utcB = Date.UTC(b.y, b.m - 1, b.d);
  return Math.round((utcA - utcB) / 86_400_000);
}

export function addDaysIso(iso: string, days: number): string | null {
  const parts = parseIsoParts(iso);
  if (!parts) {
    return null;
  }
  const dt = new Date(Date.UTC(parts.y, parts.m - 1, parts.d + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

const Y_LABEL_GAP = 16;

function niceStep(range: number): number {
  const minStep = range / 8;
  const candidates = [0.5, 1, 2, 5, 10, 20, 25, 50];
  for (const step of candidates) {
    if (step + 1e-9 >= minStep) {
      return step;
    }
  }
  return 50;
}

function yOf(kg: number, yMin: number, yMax: number): number {
  const span = yMax - yMin;
  if (span <= 0) {
    return PLOT_Y1;
  }
  return PLOT_Y1 - ((kg - yMin) / span) * (PLOT_Y1 - PLOT_Y0);
}

function xOf(daysAgo: number, spanDays: number): number {
  const span = Math.max(1, spanDays);
  return PLOT_X1 - (daysAgo / span) * (PLOT_X1 - PLOT_X0);
}

function entriesInWindow(
  entries: readonly WeightChartEntry[],
  range: WeightChartRangeId,
  today: string,
): DatedEntry[] {
  const maxDays = range === '3m' ? WEIGHT_CHART_3M_DAYS : Number.POSITIVE_INFINITY;
  const selected: DatedEntry[] = [];
  for (const entry of entries) {
    if (!Number.isFinite(entry.kg) || entry.kg <= 0) {
      continue;
    }
    const ago = daysBefore(today, entry.date);
    if (ago === null || ago < 0 || ago > maxDays) {
      continue;
    }
    selected.push({ date: entry.date, kg: entry.kg, daysAgo: ago });
  }
  selected.sort((a, b) => a.date.localeCompare(b.date));
  return selected;
}

/**
 * Builds the SVG geometry for the selected range.
 * Returns `null` when the range has no points.
 * BMI bands and guides are included only when `heightCm` is a valid height.
 */
export function buildWeightChart(input: {
  readonly entries: readonly WeightChartEntry[];
  readonly range: WeightChartRangeId;
  readonly today: string;
  readonly heightCm?: number;
  readonly targetKg?: number;
}): WeightChartGeometry | null {
  const selected = entriesInWindow(input.entries, input.range, input.today);
  if (selected.length === 0) {
    return null;
  }

  const journey = entriesInWindow(input.entries, 'all', input.today);
  const journeyStart = journey[0];
  if (
    journeyStart &&
    selected[0] !== undefined &&
    selected[0].date !== journeyStart.date
  ) {
    selected.unshift(journeyStart);
  }

  const spanDays =
    input.range === '3m'
      ? Math.max(WEIGHT_CHART_3M_DAYS, selected[0]!.daysAgo)
      : Math.max(1, selected[0]!.daysAgo);

  const heightOk =
    input.heightCm !== undefined && isValidHeightCm(input.heightCm)
      ? input.heightCm
      : null;
  const target =
    input.targetKg !== undefined && Number.isFinite(input.targetKg)
      ? input.targetKg
      : null;

  const samples: number[] = selected.map((point) => point.kg);
  if (target !== null) {
    samples.push(target);
  }
  if (heightOk !== null) {
    const normalTop = kgOf(24.9, heightOk);
    if (normalTop !== null) {
      samples.push(normalTop);
    }
  }
  let yMin = Math.min(...samples) - 1.5;
  let yMax = Math.max(...samples) + 1.5;
  if (!(yMax > yMin)) {
    yMin -= 1;
    yMax += 1;
  }

  const step = niceStep(yMax - yMin);
  const yTicks: WeightChartTick[] = [];
  const firstTick = Math.ceil((yMin - 1e-9) / step) * step;
  for (let value = firstTick; value <= yMax + 1e-6; value += step) {
    const kg = round1(value);
    const y = round1(yOf(kg, yMin, yMax));
    const previous = yTicks[yTicks.length - 1];
    if (previous && Math.abs(previous.y - y) < Y_LABEL_GAP) {
      continue;
    }
    yTicks.push({ kg, y });
  }

  const bands: WeightChartBand[] = [];
  const guides: WeightChartGuide[] = [];
  if (heightOk !== null) {
    for (const band of BMI_BANDS) {
      const kgLo = kgOf(band.minInclusive, heightOk);
      const kgHi =
        band.maxExclusive === Infinity
          ? yMax
          : kgOf(band.maxExclusive, heightOk);
      if (kgLo === null || kgHi === null) {
        continue;
      }
      const top = Math.min(kgHi, yMax);
      const bottom = Math.max(kgLo, yMin);
      if (top <= bottom) {
        continue;
      }
      const y = yOf(top, yMin, yMax);
      const height = yOf(bottom, yMin, yMax) - y;
      if (height <= 0.5) {
        continue;
      }
      bands.push({
        id: band.id,
        y: round1(y),
        height: round1(height),
      });
    }
    for (const bmi of BMI_GUIDE_VALUES) {
      const kg = kgOf(bmi, heightOk);
      if (kg === null || kg < yMin || kg > yMax) {
        continue;
      }
      guides.push({ bmi, y: round1(yOf(kg, yMin, yMax)) });
    }
  }

  const points: WeightChartPoint[] = selected.map((point) => ({
    date: point.date,
    kg: point.kg,
    daysAgo: point.daysAgo,
    x: round1(xOf(point.daysAgo, spanDays)),
    y: round1(yOf(point.kg, yMin, yMax)),
  }));

  const xLabels: WeightChartXLabel[] = [0, 1 / 3, 2 / 3, 1].map((fraction, index) => {
    const daysAgo = Math.round(spanDays * (1 - fraction));
    const date = addDaysIso(input.today, -daysAgo) ?? input.today;
    const anchor: WeightChartXLabel['anchor'] =
      index === 0 ? 'start' : index === 3 ? 'end' : 'middle';
    return {
      date,
      x: round1(PLOT_X0 + fraction * (PLOT_X1 - PLOT_X0)),
      anchor,
    };
  });

  const first = points[0]!;
  const last = points[points.length - 1]!;

  return {
    width: WEIGHT_CHART_WIDTH,
    height: WEIGHT_CHART_HEIGHT,
    plotX0: PLOT_X0,
    plotY0: PLOT_Y0,
    plotX1: PLOT_X1,
    plotY1: PLOT_Y1,
    yMin: round1(yMin),
    yMax: round1(yMax),
    points,
    yTicks,
    bands,
    guides,
    target:
      target !== null && target >= yMin && target <= yMax
        ? { kg: target, y: round1(yOf(target, yMin, yMax)) }
        : null,
    xLabels,
    fromDate: first.date,
    toDate: last.date,
    startDate: first.date,
    currentDate: last.date,
  };
}

/**
 * Change from the journey start (earliest stored day) to the latest day.
 * Independent of the selected chart range.
 */
export function weightJourneySummary(
  entries: readonly WeightChartEntry[],
  today: string,
): WeightJourneySummary | null {
  const selected = entriesInWindow(entries, 'all', today);
  if (selected.length === 0) {
    return null;
  }
  const first = selected[0]!;
  const last = selected[selected.length - 1]!;
  return {
    startDate: first.date,
    startKg: first.kg,
    nowDate: last.date,
    nowKg: last.kg,
    deltaKg: round1(last.kg - first.kg),
  };
}

/**
 * Honest date kind for a measurement or photo.
 * `today` is used only when the stored day is the real current local day.
 * A latest item from an earlier day is `latest`, never `today`.
 */
export function measurementDateKind(
  date: string,
  today: string,
  latestDate: string | null,
): MeasurementDateKind | null {
  const ago = daysBefore(today, date);
  if (ago === null || ago < 0 || daysBefore(today, today) === null) {
    return null;
  }
  if (ago === 0) {
    return 'today';
  }
  if (latestDate !== null && date === latestDate) {
    return 'latest';
  }
  return 'dated';
}

/** Change from the earliest point in the range to the latest. */
export function weightRangeDelta(
  entries: readonly WeightChartEntry[],
  range: WeightChartRangeId,
  today: string,
): WeightRangeDelta | null {
  const selected = entriesInWindow(entries, range, today);
  if (selected.length === 0) {
    return null;
  }
  const first = selected[0]!;
  const last = selected[selected.length - 1]!;
  return {
    fromDate: first.date,
    toDate: last.date,
    fromKg: first.kg,
    toKg: last.kg,
    deltaKg: round1(last.kg - first.kg),
  };
}

/**
 * Kilograms still to move, with goal-dependent direction.
 * `at` means the current weight is already on the target (within 0.05 kg).
 * Gain never reports a downward remainder.
 */
export function remainingToTarget(
  currentKg: number,
  targetKg: number,
  goal: Goal,
): WeightRemaining | null {
  if (!Number.isFinite(currentKg) || !Number.isFinite(targetKg)) {
    return null;
  }
  const diff = round1(targetKg - currentKg);
  if (Math.abs(diff) < 0.05) {
    return { kind: 'at', kg: 0 };
  }
  if (goal === 'gain') {
    return diff > 0
      ? { kind: 'up', kg: diff }
      : { kind: 'at', kg: 0 };
  }
  if (goal === 'lose') {
    return diff < 0
      ? { kind: 'down', kg: round1(-diff) }
      : { kind: 'at', kg: 0 };
  }
  return { kind: 'keep', kg: round1(Math.abs(diff)) };
}

/** BMI band of a weight at a known height, or `null` when the inputs cannot be used. */
export function weightBmiBand(
  weightKg: number,
  heightCm: number,
): BmiBandId | null {
  if (!isValidHeightCm(heightCm) || !Number.isFinite(weightKg) || weightKg <= 0) {
    return null;
  }
  const bmi = bmiOf(weightKg, heightCm);
  if (bmi === null) {
    return null;
  }
  return bmiBandOf(bmi)?.id ?? null;
}
