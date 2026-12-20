# Recipe filters v2 (prototype)

**Refs:** [#129](https://github.com/patrickstubner/Edovita/issues/129). **Branch:** `proto/recipe-filters-v2`. **UI language:** German. **Catalog analysed:** all 200 recipes in `content/recipes/*/recipe.json` (app catalog, 7 December 2026). **Prototype list:** the existing 15 recipes in `app.js`, tagged with facets generated from that catalog (`tools/build-recipe-facets.py` → `data/recipe-facets.js`).

This document is the design reference for the prototype and, later, for the app. The prototype does not change `src/`.

## Open decisions (defaults chosen)

These three points are still open for the owner. The prototype ships with the recommended defaults:

1. **Lunch and dinner stay separate, with multi-select.** Tapping both shows both (120 of 200 recipes). They are not merged into a single «Hauptmahlzeit» slot. See [Lunch versus dinner](#lunch-versus-dinner).
2. **Persist only exclusions on the device.** Allergies («without …») and ingredient-group excludes («Ohne …») are written to `localStorage` key `edovita.filters.exclusions.v1` after Apply, Remove or Reset, and are re-loaded through `sanitize` then `exclusionsOnly` (allow-listed keys and values only, 2 048-character cap, invalid payloads discarded). Profile dislikes seed excludes and follow the rule in [Persistence](#persistence). Meal, calories, time, properties, cuisine includes, «with …» includes, the sender filter and paused flags stay in the session and are not stored.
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
- **Meal, calories, time, properties, cuisine:** include-only. Calories are a range (see below); time is a single upper limit (tap again to clear). Meal and cuisine are multi-select.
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

### Calories per serving (checkbox + range)

Owner feedback (8 December 2026): replace the fixed caps (up to 300 / 400 / 500 / 600 kcal) with a checkbox «Kalorien eingrenzen» ("Limit calories"). When it is ticked, show «von» ("from") and «bis» ("to"), each with a slider **and** a number field, because a slider alone can be fiddly. The range follows the catalog.

**Data.** The catalog (200 recipes) runs from **141 to 800 kcal** per serving. The slider bounds are these values rounded outwards to a multiple of 50: **kcalMin = 100, kcalMax = 800**. `tools/build-recipe-facets.py` writes them to `data/recipe-facets.js` as `globalThis.EdoRecipeKcalBounds`; `filter-core.js` reads them (fallback 100 / 800 if the file is missing).

**Behaviour.**
- The checkbox is off by default; the two rows are hidden until it is ticked. Ticking shows both rows at the full bounds (100 and 800).
- Each row has an `<input type=range>` (step 10) and an `<input type=number>` (any integer). They stay in sync: moving the slider updates the number field at once; a typed value is shown while typing and committed on **Enter, blur or change**. The slider and the count only change on commit.
- Typed text is valid only if it is 1–6 digits (surrounding spaces allowed). Invalid or empty input reverts to the last valid value on commit. Valid values outside the bounds are clamped to the bounds (20 → 100, 5000 → 800).
- When a number field receives focus (first tap, click or Tab) its whole value is selected, so typing replaces the old value instead of appending. After Enter commits the typed value, the field selects its whole value again, so the next keystroke replaces it. A later tap or click in the already focused field does not select again, so the caret stays where the user taps and single digits can be edited (checked with a mouse click in headless Chrome: 350 + click + 6 → 3560). With emulated touch in headless Chrome, a second tap still replaced the whole value, also on a plain `<input type=number>` without our code; this looks like browser behaviour and is not verified on a real phone.
- **Crossing rule: push, not swap.** The end the user just moved wins and pushes the other end along: von 700 with bis 650 → 700–700; bis 300 with von 700 → 300–300. The value just entered never jumps to the other field.
- Both ends are **inclusive**: 350–600 keeps a recipe with 350 or 600 kcal.
- **No effect** when the checkbox is unticked, or when it is ticked but the range is still the full 100–800. In both cases there is no chip.
- **Chip** above the list: «350–600 kcal». Tapping the label pauses it (struck through, ignored by the matcher, like the other chips). **X** removes it: the checkbox is unticked and the range resets to 100–800.
- Changing a kcal value in the sheet resumes a paused kcal chip (same as the other filters).
- **Not persisted.** Only exclusions are stored; `sanitize` ignores any `kcal` value in stored data (old preset numbers or range objects), so calories start off after a reload.
- Off-step typed values (for example 275) are kept exactly in the model, the number field and the chip. The browser draws the slider thumb on the nearest step of 10; the next slider move snaps to the step grid.
- `aria-valuetext` of a slider uses the value the slider actually shows (read back from the range input after setting it), so for a typed 275 the thumb and the announcement both say 280 kcal. The number field next to it shows the exact typed 275.
- **Reset in the sheet** («Zurücksetzen») replaces the draft with an empty state. The calorie control reads the current draft through a getter, so after Reset the checkbox is off, the rows are hidden and the values are 100–800; a later calorie change in the same sheet is applied. Reset also clears uncommitted text in the number fields, so a late blur cannot write it back (review finding M1, fixed 9 December 2026).
- Accessibility: the checkbox label, both sliders and both number fields have accessible names (de and en); sliders expose `aria-valuetext` («350 kcal»); the rows, sliders and number fields are at least 44 px high; the checkbox input is 26 px but sits inside a 346×44 px label. Keyboard: Tab reaches checkbox → von slider → von field → bis slider → bis field; arrow keys move the sliders; Enter commits the number field and selects the committed value again.

| Example range (inclusive) | Catalog (200) | Prototype list (15) |
|---|---:|---:|
| 100–800 (full, no effect) | 200 | 15 |
| 100–300 | 28 | 2 |
| 200–400 | 72 | 4 |
| 300–500 | 99 | 6 |
| 350–600 | 121 | 9 |
| 400–600 | 91 | 7 |
| 500–700 | 68 | 5 |
| 600–800 | 32 | 4 |

**Prototype kcal values.** The 15 recipes in `app.js` had older demo kcal values (for example `oven_salmon` 480 instead of 721). They were adjusted once, by hand with a script, to `nutritionPerServing.values.kcal` from `content/recipes/<id>/recipe.json`, so the sheet count and the kcal on the recipe cards match the catalog. A Node test (`prototype recipe kcal values equal the app catalog`) fails if they drift apart. Time and protein in `app.js` still differ from the catalog in places; they were not part of this change.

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
- Selected filters appear as **compact chips above the list**, next to the icon. Include chips are green, exclude chips are red. For most chips, tapping the label pauses (struck through); X removes. An allergen chip keeps the label inert: pause is a separate control, spaced away from X, so a tap on the allergen name does not turn the exclusion off. From a sixth chip onwards the bar shows four chips plus a **+N** button that reopens the sheet.
- **Empty result:** a status card explains that the filters hid everything, and offers **Reset all filters**.
- **Accessibility:** every control in the sheet and on the chip bar is at least 44×44 CSS pixels and has an accessible name. Tri-state chips expose the state in `aria-label` («Zwiebeln: ohne»). Focus is trapped in the dialog, Escape closes it, and focus returns to the filter button. The list empty state uses `role="status"`.
- **Plan and Shopping list** keep the sender-only sheet from variant E. The richer groups apply to Recipes now; the same chip bar, pause, remove and (later) persistence pattern should be reused when Plan and Shopping grow filters, as described in #129.

## Persistence

- Storage key: `edovita.filters.exclusions.v1` (device `localStorage`, with an in-memory fallback if storage is unavailable).
- Written payload: `{ v: 1, tri: { <item>: "out", … }, allergen: { <id>: true, … }, dismissed: ["onion", …] }`. `tri` holds **manual** excludes only (a tri-state exclude the user set that is not the current profile seed). `allergen` holds allergen excludes. `dismissed` holds profile dislike tags the user removed. Calories are never written.
- **Profile seeding.** The profile dislikes are `onion`, `cilantro`, `mushrooms`, and `meat`. While Recipes is open, and also while another screen is open, the visible excludes are: current profile dislikes, minus `dismissed`, plus the manual excludes. A new profile tag becomes an exclude. A tag that leaves the profile drops the seeded exclude. Turning a tag off and on again is a new selection, so a chip the user had removed comes back.
- **Reload.** The in-memory session (calories, meals, time, properties, cuisine, «with …» includes, pause, sender) is dropped. Exclusions are derived again from the stored payload and the current profile: current profile dislikes, minus chips the user removed, plus manual exclusions. An older payload without `dismissed` is read as manual excludes only; profile tags inside that older `tri` object were seeds and are not kept as manual excludes.
- On load: `JSON.parse` inside try/catch, length cap 2 048, then an allow-list. Unknown items, `'in'` values, meal, calories, time, paused flags, and prototype-pollution keys are dropped. A failed parse or an over-long payload removes the key.
- The key is deleted when there is no manual exclude and no dismissed profile tag. Removing the last profile chip keeps the key, because `dismissed` is still stored. Reset dismisses every current profile dislike and clears manual excludes.
- A paused exclusion stays stored; after a reload it comes back active (pause is session-only).

## Prototype files

| Path | Role |
|---|---|
| `filter-core.js` | Pure model: state, sanitize, exclusions, matcher. Loaded in the browser and in Node tests. |
| `tests/filter-core.test.mjs` | 23 `node:test` cases (combinatorics, calorie range, pause, sanitize, exclusions, prototype kcal = catalog). |
| `data/recipe-facets.js` | Generated facets for the 15 prototype recipe ids, plus `EdoRecipeKcalBounds` (kcalMin / kcalMax). |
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
