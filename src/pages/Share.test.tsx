import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../app/App.tsx';
import { addDaysIso, todayIso } from '../domain/index.ts';
import { createMemoryStorage } from '../storage/index.ts';

function readSharePayload(url: string): Record<string, unknown> {
  const marker = '#/geteilt#import=';
  const index = url.indexOf(marker);
  const body = url.slice(index + marker.length).replace(/-/g, '+').replace(/_/g, '/');
  const padded = body + '='.repeat((4 - (body.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

describe('E15d / E15f sender share sheet', () => {
  it('shares a recipe, keeps an apostrophe in From, and versions an update', async () => {
    const storage = createMemoryStorage();
    const shared: string[] = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: async (data: { text?: string }) => {
        shared.push(data.text ?? '');
      },
    });
    window.location.hash = '#/rezept/oven_salmon';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    const opener = await screen.findByTestId('share-recipe-detail');
    expect(opener).toHaveAttribute(
      'aria-label',
      'Teilen: Ofenlachs mit Broccoli und Kartoffeln',
    );
    opener.focus();
    fireEvent.click(opener);
    const sheet = await screen.findByTestId('share-sheet');
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('share-unverified').textContent).toContain('nicht geprüft');
    expect(screen.getByTestId('share-submit')).toHaveTextContent('Teilen');

    fireEvent.click(screen.getByTestId('share-submit'));
    expect(screen.getByTestId('share-error').textContent).toContain('für wen');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('share-sheet')).toBeNull();
    });
    expect(document.activeElement).toBe(opener);

    fireEvent.click(opener);
    fireEvent.change(screen.getByTestId('share-label'), { target: { value: 'Kitchen' } });
    fireEvent.change(screen.getByTestId('share-from'), { target: { value: "O'Brien" } });
    expect(screen.getByTestId('share-submit')).toHaveTextContent('Teilen');
    fireEvent.click(screen.getByTestId('share-submit'));

    const fromLine = await screen.findByTestId('share-from-line');
    expect(fromLine.textContent).toBe("Von O'Brien");
    expect(screen.getByTestId('share-unverified').textContent).toContain('nicht geprüft');
    expect(screen.getByTestId('qr-code-box')).toBeInTheDocument();
    const url = screen.getByTestId('share-sheet').getAttribute('data-share-url') ?? '';
    const payload = readSharePayload(url);
    expect(payload.kind).toBe('recipe');
    expect(payload.from).toBe("O'Brien");
    expect(payload).not.toHaveProperty('label');
    expect(payload.rev).toBe(1);
    const sid = payload.sid;

    fireEvent.click(screen.getByTestId('share-system'));
    await waitFor(() => {
      expect(shared.length).toBe(1);
    });
    expect(shared[0]).toContain("Von O'Brien");
    expect(shared[0]).toContain(url);
    expect((shared[0] ?? '').replace(url, '')).not.toMatch(/kcal|BMI|Gewicht|kg/i);

    fireEvent.click(screen.getByTestId('share-done'));
    expect(await screen.findByTestId('share-recipe-detail-caption')).toHaveTextContent('Kitchen');

    fireEvent.click(screen.getByTestId('share-recipe-detail'));
    expect(await screen.findByTestId('share-from')).toHaveValue("O'Brien");
    expect(screen.getByTestId('share-label')).toHaveValue('Kitchen');
    expect(screen.getByTestId('share-submit')).toHaveTextContent('Erneut teilen');
    fireEvent.click(screen.getByTestId('share-portions-inc'));
    expect(screen.getByTestId('share-submit')).toHaveTextContent('Aktualisierung teilen');
    fireEvent.click(screen.getByTestId('share-submit'));
    await screen.findByTestId('share-from-line');
    const updated = readSharePayload(
      screen.getByTestId('share-sheet').getAttribute('data-share-url') ?? '',
    );
    expect(updated.sid).toBe(sid);
    expect(updated.rev).toBe(2);
    expect(updated.p).toBe(3);
    expect((await storage.shareHistory.get()).from).toBe("O'Brien");
  });

  it('shares a week, then an update with the same sid and a full snapshot', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    const tomorrow = addDaysIso(today, 1);
    window.location.hash = '#/plan';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByRole('heading', { name: 'Plan' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`plan-add-${today}-dinner`));
    fireEvent.click(await screen.findByTestId('plan-pick-oven_salmon'));
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));
    await screen.findByTestId('share-week');

    fireEvent.click(screen.getByTestId('share-week'));
    fireEvent.change(await screen.findByTestId('share-plan-duration'), {
      target: { value: '7' },
    });
    fireEvent.click(screen.getByTestId('share-plan-next'));
    fireEvent.change(await screen.findByTestId('share-label'), { target: { value: 'Kitchen' } });
    fireEvent.change(screen.getByTestId('share-from'), { target: { value: 'naïve' } });
    fireEvent.click(screen.getByTestId('share-submit'));
    await screen.findByTestId('share-from-line');
    expect(screen.getByTestId('share-from-line').textContent).toBe('Von naïve');
    const first = readSharePayload(
      screen.getByTestId('share-sheet').getAttribute('data-share-url') ?? '',
    );
    expect(first.kind).toBe('week');
    expect(first.from).toBe('naïve');
    expect(first).not.toHaveProperty('label');
    expect(Array.isArray(first.items)).toBe(true);
    expect((first.items as unknown[]).length).toBe(1);
    fireEvent.click(screen.getByTestId('share-done'));
    expect(await screen.findByTestId('share-week-caption')).toHaveTextContent('Kitchen');

    fireEvent.click(screen.getByTestId(`plan-add-${tomorrow}-dinner`));
    fireEvent.click(await screen.findByTestId('plan-pick-oven_salmon'));
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));
    await waitFor(async () => {
      expect((await storage.plan.get()).items).toHaveLength(2);
    });

    fireEvent.click(screen.getByTestId('share-week'));
    fireEvent.change(await screen.findByTestId('share-plan-duration'), {
      target: { value: '7' },
    });
    fireEvent.click(screen.getByTestId('share-plan-next'));
    expect(await screen.findByTestId('share-submit')).toHaveTextContent('Aktualisierung teilen');
    expect(screen.getByTestId('share-history')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('share-submit'));
    await screen.findByTestId('share-result-to');
    const second = readSharePayload(
      screen.getByTestId('share-sheet').getAttribute('data-share-url') ?? '',
    );
    expect(second.sid).toBe(first.sid);
    expect(second.rev).toBe(2);
    expect((second.items as unknown[]).length).toBe(2);
    expect(screen.getByTestId('share-result-to').textContent).toContain('Version 2');
  });

  it('shares one plan day and builds a day link', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    window.location.hash = '#/plan';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByRole('heading', { name: 'Plan' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`plan-add-${today}-dinner`));
    fireEvent.click(await screen.findByTestId('plan-pick-oven_salmon'));
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));

    const opener = await screen.findByTestId(`share-day-${today}`);
    fireEvent.click(opener);
    fireEvent.change(await screen.findByTestId('share-plan-duration'), {
      target: { value: '1' },
    });
    fireEvent.click(screen.getByTestId('share-plan-next'));
    const sheet = await screen.findByTestId('share-sheet');
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    fireEvent.change(screen.getByTestId('share-label'), { target: { value: 'Kitchen' } });
    fireEvent.change(screen.getByTestId('share-from'), { target: { value: 'Kitchen' } });
    fireEvent.click(screen.getByTestId('share-submit'));
    await screen.findByTestId('share-from-line');
    const payload = readSharePayload(sheet.getAttribute('data-share-url') ?? '');
    expect(payload.kind).toBe('day');
    expect(payload.date).toBe(today);
    fireEvent.click(screen.getByTestId('share-done'));
    expect(await screen.findByTestId(`share-day-caption-${today}`)).toHaveTextContent('Kitchen');
  });
});
