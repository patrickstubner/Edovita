/**
 * Confirms a received share into the shopping list and the receive log.
 * Dexie writes both tables in one transaction. There is no manual rollback
 * of a snapshot taken before the write, so a concurrent tab edit is not
 * replaced by a stale list. The memory double applies the same pure plan
 * and restores its own pre-call copies only if the second write throws.
 */

import {
  applyReceivedShare,
  coerceShoppingItem,
  emptyShareHistory,
  sanitizeStore,
  type ReceivedShareConfirm,
  type ReceivedShareConfirmResult,
  type ShoppingItem,
} from '../domain/index.ts';
import type { EdovitaDb } from './db.ts';
import { toGenericStorageError } from './errors.ts';
import type { ShareHistoryRepository, ShoppingRepository } from './repositories.ts';

function coerceList(items: readonly ShoppingItem[]): ShoppingItem[] {
  const valid: ShoppingItem[] = [];
  for (const item of items) {
    const safe = coerceShoppingItem(item);
    if (safe) {
      valid.push(safe);
    }
  }
  return valid;
}

export async function confirmReceivedShareDexie(
  db: EdovitaDb,
  input: ReceivedShareConfirm,
): Promise<ReceivedShareConfirmResult> {
  try {
    return await db.transaction('rw', db.shopping, db.shareHistory, async () => {
      const rows = await db.shopping.toArray();
      const current: ShoppingItem[] = [];
      for (const row of rows) {
        const safe = coerceShoppingItem(row);
        if (safe) {
          current.push(safe);
        }
      }
      const storedRow = await db.shareHistory.get('current');
      const store = storedRow ? sanitizeStore(storedRow.value) : emptyShareHistory();
      const applied = applyReceivedShare(current, store, input);
      if (applied.action === 'noop') {
        return { action: 'noop', items: current, store, added: 0, lowered: 0, removed: 0 };
      }
      const valid = coerceList(applied.items);
      await db.shopping.clear();
      if (valid.length > 0) {
        await db.shopping.bulkPut(valid);
      }
      const nextStore = sanitizeStore(applied.store);
      await db.shareHistory.put({ key: 'current', value: nextStore });
      return {
        action: 'wrote',
        items: valid.map((item) => structuredClone(item)),
        store: sanitizeStore(nextStore),
        added: applied.added,
        lowered: applied.lowered,
        removed: applied.removed,
      };
    });
  } catch (err) {
    throw toGenericStorageError(err, 'write');
  }
}

export async function confirmReceivedShareMemory(
  shopping: ShoppingRepository,
  shareHistory: ShareHistoryRepository,
  input: ReceivedShareConfirm,
): Promise<ReceivedShareConfirmResult> {
  const previousItems = await shopping.list();
  const previousStore = await shareHistory.get();
  const applied = applyReceivedShare(previousItems, previousStore, input);
  if (applied.action === 'noop') {
    return applied;
  }
  const valid = coerceList(applied.items);
  await shopping.replaceAll(valid);
  try {
    await shareHistory.replace(applied.store);
  } catch (err) {
    await shopping.replaceAll(previousItems);
    throw toGenericStorageError(err, 'write');
  }
  return {
    action: 'wrote',
    items: await shopping.list(),
    store: await shareHistory.get(),
    added: applied.added,
    lowered: applied.lowered,
    removed: applied.removed,
  };
}
