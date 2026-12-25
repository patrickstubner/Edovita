/**
 * Accessible names and chip labels for the recipe filter sheet.
 * Every key is a literal so the locale check can see it.
 */

import type { UiKey } from '../../content/generated/locales-index.ts';
import {
  FILTER_ALLERGENS,
  FILTER_MEALS,
  FILTER_PROPS,
  FILTER_REGION_IDS,
  FILTER_TRI_ITEMS,
  chips,
  type FilterAllergen,
  type FilterChip,
  type FilterMeal,
  type FilterProp,
  type FilterRegionId,
  type RecipeFilterState,
  type TriItem,
} from '../domain/index.ts';

export type FilterTranslate = (
  key: UiKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;

export const FILTER_MEAL_KEYS = {
  breakfast: 'ef.meal.breakfast',
  lunch: 'ef.meal.lunch',
  dinner: 'ef.meal.dinner',
  snack: 'ef.meal.snack',
} as const satisfies Record<FilterMeal, UiKey>;

export const FILTER_MEAL_SHORT_KEYS = {
  breakfast: 'ef.meal.short.breakfast',
  lunch: 'ef.meal.short.lunch',
  dinner: 'ef.meal.short.dinner',
  snack: 'ef.meal.short.snack',
} as const satisfies Record<FilterMeal, UiKey>;

export const FILTER_PROP_KEYS = {
  vegetarian: 'ef.prop.vegetarian',
  vegan: 'ef.prop.vegan',
  protein: 'ef.prop.protein',
  anti_inflammatory: 'ef.prop.anti_inflammatory',
  saved: 'ef.prop.saved',
} as const satisfies Record<FilterProp, UiKey>;

export const FILTER_ITEM_KEYS = {
  meat: 'ef.item.meat',
  poultry: 'ef.item.poultry',
  beef: 'ef.item.beef',
  pork: 'ef.item.pork',
  fish: 'ef.item.fish',
  seafood: 'ef.item.seafood',
  egg: 'ef.item.egg',
  tofu: 'ef.item.tofu',
  legumes: 'ef.item.legumes',
  cheese: 'ef.item.cheese',
  rice: 'ef.item.rice',
  pasta: 'ef.item.pasta',
  potato: 'ef.item.potato',
  bread: 'ef.item.bread',
  onion: 'ef.item.onion',
  garlic: 'ef.item.garlic',
  cilantro: 'ef.item.cilantro',
  mushrooms: 'ef.item.mushrooms',
  spicy: 'ef.item.spicy',
} as const satisfies Record<TriItem, UiKey>;

export const FILTER_ALLERGEN_KEYS = {
  gluten: 'ef.alg.gluten',
  milk: 'ef.alg.milk',
  eggs: 'ef.alg.eggs',
  soy: 'ef.alg.soy',
  fish: 'ef.alg.fish',
  crustaceans: 'ef.alg.crustaceans',
  molluscs: 'ef.alg.molluscs',
  nuts: 'ef.alg.nuts',
  peanuts: 'ef.alg.peanuts',
  sesame: 'ef.alg.sesame',
  mustard: 'ef.alg.mustard',
  celery: 'ef.alg.celery',
  sulphites: 'ef.alg.sulphites',
} as const satisfies Record<FilterAllergen, UiKey>;

export const FILTER_REGION_KEYS = {
  europe: 'ef.region.europe',
  asia: 'ef.region.asia',
  americas: 'ef.region.americas',
  mena: 'ef.region.mena',
} as const satisfies Record<FilterRegionId, UiKey>;

export const FILTER_TRI_STATE_KEYS = {
  none: 'ef.tri.state.none',
  in: 'ef.tri.state.in',
  out: 'ef.tri.state.out',
} as const satisfies Record<'none' | 'in' | 'out', UiKey>;

const MEAL_SET: ReadonlySet<string> = new Set(FILTER_MEALS);
const PROP_SET: ReadonlySet<string> = new Set(FILTER_PROPS);
const ITEM_SET: ReadonlySet<string> = new Set(FILTER_TRI_ITEMS);
const ALLERGEN_SET: ReadonlySet<string> = new Set(FILTER_ALLERGENS);
const REGION_SET: ReadonlySet<string> = new Set(FILTER_REGION_IDS);

export function recipeChipLabel(t: FilterTranslate, chip: FilterChip): string {
  if (chip.type === 'meal') {
    return chip.ids
      .filter((id): id is FilterMeal => MEAL_SET.has(id))
      .map((id) => t(FILTER_MEAL_SHORT_KEYS[id]))
      .join(' + ');
  }
  if (chip.type === 'region') {
    return chip.ids
      .filter((id): id is FilterRegionId => REGION_SET.has(id))
      .map((id) => t(FILTER_REGION_KEYS[id]))
      .join(' + ');
  }
  if (chip.type === 'kcal') {
    return t('ef.kcal.chip', { from: chip.ids[0] ?? '', to: chip.ids[1] ?? '' });
  }
  if (chip.type === 'time') {
    return t('ef.time.chip', { n: Number(chip.ids[0] ?? 0) });
  }
  if (chip.type === 'prop') {
    const id = chip.ids[0] ?? '';
    return PROP_SET.has(id) ? t(FILTER_PROP_KEYS[id as FilterProp]) : id;
  }
  const id = chip.ids[0] ?? '';
  if (chip.mode === 'in' && id === 'legumes') {
    return t('ef.with.legumes');
  }
  const name = ALLERGEN_SET.has(id)
    ? t(FILTER_ALLERGEN_KEYS[id as FilterAllergen])
    : ITEM_SET.has(id)
      ? t(FILTER_ITEM_KEYS[id as TriItem])
      : id;
  return t(chip.mode === 'out' ? 'ef.without' : 'ef.with', { name });
}

export interface DisplayFilterChip {
  readonly key: string;
  readonly label: string;
  readonly mode: 'in' | 'out';
  readonly paused: boolean;
  readonly guardPause?: boolean;
}

export function displayFilterChips(
  t: FilterTranslate,
  state: RecipeFilterState,
  sender: { readonly name: string; readonly paused: boolean } | null,
): DisplayFilterChip[] {
  const list: DisplayFilterChip[] = chips(state).map((chip) => ({
    key: chip.key,
    label: recipeChipLabel(t, chip),
    mode: chip.mode,
    paused: chip.paused,
    ...(chip.key.startsWith('allergen:') ? { guardPause: true } : {}),
  }));
  if (sender) {
    list.push({
      key: 'from',
      label: senderChipLabel(t, sender.name),
      mode: 'in',
      paused: sender.paused,
    });
  }
  return list;
}

/** Chip and banner label for a sender. An empty name uses the anonymous fallback. */
export function senderChipLabel(t: FilterTranslate, name: string): string {
  return name ? t('e.from', { name }) : t('e.from.unknown');
}

export function filterOpenLabel(t: FilterTranslate, active: number): string {
  return active > 0 ? t('e.filter.open.n', { n: active }) : t('e.filter.open');
}
