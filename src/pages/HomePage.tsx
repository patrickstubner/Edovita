import { Navigate, useNavigate } from 'react-router';
import { isHoldingHomeRedirect } from '../app/receivedLanding.ts';
import { publicUrl } from '../app/publicBase.ts';
import { Icon, Screen } from '../components/index.ts';
import type { ThemePreference } from '../domain/index.ts';
import { useI18n, useProfile, useReceivedShares, useTheme } from '../hooks/index.ts';
import type { UiKey } from '../i18n/index.ts';

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  labelKey: UiKey;
}> = [
  { value: 'system', labelKey: 'theme.option.system' },
  { value: 'light', labelKey: 'theme.option.light' },
  { value: 'dark', labelKey: 'theme.option.dark' },
];

const THEME_NOTE_KEYS: Record<ThemePreference, UiKey> = {
  system: 'theme.system',
  light: 'theme.light',
  dark: 'theme.dark',
};

/**
 * Welcome screen (`#/`):
 * After completed onboarding, redirects directly to `#/heute` (issue #80).
 * Before onboarding, shows theme preference, local-first privacy summary,
 * short wellness disclaimer, and CTAs into onboarding, Recipes, and Today.
 */
export function HomePage() {
  const { preference, effective, setPreference } = useTheme();
  const { t } = useI18n();
  const { profile, loading } = useProfile();
  const { doc, loading: receivedLoading, intent } = useReceivedShares();
  const navigate = useNavigate();
  const pending = doc.landingSid
    ? doc.entries.find((entry) => entry.sid === doc.landingSid)
    : undefined;
  const pendingName = pending?.value.from?.trim() ?? '';

  if (!loading && profile.onboardingComplete) {
    if (receivedLoading || pending || (isHoldingHomeRedirect() && intent)) {
      return null;
    }
    return <Navigate to="/heute" replace />;
  }

  const logoSrc =
    effective === 'dark'
      ? publicUrl('/assets/edovita_logo_dark_transparent.svg')
      : publicUrl('/assets/edovita_logo.svg');

  return (
    <Screen
      actions={
        <>
          <button
            type="button"
            className="edo-btn"
            data-testid="home-onboarding-btn"
            onClick={() => navigate('/onboarding')}
          >
            <Icon name="target" size="sm" />
            <span>
              {profile.onboardingComplete
                ? t('start.edit_profile')
                : t('start.setup_profile')}
            </span>
          </button>
          <div className="edo-actions-row">
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              onClick={() => navigate('/rezepte')}
            >
              <Icon name="utensils" size="sm" />
              <span>{t('rezepte.rezepte')}</span>
            </button>
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              onClick={() => navigate('/heute')}
            >
              <span>{t('start.weiter')}</span>
              <Icon name="chev" size="sm" />
            </button>
          </div>
        </>
      }
      actionsLabel={t('start.actions_label')}
    >
      <div className="edo-stack">
        {pending ? (
          <section
            className="edo-card edo-card-mint edo-stack-sm"
            aria-labelledby="receive-pending-title"
            data-testid="receive-pending"
          >
            <h2 id="receive-pending-title">
              {pendingName
                ? t('recv.pending.title', { name: pendingName })
                : t('recv.pending.anon')}
            </h2>
            <p>{t('recv.pending.text')}</p>
            <p className="edo-cap" data-testid="receive-pending-unverified">
              {t('sh.rx.unverified')}
            </p>
          </section>
        ) : null}

        <div className="edo-logo-wrap">
          <img
            src={logoSrc}
            alt={t('start.logo_alt')}
            className="edo-logo-img"
            width={150}
            height={142}
          />
        </div>

        <div className="edo-center edo-stack">
          <h1>{t('start.willkommen_bei_edovita')}</h1>
          <p className="edo-sub">{t('start.tagline')}</p>
        </div>

        <section className="edo-card edo-stack" aria-labelledby="theme-heading">
          <h2 id="theme-heading">{t('theme.heading')}</h2>
          <div
            className="edo-segmented"
            role="group"
            aria-label={t('theme.choose')}
          >
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="edo-seg-btn"
                aria-pressed={preference === opt.value}
                onClick={() => setPreference(opt.value)}
              >
                {t(opt.labelKey)}
              </button>
            ))}
          </div>
          <p className="edo-cap" data-testid="theme-note">
            {t(THEME_NOTE_KEYS[preference])}
          </p>
        </section>

        <section
          className="edo-card edo-card-mint edo-stack"
          aria-labelledby="privacy-heading"
        >
          <h2 id="privacy-heading">{t('datenschutz.heading')}</h2>
          <ul className="edo-list">
            <li className="edo-list-item">
              <span className="edo-icon-badge" aria-hidden="true">
                <Icon name="shield" size="sm" />
              </span>
              <span className="edo-sub">{t('datenschutz.kein_konto')}</span>
            </li>
            <li className="edo-list-item">
              <span className="edo-icon-badge" aria-hidden="true">
                <Icon name="lock" size="sm" />
              </span>
              <span className="edo-sub">{t('datenschutz.gehoeren_dir')}</span>
            </li>
          </ul>
        </section>

        <section
          className="edo-card edo-stack-sm"
          aria-labelledby="disclaimer-heading"
          data-testid="home-disclaimer"
        >
          <div className="edo-row">
            <Icon name="info" size="sm" />
            <h2 id="disclaimer-heading">{t('disclaimer.title')}</h2>
          </div>
          <p className="edo-cap">{t('disclaimer.short')}</p>
        </section>
      </div>
    </Screen>
  );
}
