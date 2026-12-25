import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReceivedScreen } from '../domain/index.ts';
import { useReceivedShares } from './useReceivedShares.ts';

/**
 * Applies the one-shot landing intent as the sender filter, then keeps the
 * shared-link banner while that chip stays (active or paused).
 */
export function useShareLanding(
  screen: ReceivedScreen,
  senderName: string | null,
  applySender: (name: string) => void,
): {
  readonly visible: boolean;
  readonly from: string;
  readonly dismiss: () => void;
} {
  const { intent } = useReceivedShares();
  const appliedSid = useRef<string | null>(null);
  const [landingFrom, setLandingFrom] = useState<string | null>(null);

  useEffect(() => {
    if (!intent || intent.screen !== screen) {
      return;
    }
    if (appliedSid.current === intent.sid) {
      return;
    }
    appliedSid.current = intent.sid;
    applySender(intent.from);
    setLandingFrom(intent.from);
  }, [applySender, intent, screen]);

  const dismiss = useCallback(() => {
    setLandingFrom(null);
  }, []);

  return {
    visible: landingFrom !== null && senderName === landingFrom,
    from: landingFrom ?? '',
    dismiss,
  };
}
