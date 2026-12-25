/**
 * Domänentypen gemäss ADR-002, ADR-003 und ADR-005.
 * Reine Typ- und Marken-Definitionen ohne Abhängigkeiten auf andere Schichten (ADR-001 Regel 1).
 */

export type FoodId = string & { readonly __brand: 'FoodId' };
export type RecipeId = string & { readonly __brand: 'RecipeId' };
export type CuisineId = string & { readonly __brand: 'CuisineId' };

export function asFoodId(id: string): FoodId {
  return id as FoodId;
}

export function asRecipeId(id: string): RecipeId {
  return id as RecipeId;
}

export function asCuisineId(id: string): CuisineId {
  return id as CuisineId;
}

export const UNITS = ['g', 'ml', 'pc', 'tbsp', 'tsp', 'pinch'] as const;
export type Unit = (typeof UNITS)[number];

export const FOOD_GROUPS = [
  'veg',
  'fruit',
  'dairy',
  'meat',
  'fish',
  'pantry',
  'spice',
  'bakery',
  'drinks',
] as const;
export type FoodGroup = (typeof FOOD_GROUPS)[number];

export const ALLERGENS = [
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soy',
  'milk',
  'nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'lupin',
  'molluscs',
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const NUTRIENT_KEYS = [
  'kcal',
  'fat',
  'satFat',
  'carbs',
  'sugars',
  'fiber',
  'protein',
  'salt',
] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Meal = (typeof MEALS)[number];

export const RECIPE_TAGS = [
  'fast',
  'protein',
  'vegetarian',
  'vegan',
  'gluten_free',
  'dairy_free',
] as const;
export type RecipeTag = (typeof RECIPE_TAGS)[number];

/** Vorlieben-Tags am Rezept getrennt von EU-14-Allergenen und RECIPE_TAGS (E12, Entscheid 25.11.2026). */
export const PREFERENCE_TAGS = [
  'cilantro',
  'mushrooms',
  'onion',
  'meat',
] as const;
export type PreferenceTag = (typeof PREFERENCE_TAGS)[number];

/** Whitelist aller 23 Küchen des 200-Rezepte-Katalogs (E12). */
export const CUISINES = [
  'american',
  'brazilian',
  'chinese',
  'european',
  'french',
  'greek',
  'hawaiian',
  'indian',
  'indonesian',
  'italian',
  'japanese',
  'korean',
  'mediterranean',
  'mexican',
  'middle_eastern',
  'moroccan',
  'nordic',
  'peruvian',
  'portuguese',
  'spanish',
  'swiss',
  'thai',
  'vietnamese',
] as const;
export type Cuisine = (typeof CUISINES)[number];

export const SHOP_STATES = ['open', 'cart', 'home'] as const;
export type ShopState = (typeof SHOP_STATES)[number];

export const GOALS = ['lose', 'keep', 'gain'] as const;
export type Goal = (typeof GOALS)[number];

export const PACES = ['sustainable', 'custom_rate', 'custom_kcal'] as const;
export type Pace = (typeof PACES)[number];

/** Sex used exclusively for BMR/calorie floor formulas (calculation-only, not identity; #74). */
export const SEX_FOR_CALC = ['m', 'f'] as const;
export type SexForCalc = (typeof SEX_FOR_CALC)[number];

export const HYMN_IDS = ['H1', 'H5', 'H4'] as const;
export type HymnId = (typeof HYMN_IDS)[number];

export const TEXT_DIRS = ['ltr', 'rtl'] as const;
export type TextDir = (typeof TEXT_DIRS)[number];

export const DIETARY_PREFS = [
  'veg',
  'vegan',
  'lactose',
  'gluten',
  'nuts',
  'd_mush',
  'd_fish',
  'd_onion',
  'd_cil',
] as const;
export type DietaryPref = (typeof DIETARY_PREFS)[number];

export type LangCode = string;

export const DEFAULT_UI_LANG: LangCode = 'en';

export interface LangMeta {
  code: LangCode;
  name: string;
  englishName?: string;
  locale: string;
  dir: TextDir;
  active?: boolean;
  legalApproved: boolean;
  reviewed: boolean;
}

export interface LanguagesRegistry {
  fallback: LangCode;
  ui: readonly LangCode[];
  secondary: readonly LangCode[];
  meta: Readonly<Record<string, LangMeta>>;
}

export type UiLocaleDict = Readonly<Record<string, string>>;

export interface Nutrients {
  kcal: number;
  fat: number;
  satFat: number;
  carbs: number;
  sugars: number;
  fiber: number;
  protein: number;
  salt: number;
}

/**
 * Nährwertwerte pro 100 g aus der Datenquelle; einzelne Felder können `null` sein,
 * wenn die Datenbank keinen Wert ausweist (z. B. Nahrungsfasern bei Bouillon).
 */
export type FoodNutrients = Record<NutrientKey, number | null>;

export interface FoodSource {
  db: 'CH-NWD' | 'USDA';
  version: string;
  ref: number | string;
  name: string;
}

export interface Food {
  id: FoodId;
  group: FoodGroup;
  allergens: Allergen[];
  allergensToCheck: Allergen[];
  per100g: FoodNutrients | null;
  source: FoodSource | null;
  status: 'ok' | 'zu_pruefen';
  proxy?: boolean;
  density?: number;
  note?: string;
}

export interface FoodCatalogSourceMeta {
  name: string;
  license: string;
  file: string;
  sha256: string;
}

export interface FoodCatalogFile {
  format: 1;
  source: FoodCatalogSourceMeta;
  foods: Food[];
}

export interface RecipeIngredient {
  food: FoodId;
  amount: number;
  unit: Unit;
  grams: number;
  optional?: boolean;
  strained?: boolean;
  noteKey?: string;
}

export interface ScaledIngredient extends RecipeIngredient {
  scaledAmount: number;
  scaledGrams: number;
}

export interface NutritionSummary {
  values: Nutrients;
  isMinimum: boolean;
  notIncluded: string[];
  proxies: string[];
  basis: string;
}

export interface RecipeReview {
  status: 'ok' | 'zu_pruefen';
  checkedAt: string;
  by: string;
  sources: string[];
  open?: string[];
}

export type RecipeImageKind = 'full' | 'thumb';

export interface RecipeImageAssets {
  readonly full: string;
  readonly thumb: string;
  readonly width: number;
  readonly height: number;
  readonly thumbWidth: number;
  readonly thumbHeight: number;
}

export interface RecipePhoto {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

export const ANTI_INFLAMMATORY_STATUSES = [
  'fits',
  'fits_with_changes',
  'not_suitable',
] as const;
export type AntiInflammatoryStatus =
  (typeof ANTI_INFLAMMATORY_STATUSES)[number];

export const ANTI_INFLAMMATORY_RULES = [
  'recommended_veg_base',
  'recommended_protein',
  'recommended_fat',
  'recommended_whole_grain',
  'recommended_fruit_yogurt',
  'added_sugar',
  'sweetened_drink',
  'fried_cooking',
  'processed_meat',
  'cured_smoked_fish',
  'ultra_processed',
  'refined_grain',
  'high_gi_starch',
  'saturated_fat',
  'red_meat',
  'alcohol',
] as const;
export type AntiInflammatoryRule = (typeof ANTI_INFLAMMATORY_RULES)[number];

export const ANTI_INFLAMMATORY_CHANGE_KINDS = [
  'replace',
  'omit',
  'reduce',
  'method',
] as const;
export type AntiInflammatoryChangeKind =
  (typeof ANTI_INFLAMMATORY_CHANGE_KINDS)[number];

export const ANTI_INFLAMMATORY_HINTS = [
  'swap_whole_grain',
  'swap_low_gi',
  'swap_processed_meat',
  'swap_lean_protein',
  'swap_healthy_fat',
  'swap_plain_yogurt',
  'swap_yogurt_off_heat',
  'swap_less_processed',
  'omit_sugar',
  'reduce_sugar',
  'omit_processed_meat',
  'omit_ultra_processed',
  'oven_instead_of_frying',
  'poach_instead_of_frying',
] as const;
export type AntiInflammatoryHint = (typeof ANTI_INFLAMMATORY_HINTS)[number];

export interface AntiInflammatoryReason {
  readonly rule: AntiInflammatoryRule;
  readonly food?: FoodId;
}

export interface AntiInflammatoryChange {
  readonly kind: AntiInflammatoryChangeKind;
  readonly fromFood?: FoodId;
  readonly toFood?: FoodId;
  readonly toUnit?: Unit;
  readonly amountFactor?: number;
  readonly hint: AntiInflammatoryHint;
}

export interface AntiInflammatoryInfo {
  readonly status: AntiInflammatoryStatus;
  readonly reasons: readonly AntiInflammatoryReason[];
  readonly changes?: readonly AntiInflammatoryChange[];
}

export const RECIPE_VARIANTS = ['original', 'anti_inflammatory'] as const;
export type RecipeVariant = (typeof RECIPE_VARIANTS)[number];

export interface Recipe {
  format: 1;
  id: RecipeId;
  image?: RecipeId;
  cuisine: CuisineId;
  meal: Meal;
  minutes: number;
  servings: number;
  tags: string[];
  /** Ausblendbare Vorlieben-Merkmale (getrennt von EU-14-Allergenen; E12). */
  preferenceTags?: PreferenceTag[];
  ingredients: RecipeIngredient[];
  steps: number;
  allergens: Allergen[];
  allergensToCheck: Allergen[];
  nutritionPerServing: NutritionSummary;
  /** Anti-inflammatory classification, reasons, and concrete substitutions. */
  antiInflammatory?: AntiInflammatoryInfo;
  review: RecipeReview;
}

export interface RecipeLocaleText {
  title: string;
  steps: string[];
  adaptedSteps?: string[];
  notes: Record<string, string>;
}

export type FoodGlossary = Record<string, string>;
export type RecipeTitles = Record<string, string>;

export interface ShoppingItem {
  id: string;
  food: FoodId;
  amount?: number;
  unit?: Unit;
  /** Plan-Anteil der Menge aus dem Essensplan (0 … 1e6; E11 / Prototyp v5.7–v5.10.1). */
  qtyPlan?: number;
  /** Übriger Anteil (manuell / direkt hinzugefügt ohne Plan-Slot; 0 … 1e6; E11). */
  qtyExtra?: number;
  /** Bereits zu Hause vorhandene Menge (0 … Bedarf, gedeckelt auf Bedarf; Prototyp v5.9). */
  qtyHave?: number;
  state: ShopState;
  fromRecipes: RecipeId[];
  /** Rezept-IDs aus dem Essensplan (E11). */
  recipesPlan?: RecipeId[];
  /** Rezept-IDs aus manuellem/direktem Hinzufügen ausserhalb des Plans (E11). */
  recipesExtra?: RecipeId[];
  /** Pro Rezept-ID beigesteuerte Menge, damit `removeRecipe` exakt abzieht (ADR-002). */
  recipeAmounts?: Record<string, number>;
  /** Sicher geprüfte Anzeige-Bezeichnung für importierte Nicht-Katalog-Artikel. */
  customLabel?: string;
  /** Optional recipe variant when contributed by an anti-inflammatory adapted recipe or share. */
  variant?: RecipeVariant;
  addedAt: string;
}

/**
 * Local-only health profile (G-data, ADR-002 & ADR-004, E17b).
 * Age is never stored standalone; it is always derived from `birthDate`.
 * Activity level is intentionally absent (fixed PAL 1.4 in E17).
 * Targets are recomputed on read via `src/health/` rather than persisted stale.
 */
export interface Profile {
  id: string;
  name: string;
  birthDate?: string;
  sexForCalc?: SexForCalc;
  heightCm?: number;
  currentWeightKg?: number;
  targetWeightKg?: number;
  goal: Goal;
  /**
   * Previous `lose` goal, kept only while a low BMI or a weight under 40 kg
   * forced the goal to `keep`. Cleared when the block lifts and the goal is
   * restored, or when the person picks a goal themselves.
   * Pregnancy and eating-disorder risk never set this field.
   */
  goalBeforeLoseBlock?: 'lose';
  pace: Pace;
  rateKgPerWeek?: number;
  customKcal?: number;
  customKcalConfirmedAt?: string;
  customKcalConfirmedAtKcal?: number;
  proteinTargetG: number;
  onboardingComplete: boolean;
  /** Self-reported screening flag: raises doctor hint only, never blocks lose (#74). */
  pregnancySelfReport?: boolean;
  /** Self-reported screening flag: raises doctor hint only, never blocks lose (#74). */
  eatingDisorderRiskSelfReport?: boolean;
  /** Disliked ingredient tags persisted from onboarding / Profile preferences (E17c). */
  excludedPreferences?: PreferenceTag[];
}

/** Local-only daily weight log entry (one point per local YYYY-MM-DD day, last write wins). */
export interface WeightEntry {
  date: string;
  kg: number;
}

/** Dreiwertige Einstellung für die Zweitsprache (E6 / Prototyp v5.10): `null` = automatisch, `'none'` = keine, Sprachcode = manuelle Wahl. */
export type SecondLangSetting = LangCode | 'none' | null;

export interface Settings {
  uiLang: LangCode;
  secondLang: SecondLangSetting;
  theme: 'system' | 'light' | 'dark';
  sound: boolean;
  hymn: HymnId;
}

export interface ExportBundleV1 {
  format: 1;
  exportedAt: string;
  data: {
    settings?: Settings;
    profile?: Profile | null;
    weightLog?: WeightEntry[];
    shopping?: ShoppingItem[];
    ratings?: Record<string, number>;
    saved?: string[];
    plan?: {
      days: number;
      items: Array<{
        id: string;
        date: string;
        slot: Meal;
        recipeId: RecipeId;
        portions: number;
        variant?: RecipeVariant;
      }>;
    };
  };
}

export interface ImportShopItem {
  id: string;
  name: string;
  st: ShopState;
  amount?: number;
  unit?: Unit;
}

export type ShopImportError =
  | 'format'
  | 'size'
  | 'parse'
  | 'schema'
  | 'count'
  | 'id'
  | 'name';

/** Fixed rejection codes for `#/geteilt#import=` (E15a). Never echo raw input. */
export type ShareImportError =
  | 'format'
  | 'size'
  | 'parse'
  | 'schema'
  | 'count'
  | 'id'
  | 'name';

export type ShareKind = 'recipe' | 'day' | 'week' | 'list' | 'dates';

/** Receive kinds stored on the device. `list` is taken over after a quantity question. */
export type ShareReceiveKind = ShareKind;

interface SharePayloadBase {
  readonly v: 1;
  readonly sid: string;
  readonly rev: number;
  readonly from?: string;
}

/** One shared recipe. `r` is an id pattern only; the catalog is checked at resolve time. */
export interface ShareRecipePayload extends SharePayloadBase {
  readonly kind: 'recipe';
  readonly r: string;
  readonly p: number;
  readonly variant?: RecipeVariant;
}

export interface ShareDayItem {
  readonly s: Meal;
  readonly r: string;
  readonly p: number;
  readonly variant?: RecipeVariant;
}

export interface ShareDayPayload extends SharePayloadBase {
  readonly kind: 'day';
  readonly date: string;
  readonly items: readonly ShareDayItem[];
}

export interface ShareWeekItem {
  readonly i: number;
  readonly s: Meal;
  readonly r: string;
  readonly p: number;
  readonly variant?: RecipeVariant;
}

export interface ShareWeekPayload extends SharePayloadBase {
  readonly kind: 'week';
  readonly start: string;
  readonly days: number;
  readonly items: readonly ShareWeekItem[];
}

export interface ShareListItem {
  readonly i: string;
  readonly a: number;
  readonly u: 'g' | 'ml' | 'pc';
}

/** Shopping-list share received in place. Nothing is written until take-over. */
export interface ShareListPayload extends SharePayloadBase {
  readonly kind: 'list';
  readonly items: readonly ShareListItem[];
}

/**
 * Explicit planned-day list. `dates` is unique, sorted, and capped.
 * Item index `i` refers to that list. Checkbox and from-date stay off the wire.
 */
export interface ShareDatesPayload extends SharePayloadBase {
  readonly kind: 'dates';
  readonly dates: readonly string[];
  readonly items: readonly ShareWeekItem[];
}

export interface ShareListContentSpec {
  readonly items: readonly ShareListItem[];
}

export type SharePayload =
  | ShareRecipePayload
  | ShareDayPayload
  | ShareWeekPayload
  | ShareListPayload
  | ShareDatesPayload;

/** Successful `encodeShareImport` wire result. Lengths are the unpadded JSON and base64url. */
export interface ShareEncoded {
  readonly fragment: string;
  readonly jsonLength: number;
  readonly base64Length: number;
}

/** Flat meal produced by `resolveShareImport`. A recipe share has `date: null` and slot `dinner`. */
export interface ShareResolvedMeal {
  readonly date: string | null;
  readonly day: number;
  readonly s: Meal;
  readonly r: string;
  readonly p: number;
  readonly variant?: RecipeVariant;
}

export interface ShareResolveResult {
  readonly meals: readonly ShareResolvedMeal[];
  readonly skipped: number;
}

/** Id-only row hashed by `shareContentHash`. `i` is omitted for a day plan (treated as 0). */
export interface ShareContentItem {
  readonly i?: number;
  readonly s: Meal;
  readonly r: string;
  readonly p: number;
  readonly variant?: RecipeVariant;
}

export interface ShareRecipeContentSpec {
  readonly r: string;
  readonly p: number;
  readonly variant?: RecipeVariant;
}

export interface ShareDayContentSpec {
  readonly date: string;
  readonly items: readonly ShareContentItem[];
}

export interface ShareWeekContentSpec {
  readonly start: string;
  readonly days: number;
  readonly items: readonly ShareContentItem[];
}

export interface ShareDatesContentSpec {
  readonly dates: readonly string[];
  readonly items: readonly ShareContentItem[];
}

export type ShareContentSpec =
  | ShareRecipeContentSpec
  | ShareDayContentSpec
  | ShareWeekContentSpec
  | ShareListContentSpec
  | ShareDatesContentSpec;

export type Result<T, E = string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };
