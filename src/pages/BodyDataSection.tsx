import { useCallback, useMemo, type RefObject } from 'react';
import { DobInputCard, StepperCard } from '../components/index.ts';
import {
  AGE_ADULT,
  HEIGHT_MAX_CM,
  HEIGHT_MIN_CM,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  type DobErrorCode,
  type Profile,
  type SexForCalc,
} from '../domain/index.ts';
import {
  bmiBandOf,
  computeProfileTargets,
  evaluateProfileSafety,
  evaluateSafetyFlags,
  type BmiBandId,
} from '../health/index.ts';
import { useI18n } from '../hooks/index.ts';
import type { UiKey } from '../i18n/index.ts';
import { HealthSafetyNotices } from './HealthSafetyNotices.tsx';

export interface BodyDataSectionProps {
  readonly idPrefix: string;
  readonly draft: Profile;
  readonly wasLoseBlocked: boolean;
  readonly showSexError: boolean;
  readonly sexGroupRef?: RefObject<HTMLDivElement | null>;
  readonly onChange: (patch: Partial<Profile>) => void;
  readonly onOpenHelp: () => void;
}

const BMI_BAND_KEYS: Readonly<Record<BmiBandId, UiKey>> = {
  under: 'bmi.under',
  normal: 'bmi.normal',
  over: 'bmi.over',
  ob1: 'bmi.obese1',
  ob2: 'bmi.obese2',
  ob3: 'bmi.obese3',
};

const GOAL_LABEL_KEYS: Readonly<Record<Profile['goal'], UiKey>> = {
  lose: 'goal.lose',
  gain: 'goal.gain',
  keep: 'goal.keep',
};

const KCAL_MODE_KEYS: Readonly<Record<Profile['goal'], UiKey>> = {
  lose: 'kcal.mode.lose',
  gain: 'kcal.mode.gain',
  keep: 'kcal.mode.keep',
};

const DOB_ERROR_KEYS: Readonly<Record<DobErrorCode, UiKey>> = {
  'dob.err.invalid': 'dob.err.invalid',
  'dob.err.future': 'dob.err.future',
  'dob.err.range': 'dob.err.range',
};

const SEX_OPTIONS: ReadonlyArray<{
  readonly value: SexForCalc;
  readonly labelKey: UiKey;
}> = [
  { value: 'm', labelKey: 'form.sex.m' },
  { value: 'f', labelKey: 'form.sex.f' },
];

/**
 * Shared body-data editor used by Onboarding step 2 and Profile -> Body data.
 * Collects display name (optional), height (±1 cm), locale-ordered DOB,
 * current weight (±0.1 kg), required sex for calculation (`m` | `f`),
 * and optional non-diagnostic pregnancy / ED-risk self-report flags.
 */
export function BodyDataSection({
  idPrefix,
  draft,
  wasLoseBlocked,
  showSexError,
  sexGroupRef,
  onChange,
  onOpenHelp,
}: BodyDataSectionProps) {
  const { locale, t, fmtNumber } = useI18n();

  const heightVal = draft.heightCm ?? 170;
  const weightVal = draft.currentWeightKg ?? 70;

  const safety = useMemo(
    () =>
      evaluateProfileSafety(draft) ??
      evaluateSafetyFlags({
        weightKg: weightVal,
        heightCm: heightVal,
        age: Number.NaN,
        pregnant: draft.pregnancySelfReport,
        eatingDisorderRisk: draft.eatingDisorderRiskSelfReport,
      }),
    [draft, heightVal, weightVal],
  );
  const targets = useMemo(() => computeProfileTargets(draft), [draft]);
  const bmiBand = useMemo(
    () => (safety.bmi !== null ? bmiBandOf(safety.bmi) : null),
    [safety.bmi],
  );

  const fmtHeight = useCallback(
    (v: number) => fmtNumber(Math.round(v), 0),
    [fmtNumber],
  );
  const fmtWeight = useCallback((v: number) => fmtNumber(v, 1), [fmtNumber]);
  const formatDobError = useCallback(
    (code: DobErrorCode, min: number, max: number) =>
      t(DOB_ERROR_KEYS[code], { min, max }),
    [t],
  );
  const formatDobAge = useCallback(
    (age: number) => t('form.dob.age', { n: age }),
    [t],
  );

  const nameId = `${idPrefix}-name`;
  const sexErrId = `${idPrefix}-sex-err`;

  return (
    <div className="edo-stack">
      <div className="edo-card edo-fld">
        <label className="edo-flab" htmlFor={nameId}>
          {t('form.name')}
        </label>
        <input
          id={nameId}
          type="text"
          className="edo-inp"
          maxLength={60}
          autoComplete="nickname"
          placeholder={t('form.name.ph')}
          value={draft.name}
          data-testid="profile-name-input"
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </div>

      <StepperCard
        id={`${idPrefix}-height`}
        label={t('form.height')}
        unit={t('unit.cm')}
        value={heightVal}
        min={HEIGHT_MIN_CM}
        max={HEIGHT_MAX_CM}
        step={1}
        sliderStep={1}
        decimals={0}
        inputMode="numeric"
        formatValue={fmtHeight}
        decrementLabel={t('step.dec', {
          label: t('form.height'),
          step: `1 ${t('unit.cm')}`,
        })}
        incrementLabel={t('step.inc', {
          label: t('form.height'),
          step: `1 ${t('unit.cm')}`,
        })}
        invalidMessage={t('step.invalid')}
        formatClampedMessage={(v, minStr, maxStr) =>
          t('step.clamped', {
            v,
            unit: t('unit.cm'),
            min: minStr,
            max: maxStr,
          })
        }
        onChange={(nextHeight) => onChange({ heightCm: nextHeight })}
        testIdPrefix="height"
      />

      <DobInputCard
        idPrefix={idPrefix}
        locale={locale}
        value={draft.birthDate}
        label={t('form.dob')}
        dayLabel={t('form.dob.day')}
        monthLabel={t('form.dob.month')}
        yearLabel={t('form.dob.year')}
        dayPlaceholder={t('form.dob.ph.day')}
        yearPlaceholder={t('form.dob.ph.year')}
        formatAge={formatDobAge}
        formatError={formatDobError}
        minorHint={t('form.dob.young', { n: AGE_ADULT })}
        onChange={(nextIso) => onChange({ birthDate: nextIso })}
      />

      <StepperCard
        id={`${idPrefix}-weight`}
        label={t('form.weight')}
        unit={t('unit.kg')}
        value={weightVal}
        min={WEIGHT_MIN_KG}
        max={WEIGHT_MAX_KG}
        step={0.1}
        sliderStep={0.5}
        decimals={1}
        inputMode="decimal"
        holdMode="weight"
        formatValue={fmtWeight}
        decrementLabel={t('step.dec', {
          label: t('form.weight'),
          step: `${fmtWeight(0.1)} ${t('unit.kg')}`,
        })}
        incrementLabel={t('step.inc', {
          label: t('form.weight'),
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
        onChange={(nextWeight) => onChange({ currentWeightKg: nextWeight })}
        testIdPrefix="weight"
      />

      <p className="edo-cap">{t('step.hint')}</p>

      <div
        ref={sexGroupRef}
        tabIndex={-1}
        className={
          showSexError ? 'edo-card edo-fld edo-fld-error' : 'edo-card edo-fld'
        }
        data-testid="sex-for-calc-card"
      >
        <div className="edo-stack-sm">
          <b className="edo-flab">{t('form.sex')}</b>
          <p className="edo-cap">{t('form.sex.cap')}</p>
        </div>
        <div
          className="edo-segmented"
          role="group"
          aria-label={t('form.sex')}
          aria-describedby={showSexError ? sexErrId : undefined}
        >
          {SEX_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="edo-seg-btn"
              aria-pressed={draft.sexForCalc === opt.value}
              data-testid={`sex-option-${opt.value}`}
              onClick={() => onChange({ sexForCalc: opt.value })}
            >
              {t(opt.labelKey)}
            </button>
          ))}
        </div>
        <p
          id={sexErrId}
          className="edo-cap edo-fldmsg edo-fldmsg-error"
          role="status"
          aria-live="polite"
          hidden={!showSexError}
          data-testid="sex-required-error"
        >
          {showSexError ? t('form.sex.required') : ''}
        </p>
      </div>

      <section
        className="edo-card edo-stack"
        aria-labelledby={`${idPrefix}-selfreport-heading`}
        data-testid="selfreport-card"
      >
        <div className="edo-stack-sm">
          <h2 id={`${idPrefix}-selfreport-heading`}>
            {t('form.selfreport.title')}
          </h2>
          <p className="edo-cap">{t('form.selfreport.sub')}</p>
        </div>
        <label className="edo-check-row">
          <input
            type="checkbox"
            checked={draft.pregnancySelfReport === true}
            data-testid="selfreport-pregnancy"
            onChange={(e) =>
              onChange({ pregnancySelfReport: e.target.checked })
            }
          />
          <span>{t('form.selfreport.pregnancy')}</span>
        </label>
        <label className="edo-check-row">
          <input
            type="checkbox"
            checked={draft.eatingDisorderRiskSelfReport === true}
            data-testid="selfreport-ed-risk"
            onChange={(e) =>
              onChange({ eatingDisorderRiskSelfReport: e.target.checked })
            }
          />
          <span>{t('form.selfreport.ed_risk')}</span>
        </label>
      </section>

      <HealthSafetyNotices
        goal={draft.goal}
        safety={safety}
        wasLoseBlocked={wasLoseBlocked}
        onOpenHelp={onOpenHelp}
      />

      {safety.bmi !== null && bmiBand ? (
        <section
          className="edo-card edo-card-mint edo-stack"
          data-testid="body-summary-card"
        >
          <div className="edo-row edo-row-between">
            <div>
              <p className="edo-cap">{t('sum.bmi')}</p>
              <div className="edo-big-n" data-testid="summary-bmi-value">
                {fmtNumber(safety.bmi, 1)}
              </div>
            </div>
            <span className="edo-chip" data-testid="summary-bmi-band">
              {t(BMI_BAND_KEYS[bmiBand.id])}
            </span>
          </div>
          {targets.ok ? (
            <p data-testid="summary-kcal-line">
              {t('sum.kcal', {
                need: fmtNumber(targets.maintenanceRounded, 0),
                goal: fmtNumber(targets.goalKcal, 0),
                goalname: t(GOAL_LABEL_KEYS[draft.goal]),
                mode: t(KCAL_MODE_KEYS[draft.goal]),
              })}
            </p>
          ) : null}
          <p className="edo-cap">{t('sum.pal_note')}</p>
        </section>
      ) : null}
    </div>
  );
}
