import type { UiKey } from '../i18n/index.ts';

export interface ReceivedShareCardProps {
  readonly sid: string;
  readonly from: string;
  readonly lines: readonly string[];
  readonly t: (key: UiKey, vars?: Record<string, string | number>) => string;
  /** Hide the unverified line when the shared-link banner already shows it. */
  readonly hideUnverified?: boolean;
}

/**
 * View-only landing card for a share stored on this device.
 * The sender name is unverified text. There is no take-over action.
 */
export function ReceivedShareCard({
  sid,
  from,
  lines,
  t,
  hideUnverified = false,
}: ReceivedShareCardProps) {
  const name = from.trim();
  return (
    <section
      className="edo-card edo-card-mint edo-stack-sm"
      data-testid="received-share-card"
      data-received-card-sid={sid}
    >
      <h2>{name ? t('recv.card.title', { name }) : t('recv.card.anon')}</h2>
      <p className="edo-cap">{t('recv.card.view')}</p>
      {lines.map((line) => (
        <p key={line} className="edo-cap">
          <bdi>{line}</bdi>
        </p>
      ))}
      {hideUnverified ? null : <p className="edo-cap">{t('sh.rx.unverified')}</p>}
    </section>
  );
}
