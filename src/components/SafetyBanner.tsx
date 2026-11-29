import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';

export type SafetyBannerTone = 'ok' | 'warn' | 'bad';

export interface SafetyBannerProps {
  readonly tone: SafetyBannerTone;
  readonly title: string;
  readonly text: string;
  readonly detailsLabel?: string;
  readonly detailsText?: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly children?: ReactNode;
  readonly testId?: string;
}

/**
 * Accessible safety / doctor-hint / guidance banner (`ok`, `warn`, `bad`)
 * with optional collapsible `<details>`, action button, and confirmation slot.
 */
export function SafetyBanner({
  tone,
  title,
  text,
  detailsLabel,
  detailsText,
  actionLabel,
  onAction,
  children,
  testId,
}: SafetyBannerProps) {
  const toneClass =
    tone === 'ok'
      ? 'edo-banner edo-banner-ok'
      : tone === 'bad'
        ? 'edo-banner edo-banner-bad'
        : 'edo-banner edo-banner-warn';

  return (
    <div
      className={toneClass}
      role={tone === 'bad' ? 'alert' : 'note'}
      data-testid={testId}
    >
      <span className="edo-banner-icon" aria-hidden="true">
        <Icon name={tone === 'ok' ? 'check' : 'alert'} size="sm" />
      </span>
      <div className="edo-banner-body edo-grow">
        <b className="edo-banner-title">{title}</b>
        <p className="edo-banner-text">{text}</p>
        {detailsLabel && detailsText ? (
          <details className="edo-more">
            <summary>{detailsLabel}</summary>
            <p>{detailsText}</p>
          </details>
        ) : null}
        {actionLabel && onAction ? (
          <button
            type="button"
            className="edo-banner-link"
            onClick={onAction}
          >
            <span>{actionLabel}</span>
            <Icon name="chev" size="sm" />
          </button>
        ) : null}
        {children}
      </div>
    </div>
  );
}
