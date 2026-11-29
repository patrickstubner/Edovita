/**
 * Pure helpers for the share receive preview (E15e).
 * No storage, no React, no catalog. The page resolves meals and quantities.
 */

export type ReceiveRevisionNotice = 'update' | 'known';

/**
 * Banner for a share id already in the receive log.
 * A higher revision is an update. The same or an older revision was already added.
 * An unknown id (`knownRev` 0) has no banner.
 */
export function receiveRevisionNotice(
  knownRev: number,
  rev: number,
): ReceiveRevisionNotice | null {
  if (!Number.isInteger(knownRev) || knownRev <= 0) {
    return null;
  }
  if (!Number.isInteger(rev) || rev < 1) {
    return null;
  }
  if (rev > knownRev) {
    return 'update';
  }
  return 'known';
}

/** Stable key for a catalog `(food, unit)` line. Not a user-supplied string. */
export function receiveLineKey(food: string, unit: string): string {
  return `${food}\u0000${unit}`;
}

/**
 * A parsed display name that still contains a script URL scheme is not shown.
 * `parseShareImport` already rejects HTML and bidi; this is a receive-side
 * guard so `javascript:` cannot be treated as a link.
 */
export function shareDisplayNameRejected(from: string | undefined): boolean {
  if (!from) {
    return false;
  }
  return /javascript\s*:/i.test(from);
}
