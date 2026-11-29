const RING_RADIUS = 66;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface CalorieRingCardProps {
  readonly progress: number;
  readonly ringNumberText: string;
  readonly ringLabelText: string;
  readonly ringAriaLabel: string;
  readonly liveSummaryText: string;
  readonly overTone: 'normal' | 'warn' | 'ok';
  readonly targetLabel: string;
  readonly targetValueText: string;
  readonly eatenLabel: string;
  readonly eatenValueText: string;
  readonly plannedLabel: string;
  readonly plannedValueText: string;
  readonly palNoteText: string;
}

/**
 * Pure Today calorie ring and target/eaten/planned breakdown card (E17d, ADR-001 Rule 4).
 * Uses SVG stroke-dasharray (zero inline HTML style attributes, strict CSP compliant).
 */
export function CalorieRingCard({
  progress,
  ringNumberText,
  ringLabelText,
  ringAriaLabel,
  liveSummaryText,
  overTone,
  targetLabel,
  targetValueText,
  eatenLabel,
  eatenValueText,
  plannedLabel,
  plannedValueText,
  palNoteText,
}: CalorieRingCardProps) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const dashArray = `${(RING_CIRCUMFERENCE * clamped).toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`;
  const fgClass =
    overTone === 'warn'
      ? 'edo-ring-fg edo-ring-fg-warn'
      : overTone === 'ok'
        ? 'edo-ring-fg edo-ring-fg-ok'
        : 'edo-ring-fg';

  return (
    <section
      className="edo-card edo-stack-sm"
      aria-label={ringAriaLabel}
      data-testid="today-calorie-ring-card"
    >
      <div className="edo-hero">
        <div
          className="edo-ring-wrap"
          role="img"
          aria-label={ringAriaLabel}
          data-testid="today-calorie-ring"
        >
          <svg
            className="edo-ring-svg"
            viewBox="0 0 160 160"
            aria-hidden="true"
            focusable="false"
          >
            <circle
              className="edo-ring-bg"
              cx="80"
              cy="80"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="14"
            />
            <circle
              className={fgClass}
              cx="80"
              cy="80"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="14"
              strokeLinecap="round"
              strokeDasharray={dashArray}
              data-testid="today-ring-stroke"
            />
          </svg>
          <div className="edo-ring-txt">
            <b data-testid="today-ring-number">{ringNumberText}</b>
            <span className="edo-ring-lbl" data-testid="today-ring-label">
              {ringLabelText}
            </span>
          </div>
        </div>

        <div className="edo-grow edo-stack-sm" role="list">
          <div className="edo-stat" role="listitem" data-testid="today-stat-target">
            <span className="edo-stat-dot edo-stat-dot-target" aria-hidden="true" />
            <div>
              <small>{targetLabel}</small>
              <b>{targetValueText}</b>
            </div>
          </div>
          <div className="edo-stat" role="listitem" data-testid="today-stat-eaten">
            <span className="edo-stat-dot edo-stat-dot-eaten" aria-hidden="true" />
            <div>
              <small>{eatenLabel}</small>
              <b>{eatenValueText}</b>
            </div>
          </div>
          <div className="edo-stat" role="listitem" data-testid="today-stat-planned">
            <span className="edo-stat-dot edo-stat-dot-planned" aria-hidden="true" />
            <div>
              <small>{plannedLabel}</small>
              <b>{plannedValueText}</b>
            </div>
          </div>
        </div>
      </div>

      <p
        className="edo-sr-only"
        role="status"
        aria-live="polite"
        data-testid="today-ring-live"
      >
        {liveSummaryText}
      </p>

      <p className="edo-cap">{palNoteText}</p>
    </section>
  );
}
