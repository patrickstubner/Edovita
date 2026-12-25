import type { UiKey } from '../i18n/index.ts';

export interface ReceivedShareCardProps {
  readonly sid: string;
  readonly from: string;
  readonly lines: readonly string[];
  readonly t: (key: UiKey, vars?: Record<string, string | number>) => string;
  /** Hide the unverified line when the shared-link banner already shows it. */
  readonly hideUnverified?: boolean;
  readonly title?: string;
  readonly takeLabel?: string;
  readonly removeLabel?: string;
  readonly onTake?: () => void;
  readonly onRemove?: () => void;
}

/**
 * Landing card for a share stored on this device.
 * The sender name is unverified text. Take-over and remove are optional actions.
 */
export function ReceivedShareCard({
  sid,
  from,
  lines,
  t,
  hideUnverified = false,
  title,
  takeLabel,
  removeLabel,
  onTake,
  onRemove,
}: ReceivedShareCardProps) {
  const name = from.trim();
  return (
    <section
      className="edo-card edo-card-mint edo-stack-sm"
      data-testid="received-share-card"
      data-received-card-sid={sid}
    >
      <h2>{title ?? (name ? t('recv.card.title', { name }) : t('recv.card.anon'))}</h2>
      {title && name ? <p className="edo-cap">{t('recv.card.title', { name })}</p> : null}
      {title && !name ? <p className="edo-cap">{t('recv.card.anon')}</p> : null}
      {title ? null : <p className="edo-cap">{t('recv.card.view')}</p>}
      {lines.map((line) => (
        <p key={line} className="edo-cap">
          <bdi>{line}</bdi>
        </p>
      ))}
      {hideUnverified ? null : <p className="edo-cap">{t('sh.rx.unverified')}</p>}
      {onTake || onRemove ? (
        <div className="edo-dialog-stack-actions">
          {onTake && takeLabel ? (
            <button
              type="button"
              className="edo-btn"
              data-testid={`received-take-${sid}`}
              onClick={onTake}
            >
              {takeLabel}
            </button>
          ) : null}
          {onRemove && removeLabel ? (
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              data-testid={`received-remove-${sid}`}
              onClick={onRemove}
            >
              {removeLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
