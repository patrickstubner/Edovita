import { afterEach, describe, expect, it } from '@rstest/core';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from '../app/App.tsx';
import {
  getRecipeListScrollTop,
  resetRecipeFilterSession,
  resetRecipeListScroll,
  saveRecipeListScroll,
} from '../hooks/index.ts';
import { createMemoryStorage } from '../storage/index.ts';

afterEach(() => {
  cleanup();
  resetRecipeFilterSession();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
  document.getElementById('root')?.removeAttribute('inert');
});

async function waitForRecipesPage(): Promise<void> {
  await screen.findByTestId('recipe-list', {}, { timeout: 5000 });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Recipes for you',
  );
}

async function navigateByHash(
  hash: string,
  expectedTestId: string,
): Promise<void> {
  await waitFor(
    () => {
      if (screen.queryByTestId(expectedTestId) === null) {
        const previous = window.location.href;
        window.location.hash = hash;
        window.dispatchEvent(
          new HashChangeEvent('hashchange', {
            oldURL: previous,
            newURL: window.location.href,
          }),
        );
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
      expect(screen.getByTestId(expectedTestId)).toBeInTheDocument();
    },
    { timeout: 5000 },
  );
}

describe('recipe list scroll restoration', () => {
  it('saves, clamps, and resets scroll offsets in memory without touching localStorage', () => {
    expect(getRecipeListScrollTop()).toBe(0);

    saveRecipeListScroll(640, 'k1');
    expect(getRecipeListScrollTop()).toBe(640);

    saveRecipeListScroll(-50, 'k1');
    expect(getRecipeListScrollTop()).toBe(0);

    saveRecipeListScroll(Number.NaN, 'k1');
    expect(getRecipeListScrollTop()).toBe(0);

    saveRecipeListScroll(880, 'k1');
    expect(getRecipeListScrollTop()).toBe(880);

    resetRecipeListScroll();
    expect(getRecipeListScrollTop()).toBe(0);
    expect(window.localStorage.length).toBe(0);
  });

  it(
    'restores exact scroll position on detail header back and browser back',
    async () => {
      const storage = createMemoryStorage();
      window.location.hash = '#/rezepte';
      render(<App navigatorLanguages={['en-GB']} storage={storage} />);

      await waitForRecipesPage();

      // Scroll inside Screen body and open a recipe
      const initialBody = screen.getByTestId('screen-body');
      initialBody.scrollTop = 940;
      fireEvent.scroll(initialBody);
      expect(getRecipeListScrollTop()).toBe(940);

      const thaiCard = screen.getByTestId('recipe-card-thai_curry');
      fireEvent.click(within(thaiCard).getAllByRole('button')[0]!);

      expect(
        await screen.findByTestId(
          'anti-inflammatory-panel',
          {},
          { timeout: 5000 },
        ),
      ).toBeInTheDocument();

      // 1. Return via detail header back button
      fireEvent.click(screen.getByRole('button', { name: 'Back to recipes' }));
      await waitForRecipesPage();
      expect(screen.getByTestId('screen-body').scrollTop).toBe(940);

      // 2. Return via browser/system back (hashchange / popstate)
      fireEvent.click(
        within(screen.getByTestId('recipe-card-thai_curry')).getAllByRole(
          'button',
        )[0]!,
      );
      expect(
        await screen.findByTestId(
          'anti-inflammatory-panel',
          {},
          { timeout: 5000 },
        ),
      ).toBeInTheDocument();

      await navigateByHash('#/rezepte', 'recipe-list');
      await waitForRecipesPage();
      expect(screen.getByTestId('screen-body').scrollTop).toBe(940);

      // No scroll key written to localStorage
      expect(window.localStorage.length).toBe(0);
    },
    15_000,
  );

  it(
    'restores exact scroll position on bottom back button from recipe not-found',
    async () => {
      const storage = createMemoryStorage();
      window.location.hash = '#/rezepte';
      render(<App navigatorLanguages={['en-GB']} storage={storage} />);

      await waitForRecipesPage();

      const initialBody = screen.getByTestId('screen-body');
      initialBody.scrollTop = 820;
      fireEvent.scroll(initialBody);
      expect(getRecipeListScrollTop()).toBe(820);

      await navigateByHash('#/rezept/does_not_exist', 'recipe-not-found');
      const backButtons = screen.getAllByRole('button', {
        name: 'Back to recipes',
      });
      expect(backButtons.length).toBeGreaterThanOrEqual(2);
      fireEvent.click(backButtons[backButtons.length - 1]!);

      await waitForRecipesPage();
      expect(screen.getByTestId('screen-body').scrollTop).toBe(820);
      expect(window.localStorage.length).toBe(0);
    },
    15_000,
  );

  it(
    'keeps active filters on return, resets scroll on filter change, and resets on deliberate TabBar taps',
    async () => {
      const storage = createMemoryStorage();
      window.location.hash = '#/rezepte';
      render(<App navigatorLanguages={['en-GB']} storage={storage} />);

      await waitForRecipesPage();

      // Apply Anti-inflammatory filter
      fireEvent.click(screen.getByTestId('recipe-filters-open'));
      fireEvent.click(
        await screen.findByTestId(
          'filter-prop-anti_inflammatory',
          {},
          { timeout: 5000 },
        ),
      );
      fireEvent.click(screen.getByTestId('recipe-filter-apply'));

      expect(
        await screen.findByTestId(
          'recipe-filters-chip-prop:anti_inflammatory',
          {},
          { timeout: 5000 },
        ),
      ).toBeInTheDocument();

      // Scroll down in the filtered list and open a recipe
      const filteredBody = screen.getByTestId('screen-body');
      filteredBody.scrollTop = 620;
      fireEvent.scroll(filteredBody);

      fireEvent.click(
        within(screen.getByTestId('recipe-card-thai_curry')).getAllByRole(
          'button',
        )[0]!,
      );
      expect(
        await screen.findByTestId(
          'anti-inflammatory-panel',
          {},
          { timeout: 5000 },
        ),
      ).toBeInTheDocument();

      // Return via header back button: filter chip stays active AND scroll restores
      fireEvent.click(screen.getByRole('button', { name: 'Back to recipes' }));
      expect(
        await screen.findByTestId(
          'recipe-filters-chip-prop:anti_inflammatory',
          {},
          { timeout: 5000 },
        ),
      ).toBeInTheDocument();
      expect(screen.getByTestId('screen-body').scrollTop).toBe(620);

      // Changing filter (pausing chip) resets scroll to top
      const chip = screen.getByTestId(
        'recipe-filters-chip-prop:anti_inflammatory',
      );
      fireEvent.click(within(chip).getAllByRole('button')[0]!);
      await waitFor(() => {
        expect(screen.getByTestId('screen-body').scrollTop).toBe(0);
      });
      expect(getRecipeListScrollTop()).toBe(0);

      // Scroll down again, then tap Recipes tab while ALREADY on the list -> resets to top
      const activeBody = screen.getByTestId('screen-body');
      activeBody.scrollTop = 510;
      fireEvent.scroll(activeBody);
      expect(getRecipeListScrollTop()).toBe(510);

      fireEvent.click(screen.getByTestId('tab-rezepte'));
      expect(screen.getByTestId('screen-body').scrollTop).toBe(0);
      expect(getRecipeListScrollTop()).toBe(0);

      // Scroll down again, switch to Plan tab, then deliberately tap Recipes tab -> starts at top
      activeBody.scrollTop = 730;
      fireEvent.scroll(activeBody);
      expect(getRecipeListScrollTop()).toBe(730);

      fireEvent.click(screen.getByTestId('tab-plan'));
      expect(
        await screen.findByRole('heading', { name: 'Plan' }, { timeout: 5000 }),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('tab-rezepte'));
      await waitForRecipesPage();
      expect(screen.getByTestId('screen-body').scrollTop).toBe(0);
      expect(getRecipeListScrollTop()).toBe(0);
    },
    15_000,
  );
});
