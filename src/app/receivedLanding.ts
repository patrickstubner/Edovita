/**
 * One-tick guard so the start screen does not redirect to Today while a
 * received share is being opened. Not a filter and not a banner.
 */
let holdHomeRedirect = false;

export function isHoldingHomeRedirect(): boolean {
  return holdHomeRedirect;
}

export function setHoldingHomeRedirect(next: boolean): void {
  holdHomeRedirect = next;
}
