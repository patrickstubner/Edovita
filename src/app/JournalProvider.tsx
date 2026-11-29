import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Profile, WeightEntry } from '../domain/index.ts';
import type {
  JournalRepository,
  WeightDayChange,
  WeightDayResult,
} from '../storage/index.ts';
import {
  classifyStorageError,
  type StorageErrorCode,
} from './storageError.ts';

export interface JournalContextValue {
  entries: WeightEntry[];
  loading: boolean;
  error: StorageErrorCode | null;
  clearError: () => void;
  /** One-day write or delete. The profile is read back from storage, not from this tab. */
  commitWeightDay: (change: WeightDayChange) => Promise<WeightDayResult | null>;
  /** Saves body data or onboarding and records today's weight in the journal. */
  saveProfileWithTodayWeight: (
    next: Profile,
    today: string,
  ) => Promise<Profile | null>;
  reload: () => Promise<WeightEntry[]>;
}

export const JournalContext = createContext<JournalContextValue | null>(null);

export interface JournalProviderProps {
  repository: JournalRepository;
  commitWeightDay?: (
    change: WeightDayChange,
    now?: Date,
  ) => Promise<WeightDayResult>;
  saveProfileWithTodayWeight?: (
    next: Profile,
    today: string,
    now?: Date,
  ) => Promise<Profile>;
  children: ReactNode;
}

/**
 * Device-only weight journal (ADR-004, E17f).
 * Storage failures surface as generic G1 codes. Weights are never logged.
 */
export function JournalProvider({
  repository,
  commitWeightDay,
  saveProfileWithTodayWeight,
  children,
}: JournalProviderProps) {
  const [entries, setEntries] = useState<WeightEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<StorageErrorCode | null>(null);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const reload = useCallback(async (): Promise<WeightEntry[]> => {
    try {
      const loaded = await repository.listWeights();
      setEntries(loaded);
      setError(null);
      setLoading(false);
      return loaded;
    } catch (err) {
      setError(classifyStorageError(err, 'read'));
      setLoading(false);
      return entries;
    }
  }, [entries, repository]);

  useEffect(() => {
    let active = true;
    void repository
      .listWeights()
      .then((loaded) => {
        if (active) {
          setEntries(loaded);
          setError(null);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(classifyStorageError(err, 'read'));
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [repository]);

  const commitDay = useCallback(
    async (change: WeightDayChange): Promise<WeightDayResult | null> => {
      if (!commitWeightDay) {
        setError('storage.error.write');
        return null;
      }
      try {
        const result = await commitWeightDay(change);
        setEntries(result.entries);
        setError(null);
        return result;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return null;
      }
    },
    [commitWeightDay],
  );

  const saveWithToday = useCallback(
    async (next: Profile, today: string): Promise<Profile | null> => {
      if (!saveProfileWithTodayWeight) {
        setError('storage.error.write');
        return null;
      }
      try {
        const saved = await saveProfileWithTodayWeight(next, today);
        const loaded = await repository.listWeights();
        setEntries(loaded);
        setError(null);
        return saved;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return null;
      }
    },
    [repository, saveProfileWithTodayWeight],
  );

  const value = useMemo<JournalContextValue>(
    () => ({
      entries,
      loading,
      error,
      clearError,
      commitWeightDay: commitDay,
      saveProfileWithTodayWeight: saveWithToday,
      reload,
    }),
    [entries, loading, error, clearError, commitDay, saveWithToday, reload],
  );

  return (
    <JournalContext.Provider value={value}>{children}</JournalContext.Provider>
  );
}
