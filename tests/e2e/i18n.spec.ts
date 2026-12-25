import { expect, test } from '@playwright/test';

test.describe('E16c Browser pt-BR starts in Portuguese (390x844)', () => {
  test.use({ locale: 'pt-BR' });

  test('device pt-BR starts in Portuguese, the switcher lists approved languages, and Japanese stays greyed', async ({
    page,
  }) => {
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

    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: 'Boas-vindas ao Edovita' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');

    await expect(page.getByTestId('lang-list')).toHaveCount(0);
    await expect(page.getByTestId('lang-detect-banner')).toHaveCount(0);

    const btn = page.getByTestId('lang-switch-btn');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-haspopup', 'listbox');
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(btn).toHaveAttribute('aria-controls', 'langMenu');
    await expect(page.getByTestId('lang-switch-code')).toHaveText('PT');

    const btnBox = await btn.boundingBox();
    expect(btnBox).not.toBeNull();
    expect(btnBox!.width).toBeGreaterThanOrEqual(44);
    expect(btnBox!.height).toBeGreaterThanOrEqual(44);

    const flagBox = await btn.locator('.edo-lang-flag').boundingBox();
    expect(flagBox).not.toBeNull();
    expect(Math.round(flagBox!.width)).toBe(22);
    expect(Math.round(flagBox!.height)).toBe(16);

    await btn.click();
    const menu = page.getByRole('listbox', { name: 'Idioma' });
    await expect(menu).toBeVisible();
    const optionCodes = await menu
      .locator('[role="option"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-lang')));
    expect(optionCodes).toEqual(['de', 'en', 'fr', 'it', 'es', 'pt']);
    const optionNames = await menu
      .locator('.edo-lang-name')
      .evaluateAll((els) => els.map((el) => el.textContent));
    expect(optionNames).toEqual([
      'Deutsch',
      'English',
      'Français',
      'Italiano',
      'Español',
      'Português',
    ]);

    // Klick auf Hintergrund schliesst Dropdown
    await page.getByTestId('lang-switch-backdrop').click({ position: { x: 20, y: 400 } });
    await expect(menu).toBeHidden();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');

    await page.evaluate(() => {
      window.localStorage.setItem('edovita.lang', 'ja');
    });
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Boas-vindas ao Edovita' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page.getByTestId('lang-switch-code')).toHaveText('PT');

    await page.goto('/#/profil/sprache');
    await expect(page.getByTestId('lang-detect-banner')).toContainText('pt-BR');
    const list = page.getByTestId('lang-list');
    for (const code of ['de', 'en', 'fr', 'it', 'es', 'pt']) {
      const row = list.locator(`[data-lang="${code}"]`);
      await expect(row).toBeVisible();
      await expect(row).not.toHaveAttribute('aria-disabled', 'true');
    }
    const pending = list.locator('[data-lang-pending="ja"]');
    await expect(pending).toBeVisible();
    await expect(pending).toHaveAttribute('aria-disabled', 'true');
    await expect(list.locator('[data-lang-pending]')).toHaveCount(1);
    await expect(page.getByText('O japonês está acinzentado')).toBeVisible();

    const cspViolations = await page.evaluate(() => {
      const target = window as unknown as { __cspViolations?: string[] };
      return target.__cspViolations ?? [];
    });
    expect(cspViolations).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe('E2 + v5.5 Kompakter Umschalter: Tastatur, Live-Wechsel J6, alle Screens & RTL (390x844)', () => {
  test('wechselt DE -> EN per Tastatur, hält Fokus/Zustand, erscheint auf allen Screens und spiegelt in RTL', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: 'Willkommen bei Edovita' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de-CH');
    await expect(page.getByTestId('lang-switch-code')).toHaveText('DE');

    // Zustand setzen (Dunkelmodus)
    await page.getByRole('button', { name: 'Dunkel' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-eff', 'dark');

    // Tastaturbedienung: ArrowDown öffnet -> Escape schliesst & gibt Fokus zurück
    const btn = page.getByTestId('lang-switch-btn');
    await btn.focus();
    await page.keyboard.press('ArrowDown');
    const menu = page.getByRole('listbox', { name: 'Sprache' });
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-lang="de"]')).toBeFocused();

    await page.keyboard.press('End');
    await expect(menu.locator('[data-lang="pt"]')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(menu.locator('[data-lang="de"]')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(btn).toBeFocused();

    await page.keyboard.press('ArrowUp');
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-lang="pt"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(btn).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(menu.locator('[data-lang="de"]')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.locator('[data-lang="en"]')).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(
      page.getByRole('heading', { name: 'Welcome to Edovita' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
    await expect(page.getByTestId('lang-switch-code')).toHaveText('EN');
    await expect(btn).toBeFocused();
    // Zustand bleibt erhalten
    await expect(page.locator('html')).toHaveAttribute('data-eff', 'dark');

    // App-language switcher stays on every screen. Today reserves room for one flag.
    await page.getByRole('button', { name: /Continue/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Today', exact: true }),
    ).toBeVisible();
    await expect(btn).toBeVisible();
    await expect(page.getByTestId('second-switch-btn')).toHaveCount(0);
    const todayHeaderPadEnd = await page
      .locator('.edo-screen-header')
      .evaluate((el) => getComputedStyle(el).paddingInlineEnd);
    expect(todayHeaderPadEnd).toBe('72px');

    await page.goto('/#/rezepte');
    await expect(btn).toBeVisible();
    await expect(page.getByTestId('second-switch-btn')).toBeVisible();
    const recipesHeaderPad = await page
      .locator('.edo-screen-header')
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          paddingInlineEnd: style.paddingInlineEnd,
          paddingBlockStart: style.paddingBlockStart,
        };
      });
    expect(recipesHeaderPad.paddingInlineEnd).toBe('0px');
    expect(recipesHeaderPad.paddingBlockStart).toBe('50px');

    // Wahl überlebt Neuladen (localStorage + IndexedDB H1)
    await page.reload();
    await expect(page.getByTestId('lang-switch-code')).toHaveText('EN');

    // RTL-Prüfung: Umschalter wechselt über logische CSS-Eigenschaft nach links
    const ltrBox = await btn.boundingBox();
    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });
    const rtlBox = await btn.boundingBox();
    expect(ltrBox).not.toBeNull();
    expect(rtlBox).not.toBeNull();
    expect(ltrBox!.x).toBeGreaterThan(200);
    expect(rtlBox!.x).toBeLessThan(100);

    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'ltr');
    });
    await page.getByTestId('lang-switch-btn').click();
    await page.locator('[data-testid="lang-switch-menu"] [data-lang="pt"]').click();
    await expect(
      page.getByRole('heading', { name: 'Receitas para você' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page.getByTestId('lang-switch-code')).toHaveText('PT');
    await expect(page.locator('html')).toHaveAttribute('data-eff', 'dark');

    await page.getByTestId('lang-switch-btn').click();
    await page.locator('[data-testid="lang-switch-menu"] [data-lang="es"]').click();
    await expect(
      page.getByRole('heading', { name: 'Recetas para ti' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es-ES');
    await expect(page.locator('html')).toHaveAttribute('data-eff', 'dark');

    await page.reload();
    await expect(page.getByTestId('lang-switch-code')).toHaveText('ES');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es-ES');
    await expect(page.locator('html')).toHaveAttribute('data-eff', 'dark');

    expect(consoleErrors).toEqual([]);
  });
});

test.describe('E16c stored unapproved language falls back to English', () => {
  test.use({ locale: 'ja-JP' });

  test('stored ja and constructor stay on English, and a stored approved code survives reload', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (window.localStorage.getItem('edovita.lang') === null) {
        window.localStorage.setItem('edovita.lang', 'ja');
      }
    });
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Welcome to Edovita' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
    await expect(page.getByTestId('lang-switch-code')).toHaveText('EN');

    await page.evaluate(() => {
      window.localStorage.setItem('edovita.lang', 'constructor');
    });
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Welcome to Edovita' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');

    await page.evaluate(() => {
      window.localStorage.setItem('edovita.lang', 'pt');
    });
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Boas-vindas ao Edovita' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page.getByTestId('lang-switch-code')).toHaveText('PT');
  });
});
