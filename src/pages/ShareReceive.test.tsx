import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../app/App.tsx';
import {
  SHARE_IMPORT_ROUTE,
  SHARE_MAX_BASE64_LENGTH,
  asFoodId,
  asRecipeId,
  encodeShareImport,
  todayIso,
  type SharePayload,
  type ShoppingItem,
} from '../domain/index.ts';
import { createMemoryStorage, type StorageBundle } from '../storage/index.ts';
import { resetRememberedShareFragment } from './ShareReceivePage.tsx';

function fragmentOf(payload: SharePayload): string {
  const encoded = encodeShareImport(payload);
  if (!encoded.ok) {
    throw new Error(encoded.error);
  }
  return encoded.value.fragment;
}

function rawFragment(json: string): string {
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  return `${SHARE_IMPORT_ROUTE}${b64}`;
}

const SID = 'sreceive01';

function recipePayload(rev = 1, from?: string): SharePayload {
  return {
    v: 1,
    kind: 'recipe',
    sid: SID,
    rev,
    ...(from ? { from } : {}),
    r: 'oven_salmon',
    p: 2,
  };
}

function weekPayload(rev = 1, portions = 2): SharePayload {
  return {
    v: 1,
    kind: 'week',
    sid: 'sweekrecv1',
    rev,
    from: 'Kitchen',
    start: '2026-12-01',
    days: 3,
    items: [{ i: 0, s: 'dinner', r: 'oven_salmon', p: portions }],
  };
}

async function openShare(fragment: string, storage: StorageBundle = createMemoryStorage()) {
  resetRememberedShareFragment();
  window.location.hash = fragment;
  render(<App navigatorLanguages={['de-CH']} storage={storage} />);
  return storage;
}

/** HashRouter only reads a later hash change when the event is dispatched. */
function setShareHash(fragment: string): void {
  const previous = window.location.href;
  window.location.hash = fragment;
  window.dispatchEvent(
    new HashChangeEvent('hashchange', { oldURL: previous, newURL: window.location.href }),
  );
}

/**
 * Wait until confirm has landed on the shopping list, then open the next
 * share. Re-dispatch only while the receive screen is still absent, so a
 * missed hashchange cannot leave the test on the previous route.
 */
async function showUpdatedShare(fragment: string, testId: string): Promise<void> {
  await waitFor(() => {
    expect(window.location.hash.startsWith('#/einkauf')).toBe(true);
  });
  await waitFor(() => {
    if (screen.queryByTestId('receive-screen') === null) {
      setShareHash(fragment);
    }
    expect(screen.getByTestId(testId)).toBeInTheDocument();
  });
}

afterEach(() => {
  cleanup();
  resetRememberedShareFragment();
  window.localStorage.clear();
  window.location.hash = '';
});

describe('E15e receive preview', () => {
  it('shows a recipe preview and writes nothing until confirm', async () => {
    const storage = await openShare(fragmentOf(recipePayload(1, 'Kitchen')));
    expect(await screen.findByTestId('receive-from')).toHaveTextContent('Von Kitchen');
    expect(screen.getByTestId('receive-unverified')).toHaveTextContent('nicht geprüft');
    expect(screen.getByTestId('receive-note')).toBeInTheDocument();
    await waitFor(() => {
      expect(window.location.hash).toBe('#/geteilt');
    });
    expect((await storage.shareHistory.get()).rx).toEqual([]);
    expect(await storage.shopping.list()).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ticks two items, confirms catalog amounts as open, and shows an update banner', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    await storage.plan.set({
      days: 5,
      items: [
        {
          id: 'pplan1',
          date: today,
          slot: 'lunch',
          recipeId: asRecipeId('birchermuesli'),
          portions: 1,
        },
      ],
    });
    const salt: ShoppingItem = {
      id: 'salt__g',
      food: asFoodId('salt'),
      amount: 4,
      unit: 'g',
      qtyHave: 4,
      qtyPlan: 0,
      qtyExtra: 4,
      state: 'home',
      fromRecipes: [],
      recipesPlan: [],
      recipesExtra: [],
      addedAt: '2026-11-29T08:00:00.000Z',
    };
    await storage.shopping.replaceAll([salt]);
    const planBefore = await storage.plan.get();

    await openShare(fragmentOf(weekPayload(1)), storage);
    expect(await screen.findByTestId('receive-from')).toHaveTextContent('Von Kitchen');
    expect(screen.getByTestId('receive-unverified')).toHaveTextContent('nicht geprüft');
    const saltTick = screen
      .getAllByTestId(/receive-tick-/)
      .find((el) => el.getAttribute('data-food') === 'salt');
    expect(saltTick).toHaveAttribute('aria-pressed', 'true');
    const saltAmount = saltTick?.querySelector('.edo-cap')?.textContent ?? '';
    expect(saltAmount.length).toBeGreaterThan(0);
    expect(saltTick?.getAttribute('aria-label') ?? '').toContain(saltAmount);

    for (const food of ['potato', 'broccoli']) {
      const tick = screen
        .getAllByTestId(/receive-tick-/)
        .find((el) => el.getAttribute('data-food') === food);
      expect(tick).toBeTruthy();
      fireEvent.click(tick!);
      expect(tick).toHaveAttribute('aria-pressed', 'true');
    }

    const beforeConfirm = await storage.shopping.list();
    expect(beforeConfirm).toEqual([salt]);
    expect((await storage.shareHistory.get()).rx).toEqual([]);

    fireEvent.click(screen.getByTestId('receive-add'));
    const dialog = await screen.findByTestId('receive-confirm');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.textContent).not.toContain('Kartoffel');
    expect(dialog.textContent).not.toContain('Broccoli');
    expect(dialog.textContent).toContain('Lachs');

    fireEvent.click(screen.getByTestId('receive-confirm-cancel'));
    await waitFor(() => {
      expect(screen.queryByTestId('receive-confirm')).toBeNull();
    });
    expect(await storage.shopping.list()).toEqual([salt]);
    expect((await storage.shareHistory.get()).rx).toEqual([]);
    expect(await storage.plan.get()).toEqual(planBefore);

    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-backdrop'));
    await waitFor(() => {
      expect(screen.queryByTestId('receive-confirm')).toBeNull();
    });
    expect((await storage.shareHistory.get()).rx).toEqual([]);

    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('receive-confirm')).toBeNull();
    });
    expect(await storage.shopping.list()).toEqual([salt]);

    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    expect(await screen.findByTestId('toast')).toHaveTextContent('aktualisiert');
    await waitFor(() => {
      expect(window.location.hash.startsWith('#/einkauf')).toBe(true);
    });

    const salmon = await screen.findByTestId('shop-row-salmon__g');
    expect(salmon).toHaveAttribute('data-state', 'open');
    expect(salmon.textContent).toContain('300');
    expect(screen.queryByTestId('shop-row-potato__g')).toBeNull();
    expect(screen.queryByTestId('shop-row-broccoli__g')).toBeNull();
    const saltRow = screen.getByTestId('shop-row-salt__g');
    expect(saltRow).toHaveAttribute('data-state', 'home');

    const history = await storage.shareHistory.get();
    expect(history.rx).toHaveLength(1);
    expect(history.rx[0]).toMatchObject({ sid: 'sweekrecv1', rev: 1 });
    expect(history.rx[0]?.lines?.length).toBeGreaterThan(0);
    expect(await storage.plan.get()).toEqual(planBefore);

    await showUpdatedShare(fragmentOf(weekPayload(2)), 'receive-banner-update');
    expect(screen.getByTestId('receive-banner-update')).toHaveTextContent('Version 2');
    expect(screen.getByTestId('receive-banner-older')).toHaveTextContent('ältere');
    expect((await storage.shareHistory.get()).rx[0]).toMatchObject({ sid: 'sweekrecv1', rev: 1 });
    expect((await storage.plan.get()).items).toHaveLength(1);
  });

  it('counts skipped recipes and shows a non-blocking preference chip', async () => {
    const storage = createMemoryStorage();
    await storage.profile.update({ excludedPreferences: ['meat'] });
    const skipped = encodeShareImport({
      v: 1,
      kind: 'week',
      sid: 'sskipped01',
      rev: 1,
      start: '2026-12-01',
      days: 3,
      items: [
        { i: 0, s: 'dinner', r: 'beef_broccoli', p: 2 },
        { i: 1, s: 'lunch', r: 'not_a_real_recipe', p: 1 },
      ],
    });
    if (!skipped.ok) {
      throw new Error(skipped.error);
    }
    await openShare(skipped.value.fragment, storage);
    expect(await screen.findByTestId('receive-skipped')).toHaveTextContent('1');
    expect(screen.getByTestId('receive-pref-chip')).toHaveTextContent('Vorlieben');
    expect(screen.getAllByTestId('receive-meal')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('not_a_real_recipe');
    expect((await storage.shareHistory.get()).rx).toEqual([]);
    expect(await storage.shopping.list()).toEqual([]);
    expect((await storage.plan.get()).items).toEqual([]);
  });

  it('rejects hostile links without nodes, writes, or dialogs', async () => {
    const alerts: number[] = [];
    const originalAlert = window.alert;
    window.alert = () => {
      alerts.push(1);
    };
    const cases: Array<{ fragment: string; code: string }> = [
      {
        fragment: rawFragment(
          JSON.stringify({
            v: 1,
            kind: 'recipe',
            sid: SID,
            rev: 1,
            from: '<img src=x onerror=alert(1)>',
            r: 'oven_salmon',
            p: 2,
          }),
        ),
        code: 'name',
      },
      {
        fragment: rawFragment(
          JSON.stringify({
            v: 1,
            kind: 'recipe',
            sid: SID,
            rev: 1,
            r: `${'java'}${'script:'}alert(1)`,
            p: 2,
          }),
        ),
        code: 'id',
      },
      {
        fragment: rawFragment(
          JSON.stringify({
            v: 1,
            kind: 'recipe',
            sid: SID,
            rev: 1,
            from: 'ab\u202E',
            r: 'oven_salmon',
            p: 2,
          }),
        ),
        code: 'name',
      },
      {
        fragment: rawFragment(
          `{"v":1,"kind":"recipe","sid":"${SID}","rev":1,"r":"oven_salmon","p":2,"__proto__":{"polluted":true}}`,
        ),
        code: 'schema',
      },
      {
        fragment: `${SHARE_IMPORT_ROUTE}${'A'.repeat(SHARE_MAX_BASE64_LENGTH + 1)}`,
        code: 'size',
      },
      {
        fragment: rawFragment(
          JSON.stringify({
            v: 1,
            kind: 'recipe',
            sid: SID,
            rev: 1,
            from: `${'java'}${'script:'}alert(1)`,
            r: 'oven_salmon',
            p: 2,
          }),
        ),
        code: 'name',
      },
    ];

    try {
      for (const entry of cases) {
        cleanup();
        resetRememberedShareFragment();
        const storage = createMemoryStorage();
        window.location.hash = entry.fragment;
        render(<App navigatorLanguages={['de-CH']} storage={storage} />);
        const banner = await screen.findByTestId('receive-rejected');
        expect(banner).toHaveTextContent(entry.code);
        expect(banner.textContent).not.toContain('onerror');
        expect(banner.textContent).not.toContain(`${'java'}${'script:'}`);
        expect(banner.textContent).not.toContain('\u202E');
        expect(document.querySelectorAll('img')).toHaveLength(0);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(alerts).toEqual([]);
        expect((await storage.shareHistory.get()).rx).toEqual([]);
        expect(await storage.shopping.list()).toEqual([]);
        expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
        cleanup();
      }
    } finally {
      window.alert = originalAlert;
    }
  });

  it('does not add the same link twice and clears the remembered payload', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    expect(await screen.findByTestId('toast')).toHaveTextContent('aktualisiert');
    const after = await storage.shopping.list();
    expect(after.length).toBeGreaterThan(0);

    cleanup();
    window.location.hash = '#/geteilt';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(await screen.findByTestId('receive-empty')).toBeInTheDocument();

    cleanup();
    window.location.hash = fragmentOf(weekPayload(1));
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(await screen.findByTestId('receive-banner-known')).toHaveTextContent('schon');
    expect(screen.getByTestId('receive-already')).toBeInTheDocument();
    expect(screen.getByTestId('receive-added-0')).toBeInTheDocument();
    expect(screen.queryByTestId('receive-add')).toBeNull();
    const actions = screen.getByTestId('bottom-actions');
    expect(actions.contains(screen.getByTestId('receive-add-again'))).toBe(false);
    expect(actions.contains(screen.getByTestId('receive-done'))).toBe(true);
    fireEvent.click(screen.getByTestId('receive-done'));
    await waitFor(() => {
      expect(window.location.hash.startsWith('#/einkauf')).toBe(true);
    });
    expect(await storage.shopping.list()).toEqual(after);
  });

  it('confirms a higher revision without summing the unchanged meal', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1, 2)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    expect(await screen.findByTestId('shop-row-salmon__g')).toHaveTextContent('300');

    await showUpdatedShare(fragmentOf(weekPayload(2, 4)), 'receive-banner-update');
    expect(screen.getByTestId('receive-banner-update')).toHaveTextContent('Version 2');
    expect(screen.getByTestId('receive-banner-older')).toHaveTextContent('ältere');
    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    const row = await screen.findByTestId('shop-row-salmon__g');
    expect(row.textContent).toContain('600');
    expect(row.textContent).not.toContain('900');
    expect((await storage.shareHistory.get()).rx[0]?.rev).toBe(2);
  });

  it('shows a newer-version banner and does not add an older link', async () => {
    const storage = createMemoryStorage();
    await storage.confirmReceivedShare({
      sid: 'sweekrecv1',
      rev: 2,
      lines: [{ food: 'salmon', unit: 'g', amount: 10 }],
      mode: 'confirm',
      nowIso: '2026-11-29T08:00:00.000Z',
    });
    await openShare(fragmentOf(weekPayload(1)), storage);
    expect(await screen.findByTestId('receive-banner-newer')).toHaveTextContent('neuere');
    expect(screen.queryByTestId('receive-banner-known')).toBeNull();
    expect(screen.queryByTestId('receive-add')).toBeNull();
    expect(screen.getByTestId('receive-already')).toHaveTextContent('ältere');
    expect(screen.queryByText('Schon auf der Einkaufsliste.')).toBeNull();
    expect(await storage.shopping.list()).toHaveLength(1);
    expect((await storage.shopping.list())[0]?.amount).toBe(10);
  });

  it('labels at-home lines and does not call them shopping-list lines', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1)));
    const first = await screen.findByTestId('receive-tick-0');
    const food = first.getAttribute('data-food');
    fireEvent.click(first);
    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    await screen.findByTestId('toast');

    cleanup();
    window.location.hash = fragmentOf(weekPayload(1));
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    const rows = await screen.findAllByTestId(/receive-added-/);
    const homeRow = rows.find((row) => row.getAttribute('data-food') === food);
    expect(homeRow).toHaveAttribute('data-note', 'sh.rx.added.home');
    expect(homeRow?.textContent ?? '').not.toContain('Schon auf der Einkaufsliste');
    expect(rows.some((row) => row.getAttribute('data-note') === 'sh.rx.added.lines')).toBe(true);
  });

  it('refreshes the list when another tab already confirmed the share', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1)));
    await screen.findByTestId('receive-add');
    await storage.confirmReceivedShare({
      sid: 'sweekrecv1',
      rev: 1,
      lines: [{ food: 'salmon', unit: 'g', amount: 10 }],
      mode: 'confirm',
      nowIso: '2026-11-29T08:00:00.000Z',
    });
    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    expect(await screen.findByTestId('receive-peer')).toHaveTextContent('neu geladen');
    expect(screen.queryByTestId('toast')).toBeNull();
    expect((await storage.shopping.list()).find((item) => item.food === 'salmon')?.amount).toBe(10);
  });

  it('adds only the missing line when a legacy update has no stored contribution', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    await screen.findByTestId('toast');
    const before = await storage.shopping.list();
    const history = await storage.shareHistory.get();
    await storage.shareHistory.replace({
      ...history,
      rx: history.rx.map((entry) => ({ sid: entry.sid, rev: entry.rev })),
    });
    const salmon = before.find((item) => item.food === 'salmon');
    expect(salmon).toBeTruthy();
    await storage.shopping.replaceAll(before.filter((item) => item.food !== 'salmon'));

    await showUpdatedShare(fragmentOf(weekPayload(2)), 'receive-add');
    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('aktualisiert');
    expect(toast.textContent).not.toContain('hinzugefügt');
    const after = await storage.shopping.list();
    expect(after.find((item) => item.food === 'salmon')?.amount).toBe(salmon?.amount);
    const rice = before.find((item) => item.food !== 'salmon');
    if (rice) {
      expect(after.find((item) => item.food === rice.food)?.amount).toBe(rice.amount);
    }
  });

  it('says the list was not changed when a legacy update adds nothing', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    await screen.findByTestId('toast');
    const before = await storage.shopping.list();
    const history = await storage.shareHistory.get();
    await storage.shareHistory.replace({
      ...history,
      rx: history.rx.map((entry) => ({ sid: entry.sid, rev: entry.rev })),
    });
    await showUpdatedShare(fragmentOf(weekPayload(2)), 'receive-add');
    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('nicht geändert');
    expect(toast.textContent).not.toContain('hinzugefügt');
    expect(await storage.shopping.list()).toEqual(before);
  });

  it('keeps a line marked at home when a newer revision is confirmed', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1, 2)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    await screen.findByTestId('shop-row-salmon__g');
    fireEvent.click(screen.getByTestId('shop-have-salmon__g'));
    fireEvent.click(await screen.findByTestId('shop-have-apply'));
    await waitFor(() => {
      expect(screen.getByTestId('shop-row-salmon__g')).toHaveAttribute('data-state', 'home');
    });

    await showUpdatedShare(fragmentOf(weekPayload(2, 4)), 'receive-change-summary');
    const stay = screen
      .getAllByTestId('receive-stay')
      .find((row) => row.getAttribute('data-food') === 'salmon');
    expect(stay).toHaveAttribute('data-change', 'home');
    expect(stay?.textContent ?? '').toContain('zu Hause');
    const stayAmount = stay?.querySelector('.edo-cap')?.textContent ?? '';
    expect(stayAmount).toContain('300');
    expect(stayAmount).not.toContain('600');
    expect(
      screen
        .queryAllByTestId(/receive-tick-/)
        .some((row) => row.getAttribute('data-food') === 'salmon'),
    ).toBe(false);
    expect(screen.getByTestId('receive-change-summary').textContent).toContain('bleiben zu Hause');

    fireEvent.click(screen.getByTestId('receive-add'));
    const dialog = await screen.findByTestId('receive-confirm');
    expect(dialog.textContent).toContain('Bleibt zu Hause');
    expect(dialog.textContent).toContain('300');
    expect(dialog.textContent).toContain('Menge wird erhöht');
    expect(dialog.textContent).not.toContain('Wird hinzugefügt');
    fireEvent.click(screen.getByTestId('receive-confirm-ok'));
    const salmon = await screen.findByTestId('shop-row-salmon__g');
    expect(salmon).toHaveAttribute('data-state', 'home');
    expect(salmon.textContent).toContain('300');
    expect(await screen.findByTestId('toast')).toHaveTextContent('aktualisiert');
    const saved = (await storage.shopping.list()).find((item) => item.food === 'salmon');
    expect(saved?.state).toBe('home');
    expect(saved?.amount).toBe(300);
  });

  it('says amounts were reduced when a confirm only lowers them', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1, 4)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    expect(await screen.findByTestId('shop-row-salmon__g')).toHaveTextContent('600');

    await showUpdatedShare(fragmentOf(weekPayload(2, 2)), 'receive-change-summary');
    expect(screen.getByTestId('receive-change-summary').textContent).toContain('reduzieren');
    fireEvent.click(screen.getByTestId('receive-add'));
    expect((await screen.findByTestId('receive-confirm')).textContent).toContain('Menge wird reduziert');
    fireEvent.click(screen.getByTestId('receive-confirm-ok'));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('Mengen auf der Einkaufsliste reduziert');
    expect(toast.textContent).not.toContain('aktualisiert');
    expect((await screen.findByTestId('shop-row-salmon__g')).textContent).toContain('300');
    expect((await storage.shareHistory.get()).rx[0]?.rev).toBe(2);
  });

  it('says items were removed when a confirm only drops a line', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    await screen.findByTestId('toast');
    const before = await storage.shopping.list();
    const history = await storage.shareHistory.get();
    const sample = before[0];
    if (!sample) {
      throw new Error('expected a shopping line');
    }
    await storage.shopping.replaceAll([
      ...before,
      {
        ...sample,
        id: 'rice__g',
        food: asFoodId('rice'),
        amount: 50,
        unit: 'g',
        qtyExtra: 50,
        qtyHave: 0,
        qtyPlan: 0,
        state: 'open',
      },
    ]);
    await storage.shareHistory.replace({
      ...history,
      rx: history.rx.map((entry) => ({
        ...entry,
        lines: [...(entry.lines ?? []), { food: 'rice', unit: 'g', amount: 50 }],
      })),
    });
    cleanup();
    resetRememberedShareFragment();
    window.location.hash = fragmentOf(weekPayload(2));
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    const dropped = await screen.findByTestId('receive-drop');
    expect(dropped).toHaveAttribute('data-food', 'rice');
    expect(dropped).toHaveAttribute('data-change', 'remove');
    expect(dropped.textContent).toContain('entfernt');
    fireEvent.click(screen.getByTestId('receive-add'));
    expect((await screen.findByTestId('receive-confirm')).textContent).toContain(
      'Wird von der Einkaufsliste entfernt',
    );
    fireEvent.click(screen.getByTestId('receive-confirm-ok'));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('Artikel von der Einkaufsliste entfernt');
    expect(toast.textContent).not.toContain('aktualisiert');
    const after = await storage.shopping.list();
    expect(after.find((item) => item.food === 'rice')).toBeUndefined();
    expect(after.find((item) => item.food === 'salmon')?.amount).toBe(
      before.find((item) => item.food === 'salmon')?.amount,
    );
  });

  it('says the list was not changed when the newer revision matches', async () => {
    const storage = await openShare(fragmentOf(weekPayload(1, 2)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    await screen.findByTestId('toast');
    const before = await storage.shopping.list();

    await showUpdatedShare(fragmentOf(weekPayload(2, 2)), 'receive-change-summary');
    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('nicht geändert');
    expect(toast.textContent).not.toContain('aktualisiert');
    const after = await storage.shopping.list();
    expect(after.map((item) => [item.food, item.amount, item.state])).toEqual(
      before.map((item) => [item.food, item.amount, item.state]),
    );
  });

  it('labels an amount increase separately and still toasts that the list was updated', async () => {
    await openShare(fragmentOf(weekPayload(1, 2)));
    fireEvent.click(await screen.findByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    await screen.findByTestId('toast');

    await showUpdatedShare(fragmentOf(weekPayload(2, 4)), 'receive-change-summary');
    const summary = screen.getByTestId('receive-change-summary').textContent ?? '';
    expect(summary).toMatch(/0 hinzufügen/);
    expect(summary).toMatch(/[1-9]\d* erhöhen/);
    const raised = screen
      .getAllByTestId(/receive-tick-/)
      .find((row) => row.getAttribute('data-change') === 'raise');
    expect(raised).toBeTruthy();
    expect(raised?.textContent ?? '').toContain('Menge wird erhöht');
    expect(raised?.textContent ?? '').not.toContain('Wird hinzugefügt');

    fireEvent.click(screen.getByTestId('receive-add'));
    const dialog = await screen.findByTestId('receive-confirm');
    expect(dialog.textContent).toContain('Menge wird erhöht');
    fireEvent.click(screen.getByTestId('receive-confirm-ok'));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('aktualisiert');
  });
});
