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
 * recorded so the next update can diff. `added` counts lines whose shopping
 * amount grew. `lowered` counts lines that stayed with a smaller amount.
 * `removed` counts lines that left the list. A `holdHome` line on a version
 * update is left as it is, including its recorded contribution amount.
 * A preview increase on a line already in the contribution is `raise`, not `add`.
 * A locked at-home row keeps the previous contribution amount.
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
  /**
   * `(food, unit)` pairs already at home. A version update does not add,
   * reduce, or remove them. Keys outside the previous or next lines are ignored.
   */
  readonly holdHome?: readonly { readonly food: string; readonly unit: string }[];
  /** Sender name from the link. Omitted leaves a previously stored name in place. */
  readonly from?: string;
  readonly kind?: 'recipe' | 'day' | 'week';
  /** Recipe ids in this confirm. Omitted leaves a previously stored list in place. */
  readonly recipes?: readonly string[];
  /** View-only day/week meals. Omitted leaves a previously stored list in place. */
  readonly meals?: readonly {
    readonly date: string;
    readonly slot: string;
    readonly recipeId: string;
    readonly portions: number;
    readonly variant?: string;
  }[];
}

export interface ReceivedShareConfirmResult {
  readonly action: 'noop' | 'wrote';
  readonly items: ShoppingItem[];
  readonly store: ShareHistoryStore;
  /** Shopping lines whose amount grew. Never a promised count. */
  readonly added: number;
  /** Shopping lines that remained with a smaller amount. */
  readonly lowered: number;
  /** Shopping lines that were removed. */
  readonly removed: number;
}

export type ReceiveToastKind = 'updated' | 'lowered' | 'removed' | 'adjusted' | 'unchanged';

/** Toast after a confirm. "Updated" only when a shopping amount grew. */
export function receiveToastKind(counts: {
  readonly added: number;
  readonly lowered: number;
  readonly removed: number;
}): ReceiveToastKind {
  if (counts.added > 0) {
    return 'updated';
  }
  if (counts.removed > 0 && counts.lowered > 0) {
    return 'adjusted';
  }
  if (counts.removed > 0) {
    return 'removed';
  }
  if (counts.lowered > 0) {
    return 'lowered';
  }
  return 'unchanged';
}

export type ReceiveChangeKind =
  | 'add'
  | 'raise'
  | 'lower'
  | 'remove'
  | 'home'
  | 'same'
  | 'skip';

export interface ReceiveChangeRow {
  readonly food: string;
  readonly unit: string;
  readonly kind: ReceiveChangeKind;
  readonly amount: number;
}

export interface ReceiveUpdatePlan {
  readonly rows: readonly ReceiveChangeRow[];
  readonly add: number;
  /** Lines already in the contribution whose amount will grow. */
  readonly raise: number;
  readonly lower: number;
  readonly remove: number;
  readonly home: number;
}

/**
 * What an update will do before confirm. `homeKeys` stay at home.
 * `omitKeys` are lines the user marked at home on this screen: a new line
 * is skipped, a line already in the contribution is removed.
 * A larger amount on a line already in the contribution is `raise`.
 * A line that is not in the contribution yet is `add`.
 * A locked at-home row reports the previous contribution amount when one exists.
 */
export function planReceiveUpdate(
  previous: readonly ShareReceiveLine[] | undefined,
  next: readonly ShareReceiveLine[],
  homeKeys: readonly string[],
  omitKeys: readonly string[] = [],
): ReceiveUpdatePlan {
  const prev = toLineMap(previous ?? []);
  const upcoming = toLineMap(next);
  const home = new Set(homeKeys);
  const omit = new Set(omitKeys);
  const rows: ReceiveChangeRow[] = [];
  const seen = new Set<string>();

  const push = (line: ShareReceiveLine, fromNext: boolean): void => {
    const key = lineKey(line.food, line.unit);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    const before = prev.get(key)?.amount ?? 0;
    const after = fromNext ? (upcoming.get(key)?.amount ?? 0) : 0;
    if (home.has(key)) {
      rows.push({
        food: line.food,
        unit: line.unit,
        kind: 'home',
        amount: before > 0 ? before : after,
      });
      return;
    }
    if (omit.has(key)) {
      rows.push({
        food: line.food,
        unit: line.unit,
        kind: before > 0 ? 'remove' : 'skip',
        amount: before > 0 ? before : after,
      });
      return;
    }
    let kind: ReceiveChangeKind;
    if (before <= 0 && after > 0) {
      kind = 'add';
    } else if (after <= 0 && before > 0) {
      kind = 'remove';
    } else if (after > before) {
      kind = 'raise';
    } else if (after < before) {
      kind = 'lower';
    } else {
      kind = 'same';
    }
    rows.push({
      food: line.food,
      unit: line.unit,
      kind,
      amount: after > 0 ? after : before,
    });
  };

  for (const line of next) {
    push(line, true);
  }
  for (const line of previous ?? []) {
    push(line, false);
  }

  const count = (kind: ReceiveChangeKind): number =>
    rows.filter((row) => row.kind === kind).length;
  return {
    rows,
    add: count('add'),
    raise: count('raise'),
    lower: count('lower'),
    remove: count('remove'),
    home: count('home'),
  };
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
  readonly variant?: 'anti_inflammatory';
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
      deltas.push({
        food: line.food,
        unit: line.unit,
        delta,
        ...(line.variant === 'anti_inflammatory' ? { variant: 'anti_inflammatory' as const } : {}),
      });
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
      ...(delta.variant === 'anti_inflammatory' ? { variant: 'anti_inflammatory' as const } : {}),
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
  if (delta.delta > 0 && delta.variant === 'anti_inflammatory') {
    existing.variant = 'anti_inflammatory';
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

function countListChanges(
  before: readonly ShoppingItem[],
  after: readonly ShoppingItem[],
): { added: number; lowered: number; removed: number } {
  const keys = new Set<string>();
  for (const item of before) {
    keys.add(lineKey(item.food, item.unit ?? ''));
  }
  for (const item of after) {
    keys.add(lineKey(item.food, item.unit ?? ''));
  }
  let added = 0;
  let lowered = 0;
  let removed = 0;
  for (const key of keys) {
    const splitAt = key.indexOf('\0');
    const food = key.slice(0, splitAt);
    const unit = key.slice(splitAt + 1);
    const was = amountOf(before, food, unit);
    const now = amountOf(after, food, unit);
    if (now > was) {
      added += 1;
    } else if (was > 0 && now === 0) {
      removed += 1;
    } else if (now < was) {
      lowered += 1;
    }
  }
  return { added, lowered, removed };
}

const EMPTY_COUNTS = { added: 0, lowered: 0, removed: 0 };

function holdKeys(
  raw: readonly { readonly food: string; readonly unit: string }[] | undefined,
  previous: readonly ShareReceiveLine[],
  next: readonly ShareReceiveLine[],
): Set<string> {
  const allowed = new Set<string>();
  for (const line of previous) {
    allowed.add(lineKey(line.food, line.unit));
  }
  for (const line of next) {
    allowed.add(lineKey(line.food, line.unit));
  }
  const held = new Set<string>();
  if (!Array.isArray(raw)) {
    return held;
  }
  for (const item of raw) {
    if (item === null || typeof item !== 'object') {
      continue;
    }
    if (!Object.hasOwn(item, 'food') || !Object.hasOwn(item, 'unit')) {
      continue;
    }
    const food = item.food;
    const unit = item.unit;
    if (typeof food !== 'string' || typeof unit !== 'string') {
      continue;
    }
    const key = lineKey(food, unit);
    if (allowed.has(key)) {
      held.add(key);
    }
  }
  return held;
}

/** Keeps the previous contribution amount for lines that stay at home. */
function recordHeld(
  previous: readonly ShareReceiveLine[],
  next: readonly ShareReceiveLine[],
  held: ReadonlySet<string>,
): ShareReceiveLine[] {
  const prev = toLineMap(previous);
  const out = toLineMap(next);
  for (const key of held) {
    const before = prev.get(key);
    if (before) {
      out.set(key, before);
    } else {
      out.delete(key);
    }
  }
  return normalizeReceiveLines([...out.values()]);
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
    deltas.push({
      food: line.food,
      unit: line.unit,
      delta: line.amount,
      ...(line.variant === 'anti_inflammatory' ? { variant: 'anti_inflammatory' as const } : {}),
    });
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
    return { action: 'noop', items, store: safe, ...EMPTY_COUNTS };
  }
  const known = safe.rx.find((entry) => entry.sid === input.sid);
  const knownRev = known?.rev ?? 0;
  const nextLines = normalizeReceiveLines(input.lines);
  const repeat = knownRev > 0 && input.rev <= knownRev;
  if (input.mode !== 'again' && repeat) {
    return { action: 'noop', items, store: safe, ...EMPTY_COUNTS };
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
      ...(line.variant === 'anti_inflammatory' ? { variant: 'anti_inflammatory' as const } : {}),
    }));
    recorded = sumLines(previous, nextLines);
    revToStore = Math.max(knownRev, input.rev);
  } else if (legacyUnknown) {
    deltas = legacyMissingDeltas(items, nextLines);
    recorded = nextLines;
    revToStore = input.rev;
  } else {
    const held = holdKeys(input.holdHome, previous, nextLines);
    deltas = diffLines(previous, nextLines).filter(
      (delta) => !held.has(lineKey(delta.food, delta.unit)),
    );
    recorded = held.size > 0 ? recordHeld(previous, nextLines, held) : nextLines;
    revToStore = input.rev;
  }

  const nextItems = applyDeltas(items, deltas, nowIso);
  const hasMeta =
    input.from !== undefined ||
    input.kind !== undefined ||
    input.recipes !== undefined ||
    input.meals !== undefined;
  const nextStore = rxRecord(
    safe,
    input.sid,
    revToStore,
    recorded,
    hasMeta
      ? {
          from: input.from,
          kind: input.kind,
          recipes: input.recipes,
          meals: input.meals,
        }
      : undefined,
  );
  return {
    action: 'wrote',
    items: nextItems,
    store: nextStore,
    ...countListChanges(items, nextItems),
  };
}
