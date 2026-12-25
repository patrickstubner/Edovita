import {
  deriveRecipeFacets,
  matchesFilter,
  type FilterRecipe,
  type Recipe,
  type RecipeFilterState,
} from '../domain/index.ts';

export function toFilterRecipe(recipe: Recipe, saved: boolean): FilterRecipe {
  const facets = deriveRecipeFacets({
    ingredients: recipe.ingredients,
    preferenceTags: recipe.preferenceTags,
    tags: recipe.tags,
    allergens: recipe.allergens,
    allergensToCheck: recipe.allergensToCheck,
  });
  return {
    meal: recipe.meal,
    kcal: recipe.nutritionPerServing.values.kcal,
    min: recipe.minutes,
    p: recipe.nutritionPerServing.values.protein,
    cui: recipe.cuisine,
    saved,
    ai: recipe.antiInflammatory?.status,
    f: facets.f,
    d: facets.d,
    a: facets.a,
  };
}

export function recipeMatches(
  recipe: Recipe,
  state: RecipeFilterState,
  saved: boolean,
  onlyIds: ReadonlySet<string> | null,
): boolean {
  if (onlyIds && !onlyIds.has(recipe.id)) {
    return false;
  }
  return matchesFilter(toFilterRecipe(recipe, saved), state);
}
