import type { AntiInflammatoryStatus } from '../domain/index.ts';
import { AntiInflammatoryBadge } from './AntiInflammatoryBadge.tsx';
import { Icon } from './Icon.tsx';

export interface AntiInflammatoryPanelProps {
  readonly status: AntiInflammatoryStatus;
  readonly heading: string;
  readonly badgeLabel: string;
  readonly badgeAriaLabel: string;
  readonly infoButtonLabel: string;
  readonly reasonsHeading: string;
  readonly reasons: readonly string[];
  readonly statusNote?: string;
  readonly switchLabel: string;
  readonly switchDescription: string;
  readonly adaptedMode: boolean;
  readonly changesHeading: string;
  readonly changeHints: readonly string[];
  readonly onToggleAdapted: () => void;
  readonly onOpenInfo: () => void;
}

/**
 * Recipe detail card for anti-inflammatory guidance:
 * - Status badge + info icon button (general guidance disclaimer)
 * - Reasons list (which ingredient, which rule)
 * - For "fits_with_changes": an accessible switch that toggles the adapted
 *   ingredient list and reveals concrete change hints.
 * - For "not_suitable": shows the status note and concrete change hints
 *   directly (independent of any switch).
 */
export function AntiInflammatoryPanel({
  status,
  heading,
  badgeLabel,
  badgeAriaLabel,
  infoButtonLabel,
  reasonsHeading,
  reasons,
  statusNote,
  switchLabel,
  switchDescription,
  adaptedMode,
  changesHeading,
  changeHints,
  onToggleAdapted,
  onOpenInfo,
}: AntiInflammatoryPanelProps) {
  const canAdapt = status === 'fits_with_changes' && changeHints.length > 0;
  const showHints =
    changeHints.length > 0 &&
    ((canAdapt && adaptedMode) || status === 'not_suitable');

  return (
    <section
      className="edo-card edo-stack edo-ai-panel"
      aria-labelledby="ai-panel-heading"
      data-testid="anti-inflammatory-panel"
      data-ai-status={status}
    >
      <div className="edo-row edo-row-between">
        <div className="edo-row edo-ai-head">
          <h2 id="ai-panel-heading">{heading}</h2>
          <AntiInflammatoryBadge
            status={status}
            label={badgeLabel}
            ariaLabel={badgeAriaLabel}
            testId="ai-detail-badge"
          />
        </div>
        <button
          type="button"
          className="edo-ai-infobtn"
          aria-label={infoButtonLabel}
          data-testid="ai-info-btn"
          onClick={onOpenInfo}
        >
          <Icon name="info" size="sm" />
        </button>
      </div>

      {canAdapt ? (
        <div className="edo-ai-switch-row">
          <div className="edo-grow">
            <span className="edo-ai-switch-title" id="ai-switch-label">
              {switchLabel}
            </span>
            <p className="edo-cap" id="ai-switch-desc">
              {switchDescription}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={adaptedMode}
            aria-labelledby="ai-switch-label"
            aria-describedby="ai-switch-desc"
            className={
              adaptedMode ? 'edo-switch edo-switch-on' : 'edo-switch'
            }
            data-testid="ai-detail-switch"
            onClick={onToggleAdapted}
          >
            <span className="edo-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      ) : statusNote ? (
        <p className="edo-sub" data-testid="ai-status-note">
          {statusNote}
        </p>
      ) : null}

      {showHints ? (
        <div
          className="edo-banner edo-ai-hints"
          role="region"
          aria-labelledby="ai-changes-heading"
          data-testid="ai-change-hints"
        >
          <Icon name="spark" size="sm" />
          <div className="edo-grow edo-stack-sm">
            <b id="ai-changes-heading">{changesHeading}</b>
            <ul className="edo-ai-list">
              {changeHints.map((hint, idx) => (
                <li key={`hint-${idx}`}>{hint}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {reasons.length > 0 ? (
        <div className="edo-stack-sm" data-testid="ai-reasons">
          <h3 className="edo-ai-subh">{reasonsHeading}</h3>
          <ul className="edo-ai-list">
            {reasons.map((reason, idx) => (
              <li key={`reason-${idx}`}>{reason}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
