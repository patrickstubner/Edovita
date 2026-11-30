import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.tsx';

export interface AdaptConfirmDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly text: string;
  readonly lines: readonly { readonly id: string; readonly label: string }[];
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly closeLabel: string;
  readonly busy?: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled])';

/**
 * Confirmation before a plan portion rewrite (E17e).
 * Tab stays inside the dialog. Escape, backdrop, and cancel leave the plan
 * unchanged and return focus. `#root` is inert while the dialog is open.
 */
export function AdaptConfirmDialog({
  open,
  title,
  text,
  lines,
  confirmLabel,
  cancelLabel,
  closeLabel,
  busy = false,
  onConfirm,
  onClose,
}: AdaptConfirmDialogProps) {
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);

  useEffect(() => {
    onCloseRef.current = onClose;
    busyRef.current = busy;
  }, [onClose, busy]);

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
        if (!busyRef.current) {
          onCloseRef.current();
        }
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
      data-testid="adapt-confirm-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        ref={cardRef}
        className="edo-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="adapt-confirm-title"
        aria-describedby="adapt-confirm-text"
        data-testid="adapt-confirm-dialog"
      >
        <div className="edo-row edo-row-between">
          <h2 id="adapt-confirm-title" ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
          <button
            type="button"
            className="edo-back-btn"
            aria-label={closeLabel}
            data-testid="adapt-confirm-close"
            disabled={busy}
            onClick={() => {
              if (!busy) {
                onClose();
              }
            }}
          >
            <Icon name="x" />
          </button>
        </div>
        <p id="adapt-confirm-text" className="edo-sub">
          {text}
        </p>
        {lines.length > 0 ? (
          <ul className="edo-import-preview" data-testid="adapt-confirm-lines">
            {lines.map((line) => (
              <li key={line.id}>{line.label}</li>
            ))}
          </ul>
        ) : null}
        <div className="edo-sheet-actions">
          <button
            type="button"
            className="edo-btn"
            data-testid="adapt-confirm-apply"
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="adapt-confirm-cancel"
            disabled={busy}
            onClick={() => {
              if (!busy) {
                onClose();
              }
            }}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
