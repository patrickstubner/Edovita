import {
  isLoseBlocked,
  isValidHeightCm,
  isValidWeightKg,
  minTargetWeight,
} from './bmi.ts';
import {
  AGE_MAX,
  AGE_MIN,
  KCAL_CUSTOM_MAX,
  KCAL_CUSTOM_STEP,
  KCAL_FLOOR_FEMALE,
  KCAL_FLOOR_MALE,
  KCAL_HARD_FLOOR,
  KCAL_PER_KG_WEEK,
  KCAL_ROUND_STEP,
  PACE_GAIN_BAD,
  PACE_GAIN_MAX,
  PACE_GAIN_SUS_DEFAULT,
  PACE_GAIN_WARN,
  PACE_LOSE_FLAG_CAP,
  PACE_LOSE_MAX,
  PACE_LOSE_SUS_MAX,
  PACE_LOSE_SUS_MIN,
  PACE_LOSE_SUS_RATIO,
  PACE_LOSE_WARN,
  PACE_LOSE_WEIGHT_RATIO,
  PACE_RATE_MIN,
  PACE_RATE_STEP,
  PAL_FIXED,
  PROTEIN_DEFAULT_G,
  PROTEIN_MAX_G,
  PROTEIN_MIN_G,
  PROTEIN_STEP_G,
  clampNumber,
  isGoalType,
  isPaceMode,
  isSexForCalc,
  type GoalType,
  type PaceMode,
  type SexForCalcInput,
} from './constants.ts';

export type HealthCalcErrorCode =
  | 'health.err.sex_required'
  | 'health.err.invalid_body_metrics'
  | 'health.err.invalid_goal'
  | 'health.err.invalid_pace_mode'
  | 'health.err.lose_blocked'
  | 'health.err.invalid_custom_kcal';

export type PaceVerdict = 'ok' | 'warn' | 'bad';

export interface BodyMetricsInput {
  readonly weightKg: number;
  readonly heightCm: number;
  readonly age: number;
  readonly sexForCalc: SexForCalcInput;
}

export type BmrResult =
  | { readonly ok: true; readonly bmr: number }
  | {
      readonly ok: false;
      readonly error:
        | 'health.err.sex_required'
        | 'health.err.invalid_body_metrics';
    };

export type MaintenanceResult =
  | {
      readonly ok: true;
      readonly bmr: number;
      readonly pal: typeof PAL_FIXED;
      readonly maintenanceRaw: number;
      readonly maintenanceRounded: number;
    }
  | {
      readonly ok: false;
      readonly error:
        | 'health.err.sex_required'
        | 'health.err.invalid_body_metrics';
    };

export interface CustomKcalInput {
  readonly requestedKcal: number;
  readonly maintenanceRaw: number;
  readonly kcalSafe: number;
  readonly confirmedAtKcal?: number | null;
}

export interface CustomKcalResult {
  readonly requested: number;
  readonly clamped: number;
  readonly effective: number;
  readonly maxAllowed: number;
  readonly belowSafe: boolean;
  readonly confirmed: boolean;
  readonly awaitingMedicalConfirmation: boolean;
  readonly surplusCapped: boolean;
  readonly atHardFloor: boolean;
  readonly signedKcalRate: number;
}

export interface PaceEvaluation {
  readonly mode: PaceMode;
  readonly wantedRate: number;
  readonly effectiveRate: number;
  readonly limited: boolean;
  readonly exceedsSafeLoseCap: boolean;
  readonly exceedsMaxCap: boolean;
  readonly verdict: PaceVerdict | null;
}

export interface GoalTargetsInput extends BodyMetricsInput {
  readonly goal: GoalType;
  readonly paceMode: PaceMode;
  /** User-chosen kg/week rate when `paceMode === 'own'`. */
  readonly ownRateKgPerWeek?: number;
  /** User-chosen daily kcal when `paceMode === 'kcal'`. */
  readonly customKcal?: number;
  /** Lowest kcal level previously confirmed under medical supervision. */
  readonly confirmedAtKcal?: number | null;
  /** Optional daily protein target override (grams/day, 60-200 step 10). */
  readonly proteinTargetG?: number;
}

export type GoalTargetsResult =
  | {
      readonly ok: true;
      readonly bmr: number;
      readonly pal: typeof PAL_FIXED;
      readonly maintenanceRaw: number;
      readonly maintenanceRounded: number;
      readonly kcalFloor: number;
      readonly kcalSafe: number;
      readonly kcalHardFloor: typeof KCAL_HARD_FLOOR;
      readonly customKcalMax: number;
      readonly goalKcal: number;
      readonly pace: PaceEvaluation;
      readonly customKcal: CustomKcalResult | null;
      readonly proteinTargetG: number;
      readonly minTargetWeightKg: number;
    }
  | {
      readonly ok: false;
      readonly error: HealthCalcErrorCode;
    };

/** Daily calorie safety floor: 1,500 kcal (`m`) / 1,200 kcal (`f`), or `null` when sex is missing/`'na'`. */
export function kcalFloor(sexForCalc: SexForCalcInput): number | null {
  if (!isSexForCalc(sexForCalc)) {
    return null;
  }
  return sexForCalc === 'm' ? KCAL_FLOOR_MALE : KCAL_FLOOR_FEMALE;
}

/**
 * Mifflin-St Jeor BMR: `10 * kg + 6.25 * cm - 5 * age + (m ? 5 : -161)`.
 * Requires `sexForCalc` of `'m'` or `'f'` (owner decision #74); missing or `'na'` returns an error.
 */
export function calcBmr(input: BodyMetricsInput): BmrResult {
  if (!isSexForCalc(input.sexForCalc)) {
    return { ok: false, error: 'health.err.sex_required' };
  }
  if (
    !isValidHeightCm(input.heightCm) ||
    !isValidWeightKg(input.weightKg, 'keep') ||
    !Number.isInteger(input.age) ||
    input.age < AGE_MIN ||
    input.age > AGE_MAX
  ) {
    return { ok: false, error: 'health.err.invalid_body_metrics' };
  }
  const sexOffset = input.sexForCalc === 'm' ? 5 : -161;
  const bmr = 10 * input.weightKg + 6.25 * input.heightCm - 5 * input.age + sexOffset;
  return { ok: true, bmr };
}

/**
 * Maintenance calories (`kcalNeed`): BMR * fixed PAL 1.4 ("light activity", owner decision #74).
 * Rounded display value snaps to 50 kcal steps.
 */
export function calcMaintenanceKcal(input: BodyMetricsInput): MaintenanceResult {
  const bmrResult = calcBmr(input);
  if (!bmrResult.ok) {
    return bmrResult;
  }
  const maintenanceRaw = bmrResult.bmr * PAL_FIXED;
  const maintenanceRounded = Math.round(maintenanceRaw / KCAL_ROUND_STEP) * KCAL_ROUND_STEP;
  return {
    ok: true,
    bmr: bmrResult.bmr,
    pal: PAL_FIXED,
    maintenanceRaw,
    maintenanceRounded,
  };
}

/**
 * Minimum daily calories without medical supervision confirmation (`kcalSafe` in prototype):
 * `max(kcalFloor, ceil(bmr / 50) * 50)`.
 */
export function calcKcalSafe(
  bmr: number,
  sexForCalc: SexForCalcInput,
): number | null {
  const floor = kcalFloor(sexForCalc);
  if (floor === null || !Number.isFinite(bmr) || bmr <= 0) {
    return null;
  }
  return Math.max(floor, Math.ceil(bmr / KCAL_ROUND_STEP) * KCAL_ROUND_STEP);
}

/**
 * Sustainable weekly weight change rate (kg/week, `susRate` in prototype):
 * `keep` -> 0; `gain` -> 0.25; `lose` -> `clamp(round(weight * 0.005 to 0.05), 0.25, 0.5)`.
 */
export function calcSustainableRate(goal: GoalType, weightKg: number): number {
  if (goal === 'keep') {
    return 0;
  }
  if (goal === 'gain') {
    return PACE_GAIN_SUS_DEFAULT;
  }
  const stepped =
    Math.round((weightKg * PACE_LOSE_SUS_RATIO) / PACE_RATE_STEP) * PACE_RATE_STEP;
  const clamped = clampNumber(stepped, PACE_LOSE_SUS_MIN, PACE_LOSE_SUS_MAX);
  return Math.round(clamped * 100) / 100;
}

/** Upper bound for non-flagged lose pace: `min(0.75, 1% of body weight)` kg/week. */
export function calcLoseSafePaceCap(weightKg: number): number {
  return Math.min(PACE_LOSE_FLAG_CAP, weightKg * PACE_LOSE_WEIGHT_RATIO);
}

/**
 * Maximum allowed custom daily kcal so surplus never exceeds the 0.75 kg/week gain cap
 * and stays within the 800-4,500 kcal range (50 kcal step).
 */
export function calcCustomKcalMax(maintenanceRaw: number): number {
  const gainCapKcal =
    Math.floor(
      (maintenanceRaw + PACE_GAIN_MAX * KCAL_PER_KG_WEEK) / KCAL_CUSTOM_STEP,
    ) * KCAL_CUSTOM_STEP;
  return clampNumber(gainCapKcal, KCAL_HARD_FLOOR, KCAL_CUSTOM_MAX);
}

/**
 * Evaluates a user-chosen custom daily kcal target:
 * - Hard floor 800 kcal (not undercuttable), step 50, upper bound capped by gain cap & 4,500 kcal.
 * - Below `kcalSafe`, effective kcal stays at `kcalSafe` until explicitly confirmed at or below
 *   the requested value (`confirmedAtKcal`).
 */
export function evaluateCustomKcal(input: CustomKcalInput): CustomKcalResult {
  const snapped =
    Math.round(input.requestedKcal / KCAL_CUSTOM_STEP) * KCAL_CUSTOM_STEP;
  const maxAllowed = calcCustomKcalMax(input.maintenanceRaw);
  const surplusCapped = snapped > maxAllowed;
  const clamped = clampNumber(snapped, KCAL_HARD_FLOOR, maxAllowed);
  const belowSafe = clamped < input.kcalSafe;
  const confirmed =
    input.confirmedAtKcal !== null &&
    input.confirmedAtKcal !== undefined &&
    Number.isFinite(input.confirmedAtKcal) &&
    clamped >= input.confirmedAtKcal;
  const awaitingMedicalConfirmation = belowSafe && !confirmed;
  const effective = awaitingMedicalConfirmation ? input.kcalSafe : clamped;
  const signedKcalRate =
    Math.round(((effective - input.maintenanceRaw) / KCAL_PER_KG_WEEK) * 100) / 100;

  return {
    requested: snapped,
    clamped,
    effective,
    maxAllowed,
    belowSafe,
    confirmed,
    awaitingMedicalConfirmation,
    surplusCapped,
    atHardFloor: clamped <= KCAL_HARD_FLOOR,
    signedKcalRate,
  };
}

/** Evaluates pace verdict (`ok` | `warn` | `bad`) matching prototype `verdict()`. */
export function evaluatePaceVerdict(
  goal: GoalType,
  wantedRate: number,
  weightKg: number,
): PaceVerdict | null {
  if (goal === 'keep') {
    return null;
  }
  if (goal === 'lose') {
    if (wantedRate > calcLoseSafePaceCap(weightKg)) {
      return 'bad';
    }
    if (wantedRate > PACE_LOSE_WARN) {
      return 'warn';
    }
    return 'ok';
  }
  if (wantedRate > PACE_GAIN_BAD) {
    return 'bad';
  }
  if (wantedRate > PACE_GAIN_WARN) {
    return 'warn';
  }
  return 'ok';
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

/**
 * Full target calculation for E17a: BMR, PAL 1.4 maintenance, safety floors, pace caps,
 * `kcalSafe` confirmation gating, custom surplus cap, protein target, and target weight floor.
 * Never emits a calorie target if `sexForCalc` is missing/`'na'` or if `lose` is blocked.
 */
export function calcGoalTargets(input: GoalTargetsInput): GoalTargetsResult {
  if (!isGoalType(input.goal)) {
    return { ok: false, error: 'health.err.invalid_goal' };
  }
  if (!isPaceMode(input.paceMode)) {
    return { ok: false, error: 'health.err.invalid_pace_mode' };
  }

  const maintenance = calcMaintenanceKcal(input);
  if (!maintenance.ok) {
    return maintenance;
  }

  if (input.goal === 'lose' && isLoseBlocked(input.weightKg, input.heightCm)) {
    return { ok: false, error: 'health.err.lose_blocked' };
  }

  const floor = kcalFloor(input.sexForCalc)!;
  const safeKcal = calcKcalSafe(maintenance.bmr, input.sexForCalc)!;
  const customKcalMax = calcCustomKcalMax(maintenance.maintenanceRaw);
  const minTargetKg = minTargetWeight(input.heightCm)!;
  const proteinTargetG = normalizeProteinTarget(input.proteinTargetG);

  // Prototype `pmodeOk()`: `keep` cannot use `'own'` kg/week rate, falls back to `'sus'`
  const effectiveMode: PaceMode =
    input.goal === 'keep' && input.paceMode === 'own' ? 'sus' : input.paceMode;

  if (effectiveMode === 'kcal') {
    if (
      input.customKcal === undefined ||
      !Number.isFinite(input.customKcal)
    ) {
      return { ok: false, error: 'health.err.invalid_custom_kcal' };
    }
    const custom = evaluateCustomKcal({
      requestedKcal: input.customKcal,
      maintenanceRaw: maintenance.maintenanceRaw,
      kcalSafe: safeKcal,
      confirmedAtKcal: input.confirmedAtKcal,
    });
    const wantedRate =
      input.goal === 'lose'
        ? Math.max(0, -custom.signedKcalRate)
        : input.goal === 'gain'
          ? Math.max(0, custom.signedKcalRate)
          : 0;
    const roundedRate = Math.round(wantedRate * 100) / 100;
    return {
      ok: true,
      bmr: maintenance.bmr,
      pal: maintenance.pal,
      maintenanceRaw: maintenance.maintenanceRaw,
      maintenanceRounded: maintenance.maintenanceRounded,
      kcalFloor: floor,
      kcalSafe: safeKcal,
      kcalHardFloor: KCAL_HARD_FLOOR,
      customKcalMax,
      goalKcal: custom.effective,
      pace: {
        mode: 'kcal',
        wantedRate: roundedRate,
        effectiveRate: roundedRate,
        limited: false,
        exceedsSafeLoseCap:
          input.goal === 'lose' && roundedRate > calcLoseSafePaceCap(input.weightKg),
        exceedsMaxCap:
          (input.goal === 'lose' && roundedRate > PACE_LOSE_MAX) ||
          custom.surplusCapped,
        verdict: evaluatePaceVerdict(input.goal, roundedRate, input.weightKg),
      },
      customKcal: custom,
      proteinTargetG,
      minTargetWeightKg: minTargetKg,
    };
  }

  let wantedRate: number;
  let exceedsMaxCap = false;

  if (input.goal === 'keep') {
    wantedRate = 0;
  } else if (effectiveMode === 'sus') {
    wantedRate = calcSustainableRate(input.goal, input.weightKg);
  } else {
    const cap = input.goal === 'gain' ? PACE_GAIN_MAX : PACE_LOSE_MAX;
    const rawRate =
      input.ownRateKgPerWeek !== undefined &&
      Number.isFinite(input.ownRateKgPerWeek)
        ? input.ownRateKgPerWeek
        : calcSustainableRate(input.goal, input.weightKg);
    exceedsMaxCap = rawRate > cap;
    const stepped = Math.round(rawRate / PACE_RATE_STEP) * PACE_RATE_STEP;
    wantedRate = Math.round(clampNumber(stepped, PACE_RATE_MIN, cap) * 100) / 100;
  }

  let effectiveRate = wantedRate;
  if (input.goal === 'lose') {
    const maxFloorRate = Math.max(
      0,
      Math.floor(
        Math.round(((maintenance.maintenanceRaw - floor) / KCAL_PER_KG_WEEK) * 1000) /
          1000 /
          PACE_RATE_STEP,
      ) * PACE_RATE_STEP,
    );
    effectiveRate = Math.min(wantedRate, maxFloorRate);
  }
  effectiveRate = Math.round(effectiveRate * 100) / 100;

  const limited = effectiveRate < wantedRate - 1e-9;
  const kcalAdjustment =
    input.goal === 'lose'
      ? -effectiveRate * KCAL_PER_KG_WEEK
      : input.goal === 'gain'
        ? effectiveRate * KCAL_PER_KG_WEEK
        : 0;
  const goalKcal = Math.max(
    floor,
    Math.round((maintenance.maintenanceRaw + kcalAdjustment) / KCAL_ROUND_STEP) *
      KCAL_ROUND_STEP,
  );

  return {
    ok: true,
    bmr: maintenance.bmr,
    pal: maintenance.pal,
    maintenanceRaw: maintenance.maintenanceRaw,
    maintenanceRounded: maintenance.maintenanceRounded,
    kcalFloor: floor,
    kcalSafe: safeKcal,
    kcalHardFloor: KCAL_HARD_FLOOR,
    customKcalMax,
    goalKcal,
    pace: {
      mode: effectiveMode,
      wantedRate,
      effectiveRate,
      limited,
      exceedsSafeLoseCap:
        input.goal === 'lose' && wantedRate > calcLoseSafePaceCap(input.weightKg),
      exceedsMaxCap,
      verdict: evaluatePaceVerdict(input.goal, wantedRate, input.weightKg),
    },
    customKcal: null,
    proteinTargetG,
    minTargetWeightKg: minTargetKg,
  };
}
