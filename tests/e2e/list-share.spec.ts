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

function readSharePayload(url: string): Record<string, unknown> {
  const marker = '#/geteilt#import=';
  const index = url.indexOf(marker);
  const body = url.slice(index + marker.length).replace(/-/g, '+').replace(/_/g, '/');
  const padded = body + '='.repeat((4 - (body.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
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

function localAddDaysIso(delta: number): string {
  const now = new Date();
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

async function boxesDoNotOverlap(
  page: Page,
  first: string,
  second: string,
): Promise<void> {
  const a = await page.getByTestId(first).boundingBox();
  const b = await page.getByTestId(second).boundingBox();
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  if (!a || !b) {
    return;
  }
  const overlap =
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y;
  expect(overlap).toBe(false);
}

test.describe('shopping list as a #/geteilt share', () => {
  test('creates a list link, asks keep or add, and confirms remove', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));
    await page.addInitScript(() => {
      const target = window as unknown as { __cspViolations?: string[] };
      target.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        target.__cspViolations = target.__cspViolations ?? [];
        target.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
      });
    });

    await finishOnboarding(page);
    await page.goto('/#/rezept/avocado_egg_toast');
    await page.getByTestId('add-to-shopping-btn').click();
    await expect(page.getByRole('heading', { name: 'Einkaufsliste' })).toBeVisible();
    await expect(page.getByTestId('shop-row-eggs__pc')).toBeVisible();

    await page.getByTestId('shop-qr-btn').click();
    await expect(page.getByTestId('qr-sheet')).toBeVisible();
    await expect(page.getByTestId('qr-sheet')).toContainText('#/einkauf#import=');
    await page.getByTestId('qr-sheet-close').click();

    await page.getByTestId('shop-share-btn').click();
    const sheet = page.getByTestId('share-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('geteilten Link');
    await expect(sheet).not.toContainText('geteilten Plan');
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(sheet).toHaveAttribute('data-share-url', /#\/geteilt#import=/);
    const shareUrl = (await sheet.getAttribute('data-share-url')) ?? '';
    expect(shareUrl).toContain('#/geteilt#import=');
    const created = readSharePayload(shareUrl);
    expect(created.kind).toBe('list');
    expect(Array.isArray(created.items)).toBe(true);
    const items = created.items as Array<Record<string, unknown>>;
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(40);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(['a', 'i', 'u']);
      expect(['g', 'ml', 'pc']).toContain(item.u);
    }
    await page.getByTestId('share-done').click();

    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'list',
        sid: 'sliste2e01',
        rev: 1,
        from: 'Kitchen',
        items: [
          { i: 'eggs', a: 2, u: 'pc' },
          { i: 'potato', a: 200, u: 'g' },
        ],
      }),
    );
    await expect(page).toHaveURL(/#\/einkauf$/);
    await expect(page.getByTestId('shared-link-banner')).toContainText(
      'erst nach deiner Bestätigung',
    );
    await expect(page.getByTestId('shop-filters-chip-from')).toContainText('Von Kitchen');
    const card = page.getByTestId('received-share-card');
    await expect(card).toContainText('Geteilte Einkaufsliste');
    await expect(card).toContainText('Eier');
    const eggsBefore = await page.getByTestId('shop-row-eggs__pc').textContent();

    await page.getByTestId('received-take-sliste2e01').click();
    const qty = page.getByTestId('list-qty-dialog');
    await expect(qty).toBeVisible();
    await expect(qty).toContainText('In die Einkaufsliste übernehmen?');
    const keepOpt = page.getByTestId('list-qty-keep-eggs|pc');
    const keepLabel = keepOpt.locator('span');
    const keepHint = keepOpt.locator('.edo-qty-hint');
    const keepLabelBox = await keepLabel.boundingBox();
    const keepHintBox = await keepHint.boundingBox();
    expect(keepLabelBox).not.toBeNull();
    expect(keepHintBox).not.toBeNull();
    expect(keepHintBox!.y).toBeGreaterThanOrEqual(
      keepLabelBox!.y + keepLabelBox!.height - 1,
    );
    await boxesDoNotOverlap(page, 'list-qty-confirm', 'list-qty-cancel');
    const confirmBox = await page.getByTestId('list-qty-confirm').boundingBox();
    const cancelBox = await page.getByTestId('list-qty-cancel').boundingBox();
    expect(confirmBox?.width ?? 0).toBeGreaterThan(200);
    expect((cancelBox?.y ?? 0) - ((confirmBox?.y ?? 0) + (confirmBox?.height ?? 0))).toBeGreaterThan(
      6,
    );
    await expect(page.getByTestId('shop-row-eggs__pc')).toHaveText(eggsBefore ?? '');
    await page.getByTestId('list-qty-add-eggs|pc').click();
    await page.getByTestId('list-qty-confirm').click();
    await expect(page.getByTestId('shop-row-eggs__pc')).toContainText('4');
    await expect(page.getByTestId('shop-row-potato__g')).toBeVisible();

    await page.getByTestId('received-remove-sliste2e01').click();
    const remove = page.getByTestId('remove-share-dialog');
    await expect(remove).toContainText('Wirklich entfernen?');
    await boxesDoNotOverlap(page, 'remove-share-confirm', 'remove-share-cancel');
    await page.getByTestId('remove-share-cancel').click();
    await expect(card).toBeVisible();
    await page.getByTestId('received-remove-sliste2e01').click();
    await page.getByTestId('remove-share-confirm').click();
    await expect(page.getByTestId('received-share-card')).toHaveCount(0);
    await expect(page.getByTestId('shop-row-eggs__pc')).toContainText('4');

    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'recipe',
        sid: 'srece2e001',
        rev: 1,
        from: 'Kitchen',
        r: 'oven_salmon',
        p: 2,
      }),
    );
    await expect(page).toHaveURL(/#\/rezepte$/);
    await page.getByTestId('received-remove-srece2e001').click();
    await expect(page.getByTestId('remove-share-dialog')).toContainText('Wirklich entfernen?');
    await page.getByTestId('remove-share-confirm').click();
    await expect(page.getByTestId('received-share-card')).toHaveCount(0);

    const today = localTodayIso();
    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'day',
        sid: 'sdaye2e001',
        rev: 1,
        from: 'Kitchen',
        date: today,
        items: [{ s: 'dinner', r: 'oven_salmon', p: 2 }],
      }),
    );
    await expect(page).toHaveURL(/#\/plan$/);
    await page.getByTestId(`plan-take-${today}-dinner-oven_salmon`).click();
    await expect(page.getByTestId(`plan-taken-${today}-dinner-oven_salmon`)).toBeVisible();
    await page.getByTestId(`plan-shared-remove-${today}-sdaye2e001`).click();
    await expect(page.getByTestId('remove-share-dialog')).toContainText('Wirklich entfernen?');
    await page.getByTestId('remove-share-confirm').click();
    await expect(page.getByTestId(`plan-shared-${today}`)).toHaveCount(0);
    await expect(page.getByTestId(`plan-slot-${today}-dinner`)).toContainText('Ofenlachs');

    const viewport = page.viewportSize();
    expect(viewport?.width).toBe(390);
    expect(viewport?.height).toBe(844);
    expect(consoleErrors).toEqual([]);
    const csp = await page.evaluate(
      () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
    );
    expect(csp).toEqual([]);
  });

  test('removes one day of a received week share and keeps the other days', async ({
    page,
  }) => {
    await finishOnboarding(page);
    const today = localTodayIso();
    const tomorrow = localAddDaysIso(1);
    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'week',
        sid: 'sweeke2e01',
        rev: 1,
        from: 'Kitchen',
        start: today,
        days: 7,
        items: [
          { i: 0, s: 'dinner', r: 'oven_salmon', p: 2 },
          { i: 1, s: 'lunch', r: 'pho', p: 2 },
        ],
      }),
    );
    await expect(page).toHaveURL(/#\/plan$/);
    await expect(page.getByTestId(`plan-shared-${today}`)).toContainText('Ofenlachs');
    await page.getByTestId(`plan-shared-${tomorrow}`).scrollIntoViewIfNeeded();
    await expect(page.getByTestId(`plan-shared-${tomorrow}`)).toContainText('Pho');
    await page.getByTestId(`plan-shared-remove-${today}-sweeke2e01`).click();
    await expect(page.getByTestId('remove-share-dialog')).toContainText('Wirklich entfernen?');
    await page.getByTestId('remove-share-confirm').click();
    await expect(page.getByTestId(`plan-shared-${today}`)).toHaveCount(0);
    await page.getByTestId(`plan-shared-${tomorrow}`).scrollIntoViewIfNeeded();
    await expect(page.getByTestId(`plan-shared-${tomorrow}`)).toContainText('Pho');
  });

  test('keeps the jump-to-today arrow off the shared-day Remove button', async ({
    page,
  }) => {
    await finishOnboarding(page);
    const later = localAddDaysIso(4);
    await page.goto(
      encodeShareUrl({
        v: 1,
        kind: 'day',
        sid: 'sdayjump02',
        rev: 1,
        from: 'Kitchen',
        date: later,
        items: [{ s: 'dinner', r: 'oven_salmon', p: 2 }],
      }),
    );
    await expect(page).toHaveURL(/#\/plan$/);
    const removeBtn = page.getByTestId(`plan-shared-remove-${later}-sdayjump02`);
    await expect(removeBtn).toBeVisible();
    const body = page.getByTestId('screen-body');
    await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll'));
    });
    await expect(page.getByTestId('plan-jump-today')).toBeVisible();
    await expect(page.getByTestId('plan-list')).toHaveClass(/edo-plan-list-jump/);
    await removeBtn.scrollIntoViewIfNeeded();
    await expect(page.getByTestId('plan-jump-today')).toBeVisible();
    const jumpBox = await page.getByTestId('plan-jump-today').boundingBox();
    const removeBox = await removeBtn.boundingBox();
    expect(jumpBox).not.toBeNull();
    expect(removeBox).not.toBeNull();
    const overlaps =
      removeBox!.x < jumpBox!.x + jumpBox!.width &&
      removeBox!.x + removeBox!.width > jumpBox!.x &&
      removeBox!.y < jumpBox!.y + jumpBox!.height &&
      removeBox!.y + removeBox!.height > jumpBox!.y;
    expect(overlaps).toBe(false);
    expect(removeBox!.x + removeBox!.width).toBeLessThanOrEqual(jumpBox!.x);
  });
});
