import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon, Screen, Toast } from '../components/index.ts';
import {
  WEIGHT_MIN_LOSE_KG,
  checkBirthDate,
  clampTargetWeight,
  isLoseBlocked,
  isProfileComplete,
  sanitizeProfileName,
  type Profile,
} from '../domain/index.ts';
import { useI18n, useProfile } from '../hooks/index.ts';
import { BodyDataSection } from './BodyDataSection.tsx';

/**
 * Profile body-data editor (`#/profil/daten`, prototype screen `daten`).
 */
export function BodyDataPage() {
  const { profile, loading, saveProfile } = useProfile();

  if (loading) {
    return <Screen>{null}</Screen>;
  }

  return (
    <BodyDataEditorInner
      key="ready"
      initialProfile={{
        ...profile,
        heightCm: profile.heightCm ?? 170,
        currentWeightKg: profile.currentWeightKg ?? 70,
      }}
      onSave={saveProfile}
    />
  );
}

interface BodyDataEditorInnerProps {
  readonly initialProfile: Profile;
  readonly onSave: (next: Profile) => Promise<Profile | null>;
}

function BodyDataEditorInner({
  initialProfile,
  onSave,
}: BodyDataEditorInnerProps) {
  const { t } = useI18n();
  const navigate = useNavigate();

  const [draft, setDraft] = useState<Profile>(initialProfile);
  const [wasLoseBlocked, setWasLoseBlocked] = useState<boolean>(false);
  const [showSexError, setShowSexError] = useState<boolean>(false);
  const [formError, setFormError] = useState<string>('');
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
    }, 3000);
  }, []);

  const handleChange = useCallback(
    (patch: Partial<Profile>) => {
      setFormError('');
      setDraft((prev) => {
        const merged: Profile = { ...prev, ...patch };
        if (patch.sexForCalc !== undefined) {
          setShowSexError(false);
        }
        const h = merged.heightCm ?? 170;
        const w = merged.currentWeightKg ?? 70;
        const blocked = w < WEIGHT_MIN_LOSE_KG || isLoseBlocked(w, h);
        if (merged.goal === 'lose' && blocked) {
          merged.goal = 'keep';
          if (merged.pace === 'custom_rate') {
            merged.pace = 'sustainable';
          }
          setWasLoseBlocked(true);
          showToast(t('goal.lose.blocked_toast'));
        } else if (!blocked) {
          setWasLoseBlocked(false);
        }
        if (merged.targetWeightKg !== undefined && merged.heightCm !== undefined) {
          const clamped = clampTargetWeight(
            merged.targetWeightKg,
            merged.heightCm,
          );
          if (clamped !== null) {
            merged.targetWeightKg = clamped;
          }
        }
        return merged;
      });
    },
    [showToast, t],
  );

  const handleSave = async () => {
    if (saving) return;
    setFormError('');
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
      setFormError(t('form.body.incomplete'));
      return;
    }

    setSaving(true);
    try {
      const candidate: Profile = {
        ...draft,
        name: sanitizeProfileName(draft.name),
        targetWeightKg:
          draft.targetWeightKg ??
          (draft.goal === 'keep' ? draft.currentWeightKg : draft.currentWeightKg),
      };
      candidate.onboardingComplete =
        candidate.onboardingComplete || isProfileComplete(candidate);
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
          <h1 className="edo-grow">{t('profil.body_data')}</h1>
        </div>
      }
      actions={
        <button
          type="button"
          className="edo-btn"
          disabled={saving}
          data-testid="body-data-save-btn"
          onClick={() => void handleSave()}
        >
          <span>{t('profil.save')}</span>
        </button>
      }
      actionsLabel={t('profil.body_data')}
    >
      <div className="edo-stack">
        <BodyDataSection
          idPrefix="daten"
          draft={draft}
          wasLoseBlocked={wasLoseBlocked}
          showSexError={showSexError}
          sexGroupRef={sexGroupRef}
          onChange={handleChange}
          onOpenHelp={() => void navigate('/profil/hilfe')}
        />

        <p
          className="edo-cap edo-fldmsg edo-fldmsg-error"
          role="status"
          aria-live="polite"
          hidden={formError === ''}
          data-testid="body-data-error"
        >
          {formError}
        </p>

        <p className="edo-cap edo-row">
          <Icon name="lock" size="sm" />
          <span>{t('profil.privacy_note')}</span>
        </p>
      </div>
      <Toast message={toast} />
    </Screen>
  );
}
