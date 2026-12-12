import { expect, test, type Page } from '@playwright/test';

async function scrollBodyTo(page: Page, targetTop: number): Promise<number> {
  return page.evaluate(
    (y) =>
      new Promise<number>((resolve) => {
        const body = document.querySelector<HTMLElement>(
          '[data-testid="screen-body"]',
        );
        if (!body) {
          resolve(0);
          return;
        }
        body.scrollTop = y;
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve(body.scrollTop);
          });
        });
      }),
    targetTop,
  );
}

async function readBodyScrollTop(page: Page): Promise<number> {
  return page.evaluate(() => {
    const body = document.querySelector<HTMLElement>(
      '[data-testid="screen-body"]',
    );
    return body ? body.scrollTop : -1;
  });
}

async function findVisibleCardTestId(page: Page): Promise<string> {
  const testId = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>(
      '[data-testid="screen-body"]',
    );
    if (!body) return null;
    const bodyRect = body.getBoundingClientRect();
    const bodyMid = (bodyRect.top + bodyRect.bottom) / 2;
    const cards = Array.from(
      body.querySelectorAll<HTMLElement>(
        'article[data-testid^="recipe-card-"]',
      ),
    );
    let bestId: string | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const card of cards) {
      const btn =
        card.querySelector<HTMLElement>('.edo-recipe-title-btn') ??
        card.querySelector<HTMLElement>('button');
      if (!btn) continue;
      const rect = btn.getBoundingClientRect();
      if (
        rect.height > 0 &&
        rect.top >= bodyRect.top + 8 &&
        rect.bottom <= bodyRect.bottom - 8
      ) {
        const mid = (rect.top + rect.bottom) / 2;
        const dist = Math.abs(mid - bodyMid);
        if (dist < bestDistance) {
          bestDistance = dist;
          bestId = card.getAttribute('data-testid');
        }
      }
    }
    return bestId;
  });
  expect(testId).not.toBeNull();
  return testId!;
}

test.describe('Recipe list scroll restoration (390x844, light & dark)', () => {
  test('restores scroll position on header back, bottom back, and browser back, and resets on TabBar and filter changes', async ({
    page,
  }, testInfo) => {
    const dark = testInfo.project.name.includes('dark');
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        const target = window as unknown as { __cspViolations?: string[] };
        target.__cspViolations = target.__cspViolations ?? [];
        target.__cspViolations.push(
          `${event.violatedDirective}: ${event.blockedURI}`,
        );
      });
    });

    await page.goto('/#/rezepte');
    await expect(page.locator('html')).toHaveAttribute(
      'data-eff',
      dark ? 'dark' : 'light',
    );
    await expect(
      page.getByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeVisible();

    // Scroll down inside the Screen body container and open a card currently in view
    const scrolledTop = await scrollBodyTo(page, 1400);
    expect(scrolledTop).toBeGreaterThanOrEqual(1000);
    const visibleCardId = await findVisibleCardTestId(page);
    await page
      .getByTestId(visibleCardId)
      .locator('.edo-recipe-title-btn')
      .click();

    await expect(page.getByTestId('ingredient-list')).toBeVisible();

    // 1. Go back via the detail header back button -> exact scroll position restored
    await page.locator('.edo-back-btn').click();
    await expect(
      page.getByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeVisible();
    const afterHeaderBack = await readBodyScrollTop(page);
    expect(Math.abs(afterHeaderBack - scrolledTop)).toBeLessThanOrEqual(2);

    // 2. Open the card again and go back via browser/system back -> scroll position restored
    await page
      .getByTestId(visibleCardId)
      .locator('.edo-recipe-title-btn')
      .click();
    await expect(page.getByTestId('ingredient-list')).toBeVisible();

    await page.goBack();
    await expect(
      page.getByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeVisible();
    const afterBrowserBack = await readBodyScrollTop(page);
    expect(Math.abs(afterBrowserBack - scrolledTop)).toBeLessThanOrEqual(2);

    // 3. Tap the Recipes tab while already on the list -> resets to the top
    await page.getByTestId('tab-rezepte').click();
    await expect
      .poll(() => readBodyScrollTop(page))
      .toBe(0);

    // 4. Apply a filter, scroll down, open a recipe, return via browser back ->
    //    filter stays active and scroll position is restored
    await page.getByTestId('recipe-filters-open').click();
    await page.getByTestId('filter-prop-anti_inflammatory').click();
    await page.getByTestId('recipe-filter-apply').click();
    await expect(
      page.getByTestId('recipe-filters-chip-prop:anti_inflammatory'),
    ).toBeVisible();

    const filteredTop = await scrollBodyTo(page, 1100);
    expect(filteredTop).toBeGreaterThanOrEqual(800);
    const filteredCardId = await findVisibleCardTestId(page);
    await page
      .getByTestId(filteredCardId)
      .locator('.edo-recipe-title-btn')
      .click();
    await expect(page.getByTestId('ingredient-list')).toBeVisible();

    await page.goBack();
    await expect(
      page.getByTestId('recipe-filters-chip-prop:anti_inflammatory'),
    ).toBeVisible();
    const afterFilteredBack = await readBodyScrollTop(page);
    expect(Math.abs(afterFilteredBack - filteredTop)).toBeLessThanOrEqual(2);

    // 5. Changing a filter (pausing the chip) resets scroll to top
    await page
      .getByTestId('recipe-filters-chip-prop:anti_inflammatory')
      .locator('button')
      .first()
      .click();
    await expect
      .poll(() => readBodyScrollTop(page))
      .toBe(0);

    // 6. Scroll down, navigate to another tab (Plan), then deliberately tap Recipes tab -> starts at top
    const beforeTabSwitch = await scrollBodyTo(page, 1200);
    expect(beforeTabSwitch).toBeGreaterThanOrEqual(1000);
    await page.getByTestId('tab-plan').click();
    await expect(page.getByRole('heading', { name: 'Plan' })).toBeVisible();

    await page.getByTestId('tab-rezepte').click();
    await expect(
      page.getByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeVisible();
    expect(await readBodyScrollTop(page)).toBe(0);

    // Verify no new localStorage key was written for scroll restoration
    const storageKeys = await page.evaluate(() =>
      Object.keys(window.localStorage),
    );
    expect(storageKeys.some((k) => k.toLowerCase().includes('scroll'))).toBe(
      false,
    );

    const cspViolations = await page.evaluate(() => {
      const target = window as unknown as { __cspViolations?: string[] };
      return target.__cspViolations ?? [];
    });
    expect(cspViolations).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
