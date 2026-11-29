import { AGE_ADULT, AGE_MAX, AGE_MIN } from './constants.ts';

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
const ISO_DOB_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function toMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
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
  if (refMonth < month || (refMonth === month && referenceDate.getDate() < day)) {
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
    const match = ISO_DOB_RE.exec(input);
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

  const today = toMidnight(referenceDate);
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
