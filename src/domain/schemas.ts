import { z } from 'zod';
import {
  HEIGHT_MAX_CM,
  HEIGHT_MIN_CM,
  KCAL_CUSTOM_MAX,
  KCAL_HARD_FLOOR,
  PACE_GAIN_MAX,
  PACE_LOSE_MAX,
  PACE_RATE_MIN,
  PROTEIN_MAX_G,
  PROTEIN_MIN_G,
  WEIGHT_LOG_MAX_ENTRIES,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  WEIGHT_MIN_LOSE_KG,
  checkBirthDate,
  isLoseBlocked,
  isProfileComplete,
  isValidIsoTimestamp,
  isValidWeightLogDate,
  minTargetWeight,
} from './healthPrimitives.ts';
import {
  ALLERGENS,
  ANTI_INFLAMMATORY_CHANGE_KINDS,
  ANTI_INFLAMMATORY_HINTS,
  ANTI_INFLAMMATORY_RULES,
  ANTI_INFLAMMATORY_STATUSES,
  CUISINES,
  FOOD_GROUPS,
  GOALS,
  HYMN_IDS,
  MEALS,
  PACES,
  PREFERENCE_TAGS,
  RECIPE_TAGS,
  RECIPE_VARIANTS,
  SEX_FOR_CALC,
  SHOP_STATES,
  TEXT_DIRS,
  UNITS,
  asCuisineId,
  asFoodId,
  asRecipeId,
  type LanguagesRegistry,
} from './types.ts';

// Strikte CSP ohne 'unsafe-eval': Zod-v4-JIT (`new Function`-Probe) global deaktivieren,
// sonst löst bereits die Schema-Initialisierung ein `securitypolicyviolation`-Event aus.
z.config({ jitless: true });

/** Lehnt HTML-Zeichen und ASCII-Steuerzeichen in Inhaltstexten ab (ADR-003, validate.py). */
// eslint-disable-next-line no-control-regex
export const UNSAFE_TEXT_RE = /[<>&"\u0000-\u001F\u007F]/;

/**
 * Shopping-list QR names (E5). The apostrophe stays forbidden here.
 * Share display names use a separate cleaner that keeps U+0027 (E15f).
 */
// eslint-disable-next-line no-control-regex
export const UNSAFE_QR_NAME_RE = /[<>&"'\u0000-\u001F\u007F]/;

/**
 * Rejects HTML-significant characters, C0/C1 control characters (U+0000-U+001F, U+007F-U+009F),
 * and Unicode bidi control characters (U+200E/U+200F, U+202A-U+202E, U+2066-U+2069) in profile names (I2).
 */
export const UNSAFE_PROFILE_NAME_RE =
  // eslint-disable-next-line no-control-regex
  /[<>&"\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

/** Strips C0/C1 control characters and Unicode bidi control characters from profile display names (I2). */
export const PROFILE_NAME_CONTROL_RE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export const FOOD_ID_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
export const RECIPE_ID_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
export const CUISINE_ID_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
export const QR_ID_RE = /^[\w.-]{1,40}$/;

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isSafeRecordKey(key: string): boolean {
  return !FORBIDDEN_PROTO_KEYS.has(key);
}

/**
 * Prüft rekursiv alle eigenen Eigenschaften (`Object.getOwnPropertyNames`)
 * gegen Prototype-Pollution-Schlüssel (`__proto__`, `constructor`, `prototype`).
 */
export function hasForbiddenOwnKey(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasForbiddenOwnKey);
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (!isSafeRecordKey(key)) {
      return true;
    }
    if (hasForbiddenOwnKey(obj[key])) {
      return true;
    }
  }
  return false;
}

export const safeContentStringSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !UNSAFE_TEXT_RE.test(value), {
    message: 'Text enthält unzulässige HTML- oder Steuerzeichen.',
  });

export const foodIdSchema = z
  .string()
  .regex(FOOD_ID_RE, 'Ungültiges FoodId-Format (nur Kleinbuchstaben, Ziffern, _).')
  .refine(isSafeRecordKey, 'Reservierter Schlüsselname nicht zulässig.')
  .transform(asFoodId);

export const recipeIdSchema = z
  .string()
  .regex(RECIPE_ID_RE, 'Ungültiges RecipeId-Format (nur Kleinbuchstaben, Ziffern, _).')
  .refine(isSafeRecordKey, 'Reservierter Schlüsselname nicht zulässig.')
  .transform(asRecipeId);

export const cuisineIdSchema = z
  .enum(CUISINES)
  .transform(asCuisineId);

export const unitSchema = z.enum(UNITS);
export const foodGroupSchema = z.enum(FOOD_GROUPS);
export const allergenSchema = z.enum(ALLERGENS);
export const mealSchema = z.enum(MEALS);
export const recipeTagSchema = z.enum(RECIPE_TAGS);
export const preferenceTagSchema = z.enum(PREFERENCE_TAGS);
export const shopStateSchema = z.enum(SHOP_STATES);

const nonNegativeNumber = z.number().finite().min(0);
const nullableNutrient = nonNegativeNumber.nullable();

export const nutrientsSchema = z.strictObject({
  kcal: nonNegativeNumber,
  fat: nonNegativeNumber,
  satFat: nonNegativeNumber,
  carbs: nonNegativeNumber,
  sugars: nonNegativeNumber,
  fiber: nonNegativeNumber,
  protein: nonNegativeNumber,
  salt: nonNegativeNumber,
});

export const foodNutrientsSchema = z.strictObject({
  kcal: nullableNutrient,
  fat: nullableNutrient,
  satFat: nullableNutrient,
  carbs: nullableNutrient,
  sugars: nullableNutrient,
  fiber: nullableNutrient,
  protein: nullableNutrient,
  salt: nullableNutrient,
});

export const foodSourceSchema = z.strictObject({
  db: z.enum(['CH-NWD', 'USDA']),
  version: z.string().min(1),
  ref: z.union([z.number().int().positive(), z.string().min(1)]),
  name: z.string().min(1),
});

export const foodSchema = z.strictObject({
  id: foodIdSchema,
  group: foodGroupSchema,
  allergens: z.array(allergenSchema),
  allergensToCheck: z.array(allergenSchema),
  per100g: foodNutrientsSchema.nullable(),
  source: foodSourceSchema.nullable(),
  status: z.enum(['ok', 'zu_pruefen']),
  proxy: z.boolean().optional(),
  density: z.number().finite().positive().optional(),
  note: z.string().optional(),
});

export const foodCatalogSourceMetaSchema = z.strictObject({
  name: z.string().min(1),
  license: z.string().min(1),
  file: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'Ungültiger SHA-256-Hash.'),
});

export const foodCatalogFileSchema = z.strictObject({
  format: z.literal(1),
  source: foodCatalogSourceMetaSchema,
  foods: z.array(foodSchema).min(1),
});

export const glossarySchema = z
  .record(z.string(), safeContentStringSchema)
  .refine(
    (obj) => Object.keys(obj).every(isSafeRecordKey),
    'Reservierter Schlüssel im Glossar nicht zulässig.',
  );

export const recipeIngredientSchema = z.strictObject({
  food: foodIdSchema,
  amount: z.number().finite().positive(),
  unit: unitSchema,
  grams: z.number().finite().positive(),
  optional: z.boolean().optional(),
  strained: z.boolean().optional(),
  noteKey: z.string().min(1).optional(),
});

export const nutritionSummarySchema = z.strictObject({
  values: nutrientsSchema,
  isMinimum: z.boolean(),
  notIncluded: z.array(z.string().min(1)),
  proxies: z.array(z.string().min(1)),
  basis: z.string().min(1),
});

/**
 * Prüft eine externe URL strikt auf `https:`, nicht-leeren Hostnamen und fehlende
 * Benutzerdaten (`username`/`password`, F3b gegen `https://user:pw@host`).
 */
export function isSafeHttpsUrl(raw: string): boolean {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.length > 0 &&
      parsed.username === '' &&
      parsed.password === ''
    );
  } catch {
    return false;
  }
}

/**
 * Liefert eine bereinigte `https:`-URL für externe Links oder `null`, falls Schema,
 * Host oder Userinfo (`https://user:pw@host`) unzulässig sind (F3b).
 */
export function sanitizeExternalHttpsUrl(raw: string): string | null {
  if (!isSafeHttpsUrl(raw)) {
    return null;
  }
  try {
    return new URL(raw).href;
  } catch {
    return null;
  }
}

export const httpsUrlSchema = z
  .string()
  .url()
  .refine(
    isSafeHttpsUrl,
    'Quelle muss eine gültige https-URL ohne Benutzerdaten sein.',
  );

export const LANG_CODE_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export const langCodeSchema = z
  .string()
  .min(2)
  .max(16)
  .regex(LANG_CODE_RE, 'Ungültiger Sprachcode.')
  .refine(isSafeRecordKey, 'Reservierter Sprachcode nicht zulässig.');

export const recipeReviewSchema = z.strictObject({
  status: z.enum(['ok', 'zu_pruefen']),
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum muss YYYY-MM-DD sein.'),
  by: z.string().min(1),
  sources: z.array(httpsUrlSchema).min(2),
  open: z.array(z.string().min(1)).optional(),
});

export const antiInflammatoryStatusSchema = z.enum(ANTI_INFLAMMATORY_STATUSES);
export const antiInflammatoryRuleSchema = z.enum(ANTI_INFLAMMATORY_RULES);
export const antiInflammatoryChangeKindSchema = z.enum(
  ANTI_INFLAMMATORY_CHANGE_KINDS,
);
export const antiInflammatoryHintSchema = z.enum(ANTI_INFLAMMATORY_HINTS);

export const antiInflammatoryReasonSchema = z.strictObject({
  rule: antiInflammatoryRuleSchema,
  food: foodIdSchema.optional(),
});

export const antiInflammatoryChangeSchema = z
  .strictObject({
    kind: antiInflammatoryChangeKindSchema,
    fromFood: foodIdSchema.optional(),
    toFood: foodIdSchema.optional(),
    toUnit: unitSchema.optional(),
    amountFactor: z.number().finite().positive().max(4).optional(),
    hint: antiInflammatoryHintSchema,
  })
  .superRefine((data, ctx) => {
    if (data.kind === 'replace') {
      if (!data.fromFood) {
        ctx.addIssue({
          code: 'custom',
          path: ['fromFood'],
          message: 'Replace change requires fromFood.',
        });
      }
      if (!data.toFood) {
        ctx.addIssue({
          code: 'custom',
          path: ['toFood'],
          message: 'Replace change requires toFood.',
        });
      }
      if (data.fromFood && data.toFood && data.fromFood === data.toFood) {
        ctx.addIssue({
          code: 'custom',
          path: ['toFood'],
          message: 'Replace change must target a different food.',
        });
      }
    } else if (data.kind === 'omit') {
      if (!data.fromFood) {
        ctx.addIssue({
          code: 'custom',
          path: ['fromFood'],
          message: 'Omit change requires fromFood.',
        });
      }
      if (data.toFood || data.toUnit || data.amountFactor !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['kind'],
          message: 'Omit change cannot specify toFood, toUnit, or amountFactor.',
        });
      }
    } else if (data.kind === 'reduce') {
      if (!data.fromFood) {
        ctx.addIssue({
          code: 'custom',
          path: ['fromFood'],
          message: 'Reduce change requires fromFood.',
        });
      }
      if (
        data.amountFactor === undefined ||
        data.amountFactor <= 0 ||
        data.amountFactor >= 1
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['amountFactor'],
          message: 'Reduce change requires amountFactor strictly between 0 and 1.',
        });
      }
      if (data.toFood || data.toUnit) {
        ctx.addIssue({
          code: 'custom',
          path: ['toFood'],
          message: 'Reduce change cannot specify toFood or toUnit.',
        });
      }
    } else if (data.kind === 'method') {
      if (
        data.fromFood ||
        data.toFood ||
        data.toUnit ||
        data.amountFactor !== undefined
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['kind'],
          message:
            'Method change cannot specify fromFood, toFood, toUnit, or amountFactor.',
        });
      }
    }
  });

export const antiInflammatoryInfoSchema = z
  .strictObject({
    status: antiInflammatoryStatusSchema,
    reasons: z.array(antiInflammatoryReasonSchema).min(1).max(6),
    changes: z.array(antiInflammatoryChangeSchema).max(6).optional(),
  })
  .superRefine((data, ctx) => {
    const changeCount = data.changes?.length ?? 0;
    if (
      (data.status === 'fits_with_changes' ||
        data.status === 'not_suitable') &&
      changeCount === 0
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['changes'],
        message: `${data.status} requires at least one concrete change hint.`,
      });
    }
    if (data.status === 'fits' && changeCount > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['changes'],
        message: 'fits recipes must not declare changes.',
      });
    }
  });

export const recipeSchema = z.strictObject({
  format: z.literal(1),
  id: recipeIdSchema,
  image: recipeIdSchema.optional(),
  cuisine: cuisineIdSchema,
  meal: mealSchema,
  minutes: z.number().int().positive().max(600),
  servings: z.number().int().min(1).max(12),
  tags: z.array(recipeTagSchema),
  preferenceTags: z.array(preferenceTagSchema).optional(),
  ingredients: z.array(recipeIngredientSchema).min(1),
  steps: z.number().int().min(1).max(50),
  allergens: z.array(allergenSchema),
  allergensToCheck: z.array(allergenSchema),
  nutritionPerServing: nutritionSummarySchema,
  antiInflammatory: antiInflammatoryInfoSchema.optional(),
  review: recipeReviewSchema,
});

export const recipeLocaleTextSchema = z.strictObject({
  title: safeContentStringSchema,
  steps: z.array(safeContentStringSchema).min(1),
  adaptedSteps: z.array(safeContentStringSchema).min(1).optional(),
  notes: z.record(z.string(), safeContentStringSchema),
});

export const recipeTitlesSchema = z
  .record(z.string(), safeContentStringSchema)
  .refine(
    (obj) =>
      Object.keys(obj).every(
        (key) => isSafeRecordKey(key) && RECIPE_ID_RE.test(key),
      ),
    'Ungültige oder reservierte Rezept-ID in Rezepttiteln nicht zulässig.',
  );

export const recipeVariantSchema = z.enum(RECIPE_VARIANTS);

export const shoppingItemSchema = z.strictObject({
  id: z.string().min(1).max(80),
  food: foodIdSchema,
  amount: z.number().finite().positive().optional(),
  unit: unitSchema.optional(),
  qtyPlan: z.number().finite().min(0).max(1_000_000).optional(),
  qtyExtra: z.number().finite().min(0).max(1_000_000).optional(),
  qtyHave: z.number().finite().min(0).max(1_000_000).optional(),
  state: shopStateSchema,
  fromRecipes: z.array(recipeIdSchema),
  recipesPlan: z.array(recipeIdSchema).optional(),
  recipesExtra: z.array(recipeIdSchema).optional(),
  recipeAmounts: z
    .record(
      z
        .string()
        .regex(RECIPE_ID_RE, 'Ungültige Rezept-ID in recipeAmounts.')
        .refine(isSafeRecordKey, 'Reservierter Schlüssel nicht zulässig.'),
      z.number().finite().positive(),
    )
    .optional(),
  customLabel: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((value) => !UNSAFE_QR_NAME_RE.test(value), {
      message: 'Bezeichnung enthält unzulässige Zeichen.',
    })
    .optional(),
  variant: recipeVariantSchema.optional(),
  addedAt: z.string().min(1),
});

/**
 * Strict Profile schema (E17b, ADR-002, ADR-004, jitless zod).
 * Rejects `'na'` for `sexForCalc`, standalone `age`, `activityLevel`, out-of-range metrics,
 * blocked `lose` goals, and `onboardingComplete: true` on incomplete profiles.
 */
export function createProfileSchema(now?: Date) {
  return z
    .strictObject({
      id: z
        .string()
        .min(1)
        .max(80)
        .refine(
          (value) => isSafeRecordKey(value) && !UNSAFE_TEXT_RE.test(value),
          'Invalid profile id.',
        ),
      name: z
        .string()
        .trim()
        .max(80)
        .refine(
          (value) => !UNSAFE_PROFILE_NAME_RE.test(value),
          'Profile name contains forbidden characters.',
        ),
      birthDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Birth date must be YYYY-MM-DD.')
        .refine(
          (value) => checkBirthDate(value, now).ok,
          'Birth date is invalid, in the future, or outside 13-110 years.',
        )
        .optional(),
      sexForCalc: z.enum(SEX_FOR_CALC).optional(),
      heightCm: z
        .number()
        .finite()
        .min(HEIGHT_MIN_CM)
        .max(HEIGHT_MAX_CM)
        .optional(),
      currentWeightKg: z
        .number()
        .finite()
        .min(WEIGHT_MIN_KG)
        .max(WEIGHT_MAX_KG)
        .optional(),
      targetWeightKg: z
        .number()
        .finite()
        .min(WEIGHT_MIN_KG)
        .max(WEIGHT_MAX_KG)
        .optional(),
      goal: z.enum(GOALS),
      goalBeforeLoseBlock: z.literal('lose').optional(),
      pace: z.enum(PACES),
      rateKgPerWeek: z
        .number()
        .finite()
        .min(PACE_RATE_MIN)
        .max(PACE_LOSE_MAX)
        .optional(),
      customKcal: z
        .number()
        .finite()
        .min(KCAL_HARD_FLOOR)
        .max(KCAL_CUSTOM_MAX)
        .optional(),
      customKcalConfirmedAt: z
        .string()
        .refine(
          (value) => isValidIsoTimestamp(value, now),
          'Invalid or future confirmation timestamp.',
        )
        .optional(),
      customKcalConfirmedAtKcal: z
        .number()
        .finite()
        .min(KCAL_HARD_FLOOR)
        .max(KCAL_CUSTOM_MAX)
        .optional(),
      proteinTargetG: z.number().finite().min(PROTEIN_MIN_G).max(PROTEIN_MAX_G),
      onboardingComplete: z.boolean(),
      pregnancySelfReport: z.boolean().optional(),
      eatingDisorderRiskSelfReport: z.boolean().optional(),
      excludedPreferences: z
        .array(preferenceTagSchema)
        .max(PREFERENCE_TAGS.length)
        .optional(),
    })
    .superRefine((data, ctx) => {
      if (data.goal === 'lose' && data.currentWeightKg !== undefined) {
        if (
          data.currentWeightKg < WEIGHT_MIN_LOSE_KG ||
          (data.heightCm !== undefined &&
            isLoseBlocked(data.currentWeightKg, data.heightCm))
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['goal'],
            message: 'Weight-loss goal is blocked for current body metrics.',
          });
        }
      }

      if (data.targetWeightKg !== undefined && data.heightCm !== undefined) {
        const minTarget = minTargetWeight(data.heightCm)!;
        if (data.targetWeightKg < minTarget) {
          ctx.addIssue({
            code: 'custom',
            path: ['targetWeightKg'],
            message: 'Target weight cannot be below BMI 18.5 floor.',
          });
        }
      }

      if (data.pace === 'custom_rate' && data.goal === 'keep') {
        ctx.addIssue({
          code: 'custom',
          path: ['pace'],
          message: 'Custom rate is not valid for keep goal.',
        });
      }

      if (data.rateKgPerWeek !== undefined) {
        if (data.goal === 'keep') {
          ctx.addIssue({
            code: 'custom',
            path: ['rateKgPerWeek'],
            message: 'Weekly rate is not valid for keep goal.',
          });
        } else if (
          data.goal === 'gain' &&
          data.rateKgPerWeek > PACE_GAIN_MAX
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['rateKgPerWeek'],
            message: 'Gain rate exceeds safe maximum.',
          });
        }
      }

      const hasConfirmedAt = data.customKcalConfirmedAt !== undefined;
      const hasConfirmedKcal = data.customKcalConfirmedAtKcal !== undefined;
      if (hasConfirmedAt !== hasConfirmedKcal) {
        ctx.addIssue({
          code: 'custom',
          path: [
            hasConfirmedAt
              ? 'customKcalConfirmedAtKcal'
              : 'customKcalConfirmedAt',
          ],
          message:
            'Custom calorie confirmation requires both timestamp and confirmed kcal.',
        });
      }

      if ((hasConfirmedAt || hasConfirmedKcal) && data.customKcal === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['customKcalConfirmedAt'],
          message: 'Confirmation requires customKcal.',
        });
      }

      if (data.onboardingComplete && !isProfileComplete(data, now)) {
        ctx.addIssue({
          code: 'custom',
          path: ['onboardingComplete'],
          message: 'Incomplete profile cannot be marked onboardingComplete.',
        });
      }
    });
}

export const profileSchema = createProfileSchema();

/** Strict local weight log entry schema (one point per YYYY-MM-DD day, 25-200 kg). */
export function createWeightEntrySchema(now?: Date) {
  return z.strictObject({
    date: z
      .string()
      .refine(
        (value) => isValidWeightLogDate(value, now),
        'Weight entry date must be a valid non-future YYYY-MM-DD date.',
      ),
    kg: z.number().finite().min(WEIGHT_MIN_KG).max(WEIGHT_MAX_KG),
  });
}

export const weightEntrySchema = createWeightEntrySchema();

export function createWeightLogSchema(now?: Date) {
  return z.array(createWeightEntrySchema(now)).max(WEIGHT_LOG_MAX_ENTRIES);
}

export const weightLogSchema = createWeightLogSchema();

function isApprovedInRegistry(
  code: string,
  registry: LanguagesRegistry,
): boolean {
  if (
    !isSafeRecordKey(code) ||
    !registry.ui.includes(code) ||
    !Object.hasOwn(registry.meta, code)
  ) {
    return false;
  }
  const meta = registry.meta[code];
  return meta?.active !== false && meta?.legalApproved === true;
}

function isSecondaryInRegistry(
  code: string,
  registry: LanguagesRegistry,
): boolean {
  return isSafeRecordKey(code) && registry.secondary.includes(code);
}

/**
 * Erzeugt das strenge Settings-Schema gebunden an die Sprach-Registry (F1, F3a, E6).
 * - `uiLang`: akzeptiert ausschliesslich aktive und rechtlich freigegebene UI-Sprachen (`active !== false && legalApproved === true`).
 * - `secondLang`: akzeptiert `null` (automatisch), `'none'` (keine) oder Einträge aus `registry.secondary`.
 */
export function createSettingsSchema(registry: LanguagesRegistry) {
  return z.strictObject({
    uiLang: langCodeSchema.refine(
      (code) => isApprovedInRegistry(code, registry),
      'UI-Sprache ist nicht aktiv und freigegeben (active & legalApproved).',
    ),
    secondLang: z
      .union([
        z.literal('none'),
        langCodeSchema.refine(
          (code) => isSecondaryInRegistry(code, registry),
          'Zweitsprache ist nicht in registry.secondary enthalten.',
        ),
      ])
      .nullable(),
    theme: z.enum(['system', 'light', 'dark']),
    sound: z.boolean(),
    hymn: z.enum(HYMN_IDS),
  });
}

export const langMetaSchema = z.strictObject({
  code: langCodeSchema,
  name: safeContentStringSchema,
  englishName: safeContentStringSchema.optional(),
  locale: z.string().min(2).max(16),
  dir: z.enum(TEXT_DIRS),
  active: z.boolean().optional(),
  legalApproved: z.boolean(),
  reviewed: z.boolean(),
});

export const languagesRegistrySchema = z.strictObject({
  fallback: langCodeSchema,
  ui: z.array(langCodeSchema).min(1),
  secondary: z.array(langCodeSchema).min(1),
  meta: z
    .record(z.string(), langMetaSchema)
    .refine(
      (obj) => Object.keys(obj).every(isSafeRecordKey),
      'Reservierter Schlüssel in languages.meta nicht zulässig.',
    ),
});

export const uiLocaleSchema = z
  .record(z.string(), safeContentStringSchema)
  .refine(
    (obj) => Object.keys(obj).every(isSafeRecordKey),
    'Reservierter Schlüssel in UI-Locale nicht zulässig.',
  );

export const planItemSchema = z.strictObject({
  id: z.string().regex(/^p[a-z0-9]{4,20}$/, 'Ungültige Plan-Eintrags-ID.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ungültiges Datum im Plan.'),
  slot: mealSchema,
  recipeId: recipeIdSchema,
  portions: z.number().int().min(1).max(8),
  variant: recipeVariantSchema.optional(),
  eaten: z.boolean().optional(),
});

export const mealPlanSchema = z.strictObject({
  days: z.number().int().min(3).max(7),
  items: z.array(planItemSchema).max(80),
});

/**
 * Erzeugt das strenge Export-Bundle-Schema (Format 1) gebunden an die Sprach-Registry (ADR-002, F1, F3a, E17b).
 */
export function createExportBundleV1Schema(
  registry: LanguagesRegistry,
  now?: Date,
) {
  return z.strictObject({
    format: z.literal(1),
    exportedAt: z.string().min(1),
    data: z.strictObject({
      settings: createSettingsSchema(registry).optional(),
      profile: createProfileSchema(now).nullable().optional(),
      weightLog: createWeightLogSchema(now).optional(),
      shopping: z.array(shoppingItemSchema).max(500).optional(),
      ratings: z
        .record(
          z
            .string()
            .regex(RECIPE_ID_RE, 'Ungültige Rezept-ID in ratings.')
            .refine(isSafeRecordKey, 'Reservierter Schlüssel nicht zulässig.'),
          z.number().int().min(1).max(5),
        )
        .optional(),
      saved: z.array(recipeIdSchema).max(500).optional(),
      plan: mealPlanSchema.optional(),
    }),
  });
}
