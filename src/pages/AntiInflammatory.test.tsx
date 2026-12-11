import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../app/App.tsx';
import { SHARE_IMPORT_ROUTE } from '../domain/index.ts';
import { resetRecipeFilterSession } from '../hooks/useRecipeFilters.ts';
import { createMemoryStorage } from '../storage/index.ts';
import { resetRememberedShareFragment } from './ShareReceivePage.tsx';

function decodeShareUrl(url: string): Record<string, unknown> {
  const idx = url.indexOf(SHARE_IMPORT_ROUTE);
  const b64 = url.slice(idx + SHARE_IMPORT_ROUTE.length);
  const padded =
    b64.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - (b64.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<
    string,
    unknown
  >;
}

afterEach(() => {
  cleanup();
  resetRecipeFilterSession();
  resetRememberedShareFragment();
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
    expect(screen.getByTestId('recipe-card-bresaola_rolls')).toBeInTheDocument();
    expect(screen.queryByTestId('recipe-card-pho')).toBeNull();
    expect(screen.queryByTestId('recipe-card-bundner_barley_soup')).toBeNull();
    expect(screen.queryByTestId('recipe-card-alpler_magronen_light')).toBeNull();

    const visibleCards = screen
      .getByTestId('recipe-list')
      .querySelectorAll('article');
    expect(visibleCards).toHaveLength(190);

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

  it('shows status notes without a switch on fits and shows change hints directly on not_suitable recipes in German', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezept/lentil_curry';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(
      await screen.findByTestId('anti-inflammatory-panel'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ai-detail-badge')).toHaveTextContent('Passt');
    expect(screen.queryByTestId('ai-detail-switch')).toBeNull();
    expect(screen.queryByTestId('ai-change-hints')).toBeNull();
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
    const phoHints = screen.getByTestId('ai-change-hints');
    expect(phoHints).toBeInTheDocument();
    expect(phoHints).toHaveTextContent(/Zucker/i);
    expect(phoHints).toHaveTextContent(/Soba-Nudeln/i);
    expect(phoHints).toHaveTextContent(/Pouletbrust/i);
  });

  it('stores adapted variant in the plan, labels it clearly, and builds shopping list with adapted ingredients and labels', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/rezept/thai_curry';
    render(<App navigatorLanguages={['en-GB']} storage={storage} />);

    const sw = await screen.findByTestId('ai-detail-switch');
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');

    // Add adapted recipe to plan
    fireEvent.click(screen.getByTestId('add-to-plan-btn'));
    expect(
      await screen.findByTestId('plan-variant-opt-anti_inflammatory'),
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('plan-sheet-confirm'));

    // Plan shows the stored adapted variant label
    await screen.findByRole('heading', { name: 'Plan' });
    const storedPlan = await storage.plan.get();
    expect(storedPlan.items).toHaveLength(1);
    const savedId = storedPlan.items[0]!.id;
    expect(storedPlan.items[0]?.variant).toBe('anti_inflammatory');

    const planTag = await screen.findByTestId(`plan-variant-${savedId}`);
    expect(planTag).toHaveAttribute('data-variant', 'anti_inflammatory');
    expect(planTag).toHaveTextContent('Anti-inflammatory (adapted)');

    // Build shopping list -> uses brown rice, omits jasmine rice and sugar, labels rows
    fireEvent.click(screen.getByTestId('plan-make-shop-btn'));
    const brownRiceRow = await screen.findByTestId('shop-row-brown_rice__g');
    expect(brownRiceRow).toBeInTheDocument();
    expect(screen.getByTestId('shop-variant-brown_rice__g')).toHaveTextContent(
      'Anti-inflammatory (adapted)',
    );
    expect(screen.queryByTestId('shop-row-jasmine_rice__g')).toBeNull();
    expect(screen.queryByTestId('shop-row-sugar__g')).toBeNull();

    // Source sheet also labels the adapted recipe
    fireEvent.click(screen.getByTestId('shop-src-brown_rice__g'));
    const srcSheet = await screen.findByTestId('shop-src-sheet');
    expect(
      within(srcSheet).getByTestId('shop-src-variant-0'),
    ).toHaveTextContent('Anti-inflammatory (adapted)');
  });

  it('sends variant in share payload, shows adapted label and ingredients for recipient, and treats legacy shares without variant as original', async () => {
    const senderStorage = createMemoryStorage();
    window.location.hash = '#/rezept/thai_curry';
    render(<App navigatorLanguages={['en-GB']} storage={senderStorage} />);

    // Turn adapted switch ON and share
    fireEvent.click(await screen.findByTestId('ai-detail-switch'));
    fireEvent.click(screen.getByTestId('share-recipe-detail'));
    expect(
      await screen.findByTestId('share-variant-opt-anti_inflammatory'),
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByTestId('share-label'), {
      target: { value: 'Home' },
    });
    fireEvent.click(screen.getByTestId('share-submit'));

    await screen.findByTestId('share-result-to');
    const shareUrl =
      screen.getByTestId('share-sheet').getAttribute('data-share-url') ?? '';
    const decoded = decodeShareUrl(shareUrl);
    expect(decoded.kind).toBe('recipe');
    expect(decoded.variant).toBe('anti_inflammatory');

    // Open the share link as recipient -> adapted label & adapted ingredients
    const fragment = shareUrl.slice(shareUrl.indexOf(SHARE_IMPORT_ROUTE));
    cleanup();
    resetRememberedShareFragment();
    const recipientStorage = createMemoryStorage();
    window.location.hash = fragment;
    render(<App navigatorLanguages={['en-GB']} storage={recipientStorage} />);

    const mealVariant = await screen.findByTestId('receive-meal-variant');
    expect(mealVariant).toHaveAttribute('data-variant', 'anti_inflammatory');
    expect(mealVariant).toHaveTextContent('Anti-inflammatory (adapted)');

    const ticks = screen.getAllByTestId(/receive-tick-/);
    const foods = ticks.map((el) => el.getAttribute('data-food'));
    expect(foods).toContain('brown_rice');
    expect(foods).not.toContain('jasmine_rice');
    expect(foods).not.toContain('sugar');

    // Confirm -> recipient shopping list gets adapted ingredients with adapted label
    fireEvent.click(screen.getByTestId('receive-add'));
    fireEvent.click(await screen.findByTestId('receive-confirm-ok'));
    await waitFor(() => {
      expect(window.location.hash.startsWith('#/einkauf')).toBe(true);
    });
    expect(await screen.findByTestId('shop-row-brown_rice__g')).toBeInTheDocument();
    expect(screen.getByTestId('shop-variant-brown_rice__g')).toHaveTextContent(
      'Anti-inflammatory (adapted)',
    );
    expect(screen.queryByTestId('shop-row-jasmine_rice__g')).toBeNull();

    // Legacy share without variant field is treated as original
    cleanup();
    resetRememberedShareFragment();
    const legacyJson = JSON.stringify({
      v: 1,
      kind: 'recipe',
      sid: 'slegacy0002',
      rev: 1,
      r: 'thai_curry',
      p: 4,
    });
    const legacyFragment = `${SHARE_IMPORT_ROUTE}${Buffer.from(legacyJson, 'utf8').toString('base64url')}`;
    const legacyStorage = createMemoryStorage();
    window.location.hash = legacyFragment;
    render(<App navigatorLanguages={['en-GB']} storage={legacyStorage} />);

    const legacyVariant = await screen.findByTestId('receive-meal-variant');
    expect(legacyVariant).toHaveAttribute('data-variant', 'original');
    expect(legacyVariant).toHaveTextContent('Original');
    const legacyFoods = screen
      .getAllByTestId(/receive-tick-/)
      .map((el) => el.getAttribute('data-food'));
    expect(legacyFoods).toContain('jasmine_rice');
    expect(legacyFoods).toContain('sugar');
    expect(legacyFoods).not.toContain('brown_rice');
  });
});
