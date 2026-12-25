import { senderChipLabel, type FilterTranslate } from '../i18n/index.ts';
import { FilterDialog } from './FilterDialog.tsx';

export interface SenderFilterSheetProps {
  readonly open: boolean;
  readonly names: readonly string[];
  readonly selected: string | null;
  readonly paused: boolean;
  readonly t: FilterTranslate;
  readonly testId: string;
  readonly onSelect: (name: string | null) => void;
  readonly onClose: () => void;
}

/** Sender-only sheet for Plan and the shopping list. A tap applies at once. */
export function SenderFilterSheet({
  open,
  names,
  selected,
  paused,
  t,
  testId,
  onSelect,
  onClose,
}: SenderFilterSheetProps) {
  return (
    <FilterDialog
      open={open}
      title={t('e.filter.title')}
      titleId={`${testId}-title`}
      closeLabel={t('sh.close')}
      testId={testId}
      onClose={onClose}
      footer={
        <button type="button" className="edo-btn" onClick={onClose}>
          {t('e.filter.done')}
        </button>
      }
    >
      <section className="edo-filter-group" aria-labelledby={`${testId}-from`}>
        <h3 id={`${testId}-from`} className="edo-grph">
          {t('e.filter.from')}
        </h3>
        {names.length > 0 ? (
          <p className="edo-cap">{t('sh.rx.unverified')}</p>
        ) : (
          <p className="edo-cap">{t('e.filter.from.none')}</p>
        )}
        <div className="edo-filters" role="group" aria-labelledby={`${testId}-from`}>
          {names.map((name) => {
            const on = selected === name && !paused;
            return (
              <button
                key={name}
                type="button"
                className={on ? 'edo-fchip edo-fchip-on' : 'edo-fchip'}
                aria-pressed={on}
                data-testid={`${testId}-sender`}
                onClick={() => onSelect(on ? null : name)}
              >
                <bdi>{senderChipLabel(t, name)}</bdi>
              </button>
            );
          })}
        </div>
        <p className="edo-cap">{t('e.filter.only.from')}</p>
      </section>
    </FilterDialog>
  );
}
