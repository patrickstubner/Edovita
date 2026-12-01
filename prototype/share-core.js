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
  var MAX_INBOX = 50;
  var MAX_AT = 4102444800000;
  var KINDS = ['recipe', 'day', 'week'];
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

  function validate(d) {
    if (!isObj(d)) return fail('schema');
    if (!has(d, 'v') || d.v !== 1) return fail('schema');
    if (!has(d, 'kind') || KINDS.indexOf(d.kind) === -1) return fail('schema');
    var kind = d.kind;
    var common = ['v', 'kind', 'sid', 'rev', 'from'];
    var extra = kind === 'recipe' ? ['r', 'p'] : kind === 'day' ? ['date', 'items'] : ['start', 'days', 'items'];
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
    if (!has(d, 'start') || !isIsoDate(d.start)) return fail('schema');
    if (!has(d, 'days') || !isInt(d.days, 3, 7)) return fail('schema');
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
    if (value.kind === 'recipe') push(null, 0, 'dinner', value.r, value.p);
    else if (value.kind === 'day') for (i = 0; i < value.items.length; i++) push(value.date, 0, value.items[i].s, value.items[i].r, value.items[i].p);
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
  // spec: { r, p } | { date, items } | { start, days, items }
  function targetKey(kind, spec) {
    if (kind === 'recipe') return spec.r;
    if (kind === 'day') return spec.date;
    return spec.start + '+' + spec.days;
  }
  // Hash of what is actually shared (not the label, not the sender name).
  function contentHash(kind, spec) {
    var core;
    if (kind === 'recipe') core = { r: spec.r, p: spec.p };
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

  // ---------- local store: sender history, recent labels, confirm log, received inbox ----------
  // `rx` is the confirm log (shopping list was accepted). `inbox` is every valid link opened
  // on this device, saved before that confirm. Both stay in localStorage. Nothing is sent.
  var STORE_KEY = 'edovita.share.v1';
  function emptyStore() { return { from: '', labels: [], hist: [], rx: [], inbox: [], setupDone: false }; }
  function storeShape(store, over) {
    var o = over || {}, base = store || {};
    return {
      from: o.from !== undefined ? o.from : (base.from || ''),
      labels: (o.labels || base.labels || []).slice(),
      hist: (o.hist || base.hist || []).slice(),
      rx: (o.rx || base.rx || []).slice(),
      inbox: (o.inbox || base.inbox || []).slice(),
      setupDone: o.setupDone !== undefined ? o.setupDone === true : base.setupDone === true
    };
  }
  function copyMeal(x) {
    var o = { s: x.s, r: x.r, p: x.p };
    if (typeof x.i === 'number') o.i = x.i;
    return o;
  }
  function entryFromValue(v, at, opened) {
    var o = { sid: v.sid, rev: v.rev, kind: v.kind, from: v.from || '', at: at, opened: opened === true };
    if (v.kind === 'recipe') { o.r = v.r; o.p = v.p; }
    else if (v.kind === 'day') { o.date = v.date; o.items = v.items.map(copyMeal); }
    else { o.start = v.start; o.days = v.days; o.items = v.items.map(copyMeal); }
    return o;
  }
  function cleanAt(now) {
    if (typeof now !== 'number' || !isFinite(now) || now < 0 || now > MAX_AT) return 0;
    return Math.floor(now);
  }
  function sanitizeInboxEntry(e) {
    if (!isObj(e) || hasForbiddenKey(e)) return null;
    if (typeof e.at !== 'number' || !isFinite(e.at) || e.at < 0 || e.at > MAX_AT) return null;
    var payload = { v: 1, kind: e.kind, sid: e.sid, rev: e.rev };
    if (typeof e.from === 'string' && e.from) payload.from = e.from;
    if (e.kind === 'recipe') { payload.r = e.r; payload.p = e.p; }
    else if (e.kind === 'day') { payload.date = e.date; payload.items = e.items; }
    else if (e.kind === 'week') { payload.start = e.start; payload.days = e.days; payload.items = e.items; }
    else return null;
    var chk = validate(payload);
    if (!chk.ok) return null;
    return entryFromValue(chk.value, Math.floor(e.at), e.opened === true);
  }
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
    s.setupDone = raw.setupDone === true;
    if (Array.isArray(raw.inbox)) {
      var byId = Object.create(null), order = [];
      raw.inbox.slice(0, MAX_INBOX * 4).forEach(function (e) {
        var clean = sanitizeInboxEntry(e);
        if (!clean) return;
        var prev = byId[clean.sid];
        if (!prev) { byId[clean.sid] = clean; order.push(clean.sid); return; }
        if (clean.rev > prev.rev) byId[clean.sid] = clean;
      });
      order.forEach(function (sid) { if (s.inbox.length < MAX_INBOX) s.inbox.push(byId[sid]); });
    }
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
    return { store: storeShape(store, { from: from, labels: labels, hist: hist.slice(0, MAX_HIST) }), entry: entry };
  }
  function entryStatus(entry, currentHash) { return entry.h === currentHash ? 'same' : 'changed'; }
  function rxKnown(store, sid) {
    for (var i = 0; i < store.rx.length; i++) if (store.rx[i].sid === sid) return store.rx[i].rev;
    return 0;
  }
  function rxRecord(store, sid, rev) {
    var rx = (store.rx || []).filter(function (e) { return e.sid !== sid; });
    rx.unshift({ sid: sid, rev: rev });
    return storeShape(store, { rx: rx.slice(0, MAX_RX) });
  }

  // Save a validated share as soon as its link is opened. Does not touch the confirm log (`rx`).
  function rememberInbox(store, value, now) {
    var chk = validate(value);
    if (!chk.ok) return { ok: false, err: chk.err, store: store };
    var v = chk.value, at = cleanAt(now), prev = null, inbox = store.inbox || [];
    for (var i = 0; i < inbox.length; i++) if (inbox[i].sid === v.sid) { prev = inbox[i]; break; }
    var kept = !!(prev && v.rev <= prev.rev);
    var entry = kept ? prev : entryFromValue(v, at, false);
    var next = inbox.filter(function (e) { return e.sid !== v.sid; });
    next.unshift(entry);
    return { ok: true, store: storeShape(store, { inbox: next.slice(0, MAX_INBOX) }), entry: entry, kept: kept, value: v };
  }
  function acceptLink(store, fragment, now) {
    var res = parse(fragment);
    if (!res.ok) return { ok: false, err: res.err, store: store };
    return rememberInbox(store, res.value, now);
  }
  function markInboxOpened(store, sid) {
    var changed = false;
    var inbox = (store.inbox || []).map(function (e) {
      if (e.sid !== sid || e.opened) return e;
      changed = true;
      var c = entryFromValue(inboxPayload(e) || e, e.at, true);
      c.opened = true;
      return c;
    });
    if (!changed) return store;
    return storeShape(store, { inbox: inbox });
  }
  function removeInbox(store, sid) {
    if (typeof sid !== 'string' || !SID_RE.test(sid)) return store;
    var inbox = (store.inbox || []).filter(function (e) { return e.sid !== sid; });
    if (inbox.length === (store.inbox || []).length) return store;
    return storeShape(store, { inbox: inbox });
  }
  function inboxPayload(entry) {
    if (!entry) return null;
    var p = { v: 1, kind: entry.kind, sid: entry.sid, rev: entry.rev };
    if (entry.from) p.from = entry.from;
    if (entry.kind === 'recipe') { p.r = entry.r; p.p = entry.p; }
    else if (entry.kind === 'day') { p.date = entry.date; p.items = entry.items; }
    else if (entry.kind === 'week') { p.start = entry.start; p.days = entry.days; p.items = entry.items; }
    else return null;
    var chk = validate(p);
    return chk.ok ? chk.value : null;
  }
  function inboxRecipeIds(entry) {
    if (!entry || typeof entry !== 'object') return [];
    if (entry.kind === 'recipe') return typeof entry.r === 'string' ? [entry.r] : [];
    var ids = [], seen = Object.create(null), items = Array.isArray(entry.items) ? entry.items : [];
    for (var i = 0; i < items.length; i++) {
      var r = items[i] && items[i].r;
      if (typeof r !== 'string' || seen[r]) continue;
      seen[r] = true;
      ids.push(r);
    }
    return ids;
  }
  function entryPoints(store) {
    var inbox = store && Array.isArray(store.inbox) ? store.inbox : [];
    var heute = null;
    for (var i = 0; i < inbox.length; i++) if (!inbox[i].opened) { heute = inbox[i]; break; }
    return { heute: heute, recipes: inbox.length };
  }
  function onboardingDest(store) {
    var inbox = store && Array.isArray(store.inbox) ? store.inbox : [];
    if (!inbox.length) return { screen: 'heute' };
    var fresh = inbox.filter(function (e) { return !e.opened; });
    var pool = fresh.length ? fresh : inbox;
    if (pool.length === 1) return { screen: 'geteilt', sid: pool[0].sid };
    return { screen: 'geteilt' };
  }
  // First time setup finishes, an opened share wins over Heute. Later finishes (goal change) stay on Heute.
  function finishSetup(store) {
    var clean = sanitizeStore(store);
    if (clean.setupDone) return { store: clean, dest: { screen: 'heute' } };
    var dest = onboardingDest(clean);
    var next = storeShape(clean, { setupDone: true });
    if (dest.sid) next = markInboxOpened(next, dest.sid);
    return { store: next, dest: dest };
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
    ROUTE: ROUTE, SLOTS: SLOTS, KINDS: KINDS, MAX_B64: MAX_B64, MAX_JSON: MAX_JSON, MAX_NAME: MAX_NAME, MAX_INBOX: MAX_INBOX,
    STORE_KEY: STORE_KEY, PLAN_STORAGE_NAME: PLAN_STORAGE_NAME,
    cleanName: cleanName, isIsoDate: isIsoDate, addDays: addDays, toB64Url: toB64Url, fromB64Url: fromB64Url,
    validate: validate, encode: encode, parse: parse, resolve: resolve,
    targetKey: targetKey, contentHash: contentHash, fnv1a: fnv1a, newSid: newSid, aggregate: aggregate,
    emptyStore: emptyStore, sanitizeStore: sanitizeStore, loadStore: loadStore, saveStore: saveStore,
    historyFor: historyFor, findEntry: findEntry, recordShare: recordShare, entryStatus: entryStatus,
    rxKnown: rxKnown, rxRecord: rxRecord, acceptLink: acceptLink, rememberInbox: rememberInbox,
    markInboxOpened: markInboxOpened, removeInbox: removeInbox, inboxPayload: inboxPayload, inboxRecipeIds: inboxRecipeIds,
    entryPoints: entryPoints, onboardingDest: onboardingDest, finishSetup: finishSetup, sanitizePlan: sanitizePlan
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EdoShare = api;
})(typeof window !== 'undefined' ? window : globalThis);
