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

async function expectAppLangOnly(page: Page) {
  await expect(page.getByTestId('lang-switch-btn')).toBeVisible();
  await expect(page.getByTestId('second-switch-btn')).toHaveCount(0);
}

async function expectBothSwitchers(page: Page) {
  const secondBtn = page.getByTestId('second-switch-btn');
  const langBtn = page.getByTestId('lang-switch-btn');
  await expect(secondBtn).toBeVisible();
  await expect(langBtn).toBeVisible();

  const secondBox = await secondBtn.boundingBox();
  const langBox = await langBtn.boundingBox();
  expect(secondBox).not.toBeNull();
  expect(langBox).not.toBeNull();
  expect(secondBox!.width).toBeGreaterThanOrEqual(44);
  expect(secondBox!.height).toBeGreaterThanOrEqual(44);
  expect(langBox!.width).toBeGreaterThanOrEqual(44);
  expect(langBox!.height).toBeGreaterThanOrEqual(44);
  expect(secondBox!.x + secondBox!.width).toBeLessThanOrEqual(langBox!.x + 1);
}

async function expectTitleBelowSwitchers(page: Page, headingName: string) {
  const heading = page.getByRole('heading', { name: headingName, exact: true });
  await expect(heading).toBeVisible();
  const titleBox = await heading.boundingBox();
  const secondBox = await page.getByTestId('second-switch-btn').boundingBox();
  const langBox = await page.getByTestId('lang-switch-btn').boundingBox();
  expect(titleBox).not.toBeNull();
  expect(secondBox).not.toBeNull();
  expect(langBox).not.toBeNull();
  const switcherBottom = Math.max(
    secondBox!.y + secondBox!.height,
    langBox!.y + langBox!.height,
  );
  expect(titleBox!.y).toBeGreaterThanOrEqual(switcherBottom - 1);
  expect(titleBox!.width).toBeGreaterThan(120);
}

test.describe('Issue #135: second-language switcher visibility and header layout', () => {
  test('shows the second-language switcher only on Recipes, recipe detail, and the shopping list', async ({
    page,
  }) => {
    const errors = await attachErrorCollectors(page);

    await page.goto('/#/heute');
    await expect(page.getByTestId('today-heading')).toBeVisible();
    await expectAppLangOnly(page);

    await page.goto('/#/gewicht');
    await expect(page.getByTestId('weight-heading')).toBeVisible();
    await expectAppLangOnly(page);

    await page.goto('/#/plan');
    await expect(
      page.getByRole('heading', { name: 'Plan', exact: true }),
    ).toBeVisible();
    await expectAppLangOnly(page);

    await page.goto('/#/profil');
    await expect(
      page.getByRole('heading', { name: 'Profil', exact: true }),
    ).toBeVisible();
    await expectAppLangOnly(page);

    await page.goto('/#/profil/sprache');
    await expect(page.getByTestId('second-lang-list')).toBeVisible();
    await expectAppLangOnly(page);

    await page.goto('/#/geteilt');
    await expect(page.getByTestId('receive-screen')).toBeVisible();
    await expectAppLangOnly(page);

    await page.goto('/#/rezepte');
    await expect(
      page.getByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeVisible();
    await expectBothSwitchers(page);
    await expectTitleBelowSwitchers(page, 'Rezepte für dich');

    await page.goto('/#/rezept/oven_salmon');
    await expect(
      page.getByRole('heading', {
        name: 'Ofenlachs mit Broccoli und Kartoffeln',
      }),
    ).toBeVisible();
    await expectBothSwitchers(page);
    await expectTitleBelowSwitchers(
      page,
      'Ofenlachs mit Broccoli und Kartoffeln',
    );
    await expect(
      page.getByText('Oven-baked salmon with broccoli and potatoes'),
    ).toHaveCount(0);

    await page.getByTestId('second-switch-btn').click();
    await page
      .getByTestId('second-switch-menu')
      .locator('[data-second="pt"]')
      .click();
    await expect(page.getByTestId('second-switch-code')).toHaveText('PT');
    const broccoli = page.getByTestId('ingredient-broccoli-1');
    await expect(broccoli).toContainText('Broccoli');
    await expect(broccoli.locator('bdi')).toHaveText('brócolis');
    await expect(page.getByTestId('step-list')).toContainText(
      'Ofen auf 200 °C',
    );

    await page.goto('/#/einkauf');
    await expect(
      page.getByRole('heading', { name: 'Einkaufsliste', exact: true }),
    ).toBeVisible();
    await expectBothSwitchers(page);
    await expectTitleBelowSwitchers(page, 'Einkaufsliste');

    for (const width of [390, 360, 1280]) {
      await page.setViewportSize({
        width,
        height: width === 1280 ? 800 : 844,
      });
      await page.goto('/#/rezepte');
      await expectBothSwitchers(page);
      await expectTitleBelowSwitchers(page, 'Rezepte für dich');
      await assertNoHorizontalOverflow(page);

      await page.goto('/#/plan');
      await expectAppLangOnly(page);
      await assertNoHorizontalOverflow(page);

      await page.goto('/#/heute');
      await expectAppLangOnly(page);
      await assertNoHorizontalOverflow(page);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?pseudoRtl=1#/rezept/oven_salmon');
    await expectBothSwitchers(page);
    await expectTitleBelowSwitchers(
      page,
      'Ofenlachs mit Broccoli und Kartoffeln',
    );
    await page.getByTestId('second-switch-btn').click();
    await expect(
      page.getByTestId('second-switch-menu').locator('[data-second="ar-XB"]'),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await assertNoHorizontalOverflow(page);

    await errors.assertClean();
  });
});
