import { expect, test, type Page } from '@playwright/test';

async function attachErrorCollectors(page: Page) {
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

  return {
    async assertClean() {
      const cspViolations = await page.evaluate(
        () =>
          (window as unknown as { __cspViolations?: string[] })
            .__cspViolations ?? [],
      );
      expect(cspViolations).toEqual([]);
      expect(consoleErrors).toEqual([]);
    },
  };
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function fillStepper(page: Page, prefix: string, value: string) {
  const input = page.getByTestId(`${prefix}-input`);
  await input.click();
  await input.fill(value);
  await input.press('Enter');
}

function localTodayIso(): string {
  const now = new Date();
  const pad = (value: number) => (value < 10 ? `0${value}` : String(value));
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function addTodayMeal(
  page: Page,
  today: string,
  slot: string,
  recipeId: string,
) {
  await page.getByTestId(`plan-add-${today}-${slot}`).click();
  await page.getByTestId(`plan-pick-${recipeId}`).click();
  await page.getByTestId('plan-portions-inc').click();
  await page.getByTestId('plan-portions-inc').click();
  await expect(page.getByTestId('plan-portions-output')).toHaveText('4');
  await page.getByTestId('plan-sheet-confirm').click();
  await expect(page.getByTestId('plan-sheet')).toBeHidden();
}

test.describe('E17e Journey J15: adapt portions to the daily target', () => {
  test('J15: over-target lose day confirms a serving cut, cancel and dismiss leave the plan, gain copy has no deficit wording, viewports and RTL stay clean', async ({
    page,
  }) => {
    const errors = await attachErrorCollectors(page);

    await page.goto('/#/onboarding');
    await page.getByTestId('goal-option-lose').click();
    await page.getByTestId('onboarding-next-btn').click();
    await page.getByTestId('profile-name-input').fill('Alex');
    await fillStepper(page, 'height', '175');
    await page.getByTestId('dob-day').fill('15');
    await page.getByTestId('dob-month').selectOption('5');
    await page.getByTestId('dob-year').fill('1990');
    await fillStepper(page, 'weight', '78');
    await page.getByTestId('sex-option-m').click();
    await page.getByTestId('selfreport-pregnancy').check();
    await page.getByTestId('onboarding-next-btn').click();
    await page.getByTestId('onboarding-next-btn').click();
    await page.getByTestId('onboarding-skip-prefs-btn').click();
    await expect(page.getByTestId('today-page')).toBeVisible();

    const today = localTodayIso();
    await page.getByTestId('tab-plan').click();
    await addTodayMeal(page, today, 'snack', 'shrimp_cocktail');
    await addTodayMeal(page, today, 'dinner', 'oven_salmon');
    await page.getByTestId('tab-heute').click();
    await expect(page.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByTestId('doctor-hint-pregnancy')).toBeVisible();
    await expect(page.getByTestId('adapt-banner')).toBeVisible();
    await expect(page.getByTestId('adapt-section')).toHaveAttribute(
      'data-adapt-kind',
      'reduce',
    );

    const shrimp = page
      .locator('[data-testid^="today-meal-row-"]')
      .filter({ hasText: 'Crevetten' });
    const salmon = page
      .locator('[data-testid^="today-meal-row-"]')
      .filter({ hasText: 'Ofenlachs' });
    await expect(shrimp).toContainText('4 Portionen');
    await expect(salmon).toContainText('4 Portionen');

    await page.getByTestId('adapt-dismiss').click();
    await expect(page.getByTestId('adapt-banner')).toBeHidden();
    await expect(shrimp).toContainText('4 Portionen');
    await page.reload();
    await expect(page.getByTestId('adapt-banner')).toBeVisible();

    const review = page.getByTestId('adapt-review');
    const reviewBox = await review.boundingBox();
    expect(reviewBox).not.toBeNull();
    expect(reviewBox!.width).toBeGreaterThanOrEqual(44);
    expect(reviewBox!.height).toBeGreaterThanOrEqual(44);

    await review.click();
    const dialog = page.getByTestId('adapt-confirm-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(shrimp).toContainText('4 Portionen');

    await review.click();
    await page.getByTestId('adapt-confirm-cancel').click();
    await expect(dialog).toBeHidden();
    await expect(shrimp).toContainText('4 Portionen');
    await expect(salmon).toContainText('4 Portionen');

    await review.click();
    await page.getByTestId('adapt-confirm-apply').click();
    await expect(dialog).toBeHidden();
    await expect(shrimp).toContainText('3 Portionen');
    await expect(salmon).toContainText('4 Portionen');

    await page.getByTestId('tab-plan').click();
    await expect(page.getByTestId('plan-list')).toBeVisible();
    await expect(page.getByTestId('tab-heute')).toBeVisible();

    await page.getByTestId('tab-heute').click();
    await page.getByTestId('today-goal-chip').click();
    await page.getByTestId('goal-option-gain').click();
    await page.getByTestId('goal-pace-save-btn').click();
    await page.getByTestId('tab-heute').click();
    const gainText = (await page.getByTestId('today-page').textContent()) ?? '';
    expect(gainText).not.toMatch(/abnehmen|defizit/i);

    await page.setViewportSize({ width: 360, height: 844 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/?pseudoRtl=1#/heute');
    await expect(page.getByTestId('today-page')).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });
    const rtlHeute = await page.getByTestId('tab-heute').boundingBox();
    const rtlProfil = await page.getByTestId('tab-profil').boundingBox();
    expect(rtlHeute).not.toBeNull();
    expect(rtlProfil).not.toBeNull();
    expect(rtlHeute!.x).toBeGreaterThan(rtlProfil!.x);
    await assertNoHorizontalOverflow(page);

    await errors.assertClean();
  });
});
