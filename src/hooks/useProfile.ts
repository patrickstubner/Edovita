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

export function useProfile(): UseProfileResult {
  const ctx = useContext(ProfileContext);
  if (!ctx) {
    throw new Error('useProfile must be used inside ProfileProvider.');
  }

  const targets = useMemo(
    () => computeProfileTargets(ctx.profile),
    [ctx.profile],
  );
  const safety = useMemo(
    () => evaluateProfileSafety(ctx.profile),
    [ctx.profile],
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
