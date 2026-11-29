import { bmiOf, isLoseBlocked } from './bmi.ts';
import {
  AGE_ADULT,
  BMI_DOCTOR_HIGH,
  BMI_NORMAL_MAX,
  BMI_UNDERWEIGHT,
  BMI_VERY_LOW,
  type GoalType,
} from './constants.ts';

export type DoctorHintReason =
  | 'bmi_very_low'
  | 'bmi_underweight'
  | 'bmi_high'
  | 'age_under_16'
  | 'pregnancy'
  | 'eating_disorder_risk';

export interface SafetyFlagsInput {
  readonly weightKg: number;
  readonly heightCm: number;
  readonly age: number;
  /** Self-reported pregnancy flag: raises doctor hint only, NEVER sets `loseBlocked`. */
  readonly pregnant?: boolean;
  /** Self-reported eating-disorder risk flag: raises doctor hint only, NEVER sets `loseBlocked`. */
  readonly eatingDisorderRisk?: boolean;
  /** Optional custom daily kcal to check against `kcalSafe`. */
  readonly customKcal?: number | null;
  /** Safe daily kcal threshold (`calcKcalSafe`). */
  readonly kcalSafe?: number | null;
  /** Whether the user confirmed medical supervision for custom kcal below `kcalSafe`. */
  readonly medicalSupervisionConfirmed?: boolean;
}

export interface SafetyFlags {
  readonly bmi: number | null;
  readonly loseBlocked: boolean;
  readonly bmiUnderweight: boolean;
  readonly bmiVeryLow: boolean;
  readonly bmiHighRisk: boolean;
  readonly isMinor: boolean;
  readonly pregnant: boolean;
  readonly eatingDisorderRisk: boolean;
  readonly doctorHint: boolean;
  readonly doctorHintReasons: readonly DoctorHintReason[];
  readonly kcalBelowSafe: boolean;
  readonly kcalAwaitingConfirmation: boolean;
}

/**
 * Evaluates all E17a health safety flags (booleans & reason codes only; UI copy lands in E17c).
 *
 * Owner decision #74:
 * - `loseBlocked` is true strictly for BMI < 18.5 or weight < 40 kg (or invalid body metrics).
 * - Pregnancy and eating-disorder-risk self-reports raise `doctorHint` ONLY and NEVER block `lose`.
 * - `doctorHint` triggers on BMI < 18.5, BMI >= 35, age < 16, pregnancy, or ED-risk.
 */
export function evaluateSafetyFlags(input: SafetyFlagsInput): SafetyFlags {
  const bmi = bmiOf(input.weightKg, input.heightCm);
  const loseBlocked = isLoseBlocked(input.weightKg, input.heightCm);
  const bmiVeryLow = bmi !== null && bmi < BMI_VERY_LOW;
  const bmiUnderweight = bmi !== null && bmi < BMI_UNDERWEIGHT;
  const bmiHighRisk = bmi !== null && bmi >= BMI_DOCTOR_HIGH;
  const isMinor = Number.isFinite(input.age) && input.age < AGE_ADULT;
  const pregnant = input.pregnant === true;
  const eatingDisorderRisk = input.eatingDisorderRisk === true;

  const doctorHintReasons: DoctorHintReason[] = [];
  if (bmiVeryLow) {
    doctorHintReasons.push('bmi_very_low');
  } else if (bmiUnderweight) {
    doctorHintReasons.push('bmi_underweight');
  }
  if (bmiHighRisk) {
    doctorHintReasons.push('bmi_high');
  }
  if (isMinor) {
    doctorHintReasons.push('age_under_16');
  }
  if (pregnant) {
    doctorHintReasons.push('pregnancy');
  }
  if (eatingDisorderRisk) {
    doctorHintReasons.push('eating_disorder_risk');
  }

  const kcalBelowSafe =
    input.customKcal !== null &&
    input.customKcal !== undefined &&
    input.kcalSafe !== null &&
    input.kcalSafe !== undefined &&
    Number.isFinite(input.customKcal) &&
    Number.isFinite(input.kcalSafe) &&
    input.customKcal < input.kcalSafe;
  const kcalAwaitingConfirmation =
    kcalBelowSafe && input.medicalSupervisionConfirmed !== true;

  return {
    bmi,
    loseBlocked,
    bmiUnderweight,
    bmiVeryLow,
    bmiHighRisk,
    isMinor,
    pregnant,
    eatingDisorderRisk,
    doctorHint: doctorHintReasons.length > 0,
    doctorHintReasons,
    kcalBelowSafe,
    kcalAwaitingConfirmation,
  };
}

export interface GoalProtectionBannerKeys {
  readonly level: 1 | 2;
  readonly titleKey:
    | 'risk.verylow.title'
    | 'risk.low.title'
    | 'risk.highgain.title';
  readonly textKey:
    | 'risk.verylow.gain'
    | 'risk.verylow.keep'
    | 'risk.verylow.other'
    | 'risk.low.gain'
    | 'risk.low.keep'
    | 'risk.low.other'
    | 'risk.highgain.text';
  readonly showHelpLink: boolean;
}

export interface GoalCopyKeys {
  readonly goalLabelKey: 'goal.lose' | 'goal.gain' | 'goal.keep';
  readonly ringLabelKey: 'ring.left' | 'ring.to_target';
  readonly overTargetKey: 'ring.over' | 'ring.target_reached';
  readonly calorieModeKey: 'kcal.mode.lose' | 'kcal.mode.gain' | 'kcal.mode.keep';
  readonly protectionBanner: GoalProtectionBannerKeys | null;
}

export interface GoalCopyContext {
  readonly bmi?: number | null;
  /** True only when user previously selected `lose` and was switched away because `loseBlocked`. */
  readonly wasLoseBlocked?: boolean;
}

/**
 * Pure goal-dependent copy key resolver (keys only; localized strings land in E17c).
 * Enforces the safety wording rule (`strings-goal-protection-de.json`):
 * when `goal === 'gain'`, returned keys NEVER reference lose/deficit wording.
 */
export function getGoalCopyKeys(
  goal: GoalType,
  context: GoalCopyContext = {},
): GoalCopyKeys {
  const bmi =
    context.bmi !== null &&
    context.bmi !== undefined &&
    Number.isFinite(context.bmi)
      ? context.bmi
      : null;
  const wasLoseBlocked = context.wasLoseBlocked === true;

  let protectionBanner: GoalProtectionBannerKeys | null = null;
  if (bmi !== null) {
    if (bmi < BMI_VERY_LOW) {
      const textKey =
        goal === 'gain'
          ? 'risk.verylow.gain'
          : goal === 'keep' && !wasLoseBlocked
            ? 'risk.verylow.keep'
            : 'risk.verylow.other';
      protectionBanner = {
        level: 2,
        titleKey: 'risk.verylow.title',
        textKey,
        showHelpLink: true,
      };
    } else if (bmi < BMI_UNDERWEIGHT) {
      const textKey =
        goal === 'gain'
          ? 'risk.low.gain'
          : goal === 'keep' && !wasLoseBlocked
            ? 'risk.low.keep'
            : 'risk.low.other';
      protectionBanner = {
        level: 1,
        titleKey: 'risk.low.title',
        textKey,
        showHelpLink: true,
      };
    } else if (goal === 'gain' && bmi >= BMI_NORMAL_MAX) {
      protectionBanner = {
        level: 1,
        titleKey: 'risk.highgain.title',
        textKey: 'risk.highgain.text',
        showHelpLink: false,
      };
    }
  }

  if (goal === 'gain') {
    return {
      goalLabelKey: 'goal.gain',
      ringLabelKey: 'ring.to_target',
      overTargetKey: 'ring.target_reached',
      calorieModeKey: 'kcal.mode.gain',
      protectionBanner,
    };
  }

  if (goal === 'keep') {
    return {
      goalLabelKey: 'goal.keep',
      ringLabelKey: 'ring.left',
      overTargetKey: 'ring.over',
      calorieModeKey: 'kcal.mode.keep',
      protectionBanner,
    };
  }

  return {
    goalLabelKey: 'goal.lose',
    ringLabelKey: 'ring.left',
    overTargetKey: 'ring.over',
    calorieModeKey: 'kcal.mode.lose',
    protectionBanner,
  };
}
