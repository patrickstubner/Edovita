// Run: node --test tests/share-core.test.mjs   (from the prototype/ folder; Node >= 20)
// The browser scripts are plain IIFEs that attach to the global object, so they are imported for their side effect.
import test from 'node:test';
import assert from 'node:assert/strict';

await import('../data/share-data.js');
await import('../share-core.js');
const S = globalThis.EdoShare, D = globalThis.EdoShareData;
const known = (id) => Object.prototype.hasOwnProperty.call(D.RECIPE_ING, id);
const frag = (obj) => S.ROUTE + S.toB64Url(JSON.stringify(obj));
const base = { v: 1, kind: 'recipe', sid: 'sabcdefghij', rev: 1, r: 'pho_beef', p: 2 };
const firstId = Object.keys(D.RECIPE_ING)[0];
const recipe = (over) => Object.assign({}, base, { r: firstId }, over || {});

test('round trip for recipe, day and week', () => {
  const day = { v: 1, kind: 'day', sid: 'sabcdefghij', rev: 2, from: 'Person X', date: '2026-12-01', items: [{ s: 'breakfast', r: firstId, p: 2 }, { s: 'dinner', r: firstId, p: 4 }] };
  const week = { v: 1, kind: 'week', sid: 'sabcdefghij', rev: 1, start: '2026-11-30', days: 5, items: [{ i: 0, s: 'lunch', r: firstId, p: 2 }, { i: 4, s: 'dinner', r: firstId, p: 3 }] };
  for (const p of [recipe(), day, week]) {
    const enc = S.encode(p);
    assert.equal(enc.ok, true);
    assert.equal(S.parse(enc.fragment).ok, true);
    assert.deepEqual(S.parse(enc.fragment).value, p);
  }
});

test('fragment format is strict', () => {
  for (const f of ['', undefined, null, '#/geteilt', '#/geteilt#import=', '#/geteilt#import=ab cd', '#/geteilt#import=ab+cd', '#/geteilt#import=ab/cd=', '#/other#import=abcd', 'x#/geteilt#import=abcd', '#/geteilt#import=abcd&x=1'])
    assert.equal(S.parse(f).ok, false, String(f));
  assert.equal(S.parse('#/geteilt#import=%%%').err, 'format');
});

test('size limits are enforced before decoding', () => {
  assert.equal(S.parse(S.ROUTE + 'A'.repeat(S.MAX_B64 + 1)).err, 'size');
  const big = { v: 1, kind: 'week', sid: 'sabcdefghij', rev: 1, start: '2026-11-30', days: 7, items: [], pad: 'x'.repeat(S.MAX_JSON) };
  assert.equal(S.parse(frag(big)).ok, false);
});

test('rejects bad JSON, bad UTF-8 and bad base64', () => {
  assert.equal(S.parse(S.ROUTE + 'AAAA').ok, false);
  assert.equal(S.parse(S.ROUTE + 'A').ok, false);
  assert.equal(S.parse(S.ROUTE + S.toB64Url('not json')).err, 'parse');
  assert.equal(S.parse(S.ROUTE + '_-8').ok, false); // invalid UTF-8 bytes
});

test('schema: unknown keys, wrong types, versions', () => {
  const bad = [
    recipe({ extra: 1 }), recipe({ v: 2 }), recipe({ v: '1' }), recipe({ kind: 'plan' }), recipe({ kind: undefined }),
    recipe({ sid: 'x' }), recipe({ sid: 'sABCDEFGHIJ' }), recipe({ sid: 5 }), recipe({ rev: 0 }), recipe({ rev: 1.5 }), recipe({ rev: 1e9 }), recipe({ rev: '1' }),
    recipe({ p: 0 }), recipe({ p: 9 }), recipe({ p: '2' }), recipe({ p: NaN }), recipe({ r: 'Pho' }), recipe({ r: 'a'.repeat(41) }), recipe({ r: '../x' }), recipe({ r: 7 }),
    recipe({ items: [] }), [], null, 'x', 5
  ];
  for (const b of bad) assert.equal(S.parse(frag(b)).ok, false, JSON.stringify(b));
});

test('prototype pollution keys are rejected and nothing is polluted', () => {
  const raw = S.ROUTE + S.toB64Url('{"v":1,"kind":"recipe","sid":"sabcdefghij","rev":1,"r":"' + firstId + '","p":2,"__proto__":{"polluted":true}}');
  assert.equal(S.parse(raw).ok, false);
  const raw2 = S.ROUTE + S.toB64Url('{"v":1,"kind":"day","sid":"sabcdefghij","rev":1,"date":"2026-12-01","items":[{"s":"lunch","r":"' + firstId + '","p":2,"constructor":{"prototype":{"x":1}}}]}');
  assert.equal(S.parse(raw2).ok, false);
  assert.equal({}.polluted, undefined);
  assert.equal(S.parse(frag(recipe({ r: '__proto__' }))).ok, false);
  assert.equal(S.parse(frag(recipe({ r: 'constructor' }))).ok, false);
  assert.equal(S.parse(frag(recipe({ r: 'toString' }))).ok, false); // not matching the id pattern (upper case)
  assert.equal(S.resolve(S.parse(frag(recipe({ r: 'valueof' }))).value, known).skipped, 1); // valid syntax, unknown id: dropped
});

test('sender name: HTML, quotes, controls, bidi, zero width, length', () => {
  for (const n of ['<img src=x onerror=1>', 'a&b', 'a"b', "a'b", 'a\nb', 'a\u202Eb', 'a\u200Bb', ' x', 'x ', '', 'x'.repeat(41), 5, null])
    assert.equal(S.parse(frag(recipe({ from: n }))).ok, false, JSON.stringify(n));
  assert.equal(S.parse(frag(recipe({ from: 'naïve 🌱' }))).ok, true);
  assert.equal(S.parse(frag(recipe({ from: 'x'.repeat(40) }))).ok, true);
  assert.equal(S.cleanName('  <b>Name</b>\u202E  \n x '), 'b Name /b x');
  assert.equal(S.cleanName('x'.repeat(100)).length, 40);
});

test('day and week constraints', () => {
  const it = (s, i) => Object.assign({ s, r: firstId, p: 2 }, i === undefined ? {} : { i });
  const day = (items, date) => ({ v: 1, kind: 'day', sid: 'sabcdefghij', rev: 1, date: date || '2026-12-01', items });
  assert.equal(S.parse(frag(day([it('lunch')]))).ok, true);
  assert.equal(S.parse(frag(day([]))).err, 'count');
  assert.equal(S.parse(frag(day([it('lunch'), it('lunch')]))).ok, false); // duplicate slot
  assert.equal(S.parse(frag(day([it('brunch')]))).ok, false);
  assert.equal(S.parse(frag(day([it('lunch')], '2026-02-30'))).ok, false);
  assert.equal(S.parse(frag(day([it('lunch')], '1999-01-01'))).ok, false);
  assert.equal(S.parse(frag(day([it('lunch', 1)]))).ok, false); // day index not allowed in a day payload
  const week = (items, days, start) => ({ v: 1, kind: 'week', sid: 'sabcdefghij', rev: 1, start: start || '2026-11-30', days, items });
  assert.equal(S.parse(frag(week([it('lunch', 0)], 5))).ok, true);
  assert.equal(S.parse(frag(week([it('lunch', 5)], 5))).ok, false); // index out of range
  assert.equal(S.parse(frag(week([it('lunch', -1)], 5))).ok, false);
  // A range is 2 to 7 consecutive days; a single day is sent as a 'day' payload instead.
  assert.equal(S.MIN_RANGE_DAYS, 2);
  assert.equal(S.MAX_RANGE_DAYS, 7);
  assert.equal(S.parse(frag(week([it('lunch', 0)], 1))).ok, false);
  assert.equal(S.parse(frag(week([it('lunch', 0)], 7))).ok, true);
  assert.equal(S.parse(frag(week([it('lunch', 0)], '3'))).ok, false);
  assert.equal(S.parse(frag(week([it('lunch', 0)], 2))).ok, true);
  assert.equal(S.parse(frag(week([it('lunch', 0)], 0))).ok, false);
  assert.equal(S.parse(frag(week([it('lunch', 0)], 1.5))).ok, false);
  assert.equal(S.parse(frag(week([it('lunch', 0)], 8))).ok, false);
  assert.equal(S.parse(frag(week([it('lunch', 0), it('lunch', 0)], 5))).ok, false);
  assert.equal(S.parse(frag(week([], 5))).err, 'count');
  assert.equal(S.parse(frag(week([it('lunch')], 5))).ok, false); // missing day index
});

test('resolve drops unknown recipes and keeps order', () => {
  const p = S.parse(frag({ v: 1, kind: 'week', sid: 'sabcdefghij', rev: 1, start: '2026-11-30', days: 5, items: [{ i: 2, s: 'dinner', r: firstId, p: 2 }, { i: 0, s: 'lunch', r: 'unknown_thing', p: 2 }, { i: 0, s: 'breakfast', r: firstId, p: 2 }] })).value;
  const r = S.resolve(p, known);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.meals.map((m) => m.date + m.s), ['2026-11-30breakfast', '2026-12-02dinner']);
});

test('aggregate sums per ingredient and unit and ignores unknown recipes', () => {
  const ING = { a: [{ i: 'x', a: 1.5, u: 'g' }, { i: 'y', a: 1, u: 'pc' }], b: [{ i: 'x', a: 2, u: 'g' }, { i: 'x', a: 1, u: 'ml' }] };
  const r = S.aggregate([{ r: 'a', p: 2 }, { r: 'b', p: 1 }, { r: 'nope', p: 5 }], ING);
  assert.deepEqual(r, [{ id: 'x', unit: 'g', amt: 5 }, { id: 'y', unit: 'pc', amt: 2 }, { id: 'x', unit: 'ml', amt: 1 }]);
  assert.deepEqual(S.aggregate([{ r: 'toString', p: 1 }, { r: '__proto__', p: 1 }], ING), []);
});

test('demo data is consistent', () => {
  for (const [id, list] of Object.entries(D.RECIPE_ING)) for (const x of list) {
    assert.ok(D.ING_GROUP[x.i], id + ' uses ingredient without group: ' + x.i);
    assert.ok(['g', 'ml', 'pc'].includes(x.u));
    assert.ok(x.a > 0);
  }
  assert.equal(S.sanitizePlan(D.DEMO_PLAN, known, null) !== null, true);
});

test('history: versions per (target, label), content hash, status', () => {
  let st = S.emptyStore();
  const h1 = S.contentHash('week', { start: '2026-11-30', days: 5, items: [{ i: 0, s: 'lunch', r: 'a', p: 2 }] });
  const h2 = S.contentHash('week', { start: '2026-11-30', days: 5, items: [{ i: 0, s: 'lunch', r: 'b', p: 2 }] });
  assert.notEqual(h1, h2);
  assert.equal(S.contentHash('week', { start: '2026-11-30', days: 5, items: [{ i: 0, s: 'lunch', r: 'a', p: 2 }] }), h1);
  let r = S.recordShare(st, { kind: 'week', tk: '2026-11-30+5', label: ' Person A ', from: 'Person X', h: h1, now: 1000 });
  assert.equal(r.entry.rev, 1); assert.equal(r.entry.label, 'Person A'); assert.equal(st.hist.length, 0, 'input is not mutated');
  st = r.store;
  r = S.recordShare(st, { kind: 'week', tk: '2026-11-30+5', label: 'Person A', from: 'Person X', h: h2, now: 2000 });
  assert.equal(r.entry.rev, 2); assert.equal(r.entry.sid, st.hist[0].sid); st = r.store;
  r = S.recordShare(st, { kind: 'week', tk: '2026-11-30+5', label: 'Person B', from: 'Person X', h: h2, now: 3000 });
  assert.notEqual(r.entry.sid, st.hist[0].sid); st = r.store;
  assert.equal(st.hist.length, 2);
  assert.equal(S.historyFor(st, 'week', '2026-11-30+5')[0].label, 'Person B');
  assert.equal(S.entryStatus(S.findEntry(st, 'week', '2026-11-30+5', 'Person A'), h1), 'changed');
  assert.equal(S.entryStatus(S.findEntry(st, 'week', '2026-11-30+5', 'Person A'), h2), 'same');
  assert.deepEqual(st.labels, ['Person B', 'Person A']);
  assert.equal(st.from, 'Person X');
});

test('store: caps and re-validation of tampered localStorage', () => {
  const evil = { from: '<script>', labels: ['<x>', 5, 'ok', 'ok'], hist: [{ sid: 'bad', rev: 1 }, { sid: 'sabcdefghij', rev: 99999, kind: 'week' }, { sid: 'sabcdefghij', rev: 1, kind: 'week', tk: '__proto__!', label: 'a', at: 1, h: 'zz' }, null, 7], rx: [{ sid: 'x', rev: 1 }, { sid: 'sabcdefghij', rev: 2 }] };
  const s = S.sanitizeStore(evil);
  assert.equal(s.from, 'script'); assert.deepEqual(s.labels, ['x', 'ok']); assert.equal(s.hist.length, 0); assert.deepEqual(s.rx, [{ sid: 'sabcdefghij', rev: 2 }]);
  for (const junk of [null, undefined, 'x', 5, [], { hist: 'x' }]) assert.deepEqual(S.sanitizeStore(junk).hist, []);
  const many = { hist: Array.from({ length: 500 }, (_, i) => ({ sid: 's' + String(i).padStart(9, '0'), rev: 1, kind: 'recipe', tk: 'r', label: 'a', at: i + 1, h: 'ab' })), rx: Array.from({ length: 500 }, (_, i) => ({ sid: 's' + String(i).padStart(9, '0'), rev: 1 })) };
  const c = S.sanitizeStore(many);
  assert.ok(c.hist.length <= 60 && c.rx.length <= 100);
  const mem = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  mem.v = '{broken'; assert.deepEqual(S.loadStore(mem).hist, []);
});

test('worst case sender payload still fits the caps; report QR input size', () => {
  const ids = Object.keys(D.RECIPE_ING).sort((a, b) => b.length - a.length);
  const items = [];
  for (let i = 0; i < 7; i++) for (const s of S.SLOTS) items.push({ i, s, r: ids[0], p: 8 });
  const w = { v: 1, kind: 'week', sid: 'sabcdefghij', rev: 9999, from: '字'.repeat(40), start: '2026-11-30', days: 7, items };
  const enc = S.encode(w);
  console.log('worst-case week: json=%d b64=%d (caps %d/%d) ok=%s err=%s', enc.jsonLength, enc.fragment && enc.fragment.length - S.ROUTE.length, S.MAX_JSON, S.MAX_B64, enc.ok, enc.err);
  assert.ok(enc.ok || enc.err === 'size'); // either fits or is refused cleanly, never truncated
  if (enc.ok) assert.equal(S.parse(enc.fragment).ok, true);
  const noName = Object.assign({}, w, { items: items.slice(0, 14), rev: 1 }); delete noName.from;
  assert.equal(S.encode(noName).ok, true);
});

test('dates', () => {
  assert.equal(S.addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(S.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(S.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(S.isIsoDate('2026-13-01'), false);
  assert.equal(S.isIsoDate(20261201), false);
});

test('plan sanitising', () => {
  const fb = { start: '2026-11-30', days: 5, items: [] };
  assert.deepEqual(S.sanitizePlan('x', known, fb), fb);
  const p = S.sanitizePlan({ start: '2026-11-30', days: 5, items: [{ i: 0, s: 'lunch', r: firstId, p: 2 }, { i: 9, s: 'lunch', r: firstId, p: 2 }, { i: 0, s: 'lunch', r: 'nope', p: 2 }, { i: 0, s: 'lunch', r: firstId, p: 2 }] }, known, fb);
  assert.equal(p.items.length, 1);
});

test('shopping list payload is strictly validated', () => {
  const list = (items) => ({ v: 1, kind: 'list', sid: 'sabcdefghij', rev: 1, from: 'Person A', items });
  const ok = list([{ i: 'eggs', a: 4, u: 'pc' }, { i: 'broccoli', a: 150, u: 'g' }, { i: 'olive_oil', a: 10.5, u: 'ml' }]);
  const enc = S.encode(ok);
  assert.equal(enc.ok, true);
  assert.deepEqual(S.parse(enc.fragment).value, ok);
  assert.equal(S.parse(frag(list([]))).err, 'count');
  assert.equal(S.parse(frag(list(Array.from({ length: S.MAX_LIST + 1 }, (_, n) => ({ i: 'x' + n, a: 1, u: 'g' }))))).ok, false);
  for (const bad of [
    { i: 'eggs', a: 0, u: 'pc' }, { i: 'eggs', a: -1, u: 'pc' }, { i: 'eggs', a: 1.25, u: 'pc' }, { i: 'eggs', a: 100001, u: 'pc' },
    { i: 'eggs', a: 1, u: 'kg' }, { i: 'Eggs', a: 1, u: 'pc' }, { i: '__proto__', a: 1, u: 'pc' }, { i: '<b>', a: 1, u: 'pc' },
    { i: 'eggs', a: '4', u: 'pc' }, { i: 'eggs', a: 4, u: 'pc', x: 1 }, null, 'eggs'
  ]) assert.equal(S.parse(frag(list([bad]))).ok, false, JSON.stringify(bad));
  assert.equal(S.parse(frag(list([{ i: 'eggs', a: 4, u: 'pc' }, { i: 'eggs', a: 2, u: 'pc' }]))).ok, false); // duplicate line
  assert.equal(S.parse(frag(Object.assign(list([{ i: 'eggs', a: 4, u: 'pc' }]), { r: 'oven_salmon' }))).ok, false); // foreign key
  assert.deepEqual(S.resolve(ok, known), { meals: [], skipped: 0 });
});

test('received store: re-validated on load, capped, newer revision replaces, older is ignored', () => {
  const rec = (sid, rev, extra) => Object.assign({ v: 1, kind: 'recipe', sid, rev, r: firstId, p: 2, from: 'Person A' }, extra || {});
  let r = S.upsertReceived([], rec('sabcdefghij', 1), 1000);
  assert.equal(r.status, 'new');
  r = S.upsertReceived(r.list, rec('sabcdefghij', 1), 2000);
  assert.equal(r.status, 'same');
  r = S.upsertReceived(r.list, rec('sabcdefghij', 3), 3000);
  assert.equal(r.status, 'updated');
  assert.equal(r.list.length, 1);
  assert.equal(r.list[0].value.rev, 3);
  assert.equal(S.upsertReceived(r.list, rec('sabcdefghij', 2), 4000).status, 'older');
  const evil = [
    { sid: 'sabcdefghij', at: 1, value: rec('sabcdefghij', 1, { from: '<img src=x onerror=alert(1)>' }) },
    { sid: 'sbbbbbbbbbb', at: 1, value: rec('sabcdefghij', 1) }, // sid mismatch
    { sid: 'scccccccccc', at: -5, value: rec('scccccccccc', 1) },
    { sid: 'sdddddddddd', at: 1, value: JSON.parse('{"__proto__":{"x":1},"v":1}') },
    { sid: 'seeeeeeeeee', at: 1, value: rec('seeeeeeeeee', 1) },
    { sid: 'seeeeeeeeee', at: 2, value: rec('seeeeeeeeee', 2) }, // duplicate sid
    null, 5, 'x'
  ];
  const clean = S.sanitizeReceived(evil);
  assert.deepEqual(clean.map((e) => e.sid), ['seeeeeeeeee']);
  const many = Array.from({ length: S.MAX_RECEIVED + 10 }, (_, n) => ({ sid: 's' + String(n).padStart(10, 'a'), at: n, value: rec('s' + String(n).padStart(10, 'a'), 1) }));
  assert.equal(S.sanitizeReceived(many).length, S.MAX_RECEIVED);
  assert.deepEqual(S.removeReceived(clean, 'seeeeeeeeee'), []);
  assert.deepEqual(S.sanitizeReceived({}), []);
});

test('dates kind: unique sorted ISO dates, cap, empty plan, future-first', () => {
  const it = (s, i) => Object.assign({ s, r: firstId, p: 2 }, i === undefined ? {} : { i });
  const datesP = (dates, items) => ({ v: 1, kind: 'dates', sid: 'sabcdefghij', rev: 1, from: 'Person A', dates, items });
  const d2 = ['2026-12-01', '2026-12-03'];
  const items2 = [it('lunch', 0), it('dinner', 1)];
  const enc = S.encode(datesP(d2, items2));
  assert.equal(enc.ok, true);
  const parsed = S.parse(enc.fragment);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.value.dates, d2);
  const meals = S.resolve(parsed.value, known).meals;
  assert.deepEqual(meals.map((m) => m.date + m.s), ['2026-12-01lunch', '2026-12-03dinner']);

  assert.equal(S.parse(frag(datesP(['2026-12-03', '2026-12-01'], items2))).ok, false); // not sorted
  assert.equal(S.parse(frag(datesP(['2026-12-01', '2026-12-01'], items2))).ok, false); // duplicate
  assert.equal(S.parse(frag(datesP(['2026-02-30', '2026-12-01'], [it('lunch', 0)]))).ok, false); // bad date
  assert.equal(S.parse(frag(datesP(['not-a-date'], [it('lunch', 0)]))).ok, false);
  assert.equal(S.parse(frag(datesP([], [it('lunch', 0)]))).ok, false);
  assert.equal(S.parse(frag(datesP(d2, []))).err, 'count');
  assert.equal(S.parse(frag(datesP(d2, [it('lunch', 0)]))).ok, false); // unused date
  assert.equal(S.parse(frag(datesP(d2, [it('lunch', 2)]))).ok, false); // index out of range

  assert.equal(S.MAX_DATES, 12);
  const tooMany = Array.from({ length: S.MAX_DATES + 1 }, (_, i) => S.addDays('2026-01-01', i));
  const manyItems = tooMany.map((_, i) => it('lunch', i));
  assert.equal(S.parse(frag(datesP(tooMany, manyItems))).ok, false);

  const today = '2026-12-07';
  assert.deepEqual(S.pickNearestDates([], today, 12, false), { dates: [], omitted: [] });
  const future = Array.from({ length: 15 }, (_, i) => S.addDays(today, i));
  const past = Array.from({ length: 10 }, (_, i) => S.addDays(today, -(i + 1)));
  const all = future.concat(past);
  const onlyFuture = S.pickNearestDates(all, today, 12, false);
  assert.deepEqual(onlyFuture.dates, future.slice(0, 12));
  assert.equal(onlyFuture.omitted.length, 3);
  assert.ok(onlyFuture.dates.every((d) => d >= today));
  const withPast = S.pickNearestDates(all, today, 12, true);
  assert.deepEqual(withPast.dates, future.slice(0, 12)); // future fills the cap, past wait
  assert.equal(withPast.omitted.length, 13); // 3 future + 10 past
  const fewFuture = [today, S.addDays(today, 1), S.addDays(today, 2), S.addDays(today, 3), S.addDays(today, 4)];
  const mixed = S.pickNearestDates(fewFuture.concat(past), today, 12, true);
  assert.deepEqual(mixed.dates, past.slice(0, 7).sort().concat(fewFuture));
  assert.equal(mixed.omitted.length, 3);
  const noPast = S.pickNearestDates(fewFuture.concat(past), today, 12, false);
  assert.deepEqual(noPast.dates, fewFuture);
  assert.equal(noPast.omitted.length, 0);
});

test('worst-case dates payload fits the caps with catalog ids', () => {
  const ids = Object.keys(D.RECIPE_ING).sort((a, b) => b.length - a.length);
  const dates = Array.from({ length: S.MAX_DATES }, (_, i) => S.addDays('2026-01-01', i));
  const items = [];
  dates.forEach((_, i) => { for (const s of S.SLOTS) items.push({ i, s, r: ids[0], p: 8 }); });
  const w = { v: 1, kind: 'dates', sid: 'sabcdefghijklmnop', rev: 9999, from: '字'.repeat(40), dates, items };
  const enc = S.encode(w);
  console.log('worst-case dates (catalog id, %d days): json=%d b64=%d (caps %d/%d) ok=%s err=%s', S.MAX_DATES, enc.jsonLength, enc.fragment && enc.fragment.length - S.ROUTE.length, S.MAX_JSON, S.MAX_B64, enc.ok, enc.err);
  assert.equal(enc.ok, true);
  assert.equal(S.parse(enc.fragment).ok, true);
  const long = Object.assign({}, w, { items: items.map((x) => Object.assign({}, x, { r: 'x'.repeat(40) })) });
  const longEnc = S.encode(long);
  console.log('worst-case dates (40-char id, %d days): json=%s b64 ok=%s err=%s', S.MAX_DATES, longEnc.jsonLength, longEnc.ok, longEnc.err);
  assert.equal(longEnc.ok, false);
  assert.equal(longEnc.err, 'size');
});

test('dates selection: from-date, empty, cap ordering, invalid input', () => {
  const today = '2026-12-07';
  const future = Array.from({ length: 5 }, (_, i) => S.addDays(today, i)); // today .. +4
  const past = Array.from({ length: 10 }, (_, i) => S.addDays(today, -(i + 1))); // -1 .. -10
  const all = future.concat(past);

  assert.deepEqual(S.sanitizeShareFromDate('', today), { ok: true, value: null });
  assert.deepEqual(S.sanitizeShareFromDate('   ', today), { ok: true, value: null });
  assert.deepEqual(S.sanitizeShareFromDate(null, today), { ok: true, value: null });
  assert.equal(S.sanitizeShareFromDate('2026-02-30', today).ok, false);
  assert.equal(S.sanitizeShareFromDate('2026-02-30', today).reason, 'invalid');
  assert.equal(S.sanitizeShareFromDate('not-a-date', today).ok, false);
  assert.equal(S.sanitizeShareFromDate('2026-12-08', today).ok, false);
  assert.equal(S.sanitizeShareFromDate('2026-12-08', today).reason, 'future');
  assert.deepEqual(S.sanitizeShareFromDate('2026-12-07', today), { ok: true, value: today });
  assert.deepEqual(S.sanitizeShareFromDate('2026-12-01', today), { ok: true, value: '2026-12-01' });

  // empty / invalid / future from-date = all past + future (current includePast behaviour)
  const emptyFrom = S.pickNearestDates(all, today, 12, true, '');
  const noFrom = S.pickNearestDates(all, today, 12, true);
  assert.deepEqual(emptyFrom, noFrom);
  assert.deepEqual(S.pickNearestDates(all, today, 12, true, 'nope'), noFrom);
  assert.deepEqual(S.pickNearestDates(all, today, 12, true, '2026-12-08'), noFrom);

  // from 1 Dec: only days on/after that date (1-6 Dec past + today and later)
  const from1 = S.pickNearestDates(all, today, 12, true, '2026-12-01');
  const expectedFrom = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'].concat(future);
  assert.deepEqual(from1.dates, expectedFrom); // 6 past + 5 future = 11, under cap
  assert.deepEqual(from1.omitted, []);
  assert.ok(from1.dates.every((d) => d >= '2026-12-01'));
  assert.ok(!from1.dates.includes('2026-11-30') && !from1.dates.includes('2026-11-27'));

  // cap: today and future first, then most recent past; name omitted as leftover past
  const manyFuture = Array.from({ length: 15 }, (_, i) => S.addDays(today, i));
  const capped = S.pickNearestDates(manyFuture.concat(past), today, 12, true, '');
  assert.deepEqual(capped.dates, manyFuture.slice(0, 12));
  assert.deepEqual(capped.omitted, manyFuture.slice(12).concat(past).sort());
  const few = S.pickNearestDates(future.concat(past), today, 12, true, '');
  // 5 future + 7 most recent past (Dec 6 down to Nov 30), 3 oldest past left out
  assert.deepEqual(few.dates, past.slice(0, 7).sort().concat(future));
  assert.deepEqual(few.omitted, past.slice(7).sort());

  // from-date is ignored when includePast is false
  const futureOnly = S.pickNearestDates(all, today, 12, false, '2026-12-01');
  assert.deepEqual(futureOnly.dates, future);
  assert.deepEqual(futureOnly.omitted, []);
});

