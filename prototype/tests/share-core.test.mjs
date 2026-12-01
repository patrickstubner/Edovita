// Run: node --test tests/share-core.test.mjs   (from the prototype/ folder; Node >= 20)
// The browser scripts are plain IIFEs that attach to the global object, so they are imported for their side effect.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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
  assert.equal(S.parse(frag(week([it('lunch', 0)], 2))).ok, false);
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

test('open link, then onboarding: the share is still listed and setup lands on it', () => {
  const mem = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  const base = S.emptyStore();
  const opened = S.acceptLink(base, frag(recipe({ from: 'Person A' })), 1700000000000);
  assert.equal(opened.ok, true);
  assert.equal(base.inbox.length, 0, 'input store is not mutated');
  assert.equal(opened.store.inbox.length, 1);
  assert.equal(opened.store.rx.length, 0, 'opening a link does not record a shopping confirm');
  assert.equal(opened.store.setupDone, false);
  const ep = S.entryPoints(opened.store);
  assert.equal(ep.recipes, 1);
  assert.equal(ep.heute && ep.heute.from, 'Person A');
  assert.equal(ep.heute.opened, false);
  S.saveStore(mem, opened.store);
  const reloaded = S.loadStore(mem);
  assert.equal(reloaded.inbox.length, 1);
  assert.equal(reloaded.inbox[0].r, firstId);
  assert.equal(reloaded.inbox[0].from, 'Person A');
  assert.equal(reloaded.setupDone, false);
  const done = S.finishSetup(reloaded);
  assert.equal(JSON.stringify(reloaded), JSON.stringify(S.loadStore(mem)), 'finish does not mutate the loaded store');
  assert.equal(done.dest.screen, 'geteilt');
  assert.equal(done.dest.sid, reloaded.inbox[0].sid);
  assert.equal(done.store.inbox.length, 1);
  assert.equal(done.store.inbox[0].opened, true);
  assert.equal(done.store.setupDone, true);
  assert.equal(S.entryPoints(done.store).heute, null);
  assert.equal(S.entryPoints(done.store).recipes, 1);
  S.saveStore(mem, done.store);
  assert.equal(S.loadStore(mem).inbox.length, 1, 'reload after onboarding still lists the share');
  assert.equal(S.finishSetup(S.loadStore(mem)).dest.screen, 'heute', 'a later goal change stays on Heute');
});

test('Heute card and Rezepte row follow new and saved shares', () => {
  let st = S.acceptLink(S.emptyStore(), frag(recipe({ from: 'Person A', sid: 'saaaaaaaa1' })), 1000).store;
  const second = Object.keys(D.RECIPE_ING)[1];
  st = S.acceptLink(st, frag(recipe({ from: 'Person B', sid: 'saaaaaaaa2', r: second })), 2000).store;
  let ep = S.entryPoints(st);
  assert.equal(ep.recipes, 2);
  assert.equal(ep.heute.sid, 'saaaaaaaa2', 'the card uses the newest unopened share');
  st = S.markInboxOpened(st, 'saaaaaaaa2');
  ep = S.entryPoints(st);
  assert.equal(ep.heute.sid, 'saaaaaaaa1');
  assert.equal(ep.recipes, 2);
  st = S.markInboxOpened(st, 'saaaaaaaa1');
  ep = S.entryPoints(st);
  assert.equal(ep.heute, null);
  assert.equal(ep.recipes, 2);
  const both = S.finishSetup(S.acceptLink(S.acceptLink(S.emptyStore(), frag(recipe({ sid: 'saaaaaaaa1' })), 1).store, frag(recipe({ sid: 'saaaaaaaa2', r: second })), 2).store);
  assert.equal(both.dest.screen, 'geteilt');
  assert.equal(both.dest.sid, undefined);
  assert.equal(both.store.inbox.filter((e) => !e.opened).length, 2);
});

test('remove drops one inbox entry and leaves the confirm log alone', () => {
  let st = S.acceptLink(S.emptyStore(), frag(recipe({ sid: 'saaaaaaaa1' })), 1000).store;
  st = S.acceptLink(st, frag(recipe({ sid: 'saaaaaaaa2' })), 2000).store;
  st = S.rxRecord(st, 'saaaaaaaa1', 1);
  const gone = S.removeInbox(st, 'saaaaaaaa1');
  assert.equal(gone.inbox.length, 1);
  assert.equal(gone.inbox[0].sid, 'saaaaaaaa2');
  assert.equal(gone.rx.length, 1);
  assert.equal(S.entryPoints(gone).recipes, 1);
  assert.equal(S.removeInbox(gone, 'nope'), gone);
});

test('rejected and invalid links store nothing', () => {
  const st = S.acceptLink(S.emptyStore(), frag(recipe({ from: 'Person A' })), 1000).store;
  for (const bad of ['#/geteilt', '#/geteilt#import=', '#/geteilt#import=%%%', frag(recipe({ from: '<img src=x onerror=1>' })), frag(recipe({ r: '../x' }))]) {
    const res = S.acceptLink(st, bad, 2000);
    assert.equal(res.ok, false, bad);
    assert.equal(res.store, st);
    assert.equal(st.inbox.length, 1);
    assert.equal(st.rx.length, 0);
  }
});

test('confirm is still required before a shopping-list write', () => {
  const st = S.acceptLink(S.emptyStore(), frag(recipe()), 1000).store;
  assert.equal(st.rx.length, 0);
  assert.equal(S.rxKnown(st, st.inbox[0].sid), 0);
  const confirmed = S.rxRecord(st, st.inbox[0].sid, st.inbox[0].rev);
  assert.equal(confirmed.rx.length, 1);
  assert.equal(confirmed.inbox.length, 1);
  assert.equal(S.rxKnown(confirmed, st.inbox[0].sid), st.inbox[0].rev);
  const src = fs.readFileSync(new URL('../share-ui.js', import.meta.url), 'utf8');
  const at = src.indexOf('addShopIngredients');
  assert.equal(src.indexOf('addShopIngredients', at + 1), -1);
  const confirmAt = src.indexOf('function openConfirm');
  const hashAt = src.indexOf('function handleHash');
  assert.ok(confirmAt > 0 && confirmAt < at && at < hashAt);
});

test('a newer revision replaces the inbox entry and an older one does not', () => {
  let st = S.acceptLink(S.emptyStore(), frag(recipe({ p: 2 })), 1000).store;
  st = S.markInboxOpened(st, st.inbox[0].sid);
  const up = S.acceptLink(st, frag(recipe({ rev: 2, p: 4 })), 2000);
  assert.equal(up.kept, false);
  assert.equal(up.store.inbox.length, 1);
  assert.equal(up.store.inbox[0].rev, 2);
  assert.equal(up.store.inbox[0].p, 4);
  assert.equal(up.store.inbox[0].opened, false);
  const older = S.acceptLink(up.store, frag(recipe({ rev: 1, p: 8 })), 3000);
  assert.equal(older.kept, true);
  assert.equal(older.store.inbox[0].rev, 2);
  assert.equal(older.store.inbox[0].p, 4);
  assert.equal(older.store.inbox[0].opened, false);
});

test('inbox survives tampering, caps at 50, and keeps a day plan across reload', () => {
  const evil = JSON.parse('{"setupDone":"yes","inbox":[{"sid":"sabcdefghij","rev":1,"kind":"recipe","r":"' + firstId + '","p":2,"from":"<img>","at":10,"opened":false,"__proto__":{"polluted":true}}]}');
  const clean = S.sanitizeStore(evil);
  assert.equal(clean.inbox.length, 0);
  assert.equal(clean.setupDone, false);
  assert.equal({}.polluted, undefined);
  const many = { inbox: Array.from({ length: 80 }, (_, i) => ({ sid: 's' + String(i).padStart(10, '0'), rev: 1, kind: 'recipe', r: firstId, p: 2, at: i + 1, opened: false })) };
  const capped = S.sanitizeStore(many);
  assert.equal(capped.inbox.length, 50);
  assert.equal(capped.inbox[0].sid, 's0000000000');
  const day = { v: 1, kind: 'day', sid: 'sday000001', rev: 1, from: 'Person A', date: '2026-12-01', items: [{ s: 'lunch', r: firstId, p: 2 }] };
  const saved = S.acceptLink(S.emptyStore(), frag(day), 1700000000000).store;
  const mem = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  S.saveStore(mem, saved);
  const loaded = S.loadStore(mem);
  assert.equal(loaded.inbox[0].kind, 'day');
  assert.deepEqual(loaded.inbox[0].items, [{ s: 'lunch', r: firstId, p: 2 }]);
  assert.deepEqual(S.inboxRecipeIds(loaded.inbox[0]), [firstId]);
  const again = S.recordShare(loaded, { kind: 'recipe', tk: firstId, label: 'Person B', from: 'Person X', h: 'ab12', now: 5 });
  assert.equal(again.store.inbox.length, 1);
  assert.equal(loaded.inbox.length, 1);
  assert.deepEqual(S.finishSetup(S.emptyStore()).dest, { screen: 'heute' });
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
