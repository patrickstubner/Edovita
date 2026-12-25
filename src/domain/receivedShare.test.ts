import { describe, expect, it } from '@rstest/core';
import {
  SHARE_IMPORT_ROUTE,
  encodeShareImport,
  type SharePayload,
} from './index.ts';
import {
  RECEIVED_MAX,
  acceptReceived,
  emptyReceivedDocument,
  receivedPayloadUsable,
  dropReceivedDay,
  removeReceived,
  sanitizeReceivedDocument,
  screenForReceivedKind,
} from './receivedShare.ts';

const NOW = 1_700_000_000_000;

function tokenOf(payload: SharePayload): string {
  const encoded = encodeShareImport(payload);
  if (!encoded.ok) {
    throw new Error(encoded.error);
  }
  return encoded.value.fragment.slice(SHARE_IMPORT_ROUTE.length);
}

function recipe(sid: string, rev: number, from?: string, id = 'oven_salmon'): SharePayload {
  return {
    v: 1,
    kind: 'recipe',
    sid,
    rev,
    ...(from ? { from } : {}),
    r: id,
    p: 2,
  };
}

describe('received shares', () => {
  it('routes recipe, day, week, and the later list and dates kinds', () => {
    expect(screenForReceivedKind('recipe')).toBe('rezepte');
    expect(screenForReceivedKind('day')).toBe('plan');
    expect(screenForReceivedKind('week')).toBe('plan');
    expect(screenForReceivedKind('dates')).toBe('plan');
    expect(screenForReceivedKind('list')).toBe('einkauf');
    expect(screenForReceivedKind('constructor')).toBeNull();
    expect(screenForReceivedKind('__proto__')).toBeNull();
  });

  it('rejects an unknown recipe and keeps a known day', () => {
    const known = (id: string) => id === 'oven_salmon';
    expect(receivedPayloadUsable(recipe('sreceive01', 1, 'Kitchen'), known)).toBe(true);
    expect(receivedPayloadUsable(recipe('sreceive01', 1, 'Kitchen', 'not_a_recipe'), known)).toBe(
      false,
    );
    const day: SharePayload = {
      v: 1,
      kind: 'day',
      sid: 'sdayrecv01',
      rev: 1,
      date: '2026-12-01',
      items: [{ s: 'dinner', r: 'missing_meal', p: 2 }],
    };
    expect(receivedPayloadUsable(day, known)).toBe(false);
    const list: SharePayload = {
      v: 1,
      kind: 'list',
      sid: 'slistrecv1',
      rev: 1,
      items: [{ i: 'potato', a: 500, u: 'g' }],
    };
    expect(receivedPayloadUsable(list, known, (id) => id === 'potato')).toBe(true);
    expect(receivedPayloadUsable(list, known, (id) => id === 'milk')).toBe(false);
  });

  it('stores a valid link, replaces a newer revision, and ignores an older one', () => {
    const first = acceptReceived(
      emptyReceivedDocument(),
      tokenOf(recipe('sreceive01', 1, 'Kitchen')),
      NOW,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(first.status).toBe('new');
    expect(first.document.landingSid).toBe('sreceive01');
    expect(first.document.entries).toHaveLength(1);
    expect(first.document.entries[0]?.value.rev).toBe(1);
    expect(first.document.entries[0]?.value.from).toBe('Kitchen');

    const same = acceptReceived(
      first.document,
      tokenOf(recipe('sreceive01', 1, 'Other')),
      NOW + 10,
    );
    expect(same.ok).toBe(true);
    if (!same.ok) {
      return;
    }
    expect(same.status).toBe('same');
    expect(same.document.entries[0]?.value.from).toBe('Kitchen');
    expect(same.document.entries[0]?.token).toBe(first.document.entries[0]?.token);

    const second = acceptReceived(first.document, tokenOf(recipe('sreceive02', 2, 'A')), NOW + 5);
    expect(second.ok).toBe(true);
    if (!second.ok) {
      return;
    }
    const ignored = acceptReceived(
      second.document,
      tokenOf(recipe('sreceive02', 1, 'B')),
      NOW + 20,
    );
    expect(ignored.ok).toBe(true);
    if (!ignored.ok) {
      return;
    }
    expect(ignored.status).toBe('older');
    expect(ignored.document.entries.find((entry) => entry.sid === 'sreceive02')?.value.rev).toBe(2);
    expect(ignored.document.entries.find((entry) => entry.sid === 'sreceive02')?.value.from).toBe(
      'A',
    );
    expect(ignored.document.entries.find((entry) => entry.sid === 'sreceive02')?.token).toBe(
      second.document.entries.find((entry) => entry.sid === 'sreceive02')?.token,
    );

    const updated = acceptReceived(
      first.document,
      tokenOf(recipe('sreceive01', 2, "O'Brien")),
      NOW + 30,
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) {
      return;
    }
    expect(updated.status).toBe('updated');
    expect(updated.document.entries).toHaveLength(1);
    expect(updated.document.entries[0]?.value.rev).toBe(2);
    expect(updated.document.entries[0]?.value.from).toBe("O'Brien");
    expect(updated.document.landingSid).toBe('sreceive01');
    expect(first.document.entries[0]?.value.rev).toBe(1);
  });

  it('caps the list at 30 and drops a landing sid that did not survive', () => {
    let doc = emptyReceivedDocument();
    for (let i = 0; i < RECEIVED_MAX + 1; i += 1) {
      const sid = `s${i.toString(36).padStart(8, '0')}`;
      const next = acceptReceived(doc, tokenOf(recipe(sid, 1)), NOW + i);
      expect(next.ok).toBe(true);
      if (!next.ok) {
        return;
      }
      doc = next.document;
    }
    expect(doc.entries).toHaveLength(RECEIVED_MAX);
    expect(doc.entries[0]?.sid).toBe(`s${RECEIVED_MAX.toString(36).padStart(8, '0')}`);
    expect(doc.entries.some((entry) => entry.sid === 's00000000')).toBe(false);
    expect(doc.landingSid).toBe(doc.entries[0]?.sid);
  });

  it('re-validates on load and drops tampered, forbidden, and mismatched rows', () => {
    const good = tokenOf(recipe('sreceive01', 1, 'Kitchen'));
    const loaded = sanitizeReceivedDocument({
      entries: [
        { sid: 'sreceive01', at: NOW, token: good },
        { sid: 'sreceive01', at: NOW + 1, token: good },
        { sid: '__proto__', at: NOW, token: good },
        { sid: 'sreceive02', at: NOW, token: '%%%' },
        { sid: 'sreceive02', at: -1, token: good },
        { sid: 'sreceive02', at: NOW, token: good },
        { sid: 'sbadkey01', at: NOW, token: good, constructor: 'x' },
        { sid: 'sreceive03', at: Number.POSITIVE_INFINITY, token: good },
      ],
      landingSid: 'sreceive02',
    });
    expect(loaded.entries.map((entry) => entry.sid)).toEqual(['sreceive01']);
    expect(loaded.entries[0]?.value.from).toBe('Kitchen');
    expect(loaded.landingSid).toBeNull();

    const poisoned = JSON.parse(
      `{"entries":[{"sid":"sreceive01","at":${NOW},"token":${JSON.stringify(good)}}],"__proto__":{"polluted":true}}`,
    ) as unknown;
    expect(sanitizeReceivedDocument(poisoned)).toEqual(emptyReceivedDocument());
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it('rejects an oversized token, a bad clock, and HTML in a stored name', () => {
    expect(acceptReceived(emptyReceivedDocument(), 'A'.repeat(4001), NOW)).toEqual({ ok: false });
    expect(acceptReceived(emptyReceivedDocument(), tokenOf(recipe('sreceive01', 1)), Number.NaN)).toEqual({
      ok: false,
    });
    const hostile = JSON.stringify({
      v: 1,
      kind: 'recipe',
      sid: 'sreceive01',
      rev: 1,
      from: '<script>',
      r: 'oven_salmon',
      p: 2,
    });
    const token = Buffer.from(hostile, 'utf8').toString('base64url');
    expect(acceptReceived(emptyReceivedDocument(), token, NOW)).toEqual({ ok: false });
    expect(
      sanitizeReceivedDocument({
        entries: [{ sid: 'sreceive01', at: NOW, token }],
        landingSid: 'sreceive01',
      }),
    ).toEqual(emptyReceivedDocument());
  });

  it('drops one stored share and leaves the others', () => {
    const first = acceptReceived(emptyReceivedDocument(), tokenOf(recipe('sreceive01', 1)), NOW);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const second = acceptReceived(first.document, tokenOf(recipe('sreceive02', 1, 'Ada')), NOW + 1);
    expect(second.ok).toBe(true);
    if (!second.ok) {
      return;
    }
    const next = removeReceived(second.document, 'sreceive01');
    expect(next.entries.map((entry) => entry.sid)).toEqual(['sreceive02']);
  });

  it('drops one day from a week share and keeps the other days', () => {
    const week: SharePayload = {
      v: 1,
      kind: 'week',
      sid: 'sweekdrop1',
      rev: 1,
      from: 'Kitchen',
      start: '2026-12-25',
      days: 7,
      items: [
        { i: 0, s: 'dinner', r: 'oven_salmon', p: 2 },
        { i: 1, s: 'lunch', r: 'pho', p: 2 },
      ],
    };
    const stored = acceptReceived(emptyReceivedDocument(), tokenOf(week), NOW);
    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }
    const next = dropReceivedDay(stored.document, 'sweekdrop1', '2026-12-25');
    expect(next.entries).toHaveLength(1);
    const value = next.entries[0]?.value;
    expect(value?.kind).toBe('week');
    if (value?.kind === 'week') {
      expect(value.items).toEqual([{ i: 1, s: 'lunch', r: 'pho', p: 2 }]);
    }
    const gone = dropReceivedDay(next, 'sweekdrop1', '2026-12-26');
    expect(gone.entries).toEqual([]);
  });

  it('drops one day from a dates share and reindexes the remaining meals', () => {
    const datesShare: SharePayload = {
      v: 1,
      kind: 'dates',
      sid: 'sdatesdrop1',
      rev: 1,
      from: 'Kitchen',
      dates: ['2026-12-25', '2026-12-27', '2026-12-29'],
      items: [
        { i: 0, s: 'dinner', r: 'oven_salmon', p: 2 },
        { i: 1, s: 'lunch', r: 'pho', p: 2 },
        { i: 2, s: 'breakfast', r: 'oats', p: 1 },
      ],
    };
    const stored = acceptReceived(emptyReceivedDocument(), tokenOf(datesShare), NOW);
    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }
    const next = dropReceivedDay(stored.document, 'sdatesdrop1', '2026-12-27');
    expect(next.entries).toHaveLength(1);
    const value = next.entries[0]?.value;
    expect(value?.kind).toBe('dates');
    if (value?.kind === 'dates') {
      expect(value.dates).toEqual(['2026-12-25', '2026-12-29']);
      expect(value.items).toEqual([
        { i: 0, s: 'dinner', r: 'oven_salmon', p: 2 },
        { i: 1, s: 'breakfast', r: 'oats', p: 1 },
      ]);
    }
    const gone = dropReceivedDay(
      dropReceivedDay(next, 'sdatesdrop1', '2026-12-25'),
      'sdatesdrop1',
      '2026-12-29',
    );
    expect(gone.entries).toEqual([]);
  });
});
