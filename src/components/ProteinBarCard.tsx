import { Icon } from './Icon.tsx';

export interface ProteinBarCardProps {
  readonly title: string;
  readonly valueText: string;
  readonly eatenG: number;
  readonly targetG: number;
  readonly plannedText: string;
  readonly statusText: string;
  readonly met: boolean;
  readonly recipesCtaLabel?: string;
  readonly onOpenRecipes?: () => void;
}

/**
 * Pure Today protein progress card using native `<progress>` (zero inline styles,
 * built-in ARIA semantics, logical CSS & RTL-safe; E17d, ADR-001 Rule 4).
 */
export function ProteinBarCard({
  title,
  valueText,
  eatenG,
  targetG,
  plannedText,
  statusText,
  met,
  recipesCtaLabel,
  onOpenRecipes,
}: ProteinBarCardProps) {
  const safeMax = Math.max(1, targetG);
  const safeVal = Math.max(0, Math.min(safeMax, eatenG));

  return (
    <section
      className="edo-card edo-stack-sm"
      aria-labelledby="today-protein-heading"
      data-testid="today-protein-card"
    >
      <div className="edo-row edo-row-between">
        <h2 id="today-protein-heading">{title}</h2>
        <b className="edo-big-s" data-testid="today-protein-value">
          {valueText}
        </b>
      </div>

      <progress
        className={met ? 'edo-progress edo-progress-ok' : 'edo-progress'}
        value={safeVal}
        max={safeMax}
        aria-label={`${title}: ${valueText}`}
        data-testid="today-protein-bar"
      />

      <p className="edo-cap" data-testid="today-protein-planned">
        {plannedText}
      </p>
      <p className="edo-cap" data-testid="today-protein-status">
        {statusText}
      </p>

      {!met && recipesCtaLabel && onOpenRecipes ? (
        <div>
          <button
            type="button"
            className="edo-btn edo-btn-secondary edo-btn-compact"
            data-testid="today-protein-recipes-btn"
            onClick={onOpenRecipes}
          >
            <Icon name="utensils" size="sm" />
            <span>{recipesCtaLabel}</span>
          </button>
        </div>
      ) : null}
    </section>
  );
}
