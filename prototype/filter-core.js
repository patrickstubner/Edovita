/* Edovita prototype: recipe filter model v2 (pure logic, no DOM). Refs #129, spec in FILTERS-SPEC.md.
   - Meal, calories (range from-to behind the checkbox "Limit calories"), time, properties, cuisine: include-only.
   - Ingredient groups: tri-state per item (neutral -> include -> exclude -> neutral).
   - Allergens: exclude-only ("without"), strict: "to check" counts as present.
   - Within a group, includes are OR (meal, cuisine, ingredient groups); properties are AND.
     Excludes always remove a recipe that has any excluded item. Across groups: AND.
   - Every active filter is one chip key; a paused key is ignored by matches() but kept in the state.
   Attaches to the global object so the browser and node:test can load it the same way. */
(function (root) {
  'use strict';
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  var MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
  // Calorie range per serving. Bounds come from data/recipe-facets.js (all catalog recipes, rounded
  // outwards to 50); the fallback is only used if that file is missing. Slider step 10, typed integers any value.
  var KCAL_FALLBACK = { kcalMin: 100, kcalMax: 800 };
  var KCAL_STEP = 10;
  function kcalBounds() {
    var b = root.EdoRecipeKcalBounds, ok = b && typeof b === 'object' &&
      typeof b.kcalMin === 'number' && typeof b.kcalMax === 'number' &&
      isFinite(b.kcalMin) && isFinite(b.kcalMax) && Math.floor(b.kcalMin) === b.kcalMin && Math.floor(b.kcalMax) === b.kcalMax &&
      b.kcalMin >= 0 && b.kcalMin < b.kcalMax && b.kcalMax <= 20000;
    return ok ? { min: b.kcalMin, max: b.kcalMax } : { min: KCAL_FALLBACK.kcalMin, max: KCAL_FALLBACK.kcalMax };
  }
  var TIME = [15, 30];                      // "up to N minutes", single choice
  var PROPS = ['vegetarian', 'vegan', 'protein', 'saved'];
  var PROTEIN_MIN = 30;
  var TRI_GROUPS = [
    { id: 'protein', items: ['meat', 'poultry', 'beef', 'pork', 'fish', 'seafood', 'egg', 'tofu', 'legumes', 'cheese'] },
    { id: 'side', items: ['rice', 'pasta', 'potato', 'bread'] },
    { id: 'taste', items: ['onion', 'garlic', 'cilantro', 'mushrooms', 'spicy'] }
  ];
  var ALLERGENS = ['gluten', 'milk', 'eggs', 'soy', 'fish', 'crustaceans', 'molluscs', 'nuts', 'peanuts', 'sesame', 'mustard', 'celery', 'sulphites'];
  var REGIONS = {
    europe: ['european', 'italian', 'swiss', 'french', 'greek', 'spanish', 'portuguese', 'nordic', 'mediterranean'],
    asia: ['japanese', 'indian', 'chinese', 'korean', 'thai', 'vietnamese', 'indonesian'],
    americas: ['american', 'mexican', 'brazilian', 'peruvian', 'hawaiian'],
    mena: ['middle_eastern', 'moroccan']
  };
  var REGION_IDS = ['europe', 'asia', 'americas', 'mena'];
  var TRI_ITEMS = [];
  TRI_GROUPS.forEach(function (g) { g.items.forEach(function (i) { TRI_ITEMS.push(i); }); });
  function groupOf(item) { for (var i = 0; i < TRI_GROUPS.length; i++) if (TRI_GROUPS[i].items.indexOf(item) !== -1) return TRI_GROUPS[i]; return null; }

  // kcal: { on, from, to }. "on" = checkbox «Kalorien eingrenzen». The filter only acts when on and the
  // range is narrower than the full bounds (kcalNarrow).
  function empty() { var b = kcalBounds(); return { meal: {}, kcal: { on: false, from: b.min, to: b.max }, time: 0, prop: {}, tri: {}, allergen: {}, region: {}, paused: {} }; }
  function clone(s) {
    var c = empty();
    ['meal', 'prop', 'tri', 'allergen', 'region', 'paused'].forEach(function (k) { Object.keys(s[k]).forEach(function (x) { c[k][x] = s[k][x]; }); });
    c.kcal = { on: !!s.kcal.on, from: s.kcal.from, to: s.kcal.to }; c.time = s.time; return c;
  }
  // Allow-list rebuild for any state that comes from outside (later: device storage). Unknown keys are dropped.
  function sanitize(x) {
    var s = empty();
    if (!x || typeof x !== 'object') return s;
    var pick = function (src, allowed, ok) { var o = {}; if (src && typeof src === 'object') allowed.forEach(function (k) { if (has(src, k) && ok(src[k])) o[k] = src[k]; }); return o; };
    var isTrue = function (v) { return v === true; };
    s.meal = pick(x.meal, MEALS, isTrue);
    s.prop = pick(x.prop, PROPS, isTrue);
    s.tri = pick(x.tri, TRI_ITEMS, function (v) { return v === 'in' || v === 'out'; });
    s.allergen = pick(x.allergen, ALLERGENS, isTrue);
    s.region = pick(x.region, REGION_IDS, isTrue);
    // Calories are never restored from outside data (session only): kcal stays off with the full range.
    s.time = TIME.indexOf(x.time) !== -1 ? x.time : 0;
    var keys = chipKeys(s);
    s.paused = pick(x.paused, keys, isTrue);
    return s;
  }

  // ---------- chips ----------
  // One chip per include-only group (meal, region) and per single value elsewhere. Order = sheet order.
  function chipKeys(s) {
    var out = [];
    if (MEALS.some(function (m) { return s.meal[m]; })) out.push('meal');
    if (kcalNarrow(s)) out.push('kcal');
    if (s.time) out.push('time');
    PROPS.forEach(function (p) { if (s.prop[p]) out.push('prop:' + p); });
    TRI_ITEMS.forEach(function (i) { if (s.tri[i]) out.push('tri:' + i); });
    ALLERGENS.forEach(function (a) { if (s.allergen[a]) out.push('allergen:' + a); });
    if (REGION_IDS.some(function (r) { return s.region[r]; })) out.push('region');
    return out;
  }
  // Chip descriptors for the UI: { key, type, ids[], mode, paused }
  function chips(s) {
    return chipKeys(s).map(function (key) {
      var c = { key: key, paused: !!s.paused[key] }, p = key.split(':');
      c.type = p[0];
      if (key === 'meal') c.ids = MEALS.filter(function (m) { return s.meal[m]; });
      else if (key === 'region') c.ids = REGION_IDS.filter(function (r) { return s.region[r]; });
      else if (key === 'kcal') c.ids = [String(s.kcal.from), String(s.kcal.to)];
      else if (key === 'time') c.ids = [String(s.time)];
      else c.ids = [p[1]];
      if (c.type === 'tri') c.mode = s.tri[p[1]];
      else if (c.type === 'allergen') c.mode = 'out';
      else c.mode = 'in';
      return c;
    });
  }
  function activeCount(s) { return chipKeys(s).filter(function (k) { return !s.paused[k]; }).length; }
  function isEmpty(s) { return chipKeys(s).length === 0; }

  // ---------- edits (mutate s, return s) ----------
  function toggleMeal(s, m) { if (MEALS.indexOf(m) === -1) return s; if (s.meal[m]) delete s.meal[m]; else s.meal[m] = true; delete s.paused.meal; return s; }
  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }
  function clampKcal(n) { var b = kcalBounds(); return Math.min(b.max, Math.max(b.min, n)); }
  // The checkbox is ticked and at least one end was moved inwards.
  function kcalNarrow(s) { var b = kcalBounds(); return !!s.kcal.on && (s.kcal.from > b.min || s.kcal.to < b.max); }
  function setKcalOn(s, on) { s.kcal.on = on === true; delete s.paused.kcal; return s; }
  // Sets one end ('from' | 'to') to an integer kcal value, clamped to the bounds. Crossing rule: the moved
  // end wins and pushes the other end along (from > to -> to = from; to < from -> from = to). No swap, so the
  // value the user just set never jumps to the other field. Non-integers are ignored.
  function setKcalEnd(s, end, n) {
    if ((end !== 'from' && end !== 'to') || !isInt(n)) return s;
    n = clampKcal(n);
    s.kcal[end] = n;
    if (end === 'from' && s.kcal.from > s.kcal.to) s.kcal.to = s.kcal.from;
    if (end === 'to' && s.kcal.to < s.kcal.from) s.kcal.from = s.kcal.to;
    delete s.paused.kcal;
    return s;
  }
  // Parses a typed number-field value: optional surrounding spaces, 1-6 digits. Anything else -> null (revert).
  function parseKcalInput(text) {
    if (typeof text !== 'string') return null;
    var t = text.replace(/^\s+|\s+$/g, '');
    return /^\d{1,6}$/.test(t) ? parseInt(t, 10) : null;
  }
  function setTime(s, n) { s.time = (TIME.indexOf(n) !== -1 && s.time !== n) ? n : 0; delete s.paused.time; return s; }
  function toggleProp(s, p) { if (PROPS.indexOf(p) === -1) return s; if (s.prop[p]) delete s.prop[p]; else s.prop[p] = true; delete s.paused['prop:' + p]; return s; }
  function cycleTri(s, i) {
    if (TRI_ITEMS.indexOf(i) === -1) return s;
    var v = s.tri[i];
    if (!v) s.tri[i] = 'in'; else if (v === 'in') s.tri[i] = 'out'; else delete s.tri[i];
    delete s.paused['tri:' + i]; return s;
  }
  function toggleAllergen(s, a) { if (ALLERGENS.indexOf(a) === -1) return s; if (s.allergen[a]) delete s.allergen[a]; else s.allergen[a] = true; delete s.paused['allergen:' + a]; return s; }
  function toggleRegion(s, r) { if (REGION_IDS.indexOf(r) === -1) return s; if (s.region[r]) delete s.region[r]; else s.region[r] = true; delete s.paused.region; return s; }
  function togglePause(s, key) { if (chipKeys(s).indexOf(key) === -1) return s; if (s.paused[key]) delete s.paused[key]; else s.paused[key] = true; return s; }
  function remove(s, key) {
    var p = key.split(':');
    delete s.paused[key];
    if (key === 'meal') s.meal = {};
    else if (key === 'region') s.region = {};
    else if (key === 'kcal') { var b = kcalBounds(); s.kcal = { on: false, from: b.min, to: b.max }; } // unticks the checkbox, full range
    else if (key === 'time') s.time = 0;
    else if (p[0] === 'prop') delete s.prop[p[1]];
    else if (p[0] === 'tri') delete s.tri[p[1]];
    else if (p[0] === 'allergen') delete s.allergen[p[1]];
    return s;
  }

  // ---------- matching ----------
  // r: { meal, kcal, min, p, cui, saved, f: [flags], d: [diet], a: [allergens] }
  function matches(r, s) {
    var on = function (key) { return !s.paused[key]; };
    var hasIn = function (arr, x) { return !!arr && arr.indexOf(x) !== -1; };
    var meals = MEALS.filter(function (m) { return s.meal[m]; });
    if (meals.length && on('meal') && meals.indexOf(r.meal) === -1) return false;
    if (kcalNarrow(s) && on('kcal') && !(r.kcal >= s.kcal.from && r.kcal <= s.kcal.to)) return false; // both ends inclusive
    if (s.time && on('time') && !(r.min <= s.time)) return false;
    if (s.prop.vegetarian && on('prop:vegetarian') && !hasIn(r.d, 'vegetarian')) return false;
    if (s.prop.vegan && on('prop:vegan') && !hasIn(r.d, 'vegan')) return false;
    if (s.prop.protein && on('prop:protein') && !(r.p >= PROTEIN_MIN)) return false;
    if (s.prop.saved && on('prop:saved') && !r.saved) return false;
    for (var g = 0; g < TRI_GROUPS.length; g++) {
      var items = TRI_GROUPS[g].items, wanted = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i], v = s.tri[it];
        if (!v || !on('tri:' + it)) continue;
        if (v === 'out' && hasIn(r.f, it)) return false;
        if (v === 'in') wanted.push(it);
      }
      if (wanted.length && !wanted.some(function (w) { return hasIn(r.f, w); })) return false;
    }
    for (var a = 0; a < ALLERGENS.length; a++) {
      var al = ALLERGENS[a];
      if (s.allergen[al] && on('allergen:' + al) && hasIn(r.a, al)) return false;
    }
    var regs = REGION_IDS.filter(function (x) { return s.region[x]; });
    if (regs.length && on('region') && !regs.some(function (x) { return REGIONS[x].indexOf(r.cui) !== -1; })) return false;
    return true;
  }
  function count(list, s) { var n = 0; for (var i = 0; i < list.length; i++) if (matches(list[i], s)) n++; return n; }

  // Device persistence keeps only exclusions (tri 'out' and allergens). Meal, calories, time,
  // properties, cuisine, includes and paused flags stay in the session.
  function exclusionsOnly(s) {
    var out = empty();
    TRI_ITEMS.forEach(function (i) { if (s.tri[i] === 'out') out.tri[i] = 'out'; });
    ALLERGENS.forEach(function (a) { if (s.allergen[a]) out.allergen[a] = true; });
    return out;
  }

  root.EdoFilterCore = {
    MEALS: MEALS, KCAL_STEP: KCAL_STEP, kcalBounds: kcalBounds, kcalNarrow: kcalNarrow, TIME: TIME, PROPS: PROPS, PROTEIN_MIN: PROTEIN_MIN, TRI_GROUPS: TRI_GROUPS,
    ALLERGENS: ALLERGENS, REGIONS: REGIONS, REGION_IDS: REGION_IDS, groupOf: groupOf,
    empty: empty, clone: clone, sanitize: sanitize, exclusionsOnly: exclusionsOnly, chips: chips, chipKeys: chipKeys, activeCount: activeCount, isEmpty: isEmpty,
    toggleMeal: toggleMeal, setKcalOn: setKcalOn, setKcalEnd: setKcalEnd, parseKcalInput: parseKcalInput, clampKcal: clampKcal, setTime: setTime, toggleProp: toggleProp, cycleTri: cycleTri,
    toggleAllergen: toggleAllergen, toggleRegion: toggleRegion, togglePause: togglePause, remove: remove,
    matches: matches, count: count
  };
})(typeof window !== 'undefined' ? window : globalThis);
