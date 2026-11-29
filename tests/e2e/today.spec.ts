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

async function completeOnboarding(
  page: Page,
  goal: 'lose' | 'gain',
  options?: { pregnancy?: boolean; edRisk?: boolean },
) {
  await page.goto('/#/onboarding');
  await expect(page.getByTestId('onboarding-step-1')).toBeVisible();
  await page.getByTestId(`goal-option-${goal}`).click();
  await page.getByTestId('onboarding-next-btn').click();

  await expect(page.getByTestId('onboarding-step-2')).toBeVisible();
  await page.getByTestId('profile-name-input').fill('Alex');
  await fillStepper(page, 'height', '175');
  await page.getByTestId('dob-day').fill('15');
  await page.getByTestId('dob-month').selectOption('5');
  await page.getByTestId('dob-year').fill('1990');
  await fillStepper(page, 'weight', '78');
  await page.getByTestId('sex-option-m').click();
  if (options?.pregnancy) {
    await page.getByTestId('selfreport-pregnancy').check();
  }
  if (options?.edRisk) {
    await page.getByTestId('selfreport-ed-risk').check();
  }
  await page.getByTestId('onboarding-next-btn').click();

  await expect(page.getByTestId('onboarding-step-3')).toBeVisible();
  await page.getByTestId('onboarding-next-btn').click();

  await expect(page.getByTestId('onboarding-step-4')).toBeVisible();
  await page.getByTestId('onboarding-skip-prefs-btn').click();
  await expect(page.getByTestId('today-page')).toBeVisible();
}

test.describe('E17d Journey J14: Today (#/heute) target vs meal plan, eaten toggles, responsive & RTL', () => {
  test('J14: onboarding -> #/ lands on Heute -> plan meal for today -> mark eaten updates ring & protein bar -> doctor hints -> 360px/desktop & RTL ar-XB', async ({
    page,
  }) => {
    const errors = await attachErrorCollectors(page);

    // Complete onboarding with lose + pregnancy self-report (doctor hint shown, lose still active)
    await completeOnboarding(page, 'lose', { pregnancy: true });

    // First launch / #/ now redirects directly to #/heute
    await page.goto('/');
    await expect(page.getByTestId('today-page')).toBeVisible();
    expect(page.url()).toContain('#/heute');
    await expect(page.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByTestId('today-heading')).toContainText('Alex');

    // Doctor hint is repeated on Today while lose target remains active
    await expect(page.getByTestId('doctor-hint-pregnancy')).toBeVisible();
    await expect(page.getByTestId('today-calorie-ring-card')).toBeVisible();
    await expect(page.getByTestId('today-ring-label')).toHaveText('kcal übrig');
    await expect(page.getByTestId('today-stat-eaten')).toContainText('0 kcal');
    await expect(page.getByTestId('today-disclaimer-card')).toBeVisible();

    // BottomActions must not overlap TabBar
    const actionsBox = await page.getByTestId('bottom-actions').boundingBox();
    const navBox = await page.getByTestId('tabbar').boundingBox();
    expect(actionsBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    expect(actionsBox!.y + actionsBox!.height).toBeLessThanOrEqual(
      navBox!.y + 1,
    );

    // Add a recipe to today's meal plan via #/rezept/oven_salmon
    await page.goto('/#/rezept/oven_salmon');
    await expect(
      page.getByRole('heading', { name: /Ofenlachs/i }),
    ).toBeVisible();
    await page.getByTestId('add-to-plan-btn').click();
    await expect(page.getByTestId('plan-sheet')).toBeVisible();
    await page.getByTestId('plan-sheet-confirm').click();

    // Switch to Heute tab: planned kcal > 0 while eaten stays 0 kcal until marked
    await page.getByTestId('tab-heute').click();
    await expect(page.getByTestId('today-meal-list')).toBeVisible();
    await expect(page.getByTestId('today-stat-eaten')).toContainText('0 kcal');
    const plannedText =
      (await page.getByTestId('today-stat-planned').textContent()) ?? '';
    expect(plannedText).not.toContain('0 kcal');

    const ringBefore =
      (await page.getByTestId('today-ring-number').textContent()) ?? '';

    // Mark the planned meal eaten: touch target >= 44x44 px, ring & protein update
    const eatenToggle = page
      .locator('[data-testid^="today-eaten-toggle-"]')
      .first();
    const toggleBox = await eatenToggle.boundingBox();
    expect(toggleBox).not.toBeNull();
    expect(toggleBox!.width).toBeGreaterThanOrEqual(44);
    expect(toggleBox!.height).toBeGreaterThanOrEqual(44);

    await eatenToggle.click();
    await expect(eatenToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('today-stat-eaten')).not.toContainText(
      /^Gegessen0 kcal$/,
    );
    const ringAfter =
      (await page.getByTestId('today-ring-number').textContent()) ?? '';
    expect(ringAfter).not.toBe(ringBefore);
    await expect(page.getByTestId('today-protein-value')).not.toContainText(
      /^0 \/ /,
    );

    // Switch goal to gain via Today goal chip -> verify gain wording (zero Abnehmen/Defizit)
    await page.getByTestId('today-goal-chip').click();
    await expect(page.getByTestId('goal-option-gain')).toBeVisible();
    await page.getByTestId('goal-option-gain').click();
    await page.getByTestId('goal-pace-save-btn').click();
    await page.getByTestId('tab-heute').click();
    await expect(page.getByTestId('today-ring-label')).toHaveText(
      'kcal bis Ziel',
    );
    const gainPageText =
      (await page.getByTestId('today-page').textContent()) ?? '';
    expect(gainPageText).not.toMatch(/abnehmen|defizit/i);

    // Narrow viewport (360x844), Desktop (1280x800), and RTL ar-XB checks
    await page.setViewportSize({ width: 360, height: 844 });
    await assertNoHorizontalOverflow(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?pseudoRtl=1#/heute');
    await expect(page.getByTestId('today-calorie-ring-card')).toBeVisible();

    const ltrHeuteBox = await page.getByTestId('tab-heute').boundingBox();
    const ltrProfilBox = await page.getByTestId('tab-profil').boundingBox();
    expect(ltrHeuteBox).not.toBeNull();
    expect(ltrProfilBox).not.toBeNull();
    expect(ltrHeuteBox!.x).toBeLessThan(ltrProfilBox!.x);

    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });
    const rtlHeuteBox = await page.getByTestId('tab-heute').boundingBox();
    const rtlProfilBox = await page.getByTestId('tab-profil').boundingBox();
    expect(rtlHeuteBox).not.toBeNull();
    expect(rtlProfilBox).not.toBeNull();
    expect(rtlHeuteBox!.x).toBeGreaterThan(rtlProfilBox!.x);
    await assertNoHorizontalOverflow(page);

    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'ltr');
    });

    await errors.assertClean();
  });
});
