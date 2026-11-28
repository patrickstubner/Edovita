/* Edovita prototype: demo data for sharing recipes and plans.
   Invented amounts per serving for the 15 prototype recipes. Ingredient names come from the
   `ing.<id>` UI keys. No personal data. Loaded in the browser (window.EdoShareData) and in Node tests. */
(function (root) {
  'use strict';

  // Ingredient -> shopping group (veg | dairy | fishmeat | pantry).
  var ING_GROUP = {
    broccoli: 'veg', potato: 'veg', pepper: 'veg', onion: 'veg', carrot: 'veg', lettuce: 'veg', cucumber: 'veg',
    apple: 'veg', berries: 'veg', tomato: 'veg', spinach: 'veg', mushroom: 'veg', bok_choy: 'veg',
    yogurt: 'dairy', eggs: 'dairy',
    salmon: 'fishmeat', chicken: 'fishmeat', beef: 'fishmeat', shrimp: 'fishmeat',
    quinoa: 'pantry', chickpeas: 'pantry', olive_oil: 'pantry', rice: 'pantry', noodles: 'pantry', oats: 'pantry',
    nuts: 'pantry', lentils: 'pantry', bread: 'pantry', coconut_milk: 'pantry', polenta: 'pantry', tortilla: 'pantry',
    hummus: 'pantry', beans: 'pantry', miso: 'pantry'
  };

  // Recipe id -> [{ i: ingredient id, a: amount per serving, u: g | ml | pc }]
  var RECIPE_ING = {
    oven_salmon: [{ i: 'salmon', a: 150, u: 'g' }, { i: 'broccoli', a: 150, u: 'g' }, { i: 'potato', a: 200, u: 'g' }, { i: 'olive_oil', a: 10, u: 'ml' }],
    quinoa_pan: [{ i: 'quinoa', a: 70, u: 'g' }, { i: 'chickpeas', a: 100, u: 'g' }, { i: 'pepper', a: 80, u: 'g' }, { i: 'onion', a: 0.5, u: 'pc' }, { i: 'olive_oil', a: 10, u: 'ml' }],
    thai_curry: [{ i: 'chicken', a: 150, u: 'g' }, { i: 'rice', a: 80, u: 'g' }, { i: 'pepper', a: 80, u: 'g' }, { i: 'coconut_milk', a: 100, u: 'ml' }],
    pho: [{ i: 'beef', a: 120, u: 'g' }, { i: 'noodles', a: 80, u: 'g' }, { i: 'onion', a: 0.5, u: 'pc' }, { i: 'carrot', a: 50, u: 'g' }],
    summer_rolls: [{ i: 'shrimp', a: 100, u: 'g' }, { i: 'noodles', a: 40, u: 'g' }, { i: 'lettuce', a: 40, u: 'g' }, { i: 'cucumber', a: 60, u: 'g' }, { i: 'carrot', a: 40, u: 'g' }],
    birchermuesli: [{ i: 'oats', a: 50, u: 'g' }, { i: 'yogurt', a: 100, u: 'g' }, { i: 'apple', a: 0.5, u: 'pc' }, { i: 'nuts', a: 20, u: 'g' }],
    yogurt_bowl: [{ i: 'yogurt', a: 150, u: 'g' }, { i: 'berries', a: 80, u: 'g' }, { i: 'nuts', a: 20, u: 'g' }],
    lentil_curry: [{ i: 'lentils', a: 80, u: 'g' }, { i: 'coconut_milk', a: 100, u: 'ml' }, { i: 'onion', a: 0.5, u: 'pc' }, { i: 'tomato', a: 100, u: 'g' }],
    scrambled_eggs: [{ i: 'eggs', a: 2, u: 'pc' }, { i: 'spinach', a: 60, u: 'g' }, { i: 'bread', a: 60, u: 'g' }],
    chicken_bowl: [{ i: 'chicken', a: 150, u: 'g' }, { i: 'rice', a: 80, u: 'g' }, { i: 'broccoli', a: 80, u: 'g' }, { i: 'carrot', a: 50, u: 'g' }],
    mushroom_polenta: [{ i: 'mushroom', a: 150, u: 'g' }, { i: 'polenta', a: 70, u: 'g' }, { i: 'onion', a: 0.5, u: 'pc' }],
    hummus_wrap: [{ i: 'hummus', a: 60, u: 'g' }, { i: 'tortilla', a: 1, u: 'pc' }, { i: 'cucumber', a: 60, u: 'g' }, { i: 'lettuce', a: 30, u: 'g' }, { i: 'tomato', a: 60, u: 'g' }],
    miso_salmon: [{ i: 'salmon', a: 150, u: 'g' }, { i: 'miso', a: 15, u: 'g' }, { i: 'bok_choy', a: 120, u: 'g' }, { i: 'rice', a: 70, u: 'g' }],
    shakshuka: [{ i: 'eggs', a: 2, u: 'pc' }, { i: 'tomato', a: 200, u: 'g' }, { i: 'pepper', a: 80, u: 'g' }, { i: 'onion', a: 0.5, u: 'pc' }],
    burrito_bowl: [{ i: 'beans', a: 100, u: 'g' }, { i: 'rice', a: 70, u: 'g' }, { i: 'pepper', a: 80, u: 'g' }, { i: 'tomato', a: 80, u: 'g' }, { i: 'onion', a: 0.5, u: 'pc' }]
  };

  // Demo week plan (fixed start so the prototype and its screenshots are deterministic).
  // Entries: i = day index, s = slot, r = recipe id, p = portions.
  var DEMO_PLAN = {
    start: '2026-11-30',
    days: 5,
    items: [
      { i: 0, s: 'breakfast', r: 'birchermuesli', p: 2 }, { i: 0, s: 'dinner', r: 'lentil_curry', p: 2 },
      { i: 1, s: 'breakfast', r: 'scrambled_eggs', p: 2 }, { i: 1, s: 'lunch', r: 'chicken_bowl', p: 2 }, { i: 1, s: 'dinner', r: 'oven_salmon', p: 2 },
      { i: 2, s: 'breakfast', r: 'birchermuesli', p: 2 }, { i: 2, s: 'dinner', r: 'thai_curry', p: 2 },
      { i: 3, s: 'lunch', r: 'hummus_wrap', p: 2 }, { i: 3, s: 'dinner', r: 'quinoa_pan', p: 2 },
      { i: 4, s: 'breakfast', r: 'shakshuka', p: 2 }, { i: 4, s: 'dinner', r: 'miso_salmon', p: 2 }
    ]
  };

  var data = { ING_GROUP: ING_GROUP, RECIPE_ING: RECIPE_ING, DEMO_PLAN: DEMO_PLAN };
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
  else root.EdoShareData = data;
})(typeof window !== 'undefined' ? window : globalThis);
