import { Icon } from '../components/index.ts';
import type { Goal, IconName } from '../domain/index.ts';
import { useI18n } from '../hooks/index.ts';
import type { UiKey } from '../i18n/index.ts';

export interface GoalCardsSectionProps {
  readonly value: Goal;
  readonly loseBlocked: boolean;
  readonly onSelect: (goal: Goal) => void;
  readonly onLoseBlocked: () => void;
}

const GOAL_ITEMS: ReadonlyArray<{
  readonly id: Goal;
  readonly icon: IconName;
  readonly titleKey: UiKey;
  readonly subKey: UiKey;
}> = [
  {
    id: 'lose',
    icon: 'down',
    titleKey: 'goal.lose',
    subKey: 'goal.lose.sub',
  },
  {
    id: 'gain',
    icon: 'up',
    titleKey: 'goal.gain',
    subKey: 'goal.gain.sub',
  },
  {
    id: 'keep',
    icon: 'eq',
    titleKey: 'goal.keep',
    subKey: 'goal.keep.sub',
  },
];

/**
 * Three-option goal selector (`lose`, `gain`, `keep`).
 * Disables `lose` and triggers an explanation callback when `loseBlocked` is true
 * (BMI < 18.5 or weight < 40 kg).
 */
export function GoalCardsSection({
  value,
  loseBlocked,
  onSelect,
  onLoseBlocked,
}: GoalCardsSectionProps) {
  const { t } = useI18n();

  return (
    <div
      className="edo-stack"
      role="group"
      aria-label={t('onboarding.goal.title')}
    >
      {GOAL_ITEMS.map((item) => {
        const isDisabled = item.id === 'lose' && loseBlocked;
        const isSelected = value === item.id && !isDisabled;

        return (
          <button
            key={item.id}
            type="button"
            className={
              isDisabled
                ? 'edo-goal is-disabled'
                : isSelected
                  ? 'edo-goal is-on'
                  : 'edo-goal'
            }
            aria-pressed={isSelected}
            aria-disabled={isDisabled ? 'true' : undefined}
            data-goal={item.id}
            data-testid={`goal-option-${item.id}`}
            onClick={() => {
              if (isDisabled) {
                onLoseBlocked();
                return;
              }
              onSelect(item.id);
            }}
          >
            <span className="edo-circ" aria-hidden="true">
              <Icon name={item.icon} size="lg" />
            </span>
            <span className="edo-goal-tx edo-grow">
              <b>{t(item.titleKey)}</b>
              <small>
                {isDisabled ? t('goal.lose.blocked_hint') : t(item.subKey)}
              </small>
            </span>
            <span
              className={isSelected ? 'edo-opt-radio is-on' : 'edo-opt-radio'}
              aria-hidden="true"
            >
              <Icon name="check" size="sm" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
