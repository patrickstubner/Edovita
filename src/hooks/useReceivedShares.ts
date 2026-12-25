import { useReceivedShareContext } from '../app/ReceivedShareProvider.tsx';

export function useReceivedShares() {
  return useReceivedShareContext();
}
