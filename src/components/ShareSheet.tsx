import { useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { SHARE_MAX_NAME_LENGTH, type RecipeVariant } from '../domain/index.ts';
import { Icon } from './Icon.tsx';
import { QrCodeSvg } from './QrCodeSvg.tsx';

export interface ShareHistoryRowView {
  readonly key: string;
  readonly label: string;
  readonly text: string;
  readonly changed: boolean;
}

export interface ShareVariantOption {
  readonly value: RecipeVariant;
  readonly label: string;
}

export interface ShareSheetProps {
  readonly title: string;
  readonly summary: string;
  readonly closeLabel: string;
  readonly onClose: () => void;
  readonly portions: number | null;
  readonly portionsLabel: string;
  readonly portionsText: string;
  readonly portionsMinusLabel: string;
  readonly portionsPlusLabel: string;
  readonly onPortions: (next: number) => void;
  readonly variantHeading?: string;
  readonly variantOptions?: readonly ShareVariantOption[];
  readonly selectedVariant?: RecipeVariant;
  readonly onSelectVariant?: (variant: RecipeVariant) => void;
  readonly omittedHint: string;
  readonly historyTitle: string;
  readonly history: readonly ShareHistoryRowView[];
  readonly onPickHistory: (label: string) => void;
  readonly labelHeading: string;
  readonly labelPlaceholder: string;
  readonly labelHint: string;
  readonly label: string;
  readonly onLabel: (value: string) => void;
  readonly chips: readonly string[];
  readonly onPickChip: (label: string) => void;
  readonly fromHeading: string;
  readonly fromHint: string;
  readonly from: string;
  readonly onFrom: (value: string) => void;
  readonly unverified: string;
  readonly error: string;
  readonly primaryLabel: string;
  readonly cancelLabel: string;
  readonly busy: boolean;
  readonly onSubmit: () => void;
  readonly view: 'compose' | 'result';
  readonly resultTo: string;
  readonly resultVersion: string;
  readonly fromLine: string;
  readonly qr: { readonly size: number; readonly path: string } | null;
  readonly qrLabel: string;
  readonly noQr: string;
  readonly url: string;
  readonly showUrl: boolean;
  readonly copyLabel: string;
  readonly systemLabel: string;
  readonly status: string;
  readonly note: string;
  readonly doneLabel: string;
  readonly onCopy: () => void;
  readonly onSystemShare: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

/**
 * Compose sheet, then result sheet, for a recipe, day, week, or list share.
 * Names are React text only. The unverified-name hint stays visible.
 */
export function ShareSheet(props: ShareSheetProps) {
  const onCloseRef = useRef(props.onClose);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const urlRef = useRef<HTMLTextAreaElement | null>(null);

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

  useEffect(() => {
    if (props.view === 'result') {
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [props.view]);

  useEffect(() => {
    if (props.error) {
      document.getElementById('share-label')?.focus();
    }
  }, [props.error]);

  useEffect(() => {
    if (props.showUrl) {
      urlRef.current?.focus();
      urlRef.current?.select();
    }
  }, [props.showUrl]);

  const dialog = (
    <div
      className="edo-sheet-backdrop"
      data-testid="share-sheet-backdrop"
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
        aria-labelledby="share-sheet-title"
        data-testid="share-sheet"
        data-share-url={props.view === 'result' ? props.url : undefined}
      >
        <div className="edo-row edo-row-between">
          <h2 id="share-sheet-title" ref={titleRef} tabIndex={-1}>
            {props.title}
          </h2>
          <button
            type="button"
            className="edo-back-btn"
            aria-label={props.closeLabel}
            data-testid="share-close"
            onClick={props.onClose}
          >
            <Icon name="x" />
          </button>
        </div>

        <div className="edo-sheet-scroll edo-stack">
          <p className="edo-sub">{props.summary}</p>
          {props.view === 'compose' ? (
            <ComposeFields {...props} />
          ) : (
            <ResultFields {...props} urlRef={urlRef} />
          )}
        </div>

        {props.view === 'compose' ? (
          <div className="edo-sheet-actions edo-sheet-actions-stack">
            <button
              type="button"
              className="edo-btn"
              data-testid="share-submit"
              disabled={props.busy}
              onClick={props.onSubmit}
            >
              {props.primaryLabel}
            </button>
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              data-testid="share-cancel"
              onClick={props.onClose}
            >
              {props.cancelLabel}
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="share-done"
            onClick={props.onClose}
          >
            {props.doneLabel}
          </button>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return null;
  }
  return createPortal(dialog, document.body);
}

function ComposeFields(props: ShareSheetProps) {
  return (
    <>
      {props.portions !== null ? (
        <div className="edo-share-step">
          <span className="edo-share-label" id="share-portions-label">
            {props.portionsLabel}
          </span>
          <div className="edo-plan-stepper" role="group" aria-labelledby="share-portions-label">
            <button
              type="button"
              className="edo-step-btn"
              aria-label={props.portionsMinusLabel}
              disabled={props.busy || props.portions <= 1}
              data-testid="share-portions-dec"
              onClick={() => props.onPortions(props.portions! - 1)}
            >
              −
            </button>
            <output
              className="edo-plan-portions-out"
              aria-live="polite"
              data-testid="share-portions"
            >
              {props.portionsText}
            </output>
            <button
              type="button"
              className="edo-step-btn"
              aria-label={props.portionsPlusLabel}
              disabled={props.busy || props.portions >= 8}
              data-testid="share-portions-inc"
              onClick={() => props.onPortions(props.portions! + 1)}
            >
              +
            </button>
          </div>
        </div>
      ) : null}

      {props.variantHeading && props.variantOptions && props.variantOptions.length > 0 ? (
        <div className="edo-stack edo-stack-sm">
          <span className="edo-share-label">{props.variantHeading}</span>
          <div
            className="edo-segmented edo-plan-seg edo-variant-seg"
            role="group"
            aria-label={props.variantHeading}
            data-testid="share-variant-group"
          >
            {props.variantOptions.map((opt) => {
              const active = opt.value === (props.selectedVariant ?? 'original');
              return (
                <button
                  key={opt.value}
                  type="button"
                  className="edo-seg-btn"
                  aria-pressed={active}
                  disabled={props.busy}
                  data-share-variant={opt.value}
                  data-testid={`share-variant-opt-${opt.value}`}
                  onClick={() => props.onSelectVariant?.(opt.value)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {props.omittedHint ? <p className="edo-share-hint">{props.omittedHint}</p> : null}

      {props.history.length > 0 ? (
        <div className="edo-share-hist" data-testid="share-history">
          <b>{props.historyTitle}</b>
          {props.history.map((row) => (
            <button
              key={row.key}
              type="button"
              className={row.changed ? 'edo-share-hist-changed' : undefined}
              onClick={() => props.onPickHistory(row.label)}
            >
              {row.text}
            </button>
          ))}
        </div>
      ) : null}

      <div className="edo-share-field">
        <label className="edo-share-label" htmlFor="share-label">
          {props.labelHeading}
        </label>
        <input
          id="share-label"
          className="edo-inp"
          type="text"
          maxLength={SHARE_MAX_NAME_LENGTH}
          value={props.label}
          placeholder={props.labelPlaceholder}
          autoComplete="off"
          disabled={props.busy}
          aria-describedby="share-label-hint share-error"
          data-testid="share-label"
          onChange={(event) => props.onLabel(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              props.onSubmit();
            }
          }}
        />
        {props.chips.length > 0 ? (
          <div className="edo-share-chips">
            {props.chips.map((chip, index) => (
              <button
                key={chip}
                type="button"
                className="edo-share-chip"
                data-testid={`share-chip-${index}`}
                onClick={() => props.onPickChip(chip)}
              >
                {chip}
              </button>
            ))}
          </div>
        ) : null}
        <p className="edo-share-hint" id="share-label-hint">
          {props.labelHint}
        </p>
      </div>

      <div className="edo-share-field">
        <label className="edo-share-label" htmlFor="share-from">
          {props.fromHeading}
        </label>
        <input
          id="share-from"
          className="edo-inp"
          type="text"
          maxLength={SHARE_MAX_NAME_LENGTH}
          value={props.from}
          autoComplete="off"
          disabled={props.busy}
          aria-describedby="share-from-hint share-unverified"
          data-testid="share-from"
          onChange={(event) => props.onFrom(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              props.onSubmit();
            }
          }}
        />
        <p className="edo-share-hint" id="share-from-hint">
          {props.fromHint}
        </p>
      </div>

      <p className="edo-share-hint" id="share-unverified" data-testid="share-unverified">
        {props.unverified}
      </p>
      {props.error ? (
        <p className="edo-share-err" id="share-error" role="alert" data-testid="share-error">
          {props.error}
        </p>
      ) : null}
    </>
  );
}

function ResultFields({
  urlRef,
  ...props
}: ShareSheetProps & { readonly urlRef: RefObject<HTMLTextAreaElement | null> }) {
  return (
    <>
      <p className="edo-sub" data-testid="share-result-to">
        {props.resultTo}
        {props.resultVersion ? ` · ${props.resultVersion}` : ''}
      </p>
      {props.fromLine ? (
        <p data-testid="share-from-line">
          <b>{props.fromLine}</b>
        </p>
      ) : null}
      <p className="edo-share-hint" data-testid="share-unverified">
        {props.unverified}
      </p>
      <div className="edo-share-qr">
        {props.qr ? (
          <QrCodeSvg size={props.qr.size} path={props.qr.path} label={props.qrLabel} />
        ) : (
          <p className="edo-share-hint" data-testid="share-no-qr">
            {props.noQr}
          </p>
        )}
      </div>
      <p className="edo-share-status" role="status" data-testid="share-status">
        {props.status}
      </p>
      <div className="edo-share-row">
        <button
          type="button"
          className="edo-btn edo-btn-secondary"
          data-testid="share-copy"
          onClick={props.onCopy}
        >
          {props.copyLabel}
        </button>
        <button type="button" className="edo-btn" data-testid="share-system" onClick={props.onSystemShare}>
          {props.systemLabel}
        </button>
      </div>
      <textarea
        ref={urlRef}
        className="edo-share-link"
        readOnly
        hidden={!props.showUrl}
        value={props.url}
        aria-label={props.copyLabel}
        data-testid="share-result-url"
      />
      <p className="edo-share-hint">{props.note}</p>
    </>
  );
}
