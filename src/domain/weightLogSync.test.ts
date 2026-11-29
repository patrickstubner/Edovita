import { describe, expect, it } from '@rstest/core';
import type { Profile } from './types.ts';
import { profileAfterWeightLogChange } from './weightLogSync.ts';

const TODAY = '2026-11-29';

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'primary',
    name: 'Log',
    birthDate: '1990-05-15',
    sexForCalc: 'm',
    heightCm: 175,
    currentWeightKg: 80,
    targetWeightKg: 74,
    goal: 'lose',
    pace: 'sustainable',
    proteinTargetG: 110,
    onboardingComplete: true,
    ...overrides,
  };
}

describe('profileAfterWeightLogChange', () => {
  it('does not let a past entry replace a newer profile weight or switch the goal', () => {
    const first = profileAfterWeightLogChange({
      profile: profile(),
      entries: [{ date: '2025-01-10', kg: 95 }],
      affectedDate: '2025-01-10',
      today: TODAY,
      kind: 'save',
    });
    expect(first.applied).toBe(false);
    expect(first.profile.currentWeightKg).toBe(80);
    expect(first.profile.goal).toBe('lose');
    expect(first.switchedToKeep).toBe(false);

    const second = profileAfterWeightLogChange({
      profile: first.profile,
      entries: [
        { date: '2024-03-01', kg: 52 },
        { date: '2025-01-10', kg: 95 },
      ],
      affectedDate: '2024-03-01',
      today: TODAY,
      kind: 'save',
    });
    expect(second.applied).toBe(false);
    expect(second.profile.currentWeightKg).toBe(80);
    expect(second.profile.goal).toBe('lose');
  });

  it('applies today and restores lose when the block lifts', () => {
    const blocked = profile({
      currentWeightKg: 50,
      goal: 'keep',
      goalBeforeLoseBlock: 'lose',
    });
    const restored = profileAfterWeightLogChange({
      profile: blocked,
      entries: [{ date: TODAY, kg: 80 }],
      affectedDate: TODAY,
      today: TODAY,
      kind: 'save',
    });
    expect(restored.applied).toBe(true);
    expect(restored.profile.currentWeightKg).toBe(80);
    expect(restored.profile.goal).toBe('lose');
    expect(restored.restoredLose).toBe(true);
  });

  it('recomputes the profile from the newest remaining row after a delete', () => {
    const after = profileAfterWeightLogChange({
      profile: profile({ currentWeightKg: 80 }),
      entries: [{ date: '2025-01-10', kg: 95 }],
      affectedDate: TODAY,
      today: TODAY,
      kind: 'delete',
      deletedKg: 80,
    });
    expect(after.applied).toBe(true);
    expect(after.profile.currentWeightKg).toBe(95);
    expect(after.profile.goal).toBe('lose');
  });

  it('leaves the profile when an older entry is deleted and the profile weight was never logged', () => {
    const heavier = profileAfterWeightLogChange({
      profile: profile(),
      entries: [{ date: '2025-06-01', kg: 93 }],
      affectedDate: '2024-01-15',
      today: TODAY,
      kind: 'delete',
      deletedKg: 70,
    });
    expect(heavier.applied).toBe(false);
    expect(heavier.profile.currentWeightKg).toBe(80);
    expect(heavier.profile.goal).toBe('lose');
    expect(heavier.switchedToKeep).toBe(false);

    const blocked = profileAfterWeightLogChange({
      profile: profile(),
      entries: [{ date: '2025-06-01', kg: 52 }],
      affectedDate: '2024-01-15',
      today: TODAY,
      kind: 'delete',
      deletedKg: 70,
    });
    expect(blocked.applied).toBe(false);
    expect(blocked.profile.currentWeightKg).toBe(80);
    expect(blocked.profile.goal).toBe('lose');
    expect(blocked.switchedToKeep).toBe(false);
    expect(blocked.profile.goalBeforeLoseBlock).toBeUndefined();
  });
});
