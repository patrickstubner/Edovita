import { SafetyBanner } from '../components/index.ts';
import type { Goal } from '../domain/index.ts';
import {
  getGoalCopyKeys,
  type SafetyFlags,
} from '../health/index.ts';
import { useI18n } from '../hooks/index.ts';
import type { UiKey } from '../i18n/index.ts';

export interface HealthSafetyNoticesProps {
  readonly goal: Goal;
  readonly safety: SafetyFlags | null;
  readonly wasLoseBlocked?: boolean;
  readonly onOpenHelp: () => void;
}

const PROTECTION_TITLE_KEYS: Readonly<Record<string, UiKey>> = {
  'risk.verylow.title': 'risk.verylow.title',
  'risk.low.title': 'risk.low.title',
  'risk.highgain.title': 'risk.highgain.title',
};

const PROTECTION_TEXT_KEYS: Readonly<Record<string, UiKey>> = {
  'risk.verylow.gain': 'risk.verylow.gain',
  'risk.verylow.keep': 'risk.verylow.keep',
  'risk.verylow.other': 'risk.verylow.other',
  'risk.low.gain': 'risk.low.gain',
  'risk.low.keep': 'risk.low.keep',
  'risk.low.other': 'risk.low.other',
  'risk.highgain.text': 'risk.highgain.text',
};

/**
 * Renders goal-dependent protection banners (from `getGoalCopyKeys`) and non-diagnostic
 * doctor-hint banners (BMI >= 35, age < 16, pregnancy, ED-risk).
 * Never shows lose/deficit wording when `goal === 'gain'`.
 */
export function HealthSafetyNotices({
  goal,
  safety,
  wasLoseBlocked = false,
  onOpenHelp,
}: HealthSafetyNoticesProps) {
  const { t } = useI18n();
  if (!safety) {
    return null;
  }
  const goalCopy = getGoalCopyKeys(goal, {
    bmi: safety.bmi,
    wasLoseBlocked,
  });

  const banner = goalCopy.protectionBanner;
  const titleKey = banner ? PROTECTION_TITLE_KEYS[banner.titleKey] : undefined;
  const textKey = banner ? PROTECTION_TEXT_KEYS[banner.textKey] : undefined;

  const hasBmiHigh = safety.doctorHintReasons.includes('bmi_high');
  const hasMinor = safety.doctorHintReasons.includes('age_under_16');
  const hasPregnancy = safety.doctorHintReasons.includes('pregnancy');
  const hasEdRisk = safety.doctorHintReasons.includes('eating_disorder_risk');

  if (!banner && !hasBmiHigh && !hasMinor && !hasPregnancy && !hasEdRisk) {
    return null;
  }

  return (
    <div className="edo-stack" data-testid="health-safety-notices">
      {banner && titleKey && textKey ? (
        <SafetyBanner
          tone={banner.level === 2 ? 'bad' : 'warn'}
          title={t(titleKey)}
          text={t(textKey)}
          actionLabel={
            banner.showHelpLink ? t('doctor.hint.help_link') : undefined
          }
          onAction={banner.showHelpLink ? onOpenHelp : undefined}
          testId="goal-protection-banner"
        />
      ) : null}

      {hasBmiHigh ? (
        <SafetyBanner
          tone="warn"
          title={t('doctor.hint.title')}
          text={t('doctor.hint.bmi_high')}
          testId="doctor-hint-bmi-high"
        />
      ) : null}

      {hasMinor ? (
        <SafetyBanner
          tone="warn"
          title={t('doctor.hint.title')}
          text={t('doctor.hint.minor')}
          testId="doctor-hint-minor"
        />
      ) : null}

      {hasPregnancy ? (
        <SafetyBanner
          tone="warn"
          title={t('doctor.hint.title')}
          text={t('doctor.hint.pregnancy')}
          testId="doctor-hint-pregnancy"
        />
      ) : null}

      {hasEdRisk ? (
        <SafetyBanner
          tone="warn"
          title={t('doctor.hint.title')}
          text={t('doctor.hint.ed_risk')}
          actionLabel={t('doctor.hint.help_link')}
          onAction={onOpenHelp}
          testId="doctor-hint-ed-risk"
        />
      ) : null}
    </div>
  );
}
