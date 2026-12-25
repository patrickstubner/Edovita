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

function localTodayIso(): string {
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function localAddDaysIso(delta: number): string {
  const now = new Date();
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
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

test.describe('plan take-over and slot conflict', () => {
  test('adds from a recipe card with PlanSheet, filled days, and a result toast', async ({
    page,
  }) => {
    await finishOnboarding(page);
    await page.goto('/#/rezepte');
    await expect(
      page.getByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeVisible();

    await page.getByTestId('recipe-card-add-plan-oven_salmon').click();
    await expect(page.getByTestId('plan-sheet')).toBeVisible();
    await expect(page.getByTestId('plan-slot-opt-dinner')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('plan-sheet-confirm').click();
    await expect(page.getByTestId('toast')).toContainText('Ofenlachs');
    await expect(page.getByTestId('toast')).toContainText('Abendessen');

    await page.getByTestId('recipe-card-add-plan-lentil_curry').click();
    await expect(page.getByTestId('plan-sheet')).toBeVisible();
    await page.getByTestId('plan-slot-opt-dinner').click();
    await expect(
      page.getByTestId(`plan-day-opt-${localTodayIso()}`),
    ).toContainText('Belegt');
    await page.getByTestId('plan-sheet-confirm').click();
    await expect(page.getByTestId('slot-conflict-dialog')).toContainText(
      'Platz bereits belegt',
    );
    const overwriteBox = await page
      .getByTestId('slot-conflict-overwrite')
      .boundingBox();
    const keepBox = await page.getByTestId('slot-conflict-keep').boundingBox();
    expect(overwriteBox).not.toBeNull();
    expect(keepBox).not.toBeNull();
    expect(keepBox!.y).toBeGreaterThanOrEqual(
      overwriteBox!.y + overwriteBox!.height + 8,
    );
    expect(Math.abs(overwriteBox!.x - keepBox!.x)).toBeLessThan(2);
    expect(Math.abs(overwriteBox!.width - keepBox!.width)).toBeLessThan(2);
    await page.getByTestId('slot-conflict-keep').click();
    await expect(page.getByTestId('slot-conflict-dialog')).toHaveCount(0);
    await page.goto('/#/plan');
    await expect(page.getByTestId(`plan-day-${localTodayIso()}`)).toContainText(
      'Ofenlachs',
    );
    await expect(
      page.getByTestId(`plan-day-${localTodayIso()}`),
    ).not.toContainText('Linsen');
  });

  test('takes over shared meals one by one and keeps the shared day after a single meal', async ({
    page,
  }) => {
    await finishOnboarding(page);
    const today = localTodayIso();

    await page.goto('/#/rezept/hummus_wrap');
    await page.getByTestId('add-to-plan-btn').click();
    await page.getByTestId('plan-slot-opt-lunch').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await expect(page.getByRole('heading', { name: 'Plan' })).toBeVisible();

    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'day',
        sid: 'sdaytakee2e',
        rev: 1,
        from: 'Kitchen',
        date: today,
        items: [
          { s: 'lunch', r: 'pho', p: 2 },
          { s: 'dinner', r: 'oven_salmon', p: 2 },
        ],
      }),
    );
    await expect(page).toHaveURL(/#\/plan$/);
    await expect(page.getByTestId('shared-link-banner')).toContainText(
      'Über einen geteilten Link geöffnet',
    );
    await expect(page.getByTestId(`plan-shared-${today}`)).toContainText(
      'Von Kitchen · Nur Ansicht',
    );
    await expect(page.getByTestId(`plan-yours-${today}-lunch`)).toContainText(
      'Deins:',
    );
    await expect(
      page.getByRole('button', { name: /ganzen Plan|alles übernehmen/i }),
    ).toHaveCount(0);

    await page.getByTestId(`plan-take-${today}-lunch-pho`).click();
    await expect(page.getByTestId('slot-conflict-dialog')).toContainText(
      'Platz bereits belegt',
    );
    await page.getByTestId('slot-conflict-keep').click();
    await expect(page.getByTestId(`plan-day-${today}`)).toContainText(
      'Hummus',
    );

    await page.getByTestId(`plan-take-${today}-lunch-pho`).click();
    await page.getByTestId('slot-conflict-overwrite').click();
    await expect(page.getByTestId('toast')).toContainText('Pho');
    await expect(page.getByTestId(`plan-taken-${today}-lunch-pho`)).toBeVisible();
    await expect(
      page.getByTestId(`plan-take-${today}-dinner-oven_salmon`),
    ).toBeVisible();
    await expect(page.getByTestId(`plan-shared-${today}`)).toContainText(
      'Von Kitchen · Nur Ansicht',
    );

    await page.getByTestId(`plan-take-${today}-dinner-oven_salmon`).click();
    await expect(page.getByTestId('toast')).toContainText('Ofenlachs');
    await expect(page.getByTestId(`plan-day-${today}`)).toContainText(
      'Ofenlachs',
    );
  });

  test('keeps the jump-to-today arrow off shared Take over buttons', async ({
    page,
  }) => {
    await finishOnboarding(page);
    const later = localAddDaysIso(4);
    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'day',
        sid: 'sdayjump01',
        rev: 1,
        from: 'Kitchen',
        date: later,
        items: [
          { s: 'lunch', r: 'pho', p: 2 },
          { s: 'snack', r: 'apple_skyr_pb_dip', p: 1 },
        ],
      }),
    );
    await expect(page).toHaveURL(/#\/plan$/);
    await expect(
      page.getByTestId(`plan-take-${later}-snack-apple_skyr_pb_dip`),
    ).toBeVisible();

    const body = page.getByTestId('screen-body');
    await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll'));
    });
    await expect(page.getByTestId('plan-jump-today')).toBeVisible();
    await expect(page.getByTestId('plan-list')).toHaveClass(/edo-plan-list-jump/);

    const snackTake = page.getByTestId(
      `plan-take-${later}-snack-apple_skyr_pb_dip`,
    );
    await snackTake.scrollIntoViewIfNeeded();
    await expect(page.getByTestId('plan-jump-today')).toBeVisible();

    const jumpBox = await page.getByTestId('plan-jump-today').boundingBox();
    const takeBox = await snackTake.boundingBox();
    expect(jumpBox).not.toBeNull();
    expect(takeBox).not.toBeNull();
    const overlaps =
      takeBox!.x < jumpBox!.x + jumpBox!.width &&
      takeBox!.x + takeBox!.width > jumpBox!.x &&
      takeBox!.y < jumpBox!.y + jumpBox!.height &&
      takeBox!.y + takeBox!.height > jumpBox!.y;
    expect(overlaps).toBe(false);
    expect(takeBox!.x + takeBox!.width).toBeLessThanOrEqual(jumpBox!.x);
  });

  test('keeps the shopping toast guard and the shared-link banner', async ({
    page,
  }) => {
    await finishOnboarding(page);
    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'recipe',
        sid: 'srecipetake1',
        rev: 1,
        from: 'Kitchen',
        r: 'oven_salmon',
        p: 2,
      }),
    );
    await expect(page).toHaveURL(/#\/rezepte$/);
    await expect(page.getByTestId('shared-link-banner')).toContainText(
      'Über einen geteilten Link geöffnet',
    );
    await page.getByTestId('recipe-filters-remove-from').click();
    await expect(page.getByTestId('shared-link-banner')).toHaveCount(0);

    await page.goto('/#/rezept/birchermuesli');
    await page.getByTestId('add-to-shopping-btn').click();
    await expect(
      page.getByRole('heading', { name: 'Einkaufsliste' }),
    ).toBeVisible();
    await expect(page.getByTestId('toast')).toBeVisible();
    await page.getByTestId('tab-plan').click();
    await expect(page).toHaveURL(/#\/plan$/);
    await expect(page.getByRole('heading', { name: 'Plan' })).toBeVisible();
  });
});
