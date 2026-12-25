import type { ReceivedScreen } from '../domain/index.ts';
import type { UiKey } from '../i18n/index.ts';
import { Icon } from './Icon.tsx';

export interface SharedLinkBannerProps {
  readonly screen: ReceivedScreen;
  readonly paused: boolean;
  readonly senderLabel: string;
  readonly t: (key: UiKey, vars?: Record<string, string | number>) => string;
}

const ACTIVE_KEYS: Record<ReceivedScreen, UiKey> = {
  rezepte: 'e.landing.active.rezepte',
  plan: 'e.landing.active.plan',
  einkauf: 'e.landing.active.einkauf',
};

const PAUSED_KEYS: Record<ReceivedScreen, UiKey> = {
  rezepte: 'e.landing.paused.rezepte',
  plan: 'e.landing.paused.plan',
  einkauf: 'e.landing.paused.einkauf',
};

/**
 * Landing hint after a share link opens. Copy follows the sender chip:
 * active, paused, or gone. The sender name stays unverified text.
 */
export function SharedLinkBanner({
  screen,
  paused,
  senderLabel,
  t,
}: SharedLinkBannerProps) {
  const bodyKey = paused ? PAUSED_KEYS[screen] : ACTIVE_KEYS[screen];
  return (
    <div
      className={paused ? 'edo-banner edo-banner-warn' : 'edo-banner'}
      role="status"
      data-testid="shared-link-banner"
      data-landing-paused={paused ? 'true' : 'false'}
    >
      <span className="edo-banner-icon" aria-hidden="true">
        <Icon name={paused ? 'pause' : 'qr'} />
      </span>
      <div className="edo-banner-body edo-grow">
        <b className="edo-banner-title">{t('e.landing.title')}</b>
        <p className="edo-banner-text">{t(bodyKey, { name: senderLabel })}</p>
        <p className="edo-cap" data-testid="shared-link-unverified">
          {t('sh.rx.unverified')}
        </p>
      </div>
    </div>
  );
}
