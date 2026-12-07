# Recipe filters v2 (prototype)

**Refs:** [#129](https://github.com/patrickstubner/Edovita/issues/129). **Branch:** `proto/recipe-filters-v2`. **UI language:** German. **Catalog analysed:** all 200 recipes in `content/recipes/*/recipe.json` (app catalog, 7 December 2026). **Prototype list:** the existing 15 recipes in `app.js`, tagged with facets generated from that catalog (`tools/build-recipe-facets.py` → `data/recipe-facets.js`).

This document is the design reference for the prototype and, later, for the app. The prototype does not change `src/`.

## Open decisions (defaults chosen)

These three points are still open for the owner. The prototype ships with the recommended defaults:

1. **Lunch and dinner stay separate, with multi-select.** Tapping both shows both (120 of 200 recipes). They are not merged into a single «Hauptmahlzeit» slot. See [Lunch versus dinner](#lunch-versus-dinner).
2. **Persist only exclusions on the device.** Allergies («without …») and ingredient-group excludes («Ohne …») are written to `localStorage` key `edovita.filters.exclusions.v1` after Apply, Remove or Reset, and are re-loaded through `sanitize` then `exclusionsOnly` (allow-listed keys and values only, 2 048-byte cap, invalid payloads discarded). Meal, calories, time, properties, cuisine includes, «with …» includes, the sender filter and paused flags stay in the session and are not stored.
3. **Cuisine uses four regions**, not all 23 individual cuisines: Europe (85), Asia (58), Americas (44), Middle East and North Africa (13).

## Lunch versus dinner

The catalog has 54 lunch and 66 dinner recipes (plus 45 breakfast and 35 snacks).

| | Lunch (54) | Dinner (66) |
|---|---:|---:|
| Calories (median, range) | 465 kcal (273–671) | 574 kcal (350–800) |
| Time (median) | 25 min | 30 min |
| Protein (median) | 36 g | 42 g |
| Salad / bowl / wrap / sandwich | 31 | 1 |
| Soups | 10 | 0 |
| Over 600 kcal | 5 | 27 |
| 35 minutes or more | 9 | 28 |

**Rule of thumb:** lunch is more often cold and lighter (salads, bowls, wraps, soups); dinner is more often cooked, warm and larger (curry, oven, wok, stew).

**Overlap:** 53 of 66 dinners sit inside the lunch calorie range, and 47 of 54 lunches sit inside the dinner range. The labels are a hint («rather light» vs «rather filling»), not a hard split.

**How the plan uses the slots today (app, not changed here):** automatic planning already places a lunch or dinner recipe in either lunch or dinner (`slotTargetsFor` in `src/shopping/planShop.ts`). The manual picker on a lunch slot, however, only offers lunch and snacks (`src/pages/PlanPage.tsx`), not dinners. That inconsistency is a follow-up, below.

**Default:** keep the two meal types, and let the user pick both at once.

## Combinatorics

- **Tri-state chips** (ingredient groups): neutral → include («Mit …») → exclude («Ohne …») → neutral. One tap each.
- **Allergens:** exclude-only («Ohne …»). Strict: an allergen that is still listed under `allergensToCheck` counts as present, so «without gluten» also hides recipes that still need a gluten check.
- **Meal, calories, time, properties, cuisine:** include-only. Calories and time are a single upper limit (tap again to clear). Meal and cuisine are multi-select.
- **Within a group, includes are OR** (any of the selected meals, any of the selected regions, any included item in the same ingredient group).
- **Properties are AND** (vegetarian and high-protein must both match).
- **Excludes always remove** a recipe that has the excluded item, even if another include in the same group would have kept it.
- **Across groups: AND.**
- **Paused chips** stay visible and struck through but are ignored by the matcher. Editing a paused filter in the sheet resumes it. Pause is session-only and is not persisted.
- Only attributes that already exist on the catalog are offered. See [Data that would need new fields](#data-that-would-need-new-fields).

## Filter groups and catalog counts (200 recipes)

Counts are «how many recipes this filter hits». For allergens the number in brackets is how many recipes remain if that allergen is excluded.

### Meal (multi-select)

| Filter | Hits |
|---|---:|
| Breakfast | 45 |
| Lunch | 54 |
| Dinner | 66 |
| Snack | 35 |
| Lunch + dinner | 120 |

### Calories per serving (single choice, upper limit)

Presets, not a free slider: the catalog runs from 141 to 800 kcal (median 446).

| Filter | Hits |
|---|---:|
| Up to 300 kcal | 28 |
| Up to 400 kcal | 78 |
| Up to 500 kcal | 127 |
| Up to 600 kcal | 168 |

### Cooking time (single choice, upper limit)

| Filter | Hits |
|---|---:|
| Up to 15 min | 70 |
| Up to 30 min | 161 |

### Properties (AND)

| Filter | Hits |
|---|---:|
| Vegetarian (includes vegan) | 92 |
| Vegan | 31 |
| High protein (30 g+ per serving) | 114 |
| Saved | (user list) |

The prototype treats every vegan recipe as vegetarian, even though 31 vegan recipes in the catalog lack the `vegetarian` tag (see follow-ups).

### Meat, fish and protein (tri-state)

| Filter | Hits |
|---|---:|
| Meat (`preferenceTags`, includes some broth) | 74 |
| Poultry (chicken, turkey) | 45 |
| Beef | 17 |
| Pork | 8 |
| Fish (ingredient) | 27 |
| Shrimp and mussels | 13 |
| Egg | 41 |
| Tofu and tempeh | 24 |
| Legumes | 50 |
| Cheese | 47 |

«Meat» follows the existing `preferenceTags` so it stays aligned with the app’s dislike exclusions. Six recipes tagged `meat` have no mammalian or poultry cut; they pick up the tag from chicken broth (shrimp curry, tofu soups, seafood paella, egg custard). That is consistent for a vegetarian exclude.

### Side (tri-state)

| Filter | Hits |
|---|---:|
| Rice | 48 |
| Pasta and noodles | 14 |
| Potatoes | 19 |
| Bread and wraps | 41 |

### Ingredients and taste (tri-state)

The onion filter is kept. Onions, spring onions, red onions, shallots and leeks are covered by the existing `onion` preference tag (103). Chives alone are not tagged.

| Filter | Hits |
|---|---:|
| Onions | 103 |
| Garlic | 82 |
| Cilantro | 32 |
| Mushrooms | 6 |
| Spicy (chili) | 43 |

Mushrooms are sparse (6 of 200) but are kept because they were already a dislike and matter a lot to people who avoid them.

### Allergies: without … (exclude-only, strict)

| Filter | Contains or to check | Left when excluded |
|---|---:|---:|
| Gluten | 99 | 101 |
| Milk | 100 | 100 |
| Eggs | 41 | 159 |
| Soy | 56 | 144 |
| Fish | 42 | 158 |
| Crustaceans | 16 | 184 |
| Molluscs | 3 | 197 |
| Tree nuts | 13 | 187 |
| Peanuts | 12 | 188 |
| Sesame | 26 | 174 |
| Mustard | 22 | 178 |
| Celery | 46 | 154 |
| Sulphites | 17 | 183 |

### Cuisine (multi-select, four regions)

| Filter | Hits |
|---|---:|
| Europe | 85 |
| Asia | 58 |
| Americas | 44 |
| Middle East and North Africa | 13 |

### From \<name\>

Unchanged from variant E: sender filter for received shares, Recipes / Plan / Shopping list. Not persisted.

## UI

- A **filter icon** (44×44 or larger) opens the sheet. A **count badge** shows how many filters are active (paused chips are not counted).
- The sheet is a bottom sheet almost full-screen (`94dvh`), with a scrolling body and a sticky footer: **Reset** and **Show N recipes** (or «No matches – apply anyway»). Edits go to a draft; Apply commits, while Close, Escape and the backdrop discard the draft. A visually hidden live region announces the match count as the draft changes.
- Selected filters appear as **compact chips above the list**, next to the icon. Include chips are green, exclude chips are red. Tapping the label pauses (struck through); X removes. From a sixth chip onwards the bar shows four chips plus a **+N** button that reopens the sheet.
- **Empty result:** a status card explains that the filters hid everything, and offers **Reset all filters**.
- **Accessibility:** every control in the sheet and on the chip bar is at least 44×44 CSS pixels and has an accessible name. Tri-state chips expose the state in `aria-label` («Zwiebeln: ohne»). Focus is trapped in the dialog, Escape closes it, and focus returns to the filter button. The list empty state uses `role="status"`.
- **Plan and Shopping list** keep the sender-only sheet from variant E. The richer groups apply to Recipes now; the same chip bar, pause, remove and (later) persistence pattern should be reused when Plan and Shopping grow filters, as described in #129.

## Persistence

- Storage key: `edovita.filters.exclusions.v1` (device `localStorage`, with an in-memory fallback if storage is unavailable).
- Written payload: `{ v: 1, tri: { <item>: "out", … }, allergen: { <id>: true, … } }` only.
- On load: `JSON.parse` inside try/catch, length cap 2 048, then `sanitize` (allow-list) then `exclusionsOnly`. Anything else, including prototype-pollution keys, unknown items, `'in'` values, meal, calories, time, paused flags, is dropped. A failed parse removes the key.
- Reset all, or removing the last exclusion, deletes the key.
- A paused exclusion stays stored; after a reload it comes back active (pause is session-only).

## Prototype files

| Path | Role |
|---|---|
| `filter-core.js` | Pure model: state, sanitize, exclusions, matcher. Loaded in the browser and in Node tests. |
| `tests/filter-core.test.mjs` | 14 `node:test` cases (combinatorics, pause, sanitize, exclusions). |
| `data/recipe-facets.js` | Generated facets for the 15 prototype recipe ids. |
| `tools/build-recipe-facets.py` | Rebuilds the facets from `content/` (`--report` prints the 200-recipe counts). |
| `receive-e.js` / `receive-e.css` | Sheet, chips, badge, persistence wiring. |
| `app.js` | Passes `kcal` and `cui` into the matcher; empty-state reset button. |

No new runtime dependencies, no `innerHTML`, no inline styles, CSP unchanged, no network calls.

## Data that would need new fields

Not offered until the catalog has them: equipment (oven, wok, no cooking), hot vs cold, cost, child-friendly, season, difficulty.

## Follow-ups for the app (not in this prototype)

Do not change `src/` in this branch. Track separately:

1. **Data: 31 vegan recipes lack the `vegetarian` tag.** The catalog has 31 vegan recipes whose `tags` are only `vegan` (for example `baked_falafel_bowl`, `lentil_curry`, `hummus_wrap`). A `tag === 'vegetarian'` filter in the app (`listRecipes`) will miss them. The prototype already treats vegan as a subset of vegetarian. Fix the tags (or the matcher) in the content pipeline.
2. **Plan slot picker hides dinners on a lunch slot.** `src/pages/PlanPage.tsx` (around the `pickOptions` filter) keeps only `r.meal === filter \|\| r.meal === 'snack'` when adding to lunch, so a dinner recipe cannot be planned at lunch even though automatic planning already allows both slots. After this filter work, the picker should offer lunch and dinner for either slot, matching `slotTargetsFor`.
