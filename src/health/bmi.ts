import {
  BMI_BANDS,
  BMI_UNDERWEIGHT,
  HEIGHT_MAX_CM,
  HEIGHT_MIN_CM,
  TARGET_BMI_FLOOR,
  TARGET_WEIGHT_STEP_KG,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  WEIGHT_MIN_LOSE_KG,
  clampNumber,
  type BmiBand,
  type GoalType,
} from './constants.ts';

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

/**
 * Maps a BMI value to its WHO band (0-18.5, 18.5-25, 25-30, 30-35, 35-40, 40+).
 * Returns `null` for non-finite or negative BMI values.
 */
export function bmiBandOf(bmi: number): BmiBand | null {
  if (!Number.isFinite(bmi) || bmi < 0) {
    return null;
  }
  for (let i = 0; i < BMI_BANDS.length - 1; i += 1) {
    const band = BMI_BANDS[i]!;
    if (bmi < band.maxExclusive) {
      return band;
    }
  }
  return BMI_BANDS[BMI_BANDS.length - 1]!;
}

/** Minimum allowed current weight in kg: 40 kg for `lose`, 25 kg for `gain`/`keep`. */
export function minWeight(goal: GoalType): number {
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
export function isValidWeightKg(
  weightKg: number,
  goal: GoalType = 'keep',
): boolean {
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
