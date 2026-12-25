import { useMemo } from 'react';
import { getRecipeText, listRecipes, rankRecipes, recipeMatches } from '../catalog/index.ts';
import type { Recipe, RecipeFilterState } from '../domain/index.ts';
import { useI18n } from './useI18n.ts';
import { useRatings } from './useRatings.ts';

export interface RecipesQuery {
  readonly filters: RecipeFilterState;
  /** Null means no sender filter. An empty set matches nothing. */
  readonly recipeIds: ReadonlySet<string> | null;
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
 * Filters and ranks the recipe list. Missing translations stay marked;
 * the recipe id is shown instead of falling back to English.
 */
export function useRecipes(query: RecipesQuery): readonly RankedRecipeItem[] {
  const { lang } = useI18n();
  const { ratings, saved, getRating, isSaved } = useRatings();

  return useMemo(() => {
    const savedSet = new Set<string>(saved);
    const filtered = listRecipes().filter((recipe) =>
      recipeMatches(recipe, query.filters, savedSet.has(recipe.id), query.recipeIds),
    );
    const ranked = rankRecipes(
      filtered,
      ratings,
      savedSet,
      {},
      query.budgetFitIds,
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
    query.budgetFitIds,
    query.filters,
    query.recipeIds,
    getRating,
    isSaved,
    lang,
    ratings,
    saved,
  ]);
}
