/* Edovita prototype, variant E: receiving without an inbox.
   - Received recipes, plan days and shopping lists live where they belong (Rezepte, Plan, Einkaufsliste).
   - A filter icon opens a sheet; selected filters show as chips. Tapping the chip text pauses a filter
     (chip stays, struck through), the X removes it. Works the same for every filter type.
   - A share link (QR) is stored on this device right away, survives onboarding, and lands on the shared item
     with only the sender filter active.
   - Take over: recipe into the plan (day + meal), shared plan meals one by one (overwrite or keep),
     shared shopping list with a quantity question. Removing anything shared asks first.
   - Infinite plan list, Fortschritt reached from Heute, language switchers in the header.
   Depends on EdoI18n, EdoShare (share-core.js), EdoShareData, EdoApp (app.js); EdoShareUI is used lazily.
   No network. No innerHTML: every text goes through textContent / setAttribute. Everything read from a link
   or from storage is validated in share-core.js before use. */
(function () {
  'use strict';
  var I = window.EdoI18n, S = window.EdoShare, D = window.EdoShareData, A = window.EdoApp;
  if (!I || !S || !D || !A) return;

  var T = function (k, v) { return I.t(k, v); };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var NS = 'http://www.w3.org/2000/svg';
  function mk(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; }
  function btn(cls, txt) { var b = mk('button', cls, txt); b.type = 'button'; return b; }
  function icon(name, cls) {
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'ic ' + (cls || '')); svg.setAttribute('aria-hidden', 'true');
    var u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#i-' + name); svg.appendChild(u); return svg;
  }
  function toast(msg) {
    var t = $('#toast'); if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(function () { t.hidden = true; }, 2600);
  }

  // ---------- storage (localStorage when available, otherwise memory until reload) ----------
  var mem = {};
  var storage = {
    getItem: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return has(mem, k) ? mem[k] : null; } },
    setItem: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
    removeItem: function (k) { try { window.localStorage.removeItem(k); } catch (e) { delete mem[k]; } }
  };

  // ---------- recipes and dates ----------
  var RECIPES = {};
  A.recipes().forEach(function (r) { if (has(D.RECIPE_ING, r.id)) RECIPES[r.id] = r; });
  var isKnown = function (id) { return typeof id === 'string' && has(RECIPES, id); };
  var title = function (id) { return A.recipeTitle(id); };
  var TODAY = A.todayIso();
  var MAIN_SLOTS = ['breakfast', 'lunch', 'dinner'];
  function utc(iso) { return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))); }
  var dayLong = function (iso) { return I.date(utc(iso), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); };
  var dayShort = function (iso) { return I.date(utc(iso), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); };
  var dayCompact = function (iso) {
    var t = utc(iso), wd = I.date(t, { weekday: 'short', timeZone: 'UTC' }).replace(/\.$/, '');
    return wd + ' ' + t.getUTCDate() + '.' + (t.getUTCMonth() + 1) + '.';
  };
  var diffDays = function (a, b) { return Math.round((utc(b) - utc(a)) / 86400000); };
  function relLabel(iso) {
    var d = diffDays(TODAY, iso);
    return d === 0 ? T('e.day.today') : d === -1 ? T('e.day.yesterday') : d === 1 ? T('e.day.tomorrow') : '';
  }
  function amountText(amt, unit) { return unit === 'pc' ? T('shop.pcs', { n: amt }) : I.num(amt, amt % 1 ? 1 : 0) + ' ' + unit; }
  var portionsText = function (n) { return T('sh.plan.portions', { n: n }); };

  // ---------- own plan, keyed by date ----------
  // { 'YYYY-MM-DD': { slot: { r, p } } }. Seeded from the demo plan, rebased so it starts two days before today.
  var OWN_PLAN_STORE = 'edovita.plan.v2';
  var MAX_PLAN_DAYS = 400;
  function sanitizeOwnPlan(raw) {
    var out = {}, n = 0;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    Object.keys(raw).forEach(function (date) {
      if (n >= MAX_PLAN_DAYS || !S.isIsoDate(date)) return;
      var day = raw[date], clean = {};
      if (!day || typeof day !== 'object' || Array.isArray(day)) return;
      S.SLOTS.forEach(function (s) {
        var it = has(day, s) ? day[s] : null;
        if (it && typeof it === 'object' && isKnown(it.r) && typeof it.p === 'number' && it.p >= 1 && it.p <= 8 && Math.floor(it.p) === it.p) clean[s] = { r: it.r, p: it.p };
      });
      if (Object.keys(clean).length) { out[date] = clean; n++; }
    });
    return out;
  }
  function demoPlan() {
    var out = {}, start = S.addDays(TODAY, -2);
    D.DEMO_PLAN.items.forEach(function (it) {
      if (!isKnown(it.r)) return;
      var date = S.addDays(start, it.i);
      (out[date] = out[date] || {})[it.s] = { r: it.r, p: it.p };
    });
    return out;
  }
  var ownPlan = (function () {
    var raw = null;
    try { raw = JSON.parse(storage.getItem(OWN_PLAN_STORE)); } catch (e) { raw = null; }
    return sanitizeOwnPlan(raw) || demoPlan();
  })();
  function saveOwnPlan() { try { storage.setItem(OWN_PLAN_STORE, JSON.stringify(ownPlan)); } catch (e) { /* memory only */ } }
  var ownAt = function (date, slot) { return has(ownPlan, date) && has(ownPlan[date], slot) ? ownPlan[date][slot] : null; };
  function setOwn(date, slot, r, p) { (ownPlan[date] = ownPlan[date] || {})[slot] = { r: r, p: p }; saveOwnPlan(); }

  // ---------- received shares ----------
  var received = S.loadReceived(storage);
  function saveReceived() { S.saveReceived(storage, received); }
  var senderOf = function (e) { return e.value.from || ''; };
  var senderLabel = function (name) { return name ? T('e.from', { name: name }) : T('e.from.unknown'); };
  function receivedOf(kinds) { return received.filter(function (e) { return kinds.indexOf(e.value.kind) !== -1; }); }
  function receivedMeals(e) {
    var res = S.resolve(e.value, isKnown);
    return res.meals.filter(function (m) { return m.date; });
  }

  // ---------- second language (food names only) ----------
  var LANG2_STORE = 'edovita.lang2';
  function catalogLangs() { return I.active().filter(function (c) { var r = I.res(c); return !!(r && r.recipes && r.recipes.ingredients); }); }
  // Prototype default: Portuguese, so the catalog pair Brokkoli / Brócolis is visible. "none" switches it off.
  var lang2 = (function () { var v = storage.getItem(LANG2_STORE); return v === 'none' || catalogLangs().indexOf(v) !== -1 ? v : 'pt'; })();
  function lang2Active() { return lang2 !== 'none' && lang2 !== I.lang(); }
  // Only catalog names (recipes.ingredients or the ing.<id> UI key of that language). Nothing is machine translated.
  function lang2Name(id) {
    if (!lang2Active() || typeof id !== 'string') return '';
    var r = I.res(lang2); if (!r) return '';
    var v = (r.recipes && r.recipes.ingredients && has(r.recipes.ingredients, id)) ? r.recipes.ingredients[id] : (r.ui && has(r.ui, 'ing.' + id) ? r.ui['ing.' + id] : '');
    return v && v !== A.ingredientName(id) ? v : '';
  }
  window.EdoLang2 = { name: lang2Name, code: function () { return lang2; } };

  // ---------- filters ----------
  // Recipes: filter model v2 in filter-core.js (FILTERS-SPEC.md, refs #129). Plan and Shopping list: «From <name>» only.
  var Core = window.EdoFilterCore, FACETS = window.EdoRecipeFacets || {};
  var NO_FACETS = { f: [], d: [], a: [] };
  var RF = 'rf|'; // chip-key prefix for recipe filters owned by filter-core.js
  var EXCL_STORE = 'edovita.filters.exclusions.v1';
  var EXCL_MAX = 2048; // bytes; the allow-listed payload is far smaller
  function emptyFilters() { return { rf: Core.empty(), from: null, paused: {}, landing: null }; }
  function loadExclusions() {
    var raw = storage.getItem(EXCL_STORE);
    if (!raw || raw.length > EXCL_MAX) { if (raw) storage.removeItem(EXCL_STORE); return Core.empty(); }
    var parsed;
    try { parsed = JSON.parse(raw); } catch (e) { storage.removeItem(EXCL_STORE); return Core.empty(); }
    return Core.exclusionsOnly(Core.sanitize(parsed));
  }
  function saveExclusions() {
    var s = Core.exclusionsOnly(F.rezepte.rf);
    if (Core.isEmpty(s)) { storage.removeItem(EXCL_STORE); return; }
    var json = JSON.stringify({ v: 1, tri: s.tri, allergen: s.allergen });
    if (json.length > EXCL_MAX) return;
    storage.setItem(EXCL_STORE, json);
  }
  var F = { rezepte: emptyFilters(), plan: emptyFilters(), einkauf: emptyFilters() };
  F.rezepte.rf = loadExclusions();
  var isPaused = function (f, key) { return key.indexOf(RF) === 0 ? !!f.rf.paused[key.slice(RF.length)] : !!f.paused[key]; };
  var fromOn = function (f) { return f.from !== null && !isPaused(f, 'from'); };
  var WITH_OWN = ['legumes'];
  var MEAL_SHORT = function (m) { return T('ef.meal.short.' + m); };
  function rfLabel(c) {
    if (c.type === 'meal') return c.ids.map(MEAL_SHORT).join(' + ');
    if (c.type === 'region') return c.ids.map(function (r) { return T('ef.region.' + r); }).join(' + ');
    if (c.type === 'kcal') return T('ef.kcal.chip', { from: c.ids[0], to: c.ids[1] });
    if (c.type === 'time') return T('ef.time.chip', { n: c.ids[0] });
    if (c.type === 'prop') return T('ef.prop.' + c.ids[0]);
    var name = T(c.type === 'allergen' ? 'ef.alg.' + c.ids[0] : 'ef.item.' + c.ids[0]);
    if (c.mode === 'in' && WITH_OWN.indexOf(c.ids[0]) !== -1) return T('ef.with.' + c.ids[0]); // German dative plural
    return T(c.mode === 'out' ? 'ef.without' : 'ef.with', { name: name });
  }
  // Chip list for one screen: { key, label, mode }
  function chipsOf(screen) {
    var f = F[screen], out = [];
    if (screen === 'rezepte') Core.chips(f.rf).forEach(function (c) { out.push({ key: RF + c.key, label: rfLabel(c), mode: c.mode }); });
    if (f.from !== null) out.push({ key: 'from', label: senderLabel(f.from), mode: 'in' });
    return out;
  }
  function togglePauseKey(screen, key) {
    var f = F[screen];
    if (key.indexOf(RF) === 0) Core.togglePause(f.rf, key.slice(RF.length));
    else if (f.paused[key]) delete f.paused[key]; else f.paused[key] = true;
  }
  function removeFilter(screen, key) {
    var f = F[screen];
    if (key.indexOf(RF) === 0) { Core.remove(f.rf, key.slice(RF.length)); if (screen === 'rezepte') saveExclusions(); return; }
    delete f.paused[key];
    if (key === 'from') { f.from = null; f.landing = null; }
  }
  function resetFilters(screen) { var f = F[screen]; f.rf = Core.empty(); f.from = null; f.landing = null; f.paused = {}; if (screen === 'rezepte') saveExclusions(); }
  // r from app.js: { id, meal, min, p, kcal, cui, has, saved }; facets come from data/recipe-facets.js (app catalog).
  function facetRecipe(r) {
    var x = has(FACETS, r.id) ? FACETS[r.id] : NO_FACETS;
    return { meal: r.meal, kcal: r.kcal, min: r.min, p: r.p, cui: r.cui, saved: !!r.saved, f: x.f, d: x.d, a: x.a };
  }
  // Recipe predicate used by app.js rlist(): paused filters are ignored, removed ones are gone.
  function recipeOk(r, state, from) {
    var f = F.rezepte;
    if (!Core.matches(facetRecipe(r), state || f.rf)) return false;
    var name = from === undefined ? (fromOn(f) ? f.from : null) : from;
    if (name !== null && !receivedRecipeFrom(r.id, name)) return false;
    return true;
  }
  function anyRecipeFilter() { return !Core.isEmpty(F.rezepte.rf) || F.rezepte.from !== null; }
  function receivedRecipeFrom(id, name) {
    return receivedOf(['recipe']).some(function (e) { return e.value.r === id && (name === null || senderOf(e) === name); });
  }
  function recipeBadge(id) {
    var e = receivedOf(['recipe']).filter(function (x) { return x.value.r === id; })[0];
    if (!e) return null;
    var c = mk('span', 'chip sm e-from'); c.appendChild(icon('users', 's')); c.appendChild(document.createTextNode(' ' + senderLabel(senderOf(e))));
    return c;
  }
  window.EdoFilters = { recipeOk: function (r) { return recipeOk(r); }, recipeBadge: recipeBadge, anyActive: anyRecipeFilter };

  // ---------- dialogs (same pattern as share-ui.js: focus trap, Escape, #app inert) ----------
  var dlg = null;
  function openDialog(labelId, opener, sheet) {
    closeDialog(true);
    var back = mk('div', 'sh-back' + (sheet ? ' e-sheetback' : '')), card = mk('div', 'sh-card' + (sheet ? ' e-sheet' : ''));
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', labelId);
    back.appendChild(card);
    back.addEventListener('click', function (e) { if (e.target === back) closeDialog(); });
    document.body.appendChild(back);
    var app = $('#app'); if (app) app.setAttribute('inert', '');
    dlg = { back: back, card: card, opener: opener || document.activeElement };
    document.addEventListener('keydown', onDlgKey, true);
    return card;
  }
  function closeDialog(silent) {
    if (!dlg) return;
    document.removeEventListener('keydown', onDlgKey, true);
    var d = dlg; dlg = null;
    if (d.back.parentNode) d.back.parentNode.removeChild(d.back);
    var app = $('#app'); if (app) app.removeAttribute('inert');
    if (!silent && d.opener && d.opener.isConnected && d.opener.focus) d.opener.focus({ preventScroll: true });
  }
  function onDlgKey(e) {
    if (!dlg) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDialog(); return; }
    if (e.key !== 'Tab') return;
    var f = $$('button, input, [tabindex="0"]', dlg.card).filter(function (x) { return !x.disabled && x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function dialogHead(card, text, id) {
    var row = mk('div', 'sh-head'), h = mk('h2', '', text); h.id = id; h.setAttribute('tabindex', '-1');
    var x = btn('sh-share'); x.setAttribute('aria-label', T('sh.close')); x.appendChild(icon('x'));
    x.addEventListener('click', function () { closeDialog(); });
    row.appendChild(h); row.appendChild(x); card.appendChild(row);
    return h;
  }
  // Confirm with a primary and a secondary action. opts: { title, lines[], ok, cancel, onOk, onCancel, danger }
  function confirmDialog(opts, opener) {
    var card = openDialog('eDlgT', opener);
    var h = dialogHead(card, opts.title, 'eDlgT');
    (opts.lines || []).forEach(function (l) { card.appendChild(mk('p', l.cls || '', l.text)); });
    var ok = btn('btn' + (opts.danger ? ' e-danger' : ''), opts.ok), cancel = btn('btn line', opts.cancel);
    ok.addEventListener('click', function () { closeDialog(true); if (opts.onOk) opts.onOk(); });
    cancel.addEventListener('click', function () { closeDialog(); if (opts.onCancel) opts.onCancel(); });
    card.appendChild(ok); card.appendChild(cancel);
    h.focus();
  }

  // ---------- filter sheet ----------
  function sendersFor(screen) {
    var kinds = screen === 'rezepte' ? ['recipe'] : screen === 'plan' ? ['day', 'week'] : ['list'];
    var out = [];
    receivedOf(kinds).forEach(function (e) { var n = senderOf(e); if (out.indexOf(n) === -1) out.push(n); });
    return out;
  }
  function openFilterSheet(screen, opener) {
    if (screen === 'rezepte') { openRecipeSheet(opener); return; }
    var card = openDialog('eFilT', opener, true), f = F[screen];
    function chip(label, on, onClick) {
      var b = btn('fchip' + (on ? ' on' : ''), label); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.addEventListener('click', function () { onClick(); draw(); renderAll(); });
      return b;
    }
    function group(name, nodes) {
      var g = mk('div', 'e-fgroup'); g.appendChild(mk('p', 'grph', name));
      var w = mk('div', 'filters'); w.setAttribute('role', 'group'); w.setAttribute('aria-label', name);
      nodes.forEach(function (n) { w.appendChild(n); }); g.appendChild(w); return g;
    }
    function draw() {
      card.textContent = '';
      var h = dialogHead(card, T('e.filter.title'), 'eFilT');
      var senders = sendersFor(screen);
      var fromNodes = senders.map(function (n) {
        return chip(senderLabel(n), f.from === n && !isPaused(f, 'from'), function () {
          if (f.from === n && !isPaused(f, 'from')) removeFilter(screen, 'from'); else { f.from = n; delete f.paused.from; }
        });
      });
      var g = group(T('e.filter.from'), fromNodes);
      if (!senders.length) g.appendChild(mk('p', 'cap', T('e.filter.from.none')));
      card.appendChild(g);
      card.appendChild(mk('p', 'cap', T('e.filter.only.from')));
      var done = btn('btn', T('e.filter.done')); done.addEventListener('click', function () { closeDialog(); });
      card.appendChild(done);
      return h;
    }
    draw().focus();
  }

  // Calories: checkbox «Kalorien eingrenzen»; when ticked, «von» and «bis» rows, each a slider plus a number field.
  // Slider and number field stay in sync. The number field commits on blur / Enter / change; invalid text reverts
  // to the last valid value. Values are clamped to the generated bounds; a crossing end pushes the other along
  // (filter-core.js setKcalEnd). Built once per sheet; refreshers update it in place so focus is kept.
  // getDraft() returns the sheet's current draft, so a reset that replaces the draft object (M1) is picked up.
  function kcalControl(getDraft, refresh, refreshers) { // refresh() re-runs every refresher, including sync()
    var draft = null; // set to getDraft() at the start of every event handler and sync
    var B = Core.kcalBounds();
    var sec = mk('section', 'e-fgroup'), hid = 'efg-kcal', h = mk('h3', 'grph', T('ef.g.kcal'));
    h.id = hid; sec.setAttribute('aria-labelledby', hid); sec.appendChild(h);
    var lab = mk('label', 'e-pastcheck ef-kcal-check');
    var cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = 'efKcalOn';
    lab.appendChild(cb); lab.appendChild(document.createTextNode(T('ef.kcal.limit')));
    sec.appendChild(lab);
    var box = mk('div', 'ef-kcal-rows'); box.id = 'efKcalRows';
    cb.setAttribute('aria-controls', box.id);
    var rows = {};
    ['from', 'to'].forEach(function (end) {
      var row = mk('div', 'ef-kcal-row');
      var l = mk('span', 'ef-kcal-lbl', T('ef.kcal.' + end)); l.id = 'efKcal-' + end + '-l'; l.setAttribute('aria-hidden', 'true');
      var rng = document.createElement('input'); rng.type = 'range'; rng.id = 'efKcal-' + end + '-r';
      rng.min = String(B.min); rng.max = String(B.max); rng.step = String(Core.KCAL_STEP);
      rng.setAttribute('aria-label', T('ef.kcal.' + end + '.slider'));
      var num = document.createElement('input'); num.type = 'number'; num.id = 'efKcal-' + end + '-n'; num.className = 'inp ef-kcal-num';
      num.min = String(B.min); num.max = String(B.max); num.step = '1';
      num.setAttribute('inputmode', 'numeric'); num.setAttribute('autocomplete', 'off'); num.setAttribute('enterkeyhint', 'done');
      num.setAttribute('aria-label', T('ef.kcal.' + end + '.input'));
      var unit = mk('span', 'ef-kcal-unit', 'kcal'); unit.setAttribute('aria-hidden', 'true');
      row.appendChild(l); row.appendChild(rng); row.appendChild(num); row.appendChild(unit);
      box.appendChild(row);
      rows[end] = { rng: rng, num: num };
      rng.addEventListener('input', function () {
        draft = getDraft();
        Core.setKcalEnd(draft, end, parseInt(rng.value, 10));
        sync(); refresh();
      });
      function commit() {
        draft = getDraft();
        var typed = num.value;
        if (typed === '' && num.validity && num.validity.badInput) typed = null; // e.g. "1e" or "-" in type=number
        var n = Core.parseKcalInput(typed);
        if (n !== null) Core.setKcalEnd(draft, end, n);
        num.value = String(draft.kcal[end]); // also on Enter while focused; invalid text reverts to the last valid value
        sync(); refresh();
      }
      num.addEventListener('change', commit);
      num.addEventListener('blur', commit);
      num.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
      });
      // Select the whole value only when the field receives focus (first tap, click or Tab), so typing replaces
      // it instead of appending. A later tap in the already focused field keeps the caret where the user taps, so
      // single digits can be edited. <input type=number> reports no selection positions, but select() still selects
      // all in Chrome, Firefox and Safari.
      var selectAll = function () { try { num.select(); } catch (x) { /* ignore */ } };
      num.addEventListener('pointerdown', function () { num.dataset.fresh = document.activeElement !== num ? '1' : ''; });
      num.addEventListener('focus', function () { num.dataset.fresh = '1'; setTimeout(selectAll, 0); });
      num.addEventListener('mouseup', function (e) {
        if (num.dataset.fresh === '1') { e.preventDefault(); selectAll(); }
        num.dataset.fresh = '';
      });
      num.addEventListener('blur', function () { num.dataset.fresh = ''; });
    });
    sec.appendChild(box);
    function sync() {
      draft = getDraft();
      var on = !!draft.kcal.on;
      cb.checked = on;
      box.hidden = !on;
      ['from', 'to'].forEach(function (end) {
        var v = draft.kcal[end], r = rows[end];
        r.rng.value = String(v);
        // The browser snaps an off-step value (e.g. typed 275, step 10) to the nearest step on the track; announce that.
        r.rng.setAttribute('aria-valuetext', T('ef.kcal.value', { n: r.rng.value }));
        if (document.activeElement !== r.num) r.num.value = String(v); // do not rewrite while the user is typing
      });
    }
    cb.addEventListener('change', function () { draft = getDraft(); Core.setKcalOn(draft, cb.checked); sync(); refresh(); });
    refreshers.push(sync); sync();
    return { sec: sec, commitAll: function () {
      draft = getDraft();
      ['from', 'to'].forEach(function (end) { var n = Core.parseKcalInput(rows[end].num.value); if (n !== null) Core.setKcalEnd(draft, end, n); });
      sync();
    } };
  }

  // Recipes: full filter sheet. Edits go to a draft; «Show N recipes» applies, X / Escape / backdrop discard.
  // Chips update in place (no re-render) so focus stays on the tapped chip.
  function openRecipeSheet(opener) {
    var f = F.rezepte, draft = Core.clone(f.rf), draftFrom = f.from, fromPaused = isPaused(f, 'from');
    var card = openDialog('eFilT', opener, true);
    card.classList.add('ef-sheet');
    var refreshers = [], applyBtn, liveCount;
    var all = A.recipes().filter(function (r) { return A.recipeAllowed(r.id); });
    function countNow() {
      var from = draftFrom !== null && !fromPaused ? draftFrom : null;
      return all.filter(function (r) { r.saved = A.isSaved(r.id); return recipeOk(r, draft, from); }).length;
    }
    function refresh() {
      refreshers.forEach(function (fn) { fn(); });
      var n = countNow();
      applyBtn.textContent = T('ef.apply', { n: n });
      applyBtn.classList.toggle('ef-zero', n === 0);
      liveCount.textContent = T('ef.live', { n: n });
    }
    // kind: 'toggle' (aria-pressed) or 'tri' (state in the accessible name and an icon)
    function chip(label, kind, getState, onTap, pausedKey) {
      var b = btn('fchip ef-chip'), ic = mk('span', 'ef-ic'), tx = mk('span', '', label);
      b.appendChild(ic); b.appendChild(tx);
      function upd() {
        var st = getState(), paused = !!(pausedKey && st && draft.paused[pausedKey]);
        b.classList.toggle('on', st === true || st === 'in');
        b.classList.toggle('out', st === 'out');
        b.classList.toggle('paused', paused);
        ic.textContent = '';
        if (st === 'in' || st === true) ic.appendChild(icon('check', 's'));
        else if (st === 'out') ic.appendChild(icon('x', 's'));
        var suffix = paused ? ' (' + T('ef.paused') + ')' : '';
        if (kind === 'tri') { b.removeAttribute('aria-pressed'); b.setAttribute('aria-label', T('ef.tri.aria', { name: label, state: T('ef.tri.state.' + (st || 'none')) }) + suffix); }
        else { b.setAttribute('aria-pressed', st ? 'true' : 'false'); if (suffix) b.setAttribute('aria-label', label + suffix); else b.removeAttribute('aria-label'); }
      }
      b.addEventListener('click', function () { onTap(); refresh(); });
      refreshers.push(upd); upd();
      return b;
    }
    function group(name, nodes, hint) {
      var g = mk('section', 'e-fgroup'), id = 'efg' + (group.n = (group.n || 0) + 1), h = mk('h3', 'grph', name);
      h.id = id; g.appendChild(h);
      if (hint) g.appendChild(mk('p', 'cap ef-hint', hint));
      var w = mk('div', 'filters'); w.setAttribute('role', 'group'); w.setAttribute('aria-labelledby', id);
      nodes.forEach(function (n) { w.appendChild(n); }); g.appendChild(w); return g;
    }
    var head = dialogHead(card, T('e.filter.title'), 'eFilT');
    liveCount = mk('p', 'ef-live'); liveCount.setAttribute('role', 'status'); liveCount.setAttribute('aria-live', 'polite');
    var body = mk('div', 'ef-body');
    body.appendChild(liveCount);
    body.appendChild(group(T('ef.g.meal'), Core.MEALS.map(function (m) {
      return chip(T('ef.meal.' + m), 'toggle', function () { return !!draft.meal[m]; }, function () { Core.toggleMeal(draft, m); }, 'meal');
    }), T('ef.g.meal.hint')));
    var kc = kcalControl(function () { return draft; }, function () { refresh(); }, refreshers);
    body.appendChild(kc.sec);
    body.appendChild(group(T('ef.g.time'), Core.TIME.map(function (n) {
      return chip(T('ef.time.chip', { n: n }), 'toggle', function () { return draft.time === n; }, function () { Core.setTime(draft, n); }, 'time');
    })));
    body.appendChild(group(T('ef.g.prop'), Core.PROPS.map(function (p) {
      return chip(T('ef.prop.' + p), 'toggle', function () { return !!draft.prop[p]; }, function () { Core.toggleProp(draft, p); }, 'prop:' + p);
    })));
    Core.TRI_GROUPS.forEach(function (g, gi) {
      body.appendChild(group(T('ef.g.' + g.id), g.items.map(function (i) {
        return chip(T('ef.item.' + i), 'tri', function () { return draft.tri[i] || null; }, function () { Core.cycleTri(draft, i); }, 'tri:' + i);
      }), gi === 0 ? T('ef.tri.hint') : null));
    });
    body.appendChild(group(T('ef.g.allergen'), Core.ALLERGENS.map(function (a) {
      return chip(T('ef.alg.' + a), 'tri', function () { return draft.allergen[a] ? 'out' : null; }, function () { Core.toggleAllergen(draft, a); }, 'allergen:' + a);
    }), T('ef.alg.hint')));
    body.appendChild(group(T('ef.g.region'), Core.REGION_IDS.map(function (r) {
      return chip(T('ef.region.' + r), 'toggle', function () { return !!draft.region[r]; }, function () { Core.toggleRegion(draft, r); }, 'region');
    })));
    var senders = sendersFor('rezepte');
    var fg = group(T('e.filter.from'), senders.map(function (n) {
      return chip(senderLabel(n), 'toggle', function () { return draftFrom === n && !fromPaused; }, function () {
        if (draftFrom === n && !fromPaused) draftFrom = null; else { draftFrom = n; fromPaused = false; }
      });
    }));
    if (!senders.length) fg.appendChild(mk('p', 'cap', T('e.filter.from.none')));
    body.appendChild(fg);
    card.appendChild(body);
    var foot = mk('div', 'ef-foot'), reset = btn('btn line', T('ef.reset'));
    applyBtn = btn('btn');
    reset.addEventListener('click', function () {
      // M1: discard kcal text that was typed but not committed. If the number field still has focus, its blur
      // (which commits) can fire after this handler; an emptied field is invalid, so that late commit changes nothing.
      $$('.ef-kcal-num', card).forEach(function (n) { n.value = ''; });
      draft = Core.empty(); draftFrom = null; fromPaused = false; refresh();
    });
    applyBtn.addEventListener('click', function () {
      kc.commitAll(); // a typed calorie value that was not blurred yet
      f.rf = draft;
      if (draftFrom !== f.from || (draftFrom !== null && !fromPaused && isPaused(f, 'from'))) {
        if (draftFrom === null) removeFilter('rezepte', 'from'); else { f.from = draftFrom; delete f.paused.from; }
      }
      saveExclusions();
      closeDialog(); renderAll();
    });
    foot.appendChild(reset); foot.appendChild(applyBtn); card.appendChild(foot);
    refresh();
    head.focus();
  }

  // ---------- chips at the top of a screen ----------
  var CHIP_MAX = 4; // more chips collapse into one «+N» button that opens the sheet
  function renderChips(screen) {
    var host = $('[data-e-chips="' + screen + '"]'); if (!host) return;
    host.textContent = '';
    var list = chipsOf(screen), shown = list.length > CHIP_MAX + 1 ? list.slice(0, CHIP_MAX) : list;
    shown.forEach(function (c) {
      var paused = isPaused(F[screen], c.key);
      var w = mk('span', 'e-chip' + (paused ? ' paused' : '') + (c.mode === 'out' ? ' out' : ''));
      var t = btn('e-chip-t', c.label);
      t.setAttribute('aria-pressed', paused ? 'false' : 'true');
      t.setAttribute('aria-label', T(paused ? 'e.chip.resume' : 'e.chip.pause', { name: c.label }));
      t.addEventListener('click', function () { togglePauseKey(screen, c.key); renderAll(); });
      var x = btn('e-chip-x'); x.setAttribute('aria-label', T('e.chip.remove', { name: c.label })); x.appendChild(icon('x', 's'));
      x.addEventListener('click', function () { removeFilter(screen, c.key); renderAll(); var fb = $('[data-e-filter="' + screen + '"]'); if (fb) fb.focus({ preventScroll: true }); });
      w.appendChild(t); w.appendChild(x); host.appendChild(w);
    });
    if (shown.length < list.length) {
      var more = btn('e-chip-more', T('ef.more', { n: list.length - shown.length }));
      more.setAttribute('data-e-filter', screen);
      more.setAttribute('aria-label', T('ef.more.aria', { n: list.length - shown.length }));
      host.appendChild(more);
    }
    var fb = $('[data-e-filter="' + screen + '"].e-filterbtn');
    if (fb) {
      var n = list.filter(function (c) { return !isPaused(F[screen], c.key); }).length;
      fb.setAttribute('aria-label', list.length ? T('e.filter.open.n', { n: n }) : T('e.filter.open'));
      fb.classList.toggle('on', n > 0);
      var badge = fb.querySelector('.e-fbadge');
      if (!badge) { badge = mk('span', 'e-fbadge'); badge.setAttribute('aria-hidden', 'true'); fb.appendChild(badge); }
      badge.textContent = n ? String(n) : '';
      badge.hidden = !n;
    }
  }
  // QR / share-link hint: reflects whether the sender filter is active, paused or gone.
  function renderLandingHint(screen) {
    var box = $('[data-e-landing="' + screen + '"]'); if (!box) return;
    var f = F[screen];
    box.textContent = '';
    box.hidden = !(f.landing && f.from !== null);
    if (box.hidden) return;
    var paused = isPaused(f, 'from'), name = senderLabel(f.from);
    box.classList.toggle('paused', paused);
    box.appendChild(icon(paused ? 'pause' : 'qr'));
    var g = mk('span', 'grow');
    g.appendChild(mk('b', '', T('e.landing.title')));
    g.appendChild(mk('span', '', T(paused ? 'e.landing.paused.' + screen : 'e.landing.active.' + screen, { name: name })));
    // The sender name comes from the link and is not checked: one short line, same text as the old inbox.
    g.appendChild(mk('small', 'e-unverified', T('sh.rx.unverified')));
    box.appendChild(g);
  }

  // ---------- Rezepte: received recipes with actions when the sender filter is on ----------
  function recipeCard(e, featured) {
    var r = RECIPES[e.value.r], c = mk('div', 'card stack e-recv' + (featured ? ' e-feat' : ''));
    var top = mk('div', 'row sp top');
    var h = mk(featured ? 'h2' : 'h3', 'grow'), tb = btn('e-titlelink', title(r.id)); tb.setAttribute('data-go', 'rezept?r=' + r.id); h.appendChild(tb);
    top.appendChild(h); c.appendChild(top);
    var chip = mk('span', 'chip sm e-from'); chip.appendChild(icon('users', 's')); chip.appendChild(document.createTextNode(' ' + senderLabel(senderOf(e))));
    c.appendChild(chip);
    c.appendChild(mk('p', 'cap', T('recipe.min', { n: r.min }) + ' · ' + T('recipe.kcal', { n: r.kcal }) + ' · ' + portionsText(e.value.p)));
    var row = mk('div', 'e-actions');
    var take = btn('btn sm'); take.appendChild(icon('cal', 's')); take.appendChild(document.createTextNode(' ' + T('e.take.recipe')));
    take.addEventListener('click', function () { openRecipeTakeOver(e, take); });
    var del = btn('btn line sm', T('e.remove')); del.addEventListener('click', function () { confirmRemove(e, null, del); });
    row.appendChild(take); row.appendChild(del); c.appendChild(row);
    return c;
  }
  function renderRecipesE() {
    var box = $('#eRecvRecipes'); if (!box) return;
    box.textContent = '';
    var f = F.rezepte, on = fromOn(f);
    $$('[data-e-own="rezepte"]').forEach(function (el) { el.hidden = on; });
    if (!on) { box.hidden = true; return; }
    box.hidden = false;
    var list = receivedOf(['recipe']).filter(function (e) {
      var r = RECIPES[e.value.r];
      return r && senderOf(e) === f.from && recipeOk({ id: r.id, meal: r.meal, min: r.min, p: r.p, kcal: r.kcal, cui: r.cui, has: r.has, saved: A.isSaved(r.id) });
    });
    if (f.landing) list.sort(function (a, b) { return (b.sid === f.landing) - (a.sid === f.landing); });
    list.forEach(function (e, i) { box.appendChild(recipeCard(e, i === 0)); });
    if (!list.length) box.appendChild(mk('div', 'card mint', T('e.recv.none.recipe')));
  }

  // ---------- recipe detail (#/rezept?r=<id>) ----------
  function detailId() {
    var m = /^#\/rezept\?r=([a-z0-9_]{1,40})$/.exec(location.hash || '');
    return m && isKnown(m[1]) ? m[1] : null;
  }
  function renderDetail() {
    var box = $('#eRxBody'), h = $('#eRxTitle'), sub = $('#eRxSub'); if (!box) return;
    box.textContent = ''; h.textContent = ''; sub.textContent = '';
    var id = detailId();
    if (!id) { box.appendChild(mk('div', 'card mint', T('e.rx.unknown'))); return; }
    var r = RECIPES[id], e = receivedOf(['recipe']).filter(function (x) { return x.value.r === id; })[0];
    var portions = e ? e.value.p : 2;
    h.textContent = title(id); // recipe title stays in the main language
    sub.textContent = T('recipe.min', { n: r.min }) + ' · ' + T('recipe.kcal', { n: r.kcal });
    if (e) { var chip = mk('span', 'chip e-from'); chip.appendChild(icon('users', 's')); chip.appendChild(document.createTextNode(' ' + senderLabel(senderOf(e)))); box.appendChild(chip); }
    var card = mk('div', 'card stack');
    card.appendChild(mk('h2', '', T('e.rx.ingredients', { portions: portionsText(portions) })));
    D.RECIPE_ING[id].forEach(function (x) {
      var row = mk('div', 'e-ing'), nm = mk('span', 'grow');
      nm.appendChild(mk('b', '', A.ingredientName(x.i)));
      var sec = lang2Name(x.i);
      if (sec) { var s = mk('span', 'e-second-inline', ' · ' + sec); s.setAttribute('lang', lang2); nm.appendChild(s); }
      row.appendChild(nm);
      row.appendChild(mk('span', 'kc', amountText(Math.round(x.a * portions * 10) / 10, x.u)));
      card.appendChild(row);
    });
    box.appendChild(card);
    box.appendChild(mk('p', 'cap', T('e.rx.nosteps')));
    var take = btn('btn'); take.appendChild(icon('cal', 's')); take.appendChild(document.createTextNode(' ' + T('e.take.recipe')));
    take.addEventListener('click', function () { openRecipeTakeOver(e || { sid: null, value: { kind: 'recipe', r: id, p: portions } }, take); });
    box.appendChild(take);
    if (e) { var del = btn('btn line', T('e.remove')); del.addEventListener('click', function () { confirmRemove(e, null, del, function () { location.hash = '#/rezepte'; }); }); box.appendChild(del); }
  }

  // ---------- take over: recipe into the plan (day + meal picker) ----------
  function openRecipeTakeOver(e, opener) {
    var id = e.value.r, r = RECIPES[id];
    var pick = { date: TODAY, slot: S.SLOTS.indexOf(r.meal) !== -1 ? r.meal : 'dinner' };
    var card = openDialog('eTakeT', opener);
    function draw() {
      card.textContent = '';
      var h = dialogHead(card, T('e.take.recipe'), 'eTakeT');
      card.appendChild(mk('p', 'sub', title(id) + (e.sid ? ' · ' + senderLabel(senderOf(e)) : '')));
      card.appendChild(mk('p', 'sh-lbl', T('e.take.pickday')));
      var days = mk('div', 'e-days'); days.setAttribute('role', 'group'); days.setAttribute('aria-label', T('e.take.pickday'));
      for (var i = 0; i < 7; i++) (function (date) {
        var rel = relLabel(date), b = btn('e-daypick' + (pick.date === date ? ' on' : ''));
        b.setAttribute('aria-pressed', pick.date === date ? 'true' : 'false');
        b.appendChild(mk('b', '', dayShort(date))); if (rel) b.appendChild(mk('small', '', rel));
        var o = ownAt(date, pick.slot); if (o) b.appendChild(mk('small', 'e-taken', T('e.take.filled')));
        b.addEventListener('click', function () { pick.date = date; draw(); });
        days.appendChild(b);
      })(S.addDays(TODAY, i));
      card.appendChild(days);
      card.appendChild(mk('p', 'sh-lbl', T('e.take.pickmeal')));
      var slots = mk('div', 'filters'); slots.setAttribute('role', 'group'); slots.setAttribute('aria-label', T('e.take.pickmeal'));
      S.SLOTS.forEach(function (s) {
        var b = btn('fchip' + (pick.slot === s ? ' on' : ''), T(s === 'snack' ? 'meal.snack' : 'meal.' + s)); b.setAttribute('aria-pressed', pick.slot === s ? 'true' : 'false');
        b.addEventListener('click', function () { pick.slot = s; draw(); }); slots.appendChild(b);
      });
      card.appendChild(slots);
      var ok = btn('btn', T('e.take.ok')), cancel = btn('btn line', T('sh.btn.cancel'));
      ok.addEventListener('click', function () { closeDialog(true); placeMeal(pick.date, pick.slot, id, e.value.p, senderOf(e), opener); });
      cancel.addEventListener('click', function () { closeDialog(); });
      card.appendChild(ok); card.appendChild(cancel);
      return h;
    }
    draw().focus();
  }
  // Writes one meal into the own plan; asks first when the slot already holds another recipe.
  function placeMeal(date, slot, id, p, from, opener) {
    var cur = ownAt(date, slot);
    var write = function () { setOwn(date, slot, id, p); renderAll(); toast(T('e.take.done', { name: title(id), when: dayShort(date), slot: T(slot === 'snack' ? 'meal.snack' : 'meal.' + slot) })); };
    if (!cur || cur.r === id) { write(); return; }
    confirmDialog({
      title: T('e.conflict.title'),
      lines: [
        { text: T('e.conflict.own', { when: dayLong(date), slot: T(slot === 'snack' ? 'meal.snack' : 'meal.' + slot), name: title(cur.r) }) },
        { text: T('e.conflict.new', { from: from ? from : T('e.from.unknown.short'), name: title(id) }) },
        { text: T('e.conflict.ask'), cls: 'cap' }
      ],
      ok: T('e.conflict.overwrite'), cancel: T('e.conflict.keep'),
      onOk: write, onCancel: function () { toast(T('e.conflict.kept')); }
    }, opener);
  }

  // ---------- remove anything shared (always asks first) ----------
  // dayDate: for plan shares, remove only that day; otherwise the whole share.
  function confirmRemove(e, dayDate, opener, after) {
    var k = e.value.kind, from = senderLabel(senderOf(e));
    var what = k === 'recipe' ? T('e.remove.what.recipe', { name: title(e.value.r) }) : k === 'list' ? T('e.remove.what.list') : T('e.remove.what.day', { when: dayLong(dayDate) });
    confirmDialog({
      title: T('e.remove.title'),
      lines: [{ text: T('e.remove.text', { what: what, from: from }) }, { text: T('e.remove.note'), cls: 'cap' }],
      ok: T('e.remove'), cancel: T('sh.btn.cancel'), danger: true,
      onOk: function () {
        if (dayDate && (k === 'day' || k === 'week' || k === 'dates')) removeSharedDay(e, dayDate); else received = S.removeReceived(received, e.sid);
        saveReceived();
        ['rezepte', 'plan', 'einkauf'].forEach(function (s) { if (F[s].from !== null && !sendersFor(s).some(function (n) { return n === F[s].from; })) removeFilter(s, 'from'); });
        renderAll(); toast(T('e.remove.done'));
        if (after) after();
      }
    }, opener);
  }
  function removeSharedDay(e, date) {
    var v = e.value;
    if (v.kind === 'day') { received = S.removeReceived(received, e.sid); return; }
    var next;
    if (v.kind === 'dates') {
      var di = v.dates.indexOf(date);
      if (di < 0) return;
      var dates = v.dates.filter(function (_, i) { return i !== di; });
      var dItems = v.items.filter(function (x) { return x.i !== di; }).map(function (x) {
        return { i: x.i > di ? x.i - 1 : x.i, s: x.s, r: x.r, p: x.p };
      });
      if (!dates.length || !dItems.length) { received = S.removeReceived(received, e.sid); return; }
      next = { v: 1, kind: 'dates', sid: v.sid, rev: v.rev, dates: dates, items: dItems };
    } else {
      var idx = diffDays(v.start, date);
      var items = v.items.filter(function (x) { return x.i !== idx; });
      if (!items.length) { received = S.removeReceived(received, e.sid); return; }
      next = { v: 1, kind: 'week', sid: v.sid, rev: v.rev, start: v.start, days: v.days, items: items };
    }
    if (v.from) next.from = v.from;
    if (!S.validate(next).ok) { received = S.removeReceived(received, e.sid); return; }
    e.value = next;
  }

  // ---------- infinite plan ----------
  var range = { from: S.addDays(TODAY, -14), to: S.addDays(TODAY, 21) };
  var RANGE_LIMIT = 365;
  function sharedByDate(nameFilter) {
    var map = {};
    receivedOf(['day', 'week', 'dates']).forEach(function (e) {
      if (nameFilter !== null && senderOf(e) !== nameFilter) return;
      receivedMeals(e).forEach(function (m) { (map[m.date] = map[m.date] || []).push({ e: e, m: m }); });
    });
    return map;
  }
  function mealRow(slot, it, extra) {
    var row = mk('div', 'e-meal'), g = mk('div', 'grow');
    g.appendChild(mk('small', 'tg', T(slot === 'snack' ? 'meal.snack' : 'meal.' + slot)));
    g.appendChild(mk('b', 'nm', it ? title(it.r) : T('e.plan.empty')));
    if (it) g.appendChild(mk('small', 'cap', portionsText(it.p)));
    if (!it) row.classList.add('empty');
    row.appendChild(icon(it ? 'utensils' : 'plus'));
    row.appendChild(g);
    if (extra) row.appendChild(extra);
    return row;
  }
  function sharedBlock(date, entries) {
    var bySender = {};
    entries.forEach(function (x) { var n = senderOf(x.e); (bySender[n] = bySender[n] || []).push(x); });
    var out = [];
    Object.keys(bySender).forEach(function (n) {
      var list = bySender[n].sort(function (a, b) { return S.SLOTS.indexOf(a.m.s) - S.SLOTS.indexOf(b.m.s); });
      var w = mk('div', 'e-shared');
      var hr = mk('div', 'row sp');
      var chip = mk('span', 'chip sm e-from'); chip.appendChild(icon('users', 's')); chip.appendChild(document.createTextNode(' ' + senderLabel(n)));
      hr.appendChild(chip); hr.appendChild(mk('span', 'cap', T('e.plan.viewonly')));
      w.appendChild(hr);
      list.forEach(function (x) {
        var own = ownAt(date, x.m.s), done = own && own.r === x.m.r;
        var b;
        if (done) { b = mk('span', 'chip sm ok', T('e.plan.taken')); }
        else {
          b = btn('btn sm e-takeone', T('e.plan.take'));
          b.setAttribute('aria-label', T('e.plan.take.aria', { name: title(x.m.r), slot: T('meal.' + x.m.s) }));
          b.addEventListener('click', function () { placeMeal(date, x.m.s, x.m.r, x.m.p, n, b); });
        }
        var row = mealRow(x.m.s, { r: x.m.r, p: x.m.p }, b);
        if (own && !done) row.appendChild(mk('small', 'e-ownnote', T('e.plan.ownhas', { name: title(own.r) })));
        w.appendChild(row);
      });
      var del = btn('btn line sm', T('e.plan.removeday'));
      del.addEventListener('click', function () { confirmRemove(list[0].e, date, del); });
      w.appendChild(del);
      out.push(w);
    });
    return out;
  }
  function dayCard(date, shared, ownVisible) {
    var c = mk('section', 'card e-day' + (date === TODAY ? ' today' : '')); c.setAttribute('data-date', date);
    var head = mk('div', 'e-dayhead row sp');
    var hg = mk('div'); hg.appendChild(mk('h2', '', dayLong(date)));
    var rel = relLabel(date); if (rel) hg.appendChild(mk('small', 'cap', rel));
    head.appendChild(hg);
    if (ownVisible && diffDays(TODAY, date) >= 0) {
      var sb = btn('e-sharebtn'); sb.setAttribute('aria-label', T('e.plan.share.aria', { when: dayLong(date) })); sb.appendChild(icon('link', 's'));
      sb.appendChild(document.createTextNode(' ' + T('e.plan.share')));
      sb.addEventListener('click', function () { openPlanShare(date, sb); });
      head.appendChild(sb);
    }
    c.appendChild(head);
    if (ownVisible) {
      var day = has(ownPlan, date) ? ownPlan[date] : {};
      MAIN_SLOTS.forEach(function (s) { c.appendChild(mealRow(s, day[s] || null)); });
      if (day.snack) c.appendChild(mealRow('snack', day.snack));
    }
    if (shared && shared.length) sharedBlock(date, shared).forEach(function (n) { c.appendChild(n); });
    return c;
  }
  function renderPlanE(scrollToToday) {
    var box = $('#ePlanList'); if (!box) return;
    var f = F.plan, on = fromOn(f);
    box.textContent = '';
    var shared = sharedByDate(on ? f.from : null);
    if (on) {
      var dates = Object.keys(shared).sort();
      if (!dates.length) box.appendChild(mk('div', 'card mint', T('e.recv.none.plan')));
      dates.forEach(function (d) { box.appendChild(dayCard(d, shared[d], false)); });
      return;
    }
    var top = btn('btn line sm e-more', T('e.plan.earlier')); top.addEventListener('click', function () { extend(-14); });
    if (diffDays(range.from, TODAY) < RANGE_LIMIT) box.appendChild(top);
    for (var d = range.from; d <= range.to; d = S.addDays(d, 1)) box.appendChild(dayCard(d, shared[d] || null, true));
    var bottom = btn('btn line sm e-more', T('e.plan.later')); bottom.addEventListener('click', function () { extend(14); });
    if (diffDays(TODAY, range.to) < RANGE_LIMIT) box.appendChild(bottom);
    if (scrollToToday) scrollPlanTo(TODAY, true);
  }
  function extend(n) {
    var body = planBody(), anchor = n < 0 ? $('#ePlanList .e-day') : null, before = anchor ? anchor.getBoundingClientRect().top : 0;
    if (n < 0) range.from = S.addDays(range.from, n); else range.to = S.addDays(range.to, n);
    renderPlanE(false);
    if (anchor && body) { var again = $('#ePlanList .e-day[data-date="' + anchor.getAttribute('data-date') + '"]'); if (again) body.scrollTop += again.getBoundingClientRect().top - before; }
  }
  function planBody() { var s = $('#plan'); return s ? s.querySelector(':scope > .screen-body') : null; }
  // Today starts near the top with a slice of yesterday visible above it.
  function scrollPlanTo(date, peek) {
    var body = planBody(), card = $('#ePlanList .e-day[data-date="' + date + '"]');
    if (!body || !card) return;
    var delta = card.getBoundingClientRect().top - body.getBoundingClientRect().top;
    body.scrollTop += delta - (peek ? 72 : 8);
  }
  // Infinite feel: extend automatically near the ends while scrolling.
  function onPlanScroll() {
    var body = planBody(); if (!body || fromOn(F.plan)) return;
    if (body.scrollTop + body.clientHeight > body.scrollHeight - 160 && diffDays(TODAY, range.to) < RANGE_LIMIT) extend(14);
    else if (body.scrollTop < 60 && diffDays(range.from, TODAY) < RANGE_LIMIT) extend(-14);
  }

  // ---------- sharing a plan: all planned days (default), one day, or 2 to 7 days from the chosen day ----------
  function daysWithDishes() {
    return Object.keys(ownPlan).filter(function (d) {
      if (!S.isIsoDate(d)) return false;
      var day = ownPlan[d];
      return S.SLOTS.some(function (s) { return day[s] && day[s].r; });
    }).sort();
  }
  function rangeTarget(start, n) {
    var items = [];
    for (var i = 0; i < n; i++) {
      var date = S.addDays(start, i), day = has(ownPlan, date) ? ownPlan[date] : {};
      S.SLOTS.forEach(function (s) { if (day[s]) items.push({ i: i, s: s, r: day[s].r, p: day[s].p }); });
    }
    if (n === 1) return { kind: 'day', spec: { date: start, items: items.map(function (x) { return { s: x.s, r: x.r, p: x.p }; }) } };
    return { kind: 'week', spec: { start: start, days: n, items: items } };
  }
  function datesTarget(includePast, fromDate) {
    var pick = S.pickNearestDates(daysWithDishes(), TODAY, S.MAX_DATES, includePast, fromDate);
    var items = [];
    pick.dates.forEach(function (date, i) {
      var day = ownPlan[date] || {};
      S.SLOTS.forEach(function (s) { if (day[s]) items.push({ i: i, s: s, r: day[s].r, p: day[s].p }); });
    });
    return { kind: 'dates', spec: { dates: pick.dates, items: items }, omitted: pick.omitted };
  }
  function openPlanShare(start, opener) {
    var mode = 'all', includePast = false, fromDate = '', card = openDialog('ePsT', opener);
    var clampN = function (k) { return k === 1 || (k >= S.MIN_RANGE_DAYS && k <= S.MAX_RANGE_DAYS && Math.floor(k) === k) ? k : 1; };
    function currentTarget() { return mode === 'all' ? datesTarget(includePast, fromDate) : rangeTarget(start, mode); }
    function draw() {
      card.textContent = '';
      var h = dialogHead(card, T('e.ps.title'), 'ePsT');
      if (mode !== 'all') card.appendChild(mk('p', 'sub', T('e.ps.from', { when: dayLong(start) })));
      card.appendChild(mk('p', 'sh-lbl', T('e.ps.duration')));
      var sel = document.createElement('select');
      sel.className = 'e-durselect';
      sel.id = 'ePsDuration';
      sel.setAttribute('aria-label', T('e.ps.duration'));
      var opts = [['all', T('e.ps.all')], ['1', start === TODAY ? T('e.ps.today') : T('e.ps.oneday')]];
      var k;
      for (k = S.MIN_RANGE_DAYS; k <= S.MAX_RANGE_DAYS; k++) opts.push([String(k), T('e.ps.days', { n: k })]);
      opts.forEach(function (pair) {
        var o = document.createElement('option');
        o.value = pair[0];
        o.textContent = pair[1];
        sel.appendChild(o);
      });
      sel.value = mode === 'all' ? 'all' : String(mode);
      sel.addEventListener('change', function () {
        mode = sel.value === 'all' ? 'all' : clampN(parseInt(sel.value, 10));
        draw();
        var again = card.querySelector('#ePsDuration');
        if (again) again.focus({ preventScroll: true });
      });
      card.appendChild(sel);
      if (mode === 'all') {
        var lab = mk('label', 'e-pastcheck');
        lab.setAttribute('for', 'ePsPast');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.id = 'ePsPast';
        cb.checked = includePast;
        cb.addEventListener('change', function () {
          includePast = !!cb.checked;
          draw();
          var again = card.querySelector('#ePsPast');
          if (again) again.focus({ preventScroll: true });
        });
        lab.appendChild(cb);
        lab.appendChild(document.createTextNode(T('e.ps.includePast')));
        card.appendChild(lab);
        if (includePast) {
        var fromChk = S.sanitizeShareFromDate(fromDate, TODAY);
        var row = mk('div', 'e-fromdate');
        var fl = mk('label', '', T('e.ps.ab'));
        fl.setAttribute('for', 'ePsFrom');
        var inp = document.createElement('input');
        inp.type = 'date';
        inp.id = 'ePsFrom';
        inp.setAttribute('max', TODAY);
        inp.setAttribute('min', '2000-01-01');
        inp.value = fromChk.value || '';
        inp.addEventListener('change', function () {
          fromDate = inp.value || '';
          draw();
          var again = card.querySelector('#ePsFrom');
          if (again) again.focus({ preventScroll: true });
        });
        row.appendChild(fl);
        row.appendChild(inp);
        card.appendChild(row);
        if (!fromChk.ok) card.appendChild(mk('p', 'sh-err', T('e.ps.fromDate.invalid')));
        }
      }
      var t = currentTarget(), cnt = t.spec.items.length, nDays = mode === 'all' ? t.spec.dates.length : mode;
      if (mode === 'all') card.appendChild(mk('p', 'cap', T('e.ps.sum.all', { n: nDays, m: cnt })));
      else if (mode === 1) card.appendChild(mk('p', 'cap', T('e.ps.sum1', { n: cnt })));
      else card.appendChild(mk('p', 'cap', T('e.ps.sum', { a: dayShort(start), b: dayShort(S.addDays(start, mode - 1)), n: cnt })));
      if (mode === 'all' && t.omitted && t.omitted.length) {
        card.appendChild(mk('p', 'cap', T('e.ps.omitted', { days: t.omitted.map(dayCompact).join(', ') })));
      }
      var go = btn('btn', T('e.ps.next')); go.disabled = cnt === 0;
      if (!cnt) card.appendChild(mk('p', 'sh-err', T(mode === 'all' ? 'e.ps.empty.all' : 'e.ps.empty')));
      go.addEventListener('click', function () {
        var next = currentTarget();
        if (!next.spec.items.length) return;
        closeDialog(true);
        if (window.EdoShareUI && window.EdoShareUI.openShare) window.EdoShareUI.openShare(next, opener);
      });
      var cancel = btn('btn line', T('sh.btn.cancel')); cancel.addEventListener('click', function () { closeDialog(); });
      card.appendChild(go); card.appendChild(cancel);
      return h;
    }
    draw().focus();
  }

  // ---------- Einkaufsliste: received lists, quantity check, list sharing ----------
  function lineRow(x) {
    var row = mk('div', 'e-line'), g = mk('span', 'grow');
    g.appendChild(mk('span', 'nm', A.ingredientName(x.i)));
    var sec = lang2Name(x.i); if (sec) { var s = mk('small', 'e-second', sec); s.setAttribute('lang', lang2); g.appendChild(s); }
    row.appendChild(g); row.appendChild(mk('span', 'kc', amountText(x.a, x.u)));
    return row;
  }
  function listCard(e) {
    var c = mk('div', 'card stack e-recv');
    var chip = mk('span', 'chip sm e-from'); chip.appendChild(icon('users', 's')); chip.appendChild(document.createTextNode(' ' + senderLabel(senderOf(e))));
    var hr = mk('div', 'row sp'); hr.appendChild(mk('h2', '', T('e.list.title'))); hr.appendChild(chip); c.appendChild(hr);
    var lines = mk('div', 'e-lines'); e.value.items.forEach(function (x) { lines.appendChild(lineRow(x)); }); c.appendChild(lines);
    var take = btn('btn'); take.appendChild(icon('cart', 's')); take.appendChild(document.createTextNode(' ' + T('e.list.take')));
    take.addEventListener('click', function () { openListTakeOver(e, take); });
    var del = btn('btn line', T('e.list.remove')); del.addEventListener('click', function () { confirmRemove(e, null, del); });
    c.appendChild(take); c.appendChild(del);
    return c;
  }
  function renderShopE() {
    var box = $('#eRecvLists'); if (!box) return;
    box.textContent = '';
    var f = F.einkauf, on = fromOn(f);
    $$('[data-e-own="einkauf"]').forEach(function (el) { el.hidden = on; });
    var list = receivedOf(['list']).filter(function (e) { return !on || senderOf(e) === f.from; });
    if (on && f.landing) list.sort(function (a, b) { return (b.sid === f.landing) - (a.sid === f.landing); });
    list.forEach(function (e) { box.appendChild(listCard(e)); });
    if (on && !list.length) box.appendChild(mk('div', 'card mint', T('e.recv.none.list')));
  }
  // Before adding: lines already on the own list ask "keep" or "add on top". Unknown ingredients are skipped and counted.
  function openListTakeOver(e, opener) {
    var own = A.shopLines(), choice = {}, conflicts = [], plain = [], skipped = 0;
    e.value.items.forEach(function (x) {
      if (!has(D.ING_GROUP, x.i)) { skipped++; return; }
      var mine = own.filter(function (o) { return o.id === x.i && o.unit === x.u; })[0];
      if (mine) { conflicts.push({ x: x, mine: mine }); choice[x.i + '|' + x.u] = 'keep'; } else plain.push(x);
    });
    function apply() {
      var add = plain.slice();
      conflicts.forEach(function (c) { if (choice[c.x.i + '|' + c.x.u] === 'add') add.push(c.x); });
      var n = A.addShopIngredients(add.map(function (x) { return { id: x.i, grp: D.ING_GROUP[x.i], amt: x.a, unit: x.u }; }));
      renderAll();
      toast(T('e.list.done', { n: n }) + (skipped ? ' ' + T('e.list.skipped', { n: skipped }) : ''));
    }
    if (!conflicts.length) { apply(); return; }
    var card = openDialog('eQtyT', opener);
    function draw() {
      card.textContent = '';
      var h = dialogHead(card, T('e.qty.title'), 'eQtyT');
      conflicts.forEach(function (c) {
        var name = A.ingredientName(c.x.i), key = c.x.i + '|' + c.x.u;
        var sum = Math.round((c.mine.amt + c.x.a) * 10) / 10;
        var box = mk('div', 'e-qty');
        box.appendChild(mk('p', '', T('e.qty.text', { mine: amountText(c.mine.amt, c.x.u), theirs: amountText(c.x.a, c.x.u), name: name, from: senderLabel(senderOf(e)) })));
        var g = mk('div', 'e-qtyopts'); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', name);
        [['keep', T('e.qty.keep', { amt: amountText(c.mine.amt, c.x.u), name: name }), T('e.qty.keep.x')],
         ['add', T('e.qty.add', { amt: amountText(sum, c.x.u), name: name }), T('e.qty.add.x', { theirs: amountText(c.x.a, c.x.u), sum: amountText(sum, c.x.u) })]].forEach(function (o) {
          var b = btn('e-opt' + (choice[key] === o[0] ? ' on' : '')); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', choice[key] === o[0] ? 'true' : 'false');
          b.appendChild(mk('b', '', o[1])); b.appendChild(mk('small', '', o[2]));
          b.addEventListener('click', function () { choice[key] = o[0]; draw(); });
          g.appendChild(b);
        });
        box.appendChild(g); card.appendChild(box);
      });
      if (plain.length) card.appendChild(mk('p', 'cap', T('e.qty.rest', { names: plain.map(function (x) { return A.ingredientName(x.i); }).join(', ') })));
      var ok = btn('btn', T('e.qty.ok')), cancel = btn('btn line', T('sh.btn.cancel'));
      ok.addEventListener('click', function () { closeDialog(true); apply(); });
      cancel.addEventListener('click', function () { closeDialog(); });
      card.appendChild(ok); card.appendChild(cancel);
      return h;
    }
    draw().focus();
  }
  function listTarget() {
    var items = A.shopLines().slice(0, S.MAX_LIST).map(function (x) { return { i: x.id, a: Math.round(x.amt * 10) / 10, u: x.unit }; });
    return { kind: 'list', spec: { items: items } };
  }

  // ---------- receiving a link ----------
  var ONBOARDED_STORE = 'edovita.onboarded';
  var onboarded = function () { return storage.getItem(ONBOARDED_STORE) === 'yes'; };
  var lastScreen = '';
  function screenOfHash() { var h = (location.hash || '').replace(/^#\/?/, '') || 'start'; return h.split('#')[0].split('?')[0].split('&')[0]; }
  function inOnboarding(s) { return s === 'start' || s.indexOf('onboarding') === 0; }
  function showError(code) {
    var box = $('#geteiltBox'), act = $('#geteiltActions'), sub = $('#geteiltSub'); if (!box) return;
    box.textContent = ''; if (sub) sub.textContent = ''; if (act) act.hidden = true;
    var b = mk('div', 'banner bad'); b.setAttribute('role', 'alert'); b.appendChild(icon('alert'));
    b.appendChild(mk('span', 'grow', T('sh.rx.err', { e: code }))); box.appendChild(b);
  }
  function acceptLink() {
    var h = location.hash || '';
    if (h.indexOf(S.ROUTE) !== 0) return false;
    var res = S.parse(h);
    // Strip the payload from the address bar so a reload does not reopen it and the link is not kept in history.
    try { history.replaceState(null, '', '#/geteilt'); } catch (e) { /* ignore */ }
    if (!res.ok) { showError(res.err); return true; }
    var v = res.value;
    if ((v.kind === 'recipe' && !isKnown(v.r)) || ((v.kind === 'day' || v.kind === 'week' || v.kind === 'dates') && !S.resolve(v, isKnown).meals.length)) { showError('id'); return true; }
    var up = S.upsertReceived(received, v, Date.now());
    received = up.list; saveReceived(); // persisted before anything else, so onboarding cannot lose it
    storage.setItem(S.LANDING_STORE, v.sid);
    if (up.status === 'older') toast(T('e.recv.older'));
    else if (up.status === 'updated') toast(T('e.recv.updated'));
    if (!onboarded()) { location.replace('#/start'); return true; }
    landPending();
    return true;
  }
  // Opens the shared item with only the sender filter active.
  function landPending() {
    var sid = storage.getItem(S.LANDING_STORE);
    storage.removeItem(S.LANDING_STORE);
    if (!S.isSid(sid)) return false;
    var e = received.filter(function (x) { return x.sid === sid; })[0];
    if (!e) return false;
    var screen = e.value.kind === 'recipe' ? 'rezepte' : e.value.kind === 'list' ? 'einkauf' : 'plan';
    F[screen] = emptyFilters();
    F[screen].from = senderOf(e); F[screen].landing = sid;
    renderAll();
    location.replace('#/' + screen);
    return true;
  }
  function renderPendingBanner() {
    var box = $('#ePending'); if (!box) return;
    var sid = storage.getItem(S.LANDING_STORE), e = S.isSid(sid) ? received.filter(function (x) { return x.sid === sid; })[0] : null;
    box.hidden = !e; box.textContent = '';
    if (!e) return;
    box.appendChild(icon('users'));
    var g = mk('span', 'grow'); g.appendChild(mk('b', '', T('e.pending.title', { from: senderLabel(senderOf(e)) }))); g.appendChild(mk('span', '', T('e.pending.text'))); box.appendChild(g);
  }

  // ---------- header language switchers ----------
  // Rightmost: main UI language (always on tab screens). Second from the right: second language for food names,
  // only where it is actually shown (Rezepte, Rezept-Detail, Einkaufsliste).
  var LANG2_SCREENS = { rezepte: 1, rezept: 1, einkauf: 1 };
  var FLAGS = {
    de: [['rect', { width: 60, height: 14.05, fill: '#000000' }], ['rect', { y: 14, width: 60, height: 14.05, fill: '#DD0000' }], ['rect', { y: 28, width: 60, height: 14.05, fill: '#FFCE00' }]],
    en: [['rect', { width: 60, height: 42, fill: '#012169' }], ['path', { d: 'M0,0 L60,42 M60,0 L0,42', stroke: '#FFFFFF', 'stroke-width': 10 }], ['path', { d: 'M0,0 L60,42 M60,0 L0,42', stroke: '#C8102E', 'stroke-width': 6 }], ['path', { d: 'M30,0 V42 M0,21 H60', stroke: '#FFFFFF', 'stroke-width': 14 }], ['path', { d: 'M30,0 V42 M0,21 H60', stroke: '#C8102E', 'stroke-width': 8 }]],
    fr: [['rect', { width: 20.05, height: 42, fill: '#002395' }], ['rect', { x: 20, width: 20.05, height: 42, fill: '#FFFFFF' }], ['rect', { x: 40, width: 20.05, height: 42, fill: '#ED2939' }]],
    it: [['rect', { width: 20.05, height: 42, fill: '#009246' }], ['rect', { x: 20, width: 20.05, height: 42, fill: '#FFFFFF' }], ['rect', { x: 40, width: 20.05, height: 42, fill: '#CE2B37' }]],
    es: [['rect', { width: 60, height: 42, fill: '#AA151B' }], ['rect', { y: 10.5, width: 60, height: 21, fill: '#F1BF00' }]],
    ja: [['rect', { width: 60, height: 42, fill: '#FFFFFF' }], ['circle', { cx: 30, cy: 21, r: 12.6, fill: '#BC002D' }]],
    pt: [['rect', { width: 60, height: 42, fill: '#009B3A' }], ['polygon', { points: '30,4 56,21 30,38 4,21', fill: '#FEDF00' }], ['circle', { cx: 30, cy: 21, r: 8.5, fill: '#002776' }]]
  };
  function flag(code) {
    var w = mk('span', 'e-flag'); w.setAttribute('aria-hidden', 'true');
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 60 42'); svg.setAttribute('preserveAspectRatio', 'xMidYMid slice'); svg.setAttribute('focusable', 'false');
    (has(FLAGS, code) ? FLAGS[code] : [['rect', { width: 60, height: 42, fill: '#E3F5F0' }]]).forEach(function (s) {
      var el = document.createElementNS(NS, s[0]); Object.keys(s[1]).forEach(function (k) { el.setAttribute(k, String(s[1][k])); }); svg.appendChild(el);
    });
    w.appendChild(svg); return w;
  }
  var langName = function (code) { var m = I.meta(code); return (m && m.name) || code.toUpperCase(); };
  var openMenu = null;
  function buildLangCluster() {
    var app = $('#app'); if (!app || $('#eLang')) return;
    var cl = mk('div', 'e-lang'); cl.id = 'eLang';
    cl.appendChild(mk('div', 'e-langsw')); cl.firstChild.id = 'eLang2';
    cl.appendChild(mk('div', 'e-langsw')); cl.lastChild.id = 'eLang1';
    app.appendChild(cl);
  }
  function renderLangCluster() {
    var s = screenOfHash(), l1 = $('#eLang1'), l2 = $('#eLang2'), cl = $('#eLang'); if (!cl) return;
    var show1 = !inOnboarding(s), show2 = show1 && has(LANG2_SCREENS, s);
    cl.hidden = !show1; l2.hidden = !show2;
    $('#app').classList.toggle('e-has-lang', show1);
    $('#app').classList.toggle('e-has-lang2', show2);
    [[l1, 'main'], [l2, 'second']].forEach(function (pair) {
      var host = pair[0], kind = pair[1]; host.textContent = '';
      var code = kind === 'main' ? I.lang() : lang2;
      var b = btn('e-langbtn');
      b.setAttribute('aria-haspopup', 'true'); b.setAttribute('aria-expanded', openMenu === kind ? 'true' : 'false');
      b.setAttribute('aria-label', kind === 'main' ? T('e.lang.main.aria', { name: langName(code) }) : (code === 'none' ? T('e.lang.second.off') : T('e.lang.second.aria', { name: langName(code) })));
      if (code === 'none') b.appendChild(icon('globe', 's')); else b.appendChild(flag(code));
      b.appendChild(mk('span', 'e-langcode', code === 'none' ? '–' : code.toUpperCase()));
      b.addEventListener('click', function (ev) { ev.stopPropagation(); openMenu = openMenu === kind ? null : kind; renderLangCluster(); });
      host.appendChild(b);
      if (openMenu !== kind) return;
      var menu = mk('div', 'e-langmenu'); menu.setAttribute('role', 'menu');
      menu.appendChild(mk('p', 'cap', kind === 'main' ? T('e.lang.main.hint') : T('e.lang.second.hint')));
      var opts = kind === 'main' ? I.active().filter(function (c) { return I.approved(c); }) : catalogLangs().filter(function (c) { return c !== I.lang(); }).concat(['none']);
      opts.forEach(function (c) {
        var o = btn('e-langopt' + (c === code ? ' on' : '')); o.setAttribute('role', 'menuitemradio'); o.setAttribute('aria-checked', c === code ? 'true' : 'false');
        if (c !== 'none') o.appendChild(flag(c));
        o.appendChild(mk('span', '', c === 'none' ? T('e.lang.none') : langName(c)));
        o.addEventListener('click', function (ev) {
          ev.stopPropagation(); openMenu = null;
          if (kind === 'main') I.setLang(c); else setLang2(c);
          renderLangCluster();
        });
        menu.appendChild(o);
      });
      host.appendChild(menu);
    });
  }
  function setLang2(c) { lang2 = c; storage.setItem(LANG2_STORE, c); renderAll(); }
  // Profil -> Sprache: the second-language setting stays here.
  function renderLang2Setting() {
    var box = $('#eLang2Setting'); if (!box) return;
    box.textContent = '';
    box.appendChild(mk('h2', '', T('e.lang2.title')));
    box.appendChild(mk('p', 'cap', T('e.lang2.text')));
    var w = mk('div', 'filters'); w.setAttribute('role', 'group'); w.setAttribute('aria-label', T('e.lang2.title'));
    catalogLangs().filter(function (c) { return c !== I.lang(); }).concat(['none']).forEach(function (c) {
      var b = btn('fchip' + (c === lang2 ? ' on' : ''), c === 'none' ? T('e.lang.none') : langName(c)); b.setAttribute('aria-pressed', c === lang2 ? 'true' : 'false');
      b.addEventListener('click', function () { setLang2(c); });
      w.appendChild(b);
    });
    box.appendChild(w);
    box.appendChild(mk('p', 'cap', T('e.lang2.where')));
  }

  // ---------- Heute: Fortschritt entry ----------
  function renderHeuteEntry() {
    var s = $('#eFortSub'); if (!s) return;
    var now = A.weight(), start = A.weightStart(), d = Math.round((now - start) * 10) / 10;
    s.textContent = T('e.fort.sub', { start: I.num(start, 1), now: I.num(now, 1), delta: (d > 0 ? '+' : d < 0 ? '–' : '±') + '\u2060' + I.num(Math.abs(d), 1) }); // word joiner: the sign never wraps alone
  }

  // ---------- wiring ----------
  function renderAll() {
    ['rezepte', 'plan', 'einkauf'].forEach(function (s) { renderChips(s); renderLandingHint(s); });
    A.refreshRecipes(); // also re-renders the own shopping list (second-language names)
    renderRecipesE(); renderShopE(); renderPlanE(false); renderDetail(); renderLang2Setting(); renderHeuteEntry(); renderPendingBanner();
    renderLangCluster();
  }
  function onRoute() {
    var s = screenOfHash();
    if (acceptLink()) return;
    if (!inOnboarding(s) && s !== 'geteilt') {
      var fromOnb = inOnboarding(lastScreen);
      storage.setItem(ONBOARDED_STORE, 'yes');
      if (fromOnb && landPending()) { lastScreen = s; return; }
    }
    if (s === 'rezept') renderDetail();
    if (s === 'plan' && lastScreen !== 'plan') { renderPlanE(false); setTimeout(function () { if (fromOn(F.plan)) { var b = planBody(); if (b) b.scrollTop = 0; } else scrollPlanTo(TODAY, true); }, 0); }
    lastScreen = s;
    openMenu = null;
    renderPendingBanner();
    renderLangCluster();
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-e-filter], [data-e-reset], #eShareList') : null;
    if (openMenu && !(e.target.closest && e.target.closest('#eLang'))) { openMenu = null; renderLangCluster(); }
    if (!t) return;
    if (t.hasAttribute('data-e-reset')) { var rs = t.getAttribute('data-e-reset'); if (has(F, rs)) { resetFilters(rs); renderAll(); var fb0 = $('[data-e-filter="' + rs + '"].e-filterbtn'); if (fb0) fb0.focus({ preventScroll: true }); } return; }
    if (t.hasAttribute('data-e-filter')) { var sc = t.getAttribute('data-e-filter'); if (has(F, sc)) openFilterSheet(sc, t); return; }
    if (t.id === 'eShareList') {
      var tg = listTarget();
      if (!tg.spec.items.length) { toast(T('e.list.share.empty')); return; }
      if (window.EdoShareUI && window.EdoShareUI.openShare) window.EdoShareUI.openShare(tg, t);
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openMenu) { openMenu = null; renderLangCluster(); } });
  document.addEventListener('edovita-lang', function () { closeDialog(true); if (lang2 === I.lang()) lang2 = 'none'; renderAll(); });
  window.addEventListener('hashchange', onRoute);
  var pb = planBody(); if (pb) pb.addEventListener('scroll', function () { clearTimeout(onPlanScroll.t); onPlanScroll.t = setTimeout(onPlanScroll, 80); }, { passive: true });

  // Status, topbar and plan head stay outside .screen-body (same pattern as #plan) so they do not scroll under the language flags.
  function pinScreenHeads() {
    $$('.screen').forEach(function (scr) {
      var body = scr.querySelector(':scope > .screen-body');
      if (!body) return;
      var first = body.firstElementChild;
      while (first && first.classList && (first.classList.contains('status') || first.classList.contains('topbar') || first.classList.contains('e-planhead'))) {
        scr.insertBefore(first, body);
        first = body.firstElementChild;
      }
    });
  }

  window.EdoReceiveE = { renderAll: renderAll };
  pinScreenHeads();
  buildLangCluster();
  lastScreen = screenOfHash();
  renderAll();
  onRoute();
})();
