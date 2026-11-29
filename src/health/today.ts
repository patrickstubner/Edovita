import type { GoalType } from './constants.ts';

export type TodayRingLabelKey =
  | 'ring.left'
  | 'ring.over'
  | 'ring.to_target'
  | 'ring.target_reached';

export interface TodayRingSummaryInput {
  readonly goal: GoalType;
  readonly goalKcal: number;
  readonly eatenKcal: number;
  readonly plannedKcal: number;
  readonly proteinTargetG: number;
  readonly eatenProteinG: number;
  readonly plannedProteinG: number;
}

export interface TodayRingSummary {
  readonly goal: GoalType;
  readonly goalKcal: number;
  readonly eatenKcal: number;
  readonly plannedKcal: number;
  /** Signed remaining calories: `goalKcal - eatenKcal`. */
  readonly remainingKcal: number;
  /** Non-negative display number for the ring center. */
  readonly ringDisplayKcal: number;
  /** Ring stroke progress in `[0, 1]`. */
  readonly kcalProgress: number;
  /** True when `eatenKcal > goalKcal` (lose/keep) or `eatenKcal >= goalKcal` (gain). */
  readonly overOrReached: boolean;
  /** Goal-dependent ring center label key (never lose/deficit wording when `goal === 'gain'`). */
  readonly ringLabelKey: TodayRingLabelKey;
  /** Planned remaining calories versus target (`goalKcal - plannedKcal`). */
  readonly plannedRemainingKcal: number;
  readonly proteinTargetG: number;
  readonly eatenProteinG: number;
  readonly plannedProteinG: number;
  /** Remaining grams until protein target (`max(0, proteinTargetG - eatenProteinG)`). */
  readonly proteinRemainingG: number;
  /** Protein bar progress in `[0, 1]`. */
  readonly proteinProgress: number;
  /** True when `eatenProteinG >= proteinTargetG`. */
  readonly proteinMet: boolean;
}

function safeNonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/**
 * Pure Today calorie-ring and protein-bar calculator (E17d, ADR-001 Rule 3).
 * Never invents eaten amounts: `eatenKcal` and `eatenProteinG` come strictly from
 * plan items marked eaten by the user; `plannedKcal` and `plannedProteinG` stay separate.
 *
 * Goal-dependent ring labels:
 * - `gain`: `remaining > 0` -> `'ring.to_target'` (`ringDisplayKcal = remaining`);
 *           `remaining <= 0` -> `'ring.target_reached'` (`ringDisplayKcal = eatenKcal`).
 * - `lose` / `keep`: `remaining >= 0` -> `'ring.left'` (`ringDisplayKcal = remaining`);
 *                    `remaining < 0` -> `'ring.over'` (`ringDisplayKcal = abs(remaining)`).
 */
export function calcTodayRingSummary(
  input: TodayRingSummaryInput,
): TodayRingSummary {
  const goalKcal = safeNonNeg(input.goalKcal);
  const eatenKcal = safeNonNeg(input.eatenKcal);
  const plannedKcal = safeNonNeg(input.plannedKcal);
  const proteinTargetG = safeNonNeg(input.proteinTargetG);
  const eatenProteinG = safeNonNeg(input.eatenProteinG);
  const plannedProteinG = safeNonNeg(input.plannedProteinG);

  const remainingKcal = goalKcal - eatenKcal;
  const plannedRemainingKcal = goalKcal - plannedKcal;
  const kcalProgress =
    goalKcal > 0 ? Math.max(0, Math.min(1, eatenKcal / goalKcal)) : 0;

  let ringLabelKey: TodayRingLabelKey;
  let ringDisplayKcal: number;
  let overOrReached: boolean;

  if (input.goal === 'gain') {
    if (remainingKcal <= 0 && goalKcal > 0) {
      ringLabelKey = 'ring.target_reached';
      ringDisplayKcal = eatenKcal;
      overOrReached = true;
    } else {
      ringLabelKey = 'ring.to_target';
      ringDisplayKcal = Math.max(0, remainingKcal);
      overOrReached = false;
    }
  } else if (remainingKcal < 0) {
    ringLabelKey = 'ring.over';
    ringDisplayKcal = Math.abs(remainingKcal);
    overOrReached = true;
  } else {
    ringLabelKey = 'ring.left';
    ringDisplayKcal = remainingKcal;
    overOrReached = false;
  }

  const proteinRemainingG = Math.max(0, proteinTargetG - eatenProteinG);
  const proteinProgress =
    proteinTargetG > 0
      ? Math.max(0, Math.min(1, eatenProteinG / proteinTargetG))
      : 0;
  const proteinMet = proteinTargetG > 0 && eatenProteinG >= proteinTargetG;

  return {
    goal: input.goal,
    goalKcal,
    eatenKcal,
    plannedKcal,
    remainingKcal,
    ringDisplayKcal,
    kcalProgress,
    overOrReached,
    ringLabelKey,
    plannedRemainingKcal,
    proteinTargetG,
    eatenProteinG,
    plannedProteinG,
    proteinRemainingG,
    proteinProgress,
    proteinMet,
  };
}
