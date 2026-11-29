import { useNavigate } from 'react-router';
import { Icon, Screen } from '../components/index.ts';
import {
  checkBirthDate,
  type Goal,
  type ThemePreference,
} from '../domain/index.ts';
import { useI18n, useJournal, useProfile, useTheme } from '../hooks/index.ts';
import type { UiKey } from '../i18n/index.ts';

const GOAL_LABEL_KEYS: Readonly<Record<Goal, UiKey>> = {
  lose: 'goal.lose',
  gain: 'goal.gain',
  keep: 'goal.keep',
};

const THEME_OPTIONS: ReadonlyArray<{
  readonly value: ThemePreference;
  readonly labelKey: UiKey;
}> = [
  { value: 'system', labelKey: 'theme.option.system' },
  { value: 'light', labelKey: 'theme.option.light' },
  { value: 'dark', labelKey: 'theme.option.dark' },
];

/**
 * Profile hub (`#/profil`, issues #34, #79 & #80):
 * Entries for body data, goal & pace, preferences, appearance (theme), language,
 * privacy/backup, health disclaimer, and help & support.
 */
export function ProfilePage() {
  const { lang, meta, t, fmtNumber } = useI18n();
  const { profile, targets } = useProfile();
  const { entries, loading: journalLoading } = useJournal();
  const { preference, setPreference } = useTheme();
  const navigate = useNavigate();

  const dobCheck = profile.birthDate ? checkBirthDate(profile.birthDate) : null;
  const age = dobCheck && dobCheck.ok ? dobCheck.age : null;
  const bodySummary =
    profile.heightCm !== undefined &&
    profile.currentWeightKg !== undefined &&
    age !== null
      ? t('profil.body_data.summary', {
          height: fmtNumber(Math.round(profile.heightCm), 0),
          age,
          weight: fmtNumber(profile.currentWeightKg, 1),
        })
      : t('profil.body_data.empty');

  const goalSummary = targets.ok
    ? t('profil.goal_pace.summary', {
        goal: t(GOAL_LABEL_KEYS[profile.goal]),
        kcal: fmtNumber(targets.goalKcal, 0),
      })
    : t('profil.body_data.empty');

  const latestWeight = entries.length > 0 ? entries[entries.length - 1] : undefined;
  const weightSummary = journalLoading
    ? t('profil.weight_log.empty')
    : latestWeight
      ? t('profil.weight_log.summary', {
          n: entries.length,
          kg: fmtNumber(latestWeight.kg, 1),
        })
      : t('profil.weight_log.empty');

  const prefCount = profile.excludedPreferences?.length ?? 0;
  const prefsSummary =
    prefCount === 0
      ? t('profil.prefs.none')
      : t('profil.prefs.count', { n: prefCount });

  return (
    <Screen header={<h1>{t('profil.profil')}</h1>}>
      <div className="edo-stack">
        {profile.name ? (
          <section
            className="edo-card edo-card-mint edo-row"
            data-testid="profil-name-banner"
          >
            <span className="edo-circ" aria-hidden="true">
              <Icon name="user" />
            </span>
            <div className="edo-grow">
              <b>{profile.name}</b>
              <p className="edo-cap">{goalSummary}</p>
            </div>
          </section>
        ) : null}

        {!profile.onboardingComplete ? (
          <button
            type="button"
            className="edo-btn"
            data-testid="profil-setup-btn"
            onClick={() => navigate('/onboarding')}
          >
            <Icon name="target" size="sm" />
            <span>{t('profil.setup_cta')}</span>
          </button>
        ) : null}

        <div className="edo-stack-sm">
          <p className="edo-grph">{t('profil.sec.body')}</p>
          <section className="edo-card" aria-label={t('profil.sec.body')}>
            <button
              type="button"
              className="edo-set edo-langrow"
              data-testid="profil-daten-btn"
              onClick={() => navigate('/profil/daten')}
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="user" />
              </span>
              <span className="edo-set-tx edo-grow">
                <b>{t('profil.body_data')}</b>
                <small>{bodySummary}</small>
              </span>
              <span className="edo-set-chev" aria-hidden="true">
                <Icon name="chev" />
              </span>
            </button>

            <button
              type="button"
              className="edo-set edo-langrow"
              data-testid="profil-gewicht-btn"
              onClick={() => navigate('/gewicht', { state: { from: 'profil' } })}
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="scale" />
              </span>
              <span className="edo-set-tx edo-grow">
                <b>{t('profil.weight_log')}</b>
                <small>{weightSummary}</small>
              </span>
              <span className="edo-set-chev" aria-hidden="true">
                <Icon name="chev" />
              </span>
            </button>

            <button
              type="button"
              className="edo-set edo-langrow"
              data-testid="profil-ziel-btn"
              onClick={() => navigate('/profil/ziel')}
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="target" />
              </span>
              <span className="edo-set-tx edo-grow">
                <b>{t('profil.goal_pace')}</b>
                <small>{goalSummary}</small>
              </span>
              <span className="edo-set-chev" aria-hidden="true">
                <Icon name="chev" />
              </span>
            </button>

            <button
              type="button"
              className="edo-set edo-langrow"
              data-testid="profil-vorlieben-btn"
              onClick={() => navigate('/profil/vorlieben')}
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="leaf" />
              </span>
              <span className="edo-set-tx edo-grow">
                <b>{t('profil.prefs')}</b>
                <small>{prefsSummary}</small>
              </span>
              <span className="edo-set-chev" aria-hidden="true">
                <Icon name="chev" />
              </span>
            </button>
          </section>
        </div>

        <div className="edo-stack-sm">
          <p className="edo-grph">{t('profil.sec.app')}</p>
          <section
            className="edo-card edo-stack-sm"
            aria-labelledby="profil-theme-heading"
            data-testid="profil-theme-card"
          >
            <h2 id="profil-theme-heading">{t('theme.heading')}</h2>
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
          </section>
          <section className="edo-card" aria-label={t('profil.sec.app')}>
            <button
              type="button"
              className="edo-set edo-langrow"
              data-testid="profil-sprache-btn"
              onClick={() => navigate('/profil/sprache')}
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="globe" />
              </span>
              <span className="edo-set-tx edo-grow">
                <b>{t('profil.sprache')}</b>
                <small>{meta.name || lang.toUpperCase()}</small>
              </span>
              <span className="edo-set-chev" aria-hidden="true">
                <Icon name="chev" />
              </span>
            </button>

            <button
              type="button"
              className="edo-set edo-langrow"
              data-testid="profil-datenschutz-btn"
              onClick={() => navigate('/profil/datenschutz')}
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="shield" />
              </span>
              <span className="edo-set-tx edo-grow">
                <b>{t('profil.datenschutz_und_backup')}</b>
                <small>{t('datenschutz.datenschutz')}</small>
              </span>
              <span className="edo-set-chev" aria-hidden="true">
                <Icon name="chev" />
              </span>
            </button>
          </section>
        </div>

        <div className="edo-stack-sm">
          <p className="edo-grph">{t('profil.sec.info')}</p>
          <section className="edo-card" aria-label={t('profil.sec.info')}>
            <button
              type="button"
              className="edo-set edo-langrow"
              data-testid="profil-rechtliches-btn"
              onClick={() => navigate('/profil/rechtliches')}
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="file" />
              </span>
              <span className="edo-set-tx edo-grow">
                <b>{t('profil.legal')}</b>
                <small>{t('profil.legal.sub')}</small>
              </span>
              <span className="edo-set-chev" aria-hidden="true">
                <Icon name="chev" />
              </span>
            </button>

            <button
              type="button"
              className="edo-set edo-langrow"
              data-testid="profil-hilfe-btn"
              onClick={() => navigate('/profil/hilfe')}
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="heart" />
              </span>
              <span className="edo-set-tx edo-grow">
                <b>{t('profil.help')}</b>
                <small>{t('profil.help.sub')}</small>
              </span>
              <span className="edo-set-chev" aria-hidden="true">
                <Icon name="chev" />
              </span>
            </button>
          </section>
        </div>
      </div>
    </Screen>
  );
}
