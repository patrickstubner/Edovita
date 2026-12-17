/**
 * UI key maps and formatters for anti-inflammatory classifications, reasons,
 * and concrete substitutions. Every UiKey is a string literal so the locale
 * completeness check sees zero unused keys.
 */

import type { UiKey } from '../../content/generated/locales-index.ts';
import type {
  AntiInflammatoryChange,
  AntiInflammatoryHint,
  AntiInflammatoryReason,
  AntiInflammatoryRule,
  AntiInflammatoryStatus,
  FoodId,
} from '../domain/index.ts';
import type { FilterTranslate } from './filterLabels.ts';

export const ANTI_INFLAMMATORY_BADGE_KEYS = {
  fits: 'ai.badge.fits',
  fits_with_changes: 'ai.badge.fits_with_changes',
  not_suitable: 'ai.badge.not_suitable',
} as const satisfies Record<AntiInflammatoryStatus, UiKey>;

export const ANTI_INFLAMMATORY_RULE_KEYS = {
  recommended_veg_base: 'ai.rule.recommended_veg_base',
  recommended_protein: 'ai.rule.recommended_protein',
  recommended_fat: 'ai.rule.recommended_fat',
  recommended_whole_grain: 'ai.rule.recommended_whole_grain',
  recommended_fruit_yogurt: 'ai.rule.recommended_fruit_yogurt',
  added_sugar: 'ai.rule.added_sugar',
  sweetened_drink: 'ai.rule.sweetened_drink',
  fried_cooking: 'ai.rule.fried_cooking',
  processed_meat: 'ai.rule.processed_meat',
  cured_smoked_fish: 'ai.rule.cured_smoked_fish',
  ultra_processed: 'ai.rule.ultra_processed',
  refined_grain: 'ai.rule.refined_grain',
  high_gi_starch: 'ai.rule.high_gi_starch',
  saturated_fat: 'ai.rule.saturated_fat',
  red_meat: 'ai.rule.red_meat',
  alcohol: 'ai.rule.alcohol',
} as const satisfies Record<AntiInflammatoryRule, UiKey>;

export const ANTI_INFLAMMATORY_HINT_KEYS = {
  swap_whole_grain: 'ai.hint.swap_whole_grain',
  swap_low_gi: 'ai.hint.swap_low_gi',
  swap_processed_meat: 'ai.hint.swap_processed_meat',
  swap_lean_protein: 'ai.hint.swap_lean_protein',
  swap_healthy_fat: 'ai.hint.swap_healthy_fat',
  swap_plain_yogurt: 'ai.hint.swap_plain_yogurt',
  swap_yogurt_off_heat: 'ai.hint.swap_yogurt_off_heat',
  swap_less_processed: 'ai.hint.swap_less_processed',
  omit_sugar: 'ai.hint.omit_sugar',
  reduce_sugar: 'ai.hint.reduce_sugar',
  omit_processed_meat: 'ai.hint.omit_processed_meat',
  omit_ultra_processed: 'ai.hint.omit_ultra_processed',
  oven_instead_of_frying: 'ai.hint.oven_instead_of_frying',
  poach_instead_of_frying: 'ai.hint.poach_instead_of_frying',
} as const satisfies Record<AntiInflammatoryHint, UiKey>;

export function formatAntiInflammatoryReason(
  t: FilterTranslate,
  reason: AntiInflammatoryReason,
  resolveFoodName: (id: FoodId) => string,
): string {
  const ruleLabel = t(ANTI_INFLAMMATORY_RULE_KEYS[reason.rule]);
  if (!reason.food) {
    return ruleLabel;
  }
  return t('ai.reason.with_food', {
    food: resolveFoodName(reason.food),
    rule: ruleLabel,
  });
}

export function formatAntiInflammatoryChange(
  t: FilterTranslate,
  change: AntiInflammatoryChange,
  resolveFoodName: (id: FoodId) => string,
): string {
  const key = ANTI_INFLAMMATORY_HINT_KEYS[change.hint];
  if (change.kind === 'replace' && change.fromFood && change.toFood) {
    return t(key, {
      from: resolveFoodName(change.fromFood),
      to: resolveFoodName(change.toFood),
    });
  }
  if ((change.kind === 'omit' || change.kind === 'reduce') && change.fromFood) {
    return t(key, {
      from: resolveFoodName(change.fromFood),
    });
  }
  return t(key);
}
