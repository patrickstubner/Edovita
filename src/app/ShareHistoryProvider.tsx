import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  emptyShareHistory,
  sanitizeStore,
  type ReceivedShareConfirm,
  type ReceivedShareConfirmResult,
  type ShareHistoryStore,
} from '../domain/index.ts';
import type { ShareHistoryRepository } from '../storage/index.ts';
import {
  classifyStorageError,
  type StorageErrorCode,
} from './storageError.ts';

export interface ShareHistoryContextValue {
  readonly store: ShareHistoryStore;
  readonly loading: boolean;
  readonly error: StorageErrorCode | null;
  readonly clearError: () => void;
  /** Persists an already built store. Returns false on a generic write failure. */
  readonly commit: (next: ShareHistoryStore) => Promise<boolean>;
  /**
   * Writes shopping lines and the receive log together.
   * Returns null on a generic write failure. A no-op still publishes the
   * fresh store so a same version already recorded updates the banner.
   */
  readonly confirmReceived: (
    input: ReceivedShareConfirm,
  ) => Promise<ReceivedShareConfirmResult | null>;
}

export const ShareHistoryContext = createContext<ShareHistoryContextValue | null>(null);

export interface ShareHistoryProviderProps {
  readonly repository: ShareHistoryRepository;
  readonly confirmReceivedShare?: (
    input: ReceivedShareConfirm,
  ) => Promise<ReceivedShareConfirmResult>;
  readonly children: ReactNode;
}

/**
 * Device-only share history (E15c storage, E15d sender UI).
 * Read failures become an empty store. Write failures are generic G1 codes.
 */
export function ShareHistoryProvider({
  repository,
  confirmReceivedShare,
  children,
}: ShareHistoryProviderProps) {
  const [store, setStore] = useState<ShareHistoryStore>(emptyShareHistory);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<StorageErrorCode | null>(null);
  const storeRef = useRef<ShareHistoryStore>(store);
  const loadId = useRef(0);

  const publish = useCallback((next: ShareHistoryStore) => {
    const safe = sanitizeStore(next);
    storeRef.current = safe;
    setStore(safe);
  }, []);

  useEffect(() => {
    const id = loadId.current + 1;
    loadId.current = id;
    let cancelled = false;
    void repository
      .get()
      .then((loaded) => {
        if (cancelled || id !== loadId.current) {
          return;
        }
        publish(loaded);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || id !== loadId.current) {
          return;
        }
        publish(emptyShareHistory());
        setError(classifyStorageError(err, 'read'));
      })
      .finally(() => {
        if (!cancelled && id === loadId.current) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [publish, repository]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const commit = useCallback(
    async (next: ShareHistoryStore): Promise<boolean> => {
      loadId.current += 1;
      try {
        await repository.replace(next);
        publish(next);
        setError(null);
        return true;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return false;
      }
    },
    [publish, repository],
  );

  const confirmReceived = useCallback(
    async (input: ReceivedShareConfirm): Promise<ReceivedShareConfirmResult | null> => {
      if (!confirmReceivedShare) {
        setError('storage.error.write');
        return null;
      }
      loadId.current += 1;
      try {
        const result = await confirmReceivedShare(input);
        publish(result.store);
        setError(null);
        return result;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return null;
      }
    },
    [confirmReceivedShare, publish],
  );

  const value = useMemo<ShareHistoryContextValue>(
    () => ({
      store,
      loading,
      error,
      clearError,
      commit,
      confirmReceived,
    }),
    [clearError, commit, confirmReceived, error, loading, store],
  );

  return (
    <ShareHistoryContext.Provider value={value}>
      {children}
    </ShareHistoryContext.Provider>
  );
}

export function useShareHistoryContext(): ShareHistoryContextValue {
  const ctx = useContext(ShareHistoryContext);
  if (!ctx) {
    throw new Error('useShareHistory must be used within ShareHistoryProvider.');
  }
  return ctx;
}
