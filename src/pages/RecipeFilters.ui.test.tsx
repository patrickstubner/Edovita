import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../app/App.tsx';
import { asFoodId, emptyShareHistory, rxRecord, type Profile } from '../domain/index.ts';
import { resetRecipeFilterSession } from '../hooks/useRecipeFilters.ts';
import { addCatalogItem, setState } from '../shopping/index.ts';
import { createMemoryStorage, type StorageBundle } from '../storage/index.ts';

function readyProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'primary',
    name: 'Sam',
    birthDate: '1990-05-15',
    sexForCalc: 'm',
    heightCm: 178,
    currentWeightKg: 82,
    targetWeightKg: 75,
    goal: 'lose',
    pace: 'sustainable',
    proteinTargetG: 110,
    onboardingComplete: true,
    ...overrides,
  };
}

function reloadApp(storage: StorageBundle, hash: string): void {
  cleanup();
  resetRecipeFilterSession();
  window.location.hash = hash;
  render(<App navigatorLanguages={['de-CH']} storage={storage} />);
}

afterEach(() => {
  cleanup();
  resetRecipeFilterSession();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

describe('recipe filter UI', () => {
  it('includes, excludes, and pauses a chip', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezepte';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(
      await screen.findByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('recipe-filters-open'));
    fireEvent.click(screen.getByTestId('filter-item-onion'));
    fireEvent.click(screen.getByTestId('recipe-filter-apply'));

    const included = await screen.findByTestId('recipe-filters-chip-tri:onion');
    expect(included).toHaveTextContent('Mit Zwiebeln');
    const pause = () => within(included).getAllByRole('button')[0]!;
    expect(pause()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(pause());
    expect(pause()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(pause());
    expect(pause()).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('recipe-filters-remove-tri:onion'));
    expect(screen.queryByTestId('recipe-filters-chip-tri:onion')).toBeNull();

    fireEvent.click(screen.getByTestId('recipe-filters-open'));
    fireEvent.click(screen.getByTestId('filter-item-onion'));
    fireEvent.click(screen.getByTestId('filter-item-onion'));
    fireEvent.click(screen.getByTestId('recipe-filter-apply'));
    expect(await screen.findByTestId('recipe-filters-chip-tri:onion')).toHaveTextContent(
      'Ohne Zwiebeln',
    );
  });

  it('keeps a removed profile dislike off, then applies a later profile edit', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(
      readyProfile({ excludedPreferences: ['mushrooms'] }),
    );
    window.location.hash = '#/rezepte';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByTestId('recipe-filters-chip-tri:mushrooms'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('recipe-filters-remove-tri:mushrooms'));
    expect(screen.queryByTestId('recipe-filters-chip-tri:mushrooms')).toBeNull();

    fireEvent.click(screen.getByTestId('tab-profil'));
    fireEvent.click(await screen.findByTestId('profil-vorlieben-btn'));
    fireEvent.click(await screen.findByTestId('profil-pref-onion'));
    await waitFor(async () => {
      expect((await storage.profile.get())?.excludedPreferences).toEqual([
        'mushrooms',
        'onion',
      ]);
    });

    fireEvent.click(screen.getByTestId('tab-rezepte'));
    expect(
      await screen.findByTestId('recipe-filters-chip-tri:onion'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('recipe-filters-chip-tri:mushrooms')).toBeNull();
  });

  it('keeps a removed profile dislike off after a reload', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(readyProfile({ excludedPreferences: ['onion'] }));
    window.location.hash = '#/rezepte';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('recipe-filters-chip-tri:onion')).toHaveTextContent(
      'Ohne Zwiebeln',
    );
    fireEvent.click(screen.getByTestId('recipe-filters-remove-tri:onion'));
    expect(screen.queryByTestId('recipe-filters-chip-tri:onion')).toBeNull();

    reloadApp(storage, '#/rezepte');
    expect(
      await screen.findByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeInTheDocument();
    const started = Date.now();
    await waitFor(() => {
      expect(Date.now() - started).toBeGreaterThan(40);
      expect(screen.queryByTestId('recipe-filters-chip-tri:onion')).toBeNull();
    });
  });

  it('keeps a manual exclusion and the new profile dislike after a reload', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(readyProfile({ excludedPreferences: ['onion'] }));
    window.location.hash = '#/rezepte';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('recipe-filters-chip-tri:onion')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('recipe-filters-open'));
    fireEvent.click(screen.getByTestId('filter-allergen-gluten'));
    fireEvent.click(screen.getByTestId('recipe-filter-apply'));
    expect(await screen.findByTestId('recipe-filters-chip-allergen:gluten')).toHaveTextContent(
      'Ohne Gluten',
    );

    fireEvent.click(screen.getByTestId('tab-profil'));
    fireEvent.click(await screen.findByTestId('profil-vorlieben-btn'));
    fireEvent.click(await screen.findByTestId('profil-pref-onion'));
    await waitFor(async () => {
      expect((await storage.profile.get())?.excludedPreferences).toBeUndefined();
    });
    fireEvent.click(screen.getByTestId('profil-pref-cilantro'));
    await waitFor(async () => {
      expect((await storage.profile.get())?.excludedPreferences).toEqual(['cilantro']);
    });

    fireEvent.click(screen.getByTestId('tab-rezepte'));
    expect(await screen.findByTestId('recipe-filters-chip-tri:cilantro')).toHaveTextContent(
      'Ohne Koriander',
    );
    expect(screen.getByTestId('recipe-filters-chip-allergen:gluten')).toBeInTheDocument();
    expect(screen.queryByTestId('recipe-filters-chip-tri:onion')).toBeNull();

    reloadApp(storage, '#/rezepte');
    expect(await screen.findByTestId('recipe-filters-chip-tri:cilantro')).toHaveTextContent(
      'Ohne Koriander',
    );
    expect(screen.getByTestId('recipe-filters-chip-allergen:gluten')).toHaveTextContent(
      'Ohne Gluten',
    );
    expect(screen.queryByTestId('recipe-filters-chip-tri:onion')).toBeNull();
  });

  it('seeds a profile dislike again when it is turned off and on away from Recipes', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(readyProfile({ excludedPreferences: ['onion'] }));
    window.location.hash = '#/rezepte';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('recipe-filters-chip-tri:onion')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('recipe-filters-remove-tri:onion'));
    expect(screen.queryByTestId('recipe-filters-chip-tri:onion')).toBeNull();

    fireEvent.click(screen.getByTestId('tab-profil'));
    fireEvent.click(await screen.findByTestId('profil-vorlieben-btn'));
    fireEvent.click(await screen.findByTestId('profil-pref-onion'));
    await waitFor(async () => {
      expect((await storage.profile.get())?.excludedPreferences).toBeUndefined();
    });
    fireEvent.click(screen.getByTestId('profil-pref-onion'));
    await waitFor(async () => {
      expect((await storage.profile.get())?.excludedPreferences).toEqual(['onion']);
    });

    fireEvent.click(screen.getByTestId('tab-rezepte'));
    expect(await screen.findByTestId('recipe-filters-chip-tri:onion')).toHaveTextContent(
      'Ohne Zwiebeln',
    );
  });

  it('clears only the visible cart rows when a sender filter is active', async () => {
    const storage = createMemoryStorage();
    const listed = setState(
      setState(
        addCatalogItem(
          addCatalogItem([], asFoodId('potato'), { amount: 500, unit: 'g' }),
          asFoodId('milk'),
          { amount: 200, unit: 'ml' },
        ),
        'potato__g',
        'cart',
      ),
      'milk__ml',
      'cart',
    );
    await storage.shopping.replaceAll(listed);
    await storage.shareHistory.replace(
      rxRecord(
        emptyShareHistory(),
        'sfilter0001',
        1,
        [{ food: 'potato', unit: 'g', amount: 500 }],
        { from: 'Ada', kind: 'recipe' },
      ),
    );
    window.location.hash = '#/einkauf';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('shop-row-potato__g')).toHaveAttribute(
      'data-state',
      'cart',
    );
    expect(screen.getByTestId('shop-row-milk__ml')).toHaveAttribute('data-state', 'cart');

    fireEvent.click(screen.getByTestId('shop-filters-open'));
    fireEvent.click(await screen.findByTestId('shop-filter-sheet-sender'));
    expect(screen.queryByTestId('shop-row-milk__ml')).toBeNull();
    expect(screen.getByTestId('shop-row-potato__g')).toBeInTheDocument();
    expect(screen.getByTestId('shop-clear-done')).toHaveTextContent('Nur sichtbare leeren');

    fireEvent.click(screen.getByTestId('shop-clear-done'));
    await waitFor(() => {
      expect(screen.queryByTestId('shop-row-potato__g')).toBeNull();
    });
    const stored = await storage.shopping.list();
    expect(stored.map((item) => item.id)).toEqual(['milk__ml']);
    expect(stored[0]?.state).toBe('cart');

    fireEvent.click(screen.getByTestId('shop-filters-remove-from'));
    expect(await screen.findByTestId('shop-row-milk__ml')).toHaveAttribute(
      'data-state',
      'cart',
    );
  });
});
