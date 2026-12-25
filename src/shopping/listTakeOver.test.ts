import { describe, expect, it } from '@rstest/core';
import { asFoodId, type ShoppingItem } from '../domain/index.ts';
import {
  applyListTakeOver,
  planListTakeOver,
  shoppingItemsToListShare,
} from './listTakeOver.ts';

function item(
  food: string,
  amount: number,
  unit: ShoppingItem['unit'],
): ShoppingItem {
  return {
    id: `${food}__${unit}`,
    food: asFoodId(food),
    amount,
    unit,
    qtyPlan: 0,
    qtyExtra: amount,
    state: 'open',
    fromRecipes: [],
    addedAt: '2026-12-01T00:00:00.000Z',
  };
}

const known = (id: string) => id === 'eggs' || id === 'salmon' || id === 'potato';

describe('list take-over', () => {
  it('asks keep or add when the same unit is already on the list', () => {
    const plan = planListTakeOver(
      [
        { i: 'eggs', a: 4, u: 'pc' },
        { i: 'salmon', a: 150, u: 'g' },
        { i: 'unknown_food', a: 1, u: 'pc' },
      ],
      [item('eggs', 4, 'pc')],
      known,
    );
    expect(plan.conflicts).toEqual([
      {
        key: 'eggs|pc',
        food: 'eggs',
        unit: 'pc',
        ownAmount: 4,
        sharedAmount: 4,
        sum: 8,
      },
    ]);
    expect(plan.plain).toEqual([{ i: 'salmon', a: 150, u: 'g' }]);
    expect(plan.skipped).toBe(1);
  });

  it('keeps the own amount or adds to the sum, and writes nothing on keep-only', () => {
    const own = [item('eggs', 4, 'pc')];
    const plan = planListTakeOver(
      [
        { i: 'eggs', a: 4, u: 'pc' },
        { i: 'salmon', a: 150, u: 'g' },
      ],
      own,
      known,
    );
    const kept = applyListTakeOver(own, plan, { 'eggs|pc': 'keep' }, '2026-12-02T00:00:00.000Z');
    expect(kept.items.find((row) => row.food === 'eggs')?.amount).toBe(4);
    expect(kept.items.find((row) => row.food === 'salmon')?.amount).toBe(150);
    expect(kept.added).toBe(1);

    const added = applyListTakeOver(own, plan, { 'eggs|pc': 'add' }, '2026-12-02T00:00:00.000Z');
    expect(added.items.find((row) => row.food === 'eggs')?.amount).toBe(8);
    expect(added.added).toBe(2);
  });

  it('builds share lines from catalog g/ml/pc rows and omits other units', () => {
    const lines = shoppingItemsToListShare(
      [item('eggs', 4, 'pc'), item('potato', 200, 'g'), item('salmon', 1, 'tbsp')],
      known,
    );
    expect(lines).toEqual([
      { i: 'eggs', a: 4, u: 'pc' },
      { i: 'potato', a: 200, u: 'g' },
    ]);
  });
});
