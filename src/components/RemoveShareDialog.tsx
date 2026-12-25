import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.tsx';

export interface RemoveShareDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly text: string;
  readonly note: string;
  readonly removeLabel: string;
  readonly cancelLabel: string;
  readonly closeLabel: string;
  readonly onRemove: () => void;
  readonly onCancel: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled])';

/**
 * Confirms removal of a received recipe, list, or shared day.
 * Removal is device-only. Taken-over rows stay. Opposite actions stack.
 */
export function RemoveShareDialog({
  open,
  title,
  text,
  note,
  removeLabel,
  cancelLabel,
  closeLabel,
  onRemove,
  onCancel,
}: RemoveShareDialogProps) {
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
      data-testid="remove-share-backdrop"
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
        aria-labelledby="remove-share-title"
        data-testid="remove-share-dialog"
      >
        <div className="edo-row edo-row-between">
          <h2 id="remove-share-title" ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
          <button
            type="button"
            className="edo-back-btn"
            aria-label={closeLabel}
            data-testid="remove-share-close"
            onClick={onCancel}
          >
            <Icon name="x" />
          </button>
        </div>
        <p className="edo-sub">{text}</p>
        <p className="edo-cap">{note}</p>
        <div className="edo-dialog-stack-actions">
          <button
            type="button"
            className="edo-btn edo-btn-danger"
            data-testid="remove-share-confirm"
            onClick={onRemove}
          >
            {removeLabel}
          </button>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="remove-share-cancel"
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
