import { useShareHistoryContext } from '../app/ShareHistoryProvider.tsx';

export function useShareHistory() {
  return useShareHistoryContext();
}
