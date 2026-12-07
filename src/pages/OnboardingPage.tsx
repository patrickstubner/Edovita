import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Icon,
  OnboardingDots,
  Screen,
  Toast,
} from '../components/index.ts';
import {
  PREFERENCE_TAGS,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_LOSE_KG,
  checkBirthDate,
  clampTargetWeight,
  enforceLoseGoalGuard,
  isLoseBlocked,
  isProfileComplete,
  minTargetWeight,
  sanitizeProfileName,
  screenForReceivedKind,
  type Goal,
  type PreferenceTag,
  type Profile,
} from '../domain/index.ts';
import { useI18n, useJournal, useProfile, useReceivedShares, useTodayDate } from '../hooks/index.ts';
import { PREFERENCE_TAG_LABEL_KEYS } from '../i18n/index.ts';
import { BodyDataSection } from './BodyDataSection.tsx';
import { GoalCardsSection } from './GoalCardsSection.tsx';
import { GoalPaceSection } from './GoalPaceSection.tsx';

type OnboardingStep = 1 | 2 | 3 | 4;

function buildInitialDraft(profile: Profile, stored: boolean): Profile {
  const heightCm = profile.heightCm ?? 170;
  const currentWeightKg = profile.currentWeightKg ?? 70;
  const blocked =
    currentWeightKg < WEIGHT_MIN_LOSE_KG ||
    isLoseBlocked(currentWeightKg, heightCm);
  const initialGoal: Goal = stored
    ? profile.goal
    : blocked
      ? 'keep'
      : 'lose';

  return {
    ...profile,
    goal: initialGoal,
    heightCm,
    currentWeightKg,
  };
}

/**
 * Four-step onboarding wizard (`#/onboarding`, issue #79):
 * 1. Goal (`lose` / `gain` / `keep`, with `loseBlocked` guard)
 * 2. Body data (height ±1 cm, locale-ordered DOB, weight ±0.1 kg, required sex for calculation, optional self-report)
 * 3. Target weight and pace (`sustainable` / `custom_rate` / `custom_kcal` incl. 1'200 kcal example & medical confirmation)
 * 4. Dislike preferences (reusing `PREFERENCE_TAGS`; skipping allowed)
 *
 * The bottom `TabBar` is hidden during `/onboarding` and returns on completion.
 */
export function OnboardingPage() {
  const { profile, stored, loading, reload } = useProfile();
  const { saveProfileWithTodayWeight } = useJournal();
  const { todayKey } = useTodayDate();

  const persist = async (next: Profile): Promise<Profile | null> => {
    const saved = await saveProfileWithTodayWeight(next, todayKey);
    if (saved) {
      await reload();
    }
    return saved;
  };

  if (loading) {
    return <Screen>{null}</Screen>;
  }

  return (
    <OnboardingWizard
      key={stored ? 'stored' : 'fresh'}
      initialProfile={buildInitialDraft(profile, stored)}
      onPersist={persist}
    />
  );
}

interface OnboardingWizardProps {
  readonly initialProfile: Profile;
  readonly onPersist: (next: Profile) => Promise<Profile | null>;
}

function OnboardingWizard({
  initialProfile,
  onPersist,
}: OnboardingWizardProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { openPending } = useReceivedShares();

  const [step, setStep] = useState<OnboardingStep>(1);
  const [draft, setDraft] = useState<Profile>(initialProfile);
  const [wasLoseBlocked, setWasLoseBlocked] = useState<boolean>(false);
  const [showSexError, setShowSexError] = useState<boolean>(false);
  const [stepError, setStepError] = useState<string>('');
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const sexGroupRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    },
    [],
  );

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const currentHeight = draft.heightCm ?? 170;
  const currentWeight = draft.currentWeightKg ?? 70;
  const loseBlockedNow =
    currentWeight < WEIGHT_MIN_LOSE_KG ||
    isLoseBlocked(currentWeight, currentHeight);

  const applyDraftPatch = useCallback(
    (patch: Partial<Profile>) => {
      setStepError('');
      setDraft((prev) => {
        const merged: Profile = { ...prev, ...patch };
        if (patch.sexForCalc !== undefined) {
          setShowSexError(false);
        }

        if (merged.targetWeightKg !== undefined && merged.heightCm !== undefined) {
          const clampedTarget = clampTargetWeight(
            merged.targetWeightKg,
            merged.heightCm,
          );
          if (clampedTarget !== null) {
            merged.targetWeightKg = clampedTarget;
          }
        }

        const guarded = enforceLoseGoalGuard(merged);
        const nextWeight = guarded.currentWeightKg;
        const nextHeight = guarded.heightCm;
        const nextBlocked =
          nextWeight !== undefined &&
          (nextWeight < WEIGHT_MIN_LOSE_KG ||
            (nextHeight !== undefined && isLoseBlocked(nextWeight, nextHeight)));
        if (
          prev.goal === 'lose' &&
          guarded.goal === 'keep' &&
          guarded.goalBeforeLoseBlock === 'lose'
        ) {
          setWasLoseBlocked(true);
          showToast(t('goal.lose.blocked_toast'));
        } else if (!nextBlocked) {
          setWasLoseBlocked(false);
        } else {
          setWasLoseBlocked(guarded.goalBeforeLoseBlock === 'lose');
        }
        return guarded;
      });
    },
    [showToast, t],
  );

  const handleBack = () => {
    setStepError('');
    if (step === 1) {
      void navigate('/');
      return;
    }
    setStep((prev) => (prev - 1) as OnboardingStep);
  };

  const handleNext = () => {
    setStepError('');

    if (step === 1) {
      setStep(2);
      return;
    }

    if (step === 2) {
      if (!draft.sexForCalc) {
        setShowSexError(true);
        sexGroupRef.current?.focus();
        return;
      }
      const dobValid =
        typeof draft.birthDate === 'string' &&
        checkBirthDate(draft.birthDate).ok;
      if (
        !dobValid ||
        draft.heightCm === undefined ||
        draft.currentWeightKg === undefined
      ) {
        setStepError(t('form.body.incomplete'));
        return;
      }

      // Snap initial target weight to >= tMin when moving to step 3
      const floor = minTargetWeight(draft.heightCm) ?? 25;
      const defaultTarget =
        draft.goal === 'lose'
          ? Math.max(floor, Math.round((draft.currentWeightKg - 5) * 10) / 10)
          : draft.goal === 'gain'
            ? Math.min(
                WEIGHT_MAX_KG,
                Math.round((draft.currentWeightKg + 5) * 10) / 10,
              )
            : draft.currentWeightKg;

      const nextTarget =
        draft.targetWeightKg !== undefined
          ? Math.max(floor, draft.targetWeightKg)
          : defaultTarget;

      setDraft((prev) => ({
        ...prev,
        targetWeightKg: nextTarget,
      }));
      setStep(3);
      return;
    }

    if (step === 3) {
      setStep(4);
    }
  };

  const handleTogglePref = (tag: PreferenceTag) => {
    setDraft((prev) => {
      const current = prev.excludedPreferences ?? [];
      const next = current.includes(tag)
        ? current.filter((item) => item !== tag)
        : [...current, tag];
      return {
        ...prev,
        excludedPreferences: next.length > 0 ? next : undefined,
      };
    });
  };

  const finishOnboarding = async (skipPrefs: boolean) => {
    if (saving) return;
    setSaving(true);
    try {
      const finalTarget =
        draft.goal === 'keep'
          ? draft.currentWeightKg
          : draft.targetWeightKg ?? draft.currentWeightKg;

      const candidate: Profile = {
        ...draft,
        name: sanitizeProfileName(draft.name),
        targetWeightKg: finalTarget,
        excludedPreferences: skipPrefs ? undefined : draft.excludedPreferences,
        onboardingComplete: true,
      };
      if (!isProfileComplete(candidate)) {
        setStepError(t('form.body.incomplete'));
        setStep(2);
        return;
      }
      const saved = await onPersist(candidate);
      if (saved) {
        const pending = await openPending();
        const screen = pending ? screenForReceivedKind(pending.value.kind) : null;
        void navigate(screen ? `/${screen}` : '/heute');
      }
    } finally {
      setSaving(false);
    }
  };

  const stepTitle =
    step === 1
      ? t('onboarding.goal.title')
      : step === 2
        ? t('onboarding.body.title')
        : step === 3
          ? t('onboarding.pace.title')
          : t('onboarding.prefs.title');

  const stepSub =
    step === 1
      ? t('onboarding.goal.sub')
      : step === 2
        ? t('onboarding.body.sub')
        : step === 3
          ? t('onboarding.pace.sub')
          : t('onboarding.prefs.sub');

  const selectedPrefs = draft.excludedPreferences ?? [];

  return (
    <Screen
      header={
        <div className="edo-row">
          <button
            type="button"
            className="edo-back-btn"
            aria-label={t('onboarding.back')}
            data-testid="onboarding-back-btn"
            onClick={handleBack}
          >
            <Icon name="left" />
          </button>
          <h1 className="edo-grow">{stepTitle}</h1>
        </div>
      }
      actions={
        step < 4 ? (
          <button
            type="button"
            className="edo-btn"
            data-testid="onboarding-next-btn"
            onClick={handleNext}
          >
            <span>{t('onboarding.next')}</span>
            <Icon name="chev" size="sm" />
          </button>
        ) : (
          <>
            <button
              type="button"
              className="edo-btn"
              disabled={saving}
              data-testid="onboarding-finish-btn"
              onClick={() => void finishOnboarding(false)}
            >
              <span>{t('onboarding.prefs.done')}</span>
            </button>
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              disabled={saving}
              data-testid="onboarding-skip-prefs-btn"
              onClick={() => void finishOnboarding(true)}
            >
              <span>{t('onboarding.prefs.skip')}</span>
            </button>
          </>
        )
      }
      actionsLabel={t('onboarding.actions_label')}
    >
      <div className="edo-stack" data-testid={`onboarding-step-${step}`}>
        <p className="edo-sub">{stepSub}</p>

        {step === 1 ? (
          <>
            <GoalCardsSection
              value={draft.goal}
              loseBlocked={loseBlockedNow}
              onSelect={(goal) => applyDraftPatch({ goal })}
              onLoseBlocked={() => showToast(t('goal.lose.blocked_toast'))}
            />
            <section
              className="edo-card edo-card-mint edo-stack-sm"
              data-testid="onboarding-disclaimer"
            >
              <div className="edo-row">
                <Icon name="info" size="sm" />
                <b>{t('disclaimer.title')}</b>
              </div>
              <p className="edo-cap">{t('disclaimer.short')}</p>
            </section>
          </>
        ) : null}

        {step === 2 ? (
          <BodyDataSection
            idPrefix="ob"
            draft={draft}
            wasLoseBlocked={wasLoseBlocked}
            showSexError={showSexError}
            sexGroupRef={sexGroupRef}
            onChange={applyDraftPatch}
            onOpenHelp={() => void navigate('/profil/hilfe')}
          />
        ) : null}

        {step === 3 ? (
          <GoalPaceSection
            idPrefix="ob"
            draft={draft}
            wasLoseBlocked={wasLoseBlocked}
            onChange={applyDraftPatch}
            onOpenHelp={() => void navigate('/profil/hilfe')}
          />
        ) : null}

        {step === 4 ? (
          <div className="edo-stack">
            <section className="edo-card edo-stack">
              <h2>{t('pref.g.dislike')}</h2>
              <div
                className="edo-filters"
                role="group"
                aria-label={t('pref.g.dislike')}
              >
                {PREFERENCE_TAGS.map((tag) => {
                  const active = selectedPrefs.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      className={active ? 'edo-fchip edo-fchip-on' : 'edo-fchip'}
                      aria-pressed={active}
                      data-testid={`onboarding-pref-${tag}`}
                      onClick={() => handleTogglePref(tag)}
                    >
                      {t(PREFERENCE_TAG_LABEL_KEYS[tag])}
                    </button>
                  );
                })}
              </div>
            </section>
            <p className="edo-cap">{t('detail.allergens.disclaimer')}</p>
          </div>
        ) : null}

        <p
          className="edo-cap edo-fldmsg edo-fldmsg-error"
          role="status"
          aria-live="polite"
          hidden={stepError === ''}
          data-testid="onboarding-step-error"
        >
          {stepError}
        </p>

        <OnboardingDots
          step={step}
          total={4}
          ariaLabel={t('onboarding.step_progress', { step, total: 4 })}
        />
      </div>
      <Toast message={toast} />
    </Screen>
  );
}
