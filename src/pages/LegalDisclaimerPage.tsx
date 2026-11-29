import { useNavigate } from 'react-router';
import { Icon, Screen } from '../components/index.ts';
import { useI18n } from '../hooks/index.ts';

/**
 * Health wellness disclaimer and legal notice (`#/profil/rechtliches`).
 * Based on `design/brief/legal/disclaimer-gesundheit.md` (no medical claims).
 */
export function LegalDisclaimerPage() {
  const { t } = useI18n();
  const navigate = useNavigate();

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
          <h1 className="edo-grow">{t('profil.legal')}</h1>
        </div>
      }
    >
      <div className="edo-stack" data-testid="legal-disclaimer-page">
        <section className="edo-card edo-card-mint edo-stack-sm">
          <div className="edo-row">
            <Icon name="info" size="sm" />
            <h2>{t('disclaimer.title')}</h2>
          </div>
          <p>{t('disclaimer.short')}</p>
        </section>

        <section className="edo-card edo-stack-sm">
          <p>{t('disclaimer.body_limits')}</p>
          <p className="edo-cap">{t('disclaimer.body_allergens')}</p>
        </section>

        <section className="edo-card">
          <button
            type="button"
            className="edo-set edo-langrow"
            data-testid="legal-open-help-btn"
            onClick={() => void navigate('/profil/hilfe')}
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
    </Screen>
  );
}
