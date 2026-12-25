import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  FILTER_ALLERGENS,
  FILTER_MEALS,
  FILTER_PROPS,
  FILTER_REGION_IDS,
  FILTER_TIMES,
  FILTER_TRI_GROUPS,
  KCAL_MAX,
  KCAL_MIN,
  KCAL_STEP,
  cloneFilterState,
  cycleTri,
  emptyFilterState,
  parseKcalInput,
  setKcalEnd,
  setKcalOn,
  setTime,
  toggleAllergen,
  toggleMeal,
  toggleProp,
  toggleRegion,
  type RecipeFilterState,
  type TriMode,
} from '../domain/index.ts';
import {
  FILTER_ALLERGEN_KEYS,
  FILTER_ITEM_KEYS,
  FILTER_MEAL_KEYS,
  FILTER_PROP_KEYS,
  FILTER_REGION_KEYS,
  FILTER_TRI_STATE_KEYS,
  senderChipLabel,
  type FilterTranslate,
} from '../i18n/index.ts';
import { FilterDialog } from './FilterDialog.tsx';
import { Icon } from './Icon.tsx';

export interface RecipeFilterSheetProps {
  readonly open: boolean;
  readonly state: RecipeFilterState;
  readonly senderName: string | null;
  readonly senderPaused: boolean;
  readonly senders: readonly string[];
  readonly countFor: (state: RecipeFilterState, sender: string | null) => number;
  readonly t: FilterTranslate;
  readonly onApply: (
    state: RecipeFilterState,
    sender: string | null,
    senderPaused: boolean,
  ) => void;
  readonly onClose: () => void;
}

interface KcalFields {
  from: HTMLInputElement | null;
  to: HTMLInputElement | null;
}

/**
 * Full recipe filter sheet. Edits stay on a draft until Apply.
 * Close, Escape, and the backdrop discard the draft.
 */
export function RecipeFilterSheet(props: RecipeFilterSheetProps) {
  if (!props.open) {
    return (
      <FilterDialog
        open={false}
        title={props.t('e.filter.title')}
        titleId="recipe-filter-title"
        closeLabel={props.t('sh.close')}
        testId="recipe-filter-sheet"
        onClose={props.onClose}
      >
        {null}
      </FilterDialog>
    );
  }
  return <OpenRecipeFilterSheet {...props} />;
}

function OpenRecipeFilterSheet({
  state,
  senderName,
  senderPaused,
  senders,
  countFor,
  t,
  onApply,
  onClose,
}: RecipeFilterSheetProps) {
  const [draft, setDraft] = useState<RecipeFilterState>(() => cloneFilterState(state));
  const [fromName, setFromName] = useState<string | null>(senderName);
  const [fromPaused, setFromPaused] = useState(senderPaused);
  const [showAiInfo, setShowAiInfo] = useState(false);
  const kcalRef = useRef<KcalFields>({ from: null, to: null });
  const ignoreBlur = useRef(false);
  const registerField = (end: 'from' | 'to', node: HTMLInputElement | null) => {
    kcalRef.current[end] = node;
  };

  const edit = (apply: (next: RecipeFilterState) => void) => {
    setDraft((prev) => {
      const next = cloneFilterState(prev);
      apply(next);
      return next;
    });
  };

  const commitEnd = (end: 'from' | 'to', raw: string): number => {
    if (ignoreBlur.current) {
      return draft.kcal[end];
    }
    const next = cloneFilterState(draft);
    const parsed = parseKcalInput(raw);
    if (parsed === null) {
      return next.kcal[end];
    }
    setKcalEnd(next, end, parsed);
    setDraft(next);
    return next.kcal[end];
  };

  const commitNumbersInto = (base: RecipeFilterState): RecipeFilterState => {
    const next = cloneFilterState(base);
    for (const end of ['from', 'to'] as const) {
      const input = kcalRef.current[end];
      if (!input || input.dataset.dirty !== '1') {
        continue;
      }
      const parsed = parseKcalInput(input.value);
      if (parsed !== null) {
        setKcalEnd(next, end, parsed);
      }
    }
    return next;
  };

  const reset = () => {
    ignoreBlur.current = true;
    for (const end of ['from', 'to'] as const) {
      const input = kcalRef.current[end];
      if (input) {
        input.value = '';
      }
    }
    setDraft(emptyFilterState());
    setFromName(null);
    setFromPaused(false);
    window.setTimeout(() => {
      ignoreBlur.current = false;
    }, 0);
  };

  const apply = () => {
    ignoreBlur.current = true;
    const next = commitNumbersInto(draft);
    onApply(next, fromName, fromPaused);
    window.setTimeout(() => {
      ignoreBlur.current = false;
    }, 0);
  };

  const count = countFor(draft, fromPaused ? null : fromName);
  const triState = (mode: TriMode | undefined): 'none' | 'in' | 'out' => mode ?? 'none';

  return (
    <FilterDialog
      open={true}
      title={t('e.filter.title')}
      titleId="recipe-filter-title"
      closeLabel={t('sh.close')}
      testId="recipe-filter-sheet"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="edo-btn edo-btn-secondary" onClick={reset}>
            {t('ef.reset')}
          </button>
          <button
            type="button"
            className={count === 0 ? 'edo-btn edo-filter-zero' : 'edo-btn'}
            data-testid="recipe-filter-apply"
            onClick={apply}
          >
            {t('ef.apply', { n: count })}
          </button>
        </>
      }
    >
      <p className="edo-sr" role="status" aria-live="polite">
        {t('ef.live', { n: count })}
      </p>
      <FilterGroup groupId="meal" title={t('ef.g.meal')} hint={t('ef.g.meal.hint')}>
        {FILTER_MEALS.map((meal) => (
          <ToggleChip
            key={meal}
            label={t(FILTER_MEAL_KEYS[meal])}
            pressed={draft.meal[meal] === true}
            paused={draft.paused.meal === true && draft.meal[meal] === true}
            pausedWord={t('ef.paused')}
            testId={`filter-meal-${meal}`}
            onClick={() => edit((next) => toggleMeal(next, meal))}
          />
        ))}
      </FilterGroup>
      <KcalBlock
        t={t}
        draft={draft}
        onField={registerField}
        onToggle={(on) => edit((next) => setKcalOn(next, on))}
        onSlide={(end, value) => edit((next) => setKcalEnd(next, end, value))}
        onCommit={commitEnd}
      />
      <FilterGroup groupId="time" title={t('ef.g.time')}>
        {FILTER_TIMES.map((minutes) => (
          <ToggleChip
            key={minutes}
            label={t('ef.time.chip', { n: minutes })}
            pressed={draft.time === minutes}
            paused={draft.paused.time === true && draft.time === minutes}
            pausedWord={t('ef.paused')}
            testId={`filter-time-${minutes}`}
            onClick={() => edit((next) => setTime(next, minutes))}
          />
        ))}
      </FilterGroup>
      <FilterGroup
        groupId="prop"
        title={t('ef.g.prop')}
        action={
          <button
            type="button"
            className="edo-ai-infobtn"
            aria-label={t('ai.info.open')}
            aria-expanded={showAiInfo}
            aria-controls="filter-ai-info-note"
            data-testid="filter-ai-info-btn"
            onClick={() => setShowAiInfo((prev) => !prev)}
          >
            <Icon name="info" size="sm" />
          </button>
        }
        note={
          showAiInfo ? (
            <div
              id="filter-ai-info-note"
              className="edo-banner edo-banner-warn"
              role="note"
              data-testid="filter-ai-info-note"
            >
              <Icon name="info" size="sm" />
              <div className="edo-grow">
                <span>{t('ai.info.disclaimer')}</span>
              </div>
            </div>
          ) : undefined
        }
      >
        {FILTER_PROPS.map((prop) => (
          <ToggleChip
            key={prop}
            label={t(FILTER_PROP_KEYS[prop])}
            pressed={draft.prop[prop] === true}
            paused={draft.paused[`prop:${prop}`] === true && draft.prop[prop] === true}
            pausedWord={t('ef.paused')}
            testId={`filter-prop-${prop}`}
            onClick={() => edit((next) => toggleProp(next, prop))}
          />
        ))}
      </FilterGroup>
      {FILTER_TRI_GROUPS.map((group, index) => (
        <FilterGroup
          key={group.id}
          groupId={group.id}
          title={t(groupTitle(group.id))}
          hint={index === 0 ? t('ef.tri.hint') : undefined}
        >
          {group.items.map((item) => (
            <TriChip
              key={item}
              label={t(FILTER_ITEM_KEYS[item])}
              mode={triState(draft.tri[item])}
              paused={Boolean(draft.tri[item]) && draft.paused[`tri:${item}`] === true}
              t={t}
              testId={`filter-item-${item}`}
              onClick={() => edit((next) => cycleTri(next, item))}
            />
          ))}
        </FilterGroup>
      ))}
      <FilterGroup groupId="allergen" title={t('ef.g.allergen')} hint={t('ef.alg.hint')}>
        {FILTER_ALLERGENS.map((allergen) => (
          <TriChip
            key={allergen}
            label={t(FILTER_ALLERGEN_KEYS[allergen])}
            mode={draft.allergen[allergen] === true ? 'out' : 'none'}
            paused={
              draft.allergen[allergen] === true &&
              draft.paused[`allergen:${allergen}`] === true
            }
            t={t}
            testId={`filter-allergen-${allergen}`}
            onClick={() => edit((next) => toggleAllergen(next, allergen))}
          />
        ))}
      </FilterGroup>
      <FilterGroup groupId="region" title={t('ef.g.region')}>
        {FILTER_REGION_IDS.map((region) => (
          <ToggleChip
            key={region}
            label={t(FILTER_REGION_KEYS[region])}
            pressed={draft.region[region] === true}
            paused={draft.paused.region === true && draft.region[region] === true}
            pausedWord={t('ef.paused')}
            testId={`filter-region-${region}`}
            onClick={() => edit((next) => toggleRegion(next, region))}
          />
        ))}
      </FilterGroup>
      <FilterGroup groupId="from" title={t('e.filter.from')}>
        {senders.length === 0 ? <p className="edo-cap">{t('e.filter.from.none')}</p> : null}
        {senders.length > 0 ? <p className="edo-cap">{t('sh.rx.unverified')}</p> : null}
        {senders.map((name) => {
          const on = fromName === name && !fromPaused;
          return (
            <ToggleChip
              key={name}
              label={senderChipLabel(t, name)}
              pressed={on}
              paused={false}
              pausedWord={t('ef.paused')}
              testId="filter-sender"
              onClick={() => {
                if (on) {
                  setFromName(null);
                  setFromPaused(false);
                } else {
                  setFromName(name);
                  setFromPaused(false);
                }
              }}
            />
          );
        })}
      </FilterGroup>
    </FilterDialog>
  );
}

function groupTitle(id: 'protein' | 'side' | 'taste'): 'ef.g.protein' | 'ef.g.side' | 'ef.g.taste' {
  if (id === 'protein') {
    return 'ef.g.protein';
  }
  if (id === 'side') {
    return 'ef.g.side';
  }
  return 'ef.g.taste';
}

function FilterGroup({
  groupId,
  title,
  hint,
  action,
  note,
  children,
}: {
  readonly groupId: string;
  readonly title: string;
  readonly hint?: string;
  readonly action?: ReactNode;
  readonly note?: ReactNode;
  readonly children: ReactNode;
}) {
  const id = `fg-${groupId}`;
  return (
    <section className="edo-filter-group" aria-labelledby={id}>
      <div className="edo-row edo-row-between">
        <h3 id={id} className="edo-grph">
          {title}
        </h3>
        {action ?? null}
      </div>
      {hint ? <p className="edo-cap">{hint}</p> : null}
      {note ?? null}
      <div className="edo-filters" role="group" aria-labelledby={id}>
        {children}
      </div>
    </section>
  );
}

function ToggleChip({
  label,
  pressed,
  paused,
  pausedWord,
  testId,
  onClick,
}: {
  readonly label: string;
  readonly pressed: boolean;
  readonly paused: boolean;
  readonly pausedWord: string;
  readonly testId: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={
        'edo-fchip edo-filter-opt' +
        (pressed ? ' edo-fchip-on' : '') +
        (paused ? ' paused' : '')
      }
      aria-pressed={pressed}
      aria-label={paused ? `${label} (${pausedWord})` : undefined}
      data-testid={testId}
      onClick={onClick}
    >
      {pressed ? <Icon name="check" size="sm" /> : null}
      <span>{label}</span>
    </button>
  );
}

function TriChip({
  label,
  mode,
  paused,
  t,
  testId,
  onClick,
}: {
  readonly label: string;
  readonly mode: 'none' | 'in' | 'out';
  readonly paused: boolean;
  readonly t: FilterTranslate;
  readonly testId: string;
  readonly onClick: () => void;
}) {
  const stateWord = t(FILTER_TRI_STATE_KEYS[mode]);
  const suffix = paused ? ` (${t('ef.paused')})` : '';
  return (
    <button
      type="button"
      className={
        'edo-fchip edo-filter-opt' +
        (mode === 'in' ? ' edo-fchip-on' : '') +
        (mode === 'out' ? ' out' : '') +
        (paused ? ' paused' : '')
      }
      aria-label={`${t('ef.tri.aria', { name: label, state: stateWord })}${suffix}`}
      data-testid={testId}
      onClick={onClick}
    >
      {mode === 'in' ? <Icon name="check" size="sm" /> : null}
      {mode === 'out' ? <Icon name="x" size="sm" /> : null}
      <span>{label}</span>
    </button>
  );
}

function KcalBlock({
  t,
  draft,
  onField,
  onToggle,
  onSlide,
  onCommit,
}: {
  readonly t: FilterTranslate;
  readonly draft: RecipeFilterState;
  readonly onField: (end: 'from' | 'to', node: HTMLInputElement | null) => void;
  readonly onToggle: (on: boolean) => void;
  readonly onSlide: (end: 'from' | 'to', value: number) => void;
  readonly onCommit: (end: 'from' | 'to', raw: string) => number;
}) {
  return (
    <section className="edo-filter-group" aria-labelledby="filter-kcal-title">
      <h3 id="filter-kcal-title" className="edo-grph">
        {t('ef.g.kcal')}
      </h3>
      <label className="edo-kcal-check">
        <input
          type="checkbox"
          checked={draft.kcal.on}
          data-testid="filter-kcal-on"
          aria-controls="filter-kcal-rows"
          onChange={(event) => onToggle(event.target.checked)}
        />
        <span>{t('ef.kcal.limit')}</span>
      </label>
      {draft.kcal.on ? (
        <div id="filter-kcal-rows" className="edo-kcal-rows">
          <KcalRow
            end="from"
            label={t('ef.kcal.from')}
            sliderLabel={t('ef.kcal.from.slider')}
            inputLabel={t('ef.kcal.from.input')}
            valueLabel={(n) => t('ef.kcal.value', { n })}
            value={draft.kcal.from}
            onField={onField}
            onSlide={onSlide}
            onCommit={onCommit}
          />
          <KcalRow
            end="to"
            label={t('ef.kcal.to')}
            sliderLabel={t('ef.kcal.to.slider')}
            inputLabel={t('ef.kcal.to.input')}
            valueLabel={(n) => t('ef.kcal.value', { n })}
            value={draft.kcal.to}
            onField={onField}
            onSlide={onSlide}
            onCommit={onCommit}
          />
        </div>
      ) : null}
    </section>
  );
}

function KcalRow({
  end,
  label,
  sliderLabel,
  inputLabel,
  valueLabel,
  value,
  onField,
  onSlide,
  onCommit,
}: {
  readonly end: 'from' | 'to';
  readonly label: string;
  readonly sliderLabel: string;
  readonly inputLabel: string;
  readonly valueLabel: (shown: string) => string;
  readonly value: number;
  readonly onField: (end: 'from' | 'to', node: HTMLInputElement | null) => void;
  readonly onSlide: (end: 'from' | 'to', value: number) => void;
  readonly onCommit: (end: 'from' | 'to', raw: string) => number;
}) {
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const numberRef = useRef<HTMLInputElement | null>(null);
  const fresh = useRef(false);
  const focused = useRef(false);
  const [text, setText] = useState(String(value));
  const [spoken, setSpoken] = useState(String(value));

  useLayoutEffect(() => {
    const range = rangeRef.current;
    if (range) {
      range.value = String(value);
      setSpoken(range.value);
    }
    if (!focused.current) {
      setText(String(value));
    }
  }, [value]);

  return (
    <div className="edo-kcal-row">
      <span className="edo-kcal-lbl" aria-hidden="true">
        {label}
      </span>
      <input
        ref={rangeRef}
        type="range"
        min={KCAL_MIN}
        max={KCAL_MAX}
        step={KCAL_STEP}
        defaultValue={value}
        aria-label={sliderLabel}
        aria-valuetext={valueLabel(spoken)}
        data-testid={`filter-kcal-${end}-slider`}
        onInput={(event) => {
          const parsed = Number.parseInt(event.currentTarget.value, 10);
          if (Number.isInteger(parsed)) {
            onSlide(end, parsed);
          }
        }}
      />
      <input
        ref={(node) => {
          numberRef.current = node;
          onField(end, node);
        }}
        type="number"
        className="edo-kcal-num"
        min={KCAL_MIN}
        max={KCAL_MAX}
        step={1}
        inputMode="numeric"
        autoComplete="off"
        enterKeyHint="done"
        aria-label={inputLabel}
        value={text}
        data-dirty={text !== String(value) ? '1' : '0'}
        data-testid={`filter-kcal-${end}`}
        onChange={(event) => setText(event.currentTarget.value)}
        onBlur={() => {
          focused.current = false;
          setText(String(onCommit(end, text)));
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') {
            return;
          }
          event.preventDefault();
          const committed = String(onCommit(end, text));
          setText(committed);
          event.currentTarget.value = committed;
          event.currentTarget.select();
        }}
        onPointerDown={() => {
          fresh.current = document.activeElement !== numberRef.current;
        }}
        onFocus={() => {
          focused.current = true;
          fresh.current = true;
          const node = numberRef.current;
          window.setTimeout(() => node?.select(), 0);
        }}
        onMouseUp={(event) => {
          if (fresh.current) {
            event.preventDefault();
            numberRef.current?.select();
          }
          fresh.current = false;
        }}
      />
      <span className="edo-kcal-unit" aria-hidden="true">
        kcal
      </span>
    </div>
  );
}
