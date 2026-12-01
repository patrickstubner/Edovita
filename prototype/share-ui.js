/* Edovita prototype: share a recipe, a day plan or the week plan (link + QR), keep what was opened
   on this device, and preview it (tick off what is at home, add the rest to the shopping list only after confirm).
   Depends on EdoI18n, EdoQR, EdoApp (app.js), EdoShare (share-core.js), EdoShareData.
   No network. Texts only via textContent/setAttribute. Sender names are never HTML.
   Everything read from a link is validated in share-core.js. */
(function () {
  'use strict';
  var I = window.EdoI18n, S = window.EdoShare, D = window.EdoShareData, A = window.EdoApp;
  if (!I || !S || !D || !A) return;

  var T = function (k, v) { return I.t(k, v); };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var mk = function (tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
  var icon = function (name, cls) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'ic ' + (cls || '')); svg.setAttribute('aria-hidden', 'true');
    var u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#i-' + name); svg.appendChild(u); return svg;
  };
  var toast = function (msg) {
    var t = $('#toast'); if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(function () { t.hidden = true; }, 2600);
  };

  // ---------- storage (localStorage when available, otherwise memory until reload) ----------
  var mem = {};
  var storage = {
    getItem: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; } },
    setItem: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { mem[k] = v; } }
  };

  // ---------- recipes known to this build ----------
  var knownIds = {};
  A.recipes().forEach(function (r) { if (Object.prototype.hasOwnProperty.call(D.RECIPE_ING, r.id)) knownIds[r.id] = r.meal; });
  var isKnown = function (id) { return typeof id === 'string' && Object.prototype.hasOwnProperty.call(knownIds, id); };

  // ---------- state ----------
  var store = S.loadStore(storage);
  var plan = (function () {
    var raw = null;
    try { raw = JSON.parse(storage.getItem(S.PLAN_STORAGE_NAME)); } catch (e) { raw = null; }
    return S.sanitizePlan(raw, isKnown, JSON.parse(JSON.stringify(D.DEMO_PLAN)));
  })();
  var rx = null; // open preview (memory). The inbox itself is in `store` and survives reload.
  var view = 'list'; // 'list' or 'preview'
  var pendingSid = ''; // set when onboarding should land on one stored share
  function saveStore() { S.saveStore(storage, store); }
  function savePlan() { try { storage.setItem(S.PLAN_STORAGE_NAME, JSON.stringify(plan)); } catch (e) { /* memory only */ } }

  // ---------- formatting ----------
  function utc(iso) { return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))); }
  var dayLong = function (iso) { return I.date(utc(iso), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); };
  var dayShort = function (iso) { return I.date(utc(iso), { day: 'numeric', month: 'short', timeZone: 'UTC' }); };
  var stamp = function (ms) { return I.date(new Date(ms), { day: 'numeric', month: 'numeric', year: 'numeric' }); };
  var title = function (id) { return A.recipeTitle(id); };
  var portionsText = function (n) { return T('sh.plan.portions', { n: n }); };
  function amountText(amt, unit) { return unit === 'pc' ? T('shop.pcs', { n: amt }) : I.num(amt, amt % 1 ? 1 : 0) + ' ' + unit; }
  var sortItems = function (items) { return items.slice().sort(function (a, b) { return a.i - b.i || S.SLOTS.indexOf(a.s) - S.SLOTS.indexOf(b.s); }); };

  // ---------- share targets ----------
  function recipeTarget(id) { return { kind: 'recipe', spec: { r: id, p: 2 } }; }
  function dayTarget(i) {
    var items = plan.items.filter(function (x) { return x.i === i; }).map(function (x) { return { s: x.s, r: x.r, p: x.p }; });
    return { kind: 'day', spec: { date: S.addDays(plan.start, i), items: items } };
  }
  function weekTarget() { return { kind: 'week', spec: { start: plan.start, days: plan.days, items: sortItems(plan.items).map(function (x) { return { i: x.i, s: x.s, r: x.r, p: x.p }; }) } }; }
  var tkOf = function (t) { return S.targetKey(t.kind, t.spec); };
  var hashOf = function (t) { return S.contentHash(t.kind, t.spec); };

  function captionFor(t, forceSame) {
    var list = S.historyFor(store, t.kind, tkOf(t));
    if (!list.length) return null;
    var e = list[0], changed = !forceSame && S.entryStatus(e, hashOf(t)) === 'changed';
    var text = T(changed ? 'sh.cap.changed' : 'sh.cap.shared', { label: e.label, date: stamp(e.at) });
    if (list.length > 1) text += ' ' + T('sh.cap.more', { n: list.length - 1 });
    return { text: text, changed: changed };
  }
  function capEl(t, forceSame) {
    var c = captionFor(t, forceSame); if (!c) return null;
    return mk('span', 'sh-cap' + (c.changed ? ' changed' : ''), c.text);
  }

  // ---------- dialog infrastructure ----------
  var dlg = null;
  function openDialog(opener) {
    closeDialog(true);
    var back = mk('div', 'sh-back'), card = mk('div', 'sh-card');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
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
    var f = Array.prototype.slice.call(dlg.card.querySelectorAll('button, input, textarea, [tabindex="0"]')).filter(function (x) { return !x.disabled && !x.hidden && x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function head(card, text, id) {
    var row = mk('div', 'sh-head'), h = mk('h2', '', text); h.id = id; h.setAttribute('tabindex', '-1');
    var x = mk('button', 'sh-share'); x.type = 'button'; x.setAttribute('aria-label', T('sh.close')); x.appendChild(icon('x'));
    x.addEventListener('click', function () { closeDialog(); });
    row.appendChild(h); row.appendChild(x); card.appendChild(row);
    card.setAttribute('aria-labelledby', id);
    return h;
  }

  // ---------- share dialog: compose ----------
  function summaryText(t) {
    if (t.kind === 'recipe') return T('sh.sum.recipe', { name: title(t.spec.r), portions: portionsText(t.spec.p) });
    if (t.kind === 'day') return T('sh.sum.day', { date: dayLong(t.spec.date), n: t.spec.items.length });
    return T('sh.plan.sub', { a: dayShort(t.spec.start), b: dayShort(S.addDays(t.spec.start, t.spec.days - 1)), n: t.spec.items.length });
  }

  function openShare(target, opener) {
    var card = openDialog(opener);
    var form = { label: '', from: store.from };
    var latest = S.historyFor(store, target.kind, tkOf(target))[0];
    if (latest) form.label = latest.label;

    function primaryLabel() {
      var e = S.findEntry(store, target.kind, tkOf(target), S.cleanName(form.label));
      if (!e) return T('sh.btn.share');
      return T(S.entryStatus(e, hashOf(target)) === 'changed' ? 'sh.btn.update' : 'sh.btn.again');
    }

    function render() {
      card.textContent = '';
      head(card, T('sh.title.' + target.kind), 'shTitle');
      card.appendChild(mk('p', 'sub', summaryText(target)));

      if (target.kind === 'recipe') {
        var wrap = mk('div', 'sh-stepwrap'), st = mk('div', 'step'); wrap.appendChild(mk('span', 'sh-lbl', T('sh.portions.label')));
        var minus = mk('button', '', '−'); minus.type = 'button'; minus.setAttribute('aria-label', T('sh.portions.minus'));
        var plus = mk('button', '', '+'); plus.type = 'button'; plus.setAttribute('aria-label', T('sh.portions.plus'));
        var out = mk('output', '', portionsText(target.spec.p)); out.setAttribute('aria-live', 'polite');
        minus.addEventListener('click', function () { target.spec.p = Math.max(1, target.spec.p - 1); out.textContent = portionsText(target.spec.p); refreshHist(); });
        plus.addEventListener('click', function () { target.spec.p = Math.min(8, target.spec.p + 1); out.textContent = portionsText(target.spec.p); refreshHist(); });
        st.appendChild(minus); st.appendChild(out); st.appendChild(plus); wrap.appendChild(st); card.appendChild(wrap);
      }

      var histBox = mk('div', 'sh-hist'); histBox.hidden = true; card.appendChild(histBox);
      function refreshHist() {
        histBox.textContent = '';
        var list = S.historyFor(store, target.kind, tkOf(target));
        histBox.hidden = list.length === 0;
        if (!list.length) { btn.textContent = primaryLabel(); return; }
        histBox.appendChild(mk('b', '', T('sh.hist.title')));
        list.forEach(function (e) {
          var changed = S.entryStatus(e, hashOf(target)) === 'changed';
          var b = mk('button', changed ? 'changed' : '', T(changed ? 'sh.cap.changed' : 'sh.cap.shared', { label: e.label, date: stamp(e.at) }));
          b.type = 'button';
          b.addEventListener('click', function () { form.label = e.label; labelInp.value = e.label; refreshHist(); labelInp.focus(); });
          histBox.appendChild(b);
        });
        btn.textContent = primaryLabel();
      }

      var f1 = mk('div', 'sh-field'), l1 = mk('label', '', T('sh.label.label')); l1.setAttribute('for', 'shLabel');
      var labelInp = mk('input', 'inp'); labelInp.id = 'shLabel'; labelInp.type = 'text'; labelInp.maxLength = S.MAX_NAME; labelInp.value = form.label;
      labelInp.setAttribute('placeholder', T('sh.label.ph')); labelInp.setAttribute('autocomplete', 'off'); labelInp.setAttribute('aria-describedby', 'shLabelHint shErr');
      f1.appendChild(l1); f1.appendChild(labelInp);
      var used = S.historyFor(store, target.kind, tkOf(target)).map(function (e) { return e.label; });
      var more = store.labels.filter(function (l) { return used.indexOf(l) === -1; });
      if (more.length) {
        var chips = mk('div', 'sh-chips');
        more.forEach(function (l) {
          var c = mk('button', 'fchip', l); c.type = 'button';
          c.addEventListener('click', function () { form.label = l; labelInp.value = l; refreshHist(); });
          chips.appendChild(c);
        });
        f1.appendChild(chips);
      }
      var lh = mk('p', 'sh-hint', T('sh.label.hint')); lh.id = 'shLabelHint'; f1.appendChild(lh);
      card.appendChild(f1);

      var f2 = mk('div', 'sh-field'), l2 = mk('label', '', T('sh.from.label')); l2.setAttribute('for', 'shFrom');
      var fromInp = mk('input', 'inp'); fromInp.id = 'shFrom'; fromInp.type = 'text'; fromInp.maxLength = S.MAX_NAME; fromInp.value = form.from; fromInp.setAttribute('autocomplete', 'off'); fromInp.setAttribute('aria-describedby', 'shFromHint');
      var fh = mk('p', 'sh-hint', T('sh.from.hint')); fh.id = 'shFromHint';
      f2.appendChild(l2); f2.appendChild(fromInp); f2.appendChild(fh); card.appendChild(f2);

      var err = mk('p', 'sh-err'); err.id = 'shErr'; err.setAttribute('role', 'alert'); card.appendChild(err);
      var btn = mk('button', 'btn', primaryLabel()); btn.type = 'button'; card.appendChild(btn);
      var cancel = mk('button', 'btn line', T('sh.btn.cancel')); cancel.type = 'button'; cancel.addEventListener('click', function () { closeDialog(); }); card.appendChild(cancel);

      labelInp.addEventListener('input', function () { form.label = labelInp.value; err.textContent = ''; btn.textContent = primaryLabel(); });
      fromInp.addEventListener('input', function () { form.from = fromInp.value; });
      var go = function () { commit(); };
      btn.addEventListener('click', go);
      [labelInp, fromInp].forEach(function (inp) { inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } }); });
      refreshHist();

      function commit() {
        var label = S.cleanName(form.label);
        if (!label) { err.textContent = T('sh.err.label'); labelInp.focus(); return; }
        var from = S.cleanName(form.from);
        var rec = S.recordShare(store, { kind: target.kind, tk: tkOf(target), label: label, from: from, h: hashOf(target), now: Date.now() });
        var payload = { v: 1, kind: target.kind, sid: rec.entry.sid, rev: rec.entry.rev };
        if (from) payload.from = from;
        Object.keys(target.spec).forEach(function (k) { payload[k] = target.spec[k]; });
        var enc = S.encode(payload);
        if (!enc.ok) { err.textContent = T('sh.rx.err', { e: enc.err }); return; }
        store = rec.store; saveStore();
        renderAll();
        renderResult(card, target, rec.entry, from, enc.fragment);
      }
      return labelInp;
    }
    var first = render();
    first.focus();
  }

  // ---------- share dialog: result (QR + link) ----------
  function qrNode(url) {
    var tries = ['M', 'L'];
    for (var i = 0; i < tries.length; i++) {
      try {
        var drawn = window.EdoQR.svg(url, { ecc: tries[i], cell: 4, margin: 8, alt: T('sh.res.alt'), title: T('sh.res.alt') });
        var doc = new DOMParser().parseFromString(drawn.svg, 'image/svg+xml'), svg = doc.documentElement;
        if (svg && svg.tagName && svg.tagName.toLowerCase() === 'svg' && !doc.querySelector('parsererror')) return document.importNode(svg, true);
      } catch (e) { /* too large for this level: try next */ }
    }
    return null;
  }
  function shareText(target, from, url) {
    var lines = [];
    var t = target.spec;
    if (target.kind === 'recipe') lines.push(T('sh.text.recipe', { name: title(t.r), portions: portionsText(t.p) }));
    else if (target.kind === 'day') lines.push(T('sh.text.day', { date: dayLong(t.date) }));
    else lines.push(T('sh.text.week', { a: dayShort(t.start), b: dayShort(S.addDays(t.start, t.days - 1)) }));
    if (from) lines.push(T('sh.rx.from', { name: from }));
    if (target.kind !== 'recipe') {
      (target.kind === 'day' ? t.items.map(function (x) { return { i: 0, s: x.s, r: x.r, p: x.p }; }) : t.items).forEach(function (x) {
        var when = dayShort(S.addDays(target.kind === 'day' ? t.date : t.start, x.i));
        lines.push(T('sh.text.line', { when: when, slot: T('meal.' + x.s), name: title(x.r), portions: portionsText(x.p) }));
      });
    }
    lines.push('', T('sh.text.open'), url);
    return lines.join('\n');
  }
  function renderResult(card, target, entry, from, fragment) {
    var url = location.href.split('#')[0] + fragment;
    card.textContent = '';
    head(card, T('sh.res.title'), 'shTitle2').focus();
    var meta = T('sh.res.to', { label: entry.label }) + (entry.rev > 1 ? ' · ' + T('sh.res.version', { n: entry.rev }) : '');
    card.appendChild(mk('p', 'sub', meta));
    var qr = qrNode(url), box = mk('div', 'sh-qr');
    if (qr) box.appendChild(qr); else box.appendChild(mk('p', 'sh-hint', T('sh.res.noqr')));
    card.appendChild(box);
    var status = mk('p', 'sh-status'); status.setAttribute('role', 'status'); card.appendChild(status);
    var linkBox = mk('textarea', 'sh-link'); linkBox.readOnly = true; linkBox.value = url; linkBox.hidden = true;
    linkBox.setAttribute('aria-label', T('sh.res.copy'));
    var row = mk('div', 'sh-row');
    var copy = mk('button', 'btn line', T('sh.res.copy')); copy.type = 'button';
    var sys = mk('button', 'btn', T('sh.res.system')); sys.type = 'button';
    row.appendChild(copy); row.appendChild(sys); card.appendChild(row); card.appendChild(linkBox);
    function copyUrl() {
      var failed = function () { status.textContent = T('sh.res.copyfail'); linkBox.hidden = false; linkBox.focus(); linkBox.select(); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { status.textContent = T('sh.res.copied'); }).catch(failed);
      else failed();
    }
    copy.addEventListener('click', copyUrl);
    sys.addEventListener('click', function () {
      if (navigator.share) navigator.share({ title: T('sh.title.' + target.kind), text: shareText(target, from, url) }).then(function () { status.textContent = T('sh.res.shared'); }).catch(function (e) { if (!e || e.name !== 'AbortError') copyUrl(); });
      else copyUrl();
    });
    card.appendChild(mk('p', 'sh-hint', T('sh.res.note')));
    card.appendChild(mk('p', 'sh-hint', T('sh.res.proto')));
    var done = mk('button', 'btn line', T('sh.btn.done')); done.type = 'button'; done.addEventListener('click', function () { closeDialog(); });
    card.appendChild(done);
  }

  // ---------- plan screen ----------
  function renderPlan() {
    var box = $('#planBox'); if (!box) return;
    box.textContent = '';
    var end = S.addDays(plan.start, plan.days - 1);
    $('#planSub').textContent = T('sh.plan.sub', { a: dayShort(plan.start), b: dayShort(end), n: plan.items.length });
    var wk = weekTarget(), wcap = capEl(wk);
    if (wcap) { var wc = mk('div', 'card mint sh-weekcard'); wc.appendChild(mk('b', '', T('sh.title.week'))); wc.appendChild(wcap); box.appendChild(wc); }
    box.appendChild(mk('p', 'cap', T('sh.plan.note')));
    for (var i = 0; i < plan.days; i++) {
      var items = sortItems(plan.items.filter(function (x) { return x.i === i; }));
      if (!items.length) continue;
      var date = S.addDays(plan.start, i), w = mk('div', 'sh-day'), r = mk('div', 'row sp');
      r.appendChild(mk('h2', '', dayLong(date)));
      var db = mk('button', 'sh-daybtn', T('sh.plan.day')); db.type = 'button'; db.setAttribute('data-sh-day', String(i)); r.appendChild(db);
      w.appendChild(r);
      var dcap = capEl(dayTarget(i)); if (dcap) { w.appendChild(dcap); }
      var c = mk('div', 'card');
      items.forEach(function (it) {
        var m = mk('div', 'sh-meal'), g = mk('div', 'grow');
        g.appendChild(mk('span', 'tg', T('meal.' + it.s)));
        g.appendChild(mk('span', 'nm', title(it.r)));
        g.appendChild(mk('span', 'cap', portionsText(it.p)));
        var sw = mk('button', 'swap', T('sh.plan.swap')); sw.type = 'button';
        sw.setAttribute('data-sh-swap', it.i + ':' + it.s); sw.setAttribute('aria-label', T('sh.plan.swap.aria', { name: title(it.r) }));
        m.appendChild(g); m.appendChild(sw); c.appendChild(m);
      });
      w.appendChild(c); box.appendChild(w);
    }
  }
  function swapMeal(key) {
    var p = key.split(':'), idx = parseInt(p[0], 10), slot = p[1];
    var it = plan.items.filter(function (x) { return x.i === idx && x.s === slot; })[0]; if (!it) return;
    var cand = A.recipes().filter(function (r) { return r.meal === slot && isKnown(r.id) && A.recipeAllowed(r.id); }).map(function (r) { return r.id; });
    if (cand.length < 2) return;
    var at = cand.indexOf(it.r);
    it.r = cand[(at + 1) % cand.length];
    savePlan(); renderAll();
  }

  // ---------- receive: inbox + preview ----------
  function ingredientKey(x) { return x.id + '|' + x.unit; }
  function openReceived(parsed) {
    var res = S.resolve(parsed, isKnown);
    var agg = S.aggregate(res.meals, D.RECIPE_ING);
    var home = {};
    agg.forEach(function (x) { if (A.shopHome(x.id)) home[ingredientKey(x)] = true; });
    rx = { value: parsed, meals: res.meals, skipped: res.skipped, agg: agg, home: home, knownRev: S.rxKnown(store, parsed.sid) };
  }
  function missing() { return rx ? rx.agg.filter(function (x) { return !rx.home[ingredientKey(x)]; }) : []; }
  function receivedWhen(ms) {
    try { return I.date(new Date(ms), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return stamp(ms); }
  }
  function entryTitle(entry) {
    var ids = S.inboxRecipeIds(entry), names = [];
    ids.forEach(function (id) {
      if (!isKnown(id)) return;
      var n = title(id);
      if (n && names.indexOf(n) === -1) names.push(n);
    });
    if (!names.length) return T('sh.rx.sub.' + entry.kind);
    if (names.length === 1) return names[0];
    return T('sh.in.more', { title: names[0], n: names.length - 1 });
  }
  function focusTitle() {
    var h = document.querySelector('#geteilt h1');
    if (!h) return;
    h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
  }
  function renderEntryPoints() {
    var points = S.entryPoints(store);
    var hostH = $('#shareHeute');
    if (hostH) {
      hostH.textContent = '';
      hostH.hidden = !points.heute;
      if (points.heute) {
        var label = entryTitle(points.heute);
        var text = points.heute.from ? T('sh.in.heute', { name: points.heute.from, title: label }) : T('sh.in.heute.noname', { title: label });
        var b = mk('button', 'banner ok'); b.type = 'button'; b.setAttribute('data-go', 'geteilt');
        b.appendChild(icon('link'));
        var g = mk('span', 'grow'); g.appendChild(mk('b', '', text)); b.appendChild(g);
        b.appendChild(icon('chev', 's'));
        hostH.appendChild(b);
      }
    }
    var hostR = $('#shareRecipes');
    if (hostR) {
      hostR.textContent = '';
      hostR.hidden = points.recipes < 1;
      if (points.recipes > 0) {
        var card = mk('div', 'card'), row = mk('button', 'set'); row.type = 'button'; row.setAttribute('data-go', 'geteilt');
        var ic = mk('span', 'circ'); ic.appendChild(icon('link')); row.appendChild(ic);
        var tx = mk('span', 'tx grow'); tx.appendChild(mk('b', '', T('sh.in.row', { n: points.recipes }))); row.appendChild(tx);
        row.appendChild(icon('chev')); card.appendChild(row); hostR.appendChild(card);
      }
    }
  }
  function renderInbox() {
    var box = $('#geteiltBox'), sub = $('#geteiltSub'), act = $('#geteiltActions'); if (!box) return;
    box.textContent = '';
    sub.textContent = T('sh.in.device');
    act.hidden = true;
    if (rx && rx.error) {
      var b = mk('div', 'banner bad'); b.setAttribute('role', 'alert'); b.appendChild(icon('alert'));
      b.appendChild(mk('span', 'grow', T('sh.rx.err', { e: rx.error }))); box.appendChild(b);
    }
    var list = store.inbox || [];
    if (!list.length) { box.appendChild(wrapCard('card mint', T('sh.rx.empty'))); return; }
    var card = mk('div', 'card');
    list.forEach(function (entry) {
      var label = entryTitle(entry);
      var row = mk('div', 'sh-inrow');
      var open = mk('button', 'sh-inopen'); open.type = 'button'; open.setAttribute('data-sh-open', entry.sid);
      var g = mk('span', 'grow');
      g.appendChild(mk('b', 'nm', entry.from ? T('sh.rx.from', { name: entry.from }) : T('sh.rx.sub.' + entry.kind)));
      g.appendChild(mk('span', 'cap blk', entry.from ? T('sh.in.kindline', { kind: T('sh.rx.sub.' + entry.kind), title: label }) : label));
      g.appendChild(mk('span', 'cap blk', receivedWhen(entry.at)));
      open.appendChild(g);
      if (!entry.opened) open.appendChild(mk('span', 'chip sm sh-neu', T('sh.in.neu')));
      var rm = mk('button', 'sh-x'); rm.type = 'button'; rm.setAttribute('data-sh-remove', entry.sid);
      rm.setAttribute('aria-label', T('sh.in.remove.aria', { title: label }));
      rm.appendChild(icon('x', 's'));
      row.appendChild(open); row.appendChild(rm); card.appendChild(row);
    });
    box.appendChild(card);
  }
  function renderPreview() {
    var box = $('#geteiltBox'), sub = $('#geteiltSub'), act = $('#geteiltActions'); if (!box) return;
    box.textContent = ''; sub.textContent = '';
    if (!rx || rx.error) { view = 'list'; renderInbox(); return; }
    var v = rx.value;
    sub.textContent = T('sh.rx.sub.' + v.kind);
    if (v.from) {
      var c = mk('div', 'card sh-from'), ci = mk('span', 'circ'); ci.appendChild(icon('user')); c.appendChild(ci);
      var tx = mk('div', 'grow'); tx.appendChild(mk('b', '', T('sh.rx.from', { name: v.from })));
      tx.appendChild(mk('p', 'cap', T('sh.rx.unverified'))); c.appendChild(tx); box.appendChild(c);
    }
    if (rx.knownRev && v.rev > rx.knownRev) box.appendChild(banner('banner ok', 'check', T('sh.rx.update', { n: v.rev })));
    else if (rx.knownRev && v.rev <= rx.knownRev) box.appendChild(banner('banner ok', 'check', T('sh.rx.known')));
    if (rx.skipped) box.appendChild(banner('banner', 'alert', T('sh.rx.skipped', { n: rx.skipped })));

    var meals = mk('div'); meals.appendChild(mk('p', 'grph', T('sh.rx.meals')));
    var mc = mk('div', 'card'), lastDate = '';
    rx.meals.forEach(function (m) {
      if (m.date && m.date !== lastDate && v.kind === 'week') { mc.appendChild(mk('p', 'cap sh-dayhead', dayLong(m.date))); lastDate = m.date; }
      var row = mk('div', 'sh-meal'), g = mk('div', 'grow');
      if (v.kind !== 'recipe') g.appendChild(mk('span', 'tg', (v.kind === 'day' ? dayLong(m.date) + ' · ' : '') + T('meal.' + m.s)));
      g.appendChild(mk('span', 'nm', title(m.r)));
      g.appendChild(mk('span', 'cap', portionsText(m.p)));
      if (!A.recipeAllowed(m.r)) { var ch = mk('span', 'chip warn', T('sh.rx.noprefs')); g.appendChild(ch); }
      row.appendChild(g); mc.appendChild(row);
    });
    meals.appendChild(mc); box.appendChild(meals);

    var ing = mk('div'); ing.appendChild(mk('p', 'grph', T('sh.rx.ing')));
    ing.appendChild(mk('p', 'cap', T('sh.rx.ing.hint')));
    var cnt = mk('p', 'cap sh-count'); cnt.id = 'shCount'; cnt.setAttribute('role', 'status'); ing.appendChild(cnt);
    var ic = mk('div', 'card');
    rx.agg.forEach(function (x) {
      var name = A.ingredientName(x.id), on = !!rx.home[ingredientKey(x)];
      var t = mk('button', 'sh-tick'); t.type = 'button'; t.setAttribute('data-sh-tick', ingredientKey(x)); t.setAttribute('aria-pressed', on ? 'true' : 'false');
      t.setAttribute('aria-label', T('sh.rx.tick.aria', { name: name }));
      var cb = mk('span', 'cb'); cb.appendChild(icon('check')); t.appendChild(cb);
      t.appendChild(mk('span', 'nm grow', name)); t.appendChild(mk('span', 'cap', amountText(x.amt, x.unit)));
      ic.appendChild(t);
    });
    ing.appendChild(ic); box.appendChild(ing);
    box.appendChild(mk('p', 'sh-rx-note', T('sh.rx.note')));
    act.hidden = false; updateSummary();
  }
  function renderGeteilt() { if (view === 'preview') renderPreview(); else renderInbox(); }
  function wrapCard(cls, text) { var c = mk('div', cls); c.appendChild(mk('p', '', text)); return c; }
  function banner(cls, ic, text) { var b = mk('div', cls); b.appendChild(icon(ic)); b.appendChild(mk('span', 'grow', text)); return b; }
  function updateSummary() {
    if (!rx || rx.error) return;
    var miss = missing(), cnt = $('#shCount'), add = $('#shAdd');
    if (cnt) cnt.textContent = T('sh.rx.missing', { n: miss.length, m: rx.agg.length });
    if (add) {
      add.disabled = miss.length === 0;
      var span = add.querySelector('span'); if (span) span.textContent = T(miss.length ? 'sh.rx.add' : 'sh.rx.alleverything');
    }
  }
  function toggleTick(key, btn) {
    if (!rx || !rx.agg.some(function (x) { return ingredientKey(x) === key; })) return;
    var on = !rx.home[key];
    if (on) rx.home[key] = true; else delete rx.home[key];
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    updateSummary();
  }

  // ---------- receive: confirm before the shopping list is written ----------
  function openConfirm(opener) {
    var miss = missing(); if (!miss.length) return;
    var card = openDialog(opener);
    head(card, T('sh.cf.title', { n: miss.length }), 'shCfTitle').focus();
    card.appendChild(mk('p', 'sub', T('sh.cf.sub')));
    var ul = mk('ul', 'sh-list');
    miss.forEach(function (x) { var li = mk('li'); li.appendChild(mk('span', '', A.ingredientName(x.id))); li.appendChild(mk('span', 'cap', amountText(x.amt, x.unit))); ul.appendChild(li); });
    card.appendChild(ul);
    var ok = mk('button', 'btn', T('sh.cf.ok')); ok.type = 'button';
    var cancel = mk('button', 'btn line', T('sh.btn.cancel')); cancel.type = 'button';
    cancel.addEventListener('click', function () { closeDialog(); });
    ok.addEventListener('click', function () {
      // Only this confirm writes the shopping list. Opening the link does not.
      var from = rx.value.from || '';
      var items = miss.map(function (x) {
        var row = { id: x.id, grp: D.ING_GROUP[x.id], amt: x.amt, unit: x.unit, recipes: recipesForIngredient(x) };
        if (from) row.from = from;
        return row;
      });
      var n = A.addShopIngredients(items);
      store = S.rxRecord(store, rx.value.sid, rx.value.rev);
      store = S.markInboxOpened(store, rx.value.sid);
      saveStore();
      rx.knownRev = rx.value.rev;
      closeDialog(true);
      renderEntryPoints();
      toast(T('sh.cf.added', { n: n }));
      location.hash = '#/einkauf';
    });
    card.appendChild(ok); card.appendChild(cancel);
  }

  function recipesForIngredient(x) {
    var ids = [];
    if (!rx) return ids;
    rx.meals.forEach(function (m) {
      var list = D.RECIPE_ING[m.r];
      if (!list) return;
      if (list.some(function (ing) { return ing.i === x.id && ing.u === x.unit; }) && ids.indexOf(m.r) === -1) ids.push(m.r);
    });
    return ids;
  }
  function openStored(sid, fromUser) {
    var entry = null;
    for (var i = 0; i < (store.inbox || []).length; i++) if (store.inbox[i].sid === sid) entry = store.inbox[i];
    if (!entry) { view = 'list'; rx = null; renderGeteilt(); return; }
    var payload = S.inboxPayload(entry);
    if (!payload) { view = 'list'; rx = null; renderGeteilt(); return; }
    var next = S.markInboxOpened(store, sid);
    if (next !== store) { store = next; saveStore(); }
    openReceived(payload);
    view = 'preview';
    renderGeteilt();
    renderEntryPoints();
    if (fromUser) focusTitle();
  }
  function removeStored(sid) {
    var next = S.removeInbox(store, sid);
    if (next === store) return;
    store = next;
    saveStore();
    if (rx && rx.value && rx.value.sid === sid) { rx = null; view = 'list'; }
    renderGeteilt();
    renderEntryPoints();
    toast(T('sh.in.removed'));
    focusTitle();
  }

  // ---------- incoming link ----------
  function handleHash() {
    var h = location.hash || '';
    if (h.indexOf(S.ROUTE) !== 0) return false;
    var res = S.acceptLink(store, h, Date.now());
    // Strip the payload from the address bar so a reload does not reopen it and the link is not kept in history.
    try { history.replaceState(null, '', '#/geteilt'); } catch (e) { /* ignore */ }
    if (!res.ok) { view = 'list'; rx = { error: res.err }; }
    else {
      store = res.store; saveStore();
      openReceived(res.kept ? res.value : S.inboxPayload(res.entry));
      view = 'preview';
    }
    renderGeteilt();
    renderEntryPoints();
    return true;
  }
  function showInboxFromHash() {
    var h = location.hash || '';
    if (h !== '#/geteilt' && h !== '#/geteilt/') return;
    if (pendingSid) { var sid = pendingSid; pendingSid = ''; openStored(sid, true); return; }
    view = 'list';
    rx = null;
    renderGeteilt();
    renderEntryPoints();
  }

  // ---------- wiring ----------
  function renderAll() { renderPlan(); renderEntryPoints(); A.refreshRecipes(); }
  document.addEventListener('click', function (e) {
    var finish = e.target.closest && e.target.closest('[data-onboard-finish]');
    if (!finish) return;
    var res = S.finishSetup(store);
    store = res.store;
    saveStore();
    renderEntryPoints();
    pendingSid = res.dest.screen === 'geteilt' ? (res.dest.sid || '') : '';
    finish.setAttribute('data-go', res.dest.screen === 'geteilt' ? 'geteilt' : 'heute');
  }, true);
  document.addEventListener('click', function (e) {
    var back = e.target.closest && e.target.closest('#geteilt .back');
    if (!back || view !== 'preview') return;
    e.preventDefault();
    e.stopPropagation();
    view = 'list';
    rx = null;
    renderGeteilt();
    focusTitle();
  }, true);
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-sh-recipe], [data-sh-day], [data-sh-swap], [data-sh-tick], [data-sh-open], [data-sh-remove], #planShareWeek, #shAdd') : null;
    if (!el) return;
    if (el.hasAttribute('data-sh-recipe')) { var id = el.getAttribute('data-sh-recipe'); if (isKnown(id)) openShare(recipeTarget(id), el); return; }
    if (el.hasAttribute('data-sh-day')) { var d = parseInt(el.getAttribute('data-sh-day'), 10); if (d >= 0 && d < plan.days) openShare(dayTarget(d), el); return; }
    if (el.hasAttribute('data-sh-swap')) { swapMeal(el.getAttribute('data-sh-swap')); return; }
    if (el.hasAttribute('data-sh-tick')) { toggleTick(el.getAttribute('data-sh-tick'), el); return; }
    if (el.hasAttribute('data-sh-open')) { openStored(el.getAttribute('data-sh-open'), true); return; }
    if (el.hasAttribute('data-sh-remove')) { removeStored(el.getAttribute('data-sh-remove')); return; }
    if (el.id === 'planShareWeek') { openShare(weekTarget(), el); return; }
    if (el.id === 'shAdd') { openConfirm(el); }
  });
  document.addEventListener('edovita-lang', function () { closeDialog(true); renderAll(); renderGeteilt(); });
  window.addEventListener('hashchange', function () { if (!handleHash()) showInboxFromHash(); });

  window.EdoShareUI = {
    recipeButton: function (id, name) {
      if (!isKnown(id)) return null;
      var b = mk('button', 'sh-share'); b.type = 'button'; b.setAttribute('data-sh-recipe', id);
      b.setAttribute('aria-label', T('sh.recipe.share.aria', { name: name })); b.appendChild(icon('link', 's')); return b;
    },
    recipeCaption: function (id) { return isKnown(id) ? capEl(recipeTarget(id), true) : null; }
  };

  renderPlan();
  if (!handleHash()) { renderGeteilt(); renderEntryPoints(); }
  A.refreshRecipes();
})();
