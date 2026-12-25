import type { AntiInflammatoryStatus } from '../domain/index.ts';

export interface AntiInflammatoryBadgeProps {
  readonly status: AntiInflammatoryStatus;
  readonly label: string;
  readonly ariaLabel: string;
  readonly testId?: string;
}

function toneClass(status: AntiInflammatoryStatus): string {
  if (status === 'fits') {
    return 'edo-ai-badge edo-ai-fits';
  }
  if (status === 'fits_with_changes') {
    return 'edo-ai-badge edo-ai-changes';
  }
  return 'edo-ai-badge edo-ai-not';
}

/**
 * Compact high-contrast colored badge for anti-inflammatory recipe status
 * (green = fits, yellow = fits with changes, grey = not suitable).
 * Includes both a visual indicator dot and clear text label (WCAG 1.4.1 / AA).
 */
export function AntiInflammatoryBadge({
  status,
  label,
  ariaLabel,
  testId,
}: AntiInflammatoryBadgeProps) {
  return (
    <span
      className={toneClass(status)}
      aria-label={ariaLabel}
      data-ai-status={status}
      data-testid={testId}
    >
      <span className="edo-ai-dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
