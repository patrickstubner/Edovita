/**
 * Device-only received-share repositories (issue #128).
 * IndexedDB (and the in-memory test double) only. Not part of plan transfer,
 * full backup export, shopping share, QR, or localStorage.
 * Every read re-validates tokens. Write failures are generic G1 codes and do
 * not echo names, ids, or payloads.
 */

import {
  acceptReceived,
  dropReceivedDay,
  emptyReceivedDocument,
  persistedReceived,
  removeReceived,
  sanitizeReceivedDocument,
  type ReceivedAcceptResult,
  type ReceivedDocument,
  type ReceivedEntry,
} from '../domain/index.ts';
import type { EdovitaDb } from './db.ts';
import { toGenericStorageError } from './errors.ts';
import type { ReceivedShareRepository } from './repositories.ts';

function readRow(value: unknown): ReceivedDocument {
  return sanitizeReceivedDocument(value);
}

export class DexieReceivedShareRepository implements ReceivedShareRepository {
  private readonly db: EdovitaDb;

  constructor(db: EdovitaDb) {
    this.db = db;
  }

  async get(): Promise<ReceivedDocument> {
    try {
      const row = await this.db.receivedShares.get('current');
      if (!row) {
        return emptyReceivedDocument();
      }
      return readRow(row.value);
    } catch {
      return emptyReceivedDocument();
    }
  }

  async accept(token: string, now: number): Promise<ReceivedAcceptResult> {
    try {
      return await this.db.transaction('rw', this.db.receivedShares, async () => {
        const row = await this.db.receivedShares.get('current');
        const current = row ? readRow(row.value) : emptyReceivedDocument();
        const result = acceptReceived(current, token, now);
        if (!result.ok) {
          return result;
        }
        const stored = persistedReceived(result.document);
        await this.db.receivedShares.put({ key: 'current', value: stored });
        return { ok: true, status: result.status, document: readRow(stored) };
      });
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async openPending(): Promise<ReceivedEntry | null> {
    try {
      return await this.db.transaction('rw', this.db.receivedShares, async () => {
        const row = await this.db.receivedShares.get('current');
        const current = row ? readRow(row.value) : emptyReceivedDocument();
        if (!current.landingSid) {
          return null;
        }
        const entry = current.entries.find((item) => item.sid === current.landingSid) ?? null;
        const next = persistedReceived({ ...current, landingSid: null });
        await this.db.receivedShares.put({ key: 'current', value: next });
        return entry;
      });
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async replace(raw: unknown): Promise<void> {
    const stored = persistedReceived(readRow(raw));
    try {
      await this.db.receivedShares.put({ key: 'current', value: stored });
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async remove(sid: string): Promise<ReceivedDocument> {
    try {
      return await this.db.transaction('rw', this.db.receivedShares, async () => {
        const row = await this.db.receivedShares.get('current');
        const current = row ? readRow(row.value) : emptyReceivedDocument();
        const next = persistedReceived(removeReceived(current, sid));
        await this.db.receivedShares.put({ key: 'current', value: next });
        return readRow(next);
      });
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async dropDay(sid: string, date: string): Promise<ReceivedDocument> {
    try {
      return await this.db.transaction('rw', this.db.receivedShares, async () => {
        const row = await this.db.receivedShares.get('current');
        const current = row ? readRow(row.value) : emptyReceivedDocument();
        const next = persistedReceived(dropReceivedDay(current, sid, date));
        await this.db.receivedShares.put({ key: 'current', value: next });
        return readRow(next);
      });
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async clear(): Promise<void> {
    try {
      await this.db.receivedShares.clear();
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }
}

export class MemoryReceivedShareRepository implements ReceivedShareRepository {
  private raw: unknown = emptyReceivedDocument();

  async get(): Promise<ReceivedDocument> {
    return readRow(this.raw);
  }

  async accept(token: string, now: number): Promise<ReceivedAcceptResult> {
    try {
      const result = acceptReceived(readRow(this.raw), token, now);
      if (!result.ok) {
        return result;
      }
      this.raw = persistedReceived(result.document);
      return { ok: true, status: result.status, document: readRow(this.raw) };
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async openPending(): Promise<ReceivedEntry | null> {
    try {
      const current = readRow(this.raw);
      if (!current.landingSid) {
        return null;
      }
      const entry = current.entries.find((item) => item.sid === current.landingSid) ?? null;
      this.raw = persistedReceived({ ...current, landingSid: null });
      return entry;
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async replace(raw: unknown): Promise<void> {
    try {
      this.raw = persistedReceived(readRow(raw));
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async remove(sid: string): Promise<ReceivedDocument> {
    try {
      const next = persistedReceived(removeReceived(readRow(this.raw), sid));
      this.raw = next;
      return readRow(next);
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async dropDay(sid: string, date: string): Promise<ReceivedDocument> {
    try {
      const next = persistedReceived(dropReceivedDay(readRow(this.raw), sid, date));
      this.raw = next;
      return readRow(next);
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async clear(): Promise<void> {
    this.raw = emptyReceivedDocument();
  }
}
