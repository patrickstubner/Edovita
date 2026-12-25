import { describe, expect, it } from '@rstest/core';
import {
  emptyShareHistory,
  recordShare,
  type ShareHistoryStore,
} from './shareHistory.ts';
import {
  buildDatesShare,
  buildDayShare,
  buildListShare,
  buildRecipeShare,
  buildWeekShare,
  defaultSharePortions,
  formatMealShareText,
  otherRecipientLabels,
  payloadForShare,
  shareActionFor,
  shareCaption,
  shareDisplayName,
  sharePageUrl,
} from './shareCompose.ts';
import { encodeShareImport, parseShareImport } from './parseShareImport.ts';
import type { SharePlanRow } from './shareCompose.ts';

const ROWS: readonly SharePlanRow[] = [
  {
    id: 'p0002',
    date: '2026-11-30',
    slot: 'snack',
    recipeId: 'pho',
    portions: 1,
  },
  {
    id: 'p0001',
    date: '2026-11-30',
    slot: 'dinner',
    recipeId: 'oven_salmon',
    portions: 2,
  },
  {
    id: 'p0003',
    date: '2026-11-30',
    slot: 'snack',
    recipeId: 'birchermuesli',
    portions: 1,
  },
  {
    id: 'p0004',
    date: '2026-12-01',
    slot: 'lunch',
    recipeId: 'lentil_curry',
    portions: 3,
  },
];

describe('shareCompose', () => {
  it('defaults recipe portions to catalog servings clamped into 1..8', () => {
    expect(defaultSharePortions(4)).toBe(4);
    expect(defaultSharePortions(12)).toBe(8);
    expect(defaultSharePortions(0)).toBe(1);
    expect(defaultSharePortions(undefined)).toBe(2);
    expect(defaultSharePortions(2.5)).toBe(2);
  });

  it('builds a full snapshot, drops extra snacks, and leaves the label out of the link', () => {
    const day = buildDayShare('2026-11-30', ROWS);
    expect(day?.omittedSnacks).toBe(1);
    expect(day?.draft.spec).toMatchObject({
      date: '2026-11-30',
      items: [
        { s: 'dinner', r: 'oven_salmon', p: 2 },
        { s: 'snack', r: 'pho', p: 1 },
      ],
    });
    expect(buildDayShare('2026-12-02', ROWS)).toBeNull();

    expect(buildWeekShare(['2026-11-30', '2026-12-01'], ROWS)?.draft.kind).toBe('week');
    expect(buildWeekShare(['2026-11-30'], ROWS)).toBeNull();
    const week = buildWeekShare(['2026-11-30', '2026-12-01', '2026-12-02'], ROWS);
    expect(week?.draft.kind).toBe('week');
    expect(week?.draft.tk).toBe('2026-11-30+3');
    expect(week?.omittedSnacks).toBe(1);
    if (!week) {
      return;
    }
    const payload = payloadForShare(
      week.draft,
      { sid: 'sabcdefghij', rev: 2 },
      "O'Brien",
    );
    expect(payload).not.toHaveProperty('label');
    expect(payload.from).toBe("O'Brien");
    const encoded = encodeShareImport(payload);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) {
      return;
    }
    const parsed = parseShareImport(encoded.value.fragment);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.value.kind === 'week') {
      expect(parsed.value.sid).toBe('sabcdefghij');
      expect(parsed.value.rev).toBe(2);
      expect(parsed.value.from).toBe("O'Brien");
      expect(parsed.value.items).toHaveLength(3);
    }
    const url = sharePageUrl('https://example.invalid/Edovita/', encoded.ok ? encoded.value.fragment : '');
    expect(url.startsWith('https://example.invalid/Edovita/#/geteilt#import=')).toBe(true);
    expect(sharePageUrl('https://example.invalid/Edovita/#/plan', '#/geteilt#import=abc')).toBe(
      'https://example.invalid/Edovita/#/geteilt#import=abc',
    );
    expect(sharePageUrl('https://example.invalid/Edovita/', '/geteilt#import=abc')).toBe(
      'https://example.invalid/Edovita/#/geteilt#import=abc',
    );
    expect(sharePageUrl('https://example.invalid/Edovita/#/plan', 'geteilt#import=abc')).toBe(
      'https://example.invalid/Edovita/#geteilt#import=abc',
    );
  });

  it('chooses Share, Share again, and Share update from history', () => {
    const recipe = buildRecipeShare('oven_salmon', 2);
    let store: ShareHistoryStore = emptyShareHistory();
    expect(shareActionFor(null, recipe.draft.hash)).toBe('share');
    const first = recordShare(store, {
      kind: 'recipe',
      tk: recipe.draft.tk,
      label: 'Kitchen',
      from: "O'Brien",
      h: recipe.draft.hash,
      now: 10,
    });
    store = first.store;
    expect(shareActionFor(first.entry, recipe.draft.hash)).toBe('again');
    const changed = buildRecipeShare('oven_salmon', 3);
    expect(shareActionFor(first.entry, changed.draft.hash)).toBe('update');
    expect(shareCaption(store, 'recipe', 'oven_salmon', recipe.draft.hash, true)?.changed).toBe(
      false,
    );
    expect(shareCaption(store, 'recipe', 'oven_salmon', changed.draft.hash, false)?.changed).toBe(
      true,
    );
    expect(otherRecipientLabels(store, 'recipe', 'oven_salmon')).toEqual([]);
    const second = recordShare(store, {
      kind: 'week',
      tk: '2026-11-30+3',
      label: 'Office',
      h: 'abcd',
      now: 20,
    });
    expect(otherRecipientLabels(second.store, 'recipe', 'oven_salmon')).toEqual(['Office']);
  });

  it('rejects reserved keys and keeps an apostrophe in the display name', () => {
    expect(shareDisplayName("  O'Brien  ")).toBe("O'Brien");
    expect(shareDisplayName('naïve')).toBe('naïve');
    expect(shareDisplayName('constructor')).toBe('');
    expect(shareDisplayName('<img>')).toBe('img');
    expect(shareDisplayName('   ')).toBe('');
  });

  it('formats system-share text from the supplied lines only', () => {
    const text = formatMealShareText({
      heading: 'Recipe: Oats (2 servings)',
      fromLine: "From O'Brien",
      mealLines: ['Mon · Lunch: Oats (2 servings)'],
      openLabel: 'Open in Edovita:',
      url: 'https://example.invalid/#/geteilt#import=abc',
    });
    expect(text).toContain("From O'Brien");
    expect(text).toContain('https://example.invalid/#/geteilt#import=abc');
    expect(text).not.toMatch(/kcal|BMI|weight|kg/i);
  });

  it('builds a dates share from an explicit sorted day list', () => {
    const built = buildDatesShare(['2026-12-01', '2026-11-30'], ROWS);
    expect(built?.draft.kind).toBe('dates');
    expect(built?.draft.tk).toBe('dates');
    if (!built || built.draft.kind !== 'dates') {
      return;
    }
    expect(built.draft.spec.dates).toEqual(['2026-11-30', '2026-12-01']);
    const payload = payloadForShare(built.draft, { sid: 'sdateshare1', rev: 1 }, 'Kitchen');
    expect(payload.kind).toBe('dates');
    expect(payload).not.toHaveProperty('includePast');
    const encoded = encodeShareImport(payload);
    expect(encoded.ok).toBe(true);
  });

  it('builds a list share with catalog id, amount, and unit only', () => {
    const built = buildListShare([
      { i: 'eggs', a: 4, u: 'pc' },
      { i: 'salmon', a: 150, u: 'g' },
    ]);
    expect(built).not.toBeNull();
    if (!built || built.draft.kind !== 'list') {
      return;
    }
    const payload = payloadForShare(built.draft, { sid: 'slistshare1', rev: 1 }, 'Kitchen');
    expect(payload).toEqual({
      v: 1,
      kind: 'list',
      sid: 'slistshare1',
      rev: 1,
      from: 'Kitchen',
      items: [
        { i: 'eggs', a: 4, u: 'pc' },
        { i: 'salmon', a: 150, u: 'g' },
      ],
    });
    const encoded = encodeShareImport(payload);
    expect(encoded.ok).toBe(true);
    if (encoded.ok) {
      expect(encoded.value.fragment.startsWith('#/geteilt#import=')).toBe(true);
      const parsed = parseShareImport(encoded.value.fragment);
      expect(parsed.ok).toBe(true);
    }
  });
});
