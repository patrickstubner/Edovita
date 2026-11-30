import { useState } from 'react';
import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AdaptConfirmDialog } from './AdaptConfirmDialog.tsx';

afterEach(() => {
  cleanup();
  document.getElementById('root')?.remove();
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="adapt-trigger" onClick={() => setOpen(true)}>
        Review
      </button>
      <AdaptConfirmDialog
        open={open}
        title="Adjust portions"
        text="The day stays at or above your calorie floor."
        lines={[{ id: 'lunch', label: 'Lunch · 2 to 1' }]}
        confirmLabel="Apply"
        cancelLabel="Cancel"
        closeLabel="Close"
        onConfirm={() => undefined}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

describe('AdaptConfirmDialog focus trap', () => {
  it('wraps Tab and Shift+Tab inside the dialog, and Escape returns focus', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    render(<Harness />, { container: root });

    const trigger = screen.getByTestId('adapt-trigger');
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByTestId('adapt-confirm-dialog');
    expect(dialog).toHaveAttribute('role', 'dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(root).toHaveAttribute('inert');

    const close = screen.getByTestId('adapt-confirm-close');
    const cancel = screen.getByTestId('adapt-confirm-cancel');
    cancel.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(close).toHaveFocus();
    expect(trigger).not.toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(cancel).toHaveFocus();
    expect(trigger).not.toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('adapt-confirm-dialog')).not.toBeInTheDocument();
    });
    expect(root.hasAttribute('inert')).toBe(false);
    expect(trigger).toHaveFocus();
  });
});
