import { describe, expect, it } from '@rstest/core';
import {
  CONFIRMATION_CLOCK_SKEW_MS,
  DEFAULT_PROFILE,
  WEIGHT_LOG_MAX_ENTRIES,
  clearStaleKcalConfirmation,
  coerceProfile,
  coerceWeightEntry,
  coerceWeightLog,
  createProfileSchema,
  createWeightEntrySchema,
  createWeightLogSchema,
  isProfileComplete,
  isValidIsoTimestamp,
  isValidWeightLogDate,
  sanitizeProfileName,
  todayLocalIso,
  type Profile,
} from './index.ts';

const FIXED_NOW = new Date(2026, 10, 29, 12, 0, 0); // 2026-11-29

function makeValidProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'primary',
    name: 'Test User',
    birthDate: '1990-05-15',
    sexForCalc: 'f',
    heightCm: 168,
    currentWeightKg: 72.4,
    targetWeightKg: 65,
    goal: 'lose',
    pace: 'sustainable',
    proteinTargetG: 110,
    onboardingComplete: true,
    ...overrides,
  };
}

describe('E17b domain: healthPrimitives, Profile & WeightEntry schemas and coercers', () => {
  it('validates ISO timestamps (with 5-min future clock skew) and local weight-log dates strictly', () => {
    expect(todayLocalIso(FIXED_NOW)).toBe('2026-11-29');
    expect(todayLocalIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // isValidIsoTimestamp (I1: allows <= 5 min clock skew, rejects further future)
    expect(isValidIsoTimestamp('2026-11-29T10:00:00Z', FIXED_NOW)).toBe(true);
    expect(isValidIsoTimestamp('2026-11-29T10:00:00.123Z', FIXED_NOW)).toBe(true);
    expect(isValidIsoTimestamp('2026-11-29T10:00:00+01:00', FIXED_NOW)).toBe(true);
    expect(isValidIsoTimestamp('2020-01-01T00:00:00Z')).toBe(true); // default now branch
    expect(
      isValidIsoTimestamp(
        new Date(FIXED_NOW.getTime() + CONFIRMATION_CLOCK_SKEW_MS).toISOString(),
        FIXED_NOW,
      ),
    ).toBe(true);
    expect(
      isValidIsoTimestamp(
        new Date(
          FIXED_NOW.getTime() + CONFIRMATION_CLOCK_SKEW_MS + 1000,
        ).toISOString(),
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(isValidIsoTimestamp('2099-01-01T00:00:00Z', FIXED_NOW)).toBe(false);
    expect(isValidIsoTimestamp(12345, FIXED_NOW)).toBe(false);
    expect(
      isValidIsoTimestamp(
        '2026-11-29T10:00:00.0000000000000000000000000Z',
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(isValidIsoTimestamp('not-a-timestamp', FIXED_NOW)).toBe(false);
    expect(isValidIsoTimestamp('2026-02-30T10:00:00Z', FIXED_NOW)).toBe(false);
    expect(isValidIsoTimestamp('2026-11-29T99:99:99Z', FIXED_NOW)).toBe(false);

    // isValidWeightLogDate
    expect(isValidWeightLogDate('2026-11-29', FIXED_NOW)).toBe(true);
    expect(isValidWeightLogDate('2024-02-29', FIXED_NOW)).toBe(true); // leap day
    expect(isValidWeightLogDate('2020-01-01')).toBe(true); // default now branch
    expect(isValidWeightLogDate(20261129, FIXED_NOW)).toBe(false);
    expect(isValidWeightLogDate('29-11-2026', FIXED_NOW)).toBe(false);
    expect(isValidWeightLogDate('1899-12-31', FIXED_NOW)).toBe(false);
    expect(isValidWeightLogDate('2026-02-29', FIXED_NOW)).toBe(false); // non-leap year
    expect(isValidWeightLogDate('2026-13-01', FIXED_NOW)).toBe(false);
    expect(isValidWeightLogDate('2026-11-30', FIXED_NOW)).toBe(false); // future
  });

  it('evaluates isProfileComplete across every required field and safety guard', () => {
    const valid = makeValidProfile();
    expect(isProfileComplete(valid, FIXED_NOW)).toBe(true);
    expect(isProfileComplete(valid)).toBe(true); // default now branch

    // Missing or invalid birthDate
    expect(
      isProfileComplete(makeValidProfile({ birthDate: undefined }), FIXED_NOW),
    ).toBe(false);
    expect(
      isProfileComplete(makeValidProfile({ birthDate: '2020-01-01' }), FIXED_NOW),
    ).toBe(false);

    // Missing or 'na' sexForCalc
    expect(
      isProfileComplete(makeValidProfile({ sexForCalc: undefined }), FIXED_NOW),
    ).toBe(false);
    expect(
      isProfileComplete(
        makeValidProfile({ sexForCalc: 'na' as unknown as Profile['sexForCalc'] }),
        FIXED_NOW,
      ),
    ).toBe(false);

    // Missing or out-of-range heightCm
    expect(
      isProfileComplete(makeValidProfile({ heightCm: undefined }), FIXED_NOW),
    ).toBe(false);
    expect(
      isProfileComplete(makeValidProfile({ heightCm: 130 }), FIXED_NOW),
    ).toBe(false);

    // Missing or out-of-range currentWeightKg
    expect(
      isProfileComplete(
        makeValidProfile({ currentWeightKg: undefined }),
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(
      isProfileComplete(
        makeValidProfile({ currentWeightKg: 35, goal: 'lose' }),
        FIXED_NOW,
      ),
    ).toBe(false);

    // Lose blocked by BMI < 18.5
    expect(
      isProfileComplete(
        makeValidProfile({ heightCm: 180, currentWeightKg: 55, goal: 'lose' }),
        FIXED_NOW,
      ),
    ).toBe(false);

    // Custom kcal pace requires valid customKcal in [800, 4500]
    expect(
      isProfileComplete(
        makeValidProfile({ pace: 'custom_kcal', customKcal: undefined }),
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(
      isProfileComplete(
        makeValidProfile({ pace: 'custom_kcal', customKcal: 700 }),
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(
      isProfileComplete(
        makeValidProfile({ pace: 'custom_kcal', customKcal: 5000 }),
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(
      isProfileComplete(
        makeValidProfile({ pace: 'custom_kcal', customKcal: 1600 }),
        FIXED_NOW,
      ),
    ).toBe(true);

    // Pregnancy and ED-risk flags NEVER block lose
    expect(
      isProfileComplete(
        makeValidProfile({
          goal: 'lose',
          pregnancySelfReport: true,
          eatingDisorderRiskSelfReport: true,
        }),
        FIXED_NOW,
      ),
    ).toBe(true);
  });

  it('coerceProfile normalizes valid, partial, legacy, polluted, and out-of-range records safely', () => {
    // Non-plain objects and prototype pollution -> empty/incomplete DEFAULT_PROFILE
    expect(coerceProfile(null, { now: FIXED_NOW })).toEqual(DEFAULT_PROFILE);
    expect(coerceProfile([], { now: FIXED_NOW })).toEqual(DEFAULT_PROFILE);
    expect(
      coerceProfile(JSON.parse('{"__proto__":{"polluted":true},"goal":"lose"}'), {
        now: FIXED_NOW,
      }),
    ).toEqual(DEFAULT_PROFILE);

    // Full valid profile with custom_kcal, confirmation, and screening flags
    const full = coerceProfile(
      {
        id: 'u1',
        name: '  Profile One  ',
        birthDate: '1992-07-10',
        sexForCalc: 'm',
        heightCm: 180.04,
        currentWeightKg: 82.46,
        targetWeightKg: 75.04,
        goal: 'lose',
        pace: 'custom_kcal',
        rateKgPerWeek: 0.43,
        customKcal: 1625,
        customKcalConfirmedAt: '2026-11-28T09:00:00.000Z',
        customKcalConfirmedAtKcal: 1575,
        proteinTargetG: 146,
        onboardingComplete: true,
        pregnancySelfReport: false,
        eatingDisorderRiskSelfReport: true,
        // Extra fields must be stripped (never stored):
        age: 34,
        activityLevel: 'very_active',
      },
      { now: FIXED_NOW },
    );

    expect(full).toEqual({
      id: 'u1',
      name: 'Profile One',
      birthDate: '1992-07-10',
      sexForCalc: 'm',
      heightCm: 180,
      currentWeightKg: 82.5,
      targetWeightKg: 75,
      goal: 'lose',
      pace: 'custom_kcal',
      rateKgPerWeek: 0.45,
      customKcal: 1650,
      customKcalConfirmedAt: '2026-11-28T09:00:00.000Z',
      customKcalConfirmedAtKcal: 1600,
      proteinTargetG: 150,
      onboardingComplete: true,
      pregnancySelfReport: false,
      eatingDisorderRiskSelfReport: true,
    });
    expect('age' in full).toBe(false);
    expect('activityLevel' in full).toBe(false);

    // 'na' sexForCalc is never persisted and forces onboardingComplete: false
    const withNa = coerceProfile(
      {
        ...makeValidProfile(),
        sexForCalc: 'na',
        onboardingComplete: true,
      },
      { now: FIXED_NOW },
    );
    expect(withNa.sexForCalc).toBeUndefined();
    expect(withNa.onboardingComplete).toBe(false);

    // Invalid id / XSS name / invalid DOB / out-of-range height & weight / blocked lose
    const unsafe = coerceProfile(
      {
        id: '<b>bad</b>',
        name: '<script>alert(1)</script>',
        birthDate: '2099-01-01',
        heightCm: 250,
        currentWeightKg: 35,
        targetWeightKg: 50,
        goal: 'lose', // blocked because weight < 40 kg -> switches to keep
        pace: 'custom_rate', // invalid for keep -> switches to sustainable
        rateKgPerWeek: 0.5, // dropped for keep
        customKcal: 500, // below hard floor 800 -> dropped
        customKcalConfirmedAt: '2026-11-28T09:00:00Z', // dropped without customKcal
        customKcalConfirmedAtKcal: 1000, // dropped without confirmedAt
        proteinTargetG: 'high',
        onboardingComplete: true,
      },
      { now: FIXED_NOW },
    );
    expect(unsafe).toEqual({
      id: 'primary',
      name: '',
      currentWeightKg: 35,
      targetWeightKg: 50,
      goal: 'keep',
      goalBeforeLoseBlock: 'lose',
      pace: 'sustainable',
      proteinTargetG: 110,
      onboardingComplete: false,
    });

    // Blocked lose via BMI < 18.5 switches goal to keep and clamps targetWeightKg up to BMI 18.5
    const underweightLose = coerceProfile(
      {
        birthDate: '1995-01-01',
        sexForCalc: 'f',
        heightCm: 180,
        currentWeightKg: 55, // BMI 16.98 < 18.5
        targetWeightKg: 45, // clamped up to 60.0 (ceil(18.5*1.8^2 / 0.5)*0.5)
        goal: 'lose',
        pace: 'sustainable',
        onboardingComplete: true,
      },
      { now: FIXED_NOW },
    );
    expect(underweightLose.goal).toBe('keep');
    expect(underweightLose.goalBeforeLoseBlock).toBe('lose');
    expect(underweightLose.targetWeightKg).toBe(60);

    // Pregnancy and ED-risk never switch the goal or remember a blocked lose.
    const pregnantLose = coerceProfile(
      {
        ...makeValidProfile(),
        goal: 'lose',
        currentWeightKg: 72,
        heightCm: 168,
        pregnancySelfReport: true,
        eatingDisorderRiskSelfReport: true,
      },
      { now: FIXED_NOW },
    );
    expect(pregnantLose.goal).toBe('lose');
    expect(pregnantLose.goalBeforeLoseBlock).toBeUndefined();

    // A remembered lose goal is restored once the latest weight is no longer blocked.
    const restored = coerceProfile(
      {
        ...makeValidProfile(),
        goal: 'keep',
        goalBeforeLoseBlock: 'lose',
        currentWeightKg: 80,
        heightCm: 180,
        pace: 'sustainable',
      },
      { now: FIXED_NOW },
    );
    expect(restored.goal).toBe('lose');
    expect(restored.goalBeforeLoseBlock).toBeUndefined();

    // An explicit gain while blocked does not keep a hidden lose goal.
    const gainWhileBlocked = coerceProfile(
      {
        ...makeValidProfile(),
        goal: 'gain',
        goalBeforeLoseBlock: 'lose',
        currentWeightKg: 50,
        heightCm: 180,
        pregnancySelfReport: true,
      },
      { now: FIXED_NOW },
    );
    expect(gainWhileBlocked.goal).toBe('gain');
    expect(gainWhileBlocked.goalBeforeLoseBlock).toBeUndefined();

    // Gain rate clamped to 0.75; out-of-range targetWeight without height dropped; invalid pace/goal fallback
    const gainClamped = coerceProfile(
      {
        goal: 'gain',
        pace: 'custom_rate',
        rateKgPerWeek: 1.5,
        targetWeightKg: 500,
        customKcal: 1800,
        customKcalConfirmedAt: 'not-iso',
      },
      { now: FIXED_NOW },
    );
    expect(gainClamped.goal).toBe('gain');
    expect(gainClamped.rateKgPerWeek).toBe(0.75);
    expect(gainClamped.targetWeightKg).toBeUndefined();
    expect(gainClamped.customKcal).toBe(1800);
    expect(gainClamped.customKcalConfirmedAt).toBeUndefined();

    // Unknown goal / unknown pace / invalid confirmedAtKcal drops BOTH confirmation fields (L1)
    const unknownEnums = coerceProfile(
      {
        goal: 'shred',
        pace: 'turbo',
        customKcal: 1500,
        customKcalConfirmedAt: '2026-11-28T09:00:00Z',
        customKcalConfirmedAtKcal: 400,
      },
      { now: FIXED_NOW },
    );
    expect(unknownEnums.goal).toBe('keep');
    expect(unknownEnums.pace).toBe('sustainable');
    expect(unknownEnums.customKcalConfirmedAt).toBeUndefined();
    expect(unknownEnums.customKcalConfirmedAtKcal).toBeUndefined();

    // Future confirmation timestamp (> 5 min ahead) drops BOTH confirmation fields (I1/L1)
    const futureConfirmed = coerceProfile(
      {
        customKcal: 1100,
        customKcalConfirmedAt: new Date(
          FIXED_NOW.getTime() + CONFIRMATION_CLOCK_SKEW_MS + 60_000,
        ).toISOString(),
        customKcalConfirmedAtKcal: 1100,
      },
      { now: FIXED_NOW },
    );
    expect(futureConfirmed.customKcal).toBe(1100);
    expect(futureConfirmed.customKcalConfirmedAt).toBeUndefined();
    expect(futureConfirmed.customKcalConfirmedAtKcal).toBeUndefined();

    // clearStaleKcalConfirmation clears carried-over confirmation when customKcal changes (L1)
    const prevConfirmed = makeValidProfile({
      pace: 'custom_kcal',
      customKcal: 1150,
      customKcalConfirmedAt: '2026-11-28T09:00:00Z',
      customKcalConfirmedAtKcal: 1150,
    });
    expect(clearStaleKcalConfirmation(null, prevConfirmed)).toEqual(prevConfirmed);
    expect(
      clearStaleKcalConfirmation(prevConfirmed, { ...prevConfirmed, name: 'Next' }),
    ).toEqual({ ...prevConfirmed, name: 'Next' });
    const changedKcal = clearStaleKcalConfirmation(prevConfirmed, {
      ...prevConfirmed,
      customKcal: 1050,
    });
    expect(changedKcal.customKcal).toBe(1050);
    expect(changedKcal.customKcalConfirmedAt).toBeUndefined();
    expect(changedKcal.customKcalConfirmedAtKcal).toBeUndefined();
    const freshConfirm = clearStaleKcalConfirmation(prevConfirmed, {
      ...prevConfirmed,
      customKcal: 1050,
      customKcalConfirmedAt: '2026-11-29T10:00:00Z',
      customKcalConfirmedAtKcal: 1050,
    });
    expect(freshConfirm.customKcalConfirmedAt).toBe('2026-11-29T10:00:00Z');
    expect(freshConfirm.customKcalConfirmedAtKcal).toBe(1050);
  });

  it('strict profileSchema accepts valid complete/incomplete profiles and rejects every violation', () => {
    const schema = createProfileSchema(FIXED_NOW);

    // Valid complete and valid empty/incomplete profiles
    expect(schema.safeParse(makeValidProfile()).success).toBe(true);
    expect(
      schema.safeParse(
        makeValidProfile({
          goal: 'keep',
          currentWeightKg: 50,
          heightCm: 180,
          targetWeightKg: 60,
          goalBeforeLoseBlock: 'lose',
        }),
      ).success,
    ).toBe(true);
    expect(
      schema.safeParse(
        makeValidProfile({ goalBeforeLoseBlock: 'gain' as 'lose' }),
      ).success,
    ).toBe(false);
    expect(schema.safeParse(DEFAULT_PROFILE).success).toBe(true);
    expect(
      schema.safeParse(
        makeValidProfile({
          goal: 'gain',
          pace: 'custom_rate',
          rateKgPerWeek: 0.5,
          pregnancySelfReport: true,
          eatingDisorderRiskSelfReport: true,
        }),
      ).success,
    ).toBe(true);
    expect(
      schema.safeParse(
        makeValidProfile({
          pace: 'custom_kcal',
          customKcal: 1100,
          customKcalConfirmedAt: '2026-11-28T10:00:00Z',
          customKcalConfirmedAtKcal: 1100,
        }),
      ).success,
    ).toBe(true);

    // Rejects 'na' sexForCalc
    expect(
      schema.safeParse({ ...makeValidProfile(), sexForCalc: 'na' }).success,
    ).toBe(false);

    // Rejects standalone age and activityLevel (strictObject)
    expect(
      schema.safeParse({ ...makeValidProfile(), age: 36 }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ ...makeValidProfile(), activityLevel: 1.6 }).success,
    ).toBe(false);

    // Rejects unsafe id/name and invalid/future/under-13 birthDate
    expect(
      schema.safeParse(makeValidProfile({ id: '__proto__' })).success,
    ).toBe(false);
    expect(
      schema.safeParse(makeValidProfile({ name: '<b>bad</b>' })).success,
    ).toBe(false);
    expect(
      schema.safeParse(makeValidProfile({ birthDate: '2020-01-01' })).success,
    ).toBe(false);

    // Rejects blocked lose (weight < 40 or BMI < 18.5)
    expect(
      schema.safeParse(
        makeValidProfile({ currentWeightKg: 38, heightCm: 145, goal: 'lose' }),
      ).success,
    ).toBe(false);
    expect(
      schema.safeParse(
        makeValidProfile({ currentWeightKg: 55, heightCm: 180, goal: 'lose' }),
      ).success,
    ).toBe(false);

    // Rejects target weight below BMI 18.5 floor
    expect(
      schema.safeParse(
        makeValidProfile({ heightCm: 180, currentWeightKg: 75, targetWeightKg: 55 }),
      ).success,
    ).toBe(false);

    // Rejects custom_rate or rateKgPerWeek for keep, and gain rate > 0.75
    expect(
      schema.safeParse(
        makeValidProfile({ goal: 'keep', pace: 'custom_rate' }),
      ).success,
    ).toBe(false);
    expect(
      schema.safeParse(
        makeValidProfile({ goal: 'keep', pace: 'sustainable', rateKgPerWeek: 0.25 }),
      ).success,
    ).toBe(false);
    expect(
      schema.safeParse(
        makeValidProfile({ goal: 'gain', pace: 'custom_rate', rateKgPerWeek: 0.9 }),
      ).success,
    ).toBe(false);

    // L1 & I1: rejects unpaired confirmation fields, confirmation without customKcal, and future timestamps
    expect(
      schema.safeParse(
        makeValidProfile({
          customKcal: undefined,
          customKcalConfirmedAt: '2026-11-28T10:00:00Z',
          customKcalConfirmedAtKcal: 1100,
        }),
      ).success,
    ).toBe(false);
    expect(
      schema.safeParse(
        makeValidProfile({
          customKcal: 1100,
          customKcalConfirmedAt: '2026-11-28T10:00:00Z',
          customKcalConfirmedAtKcal: undefined,
        }),
      ).success,
    ).toBe(false);
    expect(
      schema.safeParse(
        makeValidProfile({
          customKcal: 1200,
          customKcalConfirmedAt: undefined,
          customKcalConfirmedAtKcal: 1200,
        }),
      ).success,
    ).toBe(false);
    expect(
      schema.safeParse(
        makeValidProfile({
          pace: 'custom_kcal',
          customKcal: 1100,
          customKcalConfirmedAt: new Date(
            FIXED_NOW.getTime() + CONFIRMATION_CLOCK_SKEW_MS + 60_000,
          ).toISOString(),
          customKcalConfirmedAtKcal: 1100,
        }),
      ).success,
    ).toBe(false);

    // Rejects onboardingComplete: true when incomplete
    expect(
      schema.safeParse({ ...DEFAULT_PROFILE, onboardingComplete: true }).success,
    ).toBe(false);
  });

  it('coerceWeightEntry, coerceWeightLog, and weight schemas enforce bounds, last-write-wins, sorting, and cap', () => {
    const entrySchema = createWeightEntrySchema(FIXED_NOW);
    const logSchema = createWeightLogSchema(FIXED_NOW);

    expect(entrySchema.safeParse({ date: '2026-11-29', kg: 72.3 }).success).toBe(
      true,
    );
    expect(entrySchema.safeParse({ date: '2026-11-30', kg: 72.3 }).success).toBe(
      false,
    );
    expect(entrySchema.safeParse({ date: '2026-11-29', kg: 20 }).success).toBe(
      false,
    );
    expect(
      logSchema.safeParse([{ date: '2026-11-28', kg: 72.5 }]).success,
    ).toBe(true);

    // coerceWeightEntry edge cases
    expect(coerceWeightEntry(null, { now: FIXED_NOW })).toBeNull();
    expect(
      coerceWeightEntry(
        JSON.parse('{"__proto__":{"x":1},"date":"2026-11-28","kg":70}'),
        { now: FIXED_NOW },
      ),
    ).toBeNull();
    expect(
      coerceWeightEntry({ date: '2026-11-30', kg: 70 }, { now: FIXED_NOW }),
    ).toBeNull();
    expect(
      coerceWeightEntry({ date: '2026-11-28', kg: '70' }, { now: FIXED_NOW }),
    ).toBeNull();
    expect(
      coerceWeightEntry({ date: '2026-11-28', kg: 205 }, { now: FIXED_NOW }),
    ).toBeNull();
    expect(
      coerceWeightEntry({ date: '2026-11-28', kg: 72.46 }, { now: FIXED_NOW }),
    ).toEqual({ date: '2026-11-28', kg: 72.5 });

    // coerceWeightLog: non-array, deduplication (last write wins), sorting ascending, invalid dropped
    expect(coerceWeightLog('not-array', { now: FIXED_NOW })).toEqual([]);
    expect(
      coerceWeightLog(
        [
          { date: '2026-11-29', kg: 72.0 },
          { date: '2026-11-27', kg: 72.8 },
          { date: '2026-11-29', kg: 71.7 }, // last write wins for 2026-11-29
          { date: '2026-02-30', kg: 70.0 }, // invalid dropped
        ],
        { now: FIXED_NOW },
      ),
    ).toEqual([
      { date: '2026-11-27', kg: 72.8 },
      { date: '2026-11-29', kg: 71.7 },
    ]);

    // Cap enforcement: keeps the most recent WEIGHT_LOG_MAX_ENTRIES (730)
    const manyEntries = Array.from({ length: WEIGHT_LOG_MAX_ENTRIES + 5 }, (_, idx) => {
      const d = new Date(2024, 0, 1 + idx);
      return { date: todayLocalIso(d), kg: 70 + (idx % 10) * 0.1 };
    });
    const capped = coerceWeightLog(manyEntries, { now: FIXED_NOW });
    expect(capped).toHaveLength(WEIGHT_LOG_MAX_ENTRIES);
    expect(capped[0]?.date).toBe('2024-01-06');
    expect(capped[capped.length - 1]?.date).toBe(
      manyEntries[manyEntries.length - 1]?.date,
    );
  });

  it('I2: rejects or strips bidi control characters (U+202A-U+202E, U+2066-U+2069, U+200E/U+200F) and C0/C1 controls in profile display names, and validates excludedPreferences', () => {
    const schema = createProfileSchema(FIXED_NOW);
    const forbiddenSamples = [
      'User\u202AName', // LRE
      'User\u202BName', // RLE
      'User\u202CName', // PDF
      'User\u202DName', // LRO
      'User\u202EName', // RLO
      'User\u2066Name', // LRI
      'User\u2067Name', // RLI
      'User\u2068Name', // FSI
      'User\u2069Name', // PDI
      'User\u200EName', // LRM
      'User\u200FName', // RLM
      'User\u0000Name', // C0 NUL
      'User\u001BName', // C0 ESC
      'User\u007FName', // DEL
      'User\u0080Name', // C1 start
      'User\u0085Name', // C1 NEL
      'User\u009FName', // C1 end
    ];

    for (const sample of forbiddenSamples) {
      // Strict schema rejects any profile name with bidi or C0/C1 controls
      expect(schema.safeParse(makeValidProfile({ name: sample })).success).toBe(
        false,
      );
      // Coercer / sanitizer strips the forbidden characters cleanly
      expect(sanitizeProfileName(sample)).toBe('UserName');
      expect(coerceProfile({ ...makeValidProfile(), name: sample }, { now: FIXED_NOW }).name).toBe(
        'UserName',
      );
    }

    // Legitimate multilingual Unicode names remain intact
    expect(sanitizeProfileName('  Müller-Bühler 太郎  ')).toBe('Müller-Bühler 太郎');
    expect(
      schema.safeParse(makeValidProfile({ name: 'Müller-Bühler 太郎' })).success,
    ).toBe(true);
    expect(sanitizeProfileName(42)).toBe('');
    expect(sanitizeProfileName('a'.repeat(81))).toBe('');
    expect(sanitizeProfileName('bad<tag>')).toBe('');

    // excludedPreferences: schema accepts valid tags and rejects unknown tags
    expect(
      schema.safeParse(
        makeValidProfile({ excludedPreferences: ['cilantro', 'mushrooms'] }),
      ).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        ...makeValidProfile(),
        excludedPreferences: ['unknown_pref'],
      }).success,
    ).toBe(false);

    // coerceProfile deduplicates, allow-lists, and omits empty excludedPreferences
    expect(
      coerceProfile(
        {
          ...makeValidProfile(),
          excludedPreferences: ['cilantro', 'invalid', 'cilantro', 'onion', 123],
        },
        { now: FIXED_NOW },
      ).excludedPreferences,
    ).toEqual(['cilantro', 'onion']);
    expect(
      coerceProfile(
        { ...makeValidProfile(), excludedPreferences: ['invalid'] },
        { now: FIXED_NOW },
      ).excludedPreferences,
    ).toBeUndefined();
    expect(
      coerceProfile(
        { ...makeValidProfile(), excludedPreferences: 'cilantro' },
        { now: FIXED_NOW },
      ).excludedPreferences,
    ).toBeUndefined();
  });
});
