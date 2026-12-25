import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptyFilterState, type RecipeFilterState } from '../domain/index.ts';
import type { FilterTranslate } from '../i18n/index.ts';
import { RecipeFilterSheet } from './RecipeFilterSheet.tsx';

const t = ((key: string, vars?: Readonly<Record<string, string | number>>) => {
  if (!vars) {
    return key;
  }
  return `${key}:${JSON.stringify(vars)}`;
}) as FilterTranslate;

afterEach(() => {
  cleanup();
});

describe('recipe filter calorie field', () => {
  it('selects the whole kcal value on focus and again after Enter', async () => {
    const selects: HTMLInputElement[] = [];
    const original = HTMLInputElement.prototype.select;
    HTMLInputElement.prototype.select = function select(this: HTMLInputElement) {
      selects.push(this);
      return original.call(this);
    };
    const applied: RecipeFilterState[] = [];
    try {
      render(
        <RecipeFilterSheet
          open
          state={emptyFilterState()}
          senderName={null}
          senderPaused={false}
          senders={[]}
          countFor={() => 3}
          t={t}
          onApply={(next) => applied.push(next)}
          onClose={() => undefined}
        />,
      );
      fireEvent.click(screen.getByTestId('filter-kcal-on'));
      const field = screen.getByTestId('filter-kcal-from');
      fireEvent.focus(field);
      await waitFor(() => {
        expect(selects.some((node) => node === field)).toBe(true);
      });
      const before = selects.filter((node) => node === field).length;
      fireEvent.change(field, { target: { value: '275' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(selects.filter((node) => node === field).length).toBeGreaterThan(before);
      expect(applied).toHaveLength(0);
      fireEvent.click(screen.getByTestId('recipe-filter-apply'));
      expect(applied[0]?.kcal).toEqual({ on: true, from: 275, to: 800 });
    } finally {
      HTMLInputElement.prototype.select = original;
    }
  });

  it('keeps typed kcal text until blur or Enter, then clamps', () => {
    const applied: RecipeFilterState[] = [];
    render(
      <RecipeFilterSheet
        open
        state={emptyFilterState()}
        senderName={null}
        senderPaused={false}
        senders={[]}
        countFor={() => 4}
        t={t}
        onApply={(next) => applied.push(next)}
        onClose={() => undefined}
      />,
    );
    fireEvent.click(screen.getByTestId('filter-kcal-on'));
    const from = screen.getByTestId('filter-kcal-from') as HTMLInputElement;
    const to = screen.getByTestId('filter-kcal-to') as HTMLInputElement;
    fireEvent.change(from, { target: { value: '3' } });
    expect(from.value).toBe('3');
    fireEvent.change(from, { target: { value: '35' } });
    expect(from.value).toBe('35');
    fireEvent.change(from, { target: { value: '350' } });
    expect(from.value).toBe('350');
    fireEvent.blur(from);
    expect(from.value).toBe('350');
    fireEvent.change(to, { target: { value: '5000' } });
    expect(to.value).toBe('5000');
    fireEvent.keyDown(to, { key: 'Enter' });
    expect(to.value).toBe('800');
    fireEvent.click(screen.getByTestId('recipe-filter-apply'));
    expect(applied[0]?.kcal).toEqual({ on: true, from: 350, to: 800 });
  });

  it('uses stable non-localized section ids', () => {
    render(
      <RecipeFilterSheet
        open
        state={emptyFilterState()}
        senderName={null}
        senderPaused={false}
        senders={[]}
        countFor={() => 2}
        t={t}
        onApply={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect(document.getElementById('fg-meal')).not.toBeNull();
    expect(document.getElementById('fg-time')).not.toBeNull();
    expect(document.getElementById('fg-prop')).not.toBeNull();
    expect(document.getElementById('fg-protein')).not.toBeNull();
    expect(document.getElementById('fg-side')).not.toBeNull();
    expect(document.getElementById('fg-taste')).not.toBeNull();
    expect(document.getElementById('fg-allergen')).not.toBeNull();
    expect(document.getElementById('fg-region')).not.toBeNull();
    expect(document.getElementById('fg-from')).not.toBeNull();
    expect(document.getElementById('fg-ef.g.meal')).toBeNull();
    expect(document.querySelector('[id^="fg-ef."]')).toBeNull();
  });

  it('does not select again on a second mouse click in the focused field', () => {
    const selects: HTMLInputElement[] = [];
    const original = HTMLInputElement.prototype.select;
    HTMLInputElement.prototype.select = function select(this: HTMLInputElement) {
      selects.push(this);
      return original.call(this);
    };
    try {
      render(
        <RecipeFilterSheet
          open
          state={emptyFilterState()}
          senderName={null}
          senderPaused={false}
          senders={[]}
          countFor={() => 1}
          t={t}
          onApply={() => undefined}
          onClose={() => undefined}
        />,
      );
      fireEvent.click(screen.getByTestId('filter-kcal-on'));
      const field = screen.getByTestId('filter-kcal-from') as HTMLInputElement;
      field.focus();
      const before = selects.filter((node) => node === field).length;
      fireEvent.pointerDown(field);
      fireEvent.mouseUp(field);
      expect(selects.filter((node) => node === field).length).toBe(before);
    } finally {
      HTMLInputElement.prototype.select = original;
    }
  });
});
