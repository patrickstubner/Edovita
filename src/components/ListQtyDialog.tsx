import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.tsx';

export interface ListQtyConflictView {
  readonly key: string;
  readonly name: string;
  readonly text: string;
  readonly keepLabel: string;
  readonly keepHint: string;
  readonly addLabel: string;
  readonly addHint: string;
  readonly choice: 'keep' | 'add';
}

export interface ListQtyDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly conflicts: readonly ListQtyConflictView[];
  readonly restText: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly closeLabel: string;
  readonly onChoice: (key: string, choice: 'keep' | 'add') => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled])';

/**
 * Asks keep-or-add for shopping lines that already exist with the same unit.
 * Opposite actions stay stacked and full width. Cancel writes nothing.
 */
export function ListQtyDialog({
  open,
  title,
  conflicts,
  restText,
  confirmLabel,
  cancelLabel,
  closeLabel,
  onChoice,
  onConfirm,
  onCancel,
}: ListQtyDialogProps) {
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus({ preventScroll: true });
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancelRef.current();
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
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        return;
      }
      const active = document.activeElement;
      const listed = active instanceof HTMLElement && items.includes(active);
      if (!listed) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && active === first) {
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
  }, [open]);

  if (!open) {
    return null;
  }

  return createPortal(
    <div
      className="edo-sheet-backdrop"
      role="presentation"
      data-testid="list-qty-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        ref={cardRef}
        className="edo-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="list-qty-title"
        data-testid="list-qty-dialog"
      >
        <div className="edo-row edo-row-between">
          <h2 id="list-qty-title" ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
          <button
            type="button"
            className="edo-back-btn"
            aria-label={closeLabel}
            data-testid="list-qty-close"
            onClick={onCancel}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="edo-stack">
          {conflicts.map((conflict) => (
            <div key={conflict.key} className="edo-stack edo-stack-sm">
              <p className="edo-sub">{conflict.text}</p>
              <div
                className="edo-dialog-stack-actions"
                role="radiogroup"
                aria-label={conflict.name}
              >
                <button
                  type="button"
                  className={
                    conflict.choice === 'keep'
                      ? 'edo-btn edo-qty-opt'
                      : 'edo-btn edo-btn-secondary edo-qty-opt'
                  }
                  role="radio"
                  aria-checked={conflict.choice === 'keep'}
                  data-testid={`list-qty-keep-${conflict.key}`}
                  onClick={() => onChoice(conflict.key, 'keep')}
                >
                  <span>{conflict.keepLabel}</span>
                  <small className="edo-qty-hint">{conflict.keepHint}</small>
                </button>
                <button
                  type="button"
                  className={
                    conflict.choice === 'add'
                      ? 'edo-btn edo-qty-opt'
                      : 'edo-btn edo-btn-secondary edo-qty-opt'
                  }
                  role="radio"
                  aria-checked={conflict.choice === 'add'}
                  data-testid={`list-qty-add-${conflict.key}`}
                  onClick={() => onChoice(conflict.key, 'add')}
                >
                  <span>{conflict.addLabel}</span>
                  <small className="edo-qty-hint">{conflict.addHint}</small>
                </button>
              </div>
            </div>
          ))}
          {restText ? <p className="edo-cap">{restText}</p> : null}
        </div>
        <div className="edo-dialog-stack-actions">
          <button
            type="button"
            className="edo-btn"
            data-testid="list-qty-confirm"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="list-qty-cancel"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
