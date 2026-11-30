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

  it('wraps Tab from the title to the first control and Shift+Tab to the last', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    render(<Harness />, { container: root });

    fireEvent.click(screen.getByTestId('adapt-trigger'));
    await screen.findByTestId('adapt-confirm-dialog');
    const title = document.getElementById('adapt-confirm-title');
    expect(title).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByTestId('adapt-confirm-cancel')).toHaveFocus();

    title?.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByTestId('adapt-confirm-close')).toHaveFocus();
  });
});

function DialogHost({ show }: { readonly show: boolean }) {
  return (
    <>
      <button type="button" data-testid="adapt-trigger">
        Review
      </button>
      {show ? (
        <AdaptConfirmDialog
          open
          title="Adjust portions"
          text="The day stays at or above your calorie floor."
          lines={[{ id: 'lunch', label: 'Lunch · 2 to 1' }]}
          confirmLabel="Apply"
          cancelLabel="Cancel"
          closeLabel="Close"
          onConfirm={() => undefined}
          onClose={() => undefined}
        />
      ) : null}
    </>
  );
}

describe('AdaptConfirmDialog unmount', () => {
  it('removes inert from #root and restores focus when the open dialog unmounts', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    const view = render(<DialogHost show={false} />, { container: root });
    const trigger = screen.getByTestId('adapt-trigger');
    trigger.focus();

    view.rerender(<DialogHost show />);
    await screen.findByTestId('adapt-confirm-dialog');
    expect(root).toHaveAttribute('inert');
    expect(trigger).not.toHaveFocus();

    view.rerender(<DialogHost show={false} />);
    expect(screen.queryByTestId('adapt-confirm-dialog')).not.toBeInTheDocument();
    expect(root.hasAttribute('inert')).toBe(false);
    expect(trigger).toHaveFocus();
  });
});
