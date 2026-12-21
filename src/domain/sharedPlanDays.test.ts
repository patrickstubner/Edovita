import { describe, expect, it } from '@rstest/core';
import { listRecipes } from '../catalog/index.ts';
import { addDaysIso, todayIso } from './plan.ts';
import { sharedPlanDaysFromHistory } from './sharedPlanDays.ts';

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
});
