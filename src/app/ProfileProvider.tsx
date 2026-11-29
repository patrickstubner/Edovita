import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_PROFILE, type Profile } from '../domain/index.ts';
import type { ProfileRepository } from '../storage/index.ts';
import {
  classifyStorageError,
  type StorageErrorCode,
} from './storageError.ts';

export interface ProfileContextValue {
  profile: Profile;
  /** True once a profile record exists in local IndexedDB / repository. */
  stored: boolean;
  loading: boolean;
  error: StorageErrorCode | null;
  clearError: () => void;
  saveProfile: (next: Profile) => Promise<Profile | null>;
  updateProfile: (patch: Partial<Profile>) => Promise<Profile | null>;
  clearProfile: () => Promise<boolean>;
  reload: () => Promise<Profile>;
}

export const ProfileContext = createContext<ProfileContextValue | null>(null);

export interface ProfileProviderProps {
  repository: ProfileRepository;
  children: ReactNode;
}

/**
 * Dedicated domain provider for the device-only health profile (ADR-001 Rule 6, ADR-004, E17c).
 * Repository is injected (Web: DexieProfileRepository, Tests: MemoryProfileRepository).
 * Storage errors are caught and exposed only as generic G1 codes without health payloads.
 */
export function ProfileProvider({
  repository,
  children,
}: ProfileProviderProps) {
  const [profile, setProfile] = useState<Profile>(() => ({
    ...DEFAULT_PROFILE,
  }));
  const [stored, setStored] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<StorageErrorCode | null>(null);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const readFromRepo = useCallback(async (): Promise<{
    loaded: Profile;
    isStored: boolean;
  }> => {
    const raw = await repository.getStored();
    if (raw !== null) {
      return { loaded: raw, isStored: true };
    }
    return { loaded: { ...DEFAULT_PROFILE }, isStored: false };
  }, [repository]);

  const reload = useCallback(async (): Promise<Profile> => {
    try {
      const { loaded, isStored } = await readFromRepo();
      setProfile(loaded);
      setStored(isStored);
      setError(null);
      setLoading(false);
      return loaded;
    } catch (err) {
      setError(classifyStorageError(err, 'read'));
      setLoading(false);
      return profile;
    }
  }, [profile, readFromRepo]);

  useEffect(() => {
    let active = true;
    void readFromRepo()
      .then(({ loaded, isStored }) => {
        if (active) {
          setProfile(loaded);
          setStored(isStored);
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
  }, [readFromRepo]);

  const saveProfile = useCallback(
    async (next: Profile): Promise<Profile | null> => {
      try {
        const saved = await repository.set(next);
        setProfile(saved);
        setStored(true);
        setError(null);
        return saved;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return null;
      }
    },
    [repository],
  );

  const updateProfile = useCallback(
    async (patch: Partial<Profile>): Promise<Profile | null> => {
      try {
        const updated = await repository.update(patch);
        setProfile(updated);
        setStored(true);
        setError(null);
        return updated;
      } catch (err) {
        setError(classifyStorageError(err, 'write'));
        return null;
      }
    },
    [repository],
  );

  const clearProfile = useCallback(async (): Promise<boolean> => {
    try {
      await repository.clear();
      setProfile({ ...DEFAULT_PROFILE });
      setStored(false);
      setError(null);
      return true;
    } catch (err) {
      setError(classifyStorageError(err, 'write'));
      return false;
    }
  }, [repository]);

  const value = useMemo<ProfileContextValue>(
    () => ({
      profile,
      stored,
      loading,
      error,
      clearError,
      saveProfile,
      updateProfile,
      clearProfile,
      reload,
    }),
    [
      profile,
      stored,
      loading,
      error,
      clearError,
      saveProfile,
      updateProfile,
      clearProfile,
      reload,
    ],
  );

  return (
    <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
  );
}
