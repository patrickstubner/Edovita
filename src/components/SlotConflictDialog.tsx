import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.tsx';

export interface SlotConflictDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly lines: readonly string[];
  readonly overwriteLabel: string;
  readonly keepLabel: string;
  readonly closeLabel: string;
  readonly onOverwrite: () => void;
  readonly onKeep: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled])';

/**
 * Asks before replacing a filled breakfast, lunch, or dinner slot.
 * Keep existing writes nothing. Escape, backdrop, and the close button keep
 * the current meal. Tab stays inside the dialog.
 */
export function SlotConflictDialog({
  open,
  title,
  lines,
  overwriteLabel,
  keepLabel,
  closeLabel,
  onOverwrite,
  onKeep,
}: SlotConflictDialogProps) {
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const onKeepRef = useRef(onKeep);

  useEffect(() => {
    onKeepRef.current = onKeep;
  }, [onKeep]);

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
        onKeepRef.current();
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
      data-testid="slot-conflict-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onKeep();
        }
      }}
    >
      <div
        ref={cardRef}
        className="edo-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="slot-conflict-title"
        data-testid="slot-conflict-dialog"
      >
        <div className="edo-row edo-row-between">
          <h2 id="slot-conflict-title" ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
          <button
            type="button"
            className="edo-back-btn"
            aria-label={closeLabel}
            data-testid="slot-conflict-close"
            onClick={onKeep}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="edo-stack edo-stack-sm" data-testid="slot-conflict-lines">
          {lines.map((line) => (
            <p key={line} className="edo-sub">
              {line}
            </p>
          ))}
        </div>
        <div className="edo-slot-conflict-actions">
          <button
            type="button"
            className="edo-btn"
            data-testid="slot-conflict-overwrite"
            onClick={onOverwrite}
          >
            {overwriteLabel}
          </button>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="slot-conflict-keep"
            onClick={onKeep}
          >
            {keepLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
