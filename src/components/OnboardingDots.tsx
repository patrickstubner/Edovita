export interface OnboardingDotsProps {
  readonly step: number;
  readonly total: number;
  readonly ariaLabel: string;
}

/** Accessible step progress indicator for onboarding steps 1-4. */
export function OnboardingDots({
  step,
  total,
  ariaLabel,
}: OnboardingDotsProps) {
  return (
    <div
      className="edo-dots"
      role="status"
      aria-label={ariaLabel}
      data-testid="onboarding-dots"
    >
      {Array.from({ length: total }, (_, idx) => {
        const active = idx + 1 === step;
        return (
          <span
            key={idx + 1}
            className={active ? 'edo-dot is-on' : 'edo-dot'}
            aria-hidden="true"
          />
        );
      })}
    </div>
  );
}
