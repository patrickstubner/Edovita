/**
 * Pure health safety constants, types, and allow-list guards (E17a, ADR-001, ADR-004).
 * Values are ported directly from `prototype/app.js`, Handoff section 3,
 * decision-log (6.11.2026), and owner decisions recorded on issue #74.
 */

import {
  AGE_ADULT,
  AGE_MAX,
  AGE_MIN,
  BMI_DOCTOR_HIGH,
  BMI_NORMAL_MAX,
  BMI_UNDERWEIGHT,
  BMI_VERY_LOW,
  HEIGHT_MAX_CM,
  HEIGHT_MIN_CM,
  KCAL_CUSTOM_MAX,
  KCAL_CUSTOM_MIN,
  KCAL_CUSTOM_STEP,
  KCAL_HARD_FLOOR,
  KCAL_ROUND_STEP,
  PACE_GAIN_MAX,
  PACE_LOSE_MAX,
  PACE_RATE_MIN,
  PACE_RATE_STEP,
  PROTEIN_DEFAULT_G,
  PROTEIN_MAX_G,
  PROTEIN_MIN_G,
  PROTEIN_STEP_G,
  TARGET_BMI_FLOOR,
  TARGET_WEIGHT_STEP_KG,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  WEIGHT_MIN_LOSE_KG,
  clampNumber,
  isSexForCalc,
} from '../domain/healthPrimitives.ts';
import { SEX_FOR_CALC, type SexForCalc } from '../domain/types.ts';

export {
  AGE_ADULT,
  AGE_MAX,
  AGE_MIN,
  BMI_DOCTOR_HIGH,
  BMI_NORMAL_MAX,
  BMI_UNDERWEIGHT,
  BMI_VERY_LOW,
  HEIGHT_MAX_CM,
  HEIGHT_MIN_CM,
  KCAL_CUSTOM_MAX,
  KCAL_CUSTOM_MIN,
  KCAL_CUSTOM_STEP,
  KCAL_HARD_FLOOR,
  KCAL_ROUND_STEP,
  PACE_GAIN_MAX,
  PACE_LOSE_MAX,
  PACE_RATE_MIN,
  PACE_RATE_STEP,
  PROTEIN_DEFAULT_G,
  PROTEIN_MAX_G,
  PROTEIN_MIN_G,
  PROTEIN_STEP_G,
  TARGET_BMI_FLOOR,
  TARGET_WEIGHT_STEP_KG,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  WEIGHT_MIN_LOSE_KG,
  clampNumber,
  isSexForCalc,
};
export type { SexForCalc };

export const HEALTH_LAYER_VERSION = 1;

/** Sex used exclusively for BMR/calorie floor formulas (calculation-only, not identity). */
export const SEX_FOR_CALC_VALUES = SEX_FOR_CALC;
export type SexForCalcInput = SexForCalc | 'na' | null | undefined;

export const GOAL_TYPES = ['lose', 'gain', 'keep'] as const;
export type GoalType = (typeof GOAL_TYPES)[number];

export const PACE_MODES = ['sus', 'own', 'kcal'] as const;
export type PaceMode = (typeof PACE_MODES)[number];

/** Fixed physical activity level ("light activity") for E17 (owner decision #74). */
export const PAL_FIXED = 1.4;

/** Energy density in kcal/day per kg/week of weight change. */
export const KCAL_PER_KG_WEEK = 1100;

/** Daily calorie safety floors without medical supervision confirmation. */
export const KCAL_FLOOR_MALE = 1500;
export const KCAL_FLOOR_FEMALE = 1200;

/** Pace thresholds and sustainable defaults (kg/week). */
export const PACE_LOSE_FLAG_CAP = 0.75;
export const PACE_LOSE_WEIGHT_RATIO = 0.01;
export const PACE_LOSE_WARN = 0.5;
export const PACE_LOSE_SUS_RATIO = 0.005;
export const PACE_LOSE_SUS_MIN = 0.25;
export const PACE_LOSE_SUS_MAX = 0.5;

export const PACE_GAIN_BAD = 0.5;
export const PACE_GAIN_WARN = 0.35;
export const PACE_GAIN_SUS_DEFAULT = 0.25;

export type BmiBandId = 'under' | 'normal' | 'over' | 'ob1' | 'ob2' | 'ob3';

export interface BmiBand {
  readonly id: BmiBandId;
  readonly minInclusive: number;
  readonly maxExclusive: number;
  readonly labelKey: string;
}

export const BMI_BANDS: readonly BmiBand[] = [
  { id: 'under', minInclusive: 0, maxExclusive: 18.5, labelKey: 'bmi.under' },
  { id: 'normal', minInclusive: 18.5, maxExclusive: 25, labelKey: 'bmi.normal' },
  { id: 'over', minInclusive: 25, maxExclusive: 30, labelKey: 'bmi.over' },
  { id: 'ob1', minInclusive: 30, maxExclusive: 35, labelKey: 'bmi.ob1' },
  { id: 'ob2', minInclusive: 35, maxExclusive: 40, labelKey: 'bmi.ob2' },
  { id: 'ob3', minInclusive: 40, maxExclusive: Infinity, labelKey: 'bmi.ob3' },
] as const;

export function isGoalType(value: unknown): value is GoalType {
  return value === 'lose' || value === 'gain' || value === 'keep';
}

export function isPaceMode(value: unknown): value is PaceMode {
  return value === 'sus' || value === 'own' || value === 'kcal';
}
