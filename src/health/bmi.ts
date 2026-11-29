import {
  bmiOf,
  clampTargetWeight,
  isLoseBlocked,
  isValidHeightCm,
  isValidWeightKg,
  kgOf,
  minTargetWeight,
  minWeight,
} from '../domain/healthPrimitives.ts';
import { BMI_BANDS, type BmiBand } from './constants.ts';

export {
  bmiOf,
  clampTargetWeight,
  isLoseBlocked,
  isValidHeightCm,
  isValidWeightKg,
  kgOf,
  minTargetWeight,
  minWeight,
};

/**
 * Maps a BMI value to its WHO band (0-18.5, 18.5-25, 25-30, 30-35, 35-40, 40+).
 * Returns `null` for non-finite or negative BMI values.
 */
export function bmiBandOf(bmi: number): BmiBand | null {
  if (!Number.isFinite(bmi) || bmi < 0) {
    return null;
  }
  for (let i = 0; i < BMI_BANDS.length - 1; i += 1) {
    const band = BMI_BANDS[i]!;
    if (bmi < band.maxExclusive) {
      return band;
    }
  }
  return BMI_BANDS[BMI_BANDS.length - 1]!;
}
