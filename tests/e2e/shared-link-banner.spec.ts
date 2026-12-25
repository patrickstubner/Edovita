import { expect, test, type Page } from '@playwright/test';

function encodeShareUrl(payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload);
  const body = Buffer.from(json, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `/#/geteilt#import=${body}`;
}

async function finishOnboarding(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('home-onboarding-btn').click();
  await page.getByTestId('goal-option-lose').click();
  await page.getByTestId('onboarding-next-btn').click();
  await page.getByTestId('profile-name-input').fill('Sam');
  await page.getByTestId('height-input').fill('175');
  await page.getByTestId('height-input').press('Enter');
  await page.getByTestId('dob-day').fill('15');
  await page.getByTestId('dob-month').selectOption('5');
  await page.getByTestId('dob-year').fill('1990');
  await page.getByTestId('weight-input').fill('80');
  await page.getByTestId('weight-input').press('Enter');
  await page.getByTestId('sex-option-m').click();
  await page.getByTestId('onboarding-next-btn').click();
  await page.getByTestId('onboarding-next-btn').click();
  await page.getByTestId('onboarding-finish-btn').click();
  await expect(page.getByTestId('today-page')).toBeVisible();
}

function localTodayIso(): string {
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

test.describe('shared-link banner', () => {
  test('shows active and paused copy on Recipes, Plan, and Shopping, then hides on remove', async ({
    page,
  }) => {
    await finishOnboarding(page);

    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'recipe',
        sid: 'srecipeban1',
        rev: 1,
        from: 'Kitchen',
        r: 'oven_salmon',
        p: 2,
      }),
    );
    await expect(page).toHaveURL(/#\/rezepte$/);
    const recipeBanner = page.getByTestId('shared-link-banner');
    await expect(recipeBanner).toContainText('Über einen geteilten Link geöffnet');
    await expect(recipeBanner).toContainText('Von Kitchen');
    await expect(recipeBanner).toContainText('geteilte Rezept zuerst');
    await expect(page.getByTestId('shared-link-unverified')).toContainText('nicht geprüft');
    await page.getByTestId('recipe-filters-chip-from').locator('button').first().click();
    await expect(recipeBanner).toHaveAttribute('data-landing-paused', 'true');
    await expect(recipeBanner).toContainText('pausiert');
    await expect(recipeBanner.locator('use')).toHaveAttribute('href', '#i-pause');
    await page.getByTestId('recipe-filters-remove-from').click();
    await expect(page.getByTestId('shared-link-banner')).toHaveCount(0);

    const today = localTodayIso();
    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'day',
        sid: 'sdaybanner1',
        rev: 1,
        from: 'Kitchen',
        date: today,
        items: [{ s: 'dinner', r: 'oven_salmon', p: 2 }],
      }),
    );
    await expect(page).toHaveURL(/#\/plan$/);
    const planBanner = page.getByTestId('shared-link-banner');
    await expect(planBanner).toContainText('Geteilte Tage sind nur zur Ansicht');
    await expect(page.getByTestId('shared-link-unverified')).toContainText('nicht geprüft');
    await expect(page.getByTestId(`plan-shared-${today}`)).toContainText(
      'Von Kitchen · Nur Ansicht',
    );
    await page.getByTestId('plan-filters-chip-from').locator('button').first().click();
    await expect(planBanner).toHaveAttribute('data-landing-paused', 'true');
    await expect(planBanner).toContainText('pausiert');
    await page.getByTestId('plan-filters-remove-from').click();
    await expect(page.getByTestId('shared-link-banner')).toHaveCount(0);

    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'list',
        sid: 'slistban01',
        rev: 1,
        from: 'Kitchen',
        items: [{ i: 'potato', a: 500, u: 'g' }],
      }),
    );
    await expect(page).toHaveURL(/#\/einkauf$/);
    const shopBanner = page.getByTestId('shared-link-banner');
    await expect(shopBanner).toContainText('erst nach deiner Bestätigung');
    await expect(page.getByTestId('shared-link-unverified')).toContainText('nicht geprüft');
    await expect(page.locator('[data-testid^="shop-row-"]')).toHaveCount(0);
    await page.getByTestId('shop-filters-chip-from').locator('button').first().click();
    await expect(shopBanner).toHaveAttribute('data-landing-paused', 'true');
    await expect(shopBanner).toContainText('pausiert');
    await page.getByTestId('shop-filters-remove-from').click();
    await expect(page.getByTestId('shared-link-banner')).toHaveCount(0);
  });

  test('uses the anonymous sender label on the recipes banner', async ({ page }) => {
    await finishOnboarding(page);
    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'recipe',
        sid: 'sanonban01',
        rev: 1,
        r: 'oven_salmon',
        p: 2,
      }),
    );
    await expect(page).toHaveURL(/#\/rezepte$/);
    await expect(page.getByTestId('shared-link-banner')).toContainText('Von (ohne Namen)');
    await expect(page.getByTestId('recipe-filters-chip-from')).toContainText(
      'Von (ohne Namen)',
    );
    await expect(page.getByTestId('shared-link-unverified')).toContainText('nicht geprüft');
  });
});
