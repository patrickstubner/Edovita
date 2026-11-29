import {
  DEFAULT_PROFILE,
  clearStaleKcalConfirmation,
  profileAfterWeightLogChange,
  type Profile,
} from '../domain/index.ts';
import type {
  JournalRepository,
  ProfileRepository,
  WeightDayChange,
  WeightDayResult,
} from './repositories.ts';

/**
 * Writes or deletes one journal day, then reads the table back.
 * The profile is updated only by `profileAfterWeightLogChange`.
 * Callers that share a Dexie database must invoke this inside one transaction.
 */
export async function applyWeightDayChange(
  profileRepo: ProfileRepository,
  journal: JournalRepository,
  change: WeightDayChange,
  now?: Date,
): Promise<WeightDayResult> {
  let deletedKg: number | undefined;
  if (change.kg === null) {
    deletedKg = (await journal.getWeight(change.date, now))?.kg;
    await journal.removeWeight(change.date);
  } else {
    await journal.putWeight({ date: change.date, kg: change.kg }, now);
  }
  const entries = await journal.listWeights(now);
  const stored = await profileRepo.getStored(now);
  const base = stored ?? { ...DEFAULT_PROFILE };
  const sync = profileAfterWeightLogChange({
    profile: base,
    entries,
    affectedDate: change.date,
    today: change.today,
    kind: change.kg === null ? 'delete' : 'save',
    deletedKg,
  });
  let profile = base;
  if (sync.applied) {
    const safe = clearStaleKcalConfirmation(stored, sync.profile);
    profile = await profileRepo.set(safe, now);
  }
  return {
    entries,
    profile,
    applied: sync.applied,
    switchedToKeep: sync.switchedToKeep,
    restoredLose: sync.restoredLose,
  };
}

/**
 * Persists a profile from onboarding or body data and records today's weight
 * in the journal when a weight is set.
 */
export async function saveProfileAndTodayWeight(
  profileRepo: ProfileRepository,
  journal: JournalRepository,
  next: Profile,
  today: string,
  now?: Date,
): Promise<Profile> {
  const previous = await profileRepo.getStored(now);
  const safe = clearStaleKcalConfirmation(previous, next);
  const saved = await profileRepo.set(safe, now);
  if (saved.currentWeightKg !== undefined) {
    await journal.putWeight({ date: today, kg: saved.currentWeightKg }, now);
  }
  return saved;
}
