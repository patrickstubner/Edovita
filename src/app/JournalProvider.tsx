import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  clearStaleKcalConfirmation,
  type Profile,
  type WeightEntry,
} from '../domain/index.ts';
import type {
  JournalRepository,
  ProfileRepository,
  StorageSnapshotPatch,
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
  /**
   * Writes the weight log and the profile together.
   * Dexie and memory bundles do this in one `applyImport` transaction (G2).
   */
  commitLogAndProfile: (
    nextProfile: Profile,
    nextLog: readonly WeightEntry[],
  ) => Promise<boolean>;
  reload: () => Promise<WeightEntry[]>;
}

export const JournalContext = createContext<JournalContextValue | null>(null);

export interface JournalProviderProps {
  repository: JournalRepository;
  profileRepository: ProfileRepository;
  applyImport?: (patch: StorageSnapshotPatch, now?: Date) => Promise<void>;
  children: ReactNode;
}

/**
 * Device-only weight journal (ADR-004, E17f).
 * Storage failures surface as generic G1 codes. Weights are never logged.
 */
export function JournalProvider({
  repository,
  profileRepository,
  applyImport,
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

  const commitLogAndProfile = useCallback(
    async (
      nextProfile: Profile,
      nextLog: readonly WeightEntry[],
    ): Promise<boolean> => {
      try {
        const previous = await profileRepository.getStored();
        const safeProfile = clearStaleKcalConfirmation(previous, nextProfile);
        if (applyImport) {
          await applyImport({ profile: safeProfile, weightLog: nextLog });
        } else {
          await profileRepository.set(safeProfile);
          await repository.replaceWeights(nextLog);
        }
        const loaded = await repository.listWeights();
        setEntries(loaded);
        setError(null);
        return true;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return false;
      }
    },
    [applyImport, profileRepository, repository],
  );

  const value = useMemo<JournalContextValue>(
    () => ({
      entries,
      loading,
      error,
      clearError,
      commitLogAndProfile,
      reload,
    }),
    [entries, loading, error, clearError, commitLogAndProfile, reload],
  );

  return (
    <JournalContext.Provider value={value}>{children}</JournalContext.Provider>
  );
}
