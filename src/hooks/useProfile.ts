import { useContext, useMemo } from 'react';
import {
  ProfileContext,
  type ProfileContextValue,
} from '../app/ProfileProvider.tsx';
import {
  computeProfileTargets,
  evaluateProfileSafety,
  type ProfileTargetsResult,
  type SafetyFlags,
} from '../health/index.ts';

export interface UseProfileResult extends ProfileContextValue {
  readonly targets: ProfileTargetsResult;
  readonly safety: SafetyFlags | null;
}

export function useProfile(referenceDate?: Date): UseProfileResult {
  const ctx = useContext(ProfileContext);
  if (!ctx) {
    throw new Error('useProfile must be used inside ProfileProvider.');
  }

  const refTime = referenceDate ? referenceDate.getTime() : null;

  const targets = useMemo(
    () =>
      computeProfileTargets(
        ctx.profile,
        refTime !== null ? new Date(refTime) : undefined,
      ),
    [ctx.profile, refTime],
  );
  const safety = useMemo(
    () =>
      evaluateProfileSafety(
        ctx.profile,
        refTime !== null ? new Date(refTime) : undefined,
      ),
    [ctx.profile, refTime],
  );

  return useMemo<UseProfileResult>(
    () => ({
      ...ctx,
      targets,
      safety,
    }),
    [ctx, targets, safety],
  );
}
