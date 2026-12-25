import type {
  MealPlan,
  Profile,
  RecipeId,
  ReceivedAcceptResult,
  ReceivedDocument,
  ReceivedEntry,
  ReceivedShareConfirm,
  ReceivedShareConfirmResult,
  Settings,
  ShareHistoryStore,
  ShareRecordInput,
  ShareRecordResult,
  ShoppingItem,
  WeightEntry,
} from '../domain/index.ts';

export interface WeightDayChange {
  readonly date: string;
  readonly kg: number | null;
  readonly today: string;
}

export interface WeightDayResult {
  readonly entries: WeightEntry[];
  readonly profile: Profile;
  readonly applied: boolean;
  readonly switchedToKeep: boolean;
  readonly restoredLose: boolean;
}

/**
 * Austauschbare Repository-Schnittstellen pro Fachbereich (ADR-002).
 * Implementierungen: Dexie* (Web/PWA), Memory* (Tests), später Sqlite* (Capacitor).
 */

export interface SettingsRepository {
  get(): Promise<Settings>;
  /** Liefert `null`, wenn noch keine Einstellungen explizit gespeichert wurden (H1-Sync). */
  getStored?(): Promise<Settings | null>;
  set(next: Settings): Promise<Settings>;
  update(patch: Partial<Settings>): Promise<Settings>;
  clear(): Promise<void>;
}

/** Local-only health profile repository (G-data, ADR-002 & ADR-004, E17b). */
export interface ProfileRepository {
  /** Returns the coerced stored profile, or `null` when none has been saved yet. */
  getStored(now?: Date): Promise<Profile | null>;
  /** Returns the coerced stored profile, or an empty incomplete `DEFAULT_PROFILE` when none exists. */
  get(now?: Date): Promise<Profile>;
  /** Validates/coerces and saves the profile locally (rejects polluted inputs with generic G1 errors). */
  set(next: Profile, now?: Date): Promise<Profile>;
  /** Applies a partial patch onto the current profile, coerces, and saves locally. */
  update(patch: Partial<Profile>, now?: Date): Promise<Profile>;
  /** Removes the stored profile from local storage. */
  clear(): Promise<void>;
}

/** Local-only weight journal repository (G-data, ADR-002 & ADR-004, E17b). */
export interface JournalRepository {
  /** Lists all weight entries sorted ascending by `date` (`YYYY-MM-DD`). */
  listWeights(now?: Date): Promise<WeightEntry[]>;
  /** Reads a single day's weight entry by `YYYY-MM-DD`, or `undefined` if absent/invalid. */
  getWeight(date: string, now?: Date): Promise<WeightEntry | undefined>;
  /** Writes a weight entry for a local day (last write wins, enforces `WEIGHT_LOG_MAX_ENTRIES`). */
  putWeight(entry: WeightEntry, now?: Date): Promise<WeightEntry>;
  /** Replaces all weight entries atomically (deduplicated per day, sorted, capped). */
  replaceWeights(
    entries: readonly WeightEntry[],
    now?: Date,
  ): Promise<WeightEntry[]>;
  /** Removes a single day's weight entry by `YYYY-MM-DD`. */
  removeWeight(date: string): Promise<void>;
  /** Removes all weight journal entries from local storage. */
  clear(): Promise<void>;
}

export interface ShoppingRepository {
  list(): Promise<ShoppingItem[]>;
  get(id: string): Promise<ShoppingItem | undefined>;
  upsert(item: ShoppingItem): Promise<ShoppingItem>;
  replaceAll(items: readonly ShoppingItem[]): Promise<ShoppingItem[]>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

export interface RatingsRepository {
  getRating(recipeId: RecipeId | string): Promise<number | null>;
  setRating(recipeId: RecipeId | string, stars: number | null): Promise<void>;
  listRatings(): Promise<Record<string, number>>;
  isSaved(recipeId: RecipeId | string): Promise<boolean>;
  setSaved(recipeId: RecipeId | string, saved: boolean): Promise<void>;
  listSaved(): Promise<RecipeId[]>;
  clear(): Promise<void>;
}

export interface PlanRepository {
  get(now?: Date): Promise<MealPlan>;
  set(plan: MealPlan, now?: Date): Promise<MealPlan>;
  clear(): Promise<void>;
}

/** Device-only received shares. Omitted from backup export and plan transfer. */
export interface ReceivedShareRepository {
  /** Sanitized document. Tampered or unreadable data becomes an empty document. */
  get(): Promise<ReceivedDocument>;
  /**
   * Validates and stores a share token. A newer revision replaces that sid.
   * An older or equal revision does not change the stored token.
   * Does not write the meal plan or the shopping list.
   */
  accept(token: string, now: number): Promise<ReceivedAcceptResult>;
  /** Clears the pending landing sid and returns that entry, if it still validates. */
  openPending(): Promise<ReceivedEntry | null>;
  /** Writes a sanitized document. Does not echo the payload on failure. */
  replace(raw: unknown): Promise<void>;
  /** Drops one stored share. Does not retract a take-over already written. */
  remove(sid: string): Promise<ReceivedDocument>;
  /**
   * Drops one shared day. A week share keeps its other days.
   * Does not retract a take-over already written.
   */
  dropDay(sid: string, date: string): Promise<ReceivedDocument>;
  clear(): Promise<void>;
}

/**
 * Device-only share history (E15c). Not part of plan transfer or full backup export.
 * `rxRecord` is for the receive UI to call on confirm.
 */
export interface ShareHistoryRepository {
  /** Sanitized store. Tampered or unreadable data becomes an empty store. */
  get(): Promise<ShareHistoryStore>;
  /** Persists `recordShare`. Does not mutate `info`. */
  recordShare(info: ShareRecordInput): Promise<ShareRecordResult>;
  /** Replace-by-sid receive log. Does not mutate the stored input row in place. */
  rxRecord(sid: string, rev: number): Promise<ShareHistoryStore>;
  /**
   * Writes a sanitized store. Used after a successful encode so a failed
   * encode is not recorded. Does not echo the payload on failure.
   */
  replace(raw: unknown): Promise<void>;
  clear(): Promise<void>;
}

export interface StorageSnapshotPatch {
  readonly settings?: Settings;
  readonly profile?: Profile | null;
  readonly weightLog?: readonly WeightEntry[];
  readonly shopping?: readonly ShoppingItem[];
  readonly ratings?: Readonly<Record<string, number>>;
  readonly saved?: readonly RecipeId[];
  readonly plan?: MealPlan;
}

export interface StorageBundle {
  readonly settings: SettingsRepository;
  readonly profile: ProfileRepository;
  readonly journal: JournalRepository;
  readonly shopping: ShoppingRepository;
  readonly ratings: RatingsRepository;
  readonly plan: PlanRepository;
  readonly shareHistory: ShareHistoryRepository;
  /** Device-only received shares. Omitted from backup export and plan transfer. */
  readonly receivedShares: ReceivedShareRepository;
  /** Ersetzt importierte Bereiche atomar in einer Transaktion (G2 / F1b). */
  applyImport?: (patch: StorageSnapshotPatch, now?: Date) => Promise<void>;
  /**
   * Writes or deletes one weight-log day and may update the profile from the
   * table. Dexie runs this in one transaction (E17f).
   */
  commitWeightDay?: (
    change: WeightDayChange,
    now?: Date,
  ) => Promise<WeightDayResult>;
  /** Saves a profile and records today's weight in the journal. */
  saveProfileWithTodayWeight?: (
    next: Profile,
    today: string,
    now?: Date,
  ) => Promise<Profile>;
  /** Clears all persisted tables atomically in a single transaction (L2 / G2). */
  wipeAll?: () => Promise<void>;
  /**
   * Writes the shopping list and the receive log together.
   * Dexie uses one transaction over both tables. A same-or-older revision
   * in `mode: 'confirm'` does not write.
   */
  confirmReceivedShare: (
    input: ReceivedShareConfirm,
  ) => Promise<ReceivedShareConfirmResult>;
  close?: () => void;
}
