/**
 * Recipe filter model (issue #129).
 * Port of `prototype/filter-core.js`. Pure: no DOM, no storage, no network.
 *
 * Meal, calories, time, properties, and cuisine are include-only.
 * Ingredient groups are tri-state (neutral, include, exclude).
 * Allergens are exclude-only and strict: "to check" counts as present.
 * Includes are OR within a group. Properties are AND. Excludes always remove.
 * Across groups the match is AND. A paused chip stays in the state and is ignored.
 *
 * The edit helpers mutate `state` and return it. Callers that keep a previous
 * value must `clone` first. `sanitize` rebuilds from an allow-list.
 */

import { RECIPE_ID_RE, isSafeRecordKey } from './schemas.ts';

export const FILTER_MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type FilterMeal = (typeof FILTER_MEALS)[number];

export const KCAL_MIN = 100;
export const KCAL_MAX = 800;
export const KCAL_STEP = 10;
export const FILTER_EXCLUSIONS_KEY = 'edovita.filters.exclusions.v1';
export const FILTER_EXCLUSIONS_MAX_CHARS = 2048;

export const FILTER_TIMES = [15, 30] as const;
export type FilterTime = (typeof FILTER_TIMES)[number];

export const FILTER_PROPS = ['vegetarian', 'vegan', 'protein', 'saved'] as const;
export type FilterProp = (typeof FILTER_PROPS)[number];

const PROTEIN_MIN_G = 30;

export const FILTER_TRI_GROUPS = [
  {
    id: 'protein',
    items: [
      'meat',
      'poultry',
      'beef',
      'pork',
      'fish',
      'seafood',
      'egg',
      'tofu',
      'legumes',
      'cheese',
    ],
  },
  { id: 'side', items: ['rice', 'pasta', 'potato', 'bread'] },
  { id: 'taste', items: ['onion', 'garlic', 'cilantro', 'mushrooms', 'spicy'] },
] as const;

export type TriGroupId = (typeof FILTER_TRI_GROUPS)[number]['id'];
export type TriItem = (typeof FILTER_TRI_GROUPS)[number]['items'][number];
export type TriMode = 'in' | 'out';

export const FILTER_TRI_ITEMS: readonly TriItem[] = FILTER_TRI_GROUPS.flatMap(
  (group) => group.items,
);

export const FILTER_ALLERGENS = [
  'gluten',
  'milk',
  'eggs',
  'soy',
  'fish',
  'crustaceans',
  'molluscs',
  'nuts',
  'peanuts',
  'sesame',
  'mustard',
  'celery',
  'sulphites',
] as const;
export type FilterAllergen = (typeof FILTER_ALLERGENS)[number];

export const FILTER_REGIONS = {
  europe: [
    'european',
    'italian',
    'swiss',
    'french',
    'greek',
    'spanish',
    'portuguese',
    'nordic',
    'mediterranean',
  ],
  asia: [
    'japanese',
    'indian',
    'chinese',
    'korean',
    'thai',
    'vietnamese',
    'indonesian',
  ],
  americas: ['american', 'mexican', 'brazilian', 'peruvian', 'hawaiian'],
  mena: ['middle_eastern', 'moroccan'],
} as const;

export const FILTER_REGION_IDS = ['europe', 'asia', 'americas', 'mena'] as const;
export type FilterRegionId = (typeof FILTER_REGION_IDS)[number];

/** Food ids that set an ingredient flag. Preference tags are separate. */
export const FILTER_FOOD_FLAGS: Readonly<Record<string, readonly string[]>> = {
  poultry: ['chicken_breast', 'chicken_thigh', 'turkey_breast', 'turkey_mince'],
  beef: [
    'beef_mince_lean',
    'beef_sirloin',
    'beef_steak',
    'beef_stew',
    'bresaola',
    'bundnerfleisch',
  ],
  pork: ['chorizo', 'ham_cooked', 'pork_mince_lean', 'pork_tenderloin'],
  fish: [
    'cod',
    'mackerel',
    'salmon',
    'salt_cod',
    'sea_bass',
    'smoked_salmon',
    'trout_smoked',
    'tuna_canned',
    'whitefish',
  ],
  seafood: ['shrimp', 'mussels'],
  egg: ['eggs'],
  tofu: ['tofu_firm', 'silken_tofu', 'tempeh'],
  legumes: [
    'black_beans',
    'chickpea_flour',
    'chickpeas',
    'edamame',
    'green_lentils',
    'kidney_beans',
    'red_lentils',
    'white_beans',
    'peas',
  ],
  cheese: [
    'cottage_cheese',
    'cream_cheese_light',
    'feta',
    'gruyere',
    'halloumi',
    'mozzarella',
    'paneer',
    'parmesan',
    'ricotta',
  ],
  rice: ['basmati_rice', 'brown_rice', 'jasmine_rice', 'risotto_rice', 'sushi_rice'],
  pasta: ['pasta', 'rice_noodles', 'soba_noodles'],
  potato: ['potato', 'sweet_potato'],
  bread: [
    'bread',
    'corn_tortilla',
    'crispbread',
    'pita',
    'rice_cakes',
    'whole_wheat_tortilla',
  ],
  garlic: ['garlic'],
  spicy: ['chili_flakes', 'chili_fresh', 'gochujang', 'sambal_oelek'],
};

const PREFERENCE_FLAGS = ['onion', 'cilantro', 'mushrooms', 'meat'] as const;

const FOOD_FLAG_SETS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(FILTER_FOOD_FLAGS).map(([flag, ids]) => [flag, new Set(ids)]),
);

export interface KcalRange {
  on: boolean;
  from: number;
  to: number;
}

export interface RecipeFilterState {
  meal: Partial<Record<FilterMeal, true>>;
  kcal: KcalRange;
  time: number;
  prop: Partial<Record<FilterProp, true>>;
  tri: Partial<Record<TriItem, TriMode>>;
  allergen: Partial<Record<FilterAllergen, true>>;
  region: Partial<Record<FilterRegionId, true>>;
  paused: Partial<Record<string, true>>;
}

export interface FilterChip {
  readonly key: string;
  readonly type: string;
  readonly ids: readonly string[];
  readonly mode: 'in' | 'out';
  readonly paused: boolean;
}

export interface FilterRecipe {
  readonly meal: string;
  readonly kcal: number;
  readonly min: number;
  readonly p: number;
  readonly cui: string;
  readonly saved: boolean;
  readonly f: readonly string[];
  readonly d: readonly string[];
  readonly a: readonly string[];
}

export interface RecipeFacetInput {
  readonly ingredients: readonly { readonly food: string }[];
  readonly preferenceTags?: readonly string[];
  readonly tags: readonly string[];
  readonly allergens: readonly string[];
  readonly allergensToCheck: readonly string[];
}

export interface RecipeFacets {
  readonly f: readonly string[];
  readonly d: readonly string[];
  readonly a: readonly string[];
}

export interface StoredExclusionsRead {
  readonly state: RecipeFilterState;
  /** True when the stored text was too long or not JSON and should be deleted. */
  readonly discardKey: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(value: object, key: string): boolean {
  return Object.hasOwn(value, key);
}

export function kcalBounds(): { min: number; max: number } {
  return { min: KCAL_MIN, max: KCAL_MAX };
}

export function groupOf(item: string): (typeof FILTER_TRI_GROUPS)[number] | null {
  for (const group of FILTER_TRI_GROUPS) {
    if ((group.items as readonly string[]).includes(item)) {
      return group;
    }
  }
  return null;
}

export function emptyFilterState(): RecipeFilterState {
  const bounds = kcalBounds();
  return {
    meal: {},
    kcal: { on: false, from: bounds.min, to: bounds.max },
    time: 0,
    prop: {},
    tri: {},
    allergen: {},
    region: {},
    paused: {},
  };
}

function copyTrue<K extends string>(
  src: Partial<Record<K, true>>,
): Partial<Record<K, true>> {
  const out: Partial<Record<K, true>> = {};
  for (const key of Object.keys(src)) {
    if (hasOwn(src, key) && src[key as K] === true) {
      out[key as K] = true;
    }
  }
  return out;
}

export function cloneFilterState(state: RecipeFilterState): RecipeFilterState {
  const next = emptyFilterState();
  next.meal = copyTrue(state.meal);
  next.prop = copyTrue(state.prop);
  next.allergen = copyTrue(state.allergen);
  next.region = copyTrue(state.region);
  next.paused = copyTrue(state.paused);
  for (const key of Object.keys(state.tri)) {
    if (!hasOwn(state.tri, key)) {
      continue;
    }
    const mode = state.tri[key as TriItem];
    if (mode === 'in' || mode === 'out') {
      next.tri[key as TriItem] = mode;
    }
  }
  next.kcal = {
    on: state.kcal.on === true,
    from: state.kcal.from,
    to: state.kcal.to,
  };
  next.time = state.time;
  return next;
}

function pickTrue<K extends string>(
  src: unknown,
  allowed: readonly K[],
): Partial<Record<K, true>> {
  const out: Partial<Record<K, true>> = {};
  if (!isRecord(src)) {
    return out;
  }
  for (const key of allowed) {
    if (hasOwn(src, key) && src[key] === true) {
      out[key] = true;
    }
  }
  return out;
}

function pickTri(src: unknown): Partial<Record<TriItem, TriMode>> {
  const out: Partial<Record<TriItem, TriMode>> = {};
  if (!isRecord(src)) {
    return out;
  }
  for (const key of FILTER_TRI_ITEMS) {
    if (!hasOwn(src, key)) {
      continue;
    }
    const value = src[key];
    if (value === 'in' || value === 'out') {
      out[key] = value;
    }
  }
  return out;
}

export function chipKeys(state: RecipeFilterState): string[] {
  const out: string[] = [];
  if (FILTER_MEALS.some((meal) => state.meal[meal] === true)) {
    out.push('meal');
  }
  if (kcalNarrow(state)) {
    out.push('kcal');
  }
  if (state.time) {
    out.push('time');
  }
  for (const prop of FILTER_PROPS) {
    if (state.prop[prop] === true) {
      out.push(`prop:${prop}`);
    }
  }
  for (const item of FILTER_TRI_ITEMS) {
    if (state.tri[item]) {
      out.push(`tri:${item}`);
    }
  }
  for (const allergen of FILTER_ALLERGENS) {
    if (state.allergen[allergen] === true) {
      out.push(`allergen:${allergen}`);
    }
  }
  if (FILTER_REGION_IDS.some((region) => state.region[region] === true)) {
    out.push('region');
  }
  return out;
}

export function chips(state: RecipeFilterState): FilterChip[] {
  return chipKeys(state).map((key) => {
    const parts = key.split(':');
    const type = parts[0] ?? key;
    let ids: string[];
    if (key === 'meal') {
      ids = FILTER_MEALS.filter((meal) => state.meal[meal] === true);
    } else if (key === 'region') {
      ids = FILTER_REGION_IDS.filter((region) => state.region[region] === true);
    } else if (key === 'kcal') {
      ids = [String(state.kcal.from), String(state.kcal.to)];
    } else if (key === 'time') {
      ids = [String(state.time)];
    } else {
      ids = [parts[1] ?? ''];
    }
    let mode: 'in' | 'out' = 'in';
    if (type === 'tri') {
      mode = state.tri[parts[1] as TriItem] === 'out' ? 'out' : 'in';
    } else if (type === 'allergen') {
      mode = 'out';
    }
    return {
      key,
      type,
      ids,
      mode,
      paused: state.paused[key] === true,
    };
  });
}

export function activeCount(state: RecipeFilterState): number {
  return chipKeys(state).filter((key) => state.paused[key] !== true).length;
}

export function isEmptyFilter(state: RecipeFilterState): boolean {
  return chipKeys(state).length === 0;
}

export function sanitizeFilterState(raw: unknown): RecipeFilterState {
  const state = emptyFilterState();
  if (!isRecord(raw)) {
    return state;
  }
  state.meal = pickTrue(raw.meal, FILTER_MEALS);
  state.prop = pickTrue(raw.prop, FILTER_PROPS);
  state.tri = pickTri(raw.tri);
  state.allergen = pickTrue(raw.allergen, FILTER_ALLERGENS);
  state.region = pickTrue(raw.region, FILTER_REGION_IDS);
  state.time = (FILTER_TIMES as readonly number[]).includes(raw.time as number)
    ? (raw.time as number)
    : 0;
  const keys = chipKeys(state);
  state.paused = pickTrue(raw.paused, keys);
  return state;
}

export function isIntKcal(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.floor(value) === value;
}

export function clampKcal(value: number): number {
  const bounds = kcalBounds();
  return Math.min(bounds.max, Math.max(bounds.min, value));
}

export function kcalNarrow(state: RecipeFilterState): boolean {
  const bounds = kcalBounds();
  return (
    state.kcal.on === true &&
    (state.kcal.from > bounds.min || state.kcal.to < bounds.max)
  );
}

export function toggleMeal(state: RecipeFilterState, meal: string): RecipeFilterState {
  if (!(FILTER_MEALS as readonly string[]).includes(meal)) {
    return state;
  }
  const key = meal as FilterMeal;
  if (state.meal[key] === true) {
    delete state.meal[key];
  } else {
    state.meal[key] = true;
  }
  delete state.paused.meal;
  return state;
}

export function setKcalOn(state: RecipeFilterState, on: boolean): RecipeFilterState {
  state.kcal.on = on === true;
  delete state.paused.kcal;
  return state;
}

export function setKcalEnd(
  state: RecipeFilterState,
  end: string,
  value: unknown,
): RecipeFilterState {
  if ((end !== 'from' && end !== 'to') || !isIntKcal(value)) {
    return state;
  }
  const next = clampKcal(value);
  if (end === 'from') {
    state.kcal.from = next;
    if (state.kcal.from > state.kcal.to) {
      state.kcal.to = state.kcal.from;
    }
  } else {
    state.kcal.to = next;
    if (state.kcal.to < state.kcal.from) {
      state.kcal.from = state.kcal.to;
    }
  }
  delete state.paused.kcal;
  return state;
}

/** 1–6 digits, surrounding spaces allowed. Anything else is a revert. */
export function parseKcalInput(text: unknown): number | null {
  if (typeof text !== 'string') {
    return null;
  }
  const trimmed = text.replace(/^\s+|\s+$/g, '');
  if (!/^\d{1,6}$/.test(trimmed)) {
    return null;
  }
  return Number.parseInt(trimmed, 10);
}

export function setTime(state: RecipeFilterState, minutes: number): RecipeFilterState {
  state.time =
    (FILTER_TIMES as readonly number[]).includes(minutes) && state.time !== minutes
      ? minutes
      : 0;
  delete state.paused.time;
  return state;
}

export function toggleProp(state: RecipeFilterState, prop: string): RecipeFilterState {
  if (!(FILTER_PROPS as readonly string[]).includes(prop)) {
    return state;
  }
  const key = prop as FilterProp;
  if (state.prop[key] === true) {
    delete state.prop[key];
  } else {
    state.prop[key] = true;
  }
  delete state.paused[`prop:${key}`];
  return state;
}

export function cycleTri(state: RecipeFilterState, item: string): RecipeFilterState {
  if (!(FILTER_TRI_ITEMS as readonly string[]).includes(item)) {
    return state;
  }
  const key = item as TriItem;
  const current = state.tri[key];
  if (!current) {
    state.tri[key] = 'in';
  } else if (current === 'in') {
    state.tri[key] = 'out';
  } else {
    delete state.tri[key];
  }
  delete state.paused[`tri:${key}`];
  return state;
}

export function toggleAllergen(
  state: RecipeFilterState,
  allergen: string,
): RecipeFilterState {
  if (!(FILTER_ALLERGENS as readonly string[]).includes(allergen)) {
    return state;
  }
  const key = allergen as FilterAllergen;
  if (state.allergen[key] === true) {
    delete state.allergen[key];
  } else {
    state.allergen[key] = true;
  }
  delete state.paused[`allergen:${key}`];
  return state;
}

export function toggleRegion(state: RecipeFilterState, region: string): RecipeFilterState {
  if (!(FILTER_REGION_IDS as readonly string[]).includes(region)) {
    return state;
  }
  const key = region as FilterRegionId;
  if (state.region[key] === true) {
    delete state.region[key];
  } else {
    state.region[key] = true;
  }
  delete state.paused.region;
  return state;
}

export function togglePause(state: RecipeFilterState, key: string): RecipeFilterState {
  if (!chipKeys(state).includes(key)) {
    return state;
  }
  if (state.paused[key] === true) {
    delete state.paused[key];
  } else {
    state.paused[key] = true;
  }
  return state;
}

export function removeFilter(state: RecipeFilterState, key: string): RecipeFilterState {
  const parts = key.split(':');
  delete state.paused[key];
  if (key === 'meal') {
    state.meal = {};
  } else if (key === 'region') {
    state.region = {};
  } else if (key === 'kcal') {
    const bounds = kcalBounds();
    state.kcal = { on: false, from: bounds.min, to: bounds.max };
  } else if (key === 'time') {
    state.time = 0;
  } else if (parts[0] === 'prop') {
    delete state.prop[parts[1] as FilterProp];
  } else if (parts[0] === 'tri') {
    delete state.tri[parts[1] as TriItem];
  } else if (parts[0] === 'allergen') {
    delete state.allergen[parts[1] as FilterAllergen];
  }
  return state;
}

function includesValue(list: readonly string[] | undefined, value: string): boolean {
  return list !== undefined && list.includes(value);
}

export function matchesFilter(recipe: FilterRecipe, state: RecipeFilterState): boolean {
  const on = (key: string): boolean => state.paused[key] !== true;
  const meals = FILTER_MEALS.filter((meal) => state.meal[meal] === true);
  if (meals.length > 0 && on('meal') && !meals.includes(recipe.meal as FilterMeal)) {
    return false;
  }
  if (
    kcalNarrow(state) &&
    on('kcal') &&
    !(recipe.kcal >= state.kcal.from && recipe.kcal <= state.kcal.to)
  ) {
    return false;
  }
  if (state.time && on('time') && !(recipe.min <= state.time)) {
    return false;
  }
  if (
    state.prop.vegetarian === true &&
    on('prop:vegetarian') &&
    !includesValue(recipe.d, 'vegetarian')
  ) {
    return false;
  }
  if (state.prop.vegan === true && on('prop:vegan') && !includesValue(recipe.d, 'vegan')) {
    return false;
  }
  if (state.prop.protein === true && on('prop:protein') && !(recipe.p >= PROTEIN_MIN_G)) {
    return false;
  }
  if (state.prop.saved === true && on('prop:saved') && !recipe.saved) {
    return false;
  }
  for (const group of FILTER_TRI_GROUPS) {
    const wanted: string[] = [];
    for (const item of group.items) {
      const mode = state.tri[item];
      if (!mode || !on(`tri:${item}`)) {
        continue;
      }
      if (mode === 'out' && includesValue(recipe.f, item)) {
        return false;
      }
      if (mode === 'in') {
        wanted.push(item);
      }
    }
    if (wanted.length > 0 && !wanted.some((item) => includesValue(recipe.f, item))) {
      return false;
    }
  }
  for (const allergen of FILTER_ALLERGENS) {
    if (
      state.allergen[allergen] === true &&
      on(`allergen:${allergen}`) &&
      includesValue(recipe.a, allergen)
    ) {
      return false;
    }
  }
  const regions = FILTER_REGION_IDS.filter((region) => state.region[region] === true);
  if (
    regions.length > 0 &&
    on('region') &&
    !regions.some((region) =>
      (FILTER_REGIONS[region] as readonly string[]).includes(recipe.cui),
    )
  ) {
    return false;
  }
  return true;
}

export function countMatches(
  recipes: readonly FilterRecipe[],
  state: RecipeFilterState,
): number {
  let total = 0;
  for (const recipe of recipes) {
    if (matchesFilter(recipe, state)) {
      total += 1;
    }
  }
  return total;
}

/** Device storage keeps only tri-state excludes and allergens. */
export function exclusionsOnly(state: RecipeFilterState): RecipeFilterState {
  const out = emptyFilterState();
  for (const item of FILTER_TRI_ITEMS) {
    if (state.tri[item] === 'out') {
      out.tri[item] = 'out';
    }
  }
  for (const allergen of FILTER_ALLERGENS) {
    if (state.allergen[allergen] === true) {
      out.allergen[allergen] = true;
    }
  }
  return out;
}

export function readStoredExclusions(raw: string | null): StoredExclusionsRead {
  if (raw === null) {
    return { state: emptyFilterState(), discardKey: false };
  }
  if (raw.length > FILTER_EXCLUSIONS_MAX_CHARS) {
    return { state: emptyFilterState(), discardKey: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { state: emptyFilterState(), discardKey: true };
  }
  return {
    state: exclusionsOnly(sanitizeFilterState(parsed)),
    discardKey: false,
  };
}

/** Null means the key should be removed (no exclusions left, or the payload is too long). */
export function serializeExclusions(state: RecipeFilterState): string | null {
  const only = exclusionsOnly(state);
  if (isEmptyFilter(only)) {
    return null;
  }
  const json = JSON.stringify({ v: 1, tri: only.tri, allergen: only.allergen });
  if (json.length > FILTER_EXCLUSIONS_MAX_CHARS) {
    return null;
  }
  return json;
}

const PROFILE_TRI: ReadonlySet<string> = new Set(PREFERENCE_FLAGS);

export function isProfileDislikeTag(tag: string): tag is TriItem {
  return PROFILE_TRI.has(tag);
}

/**
 * Applies a change in the profile dislike list.
 * A tag that stays selected is left alone, so a chip removed in this session
 * does not come back. A newly selected tag becomes an exclude. A tag that
 * left the profile drops its exclude. Does not mutate `state`.
 */
export function applyProfileDislikeChange(
  state: RecipeFilterState,
  previous: readonly string[],
  next: readonly string[],
): RecipeFilterState {
  const before = new Set(previous.filter(isProfileDislikeTag));
  const after = new Set(next.filter(isProfileDislikeTag));
  const out = cloneFilterState(state);
  for (const tag of after) {
    if (!before.has(tag) && out.tri[tag] !== 'in') {
      out.tri[tag] = 'out';
    }
  }
  for (const tag of before) {
    if (!after.has(tag) && out.tri[tag] === 'out') {
      delete out.tri[tag];
    }
  }
  return out;
}

/** Seeds dislike tags as excludes when nothing has been stored yet. Does not mutate `state`. */
export function withProfileExclusions(
  state: RecipeFilterState,
  tags: readonly string[] | undefined,
): RecipeFilterState {
  const next = cloneFilterState(state);
  if (!tags) {
    return next;
  }
  for (const tag of tags) {
    if (!PROFILE_TRI.has(tag)) {
      continue;
    }
    const key = tag as TriItem;
    if (next.tri[key] !== 'in') {
      next.tri[key] = 'out';
    }
  }
  return next;
}

export function deriveRecipeFacets(input: RecipeFacetInput): RecipeFacets {
  const foods = new Set(input.ingredients.map((row) => row.food));
  const flags: string[] = [];
  const prefs = input.preferenceTags ?? [];
  for (const pref of PREFERENCE_FLAGS) {
    if (prefs.includes(pref)) {
      flags.push(pref);
    }
  }
  for (const [flag, ids] of FOOD_FLAG_SETS) {
    for (const id of ids) {
      if (foods.has(id)) {
        flags.push(flag);
        break;
      }
    }
  }
  const diet: string[] = [];
  if (input.tags.includes('vegetarian') || input.tags.includes('vegan')) {
    diet.push('vegetarian');
  }
  if (input.tags.includes('vegan')) {
    diet.push('vegan');
  }
  const allergens = FILTER_ALLERGENS.filter(
    (allergen) =>
      input.allergens.includes(allergen) || input.allergensToCheck.includes(allergen),
  );
  return { f: [...flags].sort(), d: diet, a: [...allergens] };
}

export function isSafeRecipeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: string[] = [];
  for (const item of raw.slice(0, 40)) {
    if (typeof item !== 'string' || item.length > 40) {
      continue;
    }
    if (!RECIPE_ID_RE.test(item) || !isSafeRecordKey(item) || out.includes(item)) {
      continue;
    }
    out.push(item);
  }
  return out;
}
