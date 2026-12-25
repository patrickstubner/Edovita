import { describe, expect, it } from '@rstest/core';
import { encodeShopImport, parseShopImport } from './parseShopImport.ts';
import {
  SHARE_IMPORT_ROUTE,
  SHARE_MAX_BASE64_LENGTH,
  SHARE_MAX_JSON_LENGTH,
  SHARE_MAX_NAME_LENGTH,
  addShareDays,
  cleanShareName,
  encodeShareImport,
  isShareIsoDate,
  parseShareImport,
  resolveShareImport,
  shareContentHash,
  shareTargetKey,
} from './parseShareImport.ts';
import type { SharePayload } from './types.ts';

const SID = 'sabcdefghij';

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fragmentOf(value: unknown): string {
  return `${SHARE_IMPORT_ROUTE}${toBase64Url(JSON.stringify(value))}`;
}

function fragmentFromJson(json: string): string {
  return `${SHARE_IMPORT_ROUTE}${toBase64Url(json)}`;
}

function recipe(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { v: 1, kind: 'recipe', sid: SID, rev: 1, r: 'oats', p: 2, ...over };
}

function dayItem(
  slot: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { s: slot, r: 'oats', p: 2, ...extra };
}

function weekItem(
  index: number,
  slot: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { i: index, s: slot, r: 'pho_beef', p: 2, ...extra };
}

function assertCode(fragment: string, error: string): void {
  expect(parseShareImport(fragment)).toEqual({ ok: false, error });
}

describe('share dates', () => {
  it('accepts real calendar dates in 2000..2100 and rejects the rest', () => {
    expect(isShareIsoDate('2000-01-01')).toBe(true);
    expect(isShareIsoDate('2000-02-29')).toBe(true);
    expect(isShareIsoDate('2026-01-01')).toBe(true);
    expect(isShareIsoDate('2026-05-15')).toBe(true);
    expect(isShareIsoDate('2026-11-05')).toBe(true);
    expect(isShareIsoDate('2026-11-30')).toBe(true);
    expect(isShareIsoDate('2028-02-29')).toBe(true);
    expect(isShareIsoDate('2100-12-31')).toBe(true);

    expect(isShareIsoDate(20261201)).toBe(false);
    expect(isShareIsoDate('2026/01/01')).toBe(false);
    expect(isShareIsoDate('2026-13-01')).toBe(false);
    expect(isShareIsoDate('2026-00-01')).toBe(false);
    expect(isShareIsoDate('2026-02-30')).toBe(false);
    expect(isShareIsoDate('2026-02-29')).toBe(false);
    expect(isShareIsoDate('2100-02-29')).toBe(false);
    expect(isShareIsoDate('1999-12-31')).toBe(false);
    expect(isShareIsoDate('2101-01-01')).toBe(false);
  });

  it('adds whole UTC calendar days', () => {
    expect(addShareDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addShareDays('2026-11-30', 2)).toBe('2026-12-02');
    expect(addShareDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addShareDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addShareDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});

describe('cleanShareName', () => {
  it('strips unsafe characters, collapses whitespace, and caps code points at 40', () => {
    expect(cleanShareName(undefined)).toBe('');
    expect(cleanShareName(null)).toBe('');
    expect(cleanShareName(5)).toBe('5');
    expect(cleanShareName('  <b>Name</b>\u202E  \n x ')).toBe('b Name /b x');
    expect(cleanShareName("O'Brien")).toBe("O'Brien");
    expect(cleanShareName('naïve')).toBe('naïve');
    expect(cleanShareName('x'.repeat(100))).toHaveLength(SHARE_MAX_NAME_LENGTH);
    expect(cleanShareName('hello world', 5)).toBe('hello');
    expect(cleanShareName('x'.repeat(100), 100)).toHaveLength(SHARE_MAX_NAME_LENGTH);
    expect(cleanShareName('abcdef', -3)).toBe('abcdef');
    expect(cleanShareName('abcdef', 0)).toBe('abcdef');
    expect(cleanShareName('abcdef', 1.5)).toBe('abcdef');
    expect(cleanShareName('abcdef', Number.NaN)).toBe('abcdef');
  });
});

describe('encodeShareImport and parseShareImport', () => {
  it('round-trips recipe, day, and week payloads', () => {
    const day = {
      v: 1 as const,
      kind: 'day' as const,
      sid: SID,
      rev: 2,
      from: 'Person X',
      date: '2026-12-01',
      items: [
        { s: 'breakfast' as const, r: 'oats', p: 2 },
        { s: 'dinner' as const, r: 'pho_beef', p: 4 },
      ],
    };
    const dayWithoutName = {
      v: 1 as const,
      kind: 'day' as const,
      sid: SID,
      rev: 1,
      date: '2028-02-29',
      items: [
        { s: 'breakfast' as const, r: 'oats', p: 1 },
        { s: 'lunch' as const, r: 'pho_beef', p: 8 },
        { s: 'dinner' as const, r: 'a'.repeat(40), p: 2 },
        { s: 'snack' as const, r: 'rice_bowl', p: 3 },
      ],
    };
    const week = {
      v: 1 as const,
      kind: 'week' as const,
      sid: `s${'b'.repeat(16)}`,
      rev: 9999,
      start: '2026-11-30',
      days: 5,
      items: [
        { i: 0, s: 'lunch' as const, r: 'oats', p: 2 },
        { i: 4, s: 'dinner' as const, r: 'pho_beef', p: 3 },
      ],
    };
    const payloads = [recipe(), day, dayWithoutName, week];
    for (const payload of payloads) {
      const encoded = encodeShareImport(payload);
      expect(encoded.ok).toBe(true);
      if (!encoded.ok) {
        return;
      }
      expect(encoded.value.fragment.startsWith(SHARE_IMPORT_ROUTE)).toBe(true);
      expect(encoded.value.fragment.includes('#/einkauf')).toBe(false);
      expect(parseShareImport(encoded.value.fragment)).toEqual({ ok: true, value: payload });
    }
  });

  it('keeps the shopping-list import route and parser unchanged', () => {
    const shop = encodeShopImport([{ id: 'oats', name: 'Oats', st: 'open' }]);
    expect(parseShopImport(shop).ok).toBe(true);
    expect(parseShareImport(shop)).toEqual({ ok: false, error: 'format' });

    const share = encodeShareImport(recipe());
    expect(share.ok).toBe(true);
    if (!share.ok) {
      return;
    }
    expect(parseShopImport(share.value.fragment)).toEqual({ ok: false, error: 'format' });
    expect(parseShareImport('#/einkauf#import=e30')).toEqual({ ok: false, error: 'format' });
  });

  it('rejects fragments that are not exactly #/geteilt#import=<base64url>', () => {
    const bad = [
      '',
      '#/geteilt',
      '#/geteilt#import=',
      '#/geteilt#import=ab cd',
      '#/geteilt#import=ab+cd',
      '#/geteilt#import=ab/cd=',
      '#/other#import=abcd',
      'x#/geteilt#import=abcd',
      '#/geteilt#import=abcd&x=1',
      '#/geteilt#import=%%%',
    ];
    for (const fragment of bad) {
      assertCode(fragment, 'format');
    }
    expect(parseShareImport(undefined)).toEqual({ ok: false, error: 'format' });
    expect(parseShareImport(null)).toEqual({ ok: false, error: 'format' });
    expect(parseShareImport(5)).toEqual({ ok: false, error: 'format' });
    expect(parseShareImport({})).toEqual({ ok: false, error: 'format' });
  });

  it('checks the base64 cap before atob and the JSON cap before JSON.parse', () => {
    const originalAtob = globalThis.atob;
    let atobCalls = 0;
    globalThis.atob = (input: string) => {
      atobCalls += 1;
      return originalAtob(input);
    };
    try {
      expect(parseShareImport(`${SHARE_IMPORT_ROUTE}${'A'.repeat(SHARE_MAX_BASE64_LENGTH + 1)}`)).toEqual({
        ok: false,
        error: 'size',
      });
      expect(atobCalls).toBe(0);
      expect(
        parseShareImport(`${SHARE_IMPORT_ROUTE}${'A'.repeat(SHARE_MAX_BASE64_LENGTH + 1)}`, {
          maxBase64Length: 99_999,
        }),
      ).toEqual({ ok: false, error: 'size' });
      expect(atobCalls).toBe(0);
      expect(
        parseShareImport(`${SHARE_IMPORT_ROUTE}${'A'.repeat(SHARE_MAX_BASE64_LENGTH + 1)}`, {
          maxBase64Length: Number.NaN,
        }),
      ).toEqual({ ok: false, error: 'size' });
      expect(atobCalls).toBe(0);
    } finally {
      globalThis.atob = originalAtob;
    }

    expect(parseShareImport(`${SHARE_IMPORT_ROUTE}${'A'.repeat(SHARE_MAX_BASE64_LENGTH)}`)).toEqual({
      ok: false,
      error: 'parse',
    });

    const encoded = encodeShareImport(recipe());
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) {
      return;
    }
    expect(parseShareImport(encoded.value.fragment, { maxBase64Length: -1 }).ok).toBe(true);
    expect(parseShareImport(encoded.value.fragment, { maxJsonLength: Number.NaN }).ok).toBe(true);
    expect(parseShareImport(encoded.value.fragment, { maxJsonLength: 9_999_999 }).ok).toBe(true);
    expect(
      parseShareImport(encoded.value.fragment, { maxJsonLength: encoded.value.jsonLength }),
    ).toEqual({ ok: true, value: recipe() });

    const originalParse = JSON.parse;
    let parseCalls = 0;
    JSON.parse = ((text: string, reviver?: (key: string, value: unknown) => unknown) => {
      parseCalls += 1;
      return originalParse(text, reviver);
    }) as typeof JSON.parse;
    try {
      expect(
        parseShareImport(encoded.value.fragment, { maxJsonLength: encoded.value.jsonLength - 1 }),
      ).toEqual({ ok: false, error: 'size' });
      expect(parseCalls).toBe(0);
    } finally {
      JSON.parse = originalParse;
    }
  });

  it('refuses oversized encode results without truncating', () => {
    const originalBtoa = globalThis.btoa;
    let btoaCalls = 0;
    globalThis.btoa = (input: string) => {
      btoaCalls += 1;
      return originalBtoa(input);
    };
    try {
      expect(encodeShareImport(recipe(), { maxJsonLength: 1 })).toEqual({
        ok: false,
        error: 'size',
      });
      expect(btoaCalls).toBe(0);
    } finally {
      globalThis.btoa = originalBtoa;
    }

    const encoded = encodeShareImport(recipe());
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) {
      return;
    }
    expect(encodeShareImport(recipe(), { maxJsonLength: encoded.value.jsonLength }).ok).toBe(true);
    expect(encodeShareImport(recipe(), { maxBase64Length: encoded.value.base64Length }).ok).toBe(true);
    expect(encodeShareImport(recipe(), { maxBase64Length: encoded.value.base64Length - 1 })).toEqual({
      ok: false,
      error: 'size',
    });
    expect(encodeShareImport(recipe(), { maxJsonLength: Number.POSITIVE_INFINITY }).ok).toBe(true);
    expect(encodeShareImport(recipe(), { maxBase64Length: -5 }).ok).toBe(true);
  });

  it('rejects bad base64, bad UTF-8, and bad JSON with parse', () => {
    assertCode(`${SHARE_IMPORT_ROUTE}A`, 'parse');
    assertCode(`${SHARE_IMPORT_ROUTE}AAAA`, 'parse');
    assertCode(`${SHARE_IMPORT_ROUTE}_-8`, 'parse');
    assertCode(`${SHARE_IMPORT_ROUTE}${toBase64Url('not json')}`, 'parse');
    assertCode(`${SHARE_IMPORT_ROUTE}${toBase64Url('{kaputt')}`, 'parse');
    const invalidUtf8 = Buffer.from([0xff]).toString('base64url');
    assertCode(`${SHARE_IMPORT_ROUTE}${invalidUtf8}`, 'parse');
  });

  it('rejects unknown keys, wrong types, versions, and id shapes', () => {
    const badSchema = [
      recipe({ extra: 1 }),
      recipe({ v: 2 }),
      recipe({ v: '1' }),
      recipe({ v: true }),
      recipe({ kind: 'plan' }),
      recipe({ kind: undefined }),
      { v: 1, sid: SID, rev: 1, r: 'oats', p: 2 },
      recipe({ rev: 0 }),
      recipe({ rev: 1.5 }),
      recipe({ rev: 10_000 }),
      recipe({ rev: '1' }),
      recipe({ rev: Number.NaN }),
      recipe({ p: 0 }),
      recipe({ p: 9 }),
      recipe({ p: '2' }),
      recipe({ p: Number.NaN }),
      recipe({ items: [] }),
      [],
      null,
      'x',
      5,
    ];
    for (const payload of badSchema) {
      expect(parseShareImport(fragmentOf(payload)).ok).toBe(false);
    }
    assertCode(fragmentOf(recipe({ sid: 'x' })), 'id');
    assertCode(fragmentOf(recipe({ sid: 'sABCDEFGHIJ' })), 'id');
    assertCode(fragmentOf(recipe({ sid: 5 })), 'id');
    assertCode(fragmentOf(recipe({ sid: `s${'a'.repeat(7)}` })), 'id');
    assertCode(fragmentOf(recipe({ sid: `s${'a'.repeat(17)}` })), 'id');
    assertCode(fragmentOf({ v: 1, kind: 'recipe', rev: 1, r: 'oats', p: 2 }), 'id');
    assertCode(fragmentOf({ v: 1, kind: 'recipe', sid: SID, r: 'oats', p: 2 }), 'schema');
    assertCode(fragmentOf(recipe({ r: 'Pho' })), 'id');
    assertCode(fragmentOf(recipe({ r: 'a'.repeat(41) })), 'id');
    assertCode(fragmentOf(recipe({ r: '../x' })), 'id');
    assertCode(fragmentOf(recipe({ r: 7 })), 'id');
    assertCode(fragmentOf(recipe({ r: '' })), 'id');
    assertCode(fragmentOf({ v: 1, kind: 'recipe', sid: SID, rev: 1, p: 2 }), 'id');
    assertCode(fragmentOf({ v: 1, kind: 'recipe', sid: SID, rev: 1, r: 'oats' }), 'schema');
    expect(parseShareImport(fragmentOf(recipe({ sid: `s${'a'.repeat(8)}` }))).ok).toBe(true);
    expect(parseShareImport(fragmentOf(recipe({ sid: `s${'c'.repeat(16)}` }))).ok).toBe(true);
    expect(encodeShareImport(recipe({ extra: 1 }))).toEqual({ ok: false, error: 'schema' });
    expect(encodeShareImport([])).toEqual({ ok: false, error: 'schema' });
  });

  it('rejects reserved keys anywhere and does not pollute Object.prototype', () => {
    const top = fragmentFromJson(
      `{"v":1,"kind":"recipe","sid":"${SID}","rev":1,"r":"oats","p":2,"__proto__":{"polluted":true}}`,
    );
    assertCode(top, 'schema');
    const nested = fragmentFromJson(
      `{"v":1,"kind":"day","sid":"${SID}","rev":1,"date":"2026-12-01","items":[{"s":"lunch","r":"oats","p":2,"constructor":{"prototype":{"x":1}}}]}`,
    );
    assertCode(nested, 'schema');
    assertCode(
      fragmentFromJson(
        `{"v":1,"kind":"recipe","sid":"${SID}","rev":1,"r":"oats","p":2,"prototype":{"x":1}}`,
      ),
      'schema',
    );
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
    expect(Object.hasOwn(Object.prototype, 'x')).toBe(false);
    assertCode(fragmentOf(recipe({ r: '__proto__' })), 'id');
    assertCode(fragmentOf(recipe({ r: 'constructor' })), 'id');
    assertCode(fragmentOf(recipe({ r: 'prototype' })), 'id');
    assertCode(fragmentOf(recipe({ r: 'toString' })), 'id');
    const unknown = parseShareImport(fragmentOf(recipe({ r: 'valueof' })));
    expect(unknown.ok).toBe(true);
    if (!unknown.ok) {
      return;
    }
    expect(resolveShareImport(unknown.value, () => false)).toEqual({ meals: [], skipped: 1 });
  });

  it('rejects unsafe sender names and accepts a clean 40-character name', () => {
    const unsafe = [
      '<img src=x onerror=1>',
      'a&b',
      'a"b',
      'a\nb',
      'a\u202Eb',
      'a\u200Bb',
      'a\uFEFFb',
      'a\u2060b',
      ' x',
      'x ',
      '',
      'x'.repeat(41),
      5,
      null,
    ];
    for (const name of unsafe) {
      const result = parseShareImport(fragmentOf(recipe({ from: name })));
      expect(result).toEqual({ ok: false, error: 'name' });
      expect(JSON.stringify(result).includes('<img')).toBe(false);
    }
    expect(parseShareImport(fragmentOf(recipe({ from: 'naïve 🌱' }))).ok).toBe(true);
    expect(parseShareImport(fragmentOf(recipe({ from: 'x'.repeat(40) }))).ok).toBe(true);
    expect(parseShareImport(fragmentOf(recipe({ from: 'a  b' }))).ok).toBe(false);
  });

  it('normalizes sender names to NFC and still agrees with parse', () => {
    const nfd = 'na\u0069\u0308ve';
    expect(nfd.normalize('NFC')).toBe('naïve');
    expect(cleanShareName(nfd)).toBe('naïve');
    expect(cleanShareName(nfd)).not.toBe(nfd);
    expect(parseShareImport(fragmentOf(recipe({ from: nfd }))).ok).toBe(false);
    expect(cleanShareName('naïve')).toBe('naïve');
    expect(cleanShareName("O'Brien")).toBe("O'Brien");
    const encoded = encodeShareImport(recipe({ from: 'naïve' }));
    expect(encoded.ok).toBe(true);
    if (encoded.ok) {
      const parsed = parseShareImport(encoded.value.fragment);
      expect(parsed.ok).toBe(true);
      if (parsed.ok && parsed.value.kind === 'recipe') {
        expect(parsed.value.from).toBe('naïve');
      }
    }
    expect(cleanShareName('__proto__')).toBe('');
    expect(cleanShareName('constructor')).toBe('');
    expect(cleanShareName('prototype')).toBe('');
  });

  it('keeps apostrophes and diacritics and agrees with cleanShareName', () => {
    const kept = ["O'Brien", 'naïve', 'Kitchen'];
    for (const name of kept) {
      expect(cleanShareName(name)).toBe(name);
      const encoded = encodeShareImport(recipe({ from: name }));
      expect(encoded.ok).toBe(true);
      if (!encoded.ok) {
        continue;
      }
      const parsed = parseShareImport(encoded.value.fragment);
      expect(parsed.ok).toBe(true);
      if (parsed.ok && parsed.value.kind === 'recipe') {
        expect(parsed.value.from).toBe(name);
      }
      expect(JSON.stringify(encoded).includes('label')).toBe(false);
    }
    const changed = [
      'a  b',
      '<img src=x onerror=1>',
      'a"b',
      'a\u202Eb',
      'a\u200Bb',
      'a\uFEFFb',
      'a\u2060b',
      'a\u061Cb',
      'a\u0085b',
      'a\u2028b',
      'a\u2029b',
    ];
    for (const name of changed) {
      expect(cleanShareName(name)).not.toBe(name);
      const parsed = parseShareImport(fragmentOf(recipe({ from: name })));
      expect(parsed.ok).toBe(false);
      expect(JSON.stringify(parsed).includes('<img')).toBe(false);
    }
    const shop = encodeShopImport([{ id: 'oats', name: "O'Brien", st: 'open' }]);
    expect(parseShopImport(shop).ok).toBe(false);
  });

  it('rejects reserved display names as from and drops them in cleanShareName', () => {
    for (const name of ['__proto__', 'constructor', 'prototype']) {
      expect(cleanShareName(name)).toBe('');
      expect(parseShareImport(fragmentOf(recipe({ from: name }))).ok).toBe(false);
      const encoded = encodeShareImport(recipe({ from: name }));
      expect(encoded.ok).toBe(false);
      if (!encoded.ok) {
        expect(encoded.error).toBe('name');
      }
    }
    expect(cleanShareName('constructorX')).toBe('constructorX');
    expect(parseShareImport(fragmentOf(recipe({ from: 'constructorX' }))).ok).toBe(true);
  });

  it('enforces day and week constraints', () => {
    const day = (items: unknown[], date = '2026-12-01', extra: Record<string, unknown> = {}) => ({
      v: 1,
      kind: 'day',
      sid: SID,
      rev: 1,
      date,
      items,
      ...extra,
    });
    expect(parseShareImport(fragmentOf(day([dayItem('lunch')]))).ok).toBe(true);
    assertCode(fragmentOf(day([])), 'count');
    assertCode(fragmentOf(day([dayItem('lunch'), dayItem('lunch')])), 'schema');
    assertCode(fragmentOf(day([dayItem('brunch')])), 'schema');
    assertCode(fragmentOf(day([dayItem('lunch')], '2026-02-30')), 'schema');
    assertCode(fragmentOf(day([dayItem('lunch')], '1999-01-01')), 'schema');
    assertCode(fragmentOf(day([dayItem('lunch', { i: 1 })])), 'schema');
    assertCode(fragmentOf(day([null])), 'schema');
    assertCode(fragmentOf(day([[]])), 'schema');
    assertCode(fragmentOf(day([{ r: 'oats', p: 2 }])), 'schema');
    assertCode(fragmentOf(day([{ s: 'lunch', p: 2 }])), 'id');
    assertCode(fragmentOf(day([{ s: 'lunch', r: 'Pho', p: 2 }])), 'id');
    assertCode(fragmentOf(day([{ s: 'lunch', r: 'oats' }])), 'schema');
    assertCode(fragmentOf(day([{ s: 'lunch', r: 'oats', p: 0 }])), 'schema');
    assertCode(fragmentOf(day([dayItem('lunch')], '2026-12-01', { sid: 'bad' })), 'id');
    assertCode(fragmentOf(day([dayItem('lunch')], '2026-12-01', { from: '<b>' })), 'name');
    assertCode(fragmentOf(day([dayItem('lunch'), dayItem('lunch'), dayItem('lunch'), dayItem('lunch'), dayItem('lunch')])), 'count');
    assertCode(fragmentOf({ v: 1, kind: 'day', sid: SID, rev: 1, items: [dayItem('lunch')] }), 'schema');
    assertCode(fragmentOf({ v: 1, kind: 'day', sid: SID, rev: 1, date: '2026-12-01' }), 'schema');
    assertCode(
      fragmentOf({ v: 1, kind: 'day', sid: SID, rev: 1, date: '2026-12-01', items: { s: 'lunch' } }),
      'schema',
    );
    assertCode(fragmentOf(day([dayItem('lunch')], '2026-12-01', { start: '2026-12-01' })), 'schema');

    const week = (
      items: unknown[],
      days = 5,
      start = '2026-11-30',
      extra: Record<string, unknown> = {},
    ) => ({
      v: 1,
      kind: 'week',
      sid: SID,
      rev: 1,
      start,
      days,
      items,
      ...extra,
    });
    expect(parseShareImport(fragmentOf(week([weekItem(0, 'lunch')]))).ok).toBe(true);
    expect(parseShareImport(fragmentOf(week([weekItem(0, 'breakfast'), weekItem(0, 'dinner')], 3))).ok).toBe(
      true,
    );
    assertCode(fragmentOf(week([weekItem(5, 'lunch')], 5)), 'schema');
    assertCode(fragmentOf(week([weekItem(-1, 'lunch')], 5)), 'schema');
    expect(parseShareImport(fragmentOf(week([weekItem(0, 'lunch')], 2))).ok).toBe(true);
    expect(parseShareImport(fragmentOf(week([weekItem(1, 'dinner')], 2))).ok).toBe(true);
    expect(parseShareImport(fragmentOf(week([weekItem(0, 'lunch')], 7))).ok).toBe(true);
    assertCode(fragmentOf(week([weekItem(0, 'lunch')], 1)), 'schema');
    assertCode(fragmentOf(week([weekItem(0, 'lunch')], 8)), 'schema');
    assertCode(fragmentOf(week([weekItem(0, 'lunch')], 2.5)), 'schema');
    assertCode(
      fragmentOf({
        v: 1,
        kind: 'week',
        sid: SID,
        rev: 1,
        start: '2026-11-30',
        days: '2',
        items: [weekItem(0, 'lunch')],
      }),
      'schema',
    );
    assertCode(fragmentOf(week([weekItem(0, 'lunch'), weekItem(0, 'lunch')], 5)), 'schema');
    assertCode(fragmentOf(week([], 5)), 'count');
    assertCode(fragmentOf(week([{ s: 'lunch', r: 'oats', p: 2 }], 5)), 'schema');
    assertCode(fragmentOf(week([{ i: 0, s: 'lunch', r: 'Pho', p: 2 }], 5)), 'id');
    assertCode(fragmentOf(week([{ i: 0, s: 'brunch', r: 'oats', p: 2 }], 5)), 'schema');
    assertCode(fragmentOf(week([{ i: 0, s: 'lunch', r: 'oats', p: 9 }], 5)), 'schema');
    assertCode(fragmentOf(week([weekItem(0, 'lunch')], 5, '2026-11-30', { sid: 'bad' })), 'id');
    assertCode(fragmentOf(week([weekItem(0, 'lunch')], 5, '2026-11-30', { from: 'a\nb' })), 'name');
    assertCode(fragmentOf(week([null], 5)), 'schema');
    assertCode(fragmentOf(week([weekItem(0, 'lunch', { note: 'x' })], 5)), 'schema');
    assertCode(fragmentOf(week([weekItem(1.5, 'lunch')], 5)), 'schema');
    assertCode(
      fragmentOf({ v: 1, kind: 'week', sid: SID, rev: 1, days: 5, items: [weekItem(0, 'lunch')] }),
      'schema',
    );
    assertCode(
      fragmentOf({ v: 1, kind: 'week', sid: SID, rev: 1, start: '2026-11-30', items: [weekItem(0, 'lunch')] }),
      'schema',
    );
    assertCode(
      fragmentOf({ v: 1, kind: 'week', sid: SID, rev: 1, start: '2026-02-30', days: 5, items: [weekItem(0, 'lunch')] }),
      'schema',
    );
    assertCode(
      fragmentOf({ v: 1, kind: 'week', sid: SID, rev: 1, start: '2026-11-30', days: 5 }),
      'schema',
    );
    assertCode(
      fragmentOf({
        v: 1,
        kind: 'week',
        sid: SID,
        rev: 1,
        start: '2026-11-30',
        days: 5,
        items: 'nope',
      }),
      'schema',
    );
    const tooMany = Array.from({ length: 13 }, () => weekItem(0, 'lunch'));
    assertCode(fragmentOf(week(tooMany, 3)), 'count');
    assertCode(fragmentOf(week([weekItem(0, 'lunch')], 5, '2026-11-30', { date: '2026-11-30' })), 'schema');
  });

  it('encodes a worst-case week under the caps without truncating', () => {
    const items = [];
    for (let index = 0; index < 7; index += 1) {
      for (const slot of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
        items.push({ i: index, s: slot, r: 'a'.repeat(40), p: 8 });
      }
    }
    const worst = {
      v: 1 as const,
      kind: 'week' as const,
      sid: `s${'d'.repeat(16)}`,
      rev: 9999,
      from: '字'.repeat(40),
      start: '2026-11-30',
      days: 7,
      items,
    };
    const encoded = encodeShareImport(worst);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) {
      return;
    }
    expect(encoded.value.jsonLength).toBe(2227);
    expect(encoded.value.base64Length).toBe(3076);
    expect(encoded.value.jsonLength).toBeLessThanOrEqual(SHARE_MAX_JSON_LENGTH);
    expect(encoded.value.base64Length).toBeLessThanOrEqual(SHARE_MAX_BASE64_LENGTH);
    expect(parseShareImport(encoded.value.fragment)).toEqual({ ok: true, value: worst });
  });
});

describe('resolveShareImport', () => {
  it('drops unknown recipe ids, keeps known meals, and sorts by day then slot', () => {
    const known = new Set(['oats', 'pho_beef']);
    const isKnown = (id: string) => known.has(id);

    const recipePayload = parseShareImport(fragmentOf(recipe({ r: 'oats', p: 3 })));
    expect(recipePayload.ok).toBe(true);
    if (!recipePayload.ok || recipePayload.value.kind !== 'recipe') {
      return;
    }
    expect(resolveShareImport(recipePayload.value, isKnown)).toEqual({
      meals: [{ date: null, day: 0, s: 'dinner', r: 'oats', p: 3 }],
      skipped: 0,
    });

    const dayPayload = parseShareImport(
      fragmentOf({
        v: 1,
        kind: 'day',
        sid: SID,
        rev: 1,
        date: '2026-12-01',
        items: [
          { s: 'dinner', r: 'missing_dish', p: 2 },
          { s: 'breakfast', r: 'oats', p: 1 },
        ],
      }),
    );
    expect(dayPayload.ok).toBe(true);
    if (!dayPayload.ok || dayPayload.value.kind !== 'day') {
      return;
    }
    expect(resolveShareImport(dayPayload.value, isKnown)).toEqual({
      meals: [{ date: '2026-12-01', day: 0, s: 'breakfast', r: 'oats', p: 1 }],
      skipped: 1,
    });

    const weekPayload = parseShareImport(
      fragmentOf({
        v: 1,
        kind: 'week',
        sid: SID,
        rev: 1,
        start: '2026-11-30',
        days: 5,
        items: [
          { i: 2, s: 'dinner', r: 'pho_beef', p: 2 },
          { i: 0, s: 'lunch', r: 'unknown_thing', p: 2 },
          { i: 0, s: 'breakfast', r: 'oats', p: 2 },
          { i: 0, s: 'snack', r: 'pho_beef', p: 4 },
        ],
      }),
    );
    expect(weekPayload.ok).toBe(true);
    if (!weekPayload.ok || weekPayload.value.kind !== 'week') {
      return;
    }
    const resolved = resolveShareImport(weekPayload.value, isKnown);
    expect(resolved.skipped).toBe(1);
    expect(resolved.meals.map((meal) => `${meal.date}${meal.s}`)).toEqual([
      '2026-11-30breakfast',
      '2026-11-30snack',
      '2026-12-02dinner',
    ]);
    expect(weekPayload.value.items[0]?.s).toBe('dinner');
  });
});

describe('shareTargetKey and shareContentHash', () => {
  it('builds stable target keys and order-independent content hashes', () => {
    expect(shareTargetKey('recipe', { r: 'oats', p: 2 })).toBe('oats');
    expect(shareTargetKey('day', { date: '2026-12-01', items: [] })).toBe('2026-12-01');
    expect(
      shareTargetKey('week', {
        start: '2026-11-30',
        days: 5,
        items: [],
      }),
    ).toBe('2026-11-30+5');

    const recipeHash = shareContentHash('recipe', { r: 'oats', p: 2 });
    expect(recipeHash).toMatch(/^[0-9a-f]{8}$/);
    expect(shareContentHash('recipe', { r: 'oats', p: 2 })).toBe(recipeHash);
    expect(shareContentHash('recipe', { r: 'pho_beef', p: 2 })).not.toBe(recipeHash);

    const dayItems = [
      { s: 'dinner' as const, r: 'oats', p: 2 },
      { s: 'breakfast' as const, r: 'pho_beef', p: 1 },
    ];
    const dayHash = shareContentHash('day', { date: '2026-12-01', items: dayItems });
    expect(shareContentHash('day', { date: '2026-12-01', items: [...dayItems].reverse() })).toBe(dayHash);
    expect(dayItems.map((item) => item.s)).toEqual(['dinner', 'breakfast']);

    const weekItems = [
      { i: 1, s: 'dinner' as const, r: 'pho_beef', p: 2 },
      { i: 0, s: 'lunch' as const, r: 'oats', p: 1 },
      { i: 0, s: 'breakfast' as const, r: 'oats', p: 2 },
    ];
    const weekHash = shareContentHash('week', { start: '2026-11-30', days: 5, items: weekItems });
    expect(shareContentHash('week', { start: '2026-11-30', days: 5, items: [...weekItems].reverse() })).toBe(
      weekHash,
    );
    expect(shareContentHash('week', { start: '2026-11-30', days: 5, items: weekItems.slice(0, 2) })).not.toBe(
      weekHash,
    );
    expect(weekItems[0]?.i).toBe(1);
  });
});

describe('dates share codec', () => {
  const datesPayload = (
    dates: unknown,
    items: unknown,
    extra: Record<string, unknown> = {},
  ) => ({
    v: 1,
    kind: 'dates',
    sid: SID,
    rev: 1,
    dates,
    items,
    ...extra,
  });

  it('accepts unique sorted ISO dates and rejects unsorted, duplicate, unused, or oversized lists', () => {
    const dates = ['2026-12-01', '2026-12-03'];
    const items = [
      { i: 0, s: 'lunch', r: 'oats', p: 2 },
      { i: 1, s: 'dinner', r: 'pho_beef', p: 2 },
    ];
    const encoded = encodeShareImport(datesPayload(dates, items, { from: 'Kitchen' }));
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) {
      return;
    }
    const parsed = parseShareImport(encoded.value.fragment);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.value.kind === 'dates') {
      expect(parsed.value.dates).toEqual(dates);
      expect(parsed.value).not.toHaveProperty('includePast');
      expect(parsed.value).not.toHaveProperty('fromDate');
    }

    const assertDates = (payload: unknown, code: string) => {
      const result = parseShareImport(fragmentOf(payload));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe(code);
      }
    };
    assertDates(datesPayload(['2026-12-03', '2026-12-01'], items), 'schema');
    assertDates(datesPayload(['2026-12-01', '2026-12-01'], items), 'schema');
    assertDates(datesPayload(['2026-02-30'], [{ i: 0, s: 'lunch', r: 'oats', p: 2 }]), 'schema');
    assertDates(datesPayload(['not-a-date'], [{ i: 0, s: 'lunch', r: 'oats', p: 2 }]), 'schema');
    assertDates(datesPayload([], [{ i: 0, s: 'lunch', r: 'oats', p: 2 }]), 'count');
    assertDates(datesPayload(dates, []), 'count');
    assertDates(datesPayload(dates, [{ i: 0, s: 'lunch', r: 'oats', p: 2 }]), 'schema');
    assertDates(datesPayload(dates, [{ i: 2, s: 'lunch', r: 'oats', p: 2 }]), 'schema');
    const tooMany = Array.from({ length: 13 }, (_, index) => addShareDays('2026-01-01', index));
    assertDates(
      datesPayload(
        tooMany,
        tooMany.map((_, index) => ({ i: index, s: 'lunch', r: 'oats', p: 2 })),
      ),
      'count',
    );
  });

  it('resolves dates meals by list index and refuses oversized payloads without truncating', () => {
    const parsed = parseShareImport(
      fragmentOf(
        datesPayload(
          ['2026-12-01', '2026-12-03'],
          [
            { i: 1, s: 'dinner', r: 'pho_beef', p: 2 },
            { i: 0, s: 'lunch', r: 'oats', p: 1 },
          ],
        ),
      ),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(resolveShareImport(parsed.value, () => true).meals.map((meal) => `${meal.date}${meal.s}`)).toEqual([
      '2026-12-01lunch',
      '2026-12-03dinner',
    ]);
    expect(shareTargetKey('dates', { dates: ['2026-12-01'], items: [] })).toBe('dates');

    const longDates = Array.from({ length: 12 }, (_, index) => addShareDays('2026-01-01', index));
    const longItems = [];
    for (let index = 0; index < longDates.length; index += 1) {
      for (const slot of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
        longItems.push({ i: index, s: slot, r: 'x'.repeat(40), p: 8 });
      }
    }
    const oversized = encodeShareImport(
      datesPayload(longDates, longItems, {
        sid: `s${'d'.repeat(16)}`,
        rev: 9999,
        from: '字'.repeat(40),
      }),
    );
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.error).toBe('size');
    }
  });
});

describe('list share codec', () => {
  const list = {
    v: 1 as const,
    kind: 'list' as const,
    sid: SID,
    rev: 1,
    from: 'Kitchen',
    items: [{ i: 'potato', a: 500, u: 'g' as const }],
  };

  it('round-trips a catalog list and rejects bad lines', () => {
    const encoded = encodeShareImport(list);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) {
      return;
    }
    const parsed = parseShareImport(encoded.value.fragment);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.kind).toBe('list');
    }
    expect(resolveShareImport(list, () => true).meals).toEqual([]);
    assertCode(fragmentOf({ ...list, items: [] }), 'count');
    assertCode(
      fragmentOf({ ...list, items: [{ i: 'potato', a: 500, u: 'tbsp' }] }),
      'schema',
    );
    assertCode(
      fragmentOf({
        ...list,
        items: [
          { i: 'potato', a: 500, u: 'g' },
          { i: 'potato', a: 200, u: 'g' },
        ],
      }),
      'schema',
    );
    assertCode(fragmentOf({ ...list, items: [{ i: 'Potato', a: 1, u: 'g' }] }), 'id');
    assertCode(fragmentOf({ ...list, items: [{ i: 'potato', a: 1.25, u: 'g' }] }), 'schema');
    assertCode(fragmentOf({ ...list, items: [{ i: 'potato', a: 0, u: 'g' }] }), 'schema');
    assertCode(
      fragmentOf({ ...list, items: [{ i: 'potato', a: 100_000.1, u: 'g' }] }),
      'schema',
    );
    assertCode(
      fragmentOf({
        ...list,
        items: Array.from({ length: 41 }, (_, index) => ({
          i: `food${index}`,
          a: 1,
          u: 'g',
        })),
      }),
      'count',
    );
    assertCode(
      fragmentOf({
        ...list,
        items: [{ i: 'potato', a: 500, u: 'g', n: 'Kartoffel' }],
      }),
      'schema',
    );
  });
});

describe('payload type guard', () => {
  it('narrows a parsed payload', () => {
    const parsed = parseShareImport(fragmentOf(recipe()));
    const value: SharePayload | null = parsed.ok ? parsed.value : null;
    expect(value?.kind).toBe('recipe');
  });
});
