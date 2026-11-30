import { describe, expect, it } from '@rstest/core';
import { asFoodId, emptyShareHistory, rxRecord, type ShoppingItem } from './index.ts';
import {
  applyReceivedShare,
  planReceiveUpdate,
  receiveLineKey,
  receiveRevisionNotice,
  receiveToastKind,
  shareDisplayNameRejected,
  type ReceivedShareConfirm,
} from './shareReceive.ts';

const SID = 'sdedup0001';
const NOW = '2026-11-29T08:00:00.000Z';

function line(food: string, amount: number): { food: string; unit: string; amount: number } {
  return { food, unit: 'g', amount };
}

function item(
  food: string,
  amount: number,
  extra: Partial<ShoppingItem> = {},
): ShoppingItem {
  return {
    id: `${food}__g`,
    food: asFoodId(food),
    amount,
    unit: 'g',
    state: 'open',
    fromRecipes: [],
    qtyPlan: 0,
    qtyExtra: amount,
    qtyHave: 0,
    recipesPlan: [],
    recipesExtra: [],
    addedAt: NOW,
    ...extra,
  };
}

function confirm(
  rev: number,
  lines: ReadonlyArray<{ food: string; unit: string; amount: number }>,
  mode: ReceivedShareConfirm['mode'] = 'confirm',
): ReceivedShareConfirm {
  return { sid: SID, rev, lines, mode, nowIso: NOW };
}

function amountOf(items: readonly ShoppingItem[], food: string): number | undefined {
  return items.find((entry) => entry.food === food)?.amount;
}

describe('share receive helpers', () => {
  it('banners a higher revision, the same version, and a stale link separately', () => {
    expect(receiveRevisionNotice(0, 2)).toBeNull();
    expect(receiveRevisionNotice(1, 2)).toBe('update');
    expect(receiveRevisionNotice(2, 2)).toBe('same');
    expect(receiveRevisionNotice(3, 2)).toBe('stale');
    expect(receiveRevisionNotice(1.5, 2)).toBeNull();
  });

  it('treats a second confirm of the same revision as a no-op', () => {
    const lines = [line('rice', 300), line('salmon', 200)];
    const first = applyReceivedShare([], emptyShareHistory(), confirm(1, lines));
    expect(first.action).toBe('wrote');
    expect(amountOf(first.items, 'rice')).toBe(300);
    expect(amountOf(first.items, 'salmon')).toBe(200);
    const frozenItems = first.items.map((entry) => ({ ...entry }));
    const second = applyReceivedShare(first.items, first.store, confirm(1, lines));
    expect(second.action).toBe('noop');
    expect(second.items.map((entry) => entry.amount)).toEqual(
      frozenItems.map((entry) => entry.amount),
    );
    expect(second.store.rx).toEqual(first.store.rx);
    expect(first.items.map((entry) => entry.amount)).toEqual([300, 200]);
  });

  it('applies a version bump as a diff when one meal changes', () => {
    const first = applyReceivedShare(
      [],
      emptyShareHistory(),
      confirm(1, [line('rice', 300), line('salmon', 200)]),
    );
    const second = applyReceivedShare(
      first.items,
      first.store,
      confirm(2, [line('rice', 300), line('salmon', 100), line('onion', 40)]),
    );
    expect(second.action).toBe('wrote');
    expect(amountOf(second.items, 'rice')).toBe(300);
    expect(amountOf(second.items, 'salmon')).toBe(100);
    expect(amountOf(second.items, 'onion')).toBe(40);
    expect(second.store.rx[0]).toMatchObject({ sid: SID, rev: 2 });
  });

  it('keeps qtyHave on an existing line and does not touch an unchanged line', () => {
    const list = [
      item('rice', 100, { qtyHave: 40, state: 'home' }),
      item('broccoli', 20, { qtyHave: 20, state: 'home' }),
    ];
    const applied = applyReceivedShare(list, emptyShareHistory(), confirm(1, [line('rice', 50)]));
    const rice = applied.items.find((entry) => entry.food === 'rice');
    const broccoli = applied.items.find((entry) => entry.food === 'broccoli');
    expect(rice?.amount).toBe(150);
    expect(rice?.qtyHave).toBe(40);
    expect(broccoli).toMatchObject({ amount: 20, qtyHave: 20, state: 'home' });
  });

  it('adds only missing lines when a receive log has no contribution baseline', () => {
    const legacy = rxRecord(emptyShareHistory(), SID, 1);
    expect(legacy.rx[0]?.lines).toBeUndefined();
    const list = [item('rice', 100)];
    const update = applyReceivedShare(
      list,
      legacy,
      confirm(2, [line('rice', 80), line('onion', 10)]),
    );
    expect(update.action).toBe('wrote');
    expect(update.added).toBe(1);
    expect(amountOf(update.items, 'rice')).toBe(100);
    expect(amountOf(update.items, 'onion')).toBe(10);
    expect(update.store.rx[0]?.rev).toBe(2);
    expect(update.store.rx[0]?.lines).toEqual([
      { food: 'rice', unit: 'g', amount: 80 },
      { food: 'onion', unit: 'g', amount: 10 },
    ]);

    const present = applyReceivedShare(
      update.items,
      rxRecord(emptyShareHistory(), SID, 2),
      confirm(3, [line('rice', 80), line('onion', 10)]),
    );
    expect(present.added).toBe(0);
    expect(amountOf(present.items, 'rice')).toBe(100);
    expect(amountOf(present.items, 'onion')).toBe(10);
  });

  it('keeps a home mark when the amount at home still covers the new revision', () => {
    const home = item('rice', 100, { qtyHave: 100, state: 'home' });
    const first = applyReceivedShare([home], emptyShareHistory(), confirm(1, [line('rice', 80)]));
    const covered = first.items.find((entry) => entry.food === 'rice');
    expect(covered?.amount).toBe(180);
    expect(covered?.qtyHave).toBe(100);
    expect(covered?.state).toBe('open');

    const still = item('rice', 80, { qtyHave: 120, state: 'home' });
    const second = applyReceivedShare([still], emptyShareHistory(), confirm(1, [line('rice', 20)]));
    const kept = second.items.find((entry) => entry.food === 'rice');
    expect(kept?.amount).toBe(100);
    expect(kept?.qtyHave).toBe(100);
    expect(kept?.state).toBe('home');
  });

  it('refuses an older link and lets an explicit add-again sum once', () => {
    const first = applyReceivedShare([], emptyShareHistory(), confirm(1, [line('rice', 100)]));
    const newer = applyReceivedShare(first.items, first.store, confirm(2, [line('rice', 100)]));
    const stale = applyReceivedShare(newer.items, newer.store, confirm(1, [line('rice', 100)]));
    expect(stale.action).toBe('noop');
    expect(stale.store.rx[0]?.rev).toBe(2);
    expect(amountOf(stale.items, 'rice')).toBe(100);
    const again = applyReceivedShare(
      newer.items,
      newer.store,
      confirm(2, [line('rice', 100)], 'again'),
    );
    expect(again.action).toBe('wrote');
    expect(amountOf(again.items, 'rice')).toBe(200);
    expect(again.store.rx[0]?.rev).toBe(2);
    expect(again.store.rx[0]?.lines?.[0]?.amount).toBe(200);
  });

  it('names the toast for an add, a lower-only change, a removal, and no change', () => {
    const first = applyReceivedShare(
      [],
      emptyShareHistory(),
      confirm(1, [line('rice', 100), line('salmon', 80), line('onion', 20)]),
    );
    expect(receiveToastKind(first)).toBe('updated');
    expect(first.added).toBe(3);
    expect(first.lowered).toBe(0);
    expect(first.removed).toBe(0);

    const lower = applyReceivedShare(
      first.items,
      first.store,
      confirm(2, [line('rice', 100), line('salmon', 40), line('onion', 20)]),
    );
    expect(lower.added).toBe(0);
    expect(lower.lowered).toBe(1);
    expect(lower.removed).toBe(0);
    expect(amountOf(lower.items, 'salmon')).toBe(40);
    expect(receiveToastKind(lower)).toBe('lowered');

    const removed = applyReceivedShare(
      lower.items,
      lower.store,
      confirm(3, [line('rice', 100), line('salmon', 40)]),
    );
    expect(removed.added).toBe(0);
    expect(removed.lowered).toBe(0);
    expect(removed.removed).toBe(1);
    expect(amountOf(removed.items, 'onion')).toBeUndefined();
    expect(receiveToastKind(removed)).toBe('removed');

    const same = applyReceivedShare(
      removed.items,
      removed.store,
      confirm(4, [line('rice', 100), line('salmon', 40)]),
    );
    expect(same.action).toBe('wrote');
    expect(same.added).toBe(0);
    expect(same.lowered).toBe(0);
    expect(same.removed).toBe(0);
    expect(receiveToastKind(same)).toBe('unchanged');

    const both = applyReceivedShare(
      removed.items,
      removed.store,
      confirm(4, [line('rice', 50)]),
    );
    expect(both.added).toBe(0);
    expect(both.lowered).toBe(1);
    expect(both.removed).toBe(1);
    expect(receiveToastKind(both)).toBe('adjusted');
  });

  it('keeps an at-home line on a version update and does not add it again', () => {
    const first = applyReceivedShare(
      [],
      emptyShareHistory(),
      confirm(1, [line('salmon', 80), line('rice', 100)]),
    );
    const marked = first.items.map((entry) =>
      entry.food === 'salmon'
        ? { ...entry, state: 'home' as const, qtyHave: entry.amount ?? 0 }
        : entry,
    );
    const salmonBefore = marked.find((entry) => entry.food === 'salmon');
    expect(salmonBefore).toMatchObject({ amount: 80, state: 'home', qtyHave: 80 });
    const raised = applyReceivedShare(marked, first.store, {
      ...confirm(2, [line('salmon', 200), line('rice', 140), line('onion', 10)]),
      holdHome: [{ food: 'salmon', unit: 'g' }],
    });
    const salmon = raised.items.find((entry) => entry.food === 'salmon');
    expect(salmon).toMatchObject({
      amount: salmonBefore?.amount,
      state: 'home',
      qtyHave: salmonBefore?.amount,
    });
    expect(amountOf(raised.items, 'rice')).toBe(140);
    expect(amountOf(raised.items, 'onion')).toBe(10);
    expect(raised.added).toBe(2);
    expect(raised.store.rx[0]?.lines?.find((entry) => entry.food === 'salmon')?.amount).toBe(80);

    const dropped = applyReceivedShare(raised.items, raised.store, {
      ...confirm(3, [line('rice', 140)]),
      holdHome: [{ food: 'salmon', unit: 'g' }],
    });
    expect(dropped.items.find((entry) => entry.food === 'salmon')).toMatchObject({
      amount: salmonBefore?.amount,
      state: 'home',
    });
    expect(dropped.removed).toBe(1);
    expect(dropped.items.find((entry) => entry.food === 'onion')).toBeUndefined();

    const hostile = applyReceivedShare(dropped.items, dropped.store, {
      ...confirm(4, [line('rice', 140)]),
      holdHome: [{ food: '__proto__', unit: 'g' }],
    });
    expect(hostile.added).toBe(0);
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
  });

  it('plans a version update so at-home lines stay visible', () => {
    const plan = planReceiveUpdate(
      [line('salmon', 80), line('rice', 100), line('onion', 20)],
      [line('salmon', 200), line('rice', 40)],
      [receiveLineKey('salmon', 'g')],
    );
    expect(plan.rows.find((row) => row.food === 'salmon')).toMatchObject({
      kind: 'home',
      amount: 80,
    });
    expect(plan.rows.find((row) => row.food === 'rice')).toMatchObject({ kind: 'lower' });
    expect(plan.rows.find((row) => row.food === 'onion')).toMatchObject({ kind: 'remove' });
    expect(plan).toMatchObject({ add: 0, raise: 0, lower: 1, remove: 1, home: 1 });
  });

  it('counts an amount increase separately from a new line', () => {
    const plan = planReceiveUpdate(
      [line('rice', 100)],
      [line('rice', 140), line('onion', 10)],
      [],
    );
    expect(plan.rows.find((row) => row.food === 'rice')).toMatchObject({
      kind: 'raise',
      amount: 140,
    });
    expect(plan.rows.find((row) => row.food === 'onion')).toMatchObject({ kind: 'add', amount: 10 });
    expect(plan).toMatchObject({ add: 1, raise: 1, lower: 0, remove: 0, home: 0 });
  });

  it('rejects a script scheme in a display name and keeps a normal name', () => {
    expect(shareDisplayNameRejected(undefined)).toBe(false);
    expect(shareDisplayNameRejected('Kitchen')).toBe(false);
    const scheme = `${'java'}${'script:'}`;
    expect(shareDisplayNameRejected(`${scheme}alert(1)`)).toBe(true);
    expect(shareDisplayNameRejected(`${'Java'}${'Script:'}alert(1)`)).toBe(true);
    expect(receiveLineKey('salmon', 'g')).toBe('salmon\u0000g');
  });
});
