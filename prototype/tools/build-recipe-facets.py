#!/usr/bin/env python3
"""Edovita prototype: derive recipe filter facets from the app catalog (content/).

Reads   ../content/recipes/*/recipe.json and ../content/foods/foods.json (repo data, no network).
Writes  data/recipe-facets.js for the recipe ids listed in app.js RECIPES (globalThis.EdoRecipeFacets), plus
        the calorie slider bounds globalThis.EdoRecipeKcalBounds = { kcalMin, kcalMax }: min and max kcal per
        serving across all catalog recipes, rounded outwards to a multiple of 50.
Report  --report prints, for all catalog recipes, how many recipes each filter hits (used in FILTERS-SPEC.md).
Usage   python3 tools/build-recipe-facets.py [--report]   (from the prototype/ folder; stdlib only)
"""
import collections, glob, json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROTO = os.path.dirname(HERE)
ROOT = os.path.dirname(PROTO)

# Ingredient flags: food ids from content/foods/foods.json. Preference tags (onion, cilantro, mushrooms, meat)
# come from recipe.preferenceTags so they match the app's existing "dislike" exclusions exactly.
FOOD_FLAGS = {
    'poultry': {'chicken_breast', 'chicken_thigh', 'turkey_breast', 'turkey_mince'},
    'beef': {'beef_mince_lean', 'beef_sirloin', 'beef_steak', 'beef_stew', 'bresaola', 'bundnerfleisch'},
    'pork': {'chorizo', 'ham_cooked', 'pork_mince_lean', 'pork_tenderloin'},
    'fish': {'cod', 'mackerel', 'salmon', 'salt_cod', 'sea_bass', 'smoked_salmon', 'trout_smoked', 'tuna_canned', 'whitefish'},
    'seafood': {'shrimp', 'mussels'},
    'egg': {'eggs'},
    'tofu': {'tofu_firm', 'silken_tofu', 'tempeh'},
    'legumes': {'black_beans', 'chickpea_flour', 'chickpeas', 'edamame', 'green_lentils', 'kidney_beans', 'red_lentils', 'white_beans', 'peas'},
    'cheese': {'cottage_cheese', 'cream_cheese_light', 'feta', 'gruyere', 'halloumi', 'mozzarella', 'paneer', 'parmesan', 'ricotta'},
    'rice': {'basmati_rice', 'brown_rice', 'jasmine_rice', 'risotto_rice', 'sushi_rice'},
    'pasta': {'pasta', 'rice_noodles', 'soba_noodles'},
    'potato': {'potato', 'sweet_potato'},
    'bread': {'bread', 'corn_tortilla', 'crispbread', 'pita', 'rice_cakes', 'whole_wheat_tortilla'},
    'garlic': {'garlic'},
    'spicy': {'chili_flakes', 'chili_fresh', 'gochujang', 'sambal_oelek'},
}
PREF_FLAGS = ['onion', 'cilantro', 'mushrooms', 'meat']
ALLERGENS = ['gluten', 'milk', 'eggs', 'soy', 'fish', 'crustaceans', 'molluscs', 'nuts', 'peanuts', 'sesame', 'mustard', 'celery', 'sulphites']
REGIONS = {
    'europe': ['european', 'italian', 'swiss', 'french', 'greek', 'spanish', 'portuguese', 'nordic', 'mediterranean'],
    'asia': ['japanese', 'indian', 'chinese', 'korean', 'thai', 'vietnamese', 'indonesian'],
    'americas': ['american', 'mexican', 'brazilian', 'peruvian', 'hawaiian'],
    'mena': ['middle_eastern', 'moroccan'],
}
ID_RE = re.compile(r'^[a-z0-9_]{1,40}$')
KCAL_ROUND = 50
EXAMPLE_RANGES = [(100, 300), (200, 400), (300, 500), (350, 600), (400, 600), (500, 700), (600, 800)]


def kcal_of(r):
    return r['nutritionPerServing']['values']['kcal']


def kcal_bounds(recipes):
    ks = [kcal_of(r) for r in recipes]
    return (math.floor(min(ks) / KCAL_ROUND) * KCAL_ROUND, math.ceil(max(ks) / KCAL_ROUND) * KCAL_ROUND)


def load():
    foods = {f['id'] for f in json.load(open(os.path.join(ROOT, 'content/foods/foods.json'), encoding='utf-8'))['foods']}
    for k, s in FOOD_FLAGS.items():
        missing = s - foods
        if missing:
            sys.exit(f'unknown food ids in {k}: {sorted(missing)}')
    out = []
    for f in sorted(glob.glob(os.path.join(ROOT, 'content/recipes/*/recipe.json'))):
        out.append(json.load(open(f, encoding='utf-8')))
    return out


def facets(r):
    fs = {i['food'] for i in r['ingredients']}
    flags = [p for p in PREF_FLAGS if p in r['preferenceTags']]
    flags += [k for k, s in FOOD_FLAGS.items() if fs & s]
    diet = []
    if 'vegetarian' in r['tags'] or 'vegan' in r['tags']:
        diet.append('vegetarian')  # 31 vegan recipes lack the vegetarian tag in the catalog
    if 'vegan' in r['tags']:
        diet.append('vegan')
    # "Without X" is strict: an allergen that still has to be checked counts as present.
    alg = [a for a in ALLERGENS if a in r['allergens'] or a in r['allergensToCheck']]
    return {'f': sorted(flags), 'd': diet, 'a': alg}


def report(recipes):
    v = lambda r, k: r['nutritionPerServing']['values'][k]
    lo, hi = kcal_bounds(recipes)
    rows = []
    C = collections.Counter
    meal = C(r['meal'] for r in recipes)
    rows += [('meal', m, meal[m]) for m in ['breakfast', 'lunch', 'dinner', 'snack']]
    rows.append(('meal', 'lunch+dinner', meal['lunch'] + meal['dinner']))
    rows.append(('kcal', f'data min / max per serving', f'{min(kcal_of(r) for r in recipes)} / {max(kcal_of(r) for r in recipes)}'))
    rows.append(('kcal', f'slider bounds (outwards to {KCAL_ROUND})', f'{lo} / {hi}'))
    rows += [('kcal', f'{a}-{b} kcal (inclusive)', sum(a <= kcal_of(r) <= b for r in recipes)) for a, b in EXAMPLE_RANGES]
    rows += [('time', f'<= {t} min', sum(r['minutes'] <= t for r in recipes)) for t in (15, 30)]
    F = {r['id']: facets(r) for r in recipes}
    rows.append(('diet', 'vegetarian (incl. vegan)', sum('vegetarian' in F[r['id']]['d'] for r in recipes)))
    rows.append(('diet', 'vegan', sum('vegan' in F[r['id']]['d'] for r in recipes)))
    rows.append(('diet', 'protein >= 30 g', sum(v(r, 'protein') >= 30 for r in recipes)))
    for k in PREF_FLAGS + list(FOOD_FLAGS):
        rows.append(('ingredient', k, sum(k in F[r['id']]['f'] for r in recipes)))
    for a in ALLERGENS:
        n = sum(a in F[r['id']]['a'] for r in recipes)
        rows.append(('allergen', f'{a} (contains or to check; "without" keeps {len(recipes) - n})', n))
    for k, l in REGIONS.items():
        rows.append(('region', k, sum(r['cuisine'] in l for r in recipes)))
    print(f'{len(recipes)} recipes')
    for g, k, n in rows:
        print(f'{g:10} {k:55} {n:4}')


def main():
    recipes = load()
    if '--report' in sys.argv:
        report(recipes)
        return
    app = open(os.path.join(PROTO, 'app.js'), encoding='utf-8').read()
    block = app[app.index('var RECIPES = ['):]
    block = block[:block.index('];')]
    ids = re.findall(r"\{ id: '([a-z0-9_]+)'", block)
    by_id = {r['id']: r for r in recipes}
    out = {}
    for i in ids:
        if not ID_RE.match(i) or i not in by_id:
            sys.exit(f'prototype recipe {i!r} is not in content/recipes')
        out[i] = facets(by_id[i])
    lo, hi = kcal_bounds(recipes)
    js = ('/* Generated by tools/build-recipe-facets.py from content/ (app catalog). Do not edit by hand.\n'
          '   f = ingredient flags, d = diet, a = allergens (contains or to check).\n'
          '   EdoRecipeKcalBounds: min/max kcal per serving over all catalog recipes, rounded outwards to 50. */\n'
          'globalThis.EdoRecipeFacets = ' + json.dumps(out, ensure_ascii=True, sort_keys=True, indent=1) + ';\n'
          'globalThis.EdoRecipeKcalBounds = ' + json.dumps({'kcalMin': lo, 'kcalMax': hi}, sort_keys=True) + ';\n')
    open(os.path.join(PROTO, 'data/recipe-facets.js'), 'w', encoding='utf-8').write(js)
    print(f'wrote data/recipe-facets.js ({len(out)} recipes)')


if __name__ == '__main__':
    main()
