import { expect, test, type Page } from '@playwright/test';

const WIDTHS = [320, 375, 412] as const;
const ALLERGENS = [
  'gluten',
  'milk',
  'eggs',
  'soy',
  'fish',
  'crustaceans',
  'molluscs',
  'nuts',
  'peanuts',
  'sesame',
] as const;

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const LARGE_COUNTS = ['9', '10', '25', '99', '100', '999'] as const;

interface BadgeFit {
  readonly text: string;
  readonly inside: boolean;
  readonly corner: boolean;
  readonly chipsInside: boolean;
  readonly ancestorClips: boolean;
  readonly textFits: boolean;
  readonly textWidth: number;
  readonly innerWidth: number;
  readonly chipOverlap: number;
  readonly badgeWidth: number;
  readonly badgeHeight: number;
  readonly radius: number;
  readonly gap: number;
  readonly hangBlock: number;
  readonly hangInline: number;
  readonly background: string;
  readonly color: string;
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

async function selectAllergens(page: Page, ids: readonly string[]): Promise<void> {
  await page.getByTestId('recipe-filters-open').click();
  for (const id of ids) {
    const item = page.getByTestId(`filter-allergen-${id}`);
    await item.scrollIntoViewIfNeeded();
    await item.click();
  }
  await page.getByTestId('recipe-filter-apply').click();
  await expect(page.locator('.edo-fbadge')).toBeVisible();
}

async function badgeFit(page: Page, testId: string, label: string | null): Promise<BadgeFit> {
  return page.evaluate(
    ({ rootId, forced }) => {
      const root = document.querySelector(`[data-testid="${rootId}"]`);
      const badge = root?.querySelector('.edo-fbadge');
      const button = root?.querySelector('button');
      const scroller = document.querySelector('[data-testid="screen-body"]');
      const header = document.querySelector('.edo-screen-header');
      if (
        !(root instanceof HTMLElement) ||
        !(badge instanceof HTMLElement) ||
        !(button instanceof HTMLElement) ||
        !(scroller instanceof HTMLElement) ||
        !(header instanceof HTMLElement)
      ) {
        return {
          text: '',
          inside: false,
          corner: false,
          chipsInside: false,
          ancestorClips: true,
          textFits: false,
          textWidth: 0,
          innerWidth: 0,
          chipOverlap: 99,
          badgeWidth: 0,
          badgeHeight: 0,
          radius: 0,
          gap: -1,
          hangBlock: 0,
          hangInline: 0,
          background: '',
          color: '',
        };
      }
      scroller.scrollTop = 0;
      if (forced !== null) {
        badge.textContent = forced;
        badge.removeAttribute('hidden');
      }
      const b = badge.getBoundingClientRect();
      const btn = button.getBoundingClientRect();
      const s = scroller.getBoundingClientRect();
      const head = header.getBoundingClientRect();
      const eps = 0.5;
      const contains = (box: DOMRect) =>
        box.width > 0 &&
        box.height > 0 &&
        box.top >= s.top - eps &&
        box.right <= s.right + eps &&
        box.bottom <= s.bottom + eps &&
        box.left >= s.left - eps;
      const dir = getComputedStyle(document.documentElement).direction;
      const hangBlock = btn.top - b.top;
      const hangInline = dir === 'rtl' ? btn.left - b.left : b.right - btn.right;
      let ancestorClips = false;
      let parent = badge.parentElement;
      while (parent && parent !== scroller) {
        const overflowX = getComputedStyle(parent).overflowX;
        const overflowY = getComputedStyle(parent).overflowY;
        if (overflowX !== 'visible' || overflowY !== 'visible') {
          const limit = parent.getBoundingClientRect();
          if (
            b.top < limit.top - eps ||
            b.right > limit.right + eps ||
            b.bottom > limit.bottom + eps ||
            b.left < limit.left - eps
          ) {
            ancestorClips = true;
          }
        }
        parent = parent.parentElement;
      }
      const chips = [...root.querySelectorAll('.edo-echip, .edo-echip-more')];
      const firstChip = root.querySelector('.edo-echip');
      let chipOverlap = 0;
      if (firstChip) {
        const chipBox = firstChip.getBoundingClientRect();
        const overlapX = Math.min(b.right, chipBox.right) - Math.max(b.left, chipBox.left);
        const overlapY = Math.min(b.bottom, chipBox.bottom) - Math.max(b.top, chipBox.top);
        if (overlapX > 0 && overlapY > 0) {
          chipOverlap = overlapX;
        }
      }
      const style = getComputedStyle(badge);
      const pad =
        Number.parseFloat(style.paddingInlineStart) + Number.parseFloat(style.paddingInlineEnd);
      const range = document.createRange();
      range.selectNodeContents(badge);
      const textBox = range.getBoundingClientRect();
      const innerWidth = badge.clientWidth - pad;
      const textFits =
        textBox.width <= innerWidth + 0.5 &&
        textBox.height <= b.height + 0.5 &&
        badge.scrollWidth <= badge.clientWidth + 1;
      return {
        text: badge.textContent ?? '',
        inside: contains(b) && b.height >= 18,
        corner: hangBlock >= 1 && hangBlock <= 3 && hangInline >= 1 && hangInline <= 4,
        chipsInside: chips.every((chip) => contains(chip.getBoundingClientRect())),
        ancestorClips,
        textFits,
        textWidth: textBox.width,
        innerWidth,
        chipOverlap,
        badgeWidth: b.width,
        badgeHeight: b.height,
        radius: Number.parseFloat(style.borderTopLeftRadius),
        gap: btn.top - head.bottom,
        hangBlock,
        hangInline,
        background: style.backgroundColor,
        color: style.color,
      };
    },
    { rootId: testId, forced: label },
  );
}

test('filter count badge stays fully inside the scrolling chip bar', async ({ page }, testInfo) => {
  const dark = testInfo.project.name.includes('dark');
  await page.goto('/#/rezepte');
  await expect(page.locator('html')).toHaveAttribute('data-eff', dark ? 'dark' : 'light');

  await selectAllergens(page, ALLERGENS.slice(0, 4));
  await expect(page.locator('.edo-fbadge')).toHaveText('4');

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const fit = await badgeFit(page, 'recipe-filters', null);
    expect(fit, `${width}px one-digit badge`).toMatchObject({
      text: '4',
      inside: true,
      corner: true,
      chipsInside: true,
      ancestorClips: false,
      textFits: true,
    });
    expect(fit.chipOverlap, `${width}px chip overlap`).toBeLessThanOrEqual(2);
    expect(fit.textWidth, `${width}px text`).toBeLessThanOrEqual(fit.innerWidth + 0.5);
    expect(fit.gap, `${width}px header gap`).toBeGreaterThanOrEqual(13);
    expect(fit.gap, `${width}px header gap`).toBeLessThanOrEqual(15);
    const ratio = contrastRatio(parseRgb(fit.color), parseRgb(fit.background));
    expect(ratio, `${width}px contrast ${fit.color} on ${fit.background}`).toBeGreaterThanOrEqual(
      4.5,
    );
  }

  await selectAllergens(page, ALLERGENS.slice(4));
  await expect(page.locator('.edo-fbadge')).toHaveText('10');

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const fit = await badgeFit(page, 'recipe-filters', null);
    expect(fit, `${width}px two-digit badge`).toMatchObject({
      text: '10',
      inside: true,
      corner: true,
      chipsInside: true,
      ancestorClips: false,
      textFits: true,
    });
    expect(fit.chipOverlap, `${width}px chip overlap`).toBeLessThanOrEqual(2);
    expect(fit.badgeWidth, `${width}px pill`).toBeGreaterThan(fit.badgeHeight);
  }

  for (const route of [
    { hash: '/plan', testId: 'plan-filters' },
    { hash: '/einkauf', testId: 'shop-filters' },
  ]) {
    await page.setViewportSize({ width: 412, height: 844 });
    await page.goto(`/#${route.hash}`);
    await expect(page.getByTestId(`${route.testId}-open`)).toBeVisible();
    const fit = await badgeFit(page, route.testId, '1');
    expect(fit, `${route.hash} badge`).toMatchObject({
      inside: true,
      corner: true,
      ancestorClips: false,
    });
    expect(fit.gap, `${route.hash} header gap`).toBeGreaterThanOrEqual(13);
    expect(fit.gap, `${route.hash} header gap`).toBeLessThanOrEqual(15);
  }
});

test('filter count badge fits two- and three-digit counts', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const dark = testInfo.project.name.includes('dark');
  const pages = [
    { hash: '/rezepte', testId: 'recipe-filters', withChip: true },
    { hash: '/plan', testId: 'plan-filters', withChip: false },
    { hash: '/einkauf', testId: 'shop-filters', withChip: false },
  ] as const;

  for (const route of pages) {
    await page.setViewportSize({ width: 412, height: 844 });
    await page.goto(`/#${route.hash}`);
    await expect(page.locator('html')).toHaveAttribute('data-eff', dark ? 'dark' : 'light');
    await expect(page.getByTestId(`${route.testId}-open`)).toBeVisible();
    if (route.withChip) {
      await selectAllergens(page, ['gluten']);
      await expect(page.getByTestId('recipe-filters-chip-allergen:gluten')).toBeVisible();
    }

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 });
      for (const count of LARGE_COUNTS) {
        const fit = await badgeFit(page, route.testId, count);
        const where = `${route.hash} ${width}px count ${count}`;
        expect(fit, where).toMatchObject({
          text: count,
          inside: true,
          corner: true,
          chipsInside: true,
          ancestorClips: false,
          textFits: true,
        });
        expect(fit.textWidth, where).toBeLessThanOrEqual(fit.innerWidth + 0.5);
        expect(fit.chipOverlap, where).toBeLessThanOrEqual(2);
        expect(fit.badgeWidth, where).toBeGreaterThanOrEqual(fit.badgeHeight - 0.5);
        expect(fit.radius, where).toBeGreaterThanOrEqual(fit.badgeHeight / 2 - 0.5);
        if (count.length >= 2) {
          expect(fit.badgeWidth, where).toBeGreaterThan(fit.badgeHeight);
        }
        expect(fit.gap, where).toBeGreaterThanOrEqual(13);
        expect(fit.gap, where).toBeLessThanOrEqual(15);
      }
    }
  }
});
