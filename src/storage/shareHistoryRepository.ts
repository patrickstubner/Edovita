/**
 * Device-only share history repositories (ADR-002, E15c).
 * IndexedDB (and the in-memory test double) only. Not part of plan transfer,
 * full backup export, shopping share, QR, or localStorage.
 * Read failures become an empty sanitized store so a tampered row cannot crash the app.
 * Write failures are generic G1 codes and do not echo names, ids, or payloads.
 */

import {
  emptyShareHistory,
  recordShare as recordShareHistory,
  rxRecord as rxRecordHistory,
  sanitizeStore,
  type ShareHistoryStore,
  type ShareRecordInput,
  type ShareRecordResult,
} from '../domain/index.ts';
import type { EdovitaDb } from './db.ts';
import { toGenericStorageError } from './errors.ts';
import type { ShareHistoryRepository } from './repositories.ts';

function snapshotInfo(info: ShareRecordInput): ShareRecordInput {
  return {
    kind: info.kind,
    tk: info.tk,
    label: info.label,
    from: info.from,
    h: info.h,
    now: info.now,
  };
}

export class DexieShareHistoryRepository implements ShareHistoryRepository {
  private readonly db: EdovitaDb;

  constructor(db: EdovitaDb) {
    this.db = db;
  }

  async get(): Promise<ShareHistoryStore> {
    try {
      const row = await this.db.shareHistory.get('current');
      if (!row) {
        return emptyShareHistory();
      }
      return sanitizeStore(row.value);
    } catch {
      return emptyShareHistory();
    }
  }

  async recordShare(info: ShareRecordInput): Promise<ShareRecordResult> {
    const snapshot = snapshotInfo(info);
    try {
      return await this.db.transaction('rw', this.db.shareHistory, async () => {
        const row = await this.db.shareHistory.get('current');
        const current = row ? sanitizeStore(row.value) : emptyShareHistory();
        const result = recordShareHistory(current, snapshot);
        const stored = sanitizeStore(result.store);
        await this.db.shareHistory.put({ key: 'current', value: stored });
        return { store: sanitizeStore(stored), entry: result.entry };
      });
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async rxRecord(sid: string, rev: number): Promise<ShareHistoryStore> {
    try {
      return await this.db.transaction('rw', this.db.shareHistory, async () => {
        const row = await this.db.shareHistory.get('current');
        const current = row ? sanitizeStore(row.value) : emptyShareHistory();
        const next = rxRecordHistory(current, sid, rev);
        const stored = sanitizeStore(next);
        await this.db.shareHistory.put({ key: 'current', value: stored });
        return sanitizeStore(stored);
      });
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async replace(raw: unknown): Promise<void> {
    const stored = sanitizeStore(raw);
    try {
      await this.db.shareHistory.put({ key: 'current', value: stored });
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async clear(): Promise<void> {
    try {
      await this.db.shareHistory.clear();
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }
}

export class MemoryShareHistoryRepository implements ShareHistoryRepository {
  private raw: ShareHistoryStore = emptyShareHistory();

  async get(): Promise<ShareHistoryStore> {
    return sanitizeStore(this.raw);
  }

  async recordShare(info: ShareRecordInput): Promise<ShareRecordResult> {
    const snapshot = snapshotInfo(info);
    try {
      const result = recordShareHistory(this.raw, snapshot);
      this.raw = result.store;
      return {
        store: sanitizeStore(result.store),
        entry: result.entry,
      };
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async rxRecord(sid: string, rev: number): Promise<ShareHistoryStore> {
    try {
      const next = rxRecordHistory(this.raw, sid, rev);
      this.raw = next;
      return sanitizeStore(next);
    } catch (err) {
      throw toGenericStorageError(err, 'write');
    }
  }

  async clear(): Promise<void> {
    this.raw = emptyShareHistory();
  }

  /** Restores a snapshot after a failed multi-repository wipe (G2). */
  async replace(raw: unknown): Promise<void> {
    this.raw = sanitizeStore(raw);
  }
}
