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
      ['bulgogi', 'not_suitable'],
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

    // Filter sheet: enable "Entzündungshemmend" -> shows only fits + fits_with_changes (191)
    await page.getByTestId('recipe-filters-open').click();
    await page.getByTestId('filter-ai-info-btn').click();
    await expect(page.getByTestId('filter-ai-info-note')).toBeVisible();
    await page.getByTestId('filter-prop-anti_inflammatory').click();
    await page.getByTestId('recipe-filter-apply').click();

    await expect(
      page.getByTestId('recipe-filters-chip-prop:anti_inflammatory'),
    ).toBeVisible();
    await expect(page.locator('[data-testid="recipe-list"] article')).toHaveCount(
      191,
    );
    await expect(page.getByTestId('recipe-card-lentil_curry')).toBeVisible();
    await expect(page.getByTestId('recipe-card-thai_curry')).toBeVisible();
    await expect(page.getByTestId('recipe-card-bresaola_rolls')).toBeVisible();
    await expect(page.getByTestId('recipe-card-bulgogi')).toHaveCount(0);
    await expect(page.getByTestId('recipe-card-alpler_magronen_light')).toHaveCount(
      0,
    );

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

    // Open a not_suitable recipe -> concrete change hints are visible without a switch
    await page.goto('/#/rezept/bulgogi');
    await expect(page.getByTestId('ai-detail-badge')).toHaveText('Not suitable');
    await expect(page.getByTestId('ai-detail-switch')).toHaveCount(0);
    const bulgogiHints = page.getByTestId('ai-change-hints');
    await expect(bulgogiHints).toBeVisible();
    await expect(bulgogiHints).toContainText('chicken breast');
    await expect(bulgogiHints).toContainText('brown rice');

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

  test('persists adapted variant into plan, shopping list, and share payload, and treats legacy shares without variant as original', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    await page.goto('/#/rezept/thai_curry');
    await page.getByTestId('ai-detail-switch').click();
    await expect(page.getByTestId('ai-detail-switch')).toHaveAttribute(
      'aria-checked',
      'true',
    );

    // Add adapted version to meal plan
    await page.getByTestId('add-to-plan-btn').click();
    await expect(
      page.getByTestId('plan-variant-opt-anti_inflammatory'),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('plan-sheet-confirm').click();

    // Plan displays the adapted variant label
    await expect(page.getByRole('heading', { name: 'Plan' })).toBeVisible();
    const planBadge = page.locator('[data-testid^="plan-variant-"]').first();
    await expect(planBadge).toBeVisible();
    await expect(planBadge).toHaveAttribute('data-variant', 'anti_inflammatory');
    await expect(planBadge).toContainText('Entzündungshemmend (angepasst)');

    // Share the week from the plan -> payload includes variant: anti_inflammatory
    await page.getByTestId('share-week').click();
    await page.getByTestId('share-label').fill('Partner');
    await page.getByTestId('share-submit').click();
    await expect(page.getByTestId('share-result-to')).toBeVisible();
    const shareUrl =
      (await page.getByTestId('share-sheet').getAttribute('data-share-url')) ??
      '';
    const marker = '#/geteilt#import=';
    const rawB64 = shareUrl.slice(shareUrl.indexOf(marker) + marker.length);
    const decoded = JSON.parse(
      Buffer.from(rawB64, 'base64url').toString('utf8'),
    ) as { items?: Array<{ variant?: string }> };
    expect(decoded.items?.[0]?.variant).toBe('anti_inflammatory');
    await page.getByTestId('share-done').click();

    // Build shopping list from plan -> adapted ingredients, tagging ONLY changed rows (L4)
    await page.getByTestId('plan-make-shop-btn').click();
    await expect(page.getByTestId('shop-row-brown_rice__g')).toBeVisible();
    await expect(page.getByTestId('shop-variant-brown_rice__g')).toContainText(
      'Entzündungshemmend (angepasst)',
    );
    await expect(page.getByTestId('shop-row-chicken_breast__g')).toBeVisible();
    await expect(
      page.getByTestId('shop-variant-chicken_breast__g'),
    ).toHaveCount(0);
    await expect(page.getByTestId('shop-row-jasmine_rice__g')).toHaveCount(0);
    await expect(page.getByTestId('shop-row-sugar__g')).toHaveCount(0);

    // Open the shared URL as recipient -> adapted label & adapted ingredients
    const adaptedFragment = shareUrl.slice(shareUrl.indexOf(marker));
    await page.goto(`/${adaptedFragment}`);
    const rxBadge = page.getByTestId('receive-meal-variant').first();
    await expect(rxBadge).toBeVisible();
    await expect(rxBadge).toHaveAttribute('data-variant', 'anti_inflammatory');
    await expect(rxBadge).toContainText('Entzündungshemmend (angepasst)');
    await expect(page.locator('[data-food="brown_rice"]')).toHaveCount(1);
    await expect(page.locator('[data-food="jasmine_rice"]')).toHaveCount(0);
    await expect(page.locator('[data-food="sugar"]')).toHaveCount(0);

    // Open a legacy share without variant -> treated as original
    const legacyPayload = JSON.stringify({
      v: 1,
      kind: 'recipe',
      sid: 'slegacye2e1',
      rev: 1,
      r: 'thai_curry',
      p: 4,
    });
    const legacyFragment = `${marker}${Buffer.from(legacyPayload, 'utf8').toString('base64url')}`;
    await page.goto(`/${legacyFragment}`);
    const legacyBadge = page.getByTestId('receive-meal-variant').first();
    await expect(legacyBadge).toBeVisible();
    await expect(legacyBadge).toHaveAttribute('data-variant', 'original');
    await expect(legacyBadge).toContainText('Original');
    await expect(page.locator('[data-food="jasmine_rice"]')).toHaveCount(1);
    await expect(page.locator('[data-food="sugar"]')).toHaveCount(1);
    await expect(page.locator('[data-food="brown_rice"]')).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
  });

  test('L5 & M2/M3: German version selector fits cleanly at 360x780 and 390x844 (light & dark) and bresaola_rolls adapts nutrition and steps', async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    await page.goto('/#/rezept/bresaola_rolls');
    await expect(page.getByTestId('nutrition-per-kcal')).toContainText('216');
    await expect(page.getByTestId('step-list')).toContainText('Bresaola');

    // Toggle adapted switch -> adapted nutrition & food-safe adapted steps
    await page.getByTestId('ai-detail-switch').click();
    await expect(page.getByTestId('nutrition-per-kcal')).not.toContainText(
      '216',
    );
    await expect(page.getByTestId('step-list')).not.toContainText('Bresaola');
    await expect(page.getByTestId('step-list')).toContainText('durchgaren');

    // L5: Check German version selector in PlanSheet & ShareSheet at 390x844 and 360x780
    for (const vp of [
      { width: 390, height: 844 },
      { width: 360, height: 780 },
    ]) {
      await page.setViewportSize(vp);

      await page.getByTestId('add-to-plan-btn').click();
      const planGroup = page.getByTestId('plan-variant-group');
      await expect(planGroup).toBeVisible();
      const planCheck = await planGroup.evaluate((el) => {
        const gRect = el.getBoundingClientRect();
        const buttons = Array.from(el.querySelectorAll('button'));
        return buttons.map((btn) => {
          const r = btn.getBoundingClientRect();
          return {
            text: btn.textContent?.trim() ?? '',
            textOverflow: btn.scrollWidth > btn.clientWidth + 1,
            outsideGroup: r.left < gRect.left - 1 || r.right > gRect.right + 1,
            outsideViewport: r.right > window.innerWidth + 1,
          };
        });
      });
      expect(planCheck.length).toBe(2);
      for (const item of planCheck) {
        expect(item.textOverflow, `${vp.width}px plan "${item.text}"`).toBe(
          false,
        );
        expect(item.outsideGroup, `${vp.width}px plan "${item.text}"`).toBe(
          false,
        );
        expect(item.outsideViewport, `${vp.width}px plan "${item.text}"`).toBe(
          false,
        );
      }
      await testInfo.attach(
        `plan-variant-${vp.width}x${vp.height}-${testInfo.project.name}.png`,
        {
          body: await planGroup.screenshot(),
          contentType: 'image/png',
        },
      );
      await page.keyboard.press('Escape');

      await page.getByTestId('share-recipe-detail').click();
      const shareGroup = page.getByTestId('share-variant-group');
      await expect(shareGroup).toBeVisible();
      const shareCheck = await shareGroup.evaluate((el) => {
        const gRect = el.getBoundingClientRect();
        const buttons = Array.from(el.querySelectorAll('button'));
        return buttons.map((btn) => {
          const r = btn.getBoundingClientRect();
          return {
            text: btn.textContent?.trim() ?? '',
            textOverflow: btn.scrollWidth > btn.clientWidth + 1,
            outsideGroup: r.left < gRect.left - 1 || r.right > gRect.right + 1,
            outsideViewport: r.right > window.innerWidth + 1,
          };
        });
      });
      expect(shareCheck.length).toBe(2);
      for (const item of shareCheck) {
        expect(item.textOverflow, `${vp.width}px share "${item.text}"`).toBe(
          false,
        );
        expect(item.outsideGroup, `${vp.width}px share "${item.text}"`).toBe(
          false,
        );
        expect(item.outsideViewport, `${vp.width}px share "${item.text}"`).toBe(
          false,
        );
      }
      await testInfo.attach(
        `share-variant-${vp.width}x${vp.height}-${testInfo.project.name}.png`,
        {
          body: await shareGroup.screenshot(),
          contentType: 'image/png',
        },
      );
      await page.keyboard.press('Escape');
    }

    expect(consoleErrors).toEqual([]);
  });
});
