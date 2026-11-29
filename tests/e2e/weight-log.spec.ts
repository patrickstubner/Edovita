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

async function localToday(page: Page) {
  return page.evaluate(() => {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${now.getFullYear()}-${month}-${day}`;
  });
}

async function completeOnboarding(page: Page) {
  await page.goto('/#/onboarding');
  await page.getByTestId('goal-option-lose').click();
  await page.getByTestId('onboarding-next-btn').click();
  await page.getByTestId('profile-name-input').fill('Nutzer');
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
}

test.describe('E17f weight log (issue #82; suite id J16 because E17e owns J15)', () => {
  test('J16: log a weight, reload onto the chart and journal, reject invalid input, switch lose when blocked, restore the remembered goal, wipe the log, light/dark viewports and RTL', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors = await attachErrorCollectors(page);
    const today = await localToday(page);

    await completeOnboarding(page);
    await expect(page.getByTestId('doctor-hint-pregnancy')).toBeVisible();

    await page.getByTestId('today-weight-log').click();
    await expect(page.getByTestId('weight-page')).toBeVisible();
    await expect(page.getByTestId('weight-current-goal')).toContainText(
      'Abnehmen',
    );
    await expect(page.getByTestId('weight-goal-switch')).toHaveCount(0);

    await fillStepper(page, 'weight-log', '77.4');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId(`weight-journal-row-${today}`)).toBeVisible();
    await expect(page.getByTestId(`weight-chart-point-${today}`)).toBeVisible();
    await expect(page.getByTestId('weight-current-goal')).toContainText(
      'Abnehmen',
    );

    await page.reload();
    await page.goto('/#/gewicht');
    await expect(page.getByTestId(`weight-chart-point-${today}`)).toBeVisible();
    await expect(page.getByTestId(`weight-journal-row-${today}`)).toContainText(
      '77',
    );

    const input = page.getByTestId('weight-log-input');
    await input.click();
    await input.fill('abc');
    await input.press('Enter');
    await expect(page.getByTestId('weight-log-msg')).toBeVisible();
    await expect(page.getByTestId(`weight-journal-row-${today}`)).toContainText(
      '77',
    );

    await page.getByTestId('weight-date').fill('2099-01-01');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId('weight-form-error')).toContainText(
      'nicht gespeichert',
    );
    await expect(page.getByTestId('weight-journal-row-2099-01-01')).toHaveCount(
      0,
    );

    await page.getByTestId('weight-date').fill(today);
    await fillStepper(page, 'weight-log', '76.8');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId(`weight-journal-row-${today}`)).toContainText(
      '76',
    );
    await expect(page.getByTestId(`weight-journal-row-${today}`)).toHaveCount(1);

    await fillStepper(page, 'weight-log', '50');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId('weight-goal-switch')).toBeVisible();
    await expect(page.getByTestId('weight-current-goal')).toContainText(
      'Gewicht halten',
    );
    await expect(page.getByTestId('doctor-hint-pregnancy')).toBeVisible();

    await page.reload();
    await page.goto('/#/gewicht');
    await expect(page.getByTestId('weight-goal-switch')).toBeVisible();
    await expect(page.getByTestId('weight-current-goal')).toContainText(
      'Gewicht halten',
    );

    await fillStepper(page, 'weight-log', '78');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId('weight-current-goal')).toContainText(
      'Abnehmen',
    );
    await expect(page.getByTestId('weight-goal-switch')).toHaveCount(0);

    await page.getByTestId('weight-range-all').click();
    await expect(page.getByTestId(`weight-chart-point-${today}`)).toBeVisible();

    await page.setViewportSize({ width: 360, height: 844 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/?pseudoRtl=1#/gewicht');
    await expect(page.getByTestId('weight-chart')).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });
    await assertNoHorizontalOverflow(page);
    const chartBox = await page.getByTestId('weight-chart').boundingBox();
    expect(chartBox).not.toBeNull();
    expect(chartBox!.width).toBeGreaterThan(200);

    await page.goto('/#/profil/datenschutz');
    await page.getByTestId('data-wipe-open').click();
    await expect(page.getByTestId('data-wipe-dialog')).toBeVisible();
    await page.getByTestId('data-wipe-apply').click();
    await expect(
      page.getByRole('heading', { name: 'Willkommen bei Edovita' }),
    ).toBeVisible();
    await page.goto('/#/gewicht');
    await expect(page.getByTestId('weight-log-empty')).toBeVisible();
    await expect(page.getByTestId(`weight-journal-row-${today}`)).toHaveCount(0);

    await errors.assertClean();
  });
});
