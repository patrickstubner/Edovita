import type { Goal, Profile, SexForCalc } from './types.ts';

/**
 * Pure health bounds and low-level validation primitives shared by `src/domain` and `src/health`
 * (ADR-001 Rule 1 & Rule 3: zero external dependencies, single source of truth).
 */

/** Hard lower bound for custom daily calories (not undercuttable). */
export const KCAL_HARD_FLOOR = 800;
export const KCAL_CUSTOM_MIN = KCAL_HARD_FLOOR;
export const KCAL_CUSTOM_MAX = 4500;
export const KCAL_CUSTOM_STEP = 50;
export const KCAL_ROUND_STEP = 50;

/** Body metric input bounds. */
export const HEIGHT_MIN_CM = 140;
export const HEIGHT_MAX_CM = 210;
export const WEIGHT_MIN_KG = 25;
export const WEIGHT_MIN_LOSE_KG = 40;
export const WEIGHT_MAX_KG = 200;

/** Target weight BMI floor and rounding step. */
export const TARGET_BMI_FLOOR = 18.5;
export const TARGET_WEIGHT_STEP_KG = 0.5;

/** BMI reference thresholds. */
export const BMI_VERY_LOW = 17;
export const BMI_UNDERWEIGHT = 18.5;
export const BMI_NORMAL_MAX = 25;
export const BMI_DOCTOR_HIGH = 35;

/** Pace limits (kg/week). */
export const PACE_RATE_MIN = 0.1;
export const PACE_RATE_STEP = 0.05;
export const PACE_LOSE_MAX = 1.0;
export const PACE_GAIN_MAX = 0.75;

/** Birth date age bounds and minor hint threshold. */
export const AGE_MIN = 13;
export const AGE_MAX = 110;
export const AGE_ADULT = 16;

/** Adjustable daily protein target bounds (grams/day; no medical claim). */
export const PROTEIN_MIN_G = 60;
export const PROTEIN_MAX_G = 200;
export const PROTEIN_DEFAULT_G = 110;
export const PROTEIN_STEP_G = 10;

/** Sensible cap for local daily weight log entries (2 years of daily entries). */
export const WEIGHT_LOG_MAX_ENTRIES = 730;
export const WEIGHT_LOG_MIN_YEAR = 1900;

/** Allowed clock skew when validating medical-supervision confirmation timestamps (5 minutes; I1). */
export const CONFIRMATION_CLOCK_SKEW_MS = 5 * 60 * 1000;

export const DEFAULT_PROFILE_ID = 'primary';

/** Empty/incomplete profile returned when no local profile has been saved yet. */
export const DEFAULT_PROFILE: Readonly<Profile> = {
  id: DEFAULT_PROFILE_ID,
  name: '',
  goal: 'keep',
  pace: 'sustainable',
  proteinTargetG: PROTEIN_DEFAULT_G,
  onboardingComplete: false,
};

export type DobErrorCode = 'dob.err.invalid' | 'dob.err.future' | 'dob.err.range';

export interface BirthDateParts {
  readonly day: string | number;
  readonly month: string | number;
  readonly year: string | number;
}

export type CheckBirthDateResult =
  | {
      readonly ok: true;
      readonly age: number;
      readonly iso: string;
      readonly isMinorHint: boolean;
    }
  | {
      readonly ok: false;
      readonly error: DobErrorCode;
    };

const DAY_OR_MONTH_RE = /^\d{1,2}$/;
const YEAR_RE = /^\d{4}$/;
const ISO_CALENDAR_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isSexForCalc(value: unknown): value is SexForCalc {
  return value === 'm' || value === 'f';
}

/**
 * Computes BMI as `kg / (height_m^2)`.
 * Returns `null` for non-finite or non-positive inputs.
 */
export function bmiOf(weightKg: number, heightCm: number): number | null {
  if (
    !Number.isFinite(weightKg) ||
    !Number.isFinite(heightCm) ||
    weightKg <= 0 ||
    heightCm <= 0
  ) {
    return null;
  }
  const heightM = heightCm / 100;
  return weightKg / (heightM * heightM);
}

/**
 * Inverse BMI formula: weight in kg for a target BMI at a given height in cm.
 * Returns `null` for non-finite, negative BMI, or non-positive height.
 */
export function kgOf(bmi: number, heightCm: number): number | null {
  if (
    !Number.isFinite(bmi) ||
    !Number.isFinite(heightCm) ||
    bmi < 0 ||
    heightCm <= 0
  ) {
    return null;
  }
  const heightM = heightCm / 100;
  return bmi * heightM * heightM;
}

/** Minimum allowed current weight in kg: 40 kg for `lose`, 25 kg for `gain`/`keep`. */
export function minWeight(goal: Goal): number {
  return goal === 'lose' ? WEIGHT_MIN_LOSE_KG : WEIGHT_MIN_KG;
}

/** Returns `true` when height is within the allowed 140-210 cm range. */
export function isValidHeightCm(heightCm: number): boolean {
  return (
    Number.isFinite(heightCm) &&
    heightCm >= HEIGHT_MIN_CM &&
    heightCm <= HEIGHT_MAX_CM
  );
}

/** Returns `true` when weight is within the allowed range (25-200 kg, or 40-200 kg for `lose`). */
export function isValidWeightKg(weightKg: number, goal: Goal = 'keep'): boolean {
  return (
    Number.isFinite(weightKg) &&
    weightKg >= minWeight(goal) &&
    weightKg <= WEIGHT_MAX_KG
  );
}

/**
 * Determines whether the weight-loss goal is blocked.
 * Blocked strictly when BMI < 18.5 or weight < 40 kg (or inputs are invalid).
 * Pregnancy and eating-disorder-risk flags NEVER block losing weight (owner decision #74).
 */
export function isLoseBlocked(weightKg: number, heightCm: number): boolean {
  const bmi = bmiOf(weightKg, heightCm);
  if (bmi === null) {
    return true;
  }
  return bmi < BMI_UNDERWEIGHT || weightKg < WEIGHT_MIN_LOSE_KG;
}

/**
 * Minimum allowed target weight: BMI 18.5 rounded up to the nearest 0.5 kg (`tMin` in prototype).
 * Returns `null` for non-finite or non-positive height.
 */
export function minTargetWeight(heightCm: number): number | null {
  const rawKg = kgOf(TARGET_BMI_FLOOR, heightCm);
  if (rawKg === null) {
    return null;
  }
  return Math.ceil(rawKg / TARGET_WEIGHT_STEP_KG) * TARGET_WEIGHT_STEP_KG;
}

/**
 * Clamps a requested target weight to `[minTargetWeight(heightCm), 200]` kg,
 * rounded to 0.1 kg precision. Returns `null` when inputs are invalid.
 */
export function clampTargetWeight(
  targetWeightKg: number,
  heightCm: number,
): number | null {
  const floorKg = minTargetWeight(heightCm);
  if (floorKg === null || !Number.isFinite(targetWeightKg)) {
    return null;
  }
  const clamped = clampNumber(targetWeightKg, floorKg, WEIGHT_MAX_KG);
  return Math.round(clamped * 10) / 10;
}

/**
 * Pure adjustable daily protein target helper (60-200 g, default 110 g, step 10 g; no medical claim).
 */
export function normalizeProteinTarget(grams?: number): number {
  if (grams === undefined || !Number.isFinite(grams)) {
    return PROTEIN_DEFAULT_G;
  }
  const stepped = Math.round(grams / PROTEIN_STEP_G) * PROTEIN_STEP_G;
  return clampNumber(stepped, PROTEIN_MIN_G, PROTEIN_MAX_G);
}

function toLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Formats a local `Date` as `YYYY-MM-DD`. */
export function todayLocalIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Derives full years of age from a calendar birth date relative to `referenceDate`.
 * Age is always derived from birth date and never stored as the primary input.
 */
export function ageFromBirthDate(
  year: number,
  month: number,
  day: number,
  referenceDate: Date = new Date(),
): number {
  let age = referenceDate.getFullYear() - year;
  const refMonth = referenceDate.getMonth() + 1;
  if (
    refMonth < month ||
    (refMonth === month && referenceDate.getDate() < day)
  ) {
    age -= 1;
  }
  return age;
}

/**
 * Validates a birth date (`{ day, month, year }` or `'YYYY-MM-DD'`), rejects invalid
 * calendar dates, future dates, and ages outside 13-110, and flags `isMinorHint` for age < 16.
 * Error results return fixed codes only and never echo raw input.
 */
export function checkBirthDate(
  input: BirthDateParts | string,
  referenceDate: Date = new Date(),
): CheckBirthDateResult {
  let dayStr: string;
  let monthStr: string;
  let yearStr: string;

  if (typeof input === 'string') {
    const match = ISO_CALENDAR_DATE_RE.exec(input);
    if (!match) {
      return { ok: false, error: 'dob.err.invalid' };
    }
    yearStr = match[1]!;
    monthStr = match[2]!;
    dayStr = match[3]!;
  } else {
    dayStr = String(input.day);
    monthStr = String(input.month);
    yearStr = String(input.year);
  }

  if (
    !DAY_OR_MONTH_RE.test(dayStr) ||
    !DAY_OR_MONTH_RE.test(monthStr) ||
    !YEAR_RE.test(yearStr)
  ) {
    return { ok: false, error: 'dob.err.invalid' };
  }

  const day = Number(dayStr);
  const month = Number(monthStr);
  const year = Number(yearStr);

  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return { ok: false, error: 'dob.err.invalid' };
  }

  const today = toLocalMidnight(referenceDate);
  if (parsed > today) {
    return { ok: false, error: 'dob.err.future' };
  }

  const age = ageFromBirthDate(year, month, day, today);
  if (age < AGE_MIN || age > AGE_MAX) {
    return { ok: false, error: 'dob.err.range' };
  }

  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    ok: true,
    age,
    iso,
    isMinorHint: age < AGE_ADULT,
  };
}

/**
 * Validates a strict ISO-8601 timestamp (used for `customKcalConfirmedAt`) and rejects
 * future timestamps beyond `CONFIRMATION_CLOCK_SKEW_MS` (5 minutes; I1).
 */
export function isValidIsoTimestamp(
  raw: unknown,
  now: Date = new Date(),
): raw is string {
  if (typeof raw !== 'string' || raw.length > 40) {
    return false;
  }
  const match = ISO_TIMESTAMP_RE.exec(raw);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const cal = new Date(year, month - 1, day);
  if (
    cal.getFullYear() !== year ||
    cal.getMonth() !== month - 1 ||
    cal.getDate() !== day
  ) {
    return false;
  }
  const parsedMs = Date.parse(raw);
  return (
    Number.isFinite(parsedMs) &&
    parsedMs <= now.getTime() + CONFIRMATION_CLOCK_SKEW_MS
  );
}

/**
 * Validates a local calendar date (`YYYY-MM-DD`) for a weight journal entry:
 * valid calendar date, year >= 1900, and not in the future relative to `now`.
 */
export function isValidWeightLogDate(
  raw: unknown,
  now: Date = new Date(),
): raw is string {
  if (typeof raw !== 'string') {
    return false;
  }
  const match = ISO_CALENDAR_DATE_RE.exec(raw);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < WEIGHT_LOG_MIN_YEAR) {
    return false;
  }
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return false;
  }
  return raw <= todayLocalIso(now);
}

/**
 * Returns `true` only when a profile has all required fields for calorie math:
 * valid `birthDate` (13-110), required `sexForCalc` (`'m' | 'f'`), valid `heightCm` (140-210),
 * valid `currentWeightKg`, not a blocked `lose` goal, and `customKcal` present when `pace === 'custom_kcal'`.
 */
export function isProfileComplete(
  profile: Profile,
  now: Date = new Date(),
): boolean {
  if (
    profile.birthDate === undefined ||
    !checkBirthDate(profile.birthDate, now).ok
  ) {
    return false;
  }
  if (!isSexForCalc(profile.sexForCalc)) {
    return false;
  }
  if (
    profile.heightCm === undefined ||
    !isValidHeightCm(profile.heightCm)
  ) {
    return false;
  }
  if (
    profile.currentWeightKg === undefined ||
    !isValidWeightKg(profile.currentWeightKg, profile.goal)
  ) {
    return false;
  }
  if (
    profile.goal === 'lose' &&
    isLoseBlocked(profile.currentWeightKg, profile.heightCm)
  ) {
    return false;
  }
  if (
    profile.pace === 'custom_kcal' &&
    (profile.customKcal === undefined ||
      !Number.isFinite(profile.customKcal) ||
      profile.customKcal < KCAL_HARD_FLOOR ||
      profile.customKcal > KCAL_CUSTOM_MAX)
  ) {
    return false;
  }
  return true;
}
