import { enforceLoseGoalGuard } from './profile.ts';
import type { Profile, WeightEntry } from './types.ts';

export interface WeightLogSyncInput {
  readonly profile: Profile;
  readonly entries: readonly WeightEntry[];
  /** Local calendar day the user just saved or deleted (`YYYY-MM-DD`). */
  readonly affectedDate: string;
  /** Local calendar day for "now". A profile weight with no log row counts as this day. */
  readonly today: string;
  readonly kind: 'save' | 'delete';
  /** Kilograms of the row just removed. A delete ignores the profile without this. */
  readonly deletedKg?: number;
}

export interface WeightLogSyncResult {
  readonly profile: Profile;
  readonly applied: boolean;
  readonly switchedToKeep: boolean;
  readonly restoredLose: boolean;
}

function byDate(entries: readonly WeightEntry[]): WeightEntry[] {
  return [...entries].sort((a, b) => a.date.localeCompare(b.date));
}

function sameKg(left: number, right: number): boolean {
  return Math.round(left * 10) === Math.round(right * 10);
}

/**
 * Decides whether a single-day log write may change `profile.currentWeightKg`.
 * A past day never replaces an existing profile weight when the log has no
 * point on or after today. A delete updates the profile only when the removed
 * day was the newest row and the profile weight is that row.
 */
export function profileAfterWeightLogChange(
  input: WeightLogSyncInput,
): WeightLogSyncResult {
  const sorted = byDate(input.entries);
  const previousGoal = input.profile.goal;
  const previousMemory = input.profile.goalBeforeLoseBlock;
  let next = input.profile;
  let applied = false;

  if (sorted.length === 0) {
    return {
      profile: input.profile,
      applied: false,
      switchedToKeep: false,
      restoredLose: false,
    };
  }

  const newest = sorted[sorted.length - 1]!;
  if (input.kind === 'delete') {
    const deletedWasNewest = sorted.every((entry) => entry.date < input.affectedDate);
    const profileMatchesDeleted =
      input.deletedKg !== undefined &&
      input.profile.currentWeightKg !== undefined &&
      sameKg(input.profile.currentWeightKg, input.deletedKg);
    if (deletedWasNewest && profileMatchesDeleted) {
      next = enforceLoseGoalGuard({
        ...input.profile,
        currentWeightKg: newest.kg,
      });
      applied = true;
    }
  } else if (newest.date === input.affectedDate) {
    const hasPresentPoint = sorted.some((entry) => entry.date >= input.today);
    const pastWouldReplacePresent =
      input.affectedDate < input.today &&
      !hasPresentPoint &&
      input.profile.currentWeightKg !== undefined;
    if (!pastWouldReplacePresent) {
      next = enforceLoseGoalGuard({
        ...input.profile,
        currentWeightKg: newest.kg,
      });
      applied = true;
    }
  }

  const switchedToKeep =
    previousGoal === 'lose' &&
    next.goal === 'keep' &&
    next.goalBeforeLoseBlock === 'lose';
  const restoredLose =
    previousGoal === 'keep' &&
    previousMemory === 'lose' &&
    next.goal === 'lose' &&
    next.goalBeforeLoseBlock === undefined;

  return { profile: next, applied, switchedToKeep, restoredLose };
}
