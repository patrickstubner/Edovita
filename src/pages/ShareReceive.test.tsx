import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../app/App.tsx';
import {
  RECEIVED_MAX,
  SHARE_IMPORT_ROUTE,
  encodeShareImport,
  type SharePayload,
} from '../domain/index.ts';
import { resetRecipeFilterSession } from '../hooks/useRecipeFilters.ts';
import { createMemoryStorage, type StorageBundle } from '../storage/index.ts';
import { resetPendingShareHash } from './ShareReceivePage.tsx';

function tokenOf(payload: SharePayload): string {
  const encoded = encodeShareImport(payload);
  if (!encoded.ok) {
    throw new Error(encoded.error);
  }
  return encoded.value.fragment.slice(SHARE_IMPORT_ROUTE.length);
}

function fragmentOf(payload: SharePayload): string {
  return `${SHARE_IMPORT_ROUTE}${tokenOf(payload)}`;
}

const SID = 'sreceive01';

function recipePayload(rev = 1, from?: string, id = 'oven_salmon'): SharePayload {
  return {
    v: 1,
    kind: 'recipe',
    sid: SID,
    rev,
    ...(from ? { from } : {}),
    r: id,
    p: 2,
  };
}

function localTodayIso(): string {
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function dayPayload(): SharePayload {
  return {
    v: 1,
    kind: 'day',
    sid: 'sdayrecv01',
    rev: 1,
    from: 'Kitchen',
    date: localTodayIso(),
    items: [{ s: 'dinner', r: 'oven_salmon', p: 2 }],
  };
}

const COMPLETE_PROFILE = {
  id: 'primary',
  name: 'User',
  birthDate: '1988-03-10',
  sexForCalc: 'm' as const,
  heightCm: 180,
  currentWeightKg: 85,
  targetWeightKg: 75,
  goal: 'lose' as const,
  pace: 'sustainable' as const,
  proteinTargetG: 110,
  onboardingComplete: true,
};

async function openShare(fragment: string, storage: StorageBundle = createMemoryStorage()) {
  resetPendingShareHash();
  window.location.hash = fragment;
  render(<App navigatorLanguages={['de-CH']} storage={storage} />);
  return storage;
}

beforeEach(() => {
  resetRecipeFilterSession();
  resetPendingShareHash();
});

afterEach(() => {
  cleanup();
  resetRecipeFilterSession();
  resetPendingShareHash();
  window.localStorage.clear();
  window.location.hash = '';
});

const LANDING_WAIT = { timeout: 5000 };

describe('receive a share in place', () => {
  it('stores a recipe immediately, strips the payload, and opens Recipes with only the sender filter requested', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(COMPLETE_PROFILE);
    await openShare(fragmentOf(recipePayload(1, 'Kitchen')), storage);

    await waitFor(() => {
      expect(window.location.hash).toBe('#/rezepte');
    });
    expect(window.location.hash).not.toContain('import=');
    const app = document.getElementById('app');
    expect(app).toHaveAttribute('data-received-screen', 'rezepte');
    expect(app).toHaveAttribute('data-received-sid', SID);
    expect(app).toHaveAttribute('data-received-sender-only', 'true');
    expect(app?.getAttribute('data-received-from')).toBeNull();
    expect(
      await screen.findByTestId('received-share-card', undefined, LANDING_WAIT),
    ).toHaveTextContent('Von Kitchen geteilt');
    const banner = await screen.findByTestId(
      'shared-link-banner',
      undefined,
      LANDING_WAIT,
    );
    expect(banner).toHaveTextContent('Über einen geteilten Link geöffnet');
    expect(banner).toHaveTextContent('Von Kitchen');
    expect(banner).toHaveTextContent('nicht geprüft');
    expect(screen.getByTestId('recipe-filters-chip-from')).toHaveTextContent('Von Kitchen');
    expect(screen.queryByText(/geprüft und bestätigt|verified sender/i)).toBeNull();
    const stored = await storage.receivedShares.get();
    expect(stored.entries).toHaveLength(1);
    expect(stored.entries[0]?.value.from).toBe('Kitchen');
    expect(stored.landingSid).toBeNull();
    expect(await storage.shopping.list()).toEqual([]);
    expect((await storage.plan.get()).items).toEqual([]);
    expect((await storage.shareHistory.get()).rx).toEqual([]);
  });

  it('opens a day share on Plan and does not write the plan or the shopping list', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(COMPLETE_PROFILE);
    const planBefore = await storage.plan.get();
    await openShare(fragmentOf(dayPayload()), storage);

    await waitFor(() => {
      expect(window.location.hash).toBe('#/plan');
    });
    expect(document.getElementById('app')).toHaveAttribute('data-received-screen', 'plan');
    expect(await screen.findByTestId('received-share-card')).toHaveTextContent(
      'Von Kitchen geteilt',
    );
    expect(await screen.findByTestId('shared-link-banner')).toHaveTextContent(
      'Geteilte Tage sind nur zur Ansicht',
    );
    expect(screen.getByTestId('received-share-card')).not.toHaveTextContent(
      'From Kitchen',
    );
    expect(await screen.findByTestId(`plan-shared-${localTodayIso()}`)).toHaveTextContent(
      'Von Kitchen · Nur Ansicht',
    );
    expect(await storage.plan.get()).toEqual(planBefore);
    expect(await storage.shopping.list()).toEqual([]);
  });

  it('keeps the share through onboarding and opens it afterwards', async () => {
    const storage = createMemoryStorage();
    await openShare(fragmentOf(recipePayload(1, 'Kitchen')), storage);

    expect(await screen.findByTestId('receive-pending')).toHaveTextContent(
      'Kitchen hat etwas mit dir geteilt.',
    );
    expect(screen.getByTestId('receive-pending')).not.toHaveTextContent('Von Kitchen hat');
    expect(screen.getByTestId('receive-pending-unverified')).toHaveTextContent('nicht geprüft');
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(window.location.hash).not.toContain('import=');
    expect((await storage.receivedShares.get()).entries).toHaveLength(1);
    expect(await storage.shopping.list()).toEqual([]);

    cleanup();
    resetPendingShareHash();
    window.location.hash = '#/';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(await screen.findByTestId('receive-pending')).toBeInTheDocument();
    expect((await storage.receivedShares.get()).entries).toHaveLength(1);

    cleanup();
    await storage.profile.set(COMPLETE_PROFILE);
    resetPendingShareHash();
    window.location.hash = '#/';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/rezepte');
    });
    expect(document.getElementById('app')).toHaveAttribute('data-received-sender-only', 'true');
    expect(await storage.shopping.list()).toEqual([]);
    expect((await storage.plan.get()).items).toEqual([]);
  });

  it('replaces a newer revision, ignores an older one, and caps the stored list at 30', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(COMPLETE_PROFILE);
    await storage.receivedShares.accept(tokenOf(recipePayload(2, 'Kitchen')), 1_700_000_000_000);
    await openShare(fragmentOf(recipePayload(1, 'Older')), storage);
    expect(await screen.findByTestId('toast')).toHaveTextContent('neuere Fassung');
    await waitFor(() => {
      expect(window.location.hash).toBe('#/rezepte');
    });
    expect((await storage.receivedShares.get()).entries[0]?.value.rev).toBe(2);
    expect((await storage.receivedShares.get()).entries[0]?.value.from).toBe('Kitchen');

    cleanup();
    resetPendingShareHash();
    window.location.hash = fragmentOf(recipePayload(3, 'Newer'));
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(await screen.findByTestId('toast')).toHaveTextContent('Neue Fassung gespeichert');
    expect((await storage.receivedShares.get()).entries[0]?.value.rev).toBe(3);

    cleanup();
    let doc = await storage.receivedShares.get();
    for (let i = 0; i < RECEIVED_MAX; i += 1) {
      const sid = `s${i.toString(36).padStart(8, 'a')}`;
      const next = await storage.receivedShares.accept(
        tokenOf({ ...recipePayload(1), sid }),
        1_700_000_000_000 + i,
      );
      expect(next.ok).toBe(true);
      if (next.ok) {
        doc = next.document;
      }
    }
    expect(doc.entries).toHaveLength(RECEIVED_MAX);
    expect(doc.entries.some((entry) => entry.sid === SID)).toBe(false);
  });

  it('uses the anonymous notice when the link has no sender name', async () => {
    const storage = createMemoryStorage();
    await openShare(fragmentOf(recipePayload()), storage);
    expect(await screen.findByTestId('receive-pending')).toHaveTextContent(
      'Jemand hat etwas mit dir geteilt.',
    );
    expect(screen.getByTestId('receive-pending')).not.toHaveTextContent('Von ');
  });

  it('clears the share intent after leaving the landing screen', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(COMPLETE_PROFILE);
    await openShare(fragmentOf(recipePayload(1, 'Kitchen')), storage);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/rezepte');
    });
    expect(document.getElementById('app')).toHaveAttribute(
      'data-received-sid',
      SID,
    );
    window.location.hash = '#/plan';
    await waitFor(() => {
      expect(document.getElementById('app')).not.toHaveAttribute(
        'data-received-sid',
      );
    });
    expect(await screen.findByTestId('plan-make-shop-btn')).toBeVisible();
  });

  it('rejects an invalid or unknown link and writes nothing', async () => {
    const storage = await openShare(`${SHARE_IMPORT_ROUTE}ab+cd`);
    expect(await screen.findByTestId('receive-rejected')).toHaveTextContent('format');
    expect(screen.getByTestId('receive-rejected')).not.toHaveTextContent('ab+cd');
    await waitFor(() => {
      expect(window.location.hash).toBe('#/geteilt');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await storage.receivedShares.get()).toEqual({ entries: [], landingSid: null });
    expect(await storage.shopping.list()).toEqual([]);

    cleanup();
    resetPendingShareHash();
    const unknown = createMemoryStorage();
    await unknown.profile.set(COMPLETE_PROFILE);
    window.location.hash = fragmentOf(recipePayload(1, 'Kitchen', 'not_a_recipe'));
    render(<App navigatorLanguages={['de-CH']} storage={unknown} />);
    expect(await screen.findByTestId('receive-rejected')).toHaveTextContent('id');
    expect(await unknown.receivedShares.get()).toEqual({ entries: [], landingSid: null });
    expect(window.location.hash).not.toContain('not_a_recipe');
  });

  it('switches the landing banner when the sender chip is paused and hides it when removed', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(COMPLETE_PROFILE);
    await openShare(fragmentOf(recipePayload(1, 'Kitchen')), storage);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/rezepte');
    });
    const banner = await screen.findByTestId(
      'shared-link-banner',
      undefined,
      LANDING_WAIT,
    );
    expect(banner).toHaveAttribute('data-landing-paused', 'false');
    fireEvent.click(
      screen.getByTestId('recipe-filters-chip-from').querySelector('button')!,
    );
    await waitFor(() => {
      expect(screen.getByTestId('shared-link-banner')).toHaveAttribute(
        'data-landing-paused',
        'true',
      );
    });
    expect(screen.getByTestId('shared-link-banner')).toHaveTextContent('pausiert');
    fireEvent.click(screen.getByTestId('recipe-filters-remove-from'));
    await waitFor(() => {
      expect(screen.queryByTestId('shared-link-banner')).toBeNull();
    });
  });

  it('hides the landing banner after switching to a different sender', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(COMPLETE_PROFILE);
    await storage.receivedShares.accept(
      tokenOf({
        v: 1,
        kind: 'recipe',
        sid: 'sadasend01',
        rev: 1,
        from: 'Ada',
        r: 'lentil_curry',
        p: 2,
      }),
      1_700_000_000_000,
    );
    await openShare(fragmentOf(recipePayload(1, 'Kitchen')), storage);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/rezepte');
    });
    expect(
      await screen.findByTestId('shared-link-banner', undefined, LANDING_WAIT),
    ).toHaveTextContent('Von Kitchen');
    fireEvent.click(screen.getByTestId('recipe-filters-open'));
    const senderButtons = await screen.findAllByTestId('filter-sender');
    const ada = senderButtons.find((button) => button.textContent?.includes('Ada'));
    expect(ada).toBeTruthy();
    fireEvent.click(ada!);
    fireEvent.click(screen.getByTestId('recipe-filter-apply'));
    await waitFor(() => {
      expect(screen.queryByTestId('shared-link-banner')).toBeNull();
    });
    expect(screen.getByTestId('recipe-filters-chip-from')).toHaveTextContent('Von Ada');
  });

  it('uses the anonymous sender label on the landing banner', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(COMPLETE_PROFILE);
    await openShare(fragmentOf(recipePayload()), storage);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/rezepte');
    });
    const banner = await screen.findByTestId(
      'shared-link-banner',
      undefined,
      LANDING_WAIT,
    );
    expect(banner).toHaveTextContent('Von (ohne Namen)');
    expect(banner).toHaveTextContent('nicht geprüft');
    expect(screen.getByTestId('recipe-filters-chip-from')).toHaveTextContent(
      'Von (ohne Namen)',
    );
  });

  it('opens a list share on the shopping list without writing items', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(COMPLETE_PROFILE);
    await openShare(
      fragmentOf({
        v: 1,
        kind: 'list',
        sid: 'slistrecv1',
        rev: 1,
        from: 'Kitchen',
        items: [{ i: 'potato', a: 500, u: 'g' }],
      }),
      storage,
    );
    await waitFor(() => {
      expect(window.location.hash).toBe('#/einkauf');
    });
    const banner = await screen.findByTestId('shared-link-banner');
    expect(banner).toHaveTextContent('erst nach deiner Bestätigung');
    expect(banner).toHaveTextContent('nicht geprüft');
    expect(await storage.shopping.list()).toEqual([]);
    expect(await screen.findByTestId('received-share-card')).toHaveTextContent(
      'Geteilte Einkaufsliste',
    );
    fireEvent.click(screen.getByTestId('received-take-slistrecv1'));
    await waitFor(async () => {
      const rows = await storage.shopping.list();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.food).toBe('potato');
      expect(rows[0]?.amount).toBe(500);
      expect(rows[0]?.unit).toBe('g');
    });
  });
});
