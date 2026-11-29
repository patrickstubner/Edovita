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
import type { EdovitaDb } from './db.ts';
import { StorageOperationError, toGenericStorageError } from './errors.ts';
import type { JournalRepository, ProfileRepository } from './repositories.ts';

function isSafePlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !hasForbiddenOwnKey(value)
  );
}

/**
 * Local-only Dexie/IndexedDB implementation of `ProfileRepository` (ADR-002, ADR-004, E17b).
 * Never writes health data to `localStorage`, never logs health values, and emits only
 * generic G1 `StorageOperationError` codes on failure.
 */
export class DexieProfileRepository implements ProfileRepository {
  private readonly db: EdovitaDb;

  constructor(db: EdovitaDb) {
    this.db = db;
  }

  async getStored(now?: Date): Promise<Profile | null> {
    try {
      const row = await this.db.profile.get('current');
      if (!row) {
        return null;
      }
      return coerceProfile(row.value, { now });
    } catch (err) {
      throw toGenericStorageError(err, 'read');
    }
  }

  async get(now?: Date): Promise<Profile> {
    const stored = await this.getStored(now);
    return stored ?? { ...DEFAULT_PROFILE };
  }

  async set(next: Profile, now?: Date): Promise<Profile> {
    if (!isSafePlainObject(next)) {
      throw new StorageOperationError('storage.error.invalid');
    }
    const coerced = coerceProfile(next, { now });
    try {
      const saved = await this.db.transaction('rw', this.db.profile, async () => {
        const prevRow = await this.db.profile.get('current');
        const previous = prevRow ? coerceProfile(prevRow.value, { now }) : null;
        const safe = clearStaleKcalConfirmation(previous, coerced);
        await this.db.profile.put({ key: 'current', value: safe });
        return safe;
      });
      return structuredClone(saved);
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async update(patch: Partial<Profile>, now?: Date): Promise<Profile> {
    if (!isSafePlainObject(patch)) {
      throw new StorageOperationError('storage.error.invalid');
    }
    const current = await this.get(now);
    return this.set({ ...current, ...patch }, now);
  }

  async clear(): Promise<void> {
    try {
      await this.db.profile.clear();
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }
}

/**
 * Local-only Dexie/IndexedDB implementation of `JournalRepository` (ADR-002, ADR-004, E17b).
 * Enforces one point per local `YYYY-MM-DD` day (last write wins), `WEIGHT_LOG_MAX_ENTRIES` cap,
 * and generic G1 errors without exposing raw weight values or stack traces.
 */
export class DexieJournalRepository implements JournalRepository {
  private readonly db: EdovitaDb;

  constructor(db: EdovitaDb) {
    this.db = db;
  }

  async listWeights(now?: Date): Promise<WeightEntry[]> {
    try {
      const rows = await this.db.weightLog.toArray();
      return coerceWeightLog(rows, { now });
    } catch (err) {
      throw toGenericStorageError(err, 'read');
    }
  }

  async getWeight(date: string, now?: Date): Promise<WeightEntry | undefined> {
    if (!isValidWeightLogDate(date, now)) {
      return undefined;
    }
    try {
      const row = await this.db.weightLog.get(date);
      if (!row) {
        return undefined;
      }
      return coerceWeightEntry(row, { now }) ?? undefined;
    } catch (err) {
      throw toGenericStorageError(err, 'read');
    }
  }

  async putWeight(entry: WeightEntry, now?: Date): Promise<WeightEntry> {
    const safe = coerceWeightEntry(entry, { now });
    if (safe === null) {
      throw new StorageOperationError('storage.error.invalid');
    }
    try {
      await this.db.transaction('rw', this.db.weightLog, async () => {
        await this.db.weightLog.put(safe);
        const keys = await this.db.weightLog.orderBy('date').primaryKeys();
        if (keys.length > WEIGHT_LOG_MAX_ENTRIES) {
          const toDelete = keys.slice(0, keys.length - WEIGHT_LOG_MAX_ENTRIES);
          await this.db.weightLog.bulkDelete(toDelete);
        }
      });
      return structuredClone(safe);
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async replaceWeights(
    entries: readonly WeightEntry[],
    now?: Date,
  ): Promise<WeightEntry[]> {
    if (!Array.isArray(entries) || hasForbiddenOwnKey(entries)) {
      throw new StorageOperationError('storage.error.invalid');
    }
    const safe = coerceWeightLog(entries, { now });
    try {
      await this.db.transaction('rw', this.db.weightLog, async () => {
        await this.db.weightLog.clear();
        if (safe.length > 0) {
          await this.db.weightLog.bulkPut(safe);
        }
      });
      return safe.map((item) => structuredClone(item));
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async removeWeight(date: string): Promise<void> {
    if (typeof date !== 'string' || !ISO_DATE_RE.test(date)) {
      return;
    }
    try {
      await this.db.weightLog.delete(date);
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async clear(): Promise<void> {
    try {
      await this.db.weightLog.clear();
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }
}
