/**
 * Pure helpers for the share receive preview (E15e) and same-snapshot dedup (E15g).
 * No storage, no React, no catalog. The page resolves meals and quantities.
 *
 * Amount rule: a confirm replaces this sid's last recorded contribution.
 * `list(food, unit) = list - previousLines + confirmedLines`.
 * Unchanged pairs are left untouched, including `qtyHave`.
 * The same or an older `rev` is a no-op unless the caller passes `mode: 'again'`.
 * A log entry from before contribution lines existed does not sum the new
 * snapshot onto the list. Confirmed lines that are not already on the list
 * are added. Lines already present stay as they are. The new lines are
 * recorded so the next update can diff. `added` counts only lines whose
 * amount actually increased.
 */

import {
  isShareRev,
  isShareSid,
  normalizeReceiveLines,
  rxRecord,
  sanitizeStore,
  type ShareHistoryStore,
  type ShareReceiveLine,
} from './shareHistory.ts';
import { asFoodId, type ShoppingItem, type Unit } from './types.ts';

export type ReceiveRevisionNotice = 'update' | 'same' | 'stale';

/**
 * Banner for a share id already in the receive log.
 * A higher revision is an update (an older version was added).
 * The same revision was already added. A lower revision is a stale link
 * (a newer version was added). An unknown id (`knownRev` 0) has no banner.
 */
export function receiveRevisionNotice(
  knownRev: number,
  rev: number,
): ReceiveRevisionNotice | null {
  if (!Number.isInteger(knownRev) || knownRev <= 0) {
    return null;
  }
  if (!Number.isInteger(rev) || rev < 1) {
    return null;
  }
  if (rev > knownRev) {
    return 'update';
  }
  if (rev === knownRev) {
    return 'same';
  }
  return 'stale';
}

/** Stable key for a catalog `(food, unit)` line. Not a user-supplied string. */
export function receiveLineKey(food: string, unit: string): string {
  return `${food}\u0000${unit}`;
}

/**
 * A parsed display name that still contains a script URL scheme is not shown.
 * `parseShareImport` already rejects HTML and bidi; this is a receive-side
 * guard so `javascript:` cannot be treated as a link.
 */
export function shareDisplayNameRejected(from: string | undefined): boolean {
  if (!from) {
    return false;
  }
  return /javascript\s*:/i.test(from);
}

export type ReceiveConfirmMode = 'confirm' | 'again';

export interface ReceivedShareConfirm {
  readonly sid: string;
  readonly rev: number;
  readonly lines: readonly ShareReceiveLine[];
  readonly mode: ReceiveConfirmMode;
  readonly nowIso?: string;
}

export interface ReceivedShareConfirmResult {
  readonly action: 'noop' | 'wrote';
  readonly items: ShoppingItem[];
  readonly store: ShareHistoryStore;
  /** Confirmed lines whose shopping amount increased. Never a promised count. */
  readonly added: number;
}

function roundTenth(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function cloneItem(item: ShoppingItem): ShoppingItem {
  return structuredClone(item);
}

function lineKey(food: string, unit: string): string {
  return `${food}\0${unit}`;
}

interface SignedLine {
  readonly food: string;
  readonly unit: string;
  readonly delta: number;
}

function toLineMap(lines: readonly ShareReceiveLine[]): Map<string, ShareReceiveLine> {
  const map = new Map<string, ShareReceiveLine>();
  for (const line of lines) {
    map.set(lineKey(line.food, line.unit), line);
  }
  return map;
}

function diffLines(
  previous: readonly ShareReceiveLine[],
  next: readonly ShareReceiveLine[],
): SignedLine[] {
  const prev = toLineMap(previous);
  const upcoming = toLineMap(next);
  const deltas: SignedLine[] = [];
  for (const [key, line] of upcoming) {
    const before = prev.get(key)?.amount ?? 0;
    const delta = roundTenth(line.amount - before);
    if (delta !== 0) {
      deltas.push({ food: line.food, unit: line.unit, delta });
    }
  }
  for (const [key, line] of prev) {
    if (upcoming.has(key)) {
      continue;
    }
    deltas.push({ food: line.food, unit: line.unit, delta: roundTenth(-line.amount) });
  }
  return deltas;
}

function sumLines(
  previous: readonly ShareReceiveLine[],
  next: readonly ShareReceiveLine[],
): ShareReceiveLine[] {
  return normalizeReceiveLines([...previous, ...next]);
}

function applyDelta(list: ShoppingItem[], delta: SignedLine, nowIso: string): void {
  const index = list.findIndex(
    (item) => item.food === delta.food && (item.unit ?? '') === delta.unit,
  );
  if (index < 0) {
    if (delta.delta <= 0) {
      return;
    }
    const amount = roundTenth(delta.delta);
    list.push({
      id: `${delta.food}__${delta.unit}`,
      food: asFoodId(delta.food),
      amount,
      unit: delta.unit as Unit,
      state: 'open',
      fromRecipes: [],
      qtyPlan: 0,
      qtyExtra: amount,
      qtyHave: 0,
      recipesPlan: [],
      recipesExtra: [],
      addedAt: nowIso,
    });
    return;
  }

  const existing = list[index];
  if (!existing) {
    return;
  }
  const planSplit = existing.qtyPlan !== undefined || existing.qtyExtra !== undefined;
  let nextAmount: number;
  if (planSplit) {
    const plan = existing.qtyPlan ?? 0;
    const extra = roundTenth(Math.max(0, (existing.qtyExtra ?? 0) + delta.delta));
    existing.qtyExtra = extra;
    nextAmount = roundTenth(Math.max(0, plan + extra));
  } else {
    nextAmount = roundTenth(Math.max(0, (existing.amount ?? 0) + delta.delta));
  }
  if (nextAmount <= 0 && (existing.qtyPlan ?? 0) <= 0) {
    list.splice(index, 1);
    return;
  }
  if (nextAmount > 0) {
    existing.amount = nextAmount;
  }
  if (typeof existing.qtyHave === 'number' && existing.amount !== undefined && existing.qtyHave > existing.amount) {
    existing.qtyHave = existing.amount;
  }
  if (delta.delta > 0) {
    // A newer revision keeps an explicit home mark only while qtyHave still
    // covers the new amount. A larger amount becomes open so the extra is visible.
    const have = typeof existing.qtyHave === 'number' ? existing.qtyHave : 0;
    const need = existing.amount ?? 0;
    const stillHome = existing.state === 'home' && need > 0 && have >= need;
    if (!stillHome) {
      existing.state = 'open';
    }
  }
}

function amountOf(list: readonly ShoppingItem[], food: string, unit: string): number {
  const hit = list.find((item) => item.food === food && (item.unit ?? '') === unit);
  return typeof hit?.amount === 'number' && Number.isFinite(hit.amount) ? hit.amount : 0;
}

/** Lines whose shopping amount grew. A reduction or an unchanged line does not count. */
function countAdded(
  before: readonly ShoppingItem[],
  after: readonly ShoppingItem[],
  lines: readonly ShareReceiveLine[],
): number {
  let added = 0;
  for (const line of lines) {
    if (amountOf(after, line.food, line.unit) > amountOf(before, line.food, line.unit)) {
      added += 1;
    }
  }
  return added;
}

/**
 * Legacy receive rows have a revision and no contribution lines.
 * Add a confirmed line only when that `(food, unit)` is absent.
 * Do not top up or subtract amounts already on the list: those may be the
 * previous confirm, a manual edit, or both, and this row has no baseline.
 */
function legacyMissingDeltas(
  list: readonly ShoppingItem[],
  next: readonly ShareReceiveLine[],
): SignedLine[] {
  const present = new Set(list.map((item) => `${item.food}\0${item.unit ?? ''}`));
  const deltas: SignedLine[] = [];
  for (const line of next) {
    if (present.has(`${line.food}\0${line.unit}`)) {
      continue;
    }
    deltas.push({ food: line.food, unit: line.unit, delta: line.amount });
  }
  return deltas;
}

function applyDeltas(
  list: readonly ShoppingItem[],
  deltas: readonly SignedLine[],
  nowIso: string,
): ShoppingItem[] {
  const next = list.map(cloneItem);
  for (const delta of deltas) {
    applyDelta(next, delta, nowIso);
  }
  return next;
}

/**
 * Plans the shopping list and receive log for one confirm.
 * Does not write storage. Inputs are not mutated.
 * `mode: 'confirm'` refuses a `rev` that is already recorded or older.
 * `mode: 'again'` is the explicit second add and sums the confirmed lines.
 */
export function applyReceivedShare(
  list: readonly ShoppingItem[],
  store: unknown,
  input: ReceivedShareConfirm,
): ReceivedShareConfirmResult {
  const safe = sanitizeStore(store);
  const items = list.map(cloneItem);
  if (!isShareSid(input.sid) || !isShareRev(input.rev)) {
    return { action: 'noop', items, store: safe, added: 0 };
  }
  const known = safe.rx.find((entry) => entry.sid === input.sid);
  const knownRev = known?.rev ?? 0;
  const nextLines = normalizeReceiveLines(input.lines);
  const repeat = knownRev > 0 && input.rev <= knownRev;
  if (input.mode !== 'again' && repeat) {
    return { action: 'noop', items, store: safe, added: 0 };
  }

  const nowIso =
    typeof input.nowIso === 'string' && input.nowIso.trim().length > 0
      ? input.nowIso
      : new Date().toISOString();
  const previous = known?.lines ?? [];
  const legacyUnknown =
    input.mode === 'confirm' &&
    knownRev > 0 &&
    input.rev > knownRev &&
    known?.lines === undefined;

  let deltas: SignedLine[];
  let recorded: ShareReceiveLine[];
  let revToStore: number;
  if (input.mode === 'again') {
    deltas = nextLines.map((line) => ({
      food: line.food,
      unit: line.unit,
      delta: line.amount,
    }));
    recorded = sumLines(previous, nextLines);
    revToStore = Math.max(knownRev, input.rev);
  } else if (legacyUnknown) {
    deltas = legacyMissingDeltas(items, nextLines);
    recorded = nextLines;
    revToStore = input.rev;
  } else {
    deltas = diffLines(previous, nextLines);
    recorded = nextLines;
    revToStore = input.rev;
  }

  const nextItems = applyDeltas(items, deltas, nowIso);
  const nextStore = rxRecord(safe, input.sid, revToStore, recorded);
  return {
    action: 'wrote',
    items: nextItems,
    store: nextStore,
    added: countAdded(items, nextItems, nextLines),
  };
}
