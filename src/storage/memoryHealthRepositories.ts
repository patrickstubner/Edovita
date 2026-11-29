import {
  DEFAULT_PROFILE,
  ISO_DATE_RE,
  WEIGHT_LOG_MAX_ENTRIES,
  clearStaleKcalConfirmation,
  coerceProfile,
  coerceWeightEntry,
  coerceWeightLog,
  hasForbiddenOwnKey,
  isValidWeightLogDate,
  type Profile,
  type WeightEntry,
} from '../domain/index.ts';
import { StorageOperationError } from './errors.ts';
import type { JournalRepository, ProfileRepository } from './repositories.ts';

function isSafePlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !hasForbiddenOwnKey(value)
  );
}

/** In-memory `ProfileRepository` with full behavioral parity to `DexieProfileRepository`. */
export class MemoryProfileRepository implements ProfileRepository {
  private raw: unknown = undefined;

  constructor(initial?: unknown) {
    if (initial !== undefined) {
      this.raw = structuredClone(initial);
    }
  }

  async getStored(now?: Date): Promise<Profile | null> {
    if (this.raw === undefined) {
      return null;
    }
    return coerceProfile(this.raw, { now });
  }

  async get(now?: Date): Promise<Profile> {
    const stored = await this.getStored(now);
    return stored ?? { ...DEFAULT_PROFILE };
  }

  async set(next: Profile, now?: Date): Promise<Profile> {
    if (!isSafePlainObject(next)) {
      throw new StorageOperationError('storage.error.invalid');
    }
    const previous =
      this.raw !== undefined ? coerceProfile(this.raw, { now }) : null;
    const safe = clearStaleKcalConfirmation(
      previous,
      coerceProfile(next, { now }),
    );
    this.raw = structuredClone(safe);
    return structuredClone(safe);
  }

  async update(patch: Partial<Profile>, now?: Date): Promise<Profile> {
    if (!isSafePlainObject(patch)) {
      throw new StorageOperationError('storage.error.invalid');
    }
    const current = await this.get(now);
    return this.set({ ...current, ...patch }, now);
  }

  async clear(): Promise<void> {
    this.raw = undefined;
  }
}

/** In-memory `JournalRepository` with full behavioral parity to `DexieJournalRepository`. */
export class MemoryJournalRepository implements JournalRepository {
  private readonly weights = new Map<string, unknown>();

  constructor(initial: readonly unknown[] = []) {
    for (const raw of initial) {
      const coerced = coerceWeightEntry(raw);
      if (coerced !== null) {
        this.weights.set(coerced.date, structuredClone(coerced));
      }
    }
    this.enforceCap();
  }

  private enforceCap(): void {
    if (this.weights.size <= WEIGHT_LOG_MAX_ENTRIES) {
      return;
    }
    const keys = [...this.weights.keys()].sort((a, b) => a.localeCompare(b));
    const excess = keys.length - WEIGHT_LOG_MAX_ENTRIES;
    for (let i = 0; i < excess; i += 1) {
      this.weights.delete(keys[i]!);
    }
  }

  async listWeights(now?: Date): Promise<WeightEntry[]> {
    return coerceWeightLog([...this.weights.values()], { now });
  }

  async getWeight(date: string, now?: Date): Promise<WeightEntry | undefined> {
    if (!isValidWeightLogDate(date, now)) {
      return undefined;
    }
    const raw = this.weights.get(date);
    if (raw === undefined) {
      return undefined;
    }
    return coerceWeightEntry(raw, { now }) ?? undefined;
  }

  async putWeight(entry: WeightEntry, now?: Date): Promise<WeightEntry> {
    const safe = coerceWeightEntry(entry, { now });
    if (safe === null) {
      throw new StorageOperationError('storage.error.invalid');
    }
    this.weights.set(safe.date, structuredClone(safe));
    this.enforceCap();
    return structuredClone(safe);
  }

  async replaceWeights(
    entries: readonly WeightEntry[],
    now?: Date,
  ): Promise<WeightEntry[]> {
    if (!Array.isArray(entries) || hasForbiddenOwnKey(entries)) {
      throw new StorageOperationError('storage.error.invalid');
    }
    const safe = coerceWeightLog(entries, { now });
    this.weights.clear();
    for (const item of safe) {
      this.weights.set(item.date, structuredClone(item));
    }
    return safe.map((item) => structuredClone(item));
  }

  async removeWeight(date: string): Promise<void> {
    if (typeof date !== 'string' || !ISO_DATE_RE.test(date)) {
      return;
    }
    this.weights.delete(date);
  }

  async clear(): Promise<void> {
    this.weights.clear();
  }
}
