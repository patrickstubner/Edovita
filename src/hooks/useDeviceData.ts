import { useContext } from 'react';
import {
  DeviceDataContext,
  type DeviceDataContextValue,
} from '../app/DeviceDataProvider.tsx';

export function useDeviceData(): DeviceDataContextValue {
  const ctx = useContext(DeviceDataContext);
  if (!ctx) {
    throw new Error('useDeviceData must be used inside DeviceDataProvider.');
  }
  return ctx;
}
