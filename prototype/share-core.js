/* Edovita prototype: share core (pure logic, no DOM).
   Payload format, strict parsing/validation, snapshot keys, local share history, plan sanitising.
   Used by share-ui.js in the browser (window.EdoShare) and by tests/share-core.test.mjs in Node.
   Security: every value read from a link is validated against whitelists; errors are fixed codes
   (format, size, parse, schema, count, id, name) and never echo input. */
(function (root) {
  'use strict';

  var ROUTE = '#/geteilt#import=';
  var FRAG_RE = /^#\/geteilt#import=([A-Za-z0-9_-]+)$/;
  var MAX_B64 = 4000;
  var MAX_JSON = 3000;
  var MAX_NAME = 40;
  var MAX_REV = 9999;
  var MAX_HIST = 60;
  var MAX_LABELS = 8;
  var MAX_RX = 100;
  // A plan share is one day ('day'), 2 to 7 consecutive days ('week'), or an explicit list of ISO dates ('dates',
  // used for «Alle geplanten Tage»). 'list' is a shopping list. Range payloads outside 2..7 days are rejected.
  var KINDS = ['recipe', 'day', 'week', 'list', 'dates'];
  var MIN_RANGE_DAYS = 2;
  var MAX_RANGE_DAYS = 7;
  // Hard cap for kind 'dates'. Measured (12 days × 4 meals, longest catalog id 16 chars, 40-char from-name):
  // json=2705, b64=3714, under the 3000 / 4000 caps. 13 days exceeds b64 (4004). A worst-case 40-char recipe id
  // only fits 9 days; encode/parse still refuse those on size, they are never truncated.
  var MAX_DATES = 12;
  var LIST_UNITS = ['g', 'ml', 'pc'];
  var MAX_LIST = 40;
  var MAX_AMOUNT = 100000;
  var MAX_RECEIVED = 30;
  var SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'];
  var ID_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
  var SID_RE = /^s[a-z0-9]{8,16}$/;
  var ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  var TK_RE = /^[a-z0-9_+-]{1,40}$/;
  var HASH_RE = /^[0-9a-f]{1,8}$/;
  // HTML-significant characters, ASCII controls, bidi controls and zero-width characters.
  var UNSAFE_RE = /[<>&"'\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/;
  var UNSAFE_G = new RegExp(UNSAFE_RE.source, 'g');
  var FORBIDDEN = ['__proto__', 'constructor', 'prototype'];
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  // ---------- text helpers ----------
  function cleanName(raw, max) {
    var s = String(raw === undefined || raw === null ? '' : raw).replace(UNSAFE_G, ' ').replace(/\s+/g, ' ').trim();
    return Array.from(s).slice(0, max || MAX_NAME).join('');
  }
  function isSafeName(s) { return typeof s === 'string' && s.length > 0 && Array.from(s).length <= MAX_NAME && !UNSAFE_RE.test(s) && s === s.trim(); }

  // ---------- date helpers (UTC, no time zones involved) ----------
  function isIsoDate(s) {
    if (typeof s !== 'string' || !ISO_RE.test(s)) return false;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
    if (y < 2000 || y > 2100) return false;
    var t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  function diffDays(a, b) {
    var ta = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
    var tb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
    return Math.round((tb - ta) / 86400000);
  }
  // Empty, invalid or future values are ignored (treated as no start date).
  function sanitizeShareFromDate(raw, today) {
    if (raw === undefined || raw === null) return { ok: true, value: null };
    var s = String(raw).trim();
    if (s === '') return { ok: true, value: null };
    if (!isIsoDate(s)) return { ok: false, reason: 'invalid', value: null };
    if (diffDays(today, s) > 0) return { ok: false, reason: 'future', value: null };
    return { ok: true, value: s };
  }
  // Keep up to `cap` dates. Today and later days come first, then the most recent past days (if includePast).
  // fromDate (only when includePast): keep days on/after that date; empty/invalid/future is treated as no start date.
  // omitted is the sorted list of planned days that did not fit the cap.
  function pickNearestDates(dates, today, cap, includePast, fromDate) {
    var limit = cap === undefined ? MAX_DATES : cap;
    var from = includePast ? sanitizeShareFromDate(fromDate, today).value : null;
    var list = Array.isArray(dates) ? dates.filter(isIsoDate) : [];
    var seen = {}, future = [], past = [];
    list.forEach(function (d) {
      if (has(seen, d)) return;
      seen[d] = true;
      if (!includePast && diffDays(today, d) < 0) return;
      if (includePast && from && diffDays(from, d) < 0) return;
      if (diffDays(today, d) >= 0) future.push(d); else past.push(d);
    });
    future.sort();
    past.sort(function (a, b) { return Math.abs(diffDays(today, a)) - Math.abs(diffDays(today, b)) || (a < b ? -1 : a > b ? 1 : 0); });
    var ranked = includePast ? future.concat(past) : future;
    return { dates: ranked.slice(0, limit).sort(), omitted: ranked.slice(limit).sort() };
  }
  function addDays(iso, n) {
    var t = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n));
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    return t.getUTCFullYear() + '-' + p(t.getUTCMonth() + 1) + '-' + p(t.getUTCDate());
  }

  // ---------- base64url ----------
  function toB64Url(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64Url(s) {
    var p = s.replace(/-/g, '+').replace(/_/g, '/');
    while (p.length % 4) p += '=';
    var bin = atob(p), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  // ---------- validation of a decoded payload ----------
  function hasForbiddenKey(v) {
    if (!v || typeof v !== 'object') return false;
    if (Array.isArray(v)) return v.some(hasForbiddenKey);
    var names = Object.getOwnPropertyNames(v);
    for (var i = 0; i < names.length; i++) {
      if (FORBIDDEN.indexOf(names[i]) !== -1) return true;
      if (hasForbiddenKey(v[names[i]])) return true;
    }
    return false;
  }
  function onlyKeys(o, allowed) {
    var names = Object.getOwnPropertyNames(o);
    for (var i = 0; i < names.length; i++) if (allowed.indexOf(names[i]) === -1) return false;
    return true;
  }
  var isObj = function (o) { return !!o && typeof o === 'object' && !Array.isArray(o); };
  var isInt = function (n, lo, hi) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= lo && n <= hi; };
  var fail = function (err) { return { ok: false, err: err }; };

  function checkMeal(it, withDay, days) {
    if (!isObj(it)) return 'schema';
    if (!onlyKeys(it, withDay ? ['i', 's', 'r', 'p'] : ['s', 'r', 'p'])) return 'schema';
    if (!has(it, 's') || SLOTS.indexOf(it.s) === -1) return 'schema';
    if (!has(it, 'r') || typeof it.r !== 'string' || it.r.length > 40 || !ID_RE.test(it.r) || FORBIDDEN.indexOf(it.r) !== -1) return 'id';
    if (!has(it, 'p') || !isInt(it.p, 1, 8)) return 'schema';
    if (withDay && (!has(it, 'i') || !isInt(it.i, 0, days - 1))) return 'schema';
    return null;
  }

  // One shopping-list line: catalog ingredient id, positive amount (at most one decimal), whitelisted unit.
  function checkLine(x) {
    if (!isObj(x) || !onlyKeys(x, ['i', 'a', 'u'])) return 'schema';
    if (!has(x, 'i') || typeof x.i !== 'string' || x.i.length > 30 || !ID_RE.test(x.i) || FORBIDDEN.indexOf(x.i) !== -1) return 'id';
    if (!has(x, 'u') || LIST_UNITS.indexOf(x.u) === -1) return 'schema';
    if (!has(x, 'a') || typeof x.a !== 'number' || !isFinite(x.a) || x.a <= 0 || x.a > MAX_AMOUNT || Math.round(x.a * 10) !== x.a * 10) return 'schema';
    return null;
  }

  function validate(d) {
    if (!isObj(d)) return fail('schema');
    if (!has(d, 'v') || d.v !== 1) return fail('schema');
    if (!has(d, 'kind') || KINDS.indexOf(d.kind) === -1) return fail('schema');
    var kind = d.kind;
    var common = ['v', 'kind', 'sid', 'rev', 'from'];
    var extra = kind === 'recipe' ? ['r', 'p'] : kind === 'day' ? ['date', 'items'] : kind === 'list' ? ['items'] : kind === 'dates' ? ['dates', 'items'] : ['start', 'days', 'items'];
    if (!onlyKeys(d, common.concat(extra))) return fail('schema');
    if (!has(d, 'sid') || typeof d.sid !== 'string' || !SID_RE.test(d.sid)) return fail('id');
    if (!has(d, 'rev') || !isInt(d.rev, 1, MAX_REV)) return fail('schema');
    var out = { v: 1, kind: kind, sid: d.sid, rev: d.rev };
    if (has(d, 'from')) {
      if (!isSafeName(d.from)) return fail('name');
      out.from = d.from;
    }
    var err, i;
    if (kind === 'recipe') {
      err = checkMeal({ s: 'dinner', r: d.r, p: d.p }, false);
      if (err) return fail(err);
      out.r = d.r; out.p = d.p;
      return { ok: true, value: out };
    }
    if (!has(d, 'items') || !Array.isArray(d.items)) return fail('schema');
    if (kind === 'list') {
      if (d.items.length < 1 || d.items.length > MAX_LIST) return fail('count');
      var seenLine = {};
      for (i = 0; i < d.items.length; i++) {
        err = checkLine(d.items[i]);
        if (err) return fail(err);
        var lk = d.items[i].i + '|' + d.items[i].u;
        if (has(seenLine, lk)) return fail('schema');
        seenLine[lk] = true;
      }
      out.items = d.items.map(function (x) { return { i: x.i, a: x.a, u: x.u }; });
      return { ok: true, value: out };
    }
    if (kind === 'day') {
      if (!has(d, 'date') || !isIsoDate(d.date)) return fail('schema');
      if (d.items.length < 1 || d.items.length > SLOTS.length) return fail('count');
      var seen = {};
      for (i = 0; i < d.items.length; i++) {
        err = checkMeal(d.items[i], false);
        if (err) return fail(err);
        if (has(seen, d.items[i].s)) return fail('schema');
        seen[d.items[i].s] = true;
      }
      out.date = d.date;
      out.items = d.items.map(function (x) { return { s: x.s, r: x.r, p: x.p }; });
      return { ok: true, value: out };
    }
    if (kind === 'dates') {
      if (!has(d, 'dates') || !Array.isArray(d.dates) || d.dates.length < 1 || d.dates.length > MAX_DATES) return fail('count');
      var seenDate = {};
      for (i = 0; i < d.dates.length; i++) {
        if (!isIsoDate(d.dates[i]) || has(seenDate, d.dates[i])) return fail('schema');
        if (i > 0 && d.dates[i] <= d.dates[i - 1]) return fail('schema');
        seenDate[d.dates[i]] = true;
      }
      if (d.items.length < 1 || d.items.length > d.dates.length * SLOTS.length) return fail('count');
      var seenIdx = {}, usedDate = {};
      for (i = 0; i < d.items.length; i++) {
        err = checkMeal(d.items[i], true, d.dates.length);
        if (err) return fail(err);
        var dk = d.items[i].i + ':' + d.items[i].s;
        if (has(seenIdx, dk)) return fail('schema');
        seenIdx[dk] = true;
        usedDate[d.items[i].i] = true;
      }
      for (i = 0; i < d.dates.length; i++) if (!usedDate[i]) return fail('schema');
      out.dates = d.dates.slice();
      out.items = d.items.map(function (x) { return { i: x.i, s: x.s, r: x.r, p: x.p }; });
      return { ok: true, value: out };
    }
    if (!has(d, 'start') || !isIsoDate(d.start)) return fail('schema');
    if (!has(d, 'days') || !isInt(d.days, MIN_RANGE_DAYS, MAX_RANGE_DAYS)) return fail('schema');
    if (d.items.length < 1 || d.items.length > d.days * SLOTS.length) return fail('count');
    var seenDay = {};
    for (i = 0; i < d.items.length; i++) {
      err = checkMeal(d.items[i], true, d.days);
      if (err) return fail(err);
      var k = d.items[i].i + ':' + d.items[i].s;
      if (has(seenDay, k)) return fail('schema');
      seenDay[k] = true;
    }
    out.start = d.start; out.days = d.days;
    out.items = d.items.map(function (x) { return { i: x.i, s: x.s, r: x.r, p: x.p }; });
    return { ok: true, value: out };
  }

  // ---------- encode / parse ----------
  function encode(payload) {
    var chk = validate(payload);
    if (!chk.ok) return chk;
    var json = JSON.stringify(chk.value);
    if (json.length > MAX_JSON) return fail('size');
    var b64 = toB64Url(json);
    if (b64.length > MAX_B64) return fail('size');
    return { ok: true, fragment: ROUTE + b64, jsonLength: json.length };
  }

  function parse(fragment) {
    var m = FRAG_RE.exec(String(fragment === undefined || fragment === null ? '' : fragment));
    if (!m) return fail('format');
    if (m[1].length > MAX_B64) return fail('size');
    var json;
    try { json = fromB64Url(m[1]); } catch (e) { return fail('parse'); }
    if (json.length > MAX_JSON) return fail('size');
    var data;
    try { data = JSON.parse(json); } catch (e2) { return fail('parse'); }
    if (hasForbiddenKey(data)) return fail('schema');
    return validate(data);
  }

  // Turns a validated payload into a flat meal list. Unknown recipe ids are dropped (counted in `skipped`).
  function resolve(value, isKnownRecipe) {
    var meals = [], skipped = 0, order = function (s) { return SLOTS.indexOf(s); };
    var push = function (date, day, s, r, p) {
      if (isKnownRecipe(r)) meals.push({ date: date, day: day, s: s, r: r, p: p }); else skipped++;
    };
    var i;
    if (value.kind === 'list') return { meals: [], skipped: 0 };
    if (value.kind === 'recipe') push(null, 0, 'dinner', value.r, value.p);
    else if (value.kind === 'day') for (i = 0; i < value.items.length; i++) push(value.date, 0, value.items[i].s, value.items[i].r, value.items[i].p);
    else if (value.kind === 'dates') for (i = 0; i < value.items.length; i++) push(value.dates[value.items[i].i], value.items[i].i, value.items[i].s, value.items[i].r, value.items[i].p);
    else for (i = 0; i < value.items.length; i++) push(addDays(value.start, value.items[i].i), value.items[i].i, value.items[i].s, value.items[i].r, value.items[i].p);
    meals.sort(function (a, b) { return a.day - b.day || order(a.s) - order(b.s); });
    return { meals: meals, skipped: skipped };
  }

  // ---------- snapshot identity ----------
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  var itemSort = function (a, b) { return (a.i || 0) - (b.i || 0) || SLOTS.indexOf(a.s) - SLOTS.indexOf(b.s); };
  // spec: { r, p } | { date, items } | { start, days, items } | { dates, items }
  function targetKey(kind, spec) {
    if (kind === 'recipe') return spec.r;
    if (kind === 'day') return spec.date;
    if (kind === 'list') return 'list';
    if (kind === 'dates') return 'dates';
    return spec.start + '+' + spec.days;
  }
  // Hash of what is actually shared (not the label, not the sender name).
  function contentHash(kind, spec) {
    var core;
    if (kind === 'recipe') core = { r: spec.r, p: spec.p };
    else if (kind === 'list') core = spec.items.map(function (x) { return [x.i, x.a, x.u]; }).sort();
    else if (kind === 'dates') core = { dates: (spec.dates || []).slice(), it: spec.items.slice().sort(itemSort).map(function (x) { return [x.i || 0, x.s, x.r, x.p]; }) };
    else core = { t: targetKey(kind, spec), it: spec.items.slice().sort(itemSort).map(function (x) { return [x.i || 0, x.s, x.r, x.p]; }) };
    return fnv1a(kind + JSON.stringify(core));
  }
  function newSid() {
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789', out = 's', n = 10, i;
    var c = typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto : null;
    if (c) { var a = new Uint8Array(n); c.getRandomValues(a); for (i = 0; i < n; i++) out += chars[a[i] % 36]; }
    else for (i = 0; i < n; i++) out += chars[Math.floor(Math.random() * 36)];
    return out;
  }

  // ---------- ingredient totals ----------
  // meals: [{ r, p }]; ING: recipe id -> [{ i, a, u }]. Returns [{ id, unit, amt }] in order of first use.
  function aggregate(meals, ING) {
    var order = [], sums = {};
    meals.forEach(function (m) {
      if (!has(ING, m.r)) return;
      ING[m.r].forEach(function (x) {
        var k = x.i + '|' + x.u;
        if (!has(sums, k)) { sums[k] = { id: x.i, unit: x.u, amt: 0 }; order.push(k); }
        sums[k].amt += x.a * m.p;
      });
    });
    return order.map(function (k) { var e = sums[k]; return { id: e.id, unit: e.unit, amt: Math.round(e.amt * 10) / 10 }; });
  }

  // ---------- local store: sender history, recent labels, receive log ----------
  var STORE_KEY = 'edovita.share.v1';
  function emptyStore() { return { from: '', labels: [], hist: [], rx: [] }; }
  function sanitizeStore(raw) {
    var s = emptyStore();
    if (!isObj(raw)) return s;
    if (typeof raw.from === 'string') s.from = cleanName(raw.from, MAX_NAME);
    if (Array.isArray(raw.labels)) raw.labels.forEach(function (l) {
      var c = typeof l === 'string' ? cleanName(l, MAX_NAME) : '';
      if (c && s.labels.indexOf(c) === -1 && s.labels.length < MAX_LABELS) s.labels.push(c);
    });
    if (Array.isArray(raw.hist)) raw.hist.slice(0, MAX_HIST).forEach(function (e) {
      if (!isObj(e) || typeof e.sid !== 'string' || !SID_RE.test(e.sid) || !isInt(e.rev, 1, MAX_REV) || KINDS.indexOf(e.kind) === -1) return;
      if (typeof e.tk !== 'string' || !TK_RE.test(e.tk) || typeof e.h !== 'string' || !HASH_RE.test(e.h)) return;
      if (typeof e.at !== 'number' || !isFinite(e.at) || e.at < 0 || e.at > 4102444800000) return;
      var label = typeof e.label === 'string' ? cleanName(e.label, MAX_NAME) : '';
      if (!label) return;
      s.hist.push({ sid: e.sid, rev: e.rev, kind: e.kind, tk: e.tk, label: label, at: Math.floor(e.at), h: e.h, from: typeof e.from === 'string' ? cleanName(e.from, MAX_NAME) : '' });
    });
    if (Array.isArray(raw.rx)) raw.rx.slice(0, MAX_RX).forEach(function (e) {
      if (isObj(e) && typeof e.sid === 'string' && SID_RE.test(e.sid) && isInt(e.rev, 1, MAX_REV)) s.rx.push({ sid: e.sid, rev: e.rev });
    });
    return s;
  }
  function loadStore(storage) {
    try { return sanitizeStore(JSON.parse(storage.getItem(STORE_KEY))); } catch (e) { return emptyStore(); }
  }
  function saveStore(storage, store) {
    try { storage.setItem(STORE_KEY, JSON.stringify(sanitizeStore(store))); return true; } catch (e) { return false; }
  }
  function historyFor(store, kind, tk) {
    return store.hist.filter(function (e) { return e.kind === kind && e.tk === tk; }).sort(function (a, b) { return b.at - a.at; });
  }
  function findEntry(store, kind, tk, label) {
    for (var i = 0; i < store.hist.length; i++) {
      var e = store.hist[i];
      if (e.kind === kind && e.tk === tk && e.label === label) return e;
    }
    return null;
  }
  // One entry per (target, label); re-sharing keeps the share id and raises the version by one.
  function recordShare(store, info) {
    var label = cleanName(info.label, MAX_NAME), from = cleanName(info.from || '', MAX_NAME);
    var prev = findEntry(store, info.kind, info.tk, label);
    var entry = { sid: prev ? prev.sid : newSid(), rev: prev ? Math.min(prev.rev + 1, MAX_REV) : 1, kind: info.kind, tk: info.tk, label: label, at: info.now, h: info.h, from: from };
    var hist = store.hist.filter(function (e) { return e !== prev; });
    hist.unshift(entry);
    var labels = [label].concat(store.labels.filter(function (l) { return l !== label; })).slice(0, MAX_LABELS);
    return { store: { from: from, labels: labels, hist: hist.slice(0, MAX_HIST), rx: store.rx }, entry: entry };
  }
  function entryStatus(entry, currentHash) { return entry.h === currentHash ? 'same' : 'changed'; }
  function rxKnown(store, sid) {
    for (var i = 0; i < store.rx.length; i++) if (store.rx[i].sid === sid) return store.rx[i].rev;
    return 0;
  }
  function rxRecord(store, sid, rev) {
    var rx = store.rx.filter(function (e) { return e.sid !== sid; });
    rx.unshift({ sid: sid, rev: rev });
    return { from: store.from, labels: store.labels, hist: store.hist, rx: rx.slice(0, MAX_RX) };
  }

  // ---------- received shares (variant E: no inbox, items live where they belong) ----------
  // Persisted right after a link is opened, so it survives onboarding. Every entry is re-validated on load.
  var RECEIVED_STORE = 'edovita.received.v1';
  var LANDING_STORE = 'edovita.landing.v1';
  var isSid = function (s) { return typeof s === 'string' && SID_RE.test(s); };
  function sanitizeReceived(raw) {
    var out = [], seen = {};
    if (!Array.isArray(raw)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_RECEIVED; i++) {
      var e = raw[i];
      if (!isObj(e) || !isSid(e.sid) || has(seen, e.sid)) continue;
      if (typeof e.at !== 'number' || !isFinite(e.at) || e.at < 0 || e.at > 4102444800000) continue;
      if (hasForbiddenKey(e.value)) continue;
      var chk = validate(e.value);
      if (!chk.ok || chk.value.sid !== e.sid) continue;
      seen[e.sid] = true;
      out.push({ sid: e.sid, at: Math.floor(e.at), value: chk.value });
    }
    return out;
  }
  // Returns the new list and what happened: 'new', 'updated' (higher rev replaces), 'same' or 'older' (nothing written).
  function upsertReceived(list, value, now) {
    var cur = null;
    for (var i = 0; i < list.length; i++) if (list[i].sid === value.sid) cur = list[i];
    if (cur && value.rev === cur.value.rev) return { list: list, status: 'same' };
    if (cur && value.rev < cur.value.rev) return { list: list, status: 'older' };
    var rest = list.filter(function (e) { return e.sid !== value.sid; });
    rest.unshift({ sid: value.sid, at: now, value: value });
    return { list: rest.slice(0, MAX_RECEIVED), status: cur ? 'updated' : 'new' };
  }
  function removeReceived(list, sid) { return list.filter(function (e) { return e.sid !== sid; }); }
  function loadReceived(storage) {
    try { return sanitizeReceived(JSON.parse(storage.getItem(RECEIVED_STORE))); } catch (e) { return []; }
  }
  function saveReceived(storage, list) {
    try { storage.setItem(RECEIVED_STORE, JSON.stringify(sanitizeReceived(list))); return true; } catch (e) { return false; }
  }

  // ---------- local demo plan ----------
  var PLAN_STORAGE_NAME = 'edovita.plan.v1';
  function sanitizePlan(raw, isKnownRecipe, fallback) {
    if (!isObj(raw) || !isIsoDate(raw.start) || !isInt(raw.days, 3, 7) || !Array.isArray(raw.items)) return fallback;
    var items = [], seen = {};
    for (var i = 0; i < raw.items.length && i < 28; i++) {
      var it = raw.items[i];
      if (!isObj(it) || checkMeal(it, true, raw.days) || !isKnownRecipe(it.r)) continue;
      var k = it.i + ':' + it.s;
      if (has(seen, k)) continue;
      seen[k] = true;
      items.push({ i: it.i, s: it.s, r: it.r, p: it.p });
    }
    return items.length ? { start: raw.start, days: raw.days, items: items } : fallback;
  }

  var api = {
    ROUTE: ROUTE, SLOTS: SLOTS, KINDS: KINDS, MAX_B64: MAX_B64, MAX_JSON: MAX_JSON, MAX_NAME: MAX_NAME,
    STORE_KEY: STORE_KEY, PLAN_STORAGE_NAME: PLAN_STORAGE_NAME,
    cleanName: cleanName, isIsoDate: isIsoDate, addDays: addDays, diffDays: diffDays, sanitizeShareFromDate: sanitizeShareFromDate, pickNearestDates: pickNearestDates, toB64Url: toB64Url, fromB64Url: fromB64Url,
    validate: validate, encode: encode, parse: parse, resolve: resolve,
    targetKey: targetKey, contentHash: contentHash, fnv1a: fnv1a, newSid: newSid, aggregate: aggregate,
    emptyStore: emptyStore, sanitizeStore: sanitizeStore, loadStore: loadStore, saveStore: saveStore,
    historyFor: historyFor, findEntry: findEntry, recordShare: recordShare, entryStatus: entryStatus,
    rxKnown: rxKnown, rxRecord: rxRecord, sanitizePlan: sanitizePlan,
    MIN_RANGE_DAYS: MIN_RANGE_DAYS, MAX_RANGE_DAYS: MAX_RANGE_DAYS, MAX_DATES: MAX_DATES, LIST_UNITS: LIST_UNITS, MAX_LIST: MAX_LIST, MAX_RECEIVED: MAX_RECEIVED,
    RECEIVED_STORE: RECEIVED_STORE, LANDING_STORE: LANDING_STORE, isSid: isSid, checkLine: checkLine,
    sanitizeReceived: sanitizeReceived, upsertReceived: upsertReceived, removeReceived: removeReceived,
    loadReceived: loadReceived, saveReceived: saveReceived
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EdoShare = api;
})(typeof window !== 'undefined' ? window : globalThis);
