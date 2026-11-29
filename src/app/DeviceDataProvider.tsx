import {
  createContext,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';
import { wipeAll, type StorageBundle } from '../storage/index.ts';

export interface DeviceDataContextValue {
  /** Deletes every local table, then reloads. Returns false when the wipe fails. */
  wipeDevice: () => Promise<boolean>;
}

export const DeviceDataContext = createContext<DeviceDataContextValue | null>(
  null,
);

export interface DeviceDataProviderProps {
  storage: StorageBundle;
  children: ReactNode;
}

/**
 * Device-wide delete (ADR-004). `wipeAll` already clears the weight log.
 * The reload drops in-memory copies of profile, journal, plan, and settings.
 */
export function DeviceDataProvider({
  storage,
  children,
}: DeviceDataProviderProps) {
  const wipeDevice = useCallback(async (): Promise<boolean> => {
    try {
      await wipeAll(storage);
    } catch {
      return false;
    }
    window.location.hash = '#/';
    try {
      window.location.reload();
    } catch {
      // Some test environments do not implement navigation. The wipe already finished.
    }
    return true;
  }, [storage]);

  const value = useMemo<DeviceDataContextValue>(
    () => ({ wipeDevice }),
    [wipeDevice],
  );

  return (
    <DeviceDataContext.Provider value={value}>
      {children}
    </DeviceDataContext.Provider>
  );
}
