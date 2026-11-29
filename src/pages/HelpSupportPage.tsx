import { useNavigate } from 'react-router';
import { Icon, Screen } from '../components/index.ts';
import { useI18n } from '../hooks/index.ts';

/**
 * Help and support screen (`#/profil/hilfe`, prototype screen `hilfe`).
 * Contains ONLY the already drafted Switzerland support entries (143, PEP, AES);
 * no new hotlines are invented.
 */
export function HelpSupportPage() {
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
            onClick={() => void navigate(-1)}
          >
            <Icon name="left" />
          </button>
          <h1 className="edo-grow">{t('profil.help')}</h1>
        </div>
      }
    >
      <div className="edo-stack" data-testid="help-support-page">
        <section className="edo-card edo-card-mint edo-stack-sm">
          <div className="edo-row">
            <Icon name="heart" size="sm" />
            <h2>{t('hilfe.intro_title')}</h2>
          </div>
          <p>{t('hilfe.intro_text')}</p>
        </section>

        <section className="edo-card edo-stack-sm">
          <h2>{t('hilfe.143.title')}</h2>
          <p className="edo-cap">{t('hilfe.143.text')}</p>
        </section>

        <section className="edo-card edo-stack-sm">
          <h2>{t('hilfe.pep.title')}</h2>
          <p className="edo-cap">{t('hilfe.pep.text')}</p>
        </section>

        <section className="edo-card edo-stack-sm">
          <h2>{t('hilfe.aes.title')}</h2>
          <p className="edo-cap">{t('hilfe.aes.text')}</p>
        </section>

        <p className="edo-cap edo-row">
          <Icon name="lock" size="sm" />
          <span>{t('hilfe.note')}</span>
        </p>
      </div>
    </Screen>
  );
}
