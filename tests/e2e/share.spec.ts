import { expect, test } from '@playwright/test';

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

test.describe('E15d / E15f share a recipe and a week plan', () => {
  test('recipe link keeps an apostrophe, week update keeps sid and raises rev', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));
    await page.addInitScript(() => {
      const target = window as unknown as {
        __cspViolations?: string[];
        __shared?: string[];
      };
      target.__shared = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        target.__cspViolations = target.__cspViolations ?? [];
        target.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
      });
      const nav = navigator as Navigator & {
        share?: (data: { text?: string }) => Promise<void>;
      };
      nav.share = async (data) => {
        target.__shared?.push(data?.text ?? '');
      };
    });

    await page.goto('/#/rezept/oven_salmon');
    const shareRecipe = page.getByTestId('share-recipe-detail');
    await expect(shareRecipe).toHaveAttribute(
      'aria-label',
      'Teilen: Ofenlachs mit Broccoli und Kartoffeln',
    );
    const box = await shareRecipe.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await shareRecipe.click();
    const sheet = page.getByTestId('share-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByTestId('share-unverified')).toContainText('nicht geprüft');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-error')).toContainText('für wen');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    await shareRecipe.click();
    await page.getByTestId('share-label').fill('Kitchen');
    await page.getByTestId('share-from').fill("O'Brien");
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-from-line')).toHaveText("Von O'Brien");
    await expect(page.getByTestId('qr-code-box')).toBeVisible();
    const recipeUrl = (await sheet.getAttribute('data-share-url')) ?? '';
    expect(recipeUrl).toContain('#/geteilt#import=');
    expect(recipeUrl.startsWith('http')).toBe(true);
    const recipePayload = readSharePayload(recipeUrl);
    expect(recipePayload.kind).toBe('recipe');
    expect(recipePayload.from).toBe("O'Brien");
    expect(recipePayload).not.toHaveProperty('label');
    expect(recipePayload.rev).toBe(1);
    await page.getByTestId('share-system').click();
    const shared = await page.evaluate(
      () => (window as unknown as { __shared?: string[] }).__shared ?? [],
    );
    expect(shared[0]).toContain("Von O'Brien");
    expect(shared[0]).toContain(recipeUrl);
    expect(shared[0]).not.toMatch(/kcal|BMI|Gewicht/i);
    await page.getByTestId('share-done').click();
    await expect(page.getByTestId('share-recipe-detail-caption')).toContainText('Kitchen');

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
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    const weekUrl = (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    const weekPayload = readSharePayload(weekUrl);
    expect(weekPayload.kind).toBe('week');
    expect(weekPayload).not.toHaveProperty('label');
    expect((weekPayload.items as unknown[]).length).toBe(1);
    const sid = weekPayload.sid;
    await page.getByTestId('share-done').click();

    await page.getByTestId(`plan-add-${tomorrow}-dinner`).click();
    await page.getByTestId('plan-pick-oven_salmon').click();
    await page.getByTestId('plan-sheet-confirm').click();
    await page.getByTestId('share-week').click();
    await page.getByTestId('share-plan-duration').selectOption('7');
    await page.getByTestId('share-plan-next').click();
    await expect(page.getByTestId('share-submit')).toHaveText('Aktualisierung teilen');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-result-to')).toContainText('Version 2');
    const updateUrl =
      (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ?? '';
    const updatePayload = readSharePayload(updateUrl);
    expect(updatePayload.sid).toBe(sid);
    expect(updatePayload.rev).toBe(2);
    expect((updatePayload.items as unknown[]).length).toBe(2);
    await page.getByTestId('share-done').click();

    for (const size of [
      { width: 360, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(size);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      expect(overflow).toBe(false);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?pseudoRtl=1#/rezept/oven_salmon');
    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });
    await page.getByTestId('share-recipe-detail').click();
    await expect(page.getByTestId('share-sheet')).toBeVisible();
    const rtlOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(rtlOverflow).toBe(false);
    await page.keyboard.press('Escape');

    const csp = await page.evaluate(
      () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
    );
    expect(csp).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
