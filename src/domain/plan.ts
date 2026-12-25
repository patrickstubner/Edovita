import { isRecipeVariant } from './antiInflammatory.ts';
import { isSafeRecordKey } from './schemas.ts';
import {
  FOOD_GROUPS,
  MEALS,
  SHOP_STATES,
  asRecipeId,
  type FoodGroup,
  type Meal,
  type RecipeId,
  type RecipeVariant,
  type Result,
  type ShopState,
} from './types.ts';

export const PLAN_SLOTS = MEALS;
export type PlanSlot = Meal;

export const PLAN_DAYS_MIN = 3;
export const PLAN_DAYS_MAX = 7;
export const PLAN_DAYS_DEFAULT = 5;

export const PLAN_PORTIONS_MIN = 1;
export const PLAN_PORTIONS_MAX = 8;
export const PLAN_PORTIONS_DEFAULT = 2;

/** Scroll and storage window around today, matching the prototype ±400 days. */
export const PLAN_SCROLL_LIMIT_DAYS = 400;
export const PLAN_INITIAL_PAST_DAYS = 14;
export const PLAN_INITIAL_FUTURE_DAYS = 21;
export const PLAN_SCROLL_EXTEND_DAYS = 14;
export const PLAN_PICKER_DAYS = 14;
export const PLAN_WEEK_SHARE_DAYS = 7;
export const PLAN_TODAY_PEEK_PX = 72;

/** 801 days × 4 slots, plus room for extra snacks, still bounded. */
export const PLAN_ITEMS_MAX = 4000;
export const PLAN_DATE_PAST_DAYS = -PLAN_SCROLL_LIMIT_DAYS;
export const PLAN_DATE_FUTURE_DAYS = PLAN_SCROLL_LIMIT_DAYS;

export const PLAN_ITEM_ID_RE = /^p[a-z0-9]{4,20}$/;
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const PLAN_EXPORT_FILENAME = 'edovita-plan-einkauf.json';
export const PLAN_EXPORT_KIND = 'edovita-prototype-export';
export const PLAN_EXPORT_MAX_BYTES = 800_000;

const PLAN_SLOT_SET: ReadonlySet<string> = new Set<PlanSlot>(PLAN_SLOTS);
const SHOP_STATE_SET: ReadonlySet<string> = new Set<ShopState>(SHOP_STATES);
const FOOD_GROUP_SET: ReadonlySet<string> = new Set<FoodGroup>(FOOD_GROUPS);
const EXPORT_SHOP_UNIT_SET: ReadonlySet<string> = new Set([
  '',
  'g',
  'ml',
  'pc',
  'tbsp',
  'tsp',
  'pinch',
  'bottle',
]);

const ALLOWED_BUNDLE_KEYS: ReadonlySet<string> = new Set([
  'v',
  'kind',
  'plan',
  'shopItems',
  'shopStatus',
]);
const ALLOWED_PLAN_KEYS: ReadonlySet<string> = new Set(['days', 'items']);
const ALLOWED_PLAN_ITEM_KEYS: ReadonlySet<string> = new Set([
  'id',
  'date',
  'slot',
  'recipeId',
  'portions',
  'variant',
]);
const ALLOWED_SHOP_ITEM_KEYS: ReadonlySet<string> = new Set([
  'id',
  'unit',
  'qtyPlan',
  'qtyExtra',
  'qtyHave',
  'recipesPlan',
  'recipesExtra',
  'grp',
  'variant',
]);

export interface PlanItem {
  readonly id: string;
  readonly date: string;
  readonly slot: PlanSlot;
  readonly recipeId: RecipeId;
  readonly portions: number;
  /** Optional recipe variant (`'anti_inflammatory'` when adapted; omitted or `'original'` for original). */
  readonly variant?: RecipeVariant;
  /** Local-only daily eaten status (default uneaten; never exported in plan-transfer bundles, ADR-004). */
  readonly eaten?: boolean;
}

export interface MealPlan {
  readonly days: number;
  readonly items: readonly PlanItem[];
}

export const EMPTY_PLAN: MealPlan = {
  days: PLAN_DAYS_DEFAULT,
  items: [],
};

export interface PlanExportShopItem {
  readonly id: string;
  readonly unit: string;
  readonly qtyPlan: number;
  readonly qtyExtra: number;
  readonly qtyHave: number;
  readonly recipesPlan: readonly string[];
  readonly recipesExtra: readonly string[];
  readonly grp?: FoodGroup;
  readonly variant?: RecipeVariant;
}

export interface PlanExportBundle {
  readonly v: 1;
  readonly kind: typeof PLAN_EXPORT_KIND;
  readonly plan?: MealPlan;
  readonly shopItems?: readonly PlanExportShopItem[];
  readonly shopStatus?: Readonly<Record<string, ShopState>>;
}

export interface ParsedPlanExportBundle {
  readonly plan: MealPlan | null;
  readonly shopItems: readonly PlanExportShopItem[] | null;
  readonly shopStatus: Readonly<Record<string, ShopState>> | null;
}

export type PlanExportErrorCode =
  | 'size'
  | 'parse'
  | 'schema'
  | 'days'
  | 'plan'
  | 'plan-count'
  | 'plan-id'
  | 'plan-date'
  | 'plan-slot'
  | 'plan-recipe'
  | 'plan-portions'
  | 'shop'
  | 'shop-count'
  | 'shop-id'
  | 'shop-unit'
  | 'shop-dup'
  | 'shop-qty'
  | 'shop-rec'
  | 'status'
  | 'empty';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Liefert das lokale Datum als ISO-Zeichenkette `YYYY-MM-DD` (ohne UTC-Versatz). */
export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Prüft streng auf gültiges Kalenderdatum im Format `YYYY-MM-DD`. */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    return false;
  }
  const dt = new Date(y, m - 1, d);
  return (
    dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
  );
}

/** Addiert `delta` Kalendertage zu einem ISO-Datum `YYYY-MM-DD`. */
export function addDaysIso(iso: string, delta: number): string {
  const [yStr, mStr, dStr] = iso.split('-');
  const dt = new Date(Number(yStr), Number(mStr) - 1, Number(dStr) + delta);
  return todayIso(dt);
}

/** Wandelt ein gültiges ISO-Datum `YYYY-MM-DD` in ein lokales `Date`-Objekt um. */
export function parseIsoDateLocal(iso: string): Date {
  const [yStr, mStr, dStr] = iso.split('-');
  return new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
}

export function isIsoDateInRange(
  iso: string,
  from: string,
  to: string,
): boolean {
  return iso >= from && iso <= to;
}

/** Consecutive dates from today for `days` entries. Kept for import compatibility. */
export function planWindowDates(days: number, now: Date = new Date()): string[] {
  const safeDays = coercePlanDays(days);
  const start = todayIso(now);
  const dates: string[] = [];
  for (let i = 0; i < safeDays; i += 1) {
    dates.push(addDaysIso(start, i));
  }
  return dates;
}

export function clampPlanDayOffset(offset: number): number {
  if (!Number.isFinite(offset)) {
    return 0;
  }
  return Math.max(
    -PLAN_SCROLL_LIMIT_DAYS,
    Math.min(PLAN_SCROLL_LIMIT_DAYS, Math.round(offset)),
  );
}

/** Inclusive ISO dates from `fromIso` through `toIso`. Empty when either date is invalid. */
export function planDatesBetween(fromIso: string, toIso: string): string[] {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso) || fromIso > toIso) {
    return [];
  }
  const dates: string[] = [];
  let cursor = fromIso;
  while (cursor <= toIso) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
    if (dates.length > PLAN_SCROLL_LIMIT_DAYS * 2 + 1) {
      break;
    }
  }
  return dates;
}

/** Visible dated window, clamped to ±400 days around today. */
export function planVisibleDates(
  fromOffset: number,
  toOffset: number,
  now: Date = new Date(),
): string[] {
  const today = todayIso(now);
  const from = clampPlanDayOffset(Math.min(fromOffset, toOffset));
  const to = clampPlanDayOffset(Math.max(fromOffset, toOffset));
  return planDatesBetween(addDaysIso(today, from), addDaysIso(today, to));
}

export function planPickerDates(
  now: Date = new Date(),
  extraIso?: string,
): string[] {
  const today = todayIso(now);
  const dates = planDatesBetween(
    today,
    addDaysIso(today, PLAN_PICKER_DAYS - 1),
  );
  if (
    extraIso &&
    isValidIsoDate(extraIso) &&
    isIsoDateInRange(
      extraIso,
      addDaysIso(today, PLAN_DATE_PAST_DAYS),
      addDaysIso(today, PLAN_DATE_FUTURE_DAYS),
    ) &&
    !dates.includes(extraIso)
  ) {
    dates.push(extraIso);
    dates.sort();
  }
  return dates;
}

export function planWeekShareDates(now: Date = new Date()): string[] {
  const today = todayIso(now);
  return planDatesBetween(
    today,
    addDaysIso(today, PLAN_WEEK_SHARE_DAYS - 1),
  );
}

/** Shopping uses planned meals from today through the future storage bound. */
export function isPlanShoppingDate(iso: string, now: Date = new Date()): boolean {
  if (!isValidIsoDate(iso)) {
    return false;
  }
  const today = todayIso(now);
  return isIsoDateInRange(iso, today, addDaysIso(today, PLAN_DATE_FUTURE_DAYS));
}

export function planShoppingDayCount(
  items: readonly { readonly date: string }[],
  now: Date = new Date(),
): number {
  const dates = new Set<string>();
  for (const item of items) {
    if (isPlanShoppingDate(item.date, now)) {
      dates.add(item.date);
    }
  }
  return dates.size;
}

export function planDateBounds(now: Date = new Date()): {
  readonly minDate: string;
  readonly maxDate: string;
} {
  const today = todayIso(now);
  return {
    minDate: addDaysIso(today, PLAN_DATE_PAST_DAYS),
    maxDate: addDaysIso(today, PLAN_DATE_FUTURE_DAYS),
  };
}

export function isValidPlanItemId(id: unknown): id is string {
  return typeof id === 'string' && PLAN_ITEM_ID_RE.test(id);
}

let planIdSeq = 0;

/** Erzeugt eine eindeutige, Whitelist-konforme Plan-Eintrags-ID (`p[a-z0-9]{4,20}`). */
export function newPlanItemId(): string {
  planIdSeq = (planIdSeq + 1) % 46656;
  const ts = Date.now().toString(36);
  const seq = planIdSeq.toString(36).padStart(3, '0');
  const rnd = Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, '0');
  return `p${ts}${seq}${rnd}`.slice(0, 20);
}

export function isPlanSlot(value: unknown): value is PlanSlot {
  return typeof value === 'string' && PLAN_SLOT_SET.has(value);
}

/**
 * Whether a recipe meal type is offered when picking for a plan slot.
 * Lunch and dinner slots offer both lunch and dinner recipes, matching
 * automatic placement. Snacks stay available on breakfast, lunch, and dinner.
 * A snack slot, or no slot, offers the full list.
 */
export function recipeFitsPlanSlot(
  recipeMeal: Meal,
  slot: PlanSlot | undefined,
): boolean {
  if (slot === undefined || slot === 'snack') {
    return true;
  }
  if (slot === 'breakfast') {
    return recipeMeal === 'breakfast' || recipeMeal === 'snack';
  }
  return (
    recipeMeal === 'lunch' || recipeMeal === 'dinner' || recipeMeal === 'snack'
  );
}

/** Breakfast, lunch, and dinner hold one meal. Snack may hold several. */
export function isExclusivePlanSlot(slot: PlanSlot): boolean {
  return slot !== 'snack';
}

export function planItemsInSlot(
  plan: MealPlan,
  date: string,
  slot: PlanSlot,
): readonly PlanItem[] {
  return plan.items.filter((item) => item.date === date && item.slot === slot);
}

export function exclusivePlanSlotItem(
  plan: MealPlan,
  date: string,
  slot: PlanSlot,
): PlanItem | undefined {
  if (!isExclusivePlanSlot(slot)) {
    return undefined;
  }
  return planItemsInSlot(plan, date, slot)[0];
}

export function planSlotIsFilled(
  plan: MealPlan,
  date: string,
  slot: PlanSlot,
): boolean {
  return planItemsInSlot(plan, date, slot).length > 0;
}

/**
 * Occupant that must be confirmed before a write.
 * Snack never conflicts: existing plan logic allows several snacks.
 * The same recipe, or the item being swapped, is not a conflict.
 */
export function planSlotConflictItem(
  plan: MealPlan,
  date: string,
  slot: PlanSlot,
  recipeId: string,
  ignoreItemId?: string,
): PlanItem | undefined {
  const occupant = exclusivePlanSlotItem(plan, date, slot);
  if (!occupant) {
    return undefined;
  }
  if (ignoreItemId && occupant.id === ignoreItemId) {
    return undefined;
  }
  if (occupant.recipeId === recipeId) {
    return undefined;
  }
  return occupant;
}

export function sharedMealAlreadyTaken(
  plan: MealPlan,
  date: string,
  slot: PlanSlot,
  recipeId: string,
): boolean {
  return planItemsInSlot(plan, date, slot).some(
    (item) => item.recipeId === recipeId,
  );
}

export function coercePlanDays(value: unknown): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number.parseInt(value, 10)
        : Number.NaN;
  if (!Number.isFinite(num)) {
    return PLAN_DAYS_DEFAULT;
  }
  return Math.max(PLAN_DAYS_MIN, Math.min(PLAN_DAYS_MAX, Math.round(num)));
}

export function coercePlanPortions(value: unknown): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number.parseInt(value, 10)
        : Number.NaN;
  if (!Number.isFinite(num)) {
    return PLAN_PORTIONS_DEFAULT;
  }
  return Math.max(
    PLAN_PORTIONS_MIN,
    Math.min(PLAN_PORTIONS_MAX, Math.round(num)),
  );
}

export interface CoercePlanOptions {
  readonly knownRecipeIds: ReadonlySet<string>;
  readonly now?: Date;
}

/**
 * Re-validates stored or loaded plan data.
 * `days` stays 3–7 for transfer compatibility. Entries are kept by ISO date
 * inside today−400 … today+400, capped at `PLAN_ITEMS_MAX`. Ids, slots,
 * known recipe ids, and portions 1–8 are allow-listed.
 */
export function coercePlan(raw: unknown, options: CoercePlanOptions): MealPlan {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { days: PLAN_DAYS_DEFAULT, items: [] };
  }
  const record = raw as Record<string, unknown>;
  const days = coercePlanDays(record.days);
  if (!Array.isArray(record.items)) {
    return { days, items: [] };
  }

  const { minDate, maxDate } = planDateBounds(options.now);

  const seenIds = new Set<string>();
  const items: PlanItem[] = [];

  for (const entry of record.items.slice(0, PLAN_ITEMS_MAX)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const item = entry as Record<string, unknown>;
    const id = isValidPlanItemId(item.id) ? item.id : newPlanItemId();
    if (seenIds.has(id)) {
      continue;
    }
    if (
      !isValidIsoDate(item.date) ||
      !isIsoDateInRange(item.date, minDate, maxDate)
    ) {
      continue;
    }
    if (!isPlanSlot(item.slot)) {
      continue;
    }
    if (
      typeof item.recipeId !== 'string' ||
      !options.knownRecipeIds.has(item.recipeId)
    ) {
      continue;
    }
    seenIds.add(id);
    items.push({
      id,
      date: item.date,
      slot: item.slot,
      recipeId: asRecipeId(item.recipeId),
      portions: coercePlanPortions(item.portions),
      ...(item.variant === 'anti_inflammatory'
        ? { variant: 'anti_inflammatory' as const }
        : {}),
      ...(item.eaten === true ? { eaten: true } : {}),
    });
  }

  return { days, items };
}

/**
 * Fügt einen Planeintrag hinzu oder ersetzt einen bestehenden Eintrag:
 * - Frühstück, Mittagessen und Abendessen: höchstens ein Eintrag pro Tag und Slot (neuer ersetzt alten).
 * - Snacks: mehrere Einträge pro Tag erlaubt (nur gleiche ID wird beim Tauschen ersetzt).
 */
export function upsertPlanItem(
  plan: MealPlan,
  candidate: PlanItem,
  options: CoercePlanOptions,
): MealPlan {
  const clean = coercePlan(plan, options);
  const { minDate, maxDate } = planDateBounds(options.now);

  if (
    !isValidIsoDate(candidate.date) ||
    !isIsoDateInRange(candidate.date, minDate, maxDate) ||
    !isPlanSlot(candidate.slot) ||
    !options.knownRecipeIds.has(candidate.recipeId)
  ) {
    return clean;
  }

  const nextItem: PlanItem = {
    id: isValidPlanItemId(candidate.id) ? candidate.id : newPlanItemId(),
    date: candidate.date,
    slot: candidate.slot,
    recipeId: asRecipeId(candidate.recipeId),
    portions: coercePlanPortions(candidate.portions),
    ...(candidate.variant === 'anti_inflammatory'
      ? { variant: 'anti_inflammatory' as const }
      : {}),
    ...(candidate.eaten === true ? { eaten: true } : {}),
  };

  const filtered = clean.items.filter((existing) => {
    if (existing.id === nextItem.id) {
      return false;
    }
    if (
      nextItem.slot !== 'snack' &&
      existing.date === nextItem.date &&
      existing.slot === nextItem.slot
    ) {
      return false;
    }
    return true;
  });

  if (filtered.length >= PLAN_ITEMS_MAX) {
    return clean;
  }

  return {
    days: clean.days,
    items: [...filtered, nextItem],
  };
}

export function removePlanItem(plan: MealPlan, id: string): MealPlan {
  return {
    days: coercePlanDays(plan.days),
    items: plan.items.filter((it) => it.id !== id),
  };
}

/**
 * Marks a single plan item as eaten or uneaten on the device (E17d).
 * Omits `eaten` when false so uneaten items keep their minimal shape.
 */
export function togglePlanItemEaten(
  plan: MealPlan,
  id: string,
  eaten?: boolean,
): MealPlan {
  return {
    days: coercePlanDays(plan.days),
    items: plan.items.map((item) => {
      if (item.id !== id) {
        return item;
      }
      const nextEaten = eaten !== undefined ? eaten : item.eaten !== true;
      return {
        id: item.id,
        date: item.date,
        slot: item.slot,
        recipeId: item.recipeId,
        portions: item.portions,
        ...(item.variant === 'anti_inflammatory'
          ? { variant: 'anti_inflammatory' as const }
          : {}),
        ...(nextEaten ? { eaten: true } : {}),
      };
    }),
  };
}

export function setPlanDays(plan: MealPlan, days: number): MealPlan {
  return {
    days: coercePlanDays(days),
    items: [...plan.items],
  };
}

function hasForbiddenOwnKey(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasForbiddenOwnKey);
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (!isSafeRecordKey(key)) {
      return true;
    }
    if (hasForbiddenOwnKey(obj[key])) {
      return true;
    }
  }
  return false;
}

export interface BuildPlanExportOptions extends CoercePlanOptions {
  readonly shopItems?: readonly PlanExportShopItem[];
  readonly shopStatus?: Readonly<Record<string, ShopState>>;
}

/**
 * Erzeugt das Austausch-Bündel für `edovita-plan-einkauf.json` (Prototyp v5.10/v5.10.1, E10 + E11).
 * Enthält ausschliesslich Plan, Einkaufsliste und Listenstatus – niemals Körper-,
 * Gesundheits-, Profil-, Konsum- (`eaten`) oder Einstellungsdaten (ADR-004).
 */
export function buildPlanExportBundle(
  plan: MealPlan,
  options: BuildPlanExportOptions,
): PlanExportBundle {
  const cleanPlan = coercePlan(plan, options);
  const transferPlan: MealPlan = {
    days: cleanPlan.days,
    items: cleanPlan.items.map(({ id, date, slot, recipeId, portions, variant }) => ({
      id,
      date,
      slot,
      recipeId,
      portions,
      ...(variant === 'anti_inflammatory' ? { variant } : {}),
    })),
  };
  return {
    v: 1,
    kind: PLAN_EXPORT_KIND,
    plan: transferPlan,
    shopItems: options.shopItems ? [...options.shopItems] : [],
    shopStatus: options.shopStatus ? { ...options.shopStatus } : {},
  };
}

export interface ParsePlanExportOptions extends CoercePlanOptions {
  readonly knownFoodIds: ReadonlySet<string>;
}

function hasUnknownOwnKey(
  record: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): boolean {
  for (const key of Object.getOwnPropertyNames(record)) {
    if (!allowed.has(key)) {
      return true;
    }
  }
  return false;
}

/**
 * Prüft eine `edovita-plan-einkauf.json`-Datei vollständig vor jeder Bestätigung oder Speicherung.
 * Unbekannte Felder werden streng mit `schema` abgelehnt; alte Bündel ohne `plan` bleiben gültig,
 * sofern `shopItems` gültig ist; Bündel ohne `plan` und ohne `shopItems` werden abgelehnt.
 */
export function parsePlanExportBundle(
  rawText: string,
  options: ParsePlanExportOptions,
): Result<ParsedPlanExportBundle, PlanExportErrorCode> {
  if (typeof rawText !== 'string' || rawText.length > PLAN_EXPORT_MAX_BYTES) {
    return { ok: false, error: 'size' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'parse' };
  }

  if (hasForbiddenOwnKey(parsed)) {
    return { ok: false, error: 'schema' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'schema' };
  }

  const data = parsed as Record<string, unknown>;
  if (
    hasUnknownOwnKey(data, ALLOWED_BUNDLE_KEYS) ||
    data.v !== 1 ||
    data.kind !== PLAN_EXPORT_KIND
  ) {
    return { ok: false, error: 'schema' };
  }

  let plan: MealPlan | null = null;
  let shopItems: PlanExportShopItem[] | null = null;
  let shopStatus: Record<string, ShopState> | null = null;

  if (data.plan !== undefined && data.plan !== null) {
    if (typeof data.plan !== 'object' || Array.isArray(data.plan)) {
      return { ok: false, error: 'plan' };
    }
    const rawPlan = data.plan as Record<string, unknown>;
    if (hasUnknownOwnKey(rawPlan, ALLOWED_PLAN_KEYS)) {
      return { ok: false, error: 'schema' };
    }
    if (rawPlan.days !== undefined && rawPlan.days !== null) {
      if (
        typeof rawPlan.days !== 'number' ||
        !Number.isFinite(rawPlan.days) ||
        !Number.isInteger(rawPlan.days) ||
        rawPlan.days < PLAN_DAYS_MIN ||
        rawPlan.days > PLAN_DAYS_MAX
      ) {
        return { ok: false, error: 'days' };
      }
    }
    if (rawPlan.items !== undefined && rawPlan.items !== null) {
      if (!Array.isArray(rawPlan.items)) {
        return { ok: false, error: 'plan' };
      }
      if (rawPlan.items.length > PLAN_ITEMS_MAX) {
        return { ok: false, error: 'plan-count' };
      }
      const { minDate, maxDate } = planDateBounds(options.now);
      const seenIds = new Set<string>();

      for (const entry of rawPlan.items) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          return { ok: false, error: 'plan' };
        }
        const it = entry as Record<string, unknown>;
        if (hasUnknownOwnKey(it, ALLOWED_PLAN_ITEM_KEYS)) {
          return { ok: false, error: 'schema' };
        }
        if (!isValidPlanItemId(it.id) || seenIds.has(it.id)) {
          return { ok: false, error: 'plan-id' };
        }
        seenIds.add(it.id);

        if (
          !isValidIsoDate(it.date) ||
          !isIsoDateInRange(it.date, minDate, maxDate)
        ) {
          return { ok: false, error: 'plan-date' };
        }
        if (!isPlanSlot(it.slot)) {
          return { ok: false, error: 'plan-slot' };
        }
        if (
          typeof it.recipeId !== 'string' ||
          !options.knownRecipeIds.has(it.recipeId)
        ) {
          return { ok: false, error: 'plan-recipe' };
        }
        if (it.portions !== undefined && it.portions !== null) {
          if (
            typeof it.portions !== 'number' ||
            !Number.isFinite(it.portions) ||
            !Number.isInteger(it.portions) ||
            it.portions < PLAN_PORTIONS_MIN ||
            it.portions > PLAN_PORTIONS_MAX
          ) {
            return { ok: false, error: 'plan-portions' };
          }
        }
        if (it.variant !== undefined) {
          if (!isRecipeVariant(it.variant)) {
            return { ok: false, error: 'schema' };
          }
        }
      }
    }
    plan = coercePlan(rawPlan, options);
  }

  if (data.shopItems !== undefined && data.shopItems !== null) {
    if (!Array.isArray(data.shopItems) || data.shopItems.length > 120) {
      return { ok: false, error: 'shop-count' };
    }
    const seenShop = new Set<string>();
    const cleanShop: PlanExportShopItem[] = [];

    for (const entry of data.shopItems) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return { ok: false, error: 'shop' };
      }
      const it = entry as Record<string, unknown>;
      if (hasUnknownOwnKey(it, ALLOWED_SHOP_ITEM_KEYS)) {
        return { ok: false, error: 'schema' };
      }
      if (typeof it.id !== 'string' || !options.knownFoodIds.has(it.id)) {
        return { ok: false, error: 'shop-id' };
      }
      const unit =
        it.unit === '' || it.unit === undefined || it.unit === null
          ? ''
          : typeof it.unit === 'string'
            ? it.unit
            : null;
      if (unit === null || !EXPORT_SHOP_UNIT_SET.has(unit)) {
        return { ok: false, error: 'shop-unit' };
      }
      const key = `${it.id}\0${unit}`;
      if (seenShop.has(key)) {
        return { ok: false, error: 'shop-dup' };
      }
      seenShop.add(key);

      for (const qtyField of [it.qtyPlan, it.qtyExtra, it.qtyHave]) {
        if (qtyField !== undefined && qtyField !== null) {
          if (
            typeof qtyField !== 'number' ||
            !Number.isFinite(qtyField) ||
            qtyField < 0 ||
            qtyField > 1e6
          ) {
            return { ok: false, error: 'shop-qty' };
          }
        }
      }

      const recipesPlan: string[] = [];
      if (it.recipesPlan !== undefined && it.recipesPlan !== null) {
        if (!Array.isArray(it.recipesPlan) || it.recipesPlan.length > 20) {
          return { ok: false, error: 'shop-rec' };
        }
        for (const rId of it.recipesPlan) {
          if (typeof rId !== 'string' || !options.knownRecipeIds.has(rId)) {
            return { ok: false, error: 'shop-rec' };
          }
          recipesPlan.push(rId);
        }
      }

      const recipesExtra: string[] = [];
      if (it.recipesExtra !== undefined && it.recipesExtra !== null) {
        if (!Array.isArray(it.recipesExtra) || it.recipesExtra.length > 20) {
          return { ok: false, error: 'shop-rec' };
        }
        for (const rId of it.recipesExtra) {
          if (typeof rId !== 'string' || !options.knownRecipeIds.has(rId)) {
            return { ok: false, error: 'shop-rec' };
          }
          recipesExtra.push(rId);
        }
      }

      let grp: FoodGroup | undefined;
      if (it.grp !== undefined && it.grp !== null) {
        if (typeof it.grp !== 'string' || !FOOD_GROUP_SET.has(it.grp)) {
          return { ok: false, error: 'schema' };
        }
        grp = it.grp as FoodGroup;
      }

      let variant: RecipeVariant | undefined;
      if (it.variant !== undefined) {
        if (!isRecipeVariant(it.variant)) {
          return { ok: false, error: 'schema' };
        }
        if (it.variant === 'anti_inflammatory') {
          variant = it.variant;
        }
      }

      cleanShop.push({
        id: it.id,
        unit,
        qtyPlan: typeof it.qtyPlan === 'number' ? it.qtyPlan : 0,
        qtyExtra: typeof it.qtyExtra === 'number' ? it.qtyExtra : 0,
        qtyHave: typeof it.qtyHave === 'number' ? it.qtyHave : 0,
        recipesPlan,
        recipesExtra,
        grp,
        ...(variant ? { variant } : {}),
      });
    }
    shopItems = cleanShop;
  }

  if (data.shopStatus !== undefined && data.shopStatus !== null) {
    if (typeof data.shopStatus !== 'object' || Array.isArray(data.shopStatus)) {
      return { ok: false, error: 'status' };
    }
    const rawStatus = data.shopStatus as Record<string, unknown>;
    const statusKeys = Object.getOwnPropertyNames(rawStatus);
    if (statusKeys.length > 200) {
      return { ok: false, error: 'status' };
    }
    const cleanStatus: Record<string, ShopState> = {};
    for (const key of statusKeys) {
      if (key.length === 0 || key.length > 80 || !isSafeRecordKey(key)) {
        return { ok: false, error: 'status' };
      }
      const sep = key.includes('\0') ? '\0' : '|';
      const parts = key.split(sep);
      if (parts.length > 2) {
        return { ok: false, error: 'status' };
      }
      const foodId = parts[0] ?? '';
      const unitPart = parts[1] ?? '';
      if (!options.knownFoodIds.has(foodId)) {
        return { ok: false, error: 'status' };
      }
      if (unitPart && !EXPORT_SHOP_UNIT_SET.has(unitPart)) {
        return { ok: false, error: 'status' };
      }
      const val = rawStatus[key];
      if (typeof val !== 'string' || !SHOP_STATE_SET.has(val)) {
        return { ok: false, error: 'status' };
      }
      cleanStatus[key] = val as ShopState;
    }
    shopStatus = cleanStatus;
  }

  if (plan === null && shopItems === null) {
    return { ok: false, error: 'empty' };
  }

  return {
    ok: true,
    value: {
      plan,
      shopItems,
      shopStatus,
    },
  };
}
