import { describe, expect, it } from '@rstest/core';
import { emptyShareHistory } from './shareHistory.ts';
import { senderGroupsWithReceived, senderNamesFor } from './receiveSenders.ts';
import type { ReceivedEntry } from './receivedShare.ts';

describe('sender groups with received shares', () => {
  it('lists a landing sender before the receive log has a row', () => {
    const entries: ReceivedEntry[] = [
      {
        sid: 'sreceive01',
        at: 1,
        token: 'abc',
        value: {
          v: 1,
          kind: 'recipe',
          sid: 'sreceive01',
          rev: 1,
          from: 'Kitchen',
          r: 'oven_salmon',
          p: 2,
        },
      },
      {
        sid: 'sanon0001',
        at: 2,
        token: 'def',
        value: {
          v: 1,
          kind: 'list',
          sid: 'sanon0001',
          rev: 1,
          items: [{ i: 'potato', a: 400, u: 'g' }],
        },
      },
    ];
    const groups = senderGroupsWithReceived(emptyShareHistory(), entries);
    expect(senderNamesFor(groups, 'recipes')).toEqual(['Kitchen']);
    expect(senderNamesFor(groups, 'shopping')).toEqual(['']);
    expect(groups.find((group) => group.name === 'Kitchen')?.recipes).toEqual([
      'oven_salmon',
    ]);
  });
});
