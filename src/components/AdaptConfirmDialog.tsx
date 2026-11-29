import { useCallback, useEffect, useRef } from 'react';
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

/**
 * Confirmation before a plan portion rewrite (E17e).
 * Escape, backdrop, and cancel leave the plan unchanged and return focus.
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
  const prevFocusRef = useRef<HTMLElement | null>(null);

  const handleClose = useCallback(() => {
    if (!busy) {
      onClose();
    }
  }, [busy, onClose]);

  useEffect(() => {
    if (!open) {
      return;
    }
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    titleRef.current?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevFocusRef.current?.focus();
    };
  }, [open, handleClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="edo-sheet-backdrop"
      role="presentation"
      data-testid="adapt-confirm-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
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
            onClick={handleClose}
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
            onClick={handleClose}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
