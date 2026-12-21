import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import {
  getRecipe,
  getRecipePhoto,
  getRecipeTitle,
} from '../catalog/index.ts';
import {
  CalorieRingCard,
  Icon,
  ProteinBarCard,
  SafetyBanner,
  Screen,
} from '../components/index.ts';
import {
  PLAN_SLOTS,
  type Goal,
  type IconName,
  type PlanItem,
} from '../domain/index.ts';
import { calcTodayRingSummary, weightJourneySummary } from '../health/index.ts';
import {
  useI18n,
  useJournal,
  usePlan,
  useProfile,
  useTodayDate,
} from '../hooks/index.ts';
import { MEAL_LABEL_KEYS, type UiKey } from '../i18n/index.ts';
import { dayPlanNutrition, nutrientsForServings } from '../nutrition/index.ts';
import { HealthSafetyNotices } from './HealthSafetyNotices.tsx';
import { PlanAdaptSection } from './PlanAdaptSection.tsx';

const GOAL_LABEL_KEYS: Readonly<Record<Goal, UiKey>> = {
  lose: 'goal.lose',
  gain: 'goal.gain',
  keep: 'goal.keep',
};

const GOAL_ICONS: Readonly<Record<Goal, IconName>> = {
  lose: 'down',
  gain: 'up',
  keep: 'eq',
};

const RING_LABEL_KEYS: Readonly<
  Record<'ring.left' | 'ring.over' | 'ring.to_target' | 'ring.target_reached', UiKey>
> = {
  'ring.left': 'ring.left',
  'ring.over': 'ring.over',
  'ring.to_target': 'ring.to_target',
  'ring.target_reached': 'ring.target_reached',
};

function slotSortOrder(slot: PlanItem['slot']): number {
  const index = PLAN_SLOTS.indexOf(slot);
  return index === -1 ? PLAN_SLOTS.length : index;
}

function isoToLocalDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map((part) => Number(part));
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

function formatSignedDelta(
  deltaKg: number,
  fmtNumber: (value: number, digits: number) => string,
): string {
  const abs = fmtNumber(Math.abs(deltaKg), 1);
  if (deltaKg > 0.05) {
    return `+${abs}`;
  }
  if (deltaKg < -0.05) {
    return `–${abs}`;
  }
  return `±${fmtNumber(0, 1)}`;
}

/**
 * Today dashboard (`#/heute`, issue #80 / E17d):
 * Shows the personal daily calorie ring and protein bar against today's meal plan
 * using `dayPlanNutrition`. Never invents eaten amounts: eaten totals equal strictly
 * the sum of today's plan items marked as eaten by the user.
 */
export function TodayPage() {
  const { lang, t, fmtNumber, fmtDate } = useI18n();
  const { todayDate, todayKey } = useTodayDate();
  const { profile, targets, safety, loading: profileLoading } = useProfile(
    todayDate,
  );
  const { plan, toggleItemEaten } = usePlan();
  const { entries } = useJournal();
  const navigate = useNavigate();

  const todayItems = useMemo(
    () =>
      plan.items
        .filter((item) => item.date === todayKey)
        .sort((a, b) => slotSortOrder(a.slot) - slotSortOrder(b.slot)),
    [plan.items, todayKey],
  );

  const eatenItems = useMemo(
    () => todayItems.filter((item) => item.eaten === true),
    [todayItems],
  );

  const plannedTotals = useMemo(
    () => dayPlanNutrition(todayItems, getRecipe),
    [todayItems],
  );

  const eatenTotals = useMemo(
    () => dayPlanNutrition(eatenItems, getRecipe),
    [eatenItems],
  );

  const summary = useMemo(() => {
    if (!targets.ok) {
      return null;
    }
    return calcTodayRingSummary({
      goal: profile.goal,
      goalKcal: targets.goalKcal,
      eatenKcal: eatenTotals.kcal,
      plannedKcal: plannedTotals.kcal,
      proteinTargetG: targets.proteinTargetG,
      eatenProteinG: eatenTotals.protein,
      plannedProteinG: plannedTotals.protein,
    });
  }, [eatenTotals, plannedTotals, profile.goal, targets]);

  const formattedDate = fmtDate(todayDate, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const headingText = profile.name
    ? t('heute.greeting_name', { name: profile.name })
    : t('heute.title');

  const goalLabel = t(GOAL_LABEL_KEYS[profile.goal]);

  const liveSummaryText = useMemo(() => {
    if (!summary) {
      return '';
    }
    const goalStr = fmtNumber(summary.goalKcal, 0);
    const displayStr = fmtNumber(summary.ringDisplayKcal, 0);
    if (summary.ringLabelKey === 'ring.target_reached') {
      return t('heute.ring.live_reached', {
        goal: goalStr,
        eaten: fmtNumber(summary.eatenKcal, 0),
      });
    }
    if (summary.ringLabelKey === 'ring.to_target') {
      return t('heute.ring.live_to_target', { n: displayStr, goal: goalStr });
    }
    if (summary.ringLabelKey === 'ring.over') {
      return t('heute.ring.live_over', { n: displayStr, goal: goalStr });
    }
    return t('heute.ring.live_remaining', { n: displayStr, goal: goalStr });
  }, [fmtNumber, summary, t]);

  const hasTargets = !profileLoading && targets.ok && summary !== null;

  const journey = useMemo(
    () => weightJourneySummary(entries, todayKey),
    [entries, todayKey],
  );

  const progressSub = journey
    ? t('progress.card.sub', {
        start: fmtNumber(journey.startKg, 1),
        now: fmtNumber(journey.nowKg, 1),
        delta: formatSignedDelta(journey.deltaKg, fmtNumber),
        date: fmtDate(isoToLocalDate(journey.startDate), {
          day: 'numeric',
          month: 'short',
        }),
      })
    : t('progress.empty');

  return (
    <Screen
      header={
        <div className="edo-row edo-row-between">
          <div className="edo-grow">
            <h1 data-testid="today-heading">{headingText}</h1>
            <p className="edo-cap" data-testid="today-date">
              {formattedDate}
            </p>
          </div>
          {hasTargets ? (
            <button
              type="button"
              className="edo-goal-chip"
              aria-label={t('heute.goal_chip_aria', { goal: goalLabel })}
              data-testid="today-goal-chip"
              onClick={() => void navigate('/profil/ziel')}
            >
              <Icon name={GOAL_ICONS[profile.goal]} size="sm" />
              <span>{goalLabel}</span>
            </button>
          ) : null}
        </div>
      }
      actions={
        hasTargets ? (
          <div className="edo-actions-row">
            <button
              type="button"
              className="edo-btn"
              data-testid="today-open-plan-btn"
              onClick={() => void navigate('/plan')}
            >
              <Icon name="cal" size="sm" />
              <span>{t('heute.plan.open_plan')}</span>
            </button>
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              data-testid="today-open-recipes-btn"
              onClick={() => void navigate('/rezepte')}
            >
              <Icon name="utensils" size="sm" />
              <span>{t('rezepte.rezepte')}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="edo-btn"
            data-testid="today-setup-btn"
            onClick={() => void navigate('/onboarding')}
          >
            <Icon name="target" size="sm" />
            <span>{t('start.setup_profile')}</span>
          </button>
        )
      }
      actionsLabel={t('heute.actions_label')}
    >
      <div className="edo-stack" data-testid="today-page">
        {!profileLoading && !hasTargets ? (
          <section
            className="edo-card edo-card-mint edo-stack-sm"
            data-testid="today-setup-card"
          >
            <h2>{t('heute.setup.title')}</h2>
            <p className="edo-sub">{t('heute.setup.text')}</p>
          </section>
        ) : null}

        {hasTargets && summary ? (
          <>
            <HealthSafetyNotices
              goal={profile.goal}
              safety={safety}
              onOpenHelp={() => void navigate('/profil/hilfe')}
            />

            {targets.ok &&
            targets.customKcal?.awaitingMedicalConfirmation === true ? (
              <SafetyBanner
                tone="warn"
                title={t('kcal.low.title')}
                text={t('heute.low_kcal_banner', {
                  safe: fmtNumber(targets.kcalSafe, 0),
                })}
                actionLabel={t('heute.low_kcal_action')}
                onAction={() => void navigate('/profil/ziel')}
                testId="today-low-kcal-banner"
              />
            ) : null}

            <button
              type="button"
              className="edo-card edo-progress-card"
              aria-label={t('progress.open')}
              data-testid="today-progress-card"
              onClick={() =>
                void navigate('/gewicht', { state: { from: 'heute' } })
              }
            >
              <span className="edo-circ" aria-hidden="true">
                <Icon name="chart" />
              </span>
              <span className="edo-grow">
                <b>{t('progress.title')}</b>
                <small className="edo-cap" data-testid="today-progress-sub">
                  {progressSub}
                </small>
              </span>
              <Icon name="chev" size="sm" />
            </button>

            <CalorieRingCard
              progress={summary.kcalProgress}
              ringNumberText={fmtNumber(summary.ringDisplayKcal, 0)}
              ringLabelText={t(RING_LABEL_KEYS[summary.ringLabelKey])}
              ringAriaLabel={t('heute.ring.aria', {
                eaten: fmtNumber(summary.eatenKcal, 0),
                goal: fmtNumber(summary.goalKcal, 0),
              })}
              liveSummaryText={liveSummaryText}
              overTone={
                profile.goal === 'gain'
                  ? summary.overOrReached
                    ? 'ok'
                    : 'normal'
                  : summary.overOrReached
                    ? 'warn'
                    : 'normal'
              }
              targetLabel={t('heute.stat.target')}
              targetValueText={t('recipe.kcal', {
                n: fmtNumber(summary.goalKcal, 0),
              })}
              eatenLabel={t('heute.stat.eaten')}
              eatenValueText={t('recipe.kcal', {
                n: fmtNumber(summary.eatenKcal, 0),
              })}
              plannedLabel={t('heute.stat.planned')}
              plannedValueText={t('recipe.kcal', {
                n: fmtNumber(summary.plannedKcal, 0),
              })}
              palNoteText={t('sum.pal_note')}
            />

            <PlanAdaptSection />

            <ProteinBarCard
              title={t('heute.protein.title')}
              valueText={t('heute.protein.value', {
                eaten: fmtNumber(summary.eatenProteinG, 0),
                target: fmtNumber(summary.proteinTargetG, 0),
              })}
              eatenG={summary.eatenProteinG}
              targetG={summary.proteinTargetG}
              plannedText={t('heute.protein.planned', {
                planned: fmtNumber(summary.plannedProteinG, 0),
              })}
              statusText={
                summary.proteinMet
                  ? t('heute.protein.met')
                  : t('heute.protein.open', {
                      n: fmtNumber(summary.proteinRemainingG, 0),
                    })
              }
              met={summary.proteinMet}
              recipesCtaLabel={t('heute.protein.recipes_cta')}
              onOpenRecipes={() => void navigate('/rezepte')}
            />
          </>
        ) : null}

        <section
          className="edo-card edo-stack-sm"
          aria-labelledby="today-plan-heading"
          data-testid="today-plan-card"
        >
          <div className="edo-row edo-row-between">
            <h2 id="today-plan-heading">{t('heute.plan.title')}</h2>
          </div>

          <p className="edo-cap" data-testid="today-plan-summary">
            {t('heute.plan.summary', {
              plannedKcal: fmtNumber(plannedTotals.kcal, 0),
              plannedProtein: fmtNumber(plannedTotals.protein, 0),
              eatenKcal: fmtNumber(eatenTotals.kcal, 0),
            })}
          </p>

          {todayItems.length === 0 ? (
            <p className="edo-sub" data-testid="today-plan-empty">
              {t('heute.plan.empty')}
            </p>
          ) : (
            <div className="edo-stack-sm" data-testid="today-meal-list">
              {todayItems.map((item) => {
                const recipe = getRecipe(item.recipeId);
                if (!recipe) {
                  return null;
                }
                const title =
                  getRecipeTitle(item.recipeId, lang) ??
                  t('detail.missing_recipe_text');
                const nutrition = nutrientsForServings(
                  recipe,
                  item.portions,
                  undefined,
                  item.variant,
                );
                const photo = getRecipePhoto(item.recipeId, 'thumb');
                const isEaten = item.eaten === true;

                return (
                  <div
                    key={item.id}
                    className="edo-today-meal"
                    data-testid={`today-meal-row-${item.id}`}
                  >
                    <button
                      type="button"
                      className="edo-today-meal-main"
                      onClick={() =>
                        void navigate(`/rezept/${item.recipeId}`, {
                          state:
                            item.variant === 'anti_inflammatory'
                              ? { variant: 'anti_inflammatory' }
                              : undefined,
                        })
                      }
                    >
                      <span className="edo-today-meal-thumb" aria-hidden="true">
                        {photo ? (
                          <img
                            className="edo-today-meal-img"
                            src={photo.src}
                            alt=""
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <Icon name="leaf" size="sm" />
                        )}
                      </span>
                      <span className="edo-today-meal-info">
                        <small>
                          {t(MEAL_LABEL_KEYS[item.slot])} ·{' '}
                          {t('heute.meal.portions', { n: item.portions })}
                        </small>
                        <b>{title}</b>
                        {item.variant === 'anti_inflammatory' ? (
                          <span
                            className="edo-ai-variant-tag edo-ai-variant-adapted"
                            data-testid={`today-variant-${item.id}`}
                            data-variant="anti_inflammatory"
                          >
                            {t('ai.variant.adapted')}
                          </span>
                        ) : null}
                        <small>
                          {t('recipe.kcal', {
                            n: fmtNumber(nutrition.kcal, 0),
                          })}{' '}
                          ·{' '}
                          {t('recipe.protein', {
                            n: fmtNumber(Math.round(nutrition.protein), 0),
                          })}
                        </small>
                      </span>
                    </button>

                    <button
                      type="button"
                      className={
                        isEaten ? 'edo-eaten-btn is-eaten' : 'edo-eaten-btn'
                      }
                      aria-pressed={isEaten}
                      aria-label={`${isEaten ? t('heute.meal.marked_eaten') : t('heute.meal.mark_eaten')}: ${title}`}
                      data-testid={`today-eaten-toggle-${item.id}`}
                      onClick={() => void toggleItemEaten(item.id)}
                    >
                      <Icon name="check" size="sm" />
                      <span>
                        {isEaten
                          ? t('heute.meal.marked_eaten')
                          : t('heute.meal.mark_eaten')}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section
          className="edo-card edo-stack-sm"
          data-testid="today-disclaimer-card"
        >
          <p className="edo-cap">{t('disclaimer.short')}</p>
          <div className="edo-today-links">
            <button
              type="button"
              className="edo-link-chip"
              data-testid="today-legal-link"
              onClick={() => void navigate('/profil/rechtliches')}
            >
              <Icon name="file" size="sm" />
              <span>{t('heute.disclaimer_link')}</span>
            </button>
            <button
              type="button"
              className="edo-link-chip"
              data-testid="today-help-link"
              onClick={() => void navigate('/profil/hilfe')}
            >
              <Icon name="heart" size="sm" />
              <span>{t('doctor.hint.help_link')}</span>
            </button>
          </div>
        </section>
      </div>
    </Screen>
  );
}
