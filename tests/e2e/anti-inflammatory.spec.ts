import { expect, test } from '@playwright/test';

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function channel(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(foreground: Rgb, background: Rgb): number {
  const fg =
    0.2126 * channel(foreground.r) +
    0.7152 * channel(foreground.g) +
    0.0722 * channel(foreground.b);
  const bg =
    0.2126 * channel(background.r) +
    0.7152 * channel(background.g) +
    0.0722 * channel(background.b);
  const lighter = Math.max(fg, bg);
  const darker = Math.min(fg, bg);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseRgb(input: string): Rgb {
  const match = input.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) {
    throw new Error(`Cannot parse color: ${input}`);
  }
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
  };
}

test.describe('Anti-inflammatory diet feature (badges, filter, detail switch, disclaimer)', () => {
  test('renders high-contrast badges, filters fits + fits_with_changes, toggles adapted detail ingredients, and opens medical disclaimer', async ({
    page,
  }, testInfo) => {
    const dark = testInfo.project.name.includes('dark');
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

    await page.goto('/#/rezepte');
    await expect(page.locator('html')).toHaveAttribute(
      'data-eff',
      dark ? 'dark' : 'light',
    );
    await expect(
      page.getByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeVisible();

    // All three badge types are visible and pass WCAG AA (>= 4.5:1) contrast
    for (const [recipeId, expectedStatus] of [
      ['lentil_curry', 'fits'],
      ['thai_curry', 'fits_with_changes'],
      ['pho', 'not_suitable'],
    ] as const) {
      const badge = page.getByTestId(`ai-badge-${recipeId}`);
      await badge.scrollIntoViewIfNeeded();
      await expect(badge).toBeVisible();
      await expect(badge).toHaveAttribute('data-ai-status', expectedStatus);
      const colors = await badge.evaluate((el) => {
        const s = getComputedStyle(el);
        return { fg: s.color, bg: s.backgroundColor };
      });
      const ratio = contrastRatio(parseRgb(colors.fg), parseRgb(colors.bg));
      expect(
        ratio,
        `${recipeId} (${expectedStatus}, ${dark ? 'dark' : 'light'}) contrast ${colors.fg} on ${colors.bg}`,
      ).toBeGreaterThanOrEqual(4.5);
    }

    // Header info icon opens the medical/nutritionist disclaimer dialog
    await page.getByTestId('recipes-ai-info-btn').click();
    const listDialog = page.getByTestId('ai-info-dialog');
    await expect(listDialog).toBeVisible();
    await expect(listDialog).toContainText(/ärztliche Beratung/i);
    await page.keyboard.press('Escape');
    await expect(listDialog).toHaveCount(0);

    // Filter sheet: enable "Entzündungshemmend" -> shows only fits + fits_with_changes (175)
    await page.getByTestId('recipe-filters-open').click();
    await page.getByTestId('filter-ai-info-btn').click();
    await expect(page.getByTestId('filter-ai-info-note')).toBeVisible();
    await page.getByTestId('filter-prop-anti_inflammatory').click();
    await page.getByTestId('recipe-filter-apply').click();

    await expect(
      page.getByTestId('recipe-filters-chip-prop:anti_inflammatory'),
    ).toBeVisible();
    await expect(page.locator('[data-testid="recipe-list"] article')).toHaveCount(
      175,
    );
    await expect(page.getByTestId('recipe-card-lentil_curry')).toBeVisible();
    await expect(page.getByTestId('recipe-card-thai_curry')).toBeVisible();
    await expect(page.getByTestId('recipe-card-pho')).toHaveCount(0);
    await expect(page.getByTestId('recipe-card-bresaola_rolls')).toHaveCount(0);

    // Open thai_curry detail and toggle the "Entzündungshemmend" switch
    const thaiCard = page.getByTestId('recipe-card-thai_curry');
    await thaiCard.scrollIntoViewIfNeeded();
    await thaiCard.getByRole('button', { name: /Thai/i }).first().click();
    await expect(page.getByTestId('anti-inflammatory-panel')).toBeVisible();

    const detailSwitch = page.getByTestId('ai-detail-switch');
    await expect(detailSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('ai-change-hints')).toHaveCount(0);
    await expect(page.getByTestId('ingredient-list')).toContainText('Jasminreis');
    await expect(page.getByTestId('ingredient-list')).toContainText('Zucker');

    // Touch target >= 44px for switch and info button
    const switchBox = await detailSwitch.boundingBox();
    expect(switchBox).not.toBeNull();
    expect(switchBox!.height).toBeGreaterThanOrEqual(44);

    await detailSwitch.click();
    await expect(detailSwitch).toHaveAttribute('aria-checked', 'true');
    const hints = page.getByTestId('ai-change-hints');
    await expect(hints).toBeVisible();
    await expect(hints).toContainText('Vollkornreis');
    await expect(hints).toContainText('Zucker');
    await expect(page.getByTestId('ingredient-list')).toContainText('Vollkornreis');
    await expect(page.getByTestId('ingredient-list')).toContainText(
      'Statt Jasminreis',
    );
    await expect(page.getByTestId('ingredient-sugar-8')).toHaveCount(0);

    // Detail info icon opens the disclaimer dialog
    await page.getByTestId('ai-info-btn').click();
    await expect(page.getByTestId('ai-info-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('ai-info-dialog')).toHaveCount(0);

    // Switch language to English and verify translated switch, hints, and badge
    await page.getByTestId('lang-switch-btn').click();
    await page.locator('[data-testid="lang-switch-menu"] [data-lang="en"]').click();
    await expect(page.getByTestId('ai-detail-badge')).toHaveText('With swaps');
    await expect(page.getByTestId('ai-change-hints')).toContainText('brown rice');

    // Check 360x844 and RTL without horizontal overflow
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto('/?pseudoRtl=1#/rezept/thai_curry');
    await page.getByTestId('ai-detail-switch').click();
    await expect(page.getByTestId('ai-change-hints')).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);

    const cspViolations = await page.evaluate(() => {
      const target = window as unknown as { __cspViolations?: string[] };
      return target.__cspViolations ?? [];
    });
    expect(cspViolations).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
