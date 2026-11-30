import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { listRecipes } from '../catalog/index.ts';
import { AdaptConfirmDialog, SafetyBanner } from '../components/index.ts';
import {
  upsertPlanItem as upsertPlanItemDomain,
  type PlanItem,
} from '../domain/index.ts';
import type { AdaptPortionChange, AdaptSuggestion } from '../health/index.ts';
import {
  useI18n,
  usePlan,
  useShopping,
  useTodayEnergy,
} from '../hooks/index.ts';
import { MEAL_LABEL_KEYS, type UiKey } from '../i18n/index.ts';
import { refreshPlanQuantities } from '../shopping/index.ts';

function suggestionKey(suggestion: AdaptSuggestion): string {
  const edits = suggestion.changes
    .map((change) => `${change.id}:${change.toPortions}`)
    .join(',');
  return `${suggestion.kind}:${suggestion.projectedKcal}:${suggestion.perMealKcal}:${edits}`;
}

/**
 * Banner and confirm dialog for adapting today's portions to the daily target.
 * Nothing is written until the user confirms. Dismiss and cancel leave the plan
 * as it is. Heute stays the calorie-target screen; this block only adds the suggestion.
 */
export function PlanAdaptSection() {
  const { t, fmtNumber } = useI18n();
  const { suggestion } = useTodayEnergy();
  const { plan, commitPlanAndShopping, reportWriteError } = usePlan();
  const { items } = useShopping();
  const navigate = useNavigate();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const applyChanges = useCallback(
    async (changes: readonly AdaptPortionChange[]) => {
      if (changes.length === 0 || busy) {
        return;
      }
      setBusy(true);
      const knownRecipeIds = new Set<string>(listRecipes().map((recipe) => recipe.id));
      let nextPlan = plan;
      for (const change of changes) {
        const item = nextPlan.items.find((row) => row.id === change.id);
        if (!item || item.recipeId !== change.recipeId) {
          setBusy(false);
          reportWriteError();
          return;
        }
        const updated: PlanItem = {
          ...item,
          portions: change.toPortions,
        };
        const candidate = upsertPlanItemDomain(nextPlan, updated, {
          knownRecipeIds,
        });
        const saved = candidate.items.find((row) => row.id === change.id);
        if (
          !saved ||
          saved.recipeId !== item.recipeId ||
          saved.portions !== change.toPortions
        ) {
          setBusy(false);
          reportWriteError();
          return;
        }
        nextPlan = candidate;
      }
      const nextItems =
        items.length === 0 ? items : refreshPlanQuantities(items, nextPlan);
      const result = await commitPlanAndShopping(nextPlan, nextItems);
      setBusy(false);
      if (result.ok) {
        setDialogOpen(false);
      }
    },
    [busy, commitPlanAndShopping, items, plan, reportWriteError],
  );

  if (!suggestion || suggestion.kind === 'none') {
    return null;
  }
  const key = suggestionKey(suggestion);
  if (dismissedKey === key) {
    return null;
  }

  const capText = fmtNumber(
    suggestion.surplusCapKcal > 0
      ? suggestion.surplusCapKcal
      : suggestion.projectedKcal + suggestion.roomKcal,
    0,
  );
  const goalGap = fmtNumber(Math.max(0, -suggestion.overKcal), 0);

  let title: string;
  let text: string;
  let confirmTitle: string = t('adapt.confirm.title');
  let confirmText: string = t('adapt.confirm.text', {
    per: fmtNumber(suggestion.perMealKcal, 0),
  });

  if (suggestion.kind === 'gain_reached') {
    title = t('adapt.gain.title');
    text = t('adapt.gain.text');
  } else if (suggestion.kind === 'gain_room') {
    title = t('adapt.gain.room.title');
    text = t('adapt.gain.room.text', { n: goalGap, cap: capText });
    confirmTitle = t('adapt.confirm.gain_title');
    confirmText = t('adapt.confirm.gain_text', { cap: capText });
  } else {
    title = t('adapt.title');
    const over = t('adapt.over', { n: fmtNumber(suggestion.overKcal, 0) });
    const canApply = suggestion.changes.length > 0 && suggestion.perMealKcal > 0;
    const spreadKey: UiKey = suggestion.spreadCoversOver
      ? 'adapt.spread'
      : 'adapt.spread.rest';
    const mid = canApply
      ? t(spreadKey, { per: fmtNumber(suggestion.perMealKcal, 0) })
      : t('adapt.keep');
    text = `${over} ${mid} ${t('adapt.calm')}`;
  }

  const lines = suggestion.changes.map((change) => ({
    id: change.id,
    label: `${t(MEAL_LABEL_KEYS[change.slot])} · ${t('adapt.confirm.change', {
      from: change.fromPortions,
      to: change.toPortions,
      kcal: fmtNumber(change.toKcal, 0),
    })}`,
  }));

  const showReview = suggestion.kind === 'reduce' && suggestion.changes.length > 0;
  const showLarger = suggestion.kind === 'gain_room' && suggestion.changes.length > 0;
  const showOpenPlan = suggestion.kind === 'gain_room';

  return (
    <div data-adapt-kind={suggestion.kind} data-testid="adapt-section">
      <SafetyBanner
        tone={suggestion.kind === 'reduce' ? 'warn' : 'ok'}
        title={title}
        text={text}
        testId="adapt-banner"
      >
        <div className="edo-adapt-actions" role="group" aria-label={title}>
          {showReview ? (
            <button
              type="button"
              className="edo-banner-link"
              data-testid="adapt-review"
              onClick={() => setDialogOpen(true)}
            >
              {t('adapt.apply')}
            </button>
          ) : null}
          {showOpenPlan ? (
            <button
              type="button"
              className="edo-banner-link"
              data-testid="adapt-open-plan"
              onClick={() => void navigate('/plan')}
            >
              {t('adapt.open_plan')}
            </button>
          ) : null}
          {showLarger ? (
            <button
              type="button"
              className="edo-banner-link"
              data-testid="adapt-larger"
              onClick={() => setDialogOpen(true)}
            >
              {t('adapt.gain.larger')}
            </button>
          ) : null}
          <button
            type="button"
            className="edo-banner-link"
            data-testid="adapt-dismiss"
            onClick={() => {
              setDialogOpen(false);
              setDismissedKey(key);
            }}
          >
            {t('adapt.dismiss')}
          </button>
        </div>
      </SafetyBanner>
      <AdaptConfirmDialog
        open={dialogOpen && suggestion.changes.length > 0}
        title={confirmTitle}
        text={confirmText}
        lines={lines}
        confirmLabel={t('adapt.confirm.apply')}
        cancelLabel={t('adapt.confirm.cancel')}
        closeLabel={t('dialog.close')}
        busy={busy}
        onConfirm={() => {
          void applyChanges(suggestion.changes);
        }}
        onClose={() => setDialogOpen(false)}
      />
    </div>
  );
}
