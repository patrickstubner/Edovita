import { describe, expect, it } from '@rstest/core';
import { buildQrMatrix, buildShareQrMatrix } from './share.ts';

function largestByteMode(ecc: 'M' | 'L'): number {
  let low = 1;
  let high = 4000;
  let best = 0;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    try {
      buildQrMatrix('A'.repeat(mid), ecc);
      best = mid;
      low = mid + 1;
    } catch {
      high = mid - 1;
    }
  }
  return best;
}

describe('buildShareQrMatrix', () => {
  it('uses M, then L, then no QR as the URL grows', () => {
    const short = buildShareQrMatrix(
      'https://example.invalid/Edovita/#/geteilt#import=abc',
    );
    expect(short?.ecc).toBe('M');
    expect(short?.matrix.path.startsWith('M')).toBe(true);
    expect(short?.matrix.path.includes('<')).toBe(false);

    const mediumMax = largestByteMode('M');
    const largeMax = largestByteMode('L');
    expect(mediumMax).toBeGreaterThan(2200);
    expect(mediumMax).toBeLessThan(2500);
    expect(largeMax).toBeGreaterThan(2800);
    expect(largeMax).toBeLessThan(3200);
    expect(largeMax).toBeGreaterThan(mediumMax);

    expect(buildShareQrMatrix('A'.repeat(mediumMax))?.ecc).toBe('M');
    expect(buildShareQrMatrix('A'.repeat(mediumMax + 1))?.ecc).toBe('L');
    expect(buildShareQrMatrix('A'.repeat(largeMax + 1))).toBeNull();
  });
});
