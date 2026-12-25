import { useMemo } from 'react';
import { getRecipe, listRecipes } from '../catalog/index.ts';
import {
  PLAN_SLOTS,
  coercePlanPortions,
  type PlanItem,
} from '../domain/index.ts';
import {
  recipeKcalFitsBudget,
  remainingBudgetKcal,
  suggestPlanAdaptation,
  type AdaptMealInput,
  type AdaptSuggestion,
} from '../health/index.ts';
import { nutrientsForServings, nutrientsPerServing } from '../nutrition/index.ts';
import { usePlan } from './usePlan.ts';
import { useProfile } from './useProfile.ts';
import { useTodayDate } from './useTodayDate.ts';

export interface TodayEnergyState {
  readonly todayKey: string;
  readonly todayItems: readonly PlanItem[];
  readonly suggestion: AdaptSuggestion | null;
  readonly budgetFitIds: ReadonlySet<string>;
}

/**
 * Today's projected kcal versus the stored profile target (E17e).
 * Eaten rows stay inside the plan total. No target is invented when
 * `sexForCalc` is missing. Budget-fit ids are a ranking hint only.
 */
export function useTodayEnergy(): TodayEnergyState {
  const { todayDate, todayKey } = useTodayDate();
  const { profile, targets } = useProfile(todayDate);
  const { plan } = usePlan();

  return useMemo(() => {
    const todayItems = plan.items.filter((item) => item.date === todayKey);
    if (!targets.ok) {
      return {
        todayKey,
        todayItems,
        suggestion: null,
        budgetFitIds: new Set<string>(),
      };
    }

    const filled = new Set(todayItems.map((item) => item.slot));
    const openSlotCount = PLAN_SLOTS.filter((slot) => !filled.has(slot)).length;
    const meals: AdaptMealInput[] = [];
    for (const item of todayItems) {
      const recipe = getRecipe(item.recipeId);
      if (!recipe) {
        continue;
      }
      const portions = coercePlanPortions(item.portions);
      meals.push({
        id: item.id,
        recipeId: item.recipeId,
        slot: item.slot,
        eaten: item.eaten === true,
        portions,
        kcal: nutrientsForServings(recipe, portions, undefined, item.variant).kcal,
        kcalPerServing: nutrientsPerServing(recipe, undefined, item.variant).values.kcal,
      });
    }

    const suggestion = suggestPlanAdaptation({
      goal: profile.goal,
      goalKcal: targets.goalKcal,
      kcalFloor: targets.kcalFloor,
      surplusCapKcal: targets.customKcalMax,
      openSlotCount,
      meals,
    });

    const remaining = remainingBudgetKcal({
      goal: profile.goal,
      goalKcal: targets.goalKcal,
      projectedKcal: suggestion.projectedKcal,
      surplusCapKcal: targets.customKcalMax,
    });
    const budgetFitIds = new Set<string>();
    if (remaining > 0) {
      for (const recipe of listRecipes()) {
        const portions = coercePlanPortions(recipe.servings);
        const kcal = nutrientsForServings(recipe, portions).kcal;
        if (recipeKcalFitsBudget(kcal, remaining)) {
          budgetFitIds.add(recipe.id);
        }
      }
    }

    return { todayKey, todayItems, suggestion, budgetFitIds };
  }, [plan.items, profile.goal, targets, todayKey]);
}
