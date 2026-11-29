import { describe, expect, it } from '@rstest/core';
import {
  receiveLineKey,
  receiveRevisionNotice,
  shareDisplayNameRejected,
} from './shareReceive.ts';

describe('share receive helpers', () => {
  it('banners a higher revision and the same or older one', () => {
    expect(receiveRevisionNotice(0, 2)).toBeNull();
    expect(receiveRevisionNotice(1, 2)).toBe('update');
    expect(receiveRevisionNotice(2, 2)).toBe('known');
    expect(receiveRevisionNotice(3, 2)).toBe('known');
    expect(receiveRevisionNotice(1.5, 2)).toBeNull();
  });

  it('rejects a script scheme in a display name and keeps a normal name', () => {
    expect(shareDisplayNameRejected(undefined)).toBe(false);
    expect(shareDisplayNameRejected('Kitchen')).toBe(false);
    const scheme = `${'java'}${'script:'}`;
    expect(shareDisplayNameRejected(`${scheme}alert(1)`)).toBe(true);
    expect(shareDisplayNameRejected(`${'Java'}${'Script:'}alert(1)`)).toBe(true);
    expect(receiveLineKey('salmon', 'g')).toBe('salmon\u0000g');
  });
});
