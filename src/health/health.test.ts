import { describe, expect, it } from '@rstest/core';
import type { Profile } from '../domain/types.ts';
import {
  AGE_ADULT,
  AGE_MAX,
  AGE_MIN,
  BMI_BANDS,
  HEALTH_LAYER_VERSION,
  KCAL_CUSTOM_MAX,
  KCAL_HARD_FLOOR,
  PAL_FIXED,
  PROTEIN_DEFAULT_G,
  ageFromBirthDate,
  bmiBandOf,
  bmiOf,
  calcBmr,
  calcCustomKcalMax,
  calcGoalTargets,
  calcKcalSafe,
  calcLoseSafePaceCap,
  calcMaintenanceKcal,
  calcSustainableRate,
  calcTodayRingSummary,
  checkBirthDate,
  clampNumber,
  clampTargetWeight,
  computeProfileTargets,
  evaluateCustomKcal,
  evaluatePaceVerdict,
  evaluateProfileSafety,
  evaluateSafetyFlags,
  getGoalCopyKeys,
  isGoalType,
  isLoseBlocked,
  isPaceMode,
  isSexForCalc,
  isValidHeightCm,
  isValidWeightKg,
  kcalFloor,
  kgOf,
  minTargetWeight,
  minWeight,
  normalizeProteinTarget,
  profilePaceToPaceMode,
  type GoalType,
  type PaceMode,
  type SexForCalcInput,
} from './index.ts';

describe('Health constants and allow-list guards (E17a)', () => {
  it('exposes fixed E17a constants and validates allow-listed union values', () => {
    expect(HEALTH_LAYER_VERSION).toBe(1);
    expect(PAL_FIXED).toBe(1.4);
    expect(KCAL_HARD_FLOOR).toBe(800);
    expect(KCAL_CUSTOM_MAX).toBe(4500);
    expect(AGE_MIN).toBe(13);
    expect(AGE_MAX).toBe(110);
    expect(AGE_ADULT).toBe(16);
    expect(PROTEIN_DEFAULT_G).toBe(110);
    expect(BMI_BANDS).toHaveLength(6);

    expect(isSexForCalc('m')).toBe(true);
    expect(isSexForCalc('f')).toBe(true);
    expect(isSexForCalc('na')).toBe(false);
    expect(isSexForCalc(null)).toBe(false);
    expect(isSexForCalc(undefined)).toBe(false);

    expect(isGoalType('lose')).toBe(true);
    expect(isGoalType('gain')).toBe(true);
    expect(isGoalType('keep')).toBe(true);
    expect(isGoalType('cut')).toBe(false);

    expect(isPaceMode('sus')).toBe(true);
    expect(isPaceMode('own')).toBe(true);
    expect(isPaceMode('kcal')).toBe(true);
    expect(isPaceMode('fast')).toBe(false);

    expect(clampNumber(5, 10, 20)).toBe(10);
    expect(clampNumber(15, 10, 20)).toBe(15);
    expect(clampNumber(25, 10, 20)).toBe(20);
  });
});

describe('BMI, inverse kgOf, bands, body-metric limits, loseBlocked, and minTargetWeight (E17a)', () => {
  it('computes BMI and inverse kgOf accurately and rejects invalid inputs', () => {
    expect(bmiOf(78.4, 175)).toBeCloseTo(25.6, 5);
    expect(kgOf(18.5, 175)).toBeCloseTo(56.65625, 5);
    expect(kgOf(0, 175)).toBe(0);

    expect(bmiOf(0, 175)).toBeNull();
    expect(bmiOf(-10, 175)).toBeNull();
    expect(bmiOf(70, 0)).toBeNull();
    expect(bmiOf(Number.NaN, 175)).toBeNull();
    expect(bmiOf(70, Number.POSITIVE_INFINITY)).toBeNull();

    expect(kgOf(-1, 175)).toBeNull();
    expect(kgOf(20, 0)).toBeNull();
    expect(kgOf(Number.NaN, 175)).toBeNull();
    expect(kgOf(20, Number.NaN)).toBeNull();
  });

  it('maps BMI values to all 6 WHO bands at exact boundaries', () => {
    const cases: Array<[number, string | null]> = [
      [-0.1, null],
      [Number.NaN, null],
      [Number.POSITIVE_INFINITY, null],
      [0, 'under'],
      [18.49, 'under'],
      [18.5, 'normal'],
      [24.99, 'normal'],
      [25, 'over'],
      [29.99, 'over'],
      [30, 'ob1'],
      [34.99, 'ob1'],
      [35, 'ob2'],
      [39.99, 'ob2'],
      [40, 'ob3'],
      [55, 'ob3'],
    ];

    for (const [bmi, expectedId] of cases) {
      const band = bmiBandOf(bmi);
      expect(band?.id ?? null).toBe(expectedId);
    }
  });

  it('enforces height (140-210 cm), weight (25/40-200 kg), loseBlocked, and BMI 18.5 target floor', () => {
    expect(minWeight('lose')).toBe(40);
    expect(minWeight('gain')).toBe(25);
    expect(minWeight('keep')).toBe(25);

    expect(isValidHeightCm(139.9)).toBe(false);
    expect(isValidHeightCm(140)).toBe(true);
    expect(isValidHeightCm(210)).toBe(true);
    expect(isValidHeightCm(210.1)).toBe(false);
    expect(isValidHeightCm(Number.NaN)).toBe(false);

    expect(isValidWeightKg(24.9)).toBe(false);
    expect(isValidWeightKg(25)).toBe(true);
    expect(isValidWeightKg(25, 'gain')).toBe(true);
    expect(isValidWeightKg(39.9, 'lose')).toBe(false);
    expect(isValidWeightKg(40, 'lose')).toBe(true);
    expect(isValidWeightKg(200, 'lose')).toBe(true);
    expect(isValidWeightKg(200.1, 'keep')).toBe(false);
    expect(isValidWeightKg(Number.NaN, 'lose')).toBe(false);

    // loseBlocked: BMI < 18.5 OR weight < 40 kg (or invalid)
    const loseBlockedCases: Array<[number, number, boolean]> = [
      [56.0, 175, true], // BMI 18.29 < 18.5 even though weight >= 40
      [56.7, 175, false], // BMI 18.51 >= 18.5 and weight >= 40
      [39.9, 145, true], // BMI 18.98 >= 18.5, blocked because weight < 40
      [40.0, 145, false], // BMI 19.02 >= 18.5 and weight >= 40
      [0, 175, true], // invalid input fails closed
    ];
    for (const [weightKg, heightCm, expected] of loseBlockedCases) {
      expect(isLoseBlocked(weightKg, heightCm)).toBe(expected);
    }

    // Target weight floor: BMI 18.5 rounded UP to 0.5 kg
    expect(minTargetWeight(140)).toBe(36.5); // 36.26 -> 36.5
    expect(minTargetWeight(175)).toBe(57.0); // 56.65625 -> 57.0
    expect(minTargetWeight(200)).toBe(74.0); // 74.0 exact -> 74.0
    expect(minTargetWeight(210)).toBe(82.0); // 81.585 -> 82.0
    expect(minTargetWeight(0)).toBeNull();

    expect(clampTargetWeight(50, 175)).toBe(57.0);
    expect(clampTargetWeight(70.24, 175)).toBe(70.2);
    expect(clampTargetWeight(250, 175)).toBe(200);
    expect(clampTargetWeight(Number.NaN, 175)).toBeNull();
    expect(clampTargetWeight(70, 0)).toBeNull();
  });
});

describe('Birth date validation, age derivation, and under-16 hint (E17a)', () => {
  const ref = new Date(2026, 10, 28); // 2026-11-28

  it('derives exact age across before/on/after birthday transitions and default reference date', () => {
    expect(ageFromBirthDate(1984, 3, 15, ref)).toBe(42);
    expect(ageFromBirthDate(2010, 11, 28, ref)).toBe(16); // birthday today
    expect(ageFromBirthDate(2010, 11, 29, ref)).toBe(15); // birthday tomorrow
    expect(ageFromBirthDate(2010, 12, 1, ref)).toBe(15); // next month
    expect(ageFromBirthDate(2000, 1, 1)).toBeGreaterThanOrEqual(26);
  });

  it('validates calendar dates, future dates, 13-110 bounds, and under-16 hint (table test)', () => {
    const cases: Array<
      [
        string | { day: string | number; month: string | number; year: string | number },
        { ok: true; age: number; iso: string; isMinorHint: boolean } | { ok: false; error: string },
      ]
    > = [
      // Valid ages & minor hint boundary (AGE_ADULT = 16)
      [
        { day: 28, month: 11, year: 2013 },
        { ok: true, age: 13, iso: '2013-11-28', isMinorHint: true },
      ],
      [
        '2010-11-29',
        { ok: true, age: 15, iso: '2010-11-29', isMinorHint: true },
      ],
      [
        '2010-11-28',
        { ok: true, age: 16, iso: '2010-11-28', isMinorHint: false },
      ],
      [
        { day: '15', month: '3', year: '1984' },
        { ok: true, age: 42, iso: '1984-03-15', isMinorHint: false },
      ],
      [
        '2000-02-29', // leap year valid
        { ok: true, age: 26, iso: '2000-02-29', isMinorHint: false },
      ],
      [
        '1916-11-28', // exact upper bound 110
        { ok: true, age: 110, iso: '1916-11-28', isMinorHint: false },
      ],
      // Out of range (< 13 or > 110)
      ['2013-11-29', { ok: false, error: 'dob.err.range' }], // age 12
      ['1916-11-27', { ok: false, error: 'dob.err.range' }], // age 110? wait: 1916-11-27 -> age 110; 1915-11-28 -> age 111
      ['1915-11-28', { ok: false, error: 'dob.err.range' }],
      // Future date
      ['2026-11-29', { ok: false, error: 'dob.err.future' }],
      [{ day: 1, month: 1, year: 2030 }, { ok: false, error: 'dob.err.future' }],
      // Invalid calendar dates & malformed inputs
      ['2001-02-29', { ok: false, error: 'dob.err.invalid' }], // non-leap year
      ['2000-04-31', { ok: false, error: 'dob.err.invalid' }],
      ['2000-00-10', { ok: false, error: 'dob.err.invalid' }],
      ['2000-13-10', { ok: false, error: 'dob.err.invalid' }],
      ['not-a-date', { ok: false, error: 'dob.err.invalid' }],
      ['<script>alert(1)</script>', { ok: false, error: 'dob.err.invalid' }],
      [{ day: 'ab', month: '05', year: '1990' }, { ok: false, error: 'dob.err.invalid' }],
      [{ day: '15', month: 'xx', year: '1990' }, { ok: false, error: 'dob.err.invalid' }],
      [{ day: '15', month: '05', year: '90' }, { ok: false, error: 'dob.err.invalid' }],
    ];

    // Fix the 1916-11-27 row check: 1916-11-27 is age 110 (valid), 1915-11-28 is age 111 (range error)
    cases[7] = [
      '1916-11-27',
      { ok: true, age: 110, iso: '1916-11-27', isMinorHint: false },
    ];

    for (const [input, expected] of cases) {
      const result = checkBirthDate(input, ref);
      expect(result).toEqual(expected);
      if (!result.ok) {
        expect(result.error).not.toContain('<script>');
      }
    }

    // Default referenceDate overload works cleanly
    expect(checkBirthDate('1990-05-10').ok).toBe(true);
  });
});

describe('BMR, PAL 1.4 maintenance, kcal floors, pace caps, custom kcal, and protein target (E17a)', () => {
  it('requires sexForCalc of m or f and rejects missing or na without emitting targets', () => {
    const invalidSexes: SexForCalcInput[] = ['na', null, undefined];
    for (const sexForCalc of invalidSexes) {
      expect(kcalFloor(sexForCalc)).toBeNull();
      expect(calcKcalSafe(1600, sexForCalc)).toBeNull();
      expect(
        calcBmr({ weightKg: 75, heightCm: 175, age: 35, sexForCalc }),
      ).toEqual({ ok: false, error: 'health.err.sex_required' });
      expect(
        calcMaintenanceKcal({ weightKg: 75, heightCm: 175, age: 35, sexForCalc }),
      ).toEqual({ ok: false, error: 'health.err.sex_required' });
      expect(
        calcGoalTargets({
          weightKg: 75,
          heightCm: 175,
          age: 35,
          sexForCalc,
          goal: 'lose',
          paceMode: 'sus',
        }),
      ).toEqual({ ok: false, error: 'health.err.sex_required' });
    }
  });

  it('computes Mifflin-St Jeor BMR, PAL 1.4 maintenance, kcalFloor, and kcalSafe accurately', () => {
    expect(kcalFloor('m')).toBe(1500);
    expect(kcalFloor('f')).toBe(1200);

    // Male: 10*78.4 + 6.25*175 - 5*42 + 5 = 784 + 1093.75 - 210 + 5 = 1672.75
    const maleBmr = calcBmr({
      weightKg: 78.4,
      heightCm: 175,
      age: 42,
      sexForCalc: 'm',
    });
    expect(maleBmr).toEqual({ ok: true, bmr: 1672.75 });

    const maleMaint = calcMaintenanceKcal({
      weightKg: 78.4,
      heightCm: 175,
      age: 42,
      sexForCalc: 'm',
    });
    expect(maleMaint).toEqual({
      ok: true,
      bmr: 1672.75,
      pal: 1.4,
      maintenanceRaw: 1672.75 * 1.4,
      maintenanceRounded: 2350, // 2341.85 -> 2350
    });

    // Female: 10*60 + 6.25*165 - 5*30 - 161 = 600 + 1031.25 - 150 - 161 = 1320.25
    const femaleBmr = calcBmr({
      weightKg: 60,
      heightCm: 165,
      age: 30,
      sexForCalc: 'f',
    });
    expect(femaleBmr).toEqual({ ok: true, bmr: 1320.25 });

    // kcalSafe: max(floor, ceil(bmr / 50) * 50)
    expect(calcKcalSafe(1672.75, 'm')).toBe(1700); // ceil(1672.75/50)*50 = 1700 > 1500
    expect(calcKcalSafe(1320.25, 'f')).toBe(1350); // ceil(1320.25/50)*50 = 1350 > 1200
    expect(calcKcalSafe(1120, 'f')).toBe(1200); // floor 1200 > 1150
    expect(calcKcalSafe(1400, 'm')).toBe(1500); // floor 1500 > 1400
    expect(calcKcalSafe(0, 'm')).toBeNull();
    expect(calcKcalSafe(Number.NaN, 'f')).toBeNull();

    // Invalid body metrics rejected
    expect(
      calcBmr({ weightKg: 70, heightCm: 130, age: 30, sexForCalc: 'm' }),
    ).toEqual({ ok: false, error: 'health.err.invalid_body_metrics' });
    expect(
      calcBmr({ weightKg: 20, heightCm: 170, age: 30, sexForCalc: 'm' }),
    ).toEqual({ ok: false, error: 'health.err.invalid_body_metrics' });
    expect(
      calcBmr({ weightKg: 70, heightCm: 170, age: 12, sexForCalc: 'm' }),
    ).toEqual({ ok: false, error: 'health.err.invalid_body_metrics' });
    expect(
      calcBmr({ weightKg: 70, heightCm: 170, age: 111, sexForCalc: 'm' }),
    ).toEqual({ ok: false, error: 'health.err.invalid_body_metrics' });
    expect(
      calcBmr({ weightKg: 70, heightCm: 170, age: 30.5, sexForCalc: 'm' }),
    ).toEqual({ ok: false, error: 'health.err.invalid_body_metrics' });
  });

  it('computes sustainable rates, lose safe pace caps, verdicts, and protein targets', () => {
    expect(calcSustainableRate('keep', 80)).toBe(0);
    expect(calcSustainableRate('gain', 80)).toBe(0.25);
    expect(calcSustainableRate('lose', 45)).toBe(0.25); // clamped up to 0.25
    expect(calcSustainableRate('lose', 78.4)).toBe(0.4); // 0.392 -> 0.40
    expect(calcSustainableRate('lose', 120)).toBe(0.5); // clamped down to 0.50

    expect(calcLoseSafePaceCap(60)).toBeCloseTo(0.6, 5); // 1% of 60 = 0.6 < 0.75
    expect(calcLoseSafePaceCap(90)).toBe(0.75); // capped at 0.75

    // Pace verdicts
    expect(evaluatePaceVerdict('keep', 0, 75)).toBeNull();
    expect(evaluatePaceVerdict('lose', 0.4, 75)).toBe('ok');
    expect(evaluatePaceVerdict('lose', 0.6, 75)).toBe('warn');
    expect(evaluatePaceVerdict('lose', 0.8, 75)).toBe('bad');
    expect(evaluatePaceVerdict('lose', 0.65, 60)).toBe('bad'); // > 1% of 60 kg
    expect(evaluatePaceVerdict('gain', 0.3, 75)).toBe('ok');
    expect(evaluatePaceVerdict('gain', 0.45, 75)).toBe('warn');
    expect(evaluatePaceVerdict('gain', 0.6, 75)).toBe('bad');

    // Protein helper (60-200 g, default 110, step 10)
    expect(normalizeProteinTarget()).toBe(110);
    expect(normalizeProteinTarget(Number.NaN)).toBe(110);
    expect(normalizeProteinTarget(40)).toBe(60);
    expect(normalizeProteinTarget(124)).toBe(120);
    expect(normalizeProteinTarget(126)).toBe(130);
    expect(normalizeProteinTarget(260)).toBe(200);
  });

  it('enforces hard 800 floor, kcalSafe confirmation, and gain-cap ceiling on custom kcal', () => {
    // Max custom kcal capped by gain cap (0.75 * 1100 = 825) and overall 4,500 ceiling
    expect(calcCustomKcalMax(2341.85)).toBe(3150); // floor((2341.85 + 825)/50)*50 = 3150
    expect(calcCustomKcalMax(4200)).toBe(4500); // capped at KCAL_CUSTOM_MAX

    // Below hard floor -> clamped to 800, unconfirmed -> held at kcalSafe (1700)
    const unconfirmedLow = evaluateCustomKcal({
      requestedKcal: 600,
      maintenanceRaw: 2341.85,
      kcalSafe: 1700,
      confirmedAtKcal: null,
    });
    expect(unconfirmedLow.clamped).toBe(800);
    expect(unconfirmedLow.atHardFloor).toBe(true);
    expect(unconfirmedLow.belowSafe).toBe(true);
    expect(unconfirmedLow.confirmed).toBe(false);
    expect(unconfirmedLow.awaitingMedicalConfirmation).toBe(true);
    expect(unconfirmedLow.effective).toBe(1700);
    expect(unconfirmedLow.surplusCapped).toBe(false);

    // Confirmed at 1200 -> 1200 becomes effective
    const confirmed1200 = evaluateCustomKcal({
      requestedKcal: 1200,
      maintenanceRaw: 2341.85,
      kcalSafe: 1700,
      confirmedAtKcal: 1200,
    });
    expect(confirmed1200.belowSafe).toBe(true);
    expect(confirmed1200.confirmed).toBe(true);
    expect(confirmed1200.awaitingMedicalConfirmation).toBe(false);
    expect(confirmed1200.effective).toBe(1200);

    // Lowering below previously confirmed 1200 to 1000 requires re-confirmation
    const loweredBelowConfirmed = evaluateCustomKcal({
      requestedKcal: 1000,
      maintenanceRaw: 2341.85,
      kcalSafe: 1700,
      confirmedAtKcal: 1200,
    });
    expect(loweredBelowConfirmed.confirmed).toBe(false);
    expect(loweredBelowConfirmed.effective).toBe(1700);

    // Extreme surplus above gain cap is capped
    const extremeSurplus = evaluateCustomKcal({
      requestedKcal: 4000,
      maintenanceRaw: 2341.85,
      kcalSafe: 1700,
    });
    expect(extremeSurplus.surplusCapped).toBe(true);
    expect(extremeSurplus.clamped).toBe(3150);
    expect(extremeSurplus.effective).toBe(3150);
    expect(extremeSurplus.signedKcalRate).toBeLessThanOrEqual(0.75);
  });

  it('calculates end-to-end goal targets across sustainable, own, floor-limited, gain, keep, and custom kcal modes', () => {
    // 1. Prototype reference male: 78.4 kg, 175 cm, age 42, m, lose sustainable (0.4 kg/w)
    const susLose = calcGoalTargets({
      weightKg: 78.4,
      heightCm: 175,
      age: 42,
      sexForCalc: 'm',
      goal: 'lose',
      paceMode: 'sus',
    });
    expect(susLose.ok).toBe(true);
    if (susLose.ok) {
      expect(susLose.pal).toBe(1.4);
      expect(susLose.kcalFloor).toBe(1500);
      expect(susLose.kcalSafe).toBe(1700);
      expect(susLose.pace.effectiveRate).toBe(0.4);
      expect(susLose.pace.limited).toBe(false);
      expect(susLose.pace.verdict).toBe('ok');
      expect(susLose.goalKcal).toBe(1900); // round((2341.85 - 440)/50)*50 = 1900
      expect(susLose.minTargetWeightKg).toBe(57);
      expect(susLose.proteinTargetG).toBe(110);
      expect(susLose.customKcal).toBeNull();
    }

    // 2. Floor-limited lose pace: small woman where 0.5 kg/w would undercut 1,200 kcal floor
    const floorLimited = calcGoalTargets({
      weightKg: 48,
      heightCm: 150,
      age: 55,
      sexForCalc: 'f',
      goal: 'lose',
      paceMode: 'own',
      ownRateKgPerWeek: 0.5,
      proteinTargetG: 130,
    });
    expect(floorLimited.ok).toBe(true);
    if (floorLimited.ok) {
      expect(floorLimited.pace.wantedRate).toBe(0.5);
      expect(floorLimited.pace.effectiveRate).toBe(0.15);
      expect(floorLimited.pace.limited).toBe(true);
      expect(floorLimited.pace.exceedsSafeLoseCap).toBe(true); // 0.5 > 0.48 (1% of 48 kg)
      expect(floorLimited.goalKcal).toBe(1200);
      expect(floorLimited.proteinTargetG).toBe(130);
    }

    // 3. Lose own rate above 1.0 kg/week cap gets clamped and flagged
    const overLoseCap = calcGoalTargets({
      weightKg: 95,
      heightCm: 180,
      age: 35,
      sexForCalc: 'm',
      goal: 'lose',
      paceMode: 'own',
      ownRateKgPerWeek: 1.5,
    });
    expect(overLoseCap.ok).toBe(true);
    if (overLoseCap.ok) {
      expect(overLoseCap.pace.wantedRate).toBe(1.0);
      expect(overLoseCap.pace.exceedsMaxCap).toBe(true);
      expect(overLoseCap.pace.exceedsSafeLoseCap).toBe(true);
      expect(overLoseCap.pace.verdict).toBe('bad');
    }

    // 4. Own mode without explicit ownRateKgPerWeek falls back to sustainable rate
    const ownFallback = calcGoalTargets({
      weightKg: 80,
      heightCm: 175,
      age: 35,
      sexForCalc: 'm',
      goal: 'lose',
      paceMode: 'own',
    });
    expect(ownFallback.ok).toBe(true);
    if (ownFallback.ok) {
      expect(ownFallback.pace.wantedRate).toBe(0.4);
    }

    // 5. Gain sustainable and gain own capped at 0.75 kg/week
    const gainSus = calcGoalTargets({
      weightKg: 60,
      heightCm: 175,
      age: 25,
      sexForCalc: 'm',
      goal: 'gain',
      paceMode: 'sus',
    });
    expect(gainSus.ok).toBe(true);
    if (gainSus.ok) {
      expect(gainSus.pace.effectiveRate).toBe(0.25);
      expect(gainSus.goalKcal).toBeGreaterThan(gainSus.maintenanceRounded);
    }

    const gainOverCap = calcGoalTargets({
      weightKg: 60,
      heightCm: 175,
      age: 25,
      sexForCalc: 'm',
      goal: 'gain',
      paceMode: 'own',
      ownRateKgPerWeek: 0.9,
    });
    expect(gainOverCap.ok).toBe(true);
    if (gainOverCap.ok) {
      expect(gainOverCap.pace.wantedRate).toBe(0.75);
      expect(gainOverCap.pace.effectiveRate).toBe(0.75);
      expect(gainOverCap.pace.exceedsMaxCap).toBe(true);
      expect(gainOverCap.pace.verdict).toBe('bad');
    }

    // 6. Keep mode coerces 'own' to 'sus' with 0 rate
    const keepOwn = calcGoalTargets({
      weightKg: 70,
      heightCm: 175,
      age: 35,
      sexForCalc: 'm',
      goal: 'keep',
      paceMode: 'own',
      ownRateKgPerWeek: 0.5,
    });
    expect(keepOwn.ok).toBe(true);
    if (keepOwn.ok) {
      expect(keepOwn.pace.mode).toBe('sus');
      expect(keepOwn.pace.effectiveRate).toBe(0);
      expect(keepOwn.pace.verdict).toBeNull();
      expect(keepOwn.goalKcal).toBe(keepOwn.maintenanceRounded);
    }

    // 7. Custom kcal mode across lose, gain, and keep
    const customLoseConfirmed = calcGoalTargets({
      weightKg: 78.4,
      heightCm: 175,
      age: 42,
      sexForCalc: 'm',
      goal: 'lose',
      paceMode: 'kcal',
      customKcal: 1200,
      confirmedAtKcal: 1200,
    });
    expect(customLoseConfirmed.ok).toBe(true);
    if (customLoseConfirmed.ok) {
      expect(customLoseConfirmed.goalKcal).toBe(1200);
      expect(customLoseConfirmed.pace.exceedsSafeLoseCap).toBe(true);
      expect(customLoseConfirmed.pace.exceedsMaxCap).toBe(true); // ~1.04 kg/w > 1.0
      expect(customLoseConfirmed.customKcal?.confirmed).toBe(true);
    }

    const customGainCapped = calcGoalTargets({
      weightKg: 60,
      heightCm: 175,
      age: 25,
      sexForCalc: 'm',
      goal: 'gain',
      paceMode: 'kcal',
      customKcal: 4200,
    });
    expect(customGainCapped.ok).toBe(true);
    if (customGainCapped.ok) {
      expect(customGainCapped.customKcal?.surplusCapped).toBe(true);
      expect(customGainCapped.pace.exceedsMaxCap).toBe(true);
      expect(customGainCapped.goalKcal).toBe(customGainCapped.customKcalMax);
    }

    const customKeep = calcGoalTargets({
      weightKg: 70,
      heightCm: 175,
      age: 35,
      sexForCalc: 'm',
      goal: 'keep',
      paceMode: 'kcal',
      customKcal: 2250,
    });
    expect(customKeep.ok).toBe(true);
    if (customKeep.ok) {
      expect(customKeep.pace.wantedRate).toBe(0);
      expect(customKeep.pace.verdict).toBeNull();
    }

    // 8. Blocked lose, invalid goal/paceMode, missing customKcal
    expect(
      calcGoalTargets({
        weightKg: 50,
        heightCm: 175,
        age: 30,
        sexForCalc: 'f',
        goal: 'lose',
        paceMode: 'sus',
      }),
    ).toEqual({ ok: false, error: 'health.err.lose_blocked' });

    expect(
      calcGoalTargets({
        weightKg: 70,
        heightCm: 175,
        age: 30,
        sexForCalc: 'm',
        goal: 'invalid' as GoalType,
        paceMode: 'sus',
      }),
    ).toEqual({ ok: false, error: 'health.err.invalid_goal' });

    expect(
      calcGoalTargets({
        weightKg: 70,
        heightCm: 175,
        age: 30,
        sexForCalc: 'm',
        goal: 'lose',
        paceMode: 'invalid' as PaceMode,
      }),
    ).toEqual({ ok: false, error: 'health.err.invalid_pace_mode' });

    expect(
      calcGoalTargets({
        weightKg: 70,
        heightCm: 175,
        age: 30,
        sexForCalc: 'm',
        goal: 'lose',
        paceMode: 'kcal',
      }),
    ).toEqual({ ok: false, error: 'health.err.invalid_custom_kcal' });
  });
});

describe('Safety flags, doctor hints, and goal-dependent copy keys (E17a)', () => {
  it('sets doctorHint on BMI < 18.5, BMI >= 35, age < 16, pregnancy, or ED-risk; pregnancy/ED-risk NEVER set loseBlocked', () => {
    // Healthy adult: no hints, not blocked
    const healthy = evaluateSafetyFlags({
      weightKg: 70,
      heightCm: 175,
      age: 30,
      customKcal: 1900,
      kcalSafe: 1700,
    });
    expect(healthy.doctorHint).toBe(false);
    expect(healthy.doctorHintReasons).toEqual([]);
    expect(healthy.loseBlocked).toBe(false);
    expect(healthy.kcalBelowSafe).toBe(false);
    expect(healthy.kcalAwaitingConfirmation).toBe(false);

    // Owner decision #4: pregnancy & ED-risk raise doctorHint ONLY and do NOT set loseBlocked
    const pregnantUser = evaluateSafetyFlags({
      weightKg: 70,
      heightCm: 175,
      age: 30,
      pregnant: true,
    });
    expect(pregnantUser.doctorHint).toBe(true);
    expect(pregnantUser.pregnant).toBe(true);
    expect(pregnantUser.doctorHintReasons).toEqual(['pregnancy']);
    expect(pregnantUser.loseBlocked).toBe(false);

    const edRiskUser = evaluateSafetyFlags({
      weightKg: 70,
      heightCm: 175,
      age: 30,
      eatingDisorderRisk: true,
    });
    expect(edRiskUser.doctorHint).toBe(true);
    expect(edRiskUser.eatingDisorderRisk).toBe(true);
    expect(edRiskUser.doctorHintReasons).toEqual(['eating_disorder_risk']);
    expect(edRiskUser.loseBlocked).toBe(false);

    // BMI < 17 (very low) + minor + unconfirmed low kcal
    const veryLowMinor = evaluateSafetyFlags({
      weightKg: 48,
      heightCm: 175,
      age: 15,
      customKcal: 1100,
      kcalSafe: 1400,
      medicalSupervisionConfirmed: false,
    });
    expect(veryLowMinor.bmiVeryLow).toBe(true);
    expect(veryLowMinor.bmiUnderweight).toBe(true);
    expect(veryLowMinor.loseBlocked).toBe(true);
    expect(veryLowMinor.isMinor).toBe(true);
    expect(veryLowMinor.doctorHint).toBe(true);
    expect(veryLowMinor.doctorHintReasons).toEqual([
      'bmi_very_low',
      'age_under_16',
    ]);
    expect(veryLowMinor.kcalBelowSafe).toBe(true);
    expect(veryLowMinor.kcalAwaitingConfirmation).toBe(true);

    // BMI 17-18.5 (underweight) + confirmed low kcal
    const underweight = evaluateSafetyFlags({
      weightKg: 55,
      heightCm: 175,
      age: 22,
      customKcal: 1200,
      kcalSafe: 1400,
      medicalSupervisionConfirmed: true,
    });
    expect(underweight.bmiVeryLow).toBe(false);
    expect(underweight.bmiUnderweight).toBe(true);
    expect(underweight.loseBlocked).toBe(true);
    expect(underweight.doctorHintReasons).toEqual(['bmi_underweight']);
    expect(underweight.kcalBelowSafe).toBe(true);
    expect(underweight.kcalAwaitingConfirmation).toBe(false);

    // BMI >= 35 (high BMI doctor hint, not loseBlocked)
    const highBmi = evaluateSafetyFlags({
      weightKg: 110,
      heightCm: 175,
      age: 40,
    });
    expect(highBmi.bmiHighRisk).toBe(true);
    expect(highBmi.loseBlocked).toBe(false);
    expect(highBmi.doctorHint).toBe(true);
    expect(highBmi.doctorHintReasons).toEqual(['bmi_high']);

    // Invalid body metrics
    const invalidMetrics = evaluateSafetyFlags({
      weightKg: 0,
      heightCm: 175,
      age: 30,
    });
    expect(invalidMetrics.bmi).toBeNull();
    expect(invalidMetrics.loseBlocked).toBe(true);
    expect(invalidMetrics.doctorHint).toBe(false);
  });

  it('resolves goal-dependent copy keys and NEVER returns lose/deficit wording for goal gain', () => {
    // Gain across all BMI bands & wasLoseBlocked flags: never lose/deficit keys
    for (const bmi of [null, undefined, Number.NaN, 15, 17, 18, 18.5, 24.9, 25, 36]) {
      for (const wasLoseBlocked of [false, true]) {
        const keys = getGoalCopyKeys('gain', { bmi, wasLoseBlocked });
        const serialized = JSON.stringify(keys).toLowerCase();
        expect(serialized).not.toContain('lose');
        expect(serialized).not.toContain('deficit');
        expect(keys.ringLabelKey).toBe('ring.to_target');
        expect(keys.overTargetKey).toBe('ring.target_reached');
        expect(keys.calorieModeKey).toBe('kcal.mode.gain');
      }
    }

    // Specific banner levels and keys
    expect(getGoalCopyKeys('gain', { bmi: 16.2 }).protectionBanner).toEqual({
      level: 2,
      titleKey: 'risk.verylow.title',
      textKey: 'risk.verylow.gain',
      showHelpLink: true,
    });
    expect(
      getGoalCopyKeys('keep', { bmi: 16.2, wasLoseBlocked: false }).protectionBanner,
    ).toEqual({
      level: 2,
      titleKey: 'risk.verylow.title',
      textKey: 'risk.verylow.keep',
      showHelpLink: true,
    });
    expect(
      getGoalCopyKeys('keep', { bmi: 16.2, wasLoseBlocked: true }).protectionBanner,
    ).toEqual({
      level: 2,
      titleKey: 'risk.verylow.title',
      textKey: 'risk.verylow.other',
      showHelpLink: true,
    });
    expect(getGoalCopyKeys('gain', { bmi: 17.8 }).protectionBanner).toEqual({
      level: 1,
      titleKey: 'risk.low.title',
      textKey: 'risk.low.gain',
      showHelpLink: true,
    });
    expect(
      getGoalCopyKeys('keep', { bmi: 17.8, wasLoseBlocked: false }).protectionBanner,
    ).toEqual({
      level: 1,
      titleKey: 'risk.low.title',
      textKey: 'risk.low.keep',
      showHelpLink: true,
    });
    expect(
      getGoalCopyKeys('lose', { bmi: 17.8 }).protectionBanner,
    ).toEqual({
      level: 1,
      titleKey: 'risk.low.title',
      textKey: 'risk.low.other',
      showHelpLink: true,
    });
    expect(getGoalCopyKeys('gain', { bmi: 26 }).protectionBanner).toEqual({
      level: 1,
      titleKey: 'risk.highgain.title',
      textKey: 'risk.highgain.text',
      showHelpLink: false,
    });
    expect(getGoalCopyKeys('lose', { bmi: 26 })).toEqual({
      goalLabelKey: 'goal.lose',
      ringLabelKey: 'ring.left',
      overTargetKey: 'ring.over',
      calorieModeKey: 'kcal.mode.lose',
      protectionBanner: null,
    });
    expect(getGoalCopyKeys('keep')).toEqual({
      goalLabelKey: 'goal.keep',
      ringLabelKey: 'ring.left',
      overTargetKey: 'ring.over',
      calorieModeKey: 'kcal.mode.keep',
      protectionBanner: null,
    });
  });

  it('recomputes targets and safety flags on read from persisted Profile (E17b bridge)', () => {
    const refDate = new Date(2026, 10, 29);

    expect(profilePaceToPaceMode('sustainable')).toBe('sus');
    expect(profilePaceToPaceMode('custom_rate')).toBe('own');
    expect(profilePaceToPaceMode('custom_kcal')).toBe('kcal');

    const baseProfile: Profile = {
      id: 'primary',
      name: '',
      birthDate: '1990-05-15',
      sexForCalc: 'm',
      heightCm: 180,
      currentWeightKg: 82,
      targetWeightKg: 75,
      goal: 'lose',
      pace: 'sustainable',
      proteinTargetG: 130,
      onboardingComplete: true,
    };

    // Sustainable targets computed on read (with explicit and default referenceDate)
    const sus = computeProfileTargets(baseProfile, refDate);
    expect(sus.ok).toBe(true);
    if (sus.ok) {
      expect(sus.pal).toBe(PAL_FIXED);
      expect(sus.proteinTargetG).toBe(130);
    }
    expect(computeProfileTargets(baseProfile).ok).toBe(true);

    // Missing sexForCalc -> health.err.sex_required
    expect(
      computeProfileTargets({ ...baseProfile, sexForCalc: undefined }, refDate),
    ).toEqual({ ok: false, error: 'health.err.sex_required' });

    // Incomplete metrics -> health.err.incomplete_profile
    expect(
      computeProfileTargets({ ...baseProfile, birthDate: undefined }, refDate),
    ).toEqual({ ok: false, error: 'health.err.incomplete_profile' });
    expect(
      computeProfileTargets({ ...baseProfile, heightCm: undefined }, refDate),
    ).toEqual({ ok: false, error: 'health.err.incomplete_profile' });
    expect(
      computeProfileTargets(
        { ...baseProfile, currentWeightKg: undefined },
        refDate,
      ),
    ).toEqual({ ok: false, error: 'health.err.incomplete_profile' });

    // Invalid DOB -> health.err.invalid_body_metrics
    expect(
      computeProfileTargets({ ...baseProfile, birthDate: '2020-01-01' }, refDate),
    ).toEqual({ ok: false, error: 'health.err.invalid_body_metrics' });

    // L1: confirmation requires BOTH customKcalConfirmedAt AND customKcalConfirmedAtKcal (no fallback)
    const confirmedExplicit = computeProfileTargets(
      {
        ...baseProfile,
        sexForCalc: 'f',
        pace: 'custom_kcal',
        customKcal: 1100,
        customKcalConfirmedAt: '2026-11-28T10:00:00Z',
        customKcalConfirmedAtKcal: 1100,
      },
      refDate,
    );
    expect(confirmedExplicit.ok).toBe(true);
    if (confirmedExplicit.ok) {
      expect(confirmedExplicit.goalKcal).toBe(1100);
    }

    // Timestamp without confirmedAtKcal does NOT fall back to customKcal -> stays at kcalSafe
    const timestampOnly = computeProfileTargets(
      {
        ...baseProfile,
        sexForCalc: 'f',
        pace: 'custom_kcal',
        customKcal: 1100,
        customKcalConfirmedAt: '2026-11-28T10:00:00Z',
      },
      refDate,
    );
    expect(timestampOnly.ok).toBe(true);
    if (timestampOnly.ok) {
      expect(timestampOnly.goalKcal).toBe(timestampOnly.kcalSafe);
      expect(timestampOnly.customKcal?.awaitingMedicalConfirmation).toBe(true);
    }

    // I1: future confirmation timestamp (> 5 min ahead) is ignored -> stays at kcalSafe
    const futureConfirmed = computeProfileTargets(
      {
        ...baseProfile,
        sexForCalc: 'f',
        pace: 'custom_kcal',
        customKcal: 1100,
        customKcalConfirmedAt: '2026-12-01T10:00:00Z',
        customKcalConfirmedAtKcal: 1100,
      },
      refDate,
    );
    expect(futureConfirmed.ok).toBe(true);
    if (futureConfirmed.ok) {
      expect(futureConfirmed.goalKcal).toBe(futureConfirmed.kcalSafe);
      expect(futureConfirmed.customKcal?.awaitingMedicalConfirmation).toBe(true);
    }

    const confirmedMissingKcal = computeProfileTargets(
      {
        ...baseProfile,
        sexForCalc: 'f',
        pace: 'custom_kcal',
        customKcal: undefined,
        customKcalConfirmedAt: '2026-11-28T10:00:00Z',
        customKcalConfirmedAtKcal: 1100,
      },
      refDate,
    );
    expect(confirmedMissingKcal).toEqual({
      ok: false,
      error: 'health.err.invalid_custom_kcal',
    });

    // evaluateProfileSafety: missing metrics / invalid DOB -> null
    expect(
      evaluateProfileSafety({ ...baseProfile, birthDate: undefined }, refDate),
    ).toBeNull();
    expect(
      evaluateProfileSafety({ ...baseProfile, birthDate: '2099-01-01' }, refDate),
    ).toBeNull();

    // evaluateProfileSafety: normal with default referenceDate
    const normalSafety = evaluateProfileSafety(baseProfile);
    expect(normalSafety?.doctorHint).toBe(false);
    expect(normalSafety?.loseBlocked).toBe(false);

    // evaluateProfileSafety: without sexForCalc and with out-of-range heightCm (bmrRes fails)
    const noSexSafety = evaluateProfileSafety(
      {
        ...baseProfile,
        sexForCalc: undefined,
        pregnancySelfReport: true,
        eatingDisorderRiskSelfReport: true,
      },
      refDate,
    );
    expect(noSexSafety?.doctorHint).toBe(true);
    expect(noSexSafety?.loseBlocked).toBe(false);
    expect(noSexSafety?.doctorHintReasons).toEqual([
      'pregnancy',
      'eating_disorder_risk',
    ]);

    const badHeightSafety = evaluateProfileSafety(
      { ...baseProfile, heightCm: 100 },
      refDate,
    );
    expect(badHeightSafety?.kcalBelowSafe).toBe(false);

    // evaluateProfileSafety: custom_kcal below kcalSafe (unconfirmed, confirmed via pair, unpaired timestamp-only, future timestamp, missing customKcal)
    const belowUnconfirmed = evaluateProfileSafety(
      {
        ...baseProfile,
        pace: 'custom_kcal',
        customKcal: 1200,
      },
      refDate,
    );
    expect(belowUnconfirmed?.kcalBelowSafe).toBe(true);
    expect(belowUnconfirmed?.kcalAwaitingConfirmation).toBe(true);

    const belowConfirmed = evaluateProfileSafety(
      {
        ...baseProfile,
        pace: 'custom_kcal',
        customKcal: 1200,
        customKcalConfirmedAt: '2026-11-28T10:00:00Z',
        customKcalConfirmedAtKcal: 1200,
      },
      refDate,
    );
    expect(belowConfirmed?.kcalBelowSafe).toBe(true);
    expect(belowConfirmed?.kcalAwaitingConfirmation).toBe(false);

    const belowUnpairedTimestamp = evaluateProfileSafety(
      {
        ...baseProfile,
        pace: 'custom_kcal',
        customKcal: 1200,
        customKcalConfirmedAt: '2026-11-28T10:00:00Z',
      },
      refDate,
    );
    expect(belowUnpairedTimestamp?.kcalAwaitingConfirmation).toBe(true);

    const belowFutureTimestamp = evaluateProfileSafety(
      {
        ...baseProfile,
        pace: 'custom_kcal',
        customKcal: 1200,
        customKcalConfirmedAt: '2026-12-01T10:00:00Z',
        customKcalConfirmedAtKcal: 1200,
      },
      refDate,
    );
    expect(belowFutureTimestamp?.kcalAwaitingConfirmation).toBe(true);

    const customMissingKcalSafety = evaluateProfileSafety(
      {
        ...baseProfile,
        pace: 'custom_kcal',
        customKcal: undefined,
        customKcalConfirmedAt: '2026-11-28T10:00:00Z',
        customKcalConfirmedAtKcal: 1200,
      },
      refDate,
    );
    expect(customMissingKcalSafety?.kcalBelowSafe).toBe(false);
  });

  it('E17d calcTodayRingSummary computes goal-dependent ring labels, progress, and protein bar across lose, keep, gain, and boundary values', () => {
    // Lose: under target (default uneaten = 0, planned stays separate)
    const loseZero = calcTodayRingSummary({
      goal: 'lose',
      goalKcal: 1900,
      eatenKcal: 0,
      plannedKcal: 1650,
      proteinTargetG: 110,
      eatenProteinG: 0,
      plannedProteinG: 98,
    });
    expect(loseZero).toEqual({
      goal: 'lose',
      goalKcal: 1900,
      eatenKcal: 0,
      plannedKcal: 1650,
      remainingKcal: 1900,
      ringDisplayKcal: 1900,
      kcalProgress: 0,
      overOrReached: false,
      ringLabelKey: 'ring.left',
      plannedRemainingKcal: 250,
      proteinTargetG: 110,
      eatenProteinG: 0,
      plannedProteinG: 98,
      proteinRemainingG: 110,
      proteinProgress: 0,
      proteinMet: false,
    });

    // Lose: over target -> ring.over + clamped progress 1
    const loseOver = calcTodayRingSummary({
      goal: 'lose',
      goalKcal: 1800,
      eatenKcal: 2050,
      plannedKcal: 1800,
      proteinTargetG: 110,
      eatenProteinG: 120,
      plannedProteinG: 110,
    });
    expect(loseOver.ringLabelKey).toBe('ring.over');
    expect(loseOver.ringDisplayKcal).toBe(250);
    expect(loseOver.overOrReached).toBe(true);
    expect(loseOver.kcalProgress).toBe(1);
    expect(loseOver.proteinMet).toBe(true);
    expect(loseOver.proteinRemainingG).toBe(0);
    expect(loseOver.proteinProgress).toBe(1);

    // Keep: exact target -> ring.left with 0 remaining
    const keepExact = calcTodayRingSummary({
      goal: 'keep',
      goalKcal: 2100,
      eatenKcal: 2100,
      plannedKcal: 2100,
      proteinTargetG: 100,
      eatenProteinG: 50,
      plannedProteinG: 100,
    });
    expect(keepExact.ringLabelKey).toBe('ring.left');
    expect(keepExact.ringDisplayKcal).toBe(0);
    expect(keepExact.overOrReached).toBe(false);
    expect(keepExact.proteinProgress).toBe(0.5);

    // Gain: under target -> ring.to_target (never lose/deficit wording)
    const gainUnder = calcTodayRingSummary({
      goal: 'gain',
      goalKcal: 2500,
      eatenKcal: 1100,
      plannedKcal: 2450,
      proteinTargetG: 120,
      eatenProteinG: 60,
      plannedProteinG: 125,
    });
    expect(gainUnder.ringLabelKey).toBe('ring.to_target');
    expect(gainUnder.ringDisplayKcal).toBe(1400);
    expect(gainUnder.overOrReached).toBe(false);

    // Gain: target reached (eaten >= goalKcal) -> ring.target_reached
    const gainReached = calcTodayRingSummary({
      goal: 'gain',
      goalKcal: 2500,
      eatenKcal: 2550,
      plannedKcal: 2550,
      proteinTargetG: 120,
      eatenProteinG: 120,
      plannedProteinG: 120,
    });
    expect(gainReached.ringLabelKey).toBe('ring.target_reached');
    expect(gainReached.ringDisplayKcal).toBe(2550);
    expect(gainReached.overOrReached).toBe(true);
    expect(gainReached.proteinMet).toBe(true);

    // Zero / negative / non-finite defensive handling
    const zeroSafe = calcTodayRingSummary({
      goal: 'gain',
      goalKcal: 0,
      eatenKcal: -100,
      plannedKcal: Number.NaN,
      proteinTargetG: 0,
      eatenProteinG: Number.POSITIVE_INFINITY,
      plannedProteinG: -5,
    });
    expect(zeroSafe.kcalProgress).toBe(0);
    expect(zeroSafe.proteinProgress).toBe(0);
    expect(zeroSafe.proteinMet).toBe(false);
    expect(zeroSafe.ringLabelKey).toBe('ring.to_target');
    expect(zeroSafe.ringDisplayKcal).toBe(0);
  });
});
