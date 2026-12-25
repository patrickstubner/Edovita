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

async function addDinner(page: Page, iso: string): Promise<void> {
  const card = page.getByTestId(`plan-day-${iso}`);
  await card.scrollIntoViewIfNeeded();
  await page.getByTestId(`plan-add-${iso}-dinner`).click();
  await page.getByTestId('plan-pick-oven_salmon').click();
  await page.getByTestId('plan-sheet-confirm').click();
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

test.describe('plan share length', () => {
  test('picks all planned days, past days with Ab, and names omitted days', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        const target = window as unknown as { __cspViolations?: string[] };
        target.__cspViolations = target.__cspViolations ?? [];
        target.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
      });
    });

    const today = localTodayIso();
    const yesterday = localAddDaysIso(-1);
    await page.goto('/#/plan');
    await addDinner(page, today);
    await addDinner(page, yesterday);

    await page.getByTestId('share-week').click();
    const picker = page.getByTestId('share-plan-sheet');
    await expect(picker).toBeVisible();
    await expect(picker).toHaveAttribute('aria-modal', 'true');
    const duration = page.getByTestId('share-plan-duration');
    await expect(duration).toHaveValue('all');
    await expect(duration.locator('option')).toHaveText([
      'Alle geplanten Tage',
      'Nur heute',
      '2 Tage',
      '3 Tage',
      '4 Tage',
      '5 Tage',
      '6 Tage',
      '7 Tage',
    ]);
    const durationBox = await duration.boundingBox();
    expect(durationBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expect(page.getByTestId('share-plan-past')).toBeVisible();
    await expect(page.getByTestId('share-plan-from')).toHaveCount(0);
    await expect(page.getByTestId('share-plan-summary')).toContainText('1 geplanter Tag');

    await page.getByTestId('share-plan-past').check();
    await expect(page.getByTestId('share-plan-from')).toBeVisible();
    await expect(page.getByTestId('share-plan-from')).toHaveAttribute('max', today);
    await expect(page.getByTestId('share-plan-summary')).toContainText('2 geplante Tage');
    await page.getByTestId('share-plan-from').fill(yesterday);
    await expect(page.getByTestId('share-plan-summary')).toContainText('2 geplante Tage');
    await page.getByTestId('share-plan-from').fill(localAddDaysIso(1));
    await expect(page.getByTestId('share-plan-from-hint')).toContainText('nicht verwendet');
    await page.getByTestId('share-plan-from').fill('');
    await page.getByTestId('share-plan-past').uncheck();
    await expect(page.getByTestId('share-plan-from')).toHaveCount(0);

    await duration.selectOption('1');
    await expect(page.getByTestId('share-plan-past')).toHaveCount(0);
    await page.getByTestId('share-plan-next').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const dayUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    expect(readSharePayload(dayUrl).kind).toBe('day');
    await page.getByTestId('share-done').click();

    await page.getByTestId('share-week').click();
    await page.getByTestId('share-plan-duration').selectOption('2');
    await page.getByTestId('share-plan-next').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const weekUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    const weekPayload = readSharePayload(weekUrl);
    expect(weekPayload.kind).toBe('week');
    expect(weekPayload.days).toBe(2);
    await page.getByTestId('share-done').click();

    await page.getByTestId('share-week').click();
    await page.getByTestId('share-plan-next').click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const datesUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    const datesPayload = readSharePayload(datesUrl);
    expect(datesPayload.kind).toBe('dates');
    expect(datesPayload.dates).toEqual([today]);
    expect(datesPayload).not.toHaveProperty('includePast');
    expect(datesPayload).not.toHaveProperty('fromDate');
    await page.getByTestId('share-done').click();

    for (let offset = 1; offset <= 12; offset += 1) {
      await addDinner(page, localAddDaysIso(offset));
    }
    await page.getByTestId('share-week').click();
    await expect(page.getByTestId('share-plan-omitted')).toBeVisible();
    await expect(page.getByTestId('share-plan-omitted')).toContainText('Nicht einbezogen:');
    await expect(page.getByTestId('share-plan-summary')).toContainText('12 geplante Tage');
    await page.getByTestId('share-plan-cancel').click();

    const nextBtn = page.getByTestId('share-plan-next');
    await page.getByTestId(`share-day-${today}`).click();
    await page.getByTestId('share-plan-duration').selectOption('7');
    await expect(nextBtn).toBeEnabled();
    const stacked = await page.evaluate(() => {
      const actions = document.querySelector('[data-testid="share-plan-sheet"] .edo-sheet-actions');
      if (!(actions instanceof HTMLElement)) {
        return false;
      }
      const style = getComputedStyle(actions);
      return style.flexDirection === 'column';
    });
    expect(stacked).toBe(true);
    await page.getByTestId('share-plan-cancel').click();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBe(false);
    const csp = await page.evaluate(
      () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
    );
    expect(csp).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('receives a dates link on Plan with sender banner and day removal', async ({
    page,
    browser,
  }) => {
    await finishOnboarding(page);
    const today = localTodayIso();
    const later = localAddDaysIso(2);
    const url = encodeShareUrl({
      v: 1,
      kind: 'dates',
      sid: 'sdatesrecv1',
      rev: 1,
      from: 'Kitchen',
      dates: [today, later],
      items: [
        { i: 0, s: 'dinner', r: 'oven_salmon', p: 2 },
        { i: 1, s: 'lunch', r: 'pho', p: 2 },
      ],
    });
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Plan' })).toBeVisible();
    await expect(page.getByTestId('shared-link-banner')).toBeVisible();
    await expect(page.getByTestId(`plan-shared-${today}`)).toBeVisible();
    await expect(page.getByTestId(`plan-shared-${later}`)).toBeVisible();
    await page.getByTestId(`plan-take-${today}-dinner-oven_salmon`).click();
    await expect(page.getByTestId(`plan-taken-${today}-dinner-oven_salmon`)).toBeVisible();

    await page.getByTestId(`plan-shared-remove-${today}-sdatesrecv1`).click();
    await page.getByTestId('remove-share-confirm').click();
    await expect(page.getByTestId(`plan-shared-${today}`)).toHaveCount(0);
    await expect(page.getByTestId(`plan-shared-${later}`)).toBeVisible();

    const recipient = await browser.newContext();
    const recv = await recipient.newPage();
    await recv.goto(url);
    await expect(recv.getByTestId('receive-pending')).toBeVisible();
    await recipient.close();
  });
});
