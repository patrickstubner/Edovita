import { isValidIsoTimestamp } from '../domain/healthPrimitives.ts';
import type { Pace, Profile } from '../domain/types.ts';
import type { PaceMode } from './constants.ts';
import { checkBirthDate } from './dob.ts';
import { calcGoalTargets, calcKcalSafe, calcBmr, type GoalTargetsResult } from './energy.ts';
import { evaluateSafetyFlags, type SafetyFlags } from './safety.ts';

/**
 * Resolves a medical-supervision confirmation strictly when BOTH a valid non-future
 * `customKcalConfirmedAt` timestamp AND `customKcalConfirmedAtKcal` are present (L1/I1).
 * Never falls back to the current `customKcal`.
 */
function resolveConfirmedAtKcal(
  profile: Profile,
  referenceDate: Date,
): number | null {
  if (
    profile.customKcalConfirmedAt === undefined ||
    profile.customKcalConfirmedAtKcal === undefined ||
    !isValidIsoTimestamp(profile.customKcalConfirmedAt, referenceDate)
  ) {
    return null;
  }
  return profile.customKcalConfirmedAtKcal;
}

/** Maps storage `Profile.pace` to `src/health` `PaceMode`. */
export function profilePaceToPaceMode(pace: Pace): PaceMode {
  if (pace === 'custom_rate') {
    return 'own';
  }
  if (pace === 'custom_kcal') {
    return 'kcal';
  }
  return 'sus';
}

export type ProfileTargetsErrorCode =
  | 'health.err.incomplete_profile'
  | 'health.err.sex_required'
  | 'health.err.invalid_body_metrics'
  | 'health.err.invalid_goal'
  | 'health.err.invalid_pace_mode'
  | 'health.err.lose_blocked'
  | 'health.err.invalid_custom_kcal';

export type ProfileTargetsResult =
  | Extract<GoalTargetsResult, { readonly ok: true }>
  | { readonly ok: false; readonly error: ProfileTargetsErrorCode };

/**
 * Recomputes calorie, pace, and protein targets on read from a persisted `Profile`.
 * Age is always derived from `profile.birthDate` via `checkBirthDate` (never stored standalone).
 */
export function computeProfileTargets(
  profile: Profile,
  referenceDate: Date = new Date(),
): ProfileTargetsResult {
  if (profile.sexForCalc !== 'm' && profile.sexForCalc !== 'f') {
    return { ok: false, error: 'health.err.sex_required' };
  }
  if (
    profile.birthDate === undefined ||
    profile.heightCm === undefined ||
    profile.currentWeightKg === undefined
  ) {
    return { ok: false, error: 'health.err.incomplete_profile' };
  }
  const dob = checkBirthDate(profile.birthDate, referenceDate);
  if (!dob.ok) {
    return { ok: false, error: 'health.err.invalid_body_metrics' };
  }

  return calcGoalTargets({
    weightKg: profile.currentWeightKg,
    heightCm: profile.heightCm,
    age: dob.age,
    sexForCalc: profile.sexForCalc,
    goal: profile.goal,
    paceMode: profilePaceToPaceMode(profile.pace),
    ownRateKgPerWeek: profile.rateKgPerWeek,
    customKcal: profile.customKcal,
    confirmedAtKcal: resolveConfirmedAtKcal(profile, referenceDate),
    proteinTargetG: profile.proteinTargetG,
  });
}

/**
 * Evaluates safety flags (doctor hints, loseBlocked, kcalBelowSafe) on read from a `Profile`.
 * Returns `null` when required body metrics or a valid birth date are not yet entered.
 */
export function evaluateProfileSafety(
  profile: Profile,
  referenceDate: Date = new Date(),
): SafetyFlags | null {
  if (
    profile.birthDate === undefined ||
    profile.heightCm === undefined ||
    profile.currentWeightKg === undefined
  ) {
    return null;
  }
  const dob = checkBirthDate(profile.birthDate, referenceDate);
  if (!dob.ok) {
    return null;
  }

  let kcalSafe: number | null = null;
  if (profile.sexForCalc === 'm' || profile.sexForCalc === 'f') {
    const bmrRes = calcBmr({
      weightKg: profile.currentWeightKg,
      heightCm: profile.heightCm,
      age: dob.age,
      sexForCalc: profile.sexForCalc,
    });
    if (bmrRes.ok) {
      kcalSafe = calcKcalSafe(bmrRes.bmr, profile.sexForCalc);
    }
  }

  const confirmedAtKcal = resolveConfirmedAtKcal(profile, referenceDate);
  const medicalSupervisionConfirmed =
    confirmedAtKcal !== null &&
    profile.customKcal !== undefined &&
    profile.customKcal >= confirmedAtKcal;

  return evaluateSafetyFlags({
    weightKg: profile.currentWeightKg,
    heightCm: profile.heightCm,
    age: dob.age,
    pregnant: profile.pregnancySelfReport,
    eatingDisorderRisk: profile.eatingDisorderRiskSelfReport,
    customKcal: profile.pace === 'custom_kcal' ? (profile.customKcal ?? null) : null,
    kcalSafe,
    medicalSupervisionConfirmed,
  });
}
