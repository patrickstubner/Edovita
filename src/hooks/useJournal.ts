import { useContext } from 'react';
import {
  JournalContext,
  type JournalContextValue,
} from '../app/JournalProvider.tsx';

export function useJournal(): JournalContextValue {
  const ctx = useContext(JournalContext);
  if (!ctx) {
    throw new Error('useJournal must be used inside JournalProvider.');
  }
  return ctx;
}
