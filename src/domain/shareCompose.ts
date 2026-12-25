/**
 * Pure helpers for the sender share sheet (E15d / E15f).
 * No React, no storage, no network. The recipient label never enters a payload.
 * `from` is optional display text, not a verified identity.
 *
 * Default recipe portions are the catalog serving count clamped to 1–8.
 * That is the amount the recipe was written for. The click prototype used a
 * fixed 2 because its demo cards had no catalog servings. Missing or
 * non-integer servings fall back to 2.
 *
 * A share link allows one row per slot. Extra snacks on the same day stay on
 * this device and are counted in `omittedSnacks`.
 */

import {
  PLAN_PORTIONS_DEFAULT,
  PLAN_PORTIONS_MAX,
  PLAN_PORTIONS_MIN,
  PLAN_SLOTS,
  type PlanSlot,
} from './plan.ts';
import {
  cleanShareName,
  shareContentHash,
  shareTargetKey,
} from './parseShareImport.ts';
import { isSafeRecordKey } from './schemas.ts';
import {
  entryStatus,
  findShareEntry,
  shareHistoryFor,
  type ShareEntryStatus,
  type ShareHistoryEntry,
  type ShareHistoryStore,
} from './shareHistory.ts';
import type {
  RecipeVariant,
  ShareDatesContentSpec,
  ShareDayContentSpec,
  ShareDayItem,
  ShareKind,
  ShareListContentSpec,
  ShareListItem,
  SharePayload,
  ShareRecipeContentSpec,
  ShareWeekContentSpec,
  ShareWeekItem,
} from './types.ts';
import {
  SHARE_MAX_DATES,
  SHARE_RANGE_DAYS_MAX,
  SHARE_RANGE_DAYS_MIN,
} from './sharePlanLength.ts';

export interface SharePlanRow {
  readonly id: string;
  readonly date: string;
  readonly slot: PlanSlot;
  readonly recipeId: string;
  readonly portions: number;
  readonly variant?: RecipeVariant;
}

export type ShareDraft =
  | {
      readonly kind: 'recipe';
      readonly tk: string;
      readonly hash: string;
      readonly spec: ShareRecipeContentSpec;
    }
  | {
      readonly kind: 'day';
      readonly tk: string;
      readonly hash: string;
      readonly spec: ShareDayContentSpec;
    }
  | {
      readonly kind: 'week';
      readonly tk: string;
      readonly hash: string;
      readonly spec: ShareWeekContentSpec;
    }
  | {
      readonly kind: 'dates';
      readonly tk: string;
      readonly hash: string;
      readonly spec: ShareDatesContentSpec;
    }
  | {
      readonly kind: 'list';
      readonly tk: string;
      readonly hash: string;
      readonly spec: ShareListContentSpec;
    };

export interface ShareBuilt {
  readonly draft: ShareDraft;
  readonly omittedSnacks: number;
}

export type ShareAction = 'share' | 'again' | 'update';

export interface ShareCaptionModel {
  readonly changed: boolean;
  readonly label: string;
  readonly at: number;
  readonly more: number;
}

export interface MealShareTextParts {
  readonly heading: string;
  readonly fromLine: string;
  readonly mealLines: readonly string[];
  readonly openLabel: string;
  readonly url: string;
}

function slotRank(slot: PlanSlot): number {
  const index = PLAN_SLOTS.indexOf(slot);
  return index < 0 ? 99 : index;
}

export function clampSharePortions(value: number): number {
  if (!Number.isInteger(value)) {
    return PLAN_PORTIONS_DEFAULT;
  }
  if (value < PLAN_PORTIONS_MIN) {
    return PLAN_PORTIONS_MIN;
  }
  if (value > PLAN_PORTIONS_MAX) {
    return PLAN_PORTIONS_MAX;
  }
  return value;
}

/** Catalog servings clamped to 1–8, otherwise 2. */
export function defaultSharePortions(servings: unknown): number {
  if (typeof servings !== 'number' || !Number.isInteger(servings)) {
    return PLAN_PORTIONS_DEFAULT;
  }
  return clampSharePortions(servings);
}

/**
 * Name kept for a link or a local label. Empty when cleaning would change it
 * or the result is a reserved object key.
 */
export function shareDisplayName(raw: unknown): string {
  const cleaned = cleanShareName(raw);
  if (!cleaned || !isSafeRecordKey(cleaned)) {
    return '';
  }
  return cleaned;
}

function takeOnePerSlot(rows: readonly SharePlanRow[]): {
  readonly kept: readonly SharePlanRow[];
  readonly omittedSnacks: number;
} {
  const sorted = [...rows].sort((left, right) => {
    if (left.date !== right.date) {
      return left.date < right.date ? -1 : 1;
    }
    const slot = slotRank(left.slot) - slotRank(right.slot);
    if (slot !== 0) {
      return slot;
    }
    if (left.id !== right.id) {
      return left.id < right.id ? -1 : 1;
    }
    return 0;
  });
  const seen = new Set<string>();
  const kept: SharePlanRow[] = [];
  let omittedSnacks = 0;
  for (const row of sorted) {
    const key = `${row.date}\u0000${row.slot}`;
    if (seen.has(key)) {
      if (row.slot === 'snack') {
        omittedSnacks += 1;
      }
      continue;
    }
    seen.add(key);
    kept.push(row);
  }
  return { kept, omittedSnacks };
}

function optionalAdaptedVariant(
  variant: RecipeVariant | undefined,
): { readonly variant: 'anti_inflammatory' } | Record<string, never> {
  return variant === 'anti_inflammatory'
    ? { variant: 'anti_inflammatory' }
    : {};
}

function dayItem(row: SharePlanRow): ShareDayItem {
  return {
    s: row.slot,
    r: row.recipeId,
    p: clampSharePortions(row.portions),
    ...optionalAdaptedVariant(row.variant),
  };
}

export function buildRecipeShare(
  recipeId: string,
  portions: number,
  variant?: RecipeVariant,
): ShareBuilt {
  const spec: ShareRecipeContentSpec = {
    r: recipeId,
    p: clampSharePortions(portions),
    ...optionalAdaptedVariant(variant),
  };
  return {
    omittedSnacks: 0,
    draft: {
      kind: 'recipe',
      tk: shareTargetKey('recipe', spec),
      hash: shareContentHash('recipe', spec),
      spec,
    },
  };
}

export function buildDayShare(
  date: string,
  rows: readonly SharePlanRow[],
): ShareBuilt | null {
  const { kept, omittedSnacks } = takeOnePerSlot(rows.filter((row) => row.date === date));
  if (kept.length === 0) {
    return null;
  }
  const spec: ShareDayContentSpec = {
    date,
    items: kept.map(dayItem),
  };
  return {
    omittedSnacks,
    draft: {
      kind: 'day',
      tk: shareTargetKey('day', spec),
      hash: shareContentHash('day', spec),
      spec,
    },
  };
}

export function buildWeekShare(
  dates: readonly string[],
  rows: readonly SharePlanRow[],
): ShareBuilt | null {
  if (dates.length < SHARE_RANGE_DAYS_MIN || dates.length > SHARE_RANGE_DAYS_MAX) {
    return null;
  }
  const start = dates[0];
  if (!start) {
    return null;
  }
  const indexOf = new Map(dates.map((date, index) => [date, index]));
  const { kept, omittedSnacks } = takeOnePerSlot(
    rows.filter((row) => indexOf.has(row.date)),
  );
  if (kept.length === 0) {
    return null;
  }
  const items: ShareWeekItem[] = kept.map((row) => ({
    i: indexOf.get(row.date) ?? 0,
    s: row.slot,
    r: row.recipeId,
    p: clampSharePortions(row.portions),
    ...optionalAdaptedVariant(row.variant),
  }));
  const spec: ShareWeekContentSpec = {
    start,
    days: dates.length,
    items,
  };
  return {
    omittedSnacks,
    draft: {
      kind: 'week',
      tk: shareTargetKey('week', spec),
      hash: shareContentHash('week', spec),
      spec,
    },
  };
}

export function buildDatesShare(
  dates: readonly string[],
  rows: readonly SharePlanRow[],
): ShareBuilt | null {
  if (dates.length < 1 || dates.length > SHARE_MAX_DATES) {
    return null;
  }
  const unique = [...new Set(dates)].sort();
  if (unique.length !== dates.length) {
    return null;
  }
  const indexOf = new Map(unique.map((date, index) => [date, index]));
  const { kept, omittedSnacks } = takeOnePerSlot(
    rows.filter((row) => indexOf.has(row.date)),
  );
  if (kept.length === 0) {
    return null;
  }
  const used = new Set(kept.map((row) => row.date));
  if (unique.some((date) => !used.has(date))) {
    return null;
  }
  const items: ShareWeekItem[] = kept.map((row) => ({
    i: indexOf.get(row.date) ?? 0,
    s: row.slot,
    r: row.recipeId,
    p: clampSharePortions(row.portions),
    ...optionalAdaptedVariant(row.variant),
  }));
  const spec: ShareDatesContentSpec = {
    dates: unique,
    items,
  };
  return {
    omittedSnacks,
    draft: {
      kind: 'dates',
      tk: shareTargetKey('dates', spec),
      hash: shareContentHash('dates', spec),
      spec,
    },
  };
}

const LIST_UNITS = new Set(['g', 'ml', 'pc']);
const LIST_MAX = 40;
const LIST_AMOUNT_MAX = 100_000;

function roundListAmount(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

/** Catalog shopping lines for a `#/geteilt` list share. Caps at 40 unique id+unit rows. */
export function buildListShare(items: readonly ShareListItem[]): ShareBuilt | null {
  const merged = new Map<string, ShareListItem>();
  for (const item of items) {
    if (!LIST_UNITS.has(item.u)) {
      continue;
    }
    const amount = roundListAmount(item.a);
    if (!(amount > 0) || amount > LIST_AMOUNT_MAX) {
      continue;
    }
    const key = `${item.i}|${item.u}`;
    const prev = merged.get(key);
    if (prev) {
      const next = roundListAmount(prev.a + amount);
      if (next > LIST_AMOUNT_MAX) {
        continue;
      }
      merged.set(key, { i: item.i, a: next, u: item.u });
      continue;
    }
    if (merged.size >= LIST_MAX) {
      continue;
    }
    merged.set(key, { i: item.i, a: amount, u: item.u });
  }
  if (merged.size === 0) {
    return null;
  }
  const spec: ShareListContentSpec = { items: [...merged.values()] };
  return {
    omittedSnacks: 0,
    draft: {
      kind: 'list',
      tk: shareTargetKey('list', spec),
      hash: shareContentHash('list', spec),
      spec,
    },
  };
}

/** Full snapshot. The recipient label is not a field. `from` is omitted when empty. */
export function payloadForShare(
  draft: ShareDraft,
  entry: Pick<ShareHistoryEntry, 'sid' | 'rev'>,
  from: string,
): SharePayload {
  const envelope = from
    ? { v: 1 as const, sid: entry.sid, rev: entry.rev, from }
    : { v: 1 as const, sid: entry.sid, rev: entry.rev };
  if (draft.kind === 'recipe') {
    return {
      ...envelope,
      kind: 'recipe',
      r: draft.spec.r,
      p: draft.spec.p,
      ...optionalAdaptedVariant(draft.spec.variant),
    };
  }
  if (draft.kind === 'day') {
    return {
      ...envelope,
      kind: 'day',
      date: draft.spec.date,
      items: draft.spec.items.map((item) => ({
        s: item.s,
        r: item.r,
        p: item.p,
        ...optionalAdaptedVariant(item.variant),
      })),
    };
  }
  if (draft.kind === 'list') {
    return {
      ...envelope,
      kind: 'list',
      items: draft.spec.items.map((item) => ({ i: item.i, a: item.a, u: item.u })),
    };
  }
  if (draft.kind === 'dates') {
    return {
      ...envelope,
      kind: 'dates',
      dates: draft.spec.dates.slice(),
      items: draft.spec.items.map((item) => ({
        i: item.i ?? 0,
        s: item.s,
        r: item.r,
        p: item.p,
        ...optionalAdaptedVariant(item.variant),
      })),
    };
  }
  return {
    ...envelope,
    kind: 'week',
    start: draft.spec.start,
    days: draft.spec.days,
    items: draft.spec.items.map((item) => ({
      i: item.i ?? 0,
      s: item.s,
      r: item.r,
      p: item.p,
      ...optionalAdaptedVariant(item.variant),
    })),
  };
}

export function sharePageUrl(pageHref: string, fragment: string): string {
  const base = pageHref.split('#')[0] ?? '';
  const hash = fragment.startsWith('#') ? fragment : `#${fragment}`;
  return `${base}${hash}`;
}

export function shareActionFor(
  entry: ShareHistoryEntry | null,
  hash: string,
): ShareAction {
  if (!entry) {
    return 'share';
  }
  const status: ShareEntryStatus = entryStatus(entry, hash);
  return status === 'changed' ? 'update' : 'again';
}

export function prefillRecipient(
  store: ShareHistoryStore,
  kind: ShareKind,
  tk: string,
): string {
  return shareHistoryFor(store, kind, tk)[0]?.label ?? '';
}

/** Recent labels that are not already in this target's history list. */
export function otherRecipientLabels(
  store: ShareHistoryStore,
  kind: ShareKind,
  tk: string,
): readonly string[] {
  const used = new Set(shareHistoryFor(store, kind, tk).map((entry) => entry.label));
  return store.labels.filter((label) => !used.has(label));
}

export function shareCaption(
  store: ShareHistoryStore,
  kind: ShareKind,
  tk: string,
  hash: string,
  forceShared: boolean,
): ShareCaptionModel | null {
  const list = shareHistoryFor(store, kind, tk);
  const latest = list[0];
  if (!latest) {
    return null;
  }
  return {
    changed: !forceShared && entryStatus(latest, hash) === 'changed',
    label: latest.label,
    at: latest.at,
    more: Math.max(0, list.length - 1),
  };
}

export function matchingShareEntry(
  store: ShareHistoryStore,
  kind: ShareKind,
  tk: string,
  label: string,
): ShareHistoryEntry | null {
  return findShareEntry(store, kind, tk, label);
}

/**
 * System-share body. Callers pass already resolved titles and an optional
 * "From …" line. This function does not look up health data.
 */
export function formatMealShareText(parts: MealShareTextParts): string {
  const lines: string[] = [parts.heading];
  if (parts.fromLine) {
    lines.push(parts.fromLine);
  }
  for (const line of parts.mealLines) {
    lines.push(line);
  }
  lines.push('', parts.openLabel, parts.url);
  return lines.join('\n');
}
