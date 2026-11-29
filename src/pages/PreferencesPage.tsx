import { useNavigate } from 'react-router';
import { Icon, Screen } from '../components/index.ts';
import { PREFERENCE_TAGS, type PreferenceTag } from '../domain/index.ts';
import { useI18n, useProfile } from '../hooks/index.ts';
import { PREFERENCE_TAG_LABEL_KEYS } from '../i18n/index.ts';

/**
 * Profile dislike preferences editor (`#/profil/vorlieben`, prototype screen `vorlieben`).
 * Reuses the 4 existing `PREFERENCE_TAGS` and persists changes to local `Profile`.
 */
export function PreferencesPage() {
  const { t } = useI18n();
  const { profile, updateProfile } = useProfile();
  const navigate = useNavigate();

  const selected = profile.excludedPreferences ?? [];

  const handleToggle = (tag: PreferenceTag) => {
    const next = selected.includes(tag)
      ? selected.filter((item) => item !== tag)
      : [...selected, tag];
    void updateProfile({
      excludedPreferences: next.length > 0 ? next : undefined,
    });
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
          <h1 className="edo-grow">{t('profil.prefs')}</h1>
        </div>
      }
    >
      <div className="edo-stack">
        <p className="edo-sub">{t('onboarding.prefs.sub')}</p>
        <section className="edo-card edo-stack">
          <h2>{t('pref.g.dislike')}</h2>
          <div
            className="edo-filters"
            role="group"
            aria-label={t('pref.g.dislike')}
          >
            {PREFERENCE_TAGS.map((tag) => {
              const active = selected.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  className={active ? 'edo-fchip edo-fchip-on' : 'edo-fchip'}
                  aria-pressed={active}
                  data-testid={`profil-pref-${tag}`}
                  onClick={() => handleToggle(tag)}
                >
                  {t(PREFERENCE_TAG_LABEL_KEYS[tag])}
                </button>
              );
            })}
          </div>
        </section>
        <p className="edo-cap">{t('detail.allergens.disclaimer')}</p>
      </div>
    </Screen>
  );
}
