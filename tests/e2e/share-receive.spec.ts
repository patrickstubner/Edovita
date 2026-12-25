import { expect, test, type Page } from '@playwright/test';

function readSharePayload(url: string): Record<string, unknown> {
  const marker = '#/geteilt#import=';
  const index = url.indexOf(marker);
  const body = url.slice(index + marker.length).replace(/-/g, '+').replace(/_/g, '/');
  const padded = body + '='.repeat((4 - (body.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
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

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test.describe('receive a share in place', () => {
  test('stores a week link without writing the plan or shopping list, then replaces a newer revision', async ({
    page,
    browser,
  }) => {
    const consoleErrors = watchConsole(page);
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        const target = window as unknown as { __cspViolations?: string[] };
        target.__cspViolations = target.__cspViolations ?? [];
        target.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
      });
    });

    const today = localTodayIso();
    const tomorrow = localAddDaysIso(1);
    await page.goto('/#/plan');
    await page.getByTestId(`plan-add-${today}-dinner`).click();
    await page.getByTestId('plan-pick-oven_salmon').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await page.getByTestId('share-week').click();
    await page.getByTestId('share-plan-duration').selectOption('7');
    await page.getByTestId('share-plan-next').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-from').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const weekUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    const weekPayload = readSharePayload(weekUrl);
    expect(weekPayload.kind).toBe('week');
    expect(weekPayload.rev).toBe(1);
    const sid = weekPayload.sid;
    await page.getByTestId('share-done').click();

    const recipient = await browser.newContext();
    const recv = await recipient.newPage();
    const recvErrors = watchConsole(recv);
    await recv.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        const target = window as unknown as { __cspViolations?: string[] };
        target.__cspViolations = target.__cspViolations ?? [];
        target.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
      });
    });
    await recv.goto(weekUrl);
    const pending = recv.getByTestId('receive-pending');
    await expect(pending).toBeVisible();
    await expect(pending).toContainText('Kitchen hat etwas mit dir geteilt.');
    const pendingBox = await pending.boundingBox();
    expect(pendingBox).not.toBeNull();
    expect(pendingBox!.y).toBeLessThan(844);
    await expect(recv.getByTestId('receive-pending-unverified')).toContainText('nicht geprüft');
    await expect(recv).toHaveURL(/#\/$/);
    expect(recv.url()).not.toContain('import=');
    await expect(recv.getByRole('dialog')).toHaveCount(0);

    for (const size of [
      { width: 360, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await recv.setViewportSize(size);
      const overflow = await recv.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      expect(overflow).toBe(false);
    }
    await recv.setViewportSize({ width: 390, height: 844 });

    await recv.goto('/#/einkauf');
    await expect(recv.locator('[data-testid^="shop-row-"]')).toHaveCount(0);
    await recv.goto('/#/plan');
    await expect(recv.getByTestId(`plan-add-${today}-dinner`)).toBeVisible();

    await page.getByTestId(`plan-add-${tomorrow}-dinner`).click();
    await page.getByTestId('plan-pick-oven_salmon').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await page.getByTestId('share-week').click();
    await page.getByTestId('share-plan-duration').selectOption('7');
    await page.getByTestId('share-plan-next').click();
    await expect(page.getByTestId('share-submit')).toHaveText('Aktualisierung teilen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const updateUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    const updatePayload = readSharePayload(updateUrl);
    expect(updatePayload.sid).toBe(sid);
    expect(updatePayload.rev).toBe(2);

    const rtlUrl = updateUrl.replace('/#/', '/?pseudoRtl=1#/');
    await recv.goto(rtlUrl);
    await expect(recv.getByTestId('toast')).toContainText('Neue Fassung gespeichert');
    await expect(recv.getByTestId('receive-pending')).toBeVisible();
    await expect(recv).toHaveURL(/#\/$/);
    await recv.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });
    const rtlOverflow = await recv.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(rtlOverflow).toBe(false);
    await recv.goto('/#/einkauf');
    await expect(recv.locator('[data-testid^="shop-row-"]')).toHaveCount(0);

    const csp = await recv.evaluate(
      () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
    );
    expect(csp).toEqual([]);
    expect(recvErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    await recipient.close();
  });

  test('opens an onboarded recipe or week share on the matching screen with a view-only card', async ({
    page,
    browser,
  }) => {
    const errors = watchConsole(page);
    await page.goto('/#/rezept/oven_salmon');
    await page.getByTestId('share-recipe-detail').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-from').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const recipeUrl =
      (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    await page.getByTestId('share-done').click();

    const today = localTodayIso();
    await page.goto('/#/plan');
    await page.getByTestId(`plan-add-${today}-dinner`).click();
    await page.getByTestId('plan-pick-oven_salmon').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await page.getByTestId('share-week').click();
    await page.getByTestId('share-plan-duration').selectOption('7');
    await page.getByTestId('share-plan-next').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-from').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const weekUrl =
      (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';

    const recipient = await browser.newContext();
    const recv = await recipient.newPage();
    const recvErrors = watchConsole(recv);
    await recv.goto('/');
    await recv.getByTestId('home-onboarding-btn').click();
    await recv.getByTestId('goal-option-lose').click();
    await recv.getByTestId('onboarding-next-btn').click();
    await recv.getByTestId('profile-name-input').fill('Sam');
    await recv.getByTestId('height-input').fill('175');
    await recv.getByTestId('height-input').press('Enter');
    await recv.getByTestId('dob-day').fill('15');
    await recv.getByTestId('dob-month').selectOption('5');
    await recv.getByTestId('dob-year').fill('1990');
    await recv.getByTestId('weight-input').fill('80');
    await recv.getByTestId('weight-input').press('Enter');
    await recv.getByTestId('sex-option-m').click();
    await recv.getByTestId('onboarding-next-btn').click();
    await recv.getByTestId('onboarding-next-btn').click();
    await recv.getByTestId('onboarding-finish-btn').click();
    await expect(recv.getByTestId('today-page')).toBeVisible();

    await recv.goto(recipeUrl);
    await expect(recv).toHaveURL(/#\/rezepte$/);
    const recipeCard = recv.getByTestId('received-share-card');
    await expect(recipeCard).toBeVisible();
    await expect(recipeCard).toContainText('Von Kitchen geteilt');
    await expect(recv.getByTestId('shared-link-banner')).toContainText(
      'Über einen geteilten Link geöffnet',
    );
    await expect(recv.getByTestId('shared-link-unverified')).toContainText('nicht geprüft');
    await expect(recv.getByRole('dialog')).toHaveCount(0);

    await recv.goto(weekUrl);
    await expect(recv).toHaveURL(/#\/plan$/);
    const planCard = recv.getByTestId('received-share-card');
    await expect(planCard).toBeVisible();
    await expect(planCard).toContainText('Von Kitchen geteilt');
    await expect(recv.getByTestId('shared-link-banner')).toContainText(
      'Geteilte Tage sind nur zur Ansicht',
    );
    await expect(planCard).not.toContainText('Von Kitchen · Nur Ansicht');
    await expect(recv.getByTestId(`plan-shared-${today}`)).toContainText(
      'Von Kitchen · Nur Ansicht',
    );
    await expect(recv.getByTestId(`plan-add-${today}-dinner`)).toBeVisible();
    expect(errors).toEqual([]);
    expect(recvErrors).toEqual([]);
    await recipient.close();
  });

  test('toasts an older revision and keeps the newer stored share', async ({
    page,
    browser,
  }) => {
    await page.goto('/#/rezept/oven_salmon');
    await page.getByTestId('share-recipe-detail').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-from').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const firstUrl =
      (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    expect(readSharePayload(firstUrl).rev).toBe(1);
    await page.getByTestId('share-done').click();

    await page.getByTestId('share-recipe-detail').click();
    await page.getByTestId('share-portions-inc').click();
    await expect(page.getByTestId('share-submit')).toHaveText('Aktualisierung teilen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const updateUrl =
      (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    expect(readSharePayload(updateUrl).rev).toBe(2);

    const recipient = await browser.newContext();
    const recv = await recipient.newPage();
    await recv.goto('/');
    await recv.getByTestId('home-onboarding-btn').click();
    await recv.getByTestId('goal-option-lose').click();
    await recv.getByTestId('onboarding-next-btn').click();
    await recv.getByTestId('profile-name-input').fill('Sam');
    await recv.getByTestId('height-input').fill('175');
    await recv.getByTestId('height-input').press('Enter');
    await recv.getByTestId('dob-day').fill('15');
    await recv.getByTestId('dob-month').selectOption('5');
    await recv.getByTestId('dob-year').fill('1990');
    await recv.getByTestId('weight-input').fill('80');
    await recv.getByTestId('weight-input').press('Enter');
    await recv.getByTestId('sex-option-m').click();
    await recv.getByTestId('onboarding-next-btn').click();
    await recv.getByTestId('onboarding-next-btn').click();
    await recv.getByTestId('onboarding-finish-btn').click();
    await expect(recv.getByTestId('today-page')).toBeVisible();

    await recv.goto(updateUrl);
    await expect(recv.getByTestId('received-share-card')).toBeVisible();
    await recv.goto(firstUrl);
    await expect(recv.getByTestId('toast')).toContainText('neuere Fassung');
    await expect(recv.getByTestId('received-share-card')).toContainText(
      'Von Kitchen geteilt',
    );
    await recipient.close();
  });

  test('rejects an invalid link and keeps shopping import on #/einkauf', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto('/#/geteilt#import=ab+cd');
    await expect(page.getByTestId('receive-rejected')).toContainText('format');
    await expect(page.getByTestId('receive-rejected')).not.toContainText('ab+cd');
    await expect(page).toHaveURL(/#\/geteilt$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const oversized = `${'#/geteilt#import='}${'A'.repeat(4001)}`;
    await page.goto(`/${oversized}`);
    await expect(page.getByTestId('receive-rejected')).toContainText('size');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goto('/#/einkauf#import=ab+cd');
    await expect(page.getByTestId('qr-import-error')).toBeVisible();
    await expect(page.getByTestId('receive-rejected')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
