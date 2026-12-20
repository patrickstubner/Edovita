import { useRef } from 'react';
import type { FilterTranslate } from '../i18n/index.ts';
import { Icon } from './Icon.tsx';

const CHIP_FOLD = 4;

export interface FilterBarChip {
  readonly key: string;
  readonly label: string;
  readonly mode: 'in' | 'out';
  readonly paused: boolean;
  /** Allergen exclusions keep pause on a separate control, not the label. */
  readonly guardPause?: boolean;
}

export interface FilterChipBarProps {
  readonly chips: readonly FilterBarChip[];
  readonly openLabel: string;
  readonly t: FilterTranslate;
  readonly testId: string;
  readonly onOpen: () => void;
  readonly onPause: (key: string) => void;
  readonly onRemove: (key: string) => void;
}

function chipGuardsPause(chip: FilterBarChip): boolean {
  return chip.guardPause === true || chip.key.startsWith('allergen:');
}

/**
 * Filter button plus the compact chips. From the sixth chip, four stay
 * visible and +N reopens the sheet. Text and X are separate 44px targets.
 * Allergen chips keep the label inert and put pause on its own control,
 * spaced away from remove.
 */
export function FilterChipBar({
  chips,
  openLabel,
  t,
  testId,
  onOpen,
  onPause,
  onRemove,
}: FilterChipBarProps) {
  const openRef = useRef<HTMLButtonElement | null>(null);
  const active = chips.filter((chip) => !chip.paused).length;
  const folded = chips.length > CHIP_FOLD + 1;
  const shown = folded ? chips.slice(0, CHIP_FOLD) : chips;
  const hiddenCount = chips.length - shown.length;

  return (
    <div className="edo-filterbar" data-testid={testId}>
      <button
        ref={openRef}
        type="button"
        className={active > 0 ? 'edo-filterbtn on' : 'edo-filterbtn'}
        aria-label={openLabel}
        data-testid={`${testId}-open`}
        onClick={onOpen}
      >
        <Icon name="filter" />
        <span className="edo-fbadge" aria-hidden="true" hidden={active === 0}>
          {active > 0 ? String(active) : ''}
        </span>
      </button>
      {shown.map((chip) => {
        const pauseLabel = t(chip.paused ? 'e.chip.resume' : 'e.chip.pause', {
          name: chip.label,
        });
        const guarded = chipGuardsPause(chip);
        return (
          <span
            key={chip.key}
            className={
              'edo-echip' +
              (chip.paused ? ' paused' : '') +
              (chip.mode === 'out' ? ' out' : '') +
              (guarded ? ' guarded' : '')
            }
            data-testid={`${testId}-chip-${chip.key}`}
          >
            {guarded ? (
              <span className="edo-echip-t edo-echip-label">
                <bdi>{chip.label}</bdi>
              </span>
            ) : (
              <button
                type="button"
                className="edo-echip-t"
                aria-pressed={chip.paused ? 'false' : 'true'}
                aria-label={pauseLabel}
                onClick={() => onPause(chip.key)}
              >
                <bdi>{chip.label}</bdi>
              </button>
            )}
            {guarded ? (
              <button
                type="button"
                className="edo-echip-pause"
                aria-pressed={chip.paused ? 'false' : 'true'}
                aria-label={pauseLabel}
                data-testid={`${testId}-pause-${chip.key}`}
                onClick={() => onPause(chip.key)}
              >
                <Icon name="pause" size="sm" />
                <span>
                  {t(chip.paused ? 'e.chip.resume.short' : 'e.chip.pause.short')}
                </span>
              </button>
            ) : null}
            <button
              type="button"
              className="edo-echip-x"
              aria-label={t('e.chip.remove', { name: chip.label })}
              data-testid={`${testId}-remove-${chip.key}`}
              onClick={() => {
                onRemove(chip.key);
                openRef.current?.focus({ preventScroll: true });
              }}
            >
              <Icon name="x" size="sm" />
            </button>
          </span>
        );
      })}
      {hiddenCount > 0 ? (
        <button
          type="button"
          className="edo-echip-more"
          aria-label={t('ef.more.aria', { n: hiddenCount })}
          data-testid={`${testId}-more`}
          onClick={onOpen}
        >
          {t('ef.more', { n: hiddenCount })}
        </button>
      ) : null}
    </div>
  );
}
