/**
 * Device-only share history (E15c).
 * Pure domain: no IndexedDB, no network, no DOM.
 * Callers persist the returned store. History is recorded when a link is
 * generated, not when a message is actually sent (the sender UI owns that copy).
 * `sid` is an identifier, not a secret. `h` is the E15a content hash, not authentication.
 * Display names use `cleanShareName`. Apostrophes (U+0027) and diacritics stay.
 * `< > & "`, ASCII controls, bidi controls, and zero-width characters are removed.
 */

import { isRecipeVariant } from './antiInflammatory.ts';
import { cleanShareName } from './parseShareImport.ts';
import {
  PLAN_PORTIONS_MAX,
  PLAN_PORTIONS_MIN,
  isPlanSlot,
  isValidIsoDate,
  planDateBounds,
} from './plan.ts';
import { FOOD_ID_RE, RECIPE_ID_RE, hasForbiddenOwnKey, isSafeRecordKey } from './schemas.ts';
import { UNITS, type Meal, type RecipeVariant, type ShareKind } from './types.ts';

export const SHARE_HISTORY_MAX_LABELS = 8;
export const SHARE_HISTORY_MAX_ENTRIES = 60;
export const SHARE_HISTORY_MAX_RX = 100;

const SHARE_REV_MAX = 9999;
const SHARE_AT_MAX = 4_102_444_800_000;
const SHARE_JSON_MAX_CHARS = 524_288;
export const SHARE_RECEIVE_MEALS_MAX = 48;
const SHARE_LABEL_SCAN = 64;
const SID_BODY_LENGTH = 10;
const SID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SID_RE = /^s[a-z0-9]{8,16}$/;
const TK_RE = /^[a-z0-9_+-]{1,40}$/;
const HASH_RE = /^[0-9a-f]{1,8}$/;
const UNBIASED_BYTE_LIMIT = 252;
const RECEIVE_LINE_MAX = 100;
const RECEIVE_AMOUNT_MAX = 1_000_000;
const RECEIVE_UNIT_SET: ReadonlySet<string> = new Set(UNITS);

export interface ShareReceiveLine {
  readonly food: string;
  readonly unit: string;
  readonly amount: number;
  readonly variant?: RecipeVariant;
}

export type ShareEntryStatus = 'same' | 'changed';

export interface ShareHistoryEntry {
  readonly sid: string;
  readonly rev: number;
  readonly kind: ShareKind;
  readonly tk: string;
  readonly label: string;
  readonly at: number;
  readonly h: string;
  readonly from: string;
}

export interface ShareReceiveMeal {
  readonly date: string;
  readonly slot: Meal;
  readonly recipeId: string;
  readonly portions: number;
  readonly variant?: RecipeVariant;
}

export interface ShareReceiveEntry {
  readonly sid: string;
  readonly rev: number;
  /** Amounts this sid last contributed. Absent on logs written before E15g. */
  readonly lines?: readonly ShareReceiveLine[];
  /**
   * Sender display name from the confirmed link. Optional, device-only,
   * and never treated as verified. Absent on logs written before recipe filters.
   */
  readonly from?: string;
  /** Share kind of that confirm. Absent on older logs. */
  readonly kind?: ShareKind;
  /** Catalog recipe ids in that confirm, allow-listed. Absent on older logs. */
  readonly recipes?: readonly string[];
  /**
   * View-only day/week meals from the confirmed link. Device-only.
   * Absent on recipe shares and on logs written before the infinite plan.
   */
  readonly meals?: readonly ShareReceiveMeal[];
}

export interface ShareHistoryStore {
  readonly from: string;
  readonly labels: readonly string[];
  readonly hist: readonly ShareHistoryEntry[];
  readonly rx: readonly ShareReceiveEntry[];
}

export interface ShareRecordInput {
  readonly kind: ShareKind;
  readonly tk: string;
  readonly label: string;
  readonly from?: string;
  readonly h: string;
  readonly now: number;
}

export interface ShareRecordResult {
  readonly store: ShareHistoryStore;
  readonly entry: ShareHistoryEntry | null;
}

/** Fills a buffer from `crypto.getRandomValues`. Tests may pass a substitute. */
export type ShareRandomFill = (bytes: Uint8Array) => void;

export function emptyShareHistory(): ShareHistoryStore {
  return { from: '', labels: [], hist: [], rx: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function own(value: object, key: string): unknown {
  if (!Object.hasOwn(value, key)) {
    return undefined;
  }
  return (value as Record<string, unknown>)[key];
}

function isShareKind(value: unknown): value is ShareKind {
  return (
    value === 'recipe' ||
    value === 'day' ||
    value === 'week' ||
    value === 'list' ||
    value === 'dates'
  );
}

function isRev(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= SHARE_REV_MAX
  );
}

function isAt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= SHARE_AT_MAX
  );
}

function cleanStoredName(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const cleaned = cleanShareName(raw);
  if (!cleaned || !isSafeRecordKey(cleaned)) {
    return '';
  }
  return cleaned;
}

function cloneEntry(entry: ShareHistoryEntry): ShareHistoryEntry {
  return {
    sid: entry.sid,
    rev: entry.rev,
    kind: entry.kind,
    tk: entry.tk,
    label: entry.label,
    at: entry.at,
    h: entry.h,
    from: entry.from,
  };
}

function roundReceiveAmount(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

/**
 * Keeps allow-listed `(food, unit)` amounts. Sums duplicates.
 * Drops reserved keys, unknown units, and non-finite amounts.
 * Does not throw.
 */
export function normalizeReceiveLines(raw: unknown): ShareReceiveLine[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const map = new Map<string, ShareReceiveLine>();
  const scan = raw.slice(0, RECEIVE_LINE_MAX * 2);
  for (const item of scan) {
    if (!isRecord(item) || hasForbiddenOwnKey(item)) {
      continue;
    }
    const food = own(item, 'food');
    const unit = own(item, 'unit');
    const amount = own(item, 'amount');
    const rawVariant = own(item, 'variant');
    if (typeof food !== 'string' || !FOOD_ID_RE.test(food) || !isSafeRecordKey(food)) {
      continue;
    }
    if (typeof unit !== 'string' || !RECEIVE_UNIT_SET.has(unit)) {
      continue;
    }
    if (
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > RECEIVE_AMOUNT_MAX
    ) {
      continue;
    }
    const key = `${food}\0${unit}`;
    if (!map.has(key) && map.size >= RECEIVE_LINE_MAX) {
      continue;
    }
    const prev = map.get(key);
    const summed = roundReceiveAmount((prev?.amount ?? 0) + amount);
    if (summed <= 0 || summed > RECEIVE_AMOUNT_MAX) {
      continue;
    }
    const adapted =
      prev?.variant === 'anti_inflammatory' || rawVariant === 'anti_inflammatory';
    map.set(key, {
      food,
      unit,
      amount: summed,
      ...(adapted ? { variant: 'anti_inflammatory' as const } : {}),
    });
  }
  return [...map.values()];
}

function cloneLines(lines: readonly ShareReceiveLine[] | undefined): ShareReceiveLine[] | undefined {
  if (!lines || lines.length === 0) {
    return undefined;
  }
  return lines.map((line) => ({
    food: line.food,
    unit: line.unit,
    amount: line.amount,
    ...(line.variant === 'anti_inflammatory' ? { variant: 'anti_inflammatory' as const } : {}),
  }));
}

function cloneMeals(
  meals: readonly ShareReceiveMeal[] | undefined,
): ShareReceiveMeal[] | undefined {
  if (!meals || meals.length === 0) {
    return undefined;
  }
  return meals.map((meal) => ({
    date: meal.date,
    slot: meal.slot,
    recipeId: meal.recipeId,
    portions: meal.portions,
    ...(meal.variant === 'anti_inflammatory'
      ? { variant: 'anti_inflammatory' as const }
      : {}),
  }));
}

export function normalizeReceiveMeals(
  raw: unknown,
  now: Date = new Date(),
): ShareReceiveMeal[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const { minDate, maxDate } = planDateBounds(now);
  const out: ShareReceiveMeal[] = [];
  for (const item of raw.slice(0, SHARE_RECEIVE_MEALS_MAX)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const date = record.date;
    const slot = record.slot;
    const recipeId = record.recipeId;
    const portions = record.portions;
    if (
      !isValidIsoDate(date) ||
      date < minDate ||
      date > maxDate ||
      !isPlanSlot(slot) ||
      typeof recipeId !== 'string' ||
      recipeId.length > 40 ||
      !RECIPE_ID_RE.test(recipeId) ||
      !isSafeRecordKey(recipeId) ||
      typeof portions !== 'number' ||
      !Number.isInteger(portions) ||
      portions < PLAN_PORTIONS_MIN ||
      portions > PLAN_PORTIONS_MAX
    ) {
      continue;
    }
    const meal: ShareReceiveMeal = {
      date,
      slot,
      recipeId,
      portions,
      ...(isRecipeVariant(record.variant) && record.variant === 'anti_inflammatory'
        ? { variant: 'anti_inflammatory' as const }
        : {}),
    };
    out.push(meal);
  }
  return out;
}

function receiveMeta(entry: ShareReceiveEntry | undefined): {
  from?: string;
  kind?: ShareKind;
  recipes?: string[];
  meals?: ShareReceiveMeal[];
} {
  if (!entry) {
    return {};
  }
  const extra: {
    from?: string;
    kind?: ShareKind;
    recipes?: string[];
    meals?: ShareReceiveMeal[];
  } = {};
  if (entry.from) {
    extra.from = entry.from;
  }
  if (entry.kind) {
    extra.kind = entry.kind;
  }
  if (entry.recipes && entry.recipes.length > 0) {
    extra.recipes = entry.recipes.slice();
  }
  const meals = cloneMeals(entry.meals);
  if (meals) {
    extra.meals = meals;
  }
  return extra;
}

function cloneRx(entry: ShareReceiveEntry): ShareReceiveEntry {
  const lines = cloneLines(entry.lines);
  const base: ShareReceiveEntry = lines
    ? { sid: entry.sid, rev: entry.rev, lines }
    : { sid: entry.sid, rev: entry.rev };
  return { ...base, ...receiveMeta(entry) };
}

function normalizeRecipeIds(raw: unknown): string[] {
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

function readReceiveMeta(
  raw: Record<string, unknown>,
  now: Date = new Date(),
): {
  from?: string;
  kind?: ShareKind;
  recipes?: string[];
  meals?: ShareReceiveMeal[];
} {
  const extra: {
    from?: string;
    kind?: ShareKind;
    recipes?: string[];
    meals?: ShareReceiveMeal[];
  } = {};
  const from = cleanStoredName(own(raw, 'from'));
  if (from && !/javascript\s*:/i.test(from)) {
    extra.from = from;
  }
  const kind = own(raw, 'kind');
  if (isShareKind(kind)) {
    extra.kind = kind;
  }
  const recipes = normalizeRecipeIds(own(raw, 'recipes'));
  if (recipes.length > 0) {
    extra.recipes = recipes;
  }
  const meals = normalizeReceiveMeals(own(raw, 'meals'), now);
  if (
    meals.length > 0 &&
    (extra.kind === 'day' || extra.kind === 'week' || extra.kind === 'dates')
  ) {
    extra.meals = meals;
  }
  return extra;
}

export function isShareSid(value: unknown): value is string {
  return typeof value === 'string' && SID_RE.test(value) && isSafeRecordKey(value);
}

export function isShareRev(value: unknown): value is number {
  return isRev(value);
}

function readHistEntry(raw: unknown): ShareHistoryEntry | null {
  if (!isRecord(raw) || hasForbiddenOwnKey(raw)) {
    return null;
  }
  const sid = own(raw, 'sid');
  const rev = own(raw, 'rev');
  const kind = own(raw, 'kind');
  const tk = own(raw, 'tk');
  const at = own(raw, 'at');
  const hash = own(raw, 'h');
  const label = cleanStoredName(own(raw, 'label'));
  if (typeof sid !== 'string' || !SID_RE.test(sid) || !isSafeRecordKey(sid)) {
    return null;
  }
  if (!isRev(rev) || !isShareKind(kind)) {
    return null;
  }
  if (typeof tk !== 'string' || !TK_RE.test(tk) || !isSafeRecordKey(tk)) {
    return null;
  }
  if (!label) {
    return null;
  }
  if (!isAt(at)) {
    return null;
  }
  if (typeof hash !== 'string' || !HASH_RE.test(hash)) {
    return null;
  }
  return {
    sid,
    rev,
    kind,
    tk,
    label,
    at: Math.floor(at),
    h: hash,
    from: cleanStoredName(own(raw, 'from')),
  };
}

function readRxEntry(raw: unknown): ShareReceiveEntry | null {
  if (!isRecord(raw) || hasForbiddenOwnKey(raw)) {
    return null;
  }
  const sid = own(raw, 'sid');
  const rev = own(raw, 'rev');
  if (typeof sid !== 'string' || !SID_RE.test(sid) || !isSafeRecordKey(sid)) {
    return null;
  }
  if (!isRev(rev)) {
    return null;
  }
  const meta = readReceiveMeta(raw);
  const linesRaw = own(raw, 'lines');
  if (linesRaw === undefined) {
    return { sid, rev, ...meta };
  }
  const lines = normalizeReceiveLines(linesRaw);
  if (lines.length === 0) {
    return { sid, rev, ...meta };
  }
  return { sid, rev, lines, ...meta };
}

function decodeRaw(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    return raw;
  }
  if (raw.length > SHARE_JSON_MAX_CHARS) {
    return null;
  }
  return JSON.parse(raw);
}

/**
 * Drops broken records, strips names, and applies the prototype caps.
 * Never throws. A tampered value becomes an empty or partial store.
 */
export function sanitizeStore(raw: unknown): ShareHistoryStore {
  try {
    const decoded = decodeRaw(raw);
    if (!isRecord(decoded)) {
      return emptyShareHistory();
    }
    const from = cleanStoredName(own(decoded, 'from'));
    const labels: string[] = [];
    const labelsRaw = own(decoded, 'labels');
    if (Array.isArray(labelsRaw)) {
      const scan = labelsRaw.slice(0, SHARE_LABEL_SCAN);
      for (const item of scan) {
        const cleaned = cleanStoredName(item);
        if (!cleaned || labels.includes(cleaned)) {
          continue;
        }
        labels.push(cleaned);
        if (labels.length >= SHARE_HISTORY_MAX_LABELS) {
          break;
        }
      }
    }
    const hist: ShareHistoryEntry[] = [];
    const seenHist = new Set<string>();
    const histRaw = own(decoded, 'hist');
    if (Array.isArray(histRaw)) {
      const scan = histRaw.slice(0, SHARE_HISTORY_MAX_ENTRIES);
      for (const item of scan) {
        const entry = readHistEntry(item);
        if (!entry) {
          continue;
        }
        const key = `${entry.kind}\u0000${entry.tk}\u0000${entry.label}`;
        if (seenHist.has(key)) {
          continue;
        }
        seenHist.add(key);
        hist.push(entry);
      }
    }
    const rx: ShareReceiveEntry[] = [];
    const seenRx = new Set<string>();
    const rxRaw = own(decoded, 'rx');
    if (Array.isArray(rxRaw)) {
      const scan = rxRaw.slice(0, SHARE_HISTORY_MAX_RX);
      for (const item of scan) {
        const entry = readRxEntry(item);
        if (!entry || seenRx.has(entry.sid)) {
          continue;
        }
        seenRx.add(entry.sid);
        rx.push(entry);
      }
    }
    return { from, labels, hist, rx };
  } catch {
    return emptyShareHistory();
  }
}

function defaultRandomFill(bytes: Uint8Array): void {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi === undefined || typeof cryptoApi.getRandomValues !== 'function') {
    throw new Error('share.sid.unavailable');
  }
  const view = new Uint8Array(new ArrayBuffer(bytes.length));
  cryptoApi.getRandomValues(view);
  bytes.set(view);
}

/** `s` plus 10 random `a-z0-9` characters (within the 8–16 wire length). */
export function newShareSid(fill: ShareRandomFill = defaultRandomFill): string {
  const chars: string[] = ['s'];
  let rounds = 0;
  while (chars.length < SID_BODY_LENGTH + 1) {
    rounds += 1;
    if (rounds > 32) {
      throw new Error('share.sid.unavailable');
    }
    const bytes = new Uint8Array(16);
    fill(bytes);
    for (const byte of bytes) {
      if (byte >= UNBIASED_BYTE_LIMIT) {
        continue;
      }
      const char = SID_ALPHABET[byte % SID_ALPHABET.length];
      if (char === undefined) {
        continue;
      }
      chars.push(char);
      if (chars.length === SID_BODY_LENGTH + 1) {
        break;
      }
    }
  }
  return chars.join('');
}

function cloneStore(store: ShareHistoryStore): ShareHistoryStore {
  return {
    from: store.from,
    labels: store.labels.slice(),
    hist: store.hist.map(cloneEntry),
    rx: store.rx.map(cloneRx),
  };
}

/**
 * One history row per `(kind, tk, label)`. Re-sharing keeps `sid` and sets
 * `rev` to `min(prev + 1, 9999)`. Does not mutate `store` or `info`.
 * Returns `entry: null` when the label, target, hash, or timestamp cannot be stored.
 * A missing `from`, or one that sanitizes to empty, keeps the previous sender name.
 */
export function recordShare(
  store: unknown,
  info: unknown,
  fill?: ShareRandomFill,
): ShareRecordResult {
  const base = sanitizeStore(store);
  if (!isRecord(info) || hasForbiddenOwnKey(info)) {
    return { store: cloneStore(base), entry: null };
  }
  const kind = own(info, 'kind');
  const tk = own(info, 'tk');
  const label = cleanStoredName(own(info, 'label'));
  const suppliedFrom = cleanStoredName(own(info, 'from'));
  const from = suppliedFrom || base.from;
  const hash = own(info, 'h');
  const now = own(info, 'now');
  if (
    !label ||
    !isShareKind(kind) ||
    typeof tk !== 'string' ||
    !TK_RE.test(tk) ||
    !isSafeRecordKey(tk) ||
    typeof hash !== 'string' ||
    !HASH_RE.test(hash) ||
    !isAt(now)
  ) {
    return { store: cloneStore(base), entry: null };
  }
  const prev = base.hist.find(
    (entry) => entry.kind === kind && entry.tk === tk && entry.label === label,
  );
  const entry: ShareHistoryEntry = {
    sid: prev ? prev.sid : newShareSid(fill),
    rev: prev ? Math.min(prev.rev + 1, SHARE_REV_MAX) : 1,
    kind,
    tk,
    label,
    at: Math.floor(now),
    h: hash,
    from,
  };
  const hist = [
    entry,
    ...base.hist.filter((item) => item !== prev).map(cloneEntry),
  ].slice(0, SHARE_HISTORY_MAX_ENTRIES);
  const labels = [label, ...base.labels.filter((item) => item !== label)].slice(
    0,
    SHARE_HISTORY_MAX_LABELS,
  );
  return {
    store: {
      from,
      labels,
      hist,
      rx: base.rx.map(cloneRx),
    },
    entry: cloneEntry(entry),
  };
}

export function entryStatus(
  entry: ShareHistoryEntry | null | undefined,
  currentHash: unknown,
): ShareEntryStatus {
  if (!entry || typeof currentHash !== 'string') {
    return 'changed';
  }
  return entry.h === currentHash ? 'same' : 'changed';
}

export function shareHistoryFor(
  store: unknown,
  kind: unknown,
  tk: unknown,
): ShareHistoryEntry[] {
  const safe = sanitizeStore(store);
  if (!isShareKind(kind) || typeof tk !== 'string') {
    return [];
  }
  return safe.hist
    .filter((entry) => entry.kind === kind && entry.tk === tk)
    .map(cloneEntry)
    .sort((left, right) => right.at - left.at);
}

export function findShareEntry(
  store: unknown,
  kind: unknown,
  tk: unknown,
  label: unknown,
): ShareHistoryEntry | null {
  const cleaned = cleanStoredName(label);
  if (!cleaned || !isShareKind(kind) || typeof tk !== 'string') {
    return null;
  }
  const safe = sanitizeStore(store);
  const hit = safe.hist.find(
    (entry) => entry.kind === kind && entry.tk === tk && entry.label === cleaned,
  );
  return hit ? cloneEntry(hit) : null;
}

export function rxKnown(store: unknown, sid: unknown): number {
  if (typeof sid !== 'string' || !SID_RE.test(sid)) {
    return 0;
  }
  const safe = sanitizeStore(store);
  const hit = safe.rx.find((entry) => entry.sid === sid);
  return hit ? hit.rev : 0;
}

/**
 * Replace-by-sid receive log. Written by the receive UI on confirm, not on view.
 * `lines` omitted keeps the previous call shape (`{ sid, rev }` only) and drops
 * any stored sender meta. An array replaces the stored contribution for this sid.
 * `meta` omitted on a lines write keeps the previous sender name, kind, recipe ids, and meals.
 * A meta object replaces those fields (unknown values are dropped).
 */
export function rxRecord(
  store: unknown,
  sid: unknown,
  rev: unknown,
  lines?: unknown,
  meta?: unknown,
): ShareHistoryStore {
  const base = sanitizeStore(store);
  if (!isShareSid(sid) || !isRev(rev)) {
    return cloneStore(base);
  }
  const normalized = lines === undefined ? undefined : normalizeReceiveLines(lines);
  const previous = base.rx.find((item) => item.sid === sid);
  const entry: ShareReceiveEntry =
    normalized && normalized.length > 0
      ? { sid, rev, lines: normalized }
      : { sid, rev };
  const extra =
    lines === undefined
      ? {}
      : meta === undefined
        ? receiveMeta(previous)
        : readReceiveMeta(isRecord(meta) ? meta : {});
  const stored: ShareReceiveEntry = { ...entry, ...extra };
  const rx = [stored, ...base.rx.filter((item) => item.sid !== sid).map(cloneRx)].slice(
    0,
    SHARE_HISTORY_MAX_RX,
  );
  return {
    from: base.from,
    labels: base.labels.slice(),
    hist: base.hist.map(cloneEntry),
    rx,
  };
}
