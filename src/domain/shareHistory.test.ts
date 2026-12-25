import { describe, expect, it } from '@rstest/core';
import { shareContentHash, shareTargetKey } from './parseShareImport.ts';
import {
  SHARE_HISTORY_MAX_ENTRIES,
  SHARE_HISTORY_MAX_LABELS,
  SHARE_HISTORY_MAX_RX,
  emptyShareHistory,
  entryStatus,
  findShareEntry,
  newShareSid,
  recordShare,
  rxKnown,
  rxRecord,
  sanitizeStore,
  shareHistoryFor,
  type ShareRandomFill,
} from './shareHistory.ts';

const WEEK = {
  start: '2026-11-30',
  days: 5,
  items: [{ i: 0, s: 'lunch' as const, r: 'oats', p: 2 }],
};

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.getOwnPropertyNames(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

function fillFrom(seed: number): ShareRandomFill {
  return (bytes) => {
    bytes.fill(seed);
  };
}

describe('share history', () => {
  it('keeps sid and increments rev for the same target and label, and mints a new sid for another recipient', () => {
    const tk = shareTargetKey('week', WEEK);
    const h1 = shareContentHash('week', WEEK);
    const h2 = shareContentHash('week', {
      ...WEEK,
      items: [{ i: 0, s: 'lunch', r: 'bread', p: 2 }],
    });
    expect(tk).toBe('2026-11-30+5');
    expect(h1).not.toBe(h2);

    const input = deepFreeze(emptyShareHistory());
    const info = deepFreeze({
      kind: 'week' as const,
      tk,
      label: ' Person A ',
      from: 'Person X',
      h: h1,
      now: 1000,
    });
    const beforeInput = structuredClone(input);
    const beforeInfo = structuredClone(info);

    let result = recordShare(input, info, fillFrom(0));
    expect(input).toEqual(beforeInput);
    expect(info).toEqual(beforeInfo);
    expect(result.entry).toMatchObject({
      rev: 1,
      label: 'Person A',
      from: 'Person X',
      sid: 'saaaaaaaaaa',
      h: h1,
      at: 1000,
    });
    expect(result.store.hist).toHaveLength(1);
    expect(result.store).not.toBe(input);

    const stored = result.store;
    const storedSnapshot = structuredClone(stored);
    result = recordShare(
      stored,
      {
        kind: 'week',
        tk,
        label: 'Person A',
        from: 'Person Y',
        h: h2,
        now: 2000,
      },
      fillFrom(1),
    );
    expect(stored).toEqual(storedSnapshot);
    expect(result.entry?.rev).toBe(2);
    expect(result.entry?.sid).toBe('saaaaaaaaaa');
    expect(result.entry?.from).toBe('Person Y');
    expect(result.store.from).toBe('Person Y');

    result = recordShare(
      result.store,
      {
        kind: 'week',
        tk,
        label: 'Person B',
        from: 'Person Y',
        h: h2,
        now: 3000,
      },
      fillFrom(2),
    );
    expect(result.entry?.sid).toBe('scccccccccc');
    expect(result.entry?.sid).not.toBe(result.store.hist[1]?.sid);
    expect(result.store.hist).toHaveLength(2);
    expect(shareHistoryFor(result.store, 'week', tk)[0]?.label).toBe('Person B');
    expect(entryStatus(findShareEntry(result.store, 'week', tk, 'Person A'), h1)).toBe(
      'changed',
    );
    expect(entryStatus(findShareEntry(result.store, 'week', tk, 'Person A'), h2)).toBe(
      'same',
    );
    expect(result.store.labels).toEqual(['Person B', 'Person A']);
    expect(findShareEntry(result.store, 'week', tk, 'Person A')?.from).toBe('Person Y');
  });

  it('caps rev at 9999 and keeps the same sid', () => {
    const seeded = sanitizeStore({
      from: 'Person X',
      labels: ['Person A'],
      hist: [
        {
          sid: 'sabcdefghij',
          rev: 9999,
          kind: 'recipe',
          tk: 'oats',
          label: 'Person A',
          at: 10,
          h: 'abcd1234',
          from: 'Person X',
        },
      ],
      rx: [],
    });
    const result = recordShare(
      seeded,
      {
        kind: 'recipe',
        tk: 'oats',
        label: 'Person A',
        from: 'Person X',
        h: 'abcd1234',
        now: 11,
      },
      fillFrom(3),
    );
    expect(result.entry).toMatchObject({ sid: 'sabcdefghij', rev: 9999 });
  });

  it('keeps the stored sender name when from is omitted or sanitizes to empty', () => {
    const seeded = recordShare(
      emptyShareHistory(),
      {
        kind: 'recipe',
        tk: 'oats',
        label: 'Person A',
        from: 'Person X',
        h: 'ab',
        now: 1,
      },
      fillFrom(0),
    ).store;
    const seededSnapshot = structuredClone(seeded);

    const omitted = recordShare(
      seeded,
      {
        kind: 'recipe',
        tk: 'oats',
        label: 'Person A',
        from: undefined,
        h: 'cd',
        now: 2,
      },
      fillFrom(1),
    );
    expect(seeded).toEqual(seededSnapshot);
    expect(omitted.entry?.rev).toBe(2);
    expect(omitted.entry?.from).toBe('Person X');
    expect(omitted.store.from).toBe('Person X');

    const blank = recordShare(
      seeded,
      {
        kind: 'recipe',
        tk: 'oats',
        label: 'Person B',
        from: '<>&"',
        h: 'ab',
        now: 3,
      },
      fillFrom(2),
    );
    expect(seeded).toEqual(seededSnapshot);
    expect(blank.entry?.label).toBe('Person B');
    expect(blank.entry?.from).toBe('Person X');
    expect(blank.store.from).toBe('Person X');
  });

  it('does not record an uncleanable label and leaves the previous store unchanged', () => {
    const base = emptyShareHistory();
    const result = recordShare(base, {
      kind: 'recipe',
      tk: 'oats',
      label: '<<<>>>',
      from: 'Person X',
      h: 'ab',
      now: 1,
    });
    expect(result.entry).toBeNull();
    expect(result.store).toEqual(emptyShareHistory());
    expect(base.hist).toHaveLength(0);
  });

  it('rejects a non-object info payload without throwing', () => {
    expect(recordShare(emptyShareHistory(), null).entry).toBeNull();
    expect(recordShare(emptyShareHistory(), 'nope').entry).toBeNull();
    expect(
      recordShare(emptyShareHistory(), {
        kind: 'recipe',
        tk: '__proto__',
        label: 'Person A',
        h: 'ab',
        now: 1,
      }).entry,
    ).toBeNull();
  });

  it('sanitizes tampered stores, applies caps, and never throws', () => {
    const evil = {
      from: '<script>',
      labels: ['<x>', 5, 'ok', 'ok', 'constructor'],
      hist: [
        { sid: 'bad', rev: 1 },
        { sid: 'sabcdefghij', rev: 99999, kind: 'week' },
        {
          sid: 'sabcdefghij',
          rev: 1,
          kind: 'week',
          tk: '__proto__!',
          label: 'a',
          at: 1,
          h: 'zz',
        },
        null,
        7,
      ],
      rx: [
        { sid: 'x', rev: 1 },
        { sid: 'sabcdefghij', rev: 2 },
        { sid: 'sabcdefghij', rev: 9 },
      ],
    };
    const sanitized = sanitizeStore(evil);
    expect(sanitizeStore({ from: "Person's" }).from).toBe("Person's");
    expect(sanitized.from).toBe('script');
    expect(sanitized.labels).toEqual(['x', 'ok']);
    expect(sanitized.hist).toHaveLength(0);
    expect(sanitized.rx).toEqual([{ sid: 'sabcdefghij', rev: 2 }]);
    expect(JSON.stringify(sanitized).includes('<')).toBe(false);
    expect(JSON.stringify(sanitized).includes('>')).toBe(false);

    for (const junk of [null, undefined, 'x', 5, [], { hist: 'x' }, '{broken']) {
      expect(sanitizeStore(junk).hist).toEqual([]);
    }
    expect(sanitizeStore('x'.repeat(70_000)).hist).toEqual([]);

    const reservedEntry = JSON.parse(
      '{"__proto__":{"admin":true},"sid":"sabcdefghij","rev":1,"kind":"recipe","tk":"oats","label":"Person A","at":1,"h":"ab","from":"Person X"}',
    ) as unknown;
    expect(sanitizeStore({ hist: [reservedEntry] }).hist).toEqual([]);

    const polluted = JSON.parse(
      '{"__proto__":{"admin":true},"from":"Person A","labels":["Person B"],"hist":[],"rx":[]}',
    ) as unknown;
    const safe = sanitizeStore(polluted);
    expect(safe.from).toBe('Person A');
    expect(safe.labels).toEqual(['Person B']);
    expect(Object.hasOwn(safe, '__proto__')).toBe(false);
    expect(
      (Object.prototype as { admin?: boolean }).admin,
    ).toBeUndefined();

    const many = {
      hist: Array.from({ length: 500 }, (_, index) => ({
        sid: `s${String(index).padStart(9, '0')}`,
        rev: 1,
        kind: 'recipe',
        tk: `r${index}`,
        label: 'Person A',
        at: index + 1,
        h: 'ab',
      })),
      rx: Array.from({ length: 500 }, (_, index) => ({
        sid: `s${String(index).padStart(9, '0')}`,
        rev: 1,
      })),
      labels: Array.from({ length: 40 }, (_, index) => `L${index}`),
    };
    const capped = sanitizeStore(many);
    expect(capped.hist.length).toBeLessThanOrEqual(SHARE_HISTORY_MAX_ENTRIES);
    expect(capped.hist).toHaveLength(SHARE_HISTORY_MAX_ENTRIES);
    expect(capped.rx).toHaveLength(SHARE_HISTORY_MAX_RX);
    expect(capped.labels).toHaveLength(SHARE_HISTORY_MAX_LABELS);
    expect(sanitizeStore(capped)).toEqual(capped);
  });

  it('replaces the receive log by sid and caps it', () => {
    const frozen = deepFreeze(emptyShareHistory());
    let store = rxRecord(frozen, 'sabcdefghij', 1);
    expect(frozen.rx).toHaveLength(0);
    store = rxRecord(store, 'sabcdefghij', 4);
    store = rxRecord(store, 'sbbbbbbbbb', 2);
    expect(rxKnown(store, 'sabcdefghij')).toBe(4);
    expect(store.rx.filter((entry) => entry.sid === 'sabcdefghij')).toHaveLength(1);
    expect(store.rx[0]).toEqual({ sid: 'sbbbbbbbbb', rev: 2 });
    expect(rxKnown(store, 'missing')).toBe(0);
    expect(rxKnown(store, '<bad>')).toBe(0);
    expect(rxRecord(store, 'nope', 1).rx).toHaveLength(2);
    expect(rxRecord(store, 'sabcdefghij', 0).rx).toEqual(store.rx);

    let capped = emptyShareHistory();
    for (let index = 0; index < SHARE_HISTORY_MAX_RX + 1; index += 1) {
      capped = rxRecord(capped, `s${String(index).padStart(9, '0')}`, 1);
    }
    expect(capped.rx).toHaveLength(SHARE_HISTORY_MAX_RX);
    expect(rxKnown(capped, 's000000000')).toBe(0);
    expect(rxKnown(capped, `s${String(SHARE_HISTORY_MAX_RX).padStart(9, '0')}`)).toBe(1);
  });

  it('rotates labels and drops history past the cap without mutating inputs', () => {
    let store = emptyShareHistory();
    for (let index = 0; index < SHARE_HISTORY_MAX_ENTRIES + 1; index += 1) {
      const result = recordShare(
        store,
        {
          kind: 'recipe',
          tk: `r${index}`,
          label: 'Person A',
          from: 'Person X',
          h: 'ab',
          now: index + 1,
        },
        fillFrom(index % 36),
      );
      expect(result.entry).not.toBeNull();
      store = result.store;
    }
    expect(store.hist).toHaveLength(SHARE_HISTORY_MAX_ENTRIES);
    expect(store.hist.some((entry) => entry.tk === 'r0')).toBe(false);
    expect(store.hist[0]?.tk).toBe(`r${SHARE_HISTORY_MAX_ENTRIES}`);
    expect(store.labels).toEqual(['Person A']);

    for (let index = 0; index < SHARE_HISTORY_MAX_LABELS + 1; index += 1) {
      const result = recordShare(store, {
        kind: 'day',
        tk: '2026-12-01',
        label: `Person ${String.fromCharCode(67 + index)}`,
        from: 'Person X',
        h: 'cd',
        now: 5000 + index,
      });
      store = result.store;
    }
    expect(store.labels).toHaveLength(SHARE_HISTORY_MAX_LABELS);
    expect(store.labels[0]).toBe('Person K');
    expect(store.labels.includes('Person A')).toBe(false);
  });

  it('mints share ids with crypto.getRandomValues and skips biased bytes', () => {
    const sid = newShareSid();
    expect(sid).toMatch(/^s[a-z0-9]{10}$/);
    const biased: ShareRandomFill = (bytes) => {
      bytes.fill(255);
      const first = bytes[0];
      if (first !== undefined) {
        bytes[0] = 0;
      }
    };
    expect(newShareSid(biased)).toBe('saaaaaaaaaa');
    expect(() =>
      newShareSid(() => {
        throw new Error('share.sid.unavailable');
      }),
    ).toThrow('share.sid.unavailable');
  });

  it('reports changed when the entry or hash is missing', () => {
    expect(entryStatus(null, 'ab')).toBe('changed');
    expect(entryStatus(undefined, 'ab')).toBe('changed');
    expect(
      entryStatus(
        {
          sid: 'sabcdefghij',
          rev: 1,
          kind: 'recipe',
          tk: 'oats',
          label: 'Person A',
          at: 1,
          h: 'ab',
          from: '',
        },
        12,
      ),
    ).toBe('changed');
    expect(shareHistoryFor(emptyShareHistory(), 'nope', 'oats')).toEqual([]);
    expect(findShareEntry(emptyShareHistory(), 'recipe', 'oats', '   ')).toBeNull();
  });

  it('keeps an apostrophe and diacritics and still strips markup and bidi', () => {
    const saved = recordShare(emptyShareHistory(), {
      kind: 'recipe',
      tk: 'oats',
      label: "O'Brien",
      from: 'naïve',
      h: 'ab',
      now: 10,
    });
    expect(saved.entry?.label).toBe("O'Brien");
    expect(saved.entry?.from).toBe('naïve');
    expect(sanitizeStore(saved.store).from).toBe('naïve');

    const stripped = recordShare(emptyShareHistory(), {
      kind: 'recipe',
      tk: 'oats',
      label: '<img src=x>',
      from: 'a\u202Eb\u200Bc',
      h: 'ab',
      now: 11,
    });
    expect(stripped.entry?.label).toBe('img src=x');
    expect(stripped.entry?.from).toBe('a b c');
    expect(JSON.stringify(stripped).includes('<img')).toBe(false);
  });

  it('stores a cleaned sender name, kind, and recipe ids on a lines write', () => {
    const store = rxRecord(
      emptyShareHistory(),
      'sabcdefghij',
      1,
      [{ food: 'rice', unit: 'g', amount: 10 }],
      {
        from: 'Ada <b>',
        kind: 'recipe',
        recipes: ['lentil_curry', '../x', 'lentil_curry', 'constructor'],
      },
    );
    expect(store.rx[0]).toEqual({
      sid: 'sabcdefghij',
      rev: 1,
      lines: [{ food: 'rice', unit: 'g', amount: 10 }],
      from: 'Ada b',
      kind: 'recipe',
      recipes: ['lentil_curry'],
    });
    const kept = rxRecord(store, 'sabcdefghij', 2, [
      { food: 'rice', unit: 'g', amount: 20 },
    ]);
    expect(kept.rx[0]?.from).toBe('Ada b');
    expect(kept.rx[0]?.kind).toBe('recipe');
    expect(kept.rx[0]?.recipes).toEqual(['lentil_curry']);
    const cleared = rxRecord(
      store,
      'sabcdefghij',
      3,
      [{ food: 'rice', unit: 'g', amount: 5 }],
      { from: `${'javascript'}:alert(1)`, kind: 'nope', recipes: ['not an id'] },
    );
    expect(cleared.rx[0]?.from).toBeUndefined();
    expect(cleared.rx[0]?.kind).toBeUndefined();
    expect(cleared.rx[0]?.recipes).toBeUndefined();
    expect(rxRecord(store, 'sabcdefghij', 4).rx[0]).toEqual({
      sid: 'sabcdefghij',
      rev: 4,
    });
    expect(sanitizeStore(store).rx[0]?.from).toBe('Ada b');
  });
});
