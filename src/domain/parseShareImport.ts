/**
 * Share-link codec for `#/geteilt#import=` (E15a).
 * Pure domain: JSON (UTF-8) then base64url, no compression, ids and portions only.
 * Wire values are allow-listed. Errors are fixed codes and never echo input.
 * `shareContentHash` is a non-cryptographic change marker, not authentication.
 */

import { isRecipeVariant } from './antiInflammatory.ts';
import {
  FOOD_ID_RE,
  RECIPE_ID_RE,
  hasForbiddenOwnKey,
  isSafeRecordKey,
} from './schemas.ts';
import type {
  Meal,
  RecipeVariant,
  Result,
  ShareContentItem,
  ShareContentSpec,
  ShareDatesContentSpec,
  ShareDatesPayload,
  ShareDayContentSpec,
  ShareDayItem,
  ShareDayPayload,
  ShareEncoded,
  ShareImportError,
  ShareKind,
  ShareListContentSpec,
  ShareListItem,
  ShareListPayload,
  SharePayload,
  ShareRecipeContentSpec,
  ShareRecipePayload,
  ShareResolveResult,
  ShareResolvedMeal,
  ShareWeekContentSpec,
  ShareWeekItem,
  ShareWeekPayload,
} from './types.ts';

export const SHARE_IMPORT_ROUTE = '#/geteilt#import=';
export const SHARE_MAX_BASE64_LENGTH = 4000;
export const SHARE_MAX_JSON_LENGTH = 3000;
export const SHARE_MAX_NAME_LENGTH = 40;

const SHARE_MAX_RECIPE_ID_LENGTH = 40;
const SHARE_REV_MIN = 1;
const SHARE_REV_MAX = 9999;
const SHARE_PORTIONS_MIN = 1;
const SHARE_PORTIONS_MAX = 8;
const SHARE_DAY_COUNT_MIN = 2;
const SHARE_DAY_COUNT_MAX = 7;
const SHARE_MAX_DATES = 12;
const SHARE_YEAR_MIN = 2000;
const SHARE_YEAR_MAX = 2100;
const SHARE_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const satisfies readonly Meal[];

const SHARE_PAYLOAD_RE = /^[A-Za-z0-9_-]+$/;
const SHARE_SID_RE = /^s[a-z0-9]{8,16}$/;
const SHARE_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Exact display-name values that must not be stored or parsed as `from`. */
const RESERVED_SHARE_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

// HTML-significant characters except apostrophe (U+0027), ASCII controls,
// C1 controls (U+0080–U+009F), Arabic letter mark (U+061C), line and paragraph
// separators (U+2028, U+2029), bidi controls, and zero-width / BOM.
// Apostrophes and letters with diacritics stay so a name such as O'Brien
// round-trips (E15f). Shopping-list QR names still use UNSAFE_QR_NAME_RE.
// eslint-disable-next-line no-control-regex
const UNSAFE_SHARE_NAME_RE = /[<>&"\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060\u2066-\u2069\uFEFF]/;

const SLOT_INDEX: Record<Meal, number> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2,
  snack: 3,
};

const RECIPE_KEYS = new Set(['v', 'kind', 'sid', 'rev', 'from', 'r', 'p', 'variant']);
const DAY_KEYS = new Set(['v', 'kind', 'sid', 'rev', 'from', 'date', 'items']);
const WEEK_KEYS = new Set(['v', 'kind', 'sid', 'rev', 'from', 'start', 'days', 'items']);
const DAY_ITEM_KEYS = new Set(['s', 'r', 'p', 'variant']);
const WEEK_ITEM_KEYS = new Set(['i', 's', 'r', 'p', 'variant']);
const LIST_KEYS = new Set(['v', 'kind', 'sid', 'rev', 'from', 'items']);
const LIST_ITEM_KEYS = new Set(['i', 'a', 'u']);
const DATES_KEYS = new Set(['v', 'kind', 'sid', 'rev', 'from', 'dates', 'items']);
const LIST_UNITS = new Set(['g', 'ml', 'pc']);
const SHARE_MAX_LIST = 40;
const SHARE_MAX_FOOD_ID_LENGTH = 30;
const SHARE_LIST_AMOUNT_MAX = 100_000;

/**
 * Tighter wire caps only. A value above the module maximum, or a non-finite
 * value, is ignored so a caller cannot raise or disable the caps.
 */
export interface ShareCapOverrides {
  readonly maxBase64Length?: number;
  readonly maxJsonLength?: number;
}

interface Envelope {
  readonly sid: string;
  readonly rev: number;
  readonly from?: string;
}

interface MealCore {
  readonly s: Meal;
  readonly r: string;
  readonly p: number;
  readonly variant?: RecipeVariant;
}

function fail<T>(error: ShareImportError): Result<T, ShareImportError> {
  return { ok: false, error };
}

function ok<T>(value: T): Result<T, ShareImportError> {
  return { ok: true, value };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

function isShareSlot(value: unknown): value is Meal {
  return (
    value === 'breakfast' ||
    value === 'lunch' ||
    value === 'dinner' ||
    value === 'snack'
  );
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function hasOnlyAllowedKeys(value: object, allowed: ReadonlySet<string>): boolean {
  for (const key of Object.getOwnPropertyNames(value)) {
    if (!allowed.has(key)) {
      return false;
    }
  }
  return true;
}

function capLimit(requested: number | undefined, maximum: number): number {
  if (typeof requested !== 'number' || !Number.isFinite(requested) || requested < 0) {
    return maximum;
  }
  if (requested > maximum) {
    return maximum;
  }
  return requested;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function formatUtcIso(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Calendar date `YYYY-MM-DD` in 2000..2100, UTC, including leap days. */
export function isShareIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  if (!SHARE_ISO_DATE_RE.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  if (year < SHARE_YEAR_MIN || year > SHARE_YEAR_MAX) {
    return false;
  }
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return formatUtcIso(new Date(Date.UTC(year, month - 1, day))) === value;
}

/** Add whole UTC calendar days to a share ISO date. */
export function addShareDays(iso: string, delta: number): string {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  return formatUtcIso(new Date(Date.UTC(year, month - 1, day + delta)));
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function isSafeShareName(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  if (codePointLength(value) > SHARE_MAX_NAME_LENGTH) {
    return false;
  }
  // parse accepts a name only when cleanShareName would keep it unchanged.
  return cleanShareName(value) === value;
}

function clampNameLength(maxLength: number): number {
  if (!Number.isInteger(maxLength) || maxLength < 1) {
    return SHARE_MAX_NAME_LENGTH;
  }
  if (maxLength > SHARE_MAX_NAME_LENGTH) {
    return SHARE_MAX_NAME_LENGTH;
  }
  return maxLength;
}

/**
 * Sender-side display-name cleaner. Replaces unsafe characters with spaces.
 * Names are NFC-normalized. An exact `__proto__`, `constructor`, or `prototype`
 * result is dropped. `parseShareImport` does not accept names that still need cleaning.
 */
export function cleanShareName(raw: unknown, maxLength = SHARE_MAX_NAME_LENGTH): string {
  const source =
    raw === undefined || raw === null ? '' : String(raw).normalize('NFC');
  const stripped = source.replace(new RegExp(UNSAFE_SHARE_NAME_RE.source, 'g'), ' ');
  const collapsed = stripped.replace(/\s+/g, ' ').trim();
  const sliced = Array.from(collapsed).slice(0, clampNameLength(maxLength)).join('');
  if (RESERVED_SHARE_NAMES.has(sliced)) {
    return '';
  }
  return sliced;
}

function readSharePayload(fragment: string): string | null {
  if (!fragment.startsWith(SHARE_IMPORT_ROUTE)) {
    return null;
  }
  const payload = fragment.slice(SHARE_IMPORT_ROUTE.length);
  if (payload.length === 0) {
    return null;
  }
  if (!SHARE_PAYLOAD_RE.test(payload)) {
    return null;
  }
  return payload;
}

function decodeBase64UrlToUtf8(input: string): string {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function encodeUtf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function readRecipeId(value: unknown): Result<string, ShareImportError> {
  if (typeof value !== 'string' || value.length > SHARE_MAX_RECIPE_ID_LENGTH) {
    return fail('id');
  }
  if (!isSafeRecordKey(value) || !RECIPE_ID_RE.test(value)) {
    return fail('id');
  }
  return ok(value);
}

function readFoodId(value: unknown): Result<string, ShareImportError> {
  if (typeof value !== 'string' || value.length > SHARE_MAX_FOOD_ID_LENGTH) {
    return fail('id');
  }
  if (!isSafeRecordKey(value) || !FOOD_ID_RE.test(value)) {
    return fail('id');
  }
  return ok(value);
}

function isListAmount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= SHARE_LIST_AMOUNT_MAX &&
    Math.round(value * 10) === value * 10
  );
}

function readSid(value: unknown): Result<string, ShareImportError> {
  if (typeof value !== 'string' || !SHARE_SID_RE.test(value)) {
    return fail('id');
  }
  return ok(value);
}

function readFrom(record: Record<string, unknown>): Result<string | undefined, ShareImportError> {
  if (!Object.hasOwn(record, 'from')) {
    return ok(undefined);
  }
  if (!isSafeShareName(record.from)) {
    return fail('name');
  }
  return ok(record.from);
}

function readEnvelope(record: Record<string, unknown>): Result<Envelope, ShareImportError> {
  if (!Object.hasOwn(record, 'sid')) {
    return fail('id');
  }
  const sid = readSid(record.sid);
  if (!sid.ok) {
    return sid;
  }
  if (!Object.hasOwn(record, 'rev')) {
    return fail('schema');
  }
  const rev: unknown = record.rev;
  if (!isIntInRange(rev, SHARE_REV_MIN, SHARE_REV_MAX)) {
    return fail('schema');
  }
  const from = readFrom(record);
  if (!from.ok) {
    return from;
  }
  if (from.value === undefined) {
    return ok({ sid: sid.value, rev });
  }
  return ok({ sid: sid.value, rev, from: from.value });
}

function readVariant(
  record: Record<string, unknown>,
): Result<RecipeVariant | undefined, ShareImportError> {
  if (!Object.hasOwn(record, 'variant')) {
    return ok(undefined);
  }
  if (!isRecipeVariant(record.variant)) {
    return fail('schema');
  }
  return ok(record.variant);
}

function readMealCore(record: Record<string, unknown>): Result<MealCore, ShareImportError> {
  if (!Object.hasOwn(record, 's')) {
    return fail('schema');
  }
  const slot: unknown = record.s;
  if (!isShareSlot(slot)) {
    return fail('schema');
  }
  if (!Object.hasOwn(record, 'r')) {
    return fail('id');
  }
  const recipeId = readRecipeId(record.r);
  if (!recipeId.ok) {
    return recipeId;
  }
  if (!Object.hasOwn(record, 'p')) {
    return fail('schema');
  }
  const portions: unknown = record.p;
  if (!isIntInRange(portions, SHARE_PORTIONS_MIN, SHARE_PORTIONS_MAX)) {
    return fail('schema');
  }
  const variant = readVariant(record);
  if (!variant.ok) {
    return variant;
  }
  return ok({
    s: slot,
    r: recipeId.value,
    p: portions,
    ...(variant.value !== undefined ? { variant: variant.value } : {}),
  });
}

function readDayMeal(value: unknown): Result<ShareDayItem, ShareImportError> {
  if (!isRecord(value)) {
    return fail('schema');
  }
  if (!hasOnlyAllowedKeys(value, DAY_ITEM_KEYS)) {
    return fail('schema');
  }
  const core = readMealCore(value);
  if (!core.ok) {
    return core;
  }
  return ok({
    s: core.value.s,
    r: core.value.r,
    p: core.value.p,
    ...(core.value.variant !== undefined ? { variant: core.value.variant } : {}),
  });
}

function readWeekMeal(
  value: unknown,
  dayCount: number,
): Result<ShareWeekItem, ShareImportError> {
  if (!isRecord(value)) {
    return fail('schema');
  }
  if (!hasOnlyAllowedKeys(value, WEEK_ITEM_KEYS)) {
    return fail('schema');
  }
  const core = readMealCore(value);
  if (!core.ok) {
    return core;
  }
  if (!Object.hasOwn(value, 'i')) {
    return fail('schema');
  }
  const index: unknown = value.i;
  if (!isIntInRange(index, 0, dayCount - 1)) {
    return fail('schema');
  }
  return ok({
    i: index,
    s: core.value.s,
    r: core.value.r,
    p: core.value.p,
    ...(core.value.variant !== undefined ? { variant: core.value.variant } : {}),
  });
}

function readItemList<T>(
  rawItems: readonly unknown[],
  readOne: (raw: unknown) => Result<T, ShareImportError>,
  keyOf: (item: T) => string,
): Result<readonly T[], ShareImportError> {
  const seen = new Set<string>();
  const items: T[] = [];
  for (const raw of rawItems) {
    const read = readOne(raw);
    if (!read.ok) {
      return read;
    }
    const key = keyOf(read.value);
    if (seen.has(key)) {
      return fail('schema');
    }
    seen.add(key);
    items.push(read.value);
  }
  return ok(items);
}

function envelopeFields(envelope: Envelope): {
  v: 1;
  sid: string;
  rev: number;
  from?: string;
} {
  if (envelope.from === undefined) {
    return { v: 1, sid: envelope.sid, rev: envelope.rev };
  }
  return { v: 1, sid: envelope.sid, rev: envelope.rev, from: envelope.from };
}

function readRecipe(record: Record<string, unknown>): Result<ShareRecipePayload, ShareImportError> {
  if (!hasOnlyAllowedKeys(record, RECIPE_KEYS)) {
    return fail('schema');
  }
  const envelope = readEnvelope(record);
  if (!envelope.ok) {
    return envelope;
  }
  if (!Object.hasOwn(record, 'r')) {
    return fail('id');
  }
  const recipeId = readRecipeId(record.r);
  if (!recipeId.ok) {
    return recipeId;
  }
  if (!Object.hasOwn(record, 'p')) {
    return fail('schema');
  }
  const portions: unknown = record.p;
  if (!isIntInRange(portions, SHARE_PORTIONS_MIN, SHARE_PORTIONS_MAX)) {
    return fail('schema');
  }
  const variant = readVariant(record);
  if (!variant.ok) {
    return variant;
  }
  const payload: ShareRecipePayload = {
    ...envelopeFields(envelope.value),
    kind: 'recipe',
    r: recipeId.value,
    p: portions,
    ...(variant.value !== undefined ? { variant: variant.value } : {}),
  };
  return ok(payload);
}

function readDay(record: Record<string, unknown>): Result<ShareDayPayload, ShareImportError> {
  if (!hasOnlyAllowedKeys(record, DAY_KEYS)) {
    return fail('schema');
  }
  const envelope = readEnvelope(record);
  if (!envelope.ok) {
    return envelope;
  }
  if (!Object.hasOwn(record, 'date')) {
    return fail('schema');
  }
  const date: unknown = record.date;
  if (!isShareIsoDate(date)) {
    return fail('schema');
  }
  if (!Object.hasOwn(record, 'items')) {
    return fail('schema');
  }
  const rawItems: unknown = record.items;
  if (!Array.isArray(rawItems)) {
    return fail('schema');
  }
  if (rawItems.length < 1 || rawItems.length > SHARE_SLOTS.length) {
    return fail('count');
  }
  const items = readItemList(rawItems, readDayMeal, (item) => item.s);
  if (!items.ok) {
    return items;
  }
  const payload: ShareDayPayload = {
    ...envelopeFields(envelope.value),
    kind: 'day',
    date,
    items: items.value,
  };
  return ok(payload);
}

function readListItem(value: unknown): Result<ShareListItem, ShareImportError> {
  if (!isRecord(value)) {
    return fail('schema');
  }
  if (!hasOnlyAllowedKeys(value, LIST_ITEM_KEYS)) {
    return fail('schema');
  }
  if (!Object.hasOwn(value, 'i')) {
    return fail('id');
  }
  const foodId = readFoodId(value.i);
  if (!foodId.ok) {
    return foodId;
  }
  if (!Object.hasOwn(value, 'u') || typeof value.u !== 'string' || !LIST_UNITS.has(value.u)) {
    return fail('schema');
  }
  if (!Object.hasOwn(value, 'a') || !isListAmount(value.a)) {
    return fail('schema');
  }
  return ok({ i: foodId.value, a: value.a, u: value.u as ShareListItem['u'] });
}

function readList(record: Record<string, unknown>): Result<ShareListPayload, ShareImportError> {
  if (!hasOnlyAllowedKeys(record, LIST_KEYS)) {
    return fail('schema');
  }
  const envelope = readEnvelope(record);
  if (!envelope.ok) {
    return envelope;
  }
  if (!Object.hasOwn(record, 'items')) {
    return fail('schema');
  }
  const rawItems: unknown = record.items;
  if (!Array.isArray(rawItems)) {
    return fail('schema');
  }
  if (rawItems.length < 1 || rawItems.length > SHARE_MAX_LIST) {
    return fail('count');
  }
  const items = readItemList(rawItems, readListItem, (item) => `${item.i}|${item.u}`);
  if (!items.ok) {
    return items;
  }
  const payload: ShareListPayload = {
    ...envelopeFields(envelope.value),
    kind: 'list',
    items: items.value,
  };
  return ok(payload);
}

function readDates(record: Record<string, unknown>): Result<ShareDatesPayload, ShareImportError> {
  if (!hasOnlyAllowedKeys(record, DATES_KEYS)) {
    return fail('schema');
  }
  const envelope = readEnvelope(record);
  if (!envelope.ok) {
    return envelope;
  }
  if (!Object.hasOwn(record, 'dates')) {
    return fail('schema');
  }
  const rawDates: unknown = record.dates;
  if (!Array.isArray(rawDates)) {
    return fail('schema');
  }
  if (rawDates.length < 1 || rawDates.length > SHARE_MAX_DATES) {
    return fail('count');
  }
  const dates: string[] = [];
  const seenDate = new Set<string>();
  for (let index = 0; index < rawDates.length; index += 1) {
    const date: unknown = rawDates[index];
    if (!isShareIsoDate(date) || seenDate.has(date)) {
      return fail('schema');
    }
    if (index > 0 && date <= (dates[index - 1] ?? '')) {
      return fail('schema');
    }
    seenDate.add(date);
    dates.push(date);
  }
  if (!Object.hasOwn(record, 'items')) {
    return fail('schema');
  }
  const rawItems: unknown = record.items;
  if (!Array.isArray(rawItems)) {
    return fail('schema');
  }
  const maxItems = dates.length * SHARE_SLOTS.length;
  if (rawItems.length < 1 || rawItems.length > maxItems) {
    return fail('count');
  }
  const items = readItemList(
    rawItems,
    (raw) => readWeekMeal(raw, dates.length),
    (item) => `${item.i}:${item.s}`,
  );
  if (!items.ok) {
    return items;
  }
  const used = new Set(items.value.map((item) => item.i));
  for (let index = 0; index < dates.length; index += 1) {
    if (!used.has(index)) {
      return fail('schema');
    }
  }
  const payload: ShareDatesPayload = {
    ...envelopeFields(envelope.value),
    kind: 'dates',
    dates,
    items: items.value,
  };
  return ok(payload);
}

function readWeek(record: Record<string, unknown>): Result<ShareWeekPayload, ShareImportError> {
  if (!hasOnlyAllowedKeys(record, WEEK_KEYS)) {
    return fail('schema');
  }
  const envelope = readEnvelope(record);
  if (!envelope.ok) {
    return envelope;
  }
  if (!Object.hasOwn(record, 'start')) {
    return fail('schema');
  }
  const start: unknown = record.start;
  if (!isShareIsoDate(start)) {
    return fail('schema');
  }
  if (!Object.hasOwn(record, 'days')) {
    return fail('schema');
  }
  const days: unknown = record.days;
  if (!isIntInRange(days, SHARE_DAY_COUNT_MIN, SHARE_DAY_COUNT_MAX)) {
    return fail('schema');
  }
  if (!Object.hasOwn(record, 'items')) {
    return fail('schema');
  }
  const rawItems: unknown = record.items;
  if (!Array.isArray(rawItems)) {
    return fail('schema');
  }
  const maxItems = days * SHARE_SLOTS.length;
  if (rawItems.length < 1 || rawItems.length > maxItems) {
    return fail('count');
  }
  const items = readItemList(rawItems, (raw) => readWeekMeal(raw, days), (item) => `${item.i}:${item.s}`);
  if (!items.ok) {
    return items;
  }
  const payload: ShareWeekPayload = {
    ...envelopeFields(envelope.value),
    kind: 'week',
    start,
    days,
    items: items.value,
  };
  return ok(payload);
}

function validateSharePayload(payload: unknown): Result<SharePayload, ShareImportError> {
  if (!isRecord(payload)) {
    return fail('schema');
  }
  if (hasForbiddenOwnKey(payload)) {
    return fail('schema');
  }
  if (!Object.hasOwn(payload, 'v') || payload.v !== 1) {
    return fail('schema');
  }
  if (!Object.hasOwn(payload, 'kind') || !isShareKind(payload.kind)) {
    return fail('schema');
  }
  if (payload.kind === 'recipe') {
    return readRecipe(payload);
  }
  if (payload.kind === 'day') {
    return readDay(payload);
  }
  if (payload.kind === 'list') {
    return readList(payload);
  }
  if (payload.kind === 'dates') {
    return readDates(payload);
  }
  return readWeek(payload);
}

function compareIndexThenSlot(
  leftIndex: number,
  leftSlot: Meal,
  rightIndex: number,
  rightSlot: Meal,
): number {
  if (leftIndex !== rightIndex) {
    return leftIndex - rightIndex;
  }
  return SLOT_INDEX[leftSlot] - SLOT_INDEX[rightSlot];
}

function hashRows(
  items: readonly ShareContentItem[],
): Array<[number, Meal, string, number] | [number, Meal, string, number, 'anti_inflammatory']> {
  const rows = items.map((item) => {
    const index = item.i === undefined ? 0 : item.i;
    if (item.variant === 'anti_inflammatory') {
      return [index, item.s, item.r, item.p, 'anti_inflammatory'] as [
        number,
        Meal,
        string,
        number,
        'anti_inflammatory',
      ];
    }
    return [index, item.s, item.r, item.p] as [number, Meal, string, number];
  });
  rows.sort((left, right) => compareIndexThenSlot(left[0], left[1], right[0], right[1]));
  return rows;
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function stripOriginalVariantForWire(payload: SharePayload): SharePayload {
  if (payload.kind === 'recipe') {
    if (payload.variant === 'anti_inflammatory') {
      return payload;
    }
    return payload.from !== undefined
      ? {
          v: payload.v,
          sid: payload.sid,
          rev: payload.rev,
          from: payload.from,
          kind: 'recipe',
          r: payload.r,
          p: payload.p,
        }
      : {
          v: payload.v,
          sid: payload.sid,
          rev: payload.rev,
          kind: 'recipe',
          r: payload.r,
          p: payload.p,
        };
  }
  if (payload.kind === 'day') {
    return {
      ...payload,
      items: payload.items.map((item) => {
        if (item.variant === 'anti_inflammatory') {
          return item;
        }
        return { s: item.s, r: item.r, p: item.p };
      }),
    };
  }
  if (payload.kind === 'list') {
    return payload;
  }
  return {
    ...payload,
    items: payload.items.map((item) => {
      if (item.variant === 'anti_inflammatory') {
        return item;
      }
      return { i: item.i, s: item.s, r: item.r, p: item.p };
    }),
  };
}

/**
 * Encode a recipe, day, week, dates, or list share. Refuses invalid payloads and oversized
 * wire text. Never truncates. Emits `variant` only for `'anti_inflammatory'` (L2).
 */
export function encodeShareImport(
  payload: unknown,
  caps?: ShareCapOverrides,
): Result<ShareEncoded, ShareImportError> {
  const validated = validateSharePayload(payload);
  if (!validated.ok) {
    return validated;
  }
  const maxJson = capLimit(caps?.maxJsonLength, SHARE_MAX_JSON_LENGTH);
  const maxBase64 = capLimit(caps?.maxBase64Length, SHARE_MAX_BASE64_LENGTH);
  const json = JSON.stringify(stripOriginalVariantForWire(validated.value));
  if (json.length > maxJson) {
    return fail('size');
  }
  const base64 = encodeUtf8ToBase64Url(json);
  if (base64.length > maxBase64) {
    return fail('size');
  }
  return ok({
    fragment: `${SHARE_IMPORT_ROUTE}${base64}`,
    jsonLength: json.length,
    base64Length: base64.length,
  });
}

/**
 * Parse `#/geteilt#import=<base64url>`. Base64 length is checked before `atob`.
 * JSON length is checked before `JSON.parse`. Does not accept `#/einkauf#import=`.
 */
export function parseShareImport(
  fragment: unknown,
  caps?: ShareCapOverrides,
): Result<SharePayload, ShareImportError> {
  const text = typeof fragment === 'string' ? fragment : '';
  const base64 = readSharePayload(text);
  if (base64 === null) {
    return fail('format');
  }
  const maxBase64 = capLimit(caps?.maxBase64Length, SHARE_MAX_BASE64_LENGTH);
  if (base64.length > maxBase64) {
    return fail('size');
  }
  let jsonText: string;
  try {
    jsonText = decodeBase64UrlToUtf8(base64);
  } catch {
    return fail('parse');
  }
  const maxJson = capLimit(caps?.maxJsonLength, SHARE_MAX_JSON_LENGTH);
  if (jsonText.length > maxJson) {
    return fail('size');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return fail('parse');
  }
  return validateSharePayload(parsed);
}

/**
 * Flatten a validated payload. Unknown recipe ids are counted in `skipped`
 * and left out of `meals`. A recipe share is one meal on slot `dinner` with no date.
 * Missing `variant` (legacy shares) or `'original'` resolves as original (omitted).
 */
export function resolveShareImport(
  payload: SharePayload,
  isKnownRecipe: (recipeId: string) => boolean,
): ShareResolveResult {
  const meals: ShareResolvedMeal[] = [];
  let skipped = 0;
  const push = (
    date: string | null,
    day: number,
    slot: Meal,
    recipeId: string,
    portions: number,
    variant: RecipeVariant | undefined,
  ): void => {
    if (isKnownRecipe(recipeId)) {
      meals.push({
        date,
        day,
        s: slot,
        r: recipeId,
        p: portions,
        ...(variant === 'anti_inflammatory' ? { variant: 'anti_inflammatory' as const } : {}),
      });
    } else {
      skipped += 1;
    }
  };
  if (payload.kind === 'recipe') {
    push(null, 0, 'dinner', payload.r, payload.p, payload.variant);
  } else if (payload.kind === 'day') {
    for (const item of payload.items) {
      push(payload.date, 0, item.s, item.r, item.p, item.variant);
    }
  } else if (payload.kind === 'week') {
    for (const item of payload.items) {
      push(addShareDays(payload.start, item.i), item.i, item.s, item.r, item.p, item.variant);
    }
  } else if (payload.kind === 'dates') {
    for (const item of payload.items) {
      const date = payload.dates[item.i];
      if (date) {
        push(date, item.i, item.s, item.r, item.p, item.variant);
      }
    }
  }
  meals.sort((left, right) => compareIndexThenSlot(left.day, left.s, right.day, right.s));
  return { meals, skipped };
}

/** Recipe id, ISO date, `start+days` (for example `2026-11-30+5`), `dates`, or `list`. */
export function shareTargetKey(kind: ShareKind, spec: ShareContentSpec): string {
  if (kind === 'recipe') {
    return (spec as ShareRecipeContentSpec).r;
  }
  if (kind === 'day') {
    return (spec as ShareDayContentSpec).date;
  }
  if (kind === 'list') {
    return 'list';
  }
  if (kind === 'dates') {
    return 'dates';
  }
  const week = spec as ShareWeekContentSpec;
  return `${week.start}+${week.days}`;
}

/**
 * FNV-1a snapshot of the shared meals. Sender name and label are not included.
 * Not a security feature.
 */
export function shareContentHash(kind: ShareKind, spec: ShareContentSpec): string {
  if (kind === 'recipe') {
    const recipe = spec as ShareRecipeContentSpec;
    return fnv1a(
      `${kind}${JSON.stringify(
        recipe.variant === 'anti_inflammatory'
          ? { r: recipe.r, p: recipe.p, variant: 'anti_inflammatory' }
          : { r: recipe.r, p: recipe.p },
      )}`,
    );
  }
  if (kind === 'day') {
    const day = spec as ShareDayContentSpec;
    return fnv1a(`${kind}${JSON.stringify({ t: day.date, it: hashRows(day.items) })}`);
  }
  if (kind === 'list') {
    const list = spec as ShareListContentSpec;
    const rows = list.items
      .map((item) => [item.i, item.a, item.u] as [string, number, string])
      .sort((left, right) => {
        if (left[0] !== right[0]) {
          return left[0] < right[0] ? -1 : 1;
        }
        if (left[2] !== right[2]) {
          return left[2] < right[2] ? -1 : 1;
        }
        return left[1] - right[1];
      });
    return fnv1a(`${kind}${JSON.stringify(rows)}`);
  }
  if (kind === 'dates') {
    const dates = spec as ShareDatesContentSpec;
    return fnv1a(
      `${kind}${JSON.stringify({ dates: dates.dates.slice(), it: hashRows(dates.items) })}`,
    );
  }
  const week = spec as ShareWeekContentSpec;
  return fnv1a(
    `${kind}${JSON.stringify({ t: `${week.start}+${week.days}`, it: hashRows(week.items) })}`,
  );
}
