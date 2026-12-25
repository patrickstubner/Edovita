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
  emptyReceivedDocument,
  screenForReceivedKind,
  type ReceivedAcceptResult,
  type ReceivedDocument,
  type ReceivedEntry,
  type ReceivedUpsertStatus,
  type SenderFilterIntent,
} from '../domain/index.ts';
import type { ReceivedShareRepository } from '../storage/index.ts';
import {
  classifyStorageError,
  type StorageErrorCode,
} from './storageError.ts';

export interface ReceivedShareContextValue {
  readonly doc: ReceivedDocument;
  readonly loading: boolean;
  readonly error: StorageErrorCode | null;
  readonly clearError: () => void;
  /**
   * Set when a share is opened. #129 reads this to show only the sender filter.
   * The name is unverified. This provider does not render a chip or a banner.
   */
  readonly intent: SenderFilterIntent | null;
  readonly noticeKey: 'recv.older' | 'recv.updated' | null;
  readonly accept: (token: string, now: number) => Promise<ReceivedAcceptResult>;
  readonly openPending: () => Promise<ReceivedEntry | null>;
  readonly showNotice: (status: ReceivedUpsertStatus) => void;
  /** Drops the one-shot landing intent after the destination screen has used it. */
  readonly clearIntent: () => void;
  /** Removes one stored share on this device. Taken-over rows stay. */
  readonly remove: (sid: string) => Promise<boolean>;
  /** Drops one shared day. A week share keeps its other days. */
  readonly dropDay: (sid: string, date: string) => Promise<boolean>;
}

export const ReceivedShareContext = createContext<ReceivedShareContextValue | null>(null);

export function useReceivedShareContext(): ReceivedShareContextValue {
  const value = useContext(ReceivedShareContext);
  if (!value) {
    throw new Error('useReceivedShares must be used within ReceivedShareProvider');
  }
  return value;
}

export interface ReceivedShareProviderProps {
  readonly repository: ReceivedShareRepository;
  readonly children: ReactNode;
}

function intentFor(entry: ReceivedEntry): SenderFilterIntent | null {
  const screen = screenForReceivedKind(entry.value.kind);
  if (!screen) {
    return null;
  }
  return {
    screen,
    sid: entry.sid,
    from: entry.value.from ?? '',
    senderOnly: true,
  };
}

/**
 * Device-only received shares. Read failures become an empty document.
 * Write failures are generic G1 codes and do not echo the link.
 */
export function ReceivedShareProvider({
  repository,
  children,
}: ReceivedShareProviderProps) {
  const [doc, setDoc] = useState<ReceivedDocument>(emptyReceivedDocument);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<StorageErrorCode | null>(null);
  const [intent, setIntent] = useState<SenderFilterIntent | null>(null);
  const [noticeKey, setNoticeKey] = useState<'recv.older' | 'recv.updated' | null>(null);
  const loadId = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const publish = useCallback((next: ReceivedDocument) => {
    setDoc(next);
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
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled || id !== loadId.current) {
          return;
        }
        publish(emptyReceivedDocument());
        setError(classifyStorageError(err, 'read'));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [publish, repository]);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) {
        clearTimeout(noticeTimer.current);
      }
    },
    [],
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const clearIntent = useCallback(() => {
    setIntent(null);
  }, []);

  const showNotice = useCallback((status: ReceivedUpsertStatus) => {
    const key = status === 'older' ? 'recv.older' : status === 'updated' ? 'recv.updated' : null;
    setNoticeKey(key);
    if (noticeTimer.current !== null) {
      clearTimeout(noticeTimer.current);
      noticeTimer.current = null;
    }
    if (key) {
      noticeTimer.current = setTimeout(() => {
        setNoticeKey(null);
        noticeTimer.current = null;
      }, 2600);
    }
  }, []);

  const accept = useCallback(
    async (token: string, now: number): Promise<ReceivedAcceptResult> => {
      try {
        const result = await repository.accept(token, now);
        if (result.ok) {
          publish(result.document);
          setError(null);
        }
        return result;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return { ok: false };
      }
    },
    [publish, repository],
  );

  const openPending = useCallback(async (): Promise<ReceivedEntry | null> => {
    try {
      const entry = await repository.openPending();
      const next = await repository.get();
      publish(next);
      if (entry) {
        setIntent(intentFor(entry));
      }
      setError(null);
      return entry;
    } catch (err) {
      setError(classifyStorageError(err, 'write'));
      return null;
    }
  }, [publish, repository]);

  const remove = useCallback(
    async (sid: string): Promise<boolean> => {
      try {
        const next = await repository.remove(sid);
        publish(next);
        setIntent((current) => (current?.sid === sid ? null : current));
        setError(null);
        return true;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return false;
      }
    },
    [publish, repository],
  );

  const dropDay = useCallback(
    async (sid: string, date: string): Promise<boolean> => {
      try {
        const next = await repository.dropDay(sid, date);
        publish(next);
        if (!next.entries.some((entry) => entry.sid === sid)) {
          setIntent((current) => (current?.sid === sid ? null : current));
        }
        setError(null);
        return true;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return false;
      }
    },
    [publish, repository],
  );

  const value = useMemo<ReceivedShareContextValue>(
    () => ({
      doc,
      loading,
      error,
      clearError,
      intent,
      noticeKey,
      accept,
      openPending,
      showNotice,
      clearIntent,
      remove,
      dropDay,
    }),
    [
      accept,
      clearError,
      clearIntent,
      doc,
      dropDay,
      error,
      intent,
      loading,
      noticeKey,
      openPending,
      remove,
      showNotice,
    ],
  );

  return (
    <ReceivedShareContext.Provider value={value}>{children}</ReceivedShareContext.Provider>
  );
}
