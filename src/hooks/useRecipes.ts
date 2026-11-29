import { useMemo } from 'react';
import { getRecipeText, listRecipes, rankRecipes } from '../catalog/index.ts';
import type { Meal, PreferenceTag, Recipe } from '../domain/index.ts';
import { useI18n } from './useI18n.ts';
import { useRatings } from './useRatings.ts';

export interface RecipesFilterState {
  readonly meal: Meal | 'all';
  readonly fast: boolean;
  readonly protein: boolean;
  readonly savedOnly: boolean;
  readonly excludePreferences?: readonly PreferenceTag[];
  /** Recipe ids that fit today's remaining kcal. A nudge only; nothing is hidden. */
  readonly budgetFitIds?: ReadonlySet<string>;
}

export interface RankedRecipeItem {
  readonly recipe: Recipe;
  readonly title: string;
  readonly missingText: boolean;
  readonly rating: number | null;
  readonly saved: boolean;
}

/**
 * Filtert und sortiert die Rezeptliste mit Vielfalt-Ranking (`rankRecipes`)
 * anhand von Mahlzeit, Eigenschaften, Vorlieben-Ausschluss, Bewertungen und Merkliste.
 * Kein stiller Fallback auf Englisch (F2): bei fehlender Übersetzung wird
 * `missingText: true` markiert und die Rezept-ID statt englischem Text gezeigt.
 */
export function useRecipes(filter: RecipesFilterState): readonly RankedRecipeItem[] {
  const { lang } = useI18n();
  const { ratings, saved, getRating, isSaved } = useRatings();

  return useMemo(() => {
    const savedSet = new Set<string>(saved);
    const filtered = listRecipes({
      meal: filter.meal,
      fast: filter.fast,
      protein: filter.protein,
      savedOnly: filter.savedOnly,
      savedIds: savedSet,
      excludePreferences: filter.excludePreferences,
    });
    const ranked = rankRecipes(
      filtered,
      ratings,
      savedSet,
      {},
      filter.budgetFitIds,
    );

    return ranked.map((recipe) => {
      const text = getRecipeText(recipe.id, lang);
      return {
        recipe,
        title: text?.title ?? recipe.id,
        missingText: text === undefined,
        rating: getRating(recipe.id),
        saved: isSaved(recipe.id),
      };
    });
  }, [
    filter.budgetFitIds,
    filter.excludePreferences,
    filter.fast,
    filter.meal,
    filter.protein,
    filter.savedOnly,
    getRating,
    isSaved,
    lang,
    ratings,
    saved,
  ]);
}
