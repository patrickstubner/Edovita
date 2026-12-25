import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  getRecipe,
  getRecipePhoto,
  getRecipeText,
  listRecipes,
} from '../catalog/index.ts';
import {
  FilterChipBar,
  Icon,
  PlanSheet,
  PlanShareSheet,
  ReceivedShareCard,
  RemoveShareDialog,
  Screen,
  SharedLinkBanner,
  SenderFilterSheet,
  ShareSheet,
  SlotConflictDialog,
  Toast,
  type PlanDayOption,
  type PlanPickOption,
  type PlanSlotOption,
  type RecipePaletteTone,
} from '../components/index.ts';
import {
  PLAN_SLOTS,
  addDaysIso,
  canAdaptForAntiInflammatory,
  coercePlanPortions,
  newPlanItemId,
  parseIsoDateLocal,
  planPickerDates,
  recipeFitsPlanSlot,
  mergeSharedPlanDays,
  exclusivePlanSlotItem,
  planSlotConflictItem,
  planSlotIsFilled,
  sharedMealAlreadyTaken,
  todayIso,
  sharedPlanDaysFromHistory,
  sharedPlanDaysFromReceived,
  asRecipeId,
  emptyFilterState,
  senderGroupsWithReceived,
  senderNamesFor,
  type PlanItem,
  type PlanSlot,
  type RecipeId,
  type RecipeVariant,
} from '../domain/index.ts';
import { stablePartitionBudgetFit } from '../health/index.ts';
import {
  useI18n,
  useMealShare,
  usePlan,
  usePlanInfiniteList,
  usePlanShopping,
  useReceivedShares,
  useShareHistory,
  useShareLanding,
  useTodayDate,
  useTodayEnergy,
} from '../hooks/index.ts';
import {
  MEAL_LABEL_KEYS,
  MEAL_SHORT_LABEL_KEYS,
  displayFilterChips,
  filterOpenLabel,
  senderChipLabel,
} from '../i18n/index.ts';
import { dayPlanNutrition, nutrientsForServings } from '../nutrition/index.ts';
import { PlanAdaptSection } from './PlanAdaptSection.tsx';

const TONE_BY_RECIPE: Readonly<Record<string, RecipePaletteTone>> = {
  oven_salmon: 'c1',
  lentil_curry: 'c2',
  thai_curry: 'c3',
  pho: 'c4',
  birchermuesli: 'c6',
};

function toneForRecipe(id: string): RecipePaletteTone {
  return Object.hasOwn(TONE_BY_RECIPE, id) ? TONE_BY_RECIPE[id]! : 'c1';
}

interface PlanSheetState {
  readonly mode: 'pick' | 'form';
  readonly date: string;
  readonly slot: PlanSlot;
  readonly filterMeal?: PlanSlot;
  readonly itemId?: string;
  readonly recipeId?: RecipeId;
  readonly portions: number;
  readonly variant: RecipeVariant;
}

/**
 * Meal plan screen (`#/plan`): infinite dated day list, four slots,
 * daily totals from `nutrientsForServings`, swap/remove, plan sheet,
 * and the fixed «Create shopping list» button (`#planMakeShop`).
 */
export function PlanPage() {
  const { lang, fmtDate, fmtNumber, t } = useI18n();
  const { plan } = usePlan();
  const { todayKey: today } = useTodayDate();
  const { budgetFitIds } = useTodayEnergy();
  const share = useMealShare();
  const {
    makeShopFromPlan,
    syncUpsertPlanItem,
    syncRemovePlanItem,
  } = usePlanShopping();
  const infinite = usePlanInfiniteList(today);
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as {
    planAdded?: boolean;
    planToast?: string;
  } | null;
  const initialPlanAdded = Boolean(locationState?.planAdded);
  const initialPlanToast =
    typeof locationState?.planToast === 'string' ? locationState.planToast : null;

  const { store: shareStore } = useShareHistory();
  const {
    doc: receivedDoc,
    remove: removeReceivedShare,
    dropDay: dropReceivedShareDay,
  } = useReceivedShares();
  const [removeDay, setRemoveDay] = useState<{
    readonly sid: string;
    readonly from: string;
    readonly when: string;
    readonly date: string | null;
  } | null>(null);
  const receivedPlans = receivedDoc.entries.filter(
    (entry) =>
      entry.value.kind === 'day' ||
      entry.value.kind === 'week' ||
      entry.value.kind === 'dates',
  );
  const [senderName, setSenderName] = useState<string | null>(null);
  const [senderPaused, setSenderPaused] = useState(false);
  const applyLandingSender = useCallback((name: string) => {
    setSenderName(name);
    setSenderPaused(false);
  }, [setSenderName, setSenderPaused]);
  const landing = useShareLanding('plan', senderName, applyLandingSender);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sheet, setSheet] = useState<PlanSheetState | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(() =>
    initialPlanToast ?? (initialPlanAdded ? t('recipe.addplan.toast') : null),
  );
  const [pendingWrite, setPendingWrite] = useState<{
    readonly item: PlanItem;
    readonly ownName: string;
    readonly newName: string;
    readonly when: string;
    readonly slotLabel: string;
    readonly from?: string;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMsg(message);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    },
    [],
  );

  // Router-State nach Weiterleitung aus Rezept-Detail zurücksetzen und Toast nach 3,2 s ausblenden
  useEffect(() => {
    if (!initialPlanAdded) {
      return;
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 3200);
    void navigate('/plan', { replace: true, state: null });
  }, [initialPlanAdded, navigate]);

  const tomorrow = addDaysIso(today, 1);
  const yesterday = addDaysIso(today, -1);
  const dates = infinite.dates;
  const allRecipes = useMemo(() => listRecipes(), []);
  const knownRecipeIds = useMemo(
    () => new Set(allRecipes.map((recipe) => recipe.id)),
    [allRecipes],
  );

  const dayHeading = useCallback(
    (iso: string): string =>
      fmtDate(parseIsoDateLocal(iso), {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    [fmtDate],
  );

  const dayRelLabel = useCallback(
    (iso: string): string => {
      if (iso === today) return t('plan.today');
      if (iso === yesterday) return t('plan.yesterday');
      if (iso === tomorrow) return t('plan.tomorrow');
      return '';
    },
    [t, today, tomorrow, yesterday],
  );

  const dayLabel = useCallback(
    (iso: string): string => {
      const rel = dayRelLabel(iso);
      return rel || dayHeading(iso);
    },
    [dayHeading, dayRelLabel],
  );

  const recipeTitle = useCallback(
    (id: RecipeId): string => {
      const txt = getRecipeText(id, lang);
      return txt ? txt.title : id;
    },
    [lang],
  );

  const dayOptions = useMemo<readonly PlanDayOption[]>(
    () =>
      planPickerDates(undefined, sheet?.date).map((iso) => ({
        iso,
        label: dayLabel(iso),
        ...(sheet?.slot && planSlotIsFilled(plan, iso, sheet.slot)
          ? { filledLabel: t('plan.day.filled') }
          : {}),
      })),
    [dayLabel, plan, sheet, t],
  );

  const slotOptions = useMemo<readonly PlanSlotOption[]>(
    () =>
      PLAN_SLOTS.map((slot) => ({
        slot,
        label: t(MEAL_SHORT_LABEL_KEYS[slot]),
      })),
    [t],
  );

  const pickOptions = useMemo<readonly PlanPickOption[]>(() => {
    if (!sheet || sheet.mode !== 'pick') {
      return [];
    }
    const filter = sheet.filterMeal;
    const filtered = allRecipes.filter((r) => recipeFitsPlanSlot(r.meal, filter));
    const ordered = stablePartitionBudgetFit(filtered, budgetFitIds);
    return ordered.map((r) => ({
      id: r.id,
      title: recipeTitle(r.id),
      mealLabel: t(MEAL_LABEL_KEYS[r.meal]),
    }));
  }, [allRecipes, budgetFitIds, recipeTitle, sheet, t]);

  const handleOpenAdd = useCallback((date: string, slot: PlanSlot) => {
    setSheet({
      mode: 'pick',
      date,
      slot,
      filterMeal: slot,
      portions: 2,
      variant: 'original',
    });
  }, [setSheet]);

  const handleOpenSwap = useCallback((item: PlanItem) => {
    setSheet({
      mode: 'pick',
      date: item.date,
      slot: item.slot,
      filterMeal: item.slot,
      itemId: item.id,
      portions: item.portions,
      variant:
        item.variant === 'anti_inflammatory' ? 'anti_inflammatory' : 'original',
    });
  }, [setSheet]);

  const handlePickRecipe = useCallback((recipeId: RecipeId) => {
    const rec = getRecipe(recipeId);
    const adaptable = canAdaptForAntiInflammatory(rec);
    setSheet((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        mode: 'form',
        recipeId,
        portions: prev.itemId
          ? prev.portions
          : coercePlanPortions(rec?.servings ?? 2),
        variant: adaptable ? prev.variant : 'original',
      };
    });
  }, [setSheet]);

  const handleConfirmSheet = useCallback(() => {
    if (!sheet || !sheet.recipeId) {
      return;
    }
    const rec = getRecipe(sheet.recipeId);
    const useAdapted =
      sheet.variant === 'anti_inflammatory' && canAdaptForAntiInflammatory(rec);
    const nextItem: PlanItem = {
      id: sheet.itemId ?? newPlanItemId(),
      date: sheet.date,
      slot: sheet.slot,
      recipeId: sheet.recipeId,
      portions: coercePlanPortions(sheet.portions),
      ...(useAdapted ? { variant: 'anti_inflammatory' as const } : {}),
    };
    const name = recipeTitle(sheet.recipeId);
    const whenShort = fmtDate(parseIsoDateLocal(nextItem.date), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
    const slotLabel = t(MEAL_LABEL_KEYS[nextItem.slot]);
    const conflict = planSlotConflictItem(
      plan,
      nextItem.date,
      nextItem.slot,
      nextItem.recipeId,
      sheet.itemId,
    );
    setSheet(null);
    if (conflict) {
      setPendingWrite({
        item: nextItem,
        ownName: recipeTitle(conflict.recipeId),
        newName: name,
        when: dayHeading(nextItem.date),
        slotLabel,
      });
      return;
    }
    void syncUpsertPlanItem(nextItem).then(() => {
      showToast(t('plan.take.done', { name, when: whenShort, slot: slotLabel }));
    });
  }, [
    dayHeading,
    fmtDate,
    plan,
    recipeTitle,
    setSheet,
    sheet,
    showToast,
    syncUpsertPlanItem,
    t,
  ]);

  const writePendingItem = useCallback(() => {
    if (!pendingWrite) return;
    const { item, newName, slotLabel } = pendingWrite;
    const whenShort = fmtDate(parseIsoDateLocal(item.date), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
    setPendingWrite(null);
    void syncUpsertPlanItem(item).then(() => {
      showToast(
        t('plan.take.done', { name: newName, when: whenShort, slot: slotLabel }),
      );
    });
  }, [fmtDate, pendingWrite, showToast, syncUpsertPlanItem, t]);

  const keepPendingItem = useCallback(() => {
    if (!pendingWrite) return;
    setPendingWrite(null);
    showToast(t('plan.conflict.kept'));
  }, [pendingWrite, showToast, t]);

  const handleTakeSharedMeal = useCallback(
    (
      date: string,
      slot: PlanSlot,
      recipeId: RecipeId,
      portions: number,
      variant: PlanItem['variant'],
      from: string,
    ) => {
      if (!knownRecipeIds.has(recipeId)) {
        return;
      }
      const id = recipeId;
      const item: PlanItem = {
        id: newPlanItemId(),
        date,
        slot,
        recipeId: id,
        portions: coercePlanPortions(portions),
        ...(variant === 'anti_inflammatory'
          ? { variant: 'anti_inflammatory' as const }
          : {}),
      };
      const name = recipeTitle(id);
      const slotLabel = t(MEAL_LABEL_KEYS[slot]);
      const conflict = planSlotConflictItem(plan, date, slot, recipeId);
      if (conflict) {
        setPendingWrite({
          item,
          ownName: recipeTitle(conflict.recipeId),
          newName: name,
          when: dayHeading(date),
          slotLabel,
          ...(from ? { from } : {}),
        });
        return;
      }
      const whenShort = fmtDate(parseIsoDateLocal(date), {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      void syncUpsertPlanItem(item).then(() => {
        showToast(t('plan.take.done', { name, when: whenShort, slot: slotLabel }));
      });
    },
    [
      dayHeading,
      fmtDate,
      knownRecipeIds,
      plan,
      recipeTitle,
      showToast,
      syncUpsertPlanItem,
      t,
    ],
  );

  const planGroups = useMemo(
    () => senderGroupsWithReceived(shareStore, receivedDoc.entries),
    [receivedDoc.entries, shareStore],
  );
  const planSenders = useMemo(
    () => senderNamesFor(planGroups, 'plan'),
    [planGroups],
  );
  const senderRecipes = useMemo(() => {
    if (senderName === null || senderPaused) {
      return null;
    }
    const group = planGroups.find((item) => item.name === senderName);
    return new Set(group?.recipes ?? []);
  }, [planGroups, senderName, senderPaused]);
  const itemVisible = (item: PlanItem): boolean =>
    senderRecipes === null || senderRecipes.has(item.recipeId);
  const visiblePlanCount = plan.items.filter(itemVisible).length;
  const filterHidPlan =
    senderRecipes !== null && plan.items.length > 0 && visiblePlanCount === 0;
  const sharedDays = useMemo(() => {
    const sender = senderName !== null && !senderPaused ? senderName : null;
    return mergeSharedPlanDays(
      sharedPlanDaysFromHistory(shareStore, knownRecipeIds, undefined, sender),
      sharedPlanDaysFromReceived(
        receivedDoc.entries,
        knownRecipeIds,
        undefined,
        sender,
      ),
    );
  }, [knownRecipeIds, receivedDoc.entries, senderName, senderPaused, shareStore]);
  const sharedByDate = useMemo(() => {
    const map = new Map<string, (typeof sharedDays)[number]>();
    for (const day of sharedDays) {
      map.set(day.date, day);
    }
    return map;
  }, [sharedDays]);
  const planChips = displayFilterChips(
    t,
    emptyFilterState(),
    senderName === null ? null : { name: senderName, paused: senderPaused },
  );

  const handleMakeShop = useCallback(() => {
    void makeShopFromPlan().then((res) => {
      void navigate('/einkauf', {
        state: {
          shopToast: {
            message: res.message,
            canUndo: false,
            isPlanUndo: false,
          },
        },
      });
    });
  }, [makeShopFromPlan, navigate]);

  return (
    <Screen
      bodyRef={infinite.bodyRef}
      onBodyScroll={infinite.onBodyScroll}
      header={
        <div>
          <h1>{t('plan.title')}</h1>
          <p className="edo-cap">{t('plan.sub')}</p>
        </div>
      }
      actions={
        <button
          id="planMakeShop"
          type="button"
          className="edo-btn"
          data-testid="plan-make-shop-btn"
          onClick={handleMakeShop}
        >
          <Icon name="cart" size="sm" />
          <span>{t('plan.shop')}</span>
        </button>
      }
      actionsLabel={t('plan.title')}
      overlay={
        infinite.showJump ? (
          <button
            type="button"
            className="edo-plan-jump"
            data-testid="plan-jump-today"
            aria-label={t('plan.jump.today')}
            onClick={infinite.scrollToToday}
          >
            <span aria-hidden="true">↑</span>
          </button>
        ) : null
      }
    >
      <div className="edo-stack">
        <FilterChipBar
          chips={planChips}
          openLabel={filterOpenLabel(t, planChips.filter((chip) => !chip.paused).length)}
          t={t}
          testId="plan-filters"
          onOpen={() => setFilterOpen(true)}
          onPause={() => setSenderPaused((prev) => !prev)}
          onRemove={() => {
            setSenderName(null);
            setSenderPaused(false);
            landing.dismiss();
          }}
        />
        {landing.visible ? (
          <SharedLinkBanner
            screen="plan"
            paused={senderPaused}
            senderLabel={senderChipLabel(t, landing.from)}
            t={t}
          />
        ) : null}
        {receivedPlans.map((entry) => {
          if (
            senderName !== null &&
            !senderPaused &&
            (entry.value.from ?? '') !== senderName
          ) {
            return null;
          }
          return (
            <ReceivedShareCard
              key={entry.sid}
              sid={entry.sid}
              from={entry.value.from ?? ''}
              lines={[]}
              t={t}
              hideUnverified={landing.visible}
              removeLabel={t('e.remove')}
              onRemove={() =>
                setRemoveDay({
                  sid: entry.sid,
                  from: entry.value.from ?? '',
                  date: null,
                  when: fmtDate(
                    parseIsoDateLocal(
                      entry.value.kind === 'day'
                        ? entry.value.date
                        : entry.value.kind === 'week'
                          ? entry.value.start
                          : entry.value.kind === 'dates'
                            ? (entry.value.dates[0] ?? todayIso())
                            : todayIso(),
                    ),
                    {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                    },
                  ),
                })
              }
            />
          );
        })}
        {senderName !== null && !senderPaused ? (
          <p className="edo-cap" role="status" data-testid="plan-filter-note">
            {t('e.filter.plan.note', {
              name: senderName || t('e.from.unknown'),
            })}
          </p>
        ) : null}
        {filterHidPlan && senderName ? (
          <section
            className="edo-card edo-card-mint edo-stack"
            role="status"
            data-testid="plan-filter-empty"
          >
            <h2>
              {t('e.filter.plan.empty', {
                name: senderName || t('e.from.unknown'),
              })}
            </h2>
          </section>
        ) : null}
        <PlanAdaptSection />

        <div
          className={infinite.showJump ? 'edo-stack edo-plan-list-jump' : 'edo-stack'}
          data-testid="plan-list"
        >
          {share.canShareWeek || share.weekCaption() ? (
            <div className="edo-card edo-stack-sm" data-testid="share-week-card">
              {share.canShareWeek ? (
                <button
                  type="button"
                  className="edo-btn edo-btn-secondary"
                  data-testid="share-week"
                  onClick={share.openWeek}
                >
                  <Icon name="link" size="sm" />
                  <span>{t('sh.plan.week')}</span>
                </button>
              ) : null}
              {share.weekCaption() ? (
                <p
                  className={
                    share.weekCaption()?.changed
                      ? 'edo-share-cap edo-share-cap-changed'
                      : 'edo-share-cap'
                  }
                  data-testid="share-week-caption"
                >
                  {share.weekCaption()?.text}
                </p>
              ) : null}
            </div>
          ) : null}
          {dates.map((iso) => {
            const dayItems = plan.items.filter((it) => it.date === iso);
            const visibleDayItems = dayItems.filter(itemVisible);
            const totals = dayPlanNutrition(visibleDayItems, getRecipe);

            return (
              <section
                key={iso}
                className={
                  iso === today ? 'edo-plan-day edo-plan-day-today' : 'edo-plan-day'
                }
                data-testid={`plan-day-${iso}`}
                data-plan-date={iso}
              >
                <div className="edo-plan-day-head">
                  <div>
                    <b>{dayHeading(iso)}</b>
                    {dayRelLabel(iso) ? (
                      <p className="edo-cap" data-testid={`plan-day-rel-${iso}`}>
                        {dayRelLabel(iso)}
                      </p>
                    ) : null}
                  </div>
                  {totals.hasValues ? (
                    <span
                      className="edo-cap"
                      data-testid={`plan-day-total-${iso}`}
                    >
                      {t('plan.total', {
                        kcal: fmtNumber(totals.kcal),
                        p: fmtNumber(totals.protein),
                      })}
                    </span>
                  ) : null}
                </div>
                {share.canShareDay(iso) ? (
                  <button
                    type="button"
                    className="edo-share-textbtn"
                    data-testid={`share-day-${iso}`}
                    onClick={() => share.openDay(iso)}
                  >
                    {t('sh.plan.day')}
                  </button>
                ) : null}
                {share.dayCaption(iso) ? (
                  <p
                    className={
                      share.dayCaption(iso)?.changed
                        ? 'edo-share-cap edo-share-cap-changed'
                        : 'edo-share-cap'
                    }
                    data-testid={`share-day-caption-${iso}`}
                  >
                    {share.dayCaption(iso)?.text}
                  </p>
                ) : null}

                {PLAN_SLOTS.map((slot) => {
                  const slotItemsAll = dayItems.filter((it) => it.slot === slot);
                  const slotItems = slotItemsAll.filter(itemVisible);
                  const showAddButton =
                    slot === 'snack' || slotItemsAll.length === 0;

                  return (
                    <div
                      key={slot}
                      className="edo-plan-slot"
                      data-testid={`plan-slot-${iso}-${slot}`}
                    >
                      <p className="edo-plan-slot-label">
                        {t(MEAL_LABEL_KEYS[slot])}
                      </p>

                      {slotItems.map((it) => {
                        const rec = getRecipe(it.recipeId);
                        const title = recipeTitle(it.recipeId);
                        const photo = rec ? getRecipePhoto(rec, 'thumb') : null;
                        const itemTotals = rec
                          ? nutrientsForServings(
                              rec,
                              it.portions,
                              undefined,
                              it.variant,
                            )
                          : null;
                        const metaText = itemTotals
                          ? `${t('plan.portions')} · ${it.portions} · ${t(
                              'plan.total',
                              {
                                kcal: fmtNumber(itemTotals.kcal),
                                p: fmtNumber(Math.round(itemTotals.protein)),
                              },
                            )}`
                          : `${t('plan.portions')} · ${it.portions}`;

                        return (
                          <div
                            key={it.id}
                            className="edo-plan-item"
                            data-testid={`plan-item-${it.id}`}
                          >
                            {rec ? (
                              <div
                                className={
                                  photo
                                    ? 'edo-plan-thumb edo-rimg-has-photo'
                                    : `edo-plan-thumb edo-rimg-ph edo-rimg-${toneForRecipe(rec.id)}`
                                }
                                aria-hidden="true"
                              >
                                {photo ? (
                                  <img
                                    className="edo-plan-thumb-img"
                                    src={photo.src}
                                    alt=""
                                    width={photo.width}
                                    height={photo.height}
                                    loading="lazy"
                                    decoding="async"
                                  />
                                ) : (
                                  <span className="edo-rimg-placeholder">
                                    <Icon name="leaf" size="sm" />
                                  </span>
                                )}
                              </div>
                            ) : null}

                            <button
                              type="button"
                              className="edo-plan-item-main edo-grow"
                              aria-label={t('plan.filled', {
                                name: title,
                                n: it.portions,
                              })}
                              data-testid={`plan-open-${it.id}`}
                              onClick={() =>
                                navigate(`/rezept/${it.recipeId}`, {
                                  state:
                                    it.variant === 'anti_inflammatory'
                                      ? { variant: 'anti_inflammatory' }
                                      : undefined,
                                })
                              }
                            >
                              <b>{title}</b>
                              <span className="edo-cap edo-plan-item-meta">
                                {metaText}
                              </span>
                              {it.variant === 'anti_inflammatory' ? (
                                <span
                                  className="edo-ai-variant-tag edo-ai-variant-adapted"
                                  data-testid={`plan-variant-${it.id}`}
                                  data-variant="anti_inflammatory"
                                >
                                  {t('ai.variant.adapted')}
                                </span>
                              ) : canAdaptForAntiInflammatory(rec) ? (
                                <span
                                  className="edo-ai-variant-tag edo-ai-variant-original"
                                  data-testid={`plan-variant-${it.id}`}
                                  data-variant="original"
                                >
                                  {t('ai.variant.original')}
                                </span>
                              ) : null}
                            </button>

                            <div className="edo-plan-actions">
                              <button
                                type="button"
                                className="edo-plan-iconbtn"
                                aria-label={`${t('plan.swap')}: ${title}`}
                                data-testid={`plan-swap-${it.id}`}
                                onClick={() => handleOpenSwap(it)}
                              >
                                <Icon name="utensils" size="sm" />
                              </button>
                              <button
                                type="button"
                                className="edo-plan-iconbtn"
                                aria-label={t('plan.slot.remove', {
                                  name: title,
                                })}
                                data-testid={`plan-remove-${it.id}`}
                                onClick={() => void syncRemovePlanItem(it.id)}
                              >
                                <Icon name="trash" size="sm" />
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {showAddButton ? (
                        <button
                          type="button"
                          className="edo-plan-empty"
                          data-testid={`plan-add-${iso}-${slot}`}
                          onClick={() => handleOpenAdd(iso, slot)}
                        >
                          {t('plan.slot.empty')}
                        </button>
                      ) : null}
                    </div>
                  );
                })}
                {(sharedByDate.get(iso)?.senders ?? []).map((block) => (
                  <div
                    key={`${iso}-${block.from || 'unknown'}`}
                    className="edo-plan-shared"
                    data-testid={`plan-shared-${iso}`}
                  >
                    <p className="edo-plan-shared-from">
                      {block.from
                        ? t('plan.shared.from', { name: block.from })
                        : t('plan.shared.unknown')}
                    </p>
                    {block.meals[0] ? (
                      <button
                        type="button"
                        className="edo-btn edo-btn-secondary edo-plan-shared-remove"
                        data-testid={`plan-shared-remove-${iso}-${block.meals[0].sid}`}
                        onClick={() =>
                          setRemoveDay({
                            sid: block.meals[0]!.sid,
                            from: block.from,
                            date: iso,
                            when: fmtDate(parseIsoDateLocal(iso), {
                              weekday: 'long',
                              day: 'numeric',
                              month: 'long',
                            }),
                          })
                        }
                      >
                        {t('e.remove')}
                      </button>
                    ) : null}
                    {block.meals.map((meal, index) => {
                      const mealTitle = recipeTitle(asRecipeId(meal.recipeId));
                      const taken = sharedMealAlreadyTaken(
                        plan,
                        iso,
                        meal.slot,
                        meal.recipeId,
                      );
                      const own = exclusivePlanSlotItem(plan, iso, meal.slot);
                      const yours =
                        own && own.recipeId !== meal.recipeId
                          ? recipeTitle(own.recipeId)
                          : null;
                      return (
                        <div
                          key={`${meal.sid}-${meal.slot}-${meal.recipeId}-${index}`}
                          className="edo-plan-shared-meal"
                          data-testid={`plan-shared-meal-${iso}-${meal.slot}-${meal.recipeId}`}
                        >
                          <p className="edo-cap">
                            {t(MEAL_LABEL_KEYS[meal.slot])}
                            {' · '}
                            {mealTitle}
                            {' · '}
                            {meal.portions}
                          </p>
                          {yours ? (
                            <p
                              className="edo-plan-yours"
                              data-testid={`plan-yours-${iso}-${meal.slot}`}
                            >
                              {t('plan.take.yours', { name: yours })}
                            </p>
                          ) : null}
                          {taken ? (
                            <p
                              className="edo-plan-taken"
                              data-testid={`plan-taken-${iso}-${meal.slot}-${meal.recipeId}`}
                            >
                              {t('plan.take.taken')}
                            </p>
                          ) : (
                            <button
                              type="button"
                              className="edo-btn edo-plan-take-btn"
                              data-testid={`plan-take-${iso}-${meal.slot}-${meal.recipeId}`}
                              aria-label={t('plan.take.aria', {
                                name: mealTitle,
                                slot: t(MEAL_LABEL_KEYS[meal.slot]),
                              })}
                              onClick={() =>
                                handleTakeSharedMeal(
                                  iso,
                                  meal.slot,
                                  asRecipeId(meal.recipeId),
                                  meal.portions,
                                  meal.variant,
                                  block.from,
                                )
                              }
                            >
                              {t('plan.take')}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      </div>
      <PlanSheet
        open={sheet !== null}
        mode={sheet?.mode ?? 'pick'}
        title={sheet?.mode === 'pick' ? t('plan.pick') : t('plan.add.title')}
        closeLabel={t('dialog.close')}
        recipeTitle={sheet?.recipeId ? recipeTitle(sheet.recipeId) : undefined}
        pickOptions={pickOptions}
        searchPlaceholder={t('plan.pick.search')}
        emptyPickLabel={t('plan.pick.empty')}
        dayOptions={dayOptions}
        selectedDate={sheet?.date}
        slotOptions={slotOptions}
        selectedSlot={sheet?.slot}
        portions={sheet?.portions ?? 2}
        dayHeading={t('plan.day')}
        mealHeading={t('plan.meal')}
        portionsHeading={t('plan.portions')}
        portionsDecLabel={`${t('plan.portions')} −`}
        portionsIncLabel={`${t('plan.portions')} +`}
        variantHeading={
          sheet?.recipeId && canAdaptForAntiInflammatory(getRecipe(sheet.recipeId))
            ? t('ai.variant.label')
            : undefined
        }
        variantOptions={
          sheet?.recipeId && canAdaptForAntiInflammatory(getRecipe(sheet.recipeId))
            ? [
                { value: 'original', label: t('ai.variant.original') },
                { value: 'anti_inflammatory', label: t('ai.variant.adapted') },
              ]
            : undefined
        }
        selectedVariant={sheet?.variant ?? 'original'}
        confirmLabel={t('plan.confirm')}
        cancelLabel={t('plan.cancel')}
        onPickRecipe={handlePickRecipe}
        onSelectDate={(iso) =>
          setSheet((prev) => (prev ? { ...prev, date: iso } : null))
        }
        onSelectSlot={(slot) =>
          setSheet((prev) => (prev ? { ...prev, slot } : null))
        }
        onChangePortions={(portions) =>
          setSheet((prev) => (prev ? { ...prev, portions } : null))
        }
        onSelectVariant={(variant) =>
          setSheet((prev) => (prev ? { ...prev, variant } : null))
        }
        onConfirm={handleConfirmSheet}
        onClose={() => setSheet(null)}
      />

      <SlotConflictDialog
        open={pendingWrite !== null}
        title={t('plan.conflict.title')}
        lines={
          pendingWrite
            ? [
                t('plan.conflict.own', {
                  when: pendingWrite.when,
                  slot: pendingWrite.slotLabel,
                  name: pendingWrite.ownName,
                }),
                pendingWrite.from
                  ? t('plan.conflict.new.from', {
                      from: pendingWrite.from,
                      name: pendingWrite.newName,
                    })
                  : t('plan.conflict.new', { name: pendingWrite.newName }),
                t('plan.conflict.ask'),
              ]
            : []
        }
        overwriteLabel={t('plan.conflict.overwrite')}
        keepLabel={t('plan.conflict.keep')}
        closeLabel={t('dialog.close')}
        onOverwrite={writePendingItem}
        onKeep={keepPendingItem}
      />

      <SenderFilterSheet
        open={filterOpen}
        names={planSenders}
        selected={senderName}
        paused={senderPaused}
        t={t}
        testId="plan-filter-sheet"
        onSelect={(name) => {
          setSenderName(name);
          setSenderPaused(false);
          if (name === null) {
            landing.dismiss();
          }
        }}
        onClose={() => setFilterOpen(false)}
      />
      <RemoveShareDialog
        open={removeDay !== null}
        title={t('e.remove.title')}
        text={t('e.remove.text', {
          what: t('e.remove.what.day', { when: removeDay?.when ?? '' }),
          from: removeDay?.from.trim()
            ? t('sh.rx.from', { name: removeDay.from.trim() })
            : t('e.from.unknown'),
        })}
        note={t('e.remove.note')}
        removeLabel={t('e.remove')}
        cancelLabel={t('sh.btn.cancel')}
        closeLabel={t('dialog.close')}
        onRemove={() => {
          if (!removeDay) {
            return;
          }
          const sid = removeDay.sid;
          const date = removeDay.date;
          setRemoveDay(null);
          const work = date
            ? dropReceivedShareDay(sid, date)
            : removeReceivedShare(sid);
          void work.then((ok) => {
            if (ok) {
              setSenderName(null);
              setSenderPaused(false);
              landing.dismiss();
            }
          });
        }}
        onCancel={() => setRemoveDay(null)}
      />
      <Toast message={toastMsg} />
      {share.lengthSheet ? <PlanShareSheet {...share.lengthSheet} /> : null}
      {share.sheet ? <ShareSheet {...share.sheet} /> : null}
    </Screen>
  );
}
