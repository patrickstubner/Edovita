import { expect, test, type Page } from '@playwright/test';

function localTodayIso(): string {
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function watchCsp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const target = window as unknown as { __cspViolations?: string[] };
      target.__cspViolations = target.__cspViolations ?? [];
      target.__cspViolations.push(
        `${event.violatedDirective}: ${event.blockedURI}`,
      );
    });
  });
}

test.describe('Recipe filter follow-ups (#142)', () => {
  test('allergen chip label does not pause; pause stays on a separate control', async ({
    page,
  }) => {
    await watchCsp(page);
    await page.goto('/#/rezepte');
    await page.getByTestId('recipe-filters-open').click();
    await page.getByTestId('filter-allergen-gluten').click();
    await page.getByTestId('recipe-filter-apply').click();

    const chip = page.getByTestId('recipe-filters-chip-allergen:gluten');
    await expect(chip).toBeVisible();
    await expect(chip).not.toHaveClass(/paused/);
    await chip.getByText('Ohne Gluten').click();
    await expect(chip).not.toHaveClass(/paused/);

    const pause = page.getByTestId('recipe-filters-pause-allergen:gluten');
    const remove = page.getByTestId('recipe-filters-remove-allergen:gluten');
    await expect(pause).toBeVisible();
    const pauseBox = await pause.boundingBox();
    const removeBox = await remove.boundingBox();
    expect(pauseBox).not.toBeNull();
    expect(removeBox).not.toBeNull();
    expect(pauseBox!.height).toBeGreaterThanOrEqual(44);
    expect(removeBox!.x - (pauseBox!.x + pauseBox!.width)).toBeGreaterThanOrEqual(6);

    await pause.click();
    await expect(chip).toHaveClass(/paused/);
    await pause.click();
    await expect(chip).not.toHaveClass(/paused/);

    await page.setViewportSize({ width: 360, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('filter sheet section ids stay stable across languages', async ({ page }) => {
    await watchCsp(page);
    await page.goto('/#/rezepte');
    await page.getByTestId('recipe-filters-open').click();
    await expect(page.locator('#fg-meal')).toBeVisible();
    await expect(page.locator('#fg-allergen')).toBeVisible();
    await expect(page.locator('#fg-from')).toBeVisible();
    await expect(page.locator('[id^="fg-ef."]')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await page.getByTestId('lang-switch-btn').click();
    await page.getByRole('option', { name: /English/i }).click();
    await page.getByTestId('recipe-filters-open').click();
    await expect(page.locator('#fg-meal')).toBeVisible();
    await expect(page.locator('#fg-allergen')).toHaveText(/Allerg/i);
  });

  test('kcal field selects its value again after Enter', async ({ page }) => {
    await watchCsp(page);
    await page.addInitScript(() => {
      const original = HTMLInputElement.prototype.select;
      const target = window as unknown as { __kcalSelects?: number };
      target.__kcalSelects = 0;
      HTMLInputElement.prototype.select = function select(this: HTMLInputElement) {
        target.__kcalSelects = (target.__kcalSelects ?? 0) + 1;
        return original.call(this);
      };
    });
    await page.goto('/#/rezepte');
    await page.getByTestId('recipe-filters-open').click();
    await page.getByTestId('filter-kcal-on').click();
    const field = page.getByTestId('filter-kcal-from');
    await field.click();
    await field.fill('275');
    const before = await page.evaluate(
      () => (window as unknown as { __kcalSelects?: number }).__kcalSelects ?? 0,
    );
    await field.press('Enter');
    await expect(field).toHaveValue('275');
    const after = await page.evaluate(
      () => (window as unknown as { __kcalSelects?: number }).__kcalSelects ?? 0,
    );
    expect(after).toBeGreaterThan(before);
  });

  test('plan sender filter hides meals whose recipes are not in that share', async ({
    page,
    browser,
  }) => {
    await watchCsp(page);
    const today = localTodayIso();
    await page.goto('/#/plan');
    await page.getByTestId(`plan-add-${today}-dinner`).click();
    await page.getByTestId('plan-pick-oven_salmon').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await page.getByTestId('share-week').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-from').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const weekUrl =
      (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    await page.getByTestId('share-done').click();

    const recipient = await browser.newContext();
    const recv = await recipient.newPage();
    await watchCsp(recv);
    await recv.goto('/#/plan');
    await recv.getByTestId(`plan-add-${today}-lunch`).click();
    await recv.getByTestId('plan-pick-lentil_feta_salad').click();
    await recv.getByTestId('plan-sheet-confirm').click();
    await recv.getByTestId(`plan-add-${today}-dinner`).click();
    await recv.getByTestId('plan-pick-oven_salmon').click();
    await recv.getByTestId('plan-sheet-confirm').click();
    await expect(recv.getByText('Linsensalat mit Feta, Rüebli und Petersilie')).toBeVisible();
    await expect(recv.getByText('Ofenlachs mit Broccoli und Kartoffeln')).toBeVisible();

    await recv.goto(weekUrl);
    await recv.getByTestId('receive-add').click();
    await recv.getByTestId('receive-confirm-ok').click();
    await expect(recv).toHaveURL(/#\/einkauf/);
    await expect(recv.getByTestId('shop-filters-open')).toBeVisible();

    await recv.goto('/#/plan');
    await expect(recv).toHaveURL(/#\/plan/);
    await expect(recv.getByTestId('plan-filters-open')).toBeVisible();
    await recv.getByTestId('plan-filters-open').click();
    await recv.getByTestId('plan-filter-sheet-sender').click();
    await recv.getByRole('button', { name: 'Fertig' }).click();
    await expect(recv.getByTestId('plan-filter-note')).toContainText('Kitchen');
    await expect(
      recv.locator('[data-testid^="plan-open-"]').filter({
        hasText: 'Ofenlachs mit Broccoli und Kartoffeln',
      }),
    ).toBeVisible();
    await expect(
      recv.locator('[data-testid^="plan-open-"]').filter({
        hasText: 'Linsensalat mit Feta, Rüebli und Petersilie',
      }),
    ).toHaveCount(0);
    await recv.getByTestId('plan-filters-chip-from').getByRole('button').first().click();
    await expect(
      recv.locator('[data-testid^="plan-open-"]').filter({
        hasText: 'Linsensalat mit Feta, Rüebli und Petersilie',
      }),
    ).toBeVisible();
    await recipient.close();
  });

  test('shopping header and group counts follow the sender filter', async ({
    page,
    browser,
  }) => {
    await watchCsp(page);
    await page.goto('/#/rezept/oven_salmon');
    await page.getByTestId('share-recipe-detail').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-from').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const recipeUrl =
      (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    await page.getByTestId('share-done').click();

    const recipient = await browser.newContext();
    const recv = await recipient.newPage();
    await watchCsp(recv);
    await recv.goto('/#/rezept/lentil_curry');
    await recv.getByTestId('add-to-shopping-btn').click();
    await expect(recv).toHaveURL(/#\/einkauf/);
    await recv.getByTestId('catalog-search-input').fill('Hafer');
    await recv.getByTestId('catalog-add-oats').click();
    await expect(recv.getByTestId('shop-row-oats__g')).toBeVisible();

    await recv.goto(recipeUrl);
    await recv.getByTestId('receive-add').click();
    await recv.getByTestId('receive-confirm-ok').click();
    await expect(recv).toHaveURL(/#\/einkauf/);
    await expect(recv.getByTestId('shop-row-oats__g')).toBeVisible();

    const before = await recv.locator('[data-testid^="shop-row-"]').count();
    expect(before).toBeGreaterThan(1);

    await recv.getByTestId('shop-filters-open').click();
    await recv.getByTestId('shop-filter-sheet-sender').click();
    await recv.getByRole('button', { name: 'Fertig' }).click();
    await expect(recv.getByTestId('shop-row-oats__g')).toHaveCount(0);
    const after = await recv.locator('[data-testid^="shop-row-"]').count();
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(before);
    await expect(recv.getByTestId('shop-group-dairy')).toHaveCount(0);
    const header = recv.getByTestId('shop-subtitle').or(recv.getByTestId('shop-sub'));
    await expect(header).toBeVisible();
    for (const group of await recv.locator('[data-testid^="shop-group-"]').all()) {
      const groupRows = await group.locator('[data-testid^="shop-row-"]').count();
      await expect(group).toContainText(`(${groupRows})`);
    }
    await recipient.close();
  });
});
