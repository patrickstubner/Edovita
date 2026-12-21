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
  await fillStepper(page, 'weight', '80.5');
  await page.getByTestId('sex-option-m').click();
  await page.getByTestId('onboarding-next-btn').click();
  await page.getByTestId('onboarding-next-btn').click();
  await page.getByTestId('onboarding-skip-prefs-btn').click();
  await expect(page.getByTestId('today-page')).toBeVisible();
}

test.describe('Issue #136: Progress card on Today, Today tab, journey change, honest dates', () => {
  test('Today shows Progress, Progress keeps the Today tab, change uses the journey start, and older measurements are not labelled Today', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors = await attachErrorCollectors(page);
    const today = await localToday(page);

    await completeOnboarding(page);
    await expect(page.getByTestId('today-progress-card')).toBeVisible();
    await expect(page.getByTestId('today-progress-sub')).toContainText('80');
    await expect(page.getByTestId('today-calorie-ring-card')).toBeVisible();
    await expect(page.getByTestId('today-disclaimer-card')).toBeVisible();

    await page.getByTestId('today-progress-card').click();
    await expect(page.getByTestId('weight-page')).toBeVisible();
    await expect(page.getByTestId('weight-heading')).toHaveText('Fortschritt');
    await expect(page.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByTestId('tab-profil')).not.toHaveAttribute(
      'aria-current',
    );

    await page.getByTestId('weight-date').fill('2026-08-01');
    await fillStepper(page, 'weight-log', '82');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId('weight-journal-row-2026-08-01')).toBeVisible();

    await page.getByTestId('weight-date').fill(today);
    await fillStepper(page, 'weight-log', '78.4');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId(`weight-journal-row-${today}`)).toBeVisible();
    const shellScroll = await page.evaluate(() => {
      const app = document.getElementById('app');
      const tab = document.querySelector('[data-testid="tabbar"]');
      return {
        appScrollTop: app?.scrollTop ?? -1,
        tabY: tab?.getBoundingClientRect().y ?? 0,
      };
    });
    expect(shellScroll.appScrollTop).toBe(0);
    expect(shellScroll.tabY).toBeGreaterThan(700);

    await expect(page.getByTestId('weight-summary-delta')).toContainText('3');
    await expect(page.getByTestId('weight-chart-start-label')).toBeVisible();
    await expect(page.getByTestId('weight-chart-now-label')).toBeVisible();
    await expect(page.getByTestId('weight-chart-point-2026-08-01')).toHaveAttribute(
      'data-start',
      'true',
    );
    await expect(page.getByTestId('weight-latest-label')).toContainText('Heute');

    await page.getByTestId('weight-date').fill('2026-08-01');
    await expect(page.getByTestId('weight-date-label')).not.toHaveText('Heute');

    await page.getByTestId('weight-range-3m').click();
    await expect(page.getByTestId('weight-summary-delta')).toContainText('3');

    await page.getByTestId('weight-back').click();
    await expect(page.getByTestId('today-page')).toBeVisible();
    await expect(page.getByTestId('today-progress-sub')).toContainText('78');
    await expect(page.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );

    await page.getByTestId('today-progress-card').click();
    await page.getByTestId('weight-date').fill('2026-07-15');
    await fillStepper(page, 'weight-log', '83');
    await page.getByTestId('weight-save').click();
    await page.getByTestId(`weight-row-edit-${today}`).click();
    await page.getByTestId('weight-delete').click();
    await expect(page.getByTestId('weight-latest-label')).toContainText(
      'Letzte Messung',
    );
    await expect(page.getByTestId('weight-latest-label')).not.toContainText(
      'Heute',
    );

    await page.setViewportSize({ width: 360, height: 844 });
    await page.setViewportSize({ width: 390, height: 844 });
    await errors.assertClean();
  });
});
