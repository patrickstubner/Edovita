/**
 * Pure health safety constants, types, and allow-list guards (E17a, ADR-001, ADR-004).
 * Values are ported directly from `prototype/app.js`, Handoff section 3,
 * decision-log (6.11.2026), and owner decisions recorded on issue #74.
 */

export const HEALTH_LAYER_VERSION = 1;

/** Sex used exclusively for BMR/calorie floor formulas (calculation-only, not identity). */
export const SEX_FOR_CALC_VALUES = ['m', 'f'] as const;
export type SexForCalc = (typeof SEX_FOR_CALC_VALUES)[number];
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

/** Hard lower bound for custom daily calories (not undercuttable). */
export const KCAL_HARD_FLOOR = 800;

/** Custom daily calorie slider/stepper bounds and step. */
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

/** Pace limits and sustainable defaults (kg/week). */
export const PACE_RATE_MIN = 0.1;
export const PACE_RATE_STEP = 0.05;
export const PACE_LOSE_MAX = 1.0;
export const PACE_LOSE_FLAG_CAP = 0.75;
export const PACE_LOSE_WEIGHT_RATIO = 0.01;
export const PACE_LOSE_WARN = 0.5;
export const PACE_LOSE_SUS_RATIO = 0.005;
export const PACE_LOSE_SUS_MIN = 0.25;
export const PACE_LOSE_SUS_MAX = 0.5;

export const PACE_GAIN_MAX = 0.75;
export const PACE_GAIN_BAD = 0.5;
export const PACE_GAIN_WARN = 0.35;
export const PACE_GAIN_SUS_DEFAULT = 0.25;

/** Birth date age bounds and minor hint threshold. */
export const AGE_MIN = 13;
export const AGE_MAX = 110;
export const AGE_ADULT = 16;

/** Adjustable daily protein target bounds (grams/day; no medical claim). */
export const PROTEIN_MIN_G = 60;
export const PROTEIN_MAX_G = 200;
export const PROTEIN_DEFAULT_G = 110;
export const PROTEIN_STEP_G = 10;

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

export function isSexForCalc(value: unknown): value is SexForCalc {
  return value === 'm' || value === 'f';
}

export function isGoalType(value: unknown): value is GoalType {
  return value === 'lose' || value === 'gain' || value === 'keep';
}

export function isPaceMode(value: unknown): value is PaceMode {
  return value === 'sus' || value === 'own' || value === 'kcal';
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
