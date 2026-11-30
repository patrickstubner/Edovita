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

test.describe('E15e receive preview', () => {
  test('opens a week link, ticks two items, confirms, then sees an update', async ({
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
    await expect(recv.getByTestId('receive-from')).toContainText('Kitchen');
    await expect(recv.getByTestId('receive-unverified')).toContainText('nicht geprüft');
    await expect(recv.getByTestId('receive-note')).toBeVisible();
    await expect(recv).toHaveURL(/#\/geteilt$/);
    expect(recv.url()).not.toContain('import=');

    const first = recv.getByTestId('receive-tick-0');
    const second = recv.getByTestId('receive-tick-1');
    const foodA = (await first.getAttribute('data-food')) ?? '';
    const unitA = (await first.getAttribute('data-unit')) ?? '';
    const foodB = (await second.getAttribute('data-food')) ?? '';
    const unitB = (await second.getAttribute('data-unit')) ?? '';
    await first.click();
    await second.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(second).toHaveAttribute('aria-pressed', 'true');
    const addBox = await recv.getByTestId('receive-add').boundingBox();
    expect(addBox?.height ?? 0).toBeGreaterThanOrEqual(44);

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

    await recv.getByTestId('receive-add').click();
    const dialog = recv.getByTestId('receive-confirm');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await recv.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await recv.getByTestId('receive-add').click();
    await recv.getByTestId('receive-confirm-ok').click();
    await expect(recv.getByTestId('toast')).toContainText('aktualisiert');
    await expect(recv).toHaveURL(/#\/einkauf/);
    await expect(recv.getByTestId(`shop-row-${foodA}__${unitA}`)).toHaveCount(0);
    await expect(recv.getByTestId(`shop-row-${foodB}__${unitB}`)).toHaveCount(0);
    await expect(recv.locator('[data-testid^="shop-row-"][data-state="open"]').first()).toBeVisible();

    const openCount = await recv.locator('[data-testid^="shop-row-"][data-state="open"]').count();
    await recv.goto(weekUrl);
    await expect(recv.getByTestId('receive-banner-known')).toBeVisible();
    await expect(recv.getByTestId('receive-add')).toHaveCount(0);
    await expect(recv.getByTestId('receive-add-again')).toBeVisible();
    await expect(recv.getByTestId('bottom-actions').getByTestId('receive-add-again')).toHaveCount(0);
    await recv.getByTestId('receive-done').click();
    await expect(recv).toHaveURL(/#\/einkauf/);
    await expect(recv.locator('[data-testid^="shop-row-"][data-state="open"]')).toHaveCount(openCount);

    await page.getByTestId(`plan-add-${tomorrow}-dinner`).click();
    await page.getByTestId('plan-pick-oven_salmon').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await page.getByTestId('share-week').click();
    await expect(page.getByTestId('share-submit')).toHaveText('Aktualisierung teilen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const updateUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    const updatePayload = readSharePayload(updateUrl);
    expect(updatePayload.sid).toBe(sid);
    expect(updatePayload.rev).toBe(2);
    const rtlUrl = updateUrl.replace('/#/', '/?pseudoRtl=1#/');
    await recv.goto(rtlUrl);
    await expect(recv.getByTestId('receive-banner-update')).toContainText('Version 2');
    await expect(recv).toHaveURL(/#\/geteilt$/);
    await recv.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });
    const rtlOverflow = await recv.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(rtlOverflow).toBe(false);

    const csp = await recv.evaluate(
      () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
    );
    expect(csp).toEqual([]);
    expect(recvErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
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

  test('keeps an at-home line when a newer share is confirmed', async ({ page, browser }) => {
    const today = localTodayIso();
    const tomorrow = localAddDaysIso(1);
    await page.goto('/#/plan');
    await page.getByTestId(`plan-add-${today}-dinner`).click();
    await page.getByTestId('plan-pick-oven_salmon').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await page.getByTestId('share-week').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-from').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const weekUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    const sid = readSharePayload(weekUrl).sid;
    await page.getByTestId('share-done').click();

    const recipient = await browser.newContext();
    const recv = await recipient.newPage();
    await recv.goto(weekUrl);
    await recv.getByTestId('receive-add').click();
    await recv.getByTestId('receive-confirm-ok').click();
    await expect(recv).toHaveURL(/#\/einkauf/);
    const openRow = recv.locator('[data-testid^="shop-row-"][data-state="open"]').first();
    const rowId = (await openRow.getAttribute('data-testid')) ?? '';
    const itemId = rowId.replace('shop-row-', '');
    const food = itemId.split('__')[0] ?? '';
    const beforeQty = (await recv.getByTestId(`shop-qty-${itemId}`).innerText()).trim();
    await recv.getByTestId(`shop-have-${itemId}`).click();
    await recv.getByTestId('shop-have-apply').click();
    await expect(recv.getByTestId(rowId)).toHaveAttribute('data-state', 'home');

    await page.getByTestId(`plan-add-${tomorrow}-dinner`).click();
    await page.getByTestId('plan-pick-oven_salmon').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await page.getByTestId('share-week').click();
    await expect(page.getByTestId('share-submit')).toHaveText('Aktualisierung teilen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const updateUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    expect(readSharePayload(updateUrl).sid).toBe(sid);
    expect(readSharePayload(updateUrl).rev).toBe(2);

    await recv.goto(updateUrl);
    await expect(recv.getByTestId('receive-change-summary')).toBeVisible();
    const stay = recv.locator(`[data-testid="receive-stay"][data-food="${food}"]`);
    await expect(stay).toHaveAttribute('data-change', 'home');
    await expect(stay).toContainText('zu Hause');
    await recv.getByTestId('receive-add').click();
    await expect(recv.getByTestId('receive-confirm')).toContainText('Bleibt zu Hause');
    await recv.getByTestId('receive-confirm-ok').click();
    await expect(recv).toHaveURL(/#\/einkauf/);
    const homeRow = recv.getByTestId(rowId);
    await expect(homeRow).toHaveAttribute('data-state', 'home');
    await expect(recv.getByTestId(`shop-qty-${itemId}`)).toHaveText(beforeQty);
    await recipient.close();
  });
});
