import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon, Screen, Toast } from '../components/index.ts';
import {
  WEIGHT_MIN_LOSE_KG,
  clampTargetWeight,
  enforceLoseGoalGuard,
  isLoseBlocked,
  isProfileComplete,
  type Profile,
} from '../domain/index.ts';
import { useI18n, useProfile } from '../hooks/index.ts';
import { GoalCardsSection } from './GoalCardsSection.tsx';
import { GoalPaceSection } from './GoalPaceSection.tsx';

/**
 * Profile goal, target weight, pace, custom kcal, and protein editor (`#/profil/ziel`).
 */
export function GoalPacePage() {
  const { profile, loading, saveProfile } = useProfile();

  if (loading) {
    return <Screen>{null}</Screen>;
  }

  return (
    <GoalPaceEditorInner
      key="ready"
      initialProfile={profile}
      onSave={saveProfile}
    />
  );
}

interface GoalPaceEditorInnerProps {
  readonly initialProfile: Profile;
  readonly onSave: (next: Profile) => Promise<Profile | null>;
}

function GoalPaceEditorInner({
  initialProfile,
  onSave,
}: GoalPaceEditorInnerProps) {
  const { t } = useI18n();
  const navigate = useNavigate();

  const [draft, setDraft] = useState<Profile>(initialProfile);
  const [wasLoseBlocked, setWasLoseBlocked] = useState<boolean>(
    initialProfile.goalBeforeLoseBlock === 'lose',
  );
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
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
    }, 3000);
  }, []);

  const heightCm = draft.heightCm ?? 170;
  const weightKg = draft.currentWeightKg ?? 70;
  const loseBlockedNow =
    weightKg < WEIGHT_MIN_LOSE_KG || isLoseBlocked(weightKg, heightCm);

  const handleChange = useCallback(
    (patch: Partial<Profile>) => {
      setDraft((prev) => {
        const merged: Profile = { ...prev, ...patch };
        if (merged.targetWeightKg !== undefined && merged.heightCm !== undefined) {
          const clamped = clampTargetWeight(
            merged.targetWeightKg,
            merged.heightCm,
          );
          if (clamped !== null) {
            merged.targetWeightKg = clamped;
          }
        }
        return enforceLoseGoalGuard(merged);
      });
    },
    [],
  );

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const candidate: Profile = { ...draft };
      if (isProfileComplete(candidate)) {
        candidate.onboardingComplete = true;
      }
      const saved = await onSave(candidate);
      if (saved) {
        showToast(t('profil.saved_toast'));
        void navigate('/profil');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      header={
        <div className="edo-row">
          <button
            type="button"
            className="edo-back-btn"
            aria-label={t('onboarding.back')}
            onClick={() => void navigate('/profil')}
          >
            <Icon name="left" />
          </button>
          <h1 className="edo-grow">{t('profil.goal_pace')}</h1>
        </div>
      }
      actions={
        <button
          type="button"
          className="edo-btn"
          disabled={saving}
          data-testid="goal-pace-save-btn"
          onClick={() => void handleSave()}
        >
          <span>{t('profil.save')}</span>
        </button>
      }
      actionsLabel={t('profil.goal_pace')}
    >
      <div className="edo-stack">
        <GoalCardsSection
          value={draft.goal}
          loseBlocked={loseBlockedNow}
          onSelect={(goal) => {
            setWasLoseBlocked(false);
            handleChange({ goal, goalBeforeLoseBlock: undefined });
          }}
          onLoseBlocked={() => {
            setWasLoseBlocked(true);
            showToast(t('goal.lose.blocked_toast'));
          }}
        />

        <GoalPaceSection
          idPrefix="ziel"
          draft={draft}
          wasLoseBlocked={wasLoseBlocked}
          showProtein
          onChange={handleChange}
          onOpenHelp={() => void navigate('/profil/hilfe')}
        />
      </div>
      <Toast message={toast} />
    </Screen>
  );
}
