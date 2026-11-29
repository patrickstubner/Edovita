import {
  DEFAULT_PROFILE,
  DEFAULT_PROFILE_ID,
  KCAL_CUSTOM_MAX,
  KCAL_CUSTOM_STEP,
  KCAL_HARD_FLOOR,
  PACE_GAIN_MAX,
  PACE_LOSE_MAX,
  PACE_RATE_MIN,
  PACE_RATE_STEP,
  WEIGHT_LOG_MAX_ENTRIES,
  WEIGHT_MIN_LOSE_KG,
  checkBirthDate,
  clampNumber,
  clampTargetWeight,
  isLoseBlocked,
  isProfileComplete,
  isSexForCalc,
  isValidHeightCm,
  isValidIsoTimestamp,
  isValidWeightKg,
  isValidWeightLogDate,
  normalizeProteinTarget,
} from './healthPrimitives.ts';
import {
  PROFILE_NAME_CONTROL_RE,
  UNSAFE_TEXT_RE,
  hasForbiddenOwnKey,
  isSafeRecordKey,
} from './schemas.ts';
import {
  GOALS,
  PACES,
  PREFERENCE_TAGS,
  type Goal,
  type Pace,
  type PreferenceTag,
  type Profile,
  type WeightEntry,
} from './types.ts';

export interface CoerceHealthOptions {
  readonly now?: Date;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function ownField(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function coerceGoal(raw: unknown): Goal {
  if (typeof raw === 'string' && (GOALS as readonly string[]).includes(raw)) {
    return raw as Goal;
  }
  return DEFAULT_PROFILE.goal;
}

function coercePace(raw: unknown): Pace {
  if (typeof raw === 'string' && (PACES as readonly string[]).includes(raw)) {
    return raw as Pace;
  }
  return DEFAULT_PROFILE.pace;
}

function coerceKcalInBounds(raw: unknown): number | undefined {
  if (
    typeof raw !== 'number' ||
    !Number.isFinite(raw) ||
    raw < KCAL_HARD_FLOOR ||
    raw > KCAL_CUSTOM_MAX
  ) {
    return undefined;
  }
  const snapped = Math.round(raw / KCAL_CUSTOM_STEP) * KCAL_CUSTOM_STEP;
  return clampNumber(snapped, KCAL_HARD_FLOOR, KCAL_CUSTOM_MAX);
}

/**
 * Strips C0/C1 control characters and Unicode bidi control characters (U+200E/U+200F,
 * U+202A-U+202E, U+2066-U+2069) from a profile display name, trims whitespace,
 * and rejects HTML-significant characters or strings longer than 80 characters (I2).
 */
export function sanitizeProfileName(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const stripped = raw.replace(PROFILE_NAME_CONTROL_RE, '').trim();
  if (stripped.length > 80 || UNSAFE_TEXT_RE.test(stripped)) {
    return '';
  }
  return stripped;
}

function coerceExcludedPreferences(raw: unknown): PreferenceTag[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const allowed = new Set<string>(PREFERENCE_TAGS);
  const seen = new Set<PreferenceTag>();
  const result: PreferenceTag[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && allowed.has(item)) {
      const tag = item as PreferenceTag;
      if (!seen.has(tag)) {
        seen.add(tag);
        result.push(tag);
      }
    }
  }
  return result.length > 0 ? result : undefined;
}

/**
 * Applies the lose-block rule to a profile (BMI under 18.5 or weight under 40 kg).
 * Switches `lose` to `keep`, remembers the previous goal, and restores it when the
 * block lifts. Pregnancy and eating-disorder-risk flags are ignored here.
 * Does not mutate `profile`.
 */
export function enforceLoseGoalGuard(profile: Profile): Profile {
  const weight = profile.currentWeightKg;
  if (weight === undefined || !Number.isFinite(weight)) {
    if (profile.goalBeforeLoseBlock === undefined) {
      return profile;
    }
    const cleared: Profile = { ...profile };
    delete cleared.goalBeforeLoseBlock;
    return cleared;
  }

  const height = profile.heightCm;
  const blocked =
    weight < WEIGHT_MIN_LOSE_KG ||
    (height !== undefined && isLoseBlocked(weight, height));
  const remembered = profile.goalBeforeLoseBlock === 'lose';

  let goal = profile.goal;
  let keepMemory = false;
  if (blocked && goal === 'lose') {
    goal = 'keep';
    keepMemory = true;
  } else if (blocked && goal === 'keep' && remembered) {
    keepMemory = true;
  } else if (!blocked && goal === 'keep' && remembered) {
    goal = 'lose';
    keepMemory = false;
  }

  let pace = profile.pace;
  if (goal === 'keep' && pace === 'custom_rate') {
    pace = 'sustainable';
  }

  const next: Profile = { ...profile, goal, pace };
  if (goal === 'keep') {
    delete next.rateKgPerWeek;
  }
  if (keepMemory) {
    next.goalBeforeLoseBlock = 'lose';
  } else {
    delete next.goalBeforeLoseBlock;
  }
  return next;
}

/**
 * Normalizes any raw profile record through strict allow-lists and E17a health bounds (ADR-002, ADR-004).
 * - Rejects prototype-pollution keys (`hasForbiddenOwnKey`).
 * - Strips bidi and C0/C1 control characters from display names (I2).
 * - Never persists `'na'` for `sexForCalc`, never preserves standalone `age` or `activityLevel`.
 * - Enforces `loseBlocked` (BMI < 18.5 or weight < 40 kg); pregnancy/ED-risk never block `lose`.
 * - Forces `onboardingComplete: false` unless all required fields for calorie math are valid.
 */
export function coerceProfile(
  raw: unknown,
  options?: CoerceHealthOptions,
): Profile {
  if (!isPlainObject(raw) || hasForbiddenOwnKey(raw)) {
    return { ...DEFAULT_PROFILE };
  }

  const now = options?.now;

  const rawId = ownField(raw, 'id');
  const id =
    typeof rawId === 'string' &&
    rawId.length >= 1 &&
    rawId.length <= 80 &&
    isSafeRecordKey(rawId) &&
    !UNSAFE_TEXT_RE.test(rawId)
      ? rawId
      : DEFAULT_PROFILE_ID;

  const name = sanitizeProfileName(ownField(raw, 'name'));

  const rawBirthDate = ownField(raw, 'birthDate');
  let birthDate: string | undefined;
  if (typeof rawBirthDate === 'string') {
    const dob = checkBirthDate(rawBirthDate, now);
    if (dob.ok) {
      birthDate = dob.iso;
    }
  }

  const rawSex = ownField(raw, 'sexForCalc');
  const sexForCalc = isSexForCalc(rawSex) ? rawSex : undefined;

  const rawHeight = ownField(raw, 'heightCm');
  const heightCm =
    typeof rawHeight === 'number' && isValidHeightCm(rawHeight)
      ? Math.round(rawHeight * 10) / 10
      : undefined;

  const goal = coerceGoal(ownField(raw, 'goal'));

  const rawCurrentWeight = ownField(raw, 'currentWeightKg');
  const currentWeightKg =
    typeof rawCurrentWeight === 'number' &&
    isValidWeightKg(rawCurrentWeight, 'keep')
      ? Math.round(rawCurrentWeight * 10) / 10
      : undefined;

  const rawMemory = ownField(raw, 'goalBeforeLoseBlock');
  const goalBeforeLoseBlock = rawMemory === 'lose' ? 'lose' : undefined;

  const rawTargetWeight = ownField(raw, 'targetWeightKg');
  let targetWeightKg: number | undefined;
  if (typeof rawTargetWeight === 'number' && Number.isFinite(rawTargetWeight)) {
    if (heightCm !== undefined) {
      targetWeightKg = clampTargetWeight(rawTargetWeight, heightCm)!;
    } else if (isValidWeightKg(rawTargetWeight, 'keep')) {
      targetWeightKg = Math.round(rawTargetWeight * 10) / 10;
    }
  }

  let pace = coercePace(ownField(raw, 'pace'));
  if (goal === 'keep' && pace === 'custom_rate') {
    pace = 'sustainable';
  }

  const rawRate = ownField(raw, 'rateKgPerWeek');
  let rateKgPerWeek: number | undefined;
  if (
    goal !== 'keep' &&
    typeof rawRate === 'number' &&
    Number.isFinite(rawRate)
  ) {
    const cap = goal === 'gain' ? PACE_GAIN_MAX : PACE_LOSE_MAX;
    const stepped = Math.round(rawRate / PACE_RATE_STEP) * PACE_RATE_STEP;
    rateKgPerWeek =
      Math.round(clampNumber(stepped, PACE_RATE_MIN, cap) * 100) / 100;
  }

  const customKcal = coerceKcalInBounds(ownField(raw, 'customKcal'));

  const rawConfirmedAt = ownField(raw, 'customKcalConfirmedAt');
  const validConfirmedAt =
    customKcal !== undefined && isValidIsoTimestamp(rawConfirmedAt, now)
      ? rawConfirmedAt
      : undefined;
  const validConfirmedAtKcal = coerceKcalInBounds(
    ownField(raw, 'customKcalConfirmedAtKcal'),
  );
  // L1: confirmation requires BOTH a valid non-future timestamp AND a valid confirmed kcal value.
  const hasFullConfirmation =
    validConfirmedAt !== undefined && validConfirmedAtKcal !== undefined;
  const customKcalConfirmedAt = hasFullConfirmation
    ? validConfirmedAt
    : undefined;
  const customKcalConfirmedAtKcal = hasFullConfirmation
    ? validConfirmedAtKcal
    : undefined;

  const rawProtein = ownField(raw, 'proteinTargetG');
  const proteinTargetG = normalizeProteinTarget(
    typeof rawProtein === 'number' ? rawProtein : undefined,
  );

  const rawPregnancy = ownField(raw, 'pregnancySelfReport');
  const pregnancySelfReport =
    typeof rawPregnancy === 'boolean' ? rawPregnancy : undefined;

  const rawEdRisk = ownField(raw, 'eatingDisorderRiskSelfReport');
  const eatingDisorderRiskSelfReport =
    typeof rawEdRisk === 'boolean' ? rawEdRisk : undefined;

  const excludedPreferences = coerceExcludedPreferences(
    ownField(raw, 'excludedPreferences'),
  );

  const profile: Profile = {
    id,
    name,
    goal,
    pace,
    proteinTargetG,
    onboardingComplete: false,
  };

  if (birthDate !== undefined) {
    profile.birthDate = birthDate;
  }
  if (sexForCalc !== undefined) {
    profile.sexForCalc = sexForCalc;
  }
  if (heightCm !== undefined) {
    profile.heightCm = heightCm;
  }
  if (currentWeightKg !== undefined) {
    profile.currentWeightKg = currentWeightKg;
  }
  if (targetWeightKg !== undefined) {
    profile.targetWeightKg = targetWeightKg;
  }
  if (rateKgPerWeek !== undefined) {
    profile.rateKgPerWeek = rateKgPerWeek;
  }
  if (customKcal !== undefined) {
    profile.customKcal = customKcal;
  }
  if (customKcalConfirmedAt !== undefined && customKcalConfirmedAtKcal !== undefined) {
    profile.customKcalConfirmedAt = customKcalConfirmedAt;
    profile.customKcalConfirmedAtKcal = customKcalConfirmedAtKcal;
  }
  if (pregnancySelfReport !== undefined) {
    profile.pregnancySelfReport = pregnancySelfReport;
  }
  if (eatingDisorderRiskSelfReport !== undefined) {
    profile.eatingDisorderRiskSelfReport = eatingDisorderRiskSelfReport;
  }
  if (excludedPreferences !== undefined) {
    profile.excludedPreferences = excludedPreferences;
  }
  if (goalBeforeLoseBlock !== undefined) {
    profile.goalBeforeLoseBlock = goalBeforeLoseBlock;
  }

  const guarded = enforceLoseGoalGuard(profile);
  guarded.onboardingComplete =
    ownField(raw, 'onboardingComplete') === true &&
    isProfileComplete(guarded, now);

  return guarded;
}

/**
 * Clears a carried-over medical-supervision confirmation stamp whenever `customKcal` changes (L1).
 * A freshly supplied confirmation pair on the new `customKcal` is preserved.
 */
export function clearStaleKcalConfirmation(
  previous: Profile | null,
  next: Profile,
): Profile {
  if (
    previous !== null &&
    previous.customKcal !== next.customKcal &&
    next.customKcalConfirmedAt !== undefined &&
    next.customKcalConfirmedAt === previous.customKcalConfirmedAt &&
    next.customKcalConfirmedAtKcal === previous.customKcalConfirmedAtKcal
  ) {
    const cleaned: Profile = { ...next };
    delete cleaned.customKcalConfirmedAt;
    delete cleaned.customKcalConfirmedAtKcal;
    return cleaned;
  }
  return next;
}

/**
 * Normalizes a single daily weight log entry (`{ date, kg }`).
 * Returns `null` when date is invalid/future, weight is outside 25-200 kg, or prototype keys are present.
 */
export function coerceWeightEntry(
  raw: unknown,
  options?: CoerceHealthOptions,
): WeightEntry | null {
  if (!isPlainObject(raw) || hasForbiddenOwnKey(raw)) {
    return null;
  }
  const rawDate = ownField(raw, 'date');
  if (!isValidWeightLogDate(rawDate, options?.now)) {
    return null;
  }
  const rawKg = ownField(raw, 'kg');
  if (typeof rawKg !== 'number' || !isValidWeightKg(rawKg, 'keep')) {
    return null;
  }
  return {
    date: rawDate,
    kg: Math.round(rawKg * 10) / 10,
  };
}

/**
 * Normalizes an array of weight entries:
 * - Drops invalid entries.
 * - Enforces one point per local day (last write wins).
 * - Sorts ascending by `date`.
 * - Caps at `WEIGHT_LOG_MAX_ENTRIES` (730) keeping the most recent entries.
 */
export function coerceWeightLog(
  raw: unknown,
  options?: CoerceHealthOptions,
): WeightEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const byDate = new Map<string, WeightEntry>();
  for (const item of raw) {
    const entry = coerceWeightEntry(item, options);
    if (entry !== null) {
      byDate.set(entry.date, entry);
    }
  }
  const sorted = [...byDate.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  if (sorted.length > WEIGHT_LOG_MAX_ENTRIES) {
    return sorted.slice(sorted.length - WEIGHT_LOG_MAX_ENTRIES);
  }
  return sorted;
}
