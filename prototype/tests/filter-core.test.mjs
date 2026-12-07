// Run: node --test tests/filter-core.test.mjs   (from the prototype/ folder; Node >= 20)
import test from 'node:test';
import assert from 'node:assert/strict';

await import('../filter-core.js');
await import('../data/recipe-facets.js');
const C = globalThis.EdoFilterCore;
const FACETS = globalThis.EdoRecipeFacets;

const R = (o) => Object.assign({ meal: 'dinner', kcal: 500, min: 25, p: 30, cui: 'italian', saved: false, f: [], d: [], a: [] }, o);
const salmon = R({ id: 'salmon', kcal: 480, min: 20, p: 36, cui: 'european', f: ['fish', 'garlic', 'potato'], a: ['fish'] });
const pho = R({ id: 'pho', meal: 'lunch', kcal: 430, min: 30, p: 31, cui: 'vietnamese', f: ['meat', 'beef', 'onion', 'cilantro', 'pasta'], a: ['fish', 'celery'] });
const curry = R({ id: 'curry', kcal: 582, min: 30, p: 22, cui: 'indian', f: ['onion', 'garlic', 'legumes'], d: ['vegetarian', 'vegan'], a: ['celery', 'mustard'] });
const muesli = R({ id: 'muesli', meal: 'breakfast', kcal: 350, min: 5, p: 14, cui: 'swiss', d: ['vegetarian'], a: ['gluten', 'milk', 'nuts'], saved: true });
const big = R({ id: 'big', kcal: 720, min: 45, p: 42, cui: 'brazilian', f: ['meat', 'pork', 'rice'] });
const ALL = [salmon, pho, curry, muesli, big];
const ids = (s) => ALL.filter((r) => C.matches(r, s)).map((r) => r.id);

test('empty state matches everything', () => {
  assert.deepEqual(ids(C.empty()), ALL.map((r) => r.id));
  assert.equal(C.activeCount(C.empty()), 0);
  assert.equal(C.isEmpty(C.empty()), true);
});

test('meal multi-select is OR (lunch + dinner)', () => {
  const s = C.toggleMeal(C.toggleMeal(C.empty(), 'lunch'), 'dinner');
  assert.deepEqual(ids(s), ['salmon', 'pho', 'curry', 'big']);
  assert.deepEqual(C.chips(s).map((c) => [c.key, c.ids.join('+')]), [['meal', 'lunch+dinner']]);
  C.toggleMeal(s, 'lunch');
  assert.deepEqual(ids(s), ['salmon', 'curry', 'big']);
});

test('calories and time are single choice upper limits, tapping again clears', () => {
  const s = C.setKcal(C.empty(), 500);
  assert.deepEqual(ids(s), ['salmon', 'pho', 'muesli']);
  C.setKcal(s, 600);
  assert.equal(s.kcal, 600);
  C.setKcal(s, 600);
  assert.equal(s.kcal, 0);
  C.setKcal(s, 450);
  assert.equal(s.kcal, 0, 'only the presets are accepted');
  C.setTime(s, 15);
  assert.deepEqual(ids(s), ['muesli']);
});

test('tri-state cycles neutral -> in -> out -> neutral', () => {
  const s = C.empty();
  C.cycleTri(s, 'onion'); assert.equal(s.tri.onion, 'in');
  assert.deepEqual(ids(s), ['pho', 'curry']);
  C.cycleTri(s, 'onion'); assert.equal(s.tri.onion, 'out');
  assert.deepEqual(ids(s), ['salmon', 'muesli', 'big']);
  C.cycleTri(s, 'onion'); assert.equal(s.tri.onion, undefined);
  assert.equal(C.isEmpty(s), true);
});

test('includes are OR within a group, AND across groups; excludes always remove', () => {
  const s = C.empty();
  C.cycleTri(s, 'fish'); C.cycleTri(s, 'legumes'); // protein group: fish OR legumes
  assert.deepEqual(ids(s), ['salmon', 'curry']);
  C.cycleTri(s, 'potato'); // side group: AND potato
  assert.deepEqual(ids(s), ['salmon']);
  C.cycleTri(s, 'garlic'); C.cycleTri(s, 'garlic'); // taste group: exclude garlic
  assert.deepEqual(ids(s), []);
});

test('properties are AND', () => {
  const s = C.toggleProp(C.toggleProp(C.empty(), 'vegetarian'), 'protein');
  assert.deepEqual(ids(s), []);
  C.toggleProp(s, 'protein'); C.toggleProp(s, 'saved');
  assert.deepEqual(ids(s), ['muesli']);
  const v = C.toggleProp(C.empty(), 'vegan');
  assert.deepEqual(ids(v), ['curry']);
});

test('allergens are exclude-only and strict', () => {
  const s = C.toggleAllergen(C.toggleAllergen(C.empty(), 'celery'), 'gluten');
  assert.deepEqual(ids(s), ['salmon', 'big']);
  assert.deepEqual(C.chips(s).map((c) => c.mode), ['out', 'out']);
});

test('cuisine regions are OR', () => {
  const s = C.toggleRegion(C.toggleRegion(C.empty(), 'asia'), 'americas');
  assert.deepEqual(ids(s), ['pho', 'curry', 'big']);
});

test('pause keeps the chip but ignores the filter; remove drops it', () => {
  const s = C.setKcal(C.cycleTri(C.cycleTri(C.empty(), 'onion'), 'onion'), 500);
  assert.deepEqual(ids(s), ['salmon', 'muesli']);
  C.togglePause(s, 'kcal');
  assert.deepEqual(ids(s), ['salmon', 'muesli', 'big']);
  assert.equal(C.activeCount(s), 1);
  assert.equal(C.chips(s).filter((c) => c.paused).length, 1);
  C.togglePause(s, 'nope');
  assert.deepEqual(Object.keys(s.paused), ['kcal']);
  C.remove(s, 'kcal');
  assert.equal(s.kcal, 0);
  assert.deepEqual(Object.keys(s.paused), []);
  C.remove(s, 'tri:onion');
  assert.equal(C.isEmpty(s), true);
});

test('editing a paused filter resumes it', () => {
  const s = C.toggleMeal(C.empty(), 'lunch');
  C.togglePause(s, 'meal');
  C.toggleMeal(s, 'dinner');
  assert.equal(s.paused.meal, undefined);
});

test('clone is deep enough that drafts do not leak', () => {
  const s = C.toggleMeal(C.empty(), 'lunch');
  const d = C.clone(s);
  C.toggleMeal(d, 'dinner'); C.cycleTri(d, 'onion');
  assert.deepEqual(Object.keys(s.meal), ['lunch']);
  assert.deepEqual(s.tri, {});
});

test('sanitize keeps only allow-listed keys and values', () => {
  const evil = JSON.parse('{"meal":{"lunch":true,"__proto__":{"x":1},"brunch":true},"kcal":450,"time":30,"tri":{"onion":"out","garlic":"maybe","constructor":"in"},"allergen":{"gluten":true,"milk":1},"region":{"asia":true,"mars":true},"prop":{"saved":true},"paused":{"tri:onion":true,"meal:x":true},"extra":1}');
  const s = C.sanitize(evil);
  assert.deepEqual(s.meal, { lunch: true });
  assert.equal(s.kcal, 0);
  assert.equal(s.time, 30);
  assert.deepEqual(s.tri, { onion: 'out' });
  assert.deepEqual(s.allergen, { gluten: true });
  assert.deepEqual(s.region, { asia: true });
  assert.deepEqual(s.paused, { 'tri:onion': true });
  assert.equal(Object.prototype.hasOwnProperty.call(s, 'extra'), false);
  assert.deepEqual(C.sanitize(null), C.empty());
});

test('generated facets only use known flags, diets and allergens', () => {
  const flags = new Set(C.TRI_GROUPS.flatMap((g) => g.items));
  for (const [id, f] of Object.entries(FACETS)) {
    assert.match(id, /^[a-z0-9_]+$/);
    f.f.forEach((x) => assert.ok(flags.has(x), id + ' flag ' + x));
    f.d.forEach((x) => assert.ok(['vegetarian', 'vegan'].includes(x), id + ' diet ' + x));
    f.a.forEach((x) => assert.ok(C.ALLERGENS.includes(x), id + ' allergen ' + x));
    if (f.d.includes('vegan')) assert.ok(f.d.includes('vegetarian'), id + ' vegan implies vegetarian');
  }
  assert.equal(Object.keys(FACETS).length, 15);
});

test('exclusionsOnly keeps only tri-out and allergens', () => {
  const s = C.empty();
  C.toggleMeal(s, 'lunch');
  C.setKcal(s, 600);
  C.setTime(s, 15);
  C.toggleProp(s, 'vegan');
  C.toggleRegion(s, 'asia');
  C.cycleTri(s, 'onion'); // in
  C.cycleTri(s, 'garlic'); C.cycleTri(s, 'garlic'); // out
  C.toggleAllergen(s, 'gluten');
  C.togglePause(s, 'allergen:gluten');
  const e = C.exclusionsOnly(s);
  assert.deepEqual(e.meal, {});
  assert.equal(e.kcal, 0);
  assert.equal(e.time, 0);
  assert.deepEqual(e.prop, {});
  assert.deepEqual(e.region, {});
  assert.deepEqual(e.tri, { garlic: 'out' });
  assert.deepEqual(e.allergen, { gluten: true });
  assert.deepEqual(e.paused, {});
  assert.equal(C.sanitize(e).tri.garlic, 'out');
});
