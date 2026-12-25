import { describe, expect, it } from '@rstest/core';
import { listRecipes } from '../catalog/index.ts';
import { addDaysIso, todayIso } from './plan.ts';
import {
  mergeSharedPlanDays,
  sharedPlanDaysFromHistory,
  sharedPlanDaysFromReceived,
} from './sharedPlanDays.ts';

const KNOWN = new Set(listRecipes().map((recipe) => recipe.id));
const NOW = new Date(2026, 10, 25, 10, 0, 0);
const TODAY = todayIso(NOW);

describe('sharedPlanDaysFromHistory', () => {
  it('groups confirmed day meals by date and sender and drops unknown recipes', () => {
    const days = sharedPlanDaysFromHistory(
      {
        from: '',
        labels: [],
        hist: [],
        rx: [
          {
            sid: 'sreceive01',
            rev: 1,
            kind: 'day',
            from: 'Kitchen',
            meals: [
              {
                date: TODAY,
                slot: 'lunch',
                recipeId: 'pho',
                portions: 2,
              },
              {
                date: TODAY,
                slot: 'dinner',
                recipeId: 'not_a_recipe',
                portions: 2,
              },
            ],
          },
        ],
      },
      KNOWN,
      NOW,
    );
    expect(days).toHaveLength(1);
    expect(days[0]?.date).toBe(TODAY);
    expect(days[0]?.senders[0]?.from).toBe('Kitchen');
    expect(days[0]?.senders[0]?.meals).toHaveLength(1);
    expect(days[0]?.senders[0]?.meals[0]?.recipeId).toBe('pho');
  });

  it('drops meals outside the ±400 day window and ignores recipe shares', () => {
    const days = sharedPlanDaysFromHistory(
      {
        from: '',
        labels: [],
        hist: [],
        rx: [
          {
            sid: 'sreceive01',
            rev: 1,
            kind: 'recipe',
            from: 'Kitchen',
            meals: [
              {
                date: TODAY,
                slot: 'dinner',
                recipeId: 'pho',
                portions: 2,
              },
            ],
          },
          {
            sid: 'sreceive02',
            rev: 1,
            kind: 'week',
            from: 'Kitchen',
            meals: [
              {
                date: addDaysIso(TODAY, 401),
                slot: 'dinner',
                recipeId: 'pho',
                portions: 2,
              },
            ],
          },
        ],
      },
      KNOWN,
      NOW,
    );
    expect(days).toEqual([]);
  });

  it('shows a stored day share and does not repeat a sid already in the receive log', () => {
    const received = sharedPlanDaysFromReceived(
      [
        {
          sid: 'sreceive01',
          at: 1,
          token: 'token',
          value: {
            v: 1,
            kind: 'day',
            sid: 'sreceive01',
            rev: 1,
            from: 'Kitchen',
            date: TODAY,
            items: [{ s: 'dinner', r: 'pho', p: 2 }],
          },
        },
      ],
      KNOWN,
      NOW,
    );
    expect(received[0]?.senders[0]?.meals[0]?.recipeId).toBe('pho');
    const merged = mergeSharedPlanDays(received, received);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.senders).toHaveLength(1);
  });

  it('shows a stored dates share on each listed day', () => {
    const received = sharedPlanDaysFromReceived(
      [
        {
          sid: 'sdatesrecv1',
          at: 1,
          token: 'token',
          value: {
            v: 1,
            kind: 'dates',
            sid: 'sdatesrecv1',
            rev: 1,
            from: 'Kitchen',
            dates: [TODAY, addDaysIso(TODAY, 2)],
            items: [
              { i: 0, s: 'dinner', r: 'pho', p: 2 },
              { i: 1, s: 'lunch', r: 'oven_salmon', p: 2 },
            ],
          },
        },
      ],
      KNOWN,
      NOW,
    );
    expect(received.map((day) => day.date)).toEqual([TODAY, addDaysIso(TODAY, 2)]);
    expect(received[1]?.senders[0]?.meals[0]?.recipeId).toBe('oven_salmon');
  });
});
