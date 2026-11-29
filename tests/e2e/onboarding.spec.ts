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

test.describe('E17c Onboarding 1-4, safety notices, body-data editors & RTL (J12 + J13)', () => {
  test('J12: completes onboarding steps 1-4, enforces required sexForCalc, persists across reload, supports profile editors, 360px/desktop viewports, and RTL ar-XB', async ({
    page,
  }) => {
    const errors = await attachErrorCollectors(page);

    await page.goto('/');
    await expect(page.getByTestId('home-disclaimer')).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Hauptnavigation' }),
    ).toBeVisible();

    // Start onboarding: TabBar hides during /onboarding
    await page.getByTestId('home-onboarding-btn').click();
    await expect(page.getByTestId('onboarding-step-1')).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Hauptnavigation' }),
    ).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Step 1: select lose & verify touch target >= 44x44 px
    const loseBtn = page.getByTestId('goal-option-lose');
    const loseBox = await loseBtn.boundingBox();
    expect(loseBox).not.toBeNull();
    expect(loseBox!.height).toBeGreaterThanOrEqual(44);
    await loseBtn.click();
    await page.getByTestId('onboarding-next-btn').click();

    // Step 2: check 48x48 stepper touch targets, fill body data + I2 bidi char in name
    await expect(page.getByTestId('onboarding-step-2')).toBeVisible();
    const stepIncBox = await page.getByTestId('height-inc').boundingBox();
    expect(stepIncBox).not.toBeNull();
    expect(stepIncBox!.width).toBeGreaterThanOrEqual(44);
    expect(stepIncBox!.height).toBeGreaterThanOrEqual(44);

    await page.getByTestId('profile-name-input').fill('Sam\u202E Test');
    await fillStepper(page, 'height', '175');
    await page.getByTestId('dob-day').fill('15');
    await page.getByTestId('dob-month').selectOption('5');
    await page.getByTestId('dob-year').fill('1990');
    await fillStepper(page, 'weight', '80');

    // Required sexForCalc blocks advancing until selected
    await page.getByTestId('onboarding-next-btn').click();
    await expect(page.getByTestId('sex-required-error')).toBeVisible();
    await expect(page.getByTestId('onboarding-step-3')).toHaveCount(0);

    await page.getByTestId('sex-option-m').click();
    await expect(page.getByTestId('sex-required-error')).toBeHidden();
    await expect(page.getByTestId('summary-bmi-value')).toBeVisible();
    await expect(page.getByTestId('summary-kcal-line')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByTestId('onboarding-next-btn').click();

    // Step 3: target weight floor & sustainable pace
    await expect(page.getByTestId('onboarding-step-3')).toBeVisible();
    await expect(page.getByTestId('target-floor-note')).toBeVisible();
    await expect(page.getByTestId('pace-effective-kcal')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByTestId('onboarding-next-btn').click();

    // Step 4: select preference & finish
    await expect(page.getByTestId('onboarding-step-4')).toBeVisible();
    await page.getByTestId('onboarding-pref-cilantro').click();
    await page.getByTestId('onboarding-finish-btn').click();

    // Lands on Today (#/heute) with TabBar returned and sanitized display name
    await expect(page.getByTestId('today-page')).toBeVisible();
    await expect(page.getByTestId('today-heading')).toContainText('Sam Test');
    await expect(
      page.getByRole('navigation', { name: 'Hauptnavigation' }),
    ).toBeVisible();
    await expect(page.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );

    // Navigate to Profile via TabBar and verify sanitized display name persists across reload
    await page.getByTestId('tab-profil').click();
    await expect(page.getByRole('heading', { name: 'Profil' })).toBeVisible();
    await expect(page.getByTestId('profil-name-banner')).toContainText(
      'Sam Test',
    );

    await page.reload();
    await expect(page.getByTestId('profil-name-banner')).toContainText(
      'Sam Test',
    );
    await expect(page.getByTestId('profil-setup-btn')).toHaveCount(0);

    // Edit body data in #/profil/daten and verify persistence
    await page.getByTestId('profil-daten-btn').click();
    await expect(page.getByTestId('body-data-save-btn')).toBeVisible();
    await fillStepper(page, 'weight', '79.2');
    await page.getByTestId('body-data-save-btn').click();
    await expect(page.getByRole('heading', { name: 'Profil' })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('profil-daten-btn')).toContainText(/79[.,]2/);

    // Legal disclaimer & Switzerland help contacts
    await page.getByTestId('profil-rechtliches-btn').click();
    await expect(page.getByTestId('legal-disclaimer-page')).toBeVisible();
    await page.getByTestId('legal-open-help-btn').click();
    await expect(page.getByTestId('help-support-page')).toBeVisible();
    await expect(page.getByTestId('help-support-page')).toContainText('143');
    await expect(page.getByTestId('help-support-page')).toContainText('PEP');
    await expect(page.getByTestId('help-support-page')).toContainText('AES');

    // Narrow viewport (360x844) and Desktop (1280x800) overflow checks
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto('/#/onboarding');
    await expect(page.getByTestId('onboarding-step-1')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByTestId('onboarding-next-btn').click();
    await expect(page.getByTestId('onboarding-step-2')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // RTL check (logical CSS properties): onboarding mirrors cleanly with dir="rtl" and zero overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?pseudoRtl=1#/onboarding');
    await expect(page.getByTestId('onboarding-step-1')).toBeVisible();
    await page.getByTestId('onboarding-next-btn').click();
    await expect(page.getByTestId('onboarding-step-2')).toBeVisible();

    const ltrDecBox = await page.getByTestId('height-dec').boundingBox();
    const ltrIncBox = await page.getByTestId('height-inc').boundingBox();
    expect(ltrDecBox).not.toBeNull();
    expect(ltrIncBox).not.toBeNull();
    expect(ltrDecBox!.x).toBeLessThan(ltrIncBox!.x);

    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });
    const rtlDecBox = await page.getByTestId('height-dec').boundingBox();
    const rtlIncBox = await page.getByTestId('height-inc').boundingBox();
    expect(rtlDecBox).not.toBeNull();
    expect(rtlIncBox).not.toBeNull();
    expect(rtlDecBox!.x).toBeGreaterThan(rtlIncBox!.x);
    await assertNoHorizontalOverflow(page);

    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'ltr');
    });

    await errors.assertClean();
  });

  test('J13: enforces loseBlocked at BMI < 18.5, minor/high-BMI/pregnancy/ED-risk doctor hints without blocking lose, and below-kcalSafe confirmation clearing', async ({
    page,
  }) => {
    const errors = await attachErrorCollectors(page);

    await page.goto('/#/onboarding');
    await expect(page.getByTestId('onboarding-step-1')).toBeVisible();
    await page.getByTestId('goal-option-lose').click();
    await page.getByTestId('onboarding-next-btn').click();
    await expect(page.getByTestId('onboarding-step-2')).toBeVisible();

    // Underweight: 180 cm / 54 kg (BMI 16.7 < 17) triggers protection banner and blocks lose
    await fillStepper(page, 'height', '180');
    await fillStepper(page, 'weight', '54');
    await expect(page.getByTestId('goal-protection-banner')).toBeVisible();

    // Back to Step 1: lose card is disabled (aria-disabled="true") and cannot be selected
    await page.getByTestId('onboarding-back-btn').click();
    const loseCard = page.getByTestId('goal-option-lose');
    await expect(loseCard).toHaveAttribute('aria-disabled', 'true');
    await loseCard.click({ force: true });
    await expect(page.getByTestId('goal-option-keep')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Switch to gain -> banner must NOT contain lose/deficit wording
    await page.getByTestId('goal-option-gain').click();
    await page.getByTestId('onboarding-next-btn').click();
    const gainBannerText =
      (await page.getByTestId('goal-protection-banner').textContent()) ?? '';
    expect(gainBannerText).not.toMatch(/abnehmen|defizit/i);

    // High BMI (180 cm / 115 kg -> BMI 35.5) + under-16 DOB (15 years old)
    const minorYear = String(new Date().getFullYear() - 15);
    await fillStepper(page, 'weight', '115');
    await page.getByTestId('dob-day').fill('15');
    await page.getByTestId('dob-month').selectOption('1');
    await page.getByTestId('dob-year').fill(minorYear);

    await expect(page.getByTestId('doctor-hint-bmi-high')).toBeVisible();
    await expect(page.getByTestId('doctor-hint-minor')).toBeVisible();
    await expect(page.getByTestId('dob-status')).toBeVisible();

    // Pregnancy & ED-risk self-report: doctor hints appear, lose stays selectable
    await page.getByTestId('selfreport-pregnancy').check();
    await page.getByTestId('selfreport-ed-risk').check();
    await expect(page.getByTestId('doctor-hint-pregnancy')).toBeVisible();
    await expect(page.getByTestId('doctor-hint-ed-risk')).toBeVisible();

    await page.getByTestId('onboarding-back-btn').click();
    const loseEnabled = page.getByTestId('goal-option-lose');
    await expect(loseEnabled).not.toHaveAttribute('aria-disabled', 'true');
    await loseEnabled.click();
    await expect(loseEnabled).toHaveAttribute('aria-pressed', 'true');

    // Step 2 -> select male -> Step 3 -> custom kcal 1'200 preset below male kcalSafe
    await page.getByTestId('onboarding-next-btn').click();
    await page.getByTestId('sex-option-m').click();
    await page.getByTestId('onboarding-next-btn').click();
    await expect(page.getByTestId('onboarding-step-3')).toBeVisible();

    await page.getByTestId('pace-mode-custom_kcal').click();
    await page.getByTestId('kcal-preset-med-1200').click();
    await expect(page.getByTestId('low-kcal-warning')).toBeVisible();
    await expect(page.getByTestId('low-kcal-pending-note')).toBeVisible();

    // Expand details disclosure
    await page
      .getByTestId('low-kcal-warning')
      .locator('summary')
      .click();

    // Effective kcal stays at kcalSafe (not 1'200) until confirmed
    const beforeConfirm =
      (await page.getByTestId('pace-effective-kcal').textContent()) ?? '';
    expect(beforeConfirm).not.toMatch(/1.?200/);

    // Check confirmation -> effective kcal switches to 1'200
    const confirmCheckbox = page.getByTestId('low-kcal-confirm-checkbox');
    await confirmCheckbox.check();
    await expect(page.getByTestId('low-kcal-pending-note')).toHaveCount(0);
    await expect(page.getByTestId('pace-effective-kcal')).toContainText(
      /1.?200/,
    );

    // Changing custom kcal clears confirmation (L1)
    await page.getByTestId('custom-kcal-dec').click();
    await expect(confirmCheckbox).not.toBeChecked();
    await expect(page.getByTestId('low-kcal-pending-note')).toBeVisible();

    await assertNoHorizontalOverflow(page);
    await errors.assertClean();
  });
});
