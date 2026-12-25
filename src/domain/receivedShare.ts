/**
 * Device-only received shares (issue #128).
 * A link is stored as soon as it validates. Nothing here writes the meal plan
 * or the shopping list. Take-over is a separate confirm.
 *
 * Every load re-parses the stored token with `parseShareImport`. Broken rows
 * are dropped. The list is capped at 30, newest first.
 *
 * `dates` shares use the same store and `screenForReceivedKind` as day and
 * week shares. Dropping one day rewrites the remaining date list.
 * The sender-filter chips (#129) and the landing banner (#130) read
 * `SenderFilterIntent`. This module does not render them.
 * Sender names stay unverified text.
 */

import {
  SHARE_IMPORT_ROUTE,
  SHARE_MAX_BASE64_LENGTH,
  addShareDays,
  encodeShareImport,
  parseShareImport,
  resolveShareImport,
} from './parseShareImport.ts';
import { hasForbiddenOwnKey } from './schemas.ts';
import { isShareSid } from './shareHistory.ts';
import type { SharePayload } from './types.ts';

export const RECEIVED_MAX = 30;
/** Same upper bound as the prototype received store (year 2100 in ms). */
export const RECEIVED_AT_MAX = 4_102_444_800_000;

const TOKEN_RE = /^[A-Za-z0-9_-]+$/;

export type ReceivedScreen = 'rezepte' | 'plan' | 'einkauf';

export type ReceivedUpsertStatus = 'new' | 'updated' | 'same' | 'older';

/**
 * Where a received share opens. Only the sender filter is requested;
 * meal and property filters stay off until #129 draws them.
 */
export interface SenderFilterIntent {
  readonly screen: ReceivedScreen;
  readonly sid: string;
  /** Unverified display name. Empty when the link has none. */
  readonly from: string;
  readonly senderOnly: true;
}

export interface ReceivedEntry {
  readonly sid: string;
  readonly at: number;
  readonly token: string;
  readonly value: SharePayload;
}

export interface ReceivedDocument {
  readonly entries: readonly ReceivedEntry[];
  readonly landingSid: string | null;
}

export type ReceivedAcceptResult =
  | {
      readonly ok: true;
      readonly document: ReceivedDocument;
      readonly status: ReceivedUpsertStatus;
    }
  | { readonly ok: false };

export function emptyReceivedDocument(): ReceivedDocument {
  return { entries: [], landingSid: null };
}

/**
 * Recipe → Recipes, day / week / dates → Plan, list → Shopping list.
 * Unknown kinds return null and are not stored.
 */
export function screenForReceivedKind(kind: string): ReceivedScreen | null {
  if (kind === 'recipe') {
    return 'rezepte';
  }
  if (kind === 'day' || kind === 'week' || kind === 'dates') {
    return 'plan';
  }
  if (kind === 'list') {
    return 'einkauf';
  }
  return null;
}

/** Catalog check used before a link is stored. Unknown meals are not kept. */
export function receivedPayloadUsable(
  payload: SharePayload,
  isKnownRecipe: (recipeId: string) => boolean,
  isKnownFood: (foodId: string) => boolean = () => false,
): boolean {
  if (payload.kind === 'recipe') {
    return isKnownRecipe(payload.r);
  }
  if (payload.kind === 'list') {
    return payload.items.some((item) => isKnownFood(item.i));
  }
  return resolveShareImport(payload, isKnownRecipe).meals.length > 0;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Own keys only. Nested rows are checked one by one so one bad row does not wipe the rest. */
function hasForbiddenTopKey(value: object): boolean {
  return Object.getOwnPropertyNames(value).some((key) => FORBIDDEN_KEYS.has(key));
}

function own(value: object, key: string): unknown {
  if (!Object.hasOwn(value, key)) {
    return undefined;
  }
  return (value as Record<string, unknown>)[key];
}

function isAt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= RECEIVED_AT_MAX
  );
}

function readToken(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > SHARE_MAX_BASE64_LENGTH) {
    return null;
  }
  if (!TOKEN_RE.test(value)) {
    return null;
  }
  return value;
}

function entryFromToken(sid: string, at: number, token: string): ReceivedEntry | null {
  const parsed = parseShareImport(`${SHARE_IMPORT_ROUTE}${token}`);
  if (!parsed.ok || parsed.value.sid !== sid) {
    return null;
  }
  if (screenForReceivedKind(parsed.value.kind) === null) {
    return null;
  }
  return { sid, at: Math.floor(at), token, value: parsed.value };
}

/**
 * Rebuilds the document from persisted tokens. Drops forbidden keys, bad
 * timestamps, tokens that fail `parseShareImport`, sid mismatches, and
 * duplicates. Keeps at most {@link RECEIVED_MAX} entries, in stored order.
 */
export function sanitizeReceivedDocument(raw: unknown): ReceivedDocument {
  if (!isRecord(raw) || hasForbiddenTopKey(raw)) {
    return emptyReceivedDocument();
  }
  const entriesRaw = own(raw, 'entries');
  const entries: ReceivedEntry[] = [];
  const seen = new Set<string>();
  if (Array.isArray(entriesRaw)) {
    for (const item of entriesRaw) {
      if (entries.length >= RECEIVED_MAX) {
        break;
      }
      if (!isRecord(item) || hasForbiddenOwnKey(item) || hasForbiddenTopKey(item)) {
        continue;
      }
      const sid = own(item, 'sid');
      const at = own(item, 'at');
      const token = readToken(own(item, 'token'));
      if (!isShareSid(sid) || !isAt(at) || token === null || seen.has(sid)) {
        continue;
      }
      const entry = entryFromToken(sid, at, token);
      if (!entry) {
        continue;
      }
      seen.add(sid);
      entries.push(entry);
    }
  }
  const landingRaw = own(raw, 'landingSid');
  const landingSid =
    isShareSid(landingRaw) && entries.some((entry) => entry.sid === landingRaw)
      ? landingRaw
      : null;
  return { entries, landingSid };
}

function withLanding(doc: ReceivedDocument, sid: string): ReceivedDocument {
  return {
    entries: doc.entries.slice(),
    landingSid: doc.entries.some((entry) => entry.sid === sid) ? sid : null,
  };
}

/**
 * Stores `token` when it parses. A higher revision replaces that sid.
 * An equal or older revision leaves the stored token in place.
 * The opened sid is remembered in `landingSid` so onboarding can open it later.
 * Does not mutate `doc`.
 */
export function acceptReceived(
  doc: ReceivedDocument,
  token: string,
  now: number,
): ReceivedAcceptResult {
  const safeToken = readToken(token);
  if (safeToken === null || !isAt(now)) {
    return { ok: false };
  }
  const parsed = parseShareImport(`${SHARE_IMPORT_ROUTE}${safeToken}`);
  if (!parsed.ok || screenForReceivedKind(parsed.value.kind) === null) {
    return { ok: false };
  }
  const current = doc.entries.find((entry) => entry.sid === parsed.value.sid);
  if (current && parsed.value.rev === current.value.rev) {
    return { ok: true, status: 'same', document: withLanding(doc, current.sid) };
  }
  if (current && parsed.value.rev < current.value.rev) {
    return { ok: true, status: 'older', document: withLanding(doc, current.sid) };
  }
  const nextEntry: ReceivedEntry = {
    sid: parsed.value.sid,
    at: Math.floor(now),
    token: safeToken,
    value: parsed.value,
  };
  const rest = doc.entries.filter((entry) => entry.sid !== nextEntry.sid);
  const entries = [nextEntry, ...rest].slice(0, RECEIVED_MAX);
  return {
    ok: true,
    status: current ? 'updated' : 'new',
    document: sanitizeReceivedDocument({
      entries: entries.map((entry) => ({
        sid: entry.sid,
        at: entry.at,
        token: entry.token,
      })),
      landingSid: nextEntry.sid,
    }),
  };
}

/** Drops one stored share. Taken-over plan or shopping rows stay untouched. */
export function removeReceived(doc: ReceivedDocument, sid: string): ReceivedDocument {
  if (!isShareSid(sid)) {
    return sanitizeReceivedDocument({
      entries: doc.entries.map((entry) => ({
        sid: entry.sid,
        at: entry.at,
        token: entry.token,
      })),
      landingSid: doc.landingSid,
    });
  }
  return sanitizeReceivedDocument({
    entries: doc.entries
      .filter((entry) => entry.sid !== sid)
      .map((entry) => ({
        sid: entry.sid,
        at: entry.at,
        token: entry.token,
      })),
    landingSid: doc.landingSid === sid ? null : doc.landingSid,
  });
}

function replaceReceivedToken(
  doc: ReceivedDocument,
  sid: string,
  token: string,
): ReceivedDocument {
  return sanitizeReceivedDocument({
    entries: doc.entries.map((entry) => ({
      sid: entry.sid,
      at: entry.at,
      token: entry.sid === sid ? token : entry.token,
    })),
    landingSid: doc.landingSid,
  });
}

/**
 * Removes one shared day from a stored day, week, or dates share.
 * A day share is deleted. A week or dates share keeps its other days; the
 * record is deleted only when no meals remain. Taken-over plan rows stay untouched.
 */
export function dropReceivedDay(
  doc: ReceivedDocument,
  sid: string,
  date: string,
): ReceivedDocument {
  if (!isShareSid(sid)) {
    return sanitizeReceivedDocument({
      entries: doc.entries.map((entry) => ({
        sid: entry.sid,
        at: entry.at,
        token: entry.token,
      })),
      landingSid: doc.landingSid,
    });
  }
  const entry = doc.entries.find((item) => item.sid === sid);
  if (!entry) {
    return removeReceived(doc, sid);
  }
  const payload = entry.value;
  if (payload.kind === 'day') {
    return payload.date === date ? removeReceived(doc, sid) : doc;
  }
  if (payload.kind === 'dates') {
    const index = payload.dates.indexOf(date);
    if (index < 0) {
      return doc;
    }
    const dates = payload.dates.filter((_, itemIndex) => itemIndex !== index);
    const items = payload.items
      .filter((item) => item.i !== index)
      .map((item) => ({
        ...item,
        i: item.i > index ? item.i - 1 : item.i,
      }));
    if (dates.length === 0 || items.length === 0) {
      return removeReceived(doc, sid);
    }
    const nextPayload = payload.from
      ? {
          v: 1 as const,
          kind: 'dates' as const,
          sid: payload.sid,
          rev: payload.rev,
          from: payload.from,
          dates,
          items,
        }
      : {
          v: 1 as const,
          kind: 'dates' as const,
          sid: payload.sid,
          rev: payload.rev,
          dates,
          items,
        };
    const encoded = encodeShareImport(nextPayload);
    if (!encoded.ok) {
      return removeReceived(doc, sid);
    }
    return replaceReceivedToken(
      doc,
      sid,
      encoded.value.fragment.slice(SHARE_IMPORT_ROUTE.length),
    );
  }
  if (payload.kind !== 'week') {
    return doc;
  }
  let index = -1;
  for (let i = 0; i < payload.days; i += 1) {
    if (addShareDays(payload.start, i) === date) {
      index = i;
      break;
    }
  }
  if (index < 0) {
    return doc;
  }
  const items = payload.items.filter((item) => item.i !== index);
  if (items.length === 0) {
    return removeReceived(doc, sid);
  }
  const nextPayload = payload.from
    ? {
        v: 1 as const,
        kind: 'week' as const,
        sid: payload.sid,
        rev: payload.rev,
        from: payload.from,
        start: payload.start,
        days: payload.days,
        items,
      }
    : {
        v: 1 as const,
        kind: 'week' as const,
        sid: payload.sid,
        rev: payload.rev,
        start: payload.start,
        days: payload.days,
        items,
      };
  const encoded = encodeShareImport(nextPayload);
  if (!encoded.ok) {
    return removeReceived(doc, sid);
  }
  return replaceReceivedToken(
    doc,
    sid,
    encoded.value.fragment.slice(SHARE_IMPORT_ROUTE.length),
  );
}

/** Plain object safe to put in IndexedDB. The parsed payload is not stored. */
export function persistedReceived(doc: ReceivedDocument): {
  entries: { sid: string; at: number; token: string }[];
  landingSid: string | null;
} {
  const safe = sanitizeReceivedDocument({
    entries: doc.entries.map((entry) => ({
      sid: entry.sid,
      at: entry.at,
      token: entry.token,
    })),
    landingSid: doc.landingSid,
  });
  return {
    entries: safe.entries.map((entry) => ({
      sid: entry.sid,
      at: entry.at,
      token: entry.token,
    })),
    landingSid: safe.landingSid,
  };
}
