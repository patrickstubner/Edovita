import { useCallback, useMemo } from 'react';
import { Icon, SafetyBanner, StepperCard } from '../components/index.ts';
import {
  KCAL_CUSTOM_MAX,
  KCAL_CUSTOM_STEP,
  KCAL_HARD_FLOOR,
  PACE_GAIN_MAX,
  PACE_LOSE_MAX,
  PACE_RATE_MIN,
  PACE_RATE_STEP,
  PROTEIN_MAX_G,
  PROTEIN_MIN_G,
  PROTEIN_STEP_G,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  minTargetWeight,
  type Pace,
  type Profile,
} from '../domain/index.ts';
import {
  calcSustainableRate,
  computeProfileTargets,
  evaluateProfileSafety,
  kcalFloor,
} from '../health/index.ts';
import { useI18n } from '../hooks/index.ts';
import type { UiKey } from '../i18n/index.ts';
import { HealthSafetyNotices } from './HealthSafetyNotices.tsx';

export interface GoalPaceSectionProps {
  readonly idPrefix: string;
  readonly draft: Profile;
  readonly wasLoseBlocked: boolean;
  readonly showProtein?: boolean;
  readonly onChange: (patch: Partial<Profile>) => void;
  readonly onOpenHelp: () => void;
}

const PACE_OPTIONS: ReadonlyArray<{
  readonly id: Pace;
  readonly titleKey: UiKey;
  readonly subKey: UiKey;
}> = [
  { id: 'sustainable', titleKey: 'pace.sus', subKey: 'pace.opt.sus' },
  { id: 'custom_rate', titleKey: 'pace.own', subKey: 'pace.opt.own' },
  { id: 'custom_kcal', titleKey: 'pace.kcal', subKey: 'pace.opt.kcal' },
];

const MED_SUPERVISED_EXAMPLE_KCAL = 1200;

/**
 * Shared target-weight, pace-mode, custom-kcal, medical-supervision confirmation,
 * and optional protein-target editor used in Onboarding step 3 and Profile -> Goal & pace.
 */
export function GoalPaceSection({
  idPrefix,
  draft,
  wasLoseBlocked,
  showProtein = false,
  onChange,
  onOpenHelp,
}: GoalPaceSectionProps) {
  const { t, fmtNumber } = useI18n();

  const isKeep = draft.goal === 'keep';
  const effectivePace: Pace =
    isKeep && draft.pace === 'custom_rate' ? 'sustainable' : draft.pace;

  const heightCm = draft.heightCm ?? 170;
  const currentWeight = draft.currentWeightKg ?? 70;
  const targetFloor = minTargetWeight(heightCm) ?? WEIGHT_MIN_KG;
  const targetWeightVal = Math.max(
    targetFloor,
    draft.targetWeightKg ??
      (draft.goal === 'lose'
        ? Math.max(targetFloor, Math.round((currentWeight - 5) * 10) / 10)
        : draft.goal === 'gain'
          ? Math.min(WEIGHT_MAX_KG, Math.round((currentWeight + 5) * 10) / 10)
          : currentWeight),
  );

  const maxRate = draft.goal === 'gain' ? PACE_GAIN_MAX : PACE_LOSE_MAX;
  const susRateVal = calcSustainableRate(draft.goal, currentWeight);
  const rateVal = Math.min(
    maxRate,
    Math.max(PACE_RATE_MIN, draft.rateKgPerWeek ?? (susRateVal || 0.25)),
  );

  const sustainableTargets = useMemo(
    () =>
      computeProfileTargets({
        ...draft,
        pace: 'sustainable',
      }),
    [draft],
  );
  const sustainableKcal = sustainableTargets.ok
    ? sustainableTargets.goalKcal
    : 1800;

  const customKcalVal = draft.customKcal ?? sustainableKcal;

  const effectiveDraft = useMemo<Profile>(
    () => ({
      ...draft,
      pace: effectivePace,
      targetWeightKg: isKeep ? currentWeight : targetWeightVal,
      rateKgPerWeek: effectivePace === 'custom_rate' ? rateVal : draft.rateKgPerWeek,
      customKcal: effectivePace === 'custom_kcal' ? customKcalVal : draft.customKcal,
    }),
    [
      currentWeight,
      customKcalVal,
      draft,
      effectivePace,
      isKeep,
      rateVal,
      targetWeightVal,
    ],
  );

  const targets = useMemo(
    () => computeProfileTargets(effectiveDraft),
    [effectiveDraft],
  );
  const safety = useMemo(
    () => evaluateProfileSafety(effectiveDraft),
    [effectiveDraft],
  );

  const fmtWeight = useCallback((v: number) => fmtNumber(v, 1), [fmtNumber]);
  const fmtRate = useCallback((v: number) => fmtNumber(v, 2), [fmtNumber]);
  const fmtInt = useCallback(
    (v: number) => fmtNumber(Math.round(v), 0),
    [fmtNumber],
  );

  const floorVal =
    (draft.sexForCalc ? kcalFloor(draft.sexForCalc) : null) ?? 1200;

  const estimatedWeeks = useMemo(() => {
    if (isKeep || !targets.ok) return null;
    const effRate = targets.pace.effectiveRate;
    if (effRate <= 0.01) return null;
    const diff =
      draft.goal === 'lose'
        ? currentWeight - targetWeightVal
        : targetWeightVal - currentWeight;
    if (diff <= 0.05) return null;
    return Math.max(1, Math.ceil(diff / effRate));
  }, [currentWeight, draft.goal, isKeep, targetWeightVal, targets]);

  const verdict = useMemo((): {
    tone: 'ok' | 'warn' | 'bad';
    titleKey: UiKey;
    textKey: UiKey;
    vars?: Record<string, string>;
  } | null => {
    if (isKeep || !targets.ok) return null;
    const rate = targets.pace.effectiveRate;
    if (draft.goal === 'lose') {
      const maxRec = Math.min(
        0.75,
        Math.round((currentWeight * 0.01) / 0.05) * 0.05,
      );
      if (rate > Math.min(0.75, currentWeight * 0.01)) {
        return {
          tone: 'bad',
          titleKey: 'pace.verdict.bad.title',
          textKey: 'pace.verdict.bad.lose',
          vars: { max: fmtRate(maxRec), sus: fmtRate(susRateVal) },
        };
      }
      if (rate > 0.5) {
        return {
          tone: 'warn',
          titleKey: 'pace.verdict.warn.title',
          textKey: 'pace.verdict.warn.lose',
        };
      }
      return {
        tone: 'ok',
        titleKey: 'pace.verdict.ok.title',
        textKey: 'pace.verdict.ok.lose',
      };
    }
    if (rate > 0.5) {
      return {
        tone: 'bad',
        titleKey: 'pace.verdict.bad.title',
        textKey: 'pace.verdict.bad.gain',
      };
    }
    if (rate > 0.35) {
      return {
        tone: 'warn',
        titleKey: 'pace.verdict.warn.title',
        textKey: 'pace.verdict.warn.gain',
      };
    }
    return {
      tone: 'ok',
      titleKey: 'pace.verdict.ok.title',
      textKey: 'pace.verdict.ok.gain',
    };
  }, [currentWeight, draft.goal, fmtRate, isKeep, susRateVal, targets]);

  const isLowKcal =
    effectivePace === 'custom_kcal' &&
    targets.ok &&
    targets.customKcal !== null &&
    targets.customKcal.belowSafe;
  const isConfirmedLowKcal =
    isLowKcal &&
    targets.ok &&
    targets.customKcal !== null &&
    !targets.customKcal.awaitingMedicalConfirmation;

  const handleCustomKcalChange = (nextKcal: number) => {
    // L1: changing customKcal always clears any prior confirmation stamp
    onChange({
      pace: 'custom_kcal',
      customKcal: nextKcal,
      customKcalConfirmedAt: undefined,
      customKcalConfirmedAtKcal: undefined,
    });
  };

  const handleToggleConfirmation = (checked: boolean) => {
    if (checked) {
      onChange({
        pace: 'custom_kcal',
        customKcal: customKcalVal,
        customKcalConfirmedAt: new Date().toISOString(),
        customKcalConfirmedAtKcal: customKcalVal,
      });
    } else {
      onChange({
        customKcalConfirmedAt: undefined,
        customKcalConfirmedAtKcal: undefined,
      });
    }
  };

  return (
    <div className="edo-stack">
      <HealthSafetyNotices
        goal={draft.goal}
        safety={safety}
        wasLoseBlocked={wasLoseBlocked}
        onOpenHelp={onOpenHelp}
      />

      {!isKeep ? (
        <div className="edo-stack-sm">
          <StepperCard
            id={`${idPrefix}-tweight`}
            label={t('pace.target')}
            unit={t('unit.kg')}
            value={targetWeightVal}
            min={targetFloor}
            max={WEIGHT_MAX_KG}
            step={0.1}
            sliderStep={0.5}
            decimals={1}
            inputMode="decimal"
            holdMode="weight"
            formatValue={fmtWeight}
            decrementLabel={t('step.dec', {
              label: t('pace.target'),
              step: `${fmtWeight(0.1)} ${t('unit.kg')}`,
            })}
            incrementLabel={t('step.inc', {
              label: t('pace.target'),
              step: `${fmtWeight(0.1)} ${t('unit.kg')}`,
            })}
            invalidMessage={t('step.invalid')}
            formatClampedMessage={(v, minStr, maxStr) =>
              t('step.clamped', {
                v,
                unit: t('unit.kg'),
                min: minStr,
                max: maxStr,
              })
            }
            onChange={(nextTarget) => onChange({ targetWeightKg: nextTarget })}
            testIdPrefix="tweight"
          />
          <p className="edo-cap" data-testid="target-floor-note">
            {t('pace.min_target', { kg: fmtWeight(targetFloor) })}
          </p>
        </div>
      ) : effectivePace !== 'custom_kcal' ? (
        <section className="edo-card edo-card-mint edo-stack-sm">
          <b>{t('pace.keep.title')}</b>
          <p className="edo-sub">{t('pace.keep.text')}</p>
        </section>
      ) : null}

      <div
        className="edo-optlist"
        role="group"
        aria-label={t('pace.mode')}
        data-testid="pace-mode-group"
      >
        {PACE_OPTIONS.filter(
          (opt) => !(isKeep && opt.id === 'custom_rate'),
        ).map((opt) => {
          const isSelected = effectivePace === opt.id;
          const titleKey =
            opt.id === 'sustainable' && isKeep ? 'pace.sus.keep' : opt.titleKey;

          return (
            <button
              key={opt.id}
              type="button"
              className={isSelected ? 'edo-opt is-on' : 'edo-opt'}
              aria-pressed={isSelected}
              data-testid={`pace-mode-${opt.id}`}
              onClick={() => {
                if (opt.id === 'custom_kcal') {
                  onChange({
                    pace: 'custom_kcal',
                    customKcal: draft.customKcal ?? sustainableKcal,
                  });
                } else if (opt.id === 'custom_rate') {
                  onChange({
                    pace: 'custom_rate',
                    rateKgPerWeek: rateVal,
                  });
                } else {
                  onChange({ pace: 'sustainable' });
                }
              }}
            >
              <span
                className={isSelected ? 'edo-opt-radio is-on' : 'edo-opt-radio'}
                aria-hidden="true"
              >
                <Icon name="check" size="sm" />
              </span>
              <span className="edo-goal-tx edo-grow">
                <b>{t(titleKey)}</b>
                <small>{t(opt.subKey)}</small>
              </span>
            </button>
          );
        })}
      </div>

      {!isKeep && effectivePace === 'custom_rate' ? (
        <StepperCard
          id={`${idPrefix}-rate`}
          label={t('pace.rate')}
          unit={t('unit.kgweek')}
          value={rateVal}
          min={PACE_RATE_MIN}
          max={maxRate}
          step={PACE_RATE_STEP}
          sliderStep={PACE_RATE_STEP}
          decimals={2}
          inputMode="decimal"
          formatValue={fmtRate}
          decrementLabel={t('step.dec', {
            label: t('pace.rate'),
            step: `${fmtRate(PACE_RATE_STEP)} ${t('unit.kgweek')}`,
          })}
          incrementLabel={t('step.inc', {
            label: t('pace.rate'),
            step: `${fmtRate(PACE_RATE_STEP)} ${t('unit.kgweek')}`,
          })}
          invalidMessage={t('step.invalid')}
          formatClampedMessage={(v, minStr, maxStr) =>
            t('step.clamped', {
              v,
              unit: t('unit.kgweek'),
              min: minStr,
              max: maxStr,
            })
          }
          onChange={(nextRate) => onChange({ rateKgPerWeek: nextRate })}
          testIdPrefix="rate"
        />
      ) : null}

      {effectivePace === 'custom_kcal' ? (
        <StepperCard
          id={`${idPrefix}-kcal`}
          label={t('kcal.label')}
          unit={t('unit.kcalday')}
          value={customKcalVal}
          min={KCAL_HARD_FLOOR}
          max={KCAL_CUSTOM_MAX}
          step={KCAL_CUSTOM_STEP}
          sliderStep={KCAL_CUSTOM_STEP}
          decimals={0}
          inputMode="numeric"
          wideInput
          holdMode="kcal"
          formatValue={fmtInt}
          decrementLabel={t('step.dec', {
            label: t('kcal.label'),
            step: `${fmtInt(KCAL_CUSTOM_STEP)} ${t('unit.kcalday')}`,
          })}
          incrementLabel={t('step.inc', {
            label: t('kcal.label'),
            step: `${fmtInt(KCAL_CUSTOM_STEP)} ${t('unit.kcalday')}`,
          })}
          invalidMessage={t('step.invalid')}
          formatClampedMessage={(v, minStr, maxStr) =>
            t('step.clamped', {
              v,
              unit: t('unit.kcalday'),
              min: minStr,
              max: maxStr,
            })
          }
          onChange={handleCustomKcalChange}
          testIdPrefix="custom-kcal"
        >
          <div className="edo-presets" data-testid="kcal-presets">
            {draft.goal === 'lose' ? (
              <button
                type="button"
                className={
                  customKcalVal === MED_SUPERVISED_EXAMPLE_KCAL
                    ? 'edo-preset is-on'
                    : 'edo-preset'
                }
                aria-pressed={customKcalVal === MED_SUPERVISED_EXAMPLE_KCAL}
                data-testid="kcal-preset-med-1200"
                onClick={() =>
                  handleCustomKcalChange(MED_SUPERVISED_EXAMPLE_KCAL)
                }
              >
                <b>
                  {t('kcal.preset.med', {
                    k: fmtInt(MED_SUPERVISED_EXAMPLE_KCAL),
                  })}
                </b>
                <small>{t('kcal.preset.med.sub')}</small>
              </button>
            ) : null}
            <button
              type="button"
              className={
                customKcalVal === sustainableKcal
                  ? 'edo-preset is-on'
                  : 'edo-preset'
              }
              aria-pressed={customKcalVal === sustainableKcal}
              data-testid="kcal-preset-sustainable"
              onClick={() => handleCustomKcalChange(sustainableKcal)}
            >
              <b>
                {t(isKeep ? 'kcal.preset.need' : 'kcal.preset.sus', {
                  k: fmtInt(sustainableKcal),
                })}
              </b>
            </button>
          </div>
          {customKcalVal <= KCAL_HARD_FLOOR ? (
            <p className="edo-cap" data-testid="kcal-hard-note">
              {t('kcal.hard', { min: fmtInt(KCAL_HARD_FLOOR) })}
            </p>
          ) : null}
        </StepperCard>
      ) : null}

      {targets.ok ? (
        <section
          className="edo-card edo-stack-sm"
          data-testid="pace-result-card"
        >
          <div className="edo-row edo-row-between">
            <span className="edo-cap">{t('pace.row.goal')}</span>
            <b className="edo-big-s" data-testid="pace-effective-kcal">
              {fmtInt(targets.goalKcal)} {t('unit.kcalday')}
            </b>
          </div>
          <div className="edo-row edo-row-between">
            <span className="edo-cap">{t('pace.row.need')}</span>
            <b className="edo-big-s">
              {fmtInt(targets.maintenanceRounded)} {t('unit.kcalday')}
            </b>
          </div>
          {!isKeep ? (
            <div className="edo-row edo-row-between">
              <span className="edo-cap">{t('pace.row.rate')}</span>
              <b className="edo-big-s" data-testid="pace-effective-rate">
                {fmtRate(targets.pace.effectiveRate)} {t('unit.kgweek')}
              </b>
            </div>
          ) : null}
          {estimatedWeeks !== null ? (
            <p className="edo-cap">
              {t('pace.row.weeks', { n: estimatedWeeks })}
            </p>
          ) : null}
        </section>
      ) : null}

      {isLowKcal && targets.ok ? (
        <SafetyBanner
          tone="bad"
          title={t('kcal.low.title')}
          text={t('kcal.low.text', { safe: fmtInt(targets.kcalSafe) })}
          detailsLabel={t('kcal.low.more')}
          detailsText={t('kcal.low.detail', {
            bmr: fmtInt(Math.round(targets.bmr / 10) * 10),
            floor: fmtInt(floorVal),
            safe: fmtInt(targets.kcalSafe),
          })}
          testId="low-kcal-warning"
        >
          <label className="edo-check-row edo-confirm-row">
            <input
              type="checkbox"
              checked={isConfirmedLowKcal}
              data-testid="low-kcal-confirm-checkbox"
              onChange={(e) => handleToggleConfirmation(e.target.checked)}
            />
            <span>{t('kcal.low.confirm')}</span>
          </label>
          {!isConfirmedLowKcal ? (
            <p className="edo-cap" data-testid="low-kcal-pending-note">
              {t('kcal.low.pending', { safe: fmtInt(targets.kcalSafe) })}
            </p>
          ) : null}
        </SafetyBanner>
      ) : null}

      {targets.ok && targets.pace.limited ? (
        <SafetyBanner
          tone="warn"
          title={t('pace.limited.title')}
          text={t('pace.limited.text', {
            floor: fmtInt(floorVal),
            r: fmtRate(targets.pace.effectiveRate),
          })}
          testId="pace-limited-banner"
        />
      ) : null}

      {verdict && effectivePace !== 'custom_kcal' ? (
        <SafetyBanner
          tone={verdict.tone}
          title={t(verdict.titleKey)}
          text={t(verdict.textKey, verdict.vars)}
          testId="pace-verdict-banner"
        />
      ) : null}

      {showProtein ? (
        <StepperCard
          id={`${idPrefix}-protein`}
          label={t('pace.protein')}
          unit={t('unit.gday')}
          value={draft.proteinTargetG}
          min={PROTEIN_MIN_G}
          max={PROTEIN_MAX_G}
          step={PROTEIN_STEP_G}
          sliderStep={PROTEIN_STEP_G}
          decimals={0}
          inputMode="numeric"
          formatValue={fmtInt}
          decrementLabel={t('step.dec', {
            label: t('pace.protein'),
            step: `${PROTEIN_STEP_G} ${t('unit.gday')}`,
          })}
          incrementLabel={t('step.inc', {
            label: t('pace.protein'),
            step: `${PROTEIN_STEP_G} ${t('unit.gday')}`,
          })}
          invalidMessage={t('step.invalid')}
          formatClampedMessage={(v, minStr, maxStr) =>
            t('step.clamped', {
              v,
              unit: t('unit.gday'),
              min: minStr,
              max: maxStr,
            })
          }
          onChange={(nextProtein) => onChange({ proteinTargetG: nextProtein })}
          testIdPrefix="protein"
        />
      ) : null}
    </div>
  );
}
