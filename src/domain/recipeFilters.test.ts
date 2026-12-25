import { describe, expect, it } from '@rstest/core';
import {
  FILTER_ALLERGENS,
  FILTER_TRI_GROUPS,
  activeCount,
  applyProfileDislikeChange,
  chips,
  clampKcal,
  cloneFilterState,
  cycleTri,
  deriveRecipeFacets,
  emptyFilterState,
  emptyProfileExclusionMemory,
  exclusionsOnly,
  isEmptyFilter,
  kcalBounds,
  kcalNarrow,
  matchesFilter,
  memoryAfterChipRemove,
  memoryAfterProfileChange,
  memoryFromAppliedFilters,
  parseKcalInput,
  readProfileExclusionMemory,
  readStoredExclusions,
  resolveProfileExclusions,
  sanitizeFilterState,
  serializeExclusions,
  serializeProfileExclusionMemory,
  setKcalEnd,
  setKcalOn,
  setTime,
  toggleAllergen,
  toggleMeal,
  togglePause,
  toggleProp,
  toggleRegion,
  removeFilter,
  withProfileExclusions,
  type FilterRecipe,
} from './recipeFilters.ts';

const recipe = (patch: Partial<FilterRecipe> & { id: string }): FilterRecipe & { id: string } => ({
  meal: 'dinner',
  kcal: 500,
  min: 25,
  p: 30,
  cui: 'italian',
  saved: false,
  f: [],
  d: [],
  a: [],
  ...patch,
});

const salmon = recipe({
  id: 'salmon',
  kcal: 480,
  min: 20,
  p: 36,
  cui: 'european',
  f: ['fish', 'garlic', 'potato'],
  a: ['fish'],
});
const pho = recipe({
  id: 'pho',
  meal: 'lunch',
  kcal: 430,
  min: 30,
  p: 31,
  cui: 'vietnamese',
  f: ['meat', 'beef', 'onion', 'cilantro', 'pasta'],
  a: ['fish', 'celery'],
});
const curry = recipe({
  id: 'curry',
  kcal: 582,
  min: 30,
  p: 22,
  cui: 'indian',
  f: ['onion', 'garlic', 'legumes'],
  d: ['vegetarian', 'vegan'],
  a: ['celery', 'mustard'],
});
const muesli = recipe({
  id: 'muesli',
  meal: 'breakfast',
  kcal: 350,
  min: 5,
  p: 14,
  cui: 'swiss',
  d: ['vegetarian'],
  a: ['gluten', 'milk', 'nuts'],
  saved: true,
});
const big = recipe({
  id: 'big',
  kcal: 720,
  min: 45,
  p: 42,
  cui: 'brazilian',
  f: ['meat', 'pork', 'rice'],
});
const ALL = [salmon, pho, curry, muesli, big];
const ids = (state: ReturnType<typeof emptyFilterState>) =>
  ALL.filter((item) => matchesFilter(item, state)).map((item) => item.id);

const bounds = kcalBounds();
const kcal = (on: boolean, from: number, to: number) => {
  const state = emptyFilterState();
  setKcalOn(state, on);
  setKcalEnd(state, 'from', from);
  setKcalEnd(state, 'to', to);
  return state;
};

describe('recipe filter core', () => {
  it('empty state matches everything', () => {
    expect(ids(emptyFilterState())).toEqual(ALL.map((item) => item.id));
    expect(activeCount(emptyFilterState())).toBe(0);
    expect(isEmptyFilter(emptyFilterState())).toBe(true);
  });

  it('meal multi-select is OR (lunch + dinner)', () => {
    const state = toggleMeal(toggleMeal(emptyFilterState(), 'lunch'), 'dinner');
    expect(ids(state)).toEqual(['salmon', 'pho', 'curry', 'big']);
    expect(chips(state).map((chip) => [chip.key, chip.ids.join('+')])).toEqual([
      ['meal', 'lunch+dinner'],
    ]);
    toggleMeal(state, 'lunch');
    expect(ids(state)).toEqual(['salmon', 'curry', 'big']);
  });

  it('time is a single choice upper limit, tapping again clears', () => {
    const state = emptyFilterState();
    setTime(state, 15);
    expect(ids(state)).toEqual(['muesli']);
    setTime(state, 15);
    expect(state.time).toBe(0);
  });

  it('calorie bounds are the catalog range rounded outwards to 50', () => {
    expect(bounds).toEqual({ min: 100, max: 800 });
    expect(emptyFilterState().kcal).toEqual({ on: false, from: 100, to: 800 });
  });

  it('calorie range: both ends inclusive, only while the checkbox is ticked', () => {
    expect(ids(kcal(true, 350, 600))).toEqual(['salmon', 'pho', 'curry', 'muesli']);
    expect(ids(kcal(true, 430, 480))).toEqual(['salmon', 'pho']);
    expect(ids(kcal(true, 431, 479))).toEqual([]);
    expect(ids(kcal(false, 350, 600))).toEqual(ALL.map((item) => item.id));
    expect(chips(kcal(true, 350, 600)).map((chip) => [chip.key, chip.ids.join('-')])).toEqual([
      ['kcal', '350-600'],
    ]);
  });

  it('calorie range: full range is a no-op, even with the checkbox ticked', () => {
    const state = kcal(true, bounds.min, bounds.max);
    expect(kcalNarrow(state)).toBe(false);
    expect(ids(state)).toEqual(ALL.map((item) => item.id));
    expect(chips(state)).toEqual([]);
    expect(isEmptyFilter(state)).toBe(true);
    expect(kcalNarrow(kcal(true, 110, bounds.max))).toBe(true);
    expect(kcalNarrow(kcal(true, bounds.min, 790))).toBe(true);
  });

  it('calorie range: values are clamped; a crossing end pushes the other along', () => {
    const state = kcal(true, 300, 600);
    setKcalEnd(state, 'from', 20);
    expect(state.kcal).toEqual({ on: true, from: 100, to: 600 });
    setKcalEnd(state, 'to', 5000);
    expect(state.kcal).toEqual({ on: true, from: 100, to: 800 });
    setKcalEnd(state, 'from', 300);
    setKcalEnd(state, 'to', 600);
    setKcalEnd(state, 'from', 700);
    expect(state.kcal).toEqual({ on: true, from: 700, to: 700 });
    setKcalEnd(state, 'to', 400);
    expect(state.kcal).toEqual({ on: true, from: 400, to: 400 });
    setKcalEnd(state, 'from', 250.5);
    setKcalEnd(state, 'to', Number.NaN);
    setKcalEnd(state, 'from', '300');
    setKcalEnd(state, 'middle', 300);
    expect(state.kcal).toEqual({ on: true, from: 400, to: 400 });
  });

  it('calorie number field: only plain integers parse', () => {
    expect(parseKcalInput('350')).toBe(350);
    expect(parseKcalInput('  420 ')).toBe(420);
    expect(parseKcalInput('0350')).toBe(350);
    for (const bad of ['', ' ', 'abc', '3.5', '3,5', '-5', '+5', '1e3', '0x10', '12 kcal', '1234567', null, 350]) {
      expect(parseKcalInput(bad)).toBeNull();
    }
    const state = kcal(true, 300, 600);
    setKcalEnd(state, 'from', parseKcalInput('99999'));
    expect(state.kcal.from).toBe(800);
    expect(clampKcal(20)).toBe(100);
  });

  it('calorie chip: pause ignores the range; X unticks the checkbox and resets the range', () => {
    const state = kcal(true, 350, 500);
    cycleTri(state, 'onion');
    cycleTri(state, 'onion');
    expect(ids(state)).toEqual(['salmon', 'muesli']);
    togglePause(state, 'kcal');
    expect(ids(state)).toEqual(['salmon', 'muesli', 'big']);
    expect(chips(state).find((chip) => chip.key === 'kcal')?.paused).toBe(true);
    setKcalEnd(state, 'to', 450);
    expect(state.paused.kcal).toBeUndefined();
    togglePause(state, 'kcal');
    removeFilter(state, 'kcal');
    expect(state.kcal).toEqual({ on: false, from: 100, to: 800 });
    expect(Object.keys(state.paused)).toEqual([]);
  });

  it('clone copies the calorie range without sharing it', () => {
    const state = kcal(true, 350, 600);
    const draft = cloneFilterState(state);
    setKcalEnd(draft, 'from', 400);
    setKcalOn(draft, false);
    expect(state.kcal).toEqual({ on: true, from: 350, to: 600 });
  });

  it('sanitize ignores calories in stored data', () => {
    for (const stored of [500, { on: true, from: 350, to: 600 }, '350-600', null]) {
      const state = sanitizeFilterState({
        kcal: stored,
        paused: { kcal: true },
        tri: { onion: 'out' },
      });
      expect(state.kcal).toEqual({ on: false, from: 100, to: 800 });
      expect(state.paused).toEqual({});
      expect(state.tri).toEqual({ onion: 'out' });
    }
    expect(exclusionsOnly(kcal(true, 350, 600)).kcal).toEqual({
      on: false,
      from: 100,
      to: 800,
    });
  });

  it('tri-state cycles neutral -> in -> out -> neutral', () => {
    const state = emptyFilterState();
    cycleTri(state, 'onion');
    expect(state.tri.onion).toBe('in');
    expect(ids(state)).toEqual(['pho', 'curry']);
    cycleTri(state, 'onion');
    expect(state.tri.onion).toBe('out');
    expect(ids(state)).toEqual(['salmon', 'muesli', 'big']);
    cycleTri(state, 'onion');
    expect(state.tri.onion).toBeUndefined();
    expect(isEmptyFilter(state)).toBe(true);
  });

  it('includes are OR within a group, AND across groups; excludes always remove', () => {
    const state = emptyFilterState();
    cycleTri(state, 'fish');
    cycleTri(state, 'legumes');
    expect(ids(state)).toEqual(['salmon', 'curry']);
    cycleTri(state, 'potato');
    expect(ids(state)).toEqual(['salmon']);
    cycleTri(state, 'garlic');
    cycleTri(state, 'garlic');
    expect(ids(state)).toEqual([]);
  });

  it('properties are AND', () => {
    const state = toggleProp(toggleProp(emptyFilterState(), 'vegetarian'), 'protein');
    expect(ids(state)).toEqual([]);
    toggleProp(state, 'protein');
    toggleProp(state, 'saved');
    expect(ids(state)).toEqual(['muesli']);
    expect(ids(toggleProp(emptyFilterState(), 'vegan'))).toEqual(['curry']);
  });

  it('allergens are exclude-only and strict', () => {
    const state = toggleAllergen(toggleAllergen(emptyFilterState(), 'celery'), 'gluten');
    expect(ids(state)).toEqual(['salmon', 'big']);
    expect(chips(state).map((chip) => chip.mode)).toEqual(['out', 'out']);
  });

  it('cuisine regions are OR', () => {
    const state = toggleRegion(toggleRegion(emptyFilterState(), 'asia'), 'americas');
    expect(ids(state)).toEqual(['pho', 'curry', 'big']);
  });

  it('pause keeps the chip but ignores the filter; remove drops it', () => {
    const state = cycleTri(cycleTri(kcal(true, bounds.min, 500), 'onion'), 'onion');
    expect(ids(state)).toEqual(['salmon', 'muesli']);
    togglePause(state, 'kcal');
    expect(ids(state)).toEqual(['salmon', 'muesli', 'big']);
    expect(activeCount(state)).toBe(1);
    expect(chips(state).filter((chip) => chip.paused)).toHaveLength(1);
    togglePause(state, 'nope');
    expect(Object.keys(state.paused)).toEqual(['kcal']);
    removeFilter(state, 'kcal');
    expect(state.kcal).toEqual({ on: false, from: bounds.min, to: bounds.max });
    expect(Object.keys(state.paused)).toEqual([]);
    removeFilter(state, 'tri:onion');
    expect(isEmptyFilter(state)).toBe(true);
  });

  it('editing a paused filter resumes it', () => {
    const state = toggleMeal(emptyFilterState(), 'lunch');
    togglePause(state, 'meal');
    toggleMeal(state, 'dinner');
    expect(state.paused.meal).toBeUndefined();
  });

  it('clone is deep enough that drafts do not leak', () => {
    const state = toggleMeal(emptyFilterState(), 'lunch');
    const draft = cloneFilterState(state);
    toggleMeal(draft, 'dinner');
    cycleTri(draft, 'onion');
    expect(Object.keys(state.meal)).toEqual(['lunch']);
    expect(state.tri).toEqual({});
  });

  it('sanitize keeps only allow-listed keys and values', () => {
    const evil = JSON.parse(
      '{"meal":{"lunch":true,"__proto__":{"x":1},"brunch":true},"kcal":450,"time":30,"tri":{"onion":"out","garlic":"maybe","constructor":"in"},"allergen":{"gluten":true,"milk":1},"region":{"asia":true,"mars":true},"prop":{"saved":true},"paused":{"tri:onion":true,"meal:x":true},"extra":1}',
    ) as unknown;
    const state = sanitizeFilterState(evil);
    expect(state.meal).toEqual({ lunch: true });
    expect(state.kcal).toEqual({ on: false, from: bounds.min, to: bounds.max });
    expect(state.time).toBe(30);
    expect(state.tri).toEqual({ onion: 'out' });
    expect(state.allergen).toEqual({ gluten: true });
    expect(state.region).toEqual({ asia: true });
    expect(state.paused).toEqual({ 'tri:onion': true });
    expect(Object.hasOwn(state, 'extra')).toBe(false);
    expect(sanitizeFilterState(null)).toEqual(emptyFilterState());
    expect(Object.prototype).not.toHaveProperty('x');
  });

  it('exclusionsOnly keeps only tri-out and allergens', () => {
    const state = emptyFilterState();
    toggleMeal(state, 'lunch');
    setKcalOn(state, true);
    setKcalEnd(state, 'to', 600);
    setTime(state, 15);
    toggleProp(state, 'vegan');
    toggleRegion(state, 'asia');
    cycleTri(state, 'onion');
    cycleTri(state, 'garlic');
    cycleTri(state, 'garlic');
    toggleAllergen(state, 'gluten');
    togglePause(state, 'allergen:gluten');
    const only = exclusionsOnly(state);
    expect(only.meal).toEqual({});
    expect(only.kcal).toEqual({ on: false, from: bounds.min, to: bounds.max });
    expect(only.time).toBe(0);
    expect(only.prop).toEqual({});
    expect(only.region).toEqual({});
    expect(only.tri).toEqual({ garlic: 'out' });
    expect(only.allergen).toEqual({ gluten: true });
    expect(only.paused).toEqual({});
    expect(sanitizeFilterState(only).tri.garlic).toBe('out');
  });

  it('stored exclusions drop unknown keys, includes, and oversized or broken text', () => {
    const state = emptyFilterState();
    cycleTri(state, 'garlic');
    cycleTri(state, 'garlic');
    toggleAllergen(state, 'gluten');
    toggleMeal(state, 'lunch');
    const json = serializeExclusions(state);
    expect(json).toBe('{"v":1,"tri":{"garlic":"out"},"allergen":{"gluten":true}}');
    const loaded = readStoredExclusions(json);
    expect(loaded.discardKey).toBe(false);
    expect(loaded.state.tri).toEqual({ garlic: 'out' });
    expect(loaded.state.allergen).toEqual({ gluten: true });
    expect(loaded.state.meal).toEqual({});
    expect(serializeExclusions(emptyFilterState())).toBeNull();
    expect(readStoredExclusions(null)).toEqual({
      state: emptyFilterState(),
      discardKey: false,
    });
    expect(readStoredExclusions('{').discardKey).toBe(true);
    expect(readStoredExclusions('x'.repeat(2049)).discardKey).toBe(true);
    const polluted = readStoredExclusions(
      '{"v":1,"tri":{"__proto__":"out","onion":"in","garlic":"out"},"allergen":{"constructor":true,"milk":true},"meal":{"lunch":true}}',
    );
    expect(polluted.state.tri).toEqual({ garlic: 'out' });
    expect(polluted.state.allergen).toEqual({ milk: true });
    expect(polluted.state.meal).toEqual({});
  });

  it('profile dislikes seed as excludes and do not override an include', () => {
    const seeded = withProfileExclusions(emptyFilterState(), ['meat', 'nope', 'onion']);
    expect(seeded.tri).toEqual({ meat: 'out', onion: 'out' });
    const included = emptyFilterState();
    cycleTri(included, 'onion');
    expect(withProfileExclusions(included, ['onion']).tri.onion).toBe('in');
  });

  it('a removed profile dislike stays off after a reload', () => {
    const profile = ['onion'];
    const removed = memoryAfterChipRemove(
      emptyProfileExclusionMemory(),
      'tri:onion',
      profile,
    );
    expect(resolveProfileExclusions(removed, profile).tri.onion).toBeUndefined();
    const saved = serializeProfileExclusionMemory(removed);
    expect(saved).toContain('"dismissed":["onion"]');
    expect(saved).not.toContain('kcal');
    const loaded = readProfileExclusionMemory(saved);
    expect(loaded.discardKey).toBe(false);
    expect(resolveProfileExclusions(loaded.memory, profile).tri.onion).toBeUndefined();
  });

  it('a reload keeps manual exclusions and the current profile dislikes', () => {
    const applied = withProfileExclusions(emptyFilterState(), ['onion']);
    toggleAllergen(applied, 'gluten');
    setKcalOn(applied, true);
    setKcalEnd(applied, 'from', 350);
    const savedMemory = memoryFromAppliedFilters(
      applied,
      ['onion'],
      emptyProfileExclusionMemory(),
    );
    const changed = memoryAfterProfileChange(savedMemory, ['onion'], ['cilantro']);
    const live = resolveProfileExclusions(changed, ['cilantro']);
    expect(live.tri.cilantro).toBe('out');
    expect(live.tri.onion).toBeUndefined();
    expect(live.allergen.gluten).toBe(true);
    expect(live.kcal.on).toBe(false);
    const raw = serializeProfileExclusionMemory(changed);
    expect(raw).not.toContain('kcal');
    expect(raw).not.toContain('onion');
    const reloaded = resolveProfileExclusions(
      readProfileExclusionMemory(raw).memory,
      ['cilantro'],
    );
    expect(reloaded.tri).toEqual({ cilantro: 'out' });
    expect(reloaded.allergen.gluten).toBe(true);
  });

  it('turning a removed profile dislike off and on seeds it again', () => {
    const removed = memoryAfterChipRemove(
      emptyProfileExclusionMemory(),
      'tri:onion',
      ['onion'],
    );
    const cleared = memoryAfterProfileChange(removed, ['onion'], []);
    const again = memoryAfterProfileChange(cleared, [], ['onion']);
    expect(resolveProfileExclusions(again, ['onion']).tri.onion).toBe('out');
  });

  it('a removed profile dislike stays off, and a later profile edit still applies', () => {
    const seeded = withProfileExclusions(emptyFilterState(), ['mushrooms']);
    removeFilter(seeded, 'tri:mushrooms');
    const kept = applyProfileDislikeChange(seeded, ['mushrooms'], ['mushrooms', 'onion']);
    expect(kept.tri.mushrooms).toBeUndefined();
    expect(kept.tri.onion).toBe('out');
    const dropped = applyProfileDislikeChange(kept, ['mushrooms', 'onion'], ['onion']);
    expect(dropped.tri.onion).toBe('out');
    expect(dropped.tri.mushrooms).toBeUndefined();
  });

  it('facets treat vegan as vegetarian and count an allergen still to check', () => {
    const facets = deriveRecipeFacets({
      ingredients: [{ food: 'red_lentils' }, { food: 'garlic' }, { food: 'eggs' }],
      preferenceTags: ['onion'],
      tags: ['vegan'],
      allergens: ['gluten'],
      allergensToCheck: ['soy'],
    });
    expect(facets.d).toEqual(['vegetarian', 'vegan']);
    expect(facets.f).toEqual(['egg', 'garlic', 'legumes', 'onion']);
    expect(facets.a).toEqual(
      FILTER_ALLERGENS.filter((item) => item === 'gluten' || item === 'soy'),
    );
    expect(FILTER_TRI_GROUPS.flatMap((group) => group.items)).toContain('onion');
  });

  it('anti_inflammatory prop filters to fits and fits_with_changes, supports pause, and is not persisted', () => {
    const fitsItem = recipe({ id: 'fits', ai: 'fits' });
    const changesItem = recipe({ id: 'changes', ai: 'fits_with_changes' });
    const notItem = recipe({ id: 'not', ai: 'not_suitable' });
    const missingItem = recipe({ id: 'missing' });
    const pool = [fitsItem, changesItem, notItem, missingItem];

    const state = toggleProp(emptyFilterState(), 'anti_inflammatory');
    expect(chips(state)).toEqual([
      {
        key: 'prop:anti_inflammatory',
        type: 'prop',
        ids: ['anti_inflammatory'],
        mode: 'in',
        paused: false,
      },
    ]);
    expect(
      pool.filter((item) => matchesFilter(item, state)).map((item) => item.id),
    ).toEqual(['fits', 'changes']);

    togglePause(state, 'prop:anti_inflammatory');
    expect(
      pool.filter((item) => matchesFilter(item, state)).map((item) => item.id),
    ).toEqual(['fits', 'changes', 'not', 'missing']);

    expect(exclusionsOnly(state).prop.anti_inflammatory).toBeUndefined();
    expect(serializeExclusions(state)).toBeNull();
    expect(
      sanitizeFilterState({ prop: { anti_inflammatory: true, bad: true } }).prop,
    ).toEqual({ anti_inflammatory: true });
  });
});
