import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../app/App.tsx';
import { resetRecipeFilterSession } from '../hooks/useRecipeFilters.ts';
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

describe('anti-inflammatory diet UI (badges, filter, detail switch, info note)', () => {
  it('shows colored status badges on tiles and filters to fits + fits_with_changes only', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezepte';
    render(<App navigatorLanguages={['en-GB']} storage={storage} />);

    expect(
      await screen.findByRole('heading', { name: 'Recipes for you' }),
    ).toBeInTheDocument();

    // All three badge statuses appear on tiles with clear labels
    const lentilBadge = screen.getByTestId('ai-badge-lentil_curry');
    expect(lentilBadge).toHaveAttribute('data-ai-status', 'fits');
    expect(lentilBadge).toHaveTextContent('Fits');

    const thaiBadge = screen.getByTestId('ai-badge-thai_curry');
    expect(thaiBadge).toHaveAttribute('data-ai-status', 'fits_with_changes');
    expect(thaiBadge).toHaveTextContent('With swaps');

    const phoBadge = screen.getByTestId('ai-badge-pho');
    expect(phoBadge).toHaveAttribute('data-ai-status', 'not_suitable');
    expect(phoBadge).toHaveTextContent('Not suitable');

    // Open filter sheet and toggle Anti-inflammatory
    fireEvent.click(screen.getByTestId('recipe-filters-open'));
    expect(screen.getByTestId('filter-prop-anti_inflammatory')).toHaveTextContent(
      'Anti-inflammatory',
    );

    // Inline medical guidance note behind info icon inside filter sheet
    fireEvent.click(screen.getByTestId('filter-ai-info-btn'));
    expect(screen.getByTestId('filter-ai-info-note')).toHaveTextContent(
      /does not replace advice from a doctor or a nutritionist/i,
    );

    fireEvent.click(screen.getByTestId('filter-prop-anti_inflammatory'));
    fireEvent.click(screen.getByTestId('recipe-filter-apply'));

    // Chip is shown; fits + fits_with_changes stay visible; not_suitable are hidden
    const chip = await screen.findByTestId(
      'recipe-filters-chip-prop:anti_inflammatory',
    );
    expect(chip).toHaveTextContent('Anti-inflammatory');
    expect(screen.getByTestId('recipe-card-lentil_curry')).toBeInTheDocument();
    expect(screen.getByTestId('recipe-card-thai_curry')).toBeInTheDocument();
    expect(screen.queryByTestId('recipe-card-pho')).toBeNull();
    expect(screen.queryByTestId('recipe-card-bresaola_rolls')).toBeNull();
    expect(screen.queryByTestId('recipe-card-alpler_magronen_light')).toBeNull();

    const visibleCards = screen
      .getByTestId('recipe-list')
      .querySelectorAll('article');
    expect(visibleCards).toHaveLength(175);

    // Pause chip restores all 200 recipes
    const pauseBtn = within(chip).getAllByRole('button')[0]!;
    fireEvent.click(pauseBtn);
    expect(screen.getByTestId('recipe-card-pho')).toBeInTheDocument();
    expect(
      screen.getByTestId('recipe-list').querySelectorAll('article'),
    ).toHaveLength(200);

    // Remove chip clears the filter
    fireEvent.click(
      screen.getByTestId('recipe-filters-remove-prop:anti_inflammatory'),
    );
    expect(
      screen.queryByTestId('recipe-filters-chip-prop:anti_inflammatory'),
    ).toBeNull();
  });

  it('toggles adapted ingredients and concrete change hints in recipe detail and shows disclaimer behind info icon', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezept/thai_curry';
    render(<App navigatorLanguages={['en-GB']} storage={storage} />);

    expect(
      await screen.findByTestId('anti-inflammatory-panel'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ai-detail-badge')).toHaveAttribute(
      'data-ai-status',
      'fits_with_changes',
    );
    expect(screen.getByTestId('ai-reasons')).toHaveTextContent(/jasmine rice/i);
    expect(screen.getByTestId('ai-reasons')).toHaveTextContent(/sugar/i);

    // Switch starts OFF: original jasmine rice and sugar are in the ingredient list
    const sw = screen.getByTestId('ai-detail-switch');
    expect(sw).toHaveAttribute('role', 'switch');
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByTestId('ai-change-hints')).toBeNull();

    const ingList = screen.getByTestId('ingredient-list');
    expect(ingList).toHaveTextContent(/jasmine rice/i);
    expect(screen.getByTestId('ingredient-sugar-8')).toHaveTextContent(
      /sugar/i,
    );

    // Turn switch ON: jasmine rice swaps to brown rice, sugar is omitted, change hints appear
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    const hints = screen.getByTestId('ai-change-hints');
    expect(hints).toHaveTextContent(/brown rice/i);
    expect(hints).toHaveTextContent(/jasmine rice/i);
    expect(hints).toHaveTextContent(/omit sugar/i);

    expect(ingList).toHaveTextContent(/brown rice/i);
    expect(ingList).toHaveTextContent(/instead of jasmine rice/i);
    expect(screen.queryByTestId('ingredient-sugar-8')).toBeNull();

    // Info icon opens portaled disclaimer dialog and Escape closes it
    fireEvent.click(screen.getByTestId('ai-info-btn'));
    const dialog = await screen.findByTestId('ai-info-dialog');
    expect(dialog).toHaveTextContent(
      /does not replace advice from a doctor or a nutritionist/i,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('ai-info-dialog')).toBeNull();

    // Turn switch OFF: original ingredients return
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByTestId('ai-change-hints')).toBeNull();
    expect(ingList).toHaveTextContent(/jasmine rice/i);
  });

  it('shows status notes without a switch on fits and not_suitable recipes in German', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezept/lentil_curry';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByTestId('anti-inflammatory-panel'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ai-detail-badge')).toHaveTextContent('Passt');
    expect(screen.queryByTestId('ai-detail-switch')).toBeNull();
    expect(screen.getByTestId('ai-status-note')).toHaveTextContent(
      /ohne Anpassungen/i,
    );

    cleanup();
    window.location.hash = '#/rezept/pho';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(
      await screen.findByTestId('anti-inflammatory-panel'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ai-detail-badge')).toHaveTextContent(
      'Nicht geeignet',
    );
    expect(screen.queryByTestId('ai-detail-switch')).toBeNull();
    expect(screen.getByTestId('ai-status-note')).toHaveTextContent(
      /passt nicht gut/i,
    );
  });
});
