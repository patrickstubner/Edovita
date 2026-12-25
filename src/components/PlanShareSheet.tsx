import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.tsx';

export interface PlanShareDurationOption {
  readonly value: string;
  readonly label: string;
}

export interface PlanShareSheetProps {
  readonly title: string;
  readonly fromLine: string;
  readonly durationLabel: string;
  readonly duration: string;
  readonly durationOptions: readonly PlanShareDurationOption[];
  readonly onDuration: (value: string) => void;
  readonly showPast: boolean;
  readonly includePast: boolean;
  readonly includePastLabel: string;
  readonly onIncludePast: (value: boolean) => void;
  readonly showFromDate: boolean;
  readonly fromDateLabel: string;
  readonly fromDate: string;
  readonly fromDateMax: string;
  readonly fromDateHint: string;
  readonly onFromDate: (value: string) => void;
  readonly summary: string;
  readonly omittedLine: string;
  readonly emptyHint: string;
  readonly nextLabel: string;
  readonly cancelLabel: string;
  readonly closeLabel: string;
  readonly nextDisabled: boolean;
  readonly onNext: () => void;
  readonly onClose: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

/**
 * Duration picker for a plan share. Labels are React text only.
 * Opposite actions stack full width.
 */
export function PlanShareSheet(props: PlanShareSheetProps) {
  const onCloseRef = useRef(props.onClose);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    onCloseRef.current = props.onClose;
  }, [props.onClose]);

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus({ preventScroll: true });
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const card = cardRef.current;
      if (!card) {
        return;
      }
      const items = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => !el.hidden && el.tabIndex !== -1,
      );
      if (items.length === 0) {
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !card.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      root?.removeAttribute('inert');
      previous?.focus();
    };
  }, []);

  const dialog = (
    <div
      className="edo-sheet-backdrop"
      data-testid="share-plan-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          props.onClose();
        }
      }}
    >
      <div
        ref={cardRef}
        className="edo-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-plan-title"
        data-testid="share-plan-sheet"
      >
        <div className="edo-row edo-row-between">
          <h2 id="share-plan-title" ref={titleRef} tabIndex={-1}>
            {props.title}
          </h2>
          <button
            type="button"
            className="edo-back-btn"
            aria-label={props.closeLabel}
            data-testid="share-plan-close"
            onClick={props.onClose}
          >
            <Icon name="x" />
          </button>
        </div>

        <div className="edo-sheet-scroll edo-stack">
          {props.fromLine ? <p className="edo-sub">{props.fromLine}</p> : null}
          <div className="edo-share-field">
            <label className="edo-share-label" htmlFor="share-plan-duration">
              {props.durationLabel}
            </label>
            <select
              id="share-plan-duration"
              className="edo-share-duration"
              value={props.duration}
              aria-label={props.durationLabel}
              data-testid="share-plan-duration"
              onChange={(event) => props.onDuration(event.target.value)}
            >
              {props.durationOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {props.showPast ? (
            <label className="edo-share-past" htmlFor="share-plan-past">
              <input
                id="share-plan-past"
                type="checkbox"
                checked={props.includePast}
                data-testid="share-plan-past"
                onChange={(event) => props.onIncludePast(event.target.checked)}
              />
              <span>{props.includePastLabel}</span>
            </label>
          ) : null}

          {props.showFromDate ? (
            <div className="edo-share-fromdate">
              <label htmlFor="share-plan-from">{props.fromDateLabel}</label>
              <input
                id="share-plan-from"
                type="date"
                min="2000-01-01"
                max={props.fromDateMax}
                value={props.fromDate}
                data-testid="share-plan-from"
                onChange={(event) => props.onFromDate(event.target.value)}
              />
            </div>
          ) : null}

          {props.fromDateHint ? (
            <p className="edo-share-err" role="alert" data-testid="share-plan-from-hint">
              {props.fromDateHint}
            </p>
          ) : null}

          {props.summary ? (
            <p className="edo-cap" data-testid="share-plan-summary">
              {props.summary}
            </p>
          ) : null}
          {props.omittedLine ? (
            <p className="edo-cap" data-testid="share-plan-omitted">
              {props.omittedLine}
            </p>
          ) : null}
          {props.emptyHint ? (
            <p className="edo-share-err" role="alert" data-testid="share-plan-empty">
              {props.emptyHint}
            </p>
          ) : null}
        </div>

        <div className="edo-sheet-actions edo-sheet-actions-stack">
          <button
            type="button"
            className="edo-btn"
            data-testid="share-plan-next"
            disabled={props.nextDisabled}
            onClick={props.onNext}
          >
            {props.nextLabel}
          </button>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="share-plan-cancel"
            onClick={props.onClose}
          >
            {props.cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return null;
  }
  return createPortal(dialog, document.body);
}
