import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { getRecipe, getRecipeText } from '../catalog/index.ts';
import type { PlanShareSheetProps } from '../components/PlanShareSheet.tsx';
import type { ShareSheetProps } from '../components/ShareSheet.tsx';
import {
  SHARE_MAX_DATES,
  SHARE_RANGE_DAYS_MAX,
  SHARE_RANGE_DAYS_MIN,
  addDaysIso,
  buildDatesShare,
  buildDayShare,
  buildRecipeShare,
  buildWeekShare,
  canAdaptForAntiInflammatory,
  clampSharePortions,
  defaultSharePortions,
  encodeShareImport,
  entryStatus,
  formatMealShareText,
  matchingShareEntry,
  otherRecipientLabels,
  parseIsoDateLocal,
  payloadForShare,
  pickNearestDates,
  prefillRecipient,
  recordShare,
  sanitizeShareFromDate,
  shareActionFor,
  shareCaption,
  shareDisplayName,
  shareHistoryFor,
  sharePageUrl,
  shareRangeDates,
  todayIso,
  type RecipeVariant,
  type ShareBuilt,
  type ShareHistoryStore,
  type ShareKind,
  type SharePlanRow,
} from '../domain/index.ts';
import { MEAL_LABEL_KEYS, type UiKey } from '../i18n/index.ts';
import { buildShareQrMatrix } from '../shopping/index.ts';
import { useI18n } from './useI18n.ts';
import { usePlan } from './usePlan.ts';
import { useShareHistory } from './useShareHistory.ts';

interface SessionBase {
  readonly view: 'length' | 'compose' | 'result';
  readonly label: string;
  readonly from: string;
  readonly error: '' | 'label' | 'encode';
  readonly busy: boolean;
  readonly status: string;
  readonly showUrl: boolean;
  readonly result: null | {
    readonly url: string;
    readonly from: string;
    readonly rev: number;
    readonly label: string;
    readonly qr: { readonly size: number; readonly path: string } | null;
  };
}

type PlanShareMode = 'all' | 1 | 2 | 3 | 4 | 5 | 6 | 7;

type Session = SessionBase &
  (
    | {
        readonly kind: 'recipe';
        readonly recipeId: string;
        readonly portions: number;
        readonly variant: RecipeVariant;
        readonly canAdapt: boolean;
      }
    | {
        readonly kind: 'plan';
        readonly start: string;
        readonly mode: PlanShareMode;
        readonly includePast: boolean;
        readonly fromDate: string;
      }
  );

export interface OpenRecipeShareOptions {
  readonly variant?: RecipeVariant;
}

const EMPTY_FIELDS = {
  view: 'compose' as const,
  error: '' as const,
  busy: false,
  status: '',
  showUrl: false,
  result: null,
};

function plannedDates(rows: readonly SharePlanRow[]): string[] {
  const dates = new Set<string>();
  for (const row of rows) {
    dates.add(row.date);
  }
  return [...dates].sort();
}

function clampPlanMode(raw: string): PlanShareMode {
  if (raw === 'all') {
    return 'all';
  }
  const value = Number(raw);
  if (value === 1) {
    return 1;
  }
  if (
    Number.isInteger(value) &&
    value >= SHARE_RANGE_DAYS_MIN &&
    value <= SHARE_RANGE_DAYS_MAX
  ) {
    return value as PlanShareMode;
  }
  return 'all';
}

function builtPlanShare(
  session: Extract<Session, { kind: 'plan' }>,
  rows: readonly SharePlanRow[],
  today: string,
): { built: ShareBuilt | null; omitted: readonly string[] } {
  if (session.mode === 'all') {
    const pick = pickNearestDates(
      plannedDates(rows),
      today,
      SHARE_MAX_DATES,
      session.includePast,
      session.includePast ? session.fromDate : '',
    );
    return { built: buildDatesShare(pick.dates, rows), omitted: pick.omitted };
  }
  if (session.mode === 1) {
    return { built: buildDayShare(session.start, rows), omitted: [] };
  }
  return {
    built: buildWeekShare(shareRangeDates(session.start, session.mode), rows),
    omitted: [],
  };
}

/**
 * Sender sheet state for a recipe or a plan share.
 * Plan shares open a duration picker first: all planned days, today, or 2–7 days.
 * History captions on a recipe card stay on the "shared" wording: the card
 * has no current portion, so a portion chosen in the sheet is not a change
 * of the card. The sheet button still says "Share update" when that hash differs.
 */
export function useMealShare() {
  const { plan } = usePlan();
  const { store, commit } = useShareHistory();
  const { lang, t, fmtDate } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(session);
  const storeRef = useRef<ShareHistoryStore>(store);
  const textRef = useRef('');

  useLayoutEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useLayoutEffect(() => {
    storeRef.current = store;
  }, [store]);

  const titleOf = useCallback(
    (recipeId: string): string => getRecipeText(recipeId, lang)?.title ?? recipeId,
    [lang],
  );

  const stamp = useCallback(
    (at: number): string =>
      fmtDate(new Date(at), { day: 'numeric', month: 'numeric', year: 'numeric' }),
    [fmtDate],
  );

  const longDate = useCallback(
    (iso: string): string =>
      fmtDate(parseIsoDateLocal(iso), {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
    [fmtDate],
  );

  const shortDate = useCallback(
    (iso: string): string =>
      fmtDate(parseIsoDateLocal(iso), { day: 'numeric', month: 'short' }),
    [fmtDate],
  );

  const compactDate = useCallback(
    (iso: string): string =>
      fmtDate(parseIsoDateLocal(iso), {
        weekday: 'short',
        day: 'numeric',
        month: 'numeric',
      }),
    [fmtDate],
  );

  const builtFor = useCallback(
    (current: Session): ShareBuilt | null => {
      if (current.kind === 'recipe') {
        return buildRecipeShare(current.recipeId, current.portions, current.variant);
      }
      return builtPlanShare(current, plan.items, todayIso()).built;
    },
    [plan.items],
  );

  const captionText = useCallback(
    (kind: ShareKind, tk: string, hash: string, forceShared: boolean): { text: string; changed: boolean } | null => {
      const model = shareCaption(store, kind, tk, hash, forceShared);
      if (!model) {
        return null;
      }
      const base = t(model.changed ? 'sh.cap.changed' : 'sh.cap.shared', {
        label: model.label,
        date: stamp(model.at),
      });
      const text =
        model.more > 0 ? `${base} ${t('sh.cap.more', { n: model.more })}` : base;
      return { text, changed: model.changed };
    },
    [stamp, store, t],
  );

  const close = useCallback(() => {
    setSession(null);
  }, []);

  const openRecipe = useCallback(
    (recipeId: string, options?: OpenRecipeShareOptions) => {
      const recipe = getRecipe(recipeId);
      if (!recipe) {
        return;
      }
      const canAdapt = canAdaptForAntiInflammatory(recipe);
      const variant: RecipeVariant =
        canAdapt && options?.variant === 'anti_inflammatory'
          ? 'anti_inflammatory'
          : 'original';
      setSession({
        ...EMPTY_FIELDS,
        kind: 'recipe',
        recipeId,
        portions: defaultSharePortions(recipe.servings),
        variant,
        canAdapt,
        label: prefillRecipient(storeRef.current, 'recipe', recipeId),
        from: storeRef.current.from,
      });
    },
    [],
  );

  const openPlan = useCallback(
    (start: string) => {
      if (plannedDates(plan.items).length === 0) {
        return;
      }
      setSession({
        ...EMPTY_FIELDS,
        view: 'length',
        kind: 'plan',
        start,
        mode: 'all',
        includePast: false,
        fromDate: '',
        label: '',
        from: storeRef.current.from,
      });
    },
    [plan.items],
  );

  const openDay = useCallback(
    (date: string) => {
      openPlan(date);
    },
    [openPlan],
  );

  const openWeek = useCallback(() => {
    openPlan(todayIso());
  }, [openPlan]);

  const submit = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || current.busy || current.view !== 'compose') {
      return;
    }
    const built = builtFor(current);
    const label = shareDisplayName(current.label);
    if (!built || !label) {
      setSession((prev) => (prev ? { ...prev, error: 'label' } : prev));
      return;
    }
    const from = shareDisplayName(current.from);
    setSession((prev) => (prev ? { ...prev, busy: true, error: '' } : prev));
    const planned = recordShare(storeRef.current, {
      kind: built.draft.kind,
      tk: built.draft.tk,
      label,
      from,
      h: built.draft.hash,
      now: Date.now(),
    });
    if (!planned.entry) {
      setSession((prev) => (prev ? { ...prev, busy: false, error: 'label' } : prev));
      return;
    }
    const encoded = encodeShareImport(payloadForShare(built.draft, planned.entry, from));
    if (!encoded.ok) {
      setSession((prev) => (prev ? { ...prev, busy: false, error: 'encode' } : prev));
      return;
    }
    const saved = await commit(planned.store);
    if (!saved) {
      setSession((prev) => (prev ? { ...prev, busy: false, error: 'encode' } : prev));
      return;
    }
    const href =
      typeof window === 'undefined'
        ? encoded.value.fragment
        : sharePageUrl(window.location.href, encoded.value.fragment);
    const qr = buildShareQrMatrix(href);
    const nameWithVariant = (recipeId: string, variant?: RecipeVariant): string => {
      const baseTitle = titleOf(recipeId);
      return variant === 'anti_inflammatory'
        ? `${baseTitle} · ${t('ai.variant.adapted')}`
        : baseTitle;
    };
    let heading = '';
    const mealLines: string[] = [];
    if (built.draft.kind === 'recipe') {
      heading = t('sh.text.recipe', {
        name: nameWithVariant(built.draft.spec.r, built.draft.spec.variant),
        portions: t('sh.plan.portions', { n: built.draft.spec.p }),
      });
    } else if (built.draft.kind === 'day') {
      heading = t('sh.text.day', { date: longDate(built.draft.spec.date) });
      for (const item of built.draft.spec.items) {
        mealLines.push(
          t('sh.text.line', {
            when: shortDate(built.draft.spec.date),
            slot: t(MEAL_LABEL_KEYS[item.s]),
            name: nameWithVariant(item.r, item.variant),
            portions: t('sh.plan.portions', { n: item.p }),
          }),
        );
      }
    } else if (built.draft.kind === 'week') {
      heading = t('sh.text.week', {
        a: shortDate(built.draft.spec.start),
        b: shortDate(addDaysIso(built.draft.spec.start, built.draft.spec.days - 1)),
      });
      for (const item of built.draft.spec.items) {
        mealLines.push(
          t('sh.text.line', {
            when: shortDate(addDaysIso(built.draft.spec.start, item.i ?? 0)),
            slot: t(MEAL_LABEL_KEYS[item.s]),
            name: nameWithVariant(item.r, item.variant),
            portions: t('sh.plan.portions', { n: item.p }),
          }),
        );
      }
    } else if (built.draft.kind === 'dates') {
      heading = t('sh.text.dates');
      for (const item of built.draft.spec.items) {
        const date = built.draft.spec.dates[item.i ?? 0] ?? '';
        mealLines.push(
          t('sh.text.line', {
            when: date ? shortDate(date) : '',
            slot: t(MEAL_LABEL_KEYS[item.s]),
            name: nameWithVariant(item.r, item.variant),
            portions: t('sh.plan.portions', { n: item.p }),
          }),
        );
      }
    }
    textRef.current = formatMealShareText({
      heading,
      fromLine: from ? t('sh.rx.from', { name: from }) : '',
      mealLines,
      openLabel: t('sh.text.open'),
      url: href,
    });
    setSession((prev) =>
      prev
        ? {
            ...prev,
            busy: false,
            view: 'result',
            error: '',
            status: '',
            showUrl: false,
            result: {
              url: href,
              from,
              rev: planned.entry?.rev ?? 1,
              label: planned.entry?.label ?? label,
              qr: qr ? { size: qr.matrix.size, path: qr.matrix.path } : null,
            },
          }
        : prev,
    );
  }, [builtFor, commit, longDate, shortDate, t, titleOf]);

  const onCopy = useCallback(async () => {
    const url = sessionRef.current?.result?.url ?? '';
    if (!url) {
      return;
    }
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }
    setSession((prev) =>
      prev
        ? {
            ...prev,
            status: copied ? t('sh.res.copied') : t('sh.res.copyfail'),
            showUrl: copied ? prev.showUrl : true,
          }
        : prev,
    );
  }, [t]);

  const onSystemShare = useCallback(async () => {
    const current = sessionRef.current;
    if (!current?.result) {
      return;
    }
    const built = builtFor(current);
    const titleKey: UiKey =
      current.kind === 'recipe'
        ? 'sh.title.recipe'
        : built?.draft.kind === 'day'
          ? 'sh.title.day'
          : built?.draft.kind === 'dates'
            ? 'sh.title.dates'
            : 'sh.title.week';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: t(titleKey), text: textRef.current });
        setSession((prev) => (prev ? { ...prev, status: t('sh.res.shared') } : prev));
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }
    await onCopy();
  }, [builtFor, onCopy, t]);

  const lengthSheet: PlanShareSheetProps | null = (() => {
    if (!session || session.kind !== 'plan' || session.view !== 'length') {
      return null;
    }
    const today = todayIso();
    const picked = builtPlanShare(session, plan.items, today);
    const mealCount =
      picked.built?.draft.kind === 'day' ||
      picked.built?.draft.kind === 'week' ||
      picked.built?.draft.kind === 'dates'
        ? picked.built.draft.spec.items.length
        : 0;
    const dayCount =
      session.mode === 'all'
        ? picked.built?.draft.kind === 'dates'
          ? picked.built.draft.spec.dates.length
          : 0
        : session.mode;
    const fromCheck =
      session.mode === 'all' && session.includePast
        ? sanitizeShareFromDate(session.fromDate, today)
        : { ok: true, value: null };
    const durationOptions = [
      { value: 'all', label: t('sh.ps.all') },
      {
        value: '1',
        label: session.start === today ? t('sh.ps.today') : t('sh.ps.oneday'),
      },
    ];
    for (let days = SHARE_RANGE_DAYS_MIN; days <= SHARE_RANGE_DAYS_MAX; days += 1) {
      durationOptions.push({ value: String(days), label: t('sh.ps.days', { n: days }) });
    }
    let summary = '';
    if (session.mode === 'all') {
      summary = t('sh.ps.sum.all', { n: dayCount, m: mealCount });
    } else if (session.mode === 1) {
      summary = t('sh.ps.sum1', { n: mealCount });
    } else {
      summary = t('sh.ps.sum', {
        a: shortDate(session.start),
        b: shortDate(addDaysIso(session.start, session.mode - 1)),
        n: mealCount,
      });
    }
    return {
      title: t('sh.ps.title'),
      fromLine:
        session.mode === 'all' ? '' : t('sh.ps.from', { when: longDate(session.start) }),
      durationLabel: t('sh.ps.duration'),
      duration: session.mode === 'all' ? 'all' : String(session.mode),
      durationOptions,
      onDuration: (value: string) => {
        setSession((prev) =>
          prev && prev.kind === 'plan'
            ? { ...prev, mode: clampPlanMode(value), error: '' }
            : prev,
        );
      },
      showPast: session.mode === 'all',
      includePast: session.includePast,
      includePastLabel: t('sh.ps.includePast'),
      onIncludePast: (value: boolean) => {
        setSession((prev) =>
          prev && prev.kind === 'plan'
            ? {
                ...prev,
                includePast: value,
                fromDate: value ? prev.fromDate : '',
                error: '',
              }
            : prev,
        );
      },
      showFromDate: session.mode === 'all' && session.includePast,
      fromDateLabel: t('sh.ps.ab'),
      fromDate: fromCheck.ok ? (fromCheck.value ?? '') : session.fromDate,
      fromDateMax: today,
      fromDateHint: fromCheck.ok ? '' : t('sh.ps.fromDate.invalid'),
      onFromDate: (value: string) => {
        setSession((prev) =>
          prev && prev.kind === 'plan' ? { ...prev, fromDate: value, error: '' } : prev,
        );
      },
      summary,
      omittedLine:
        session.mode === 'all' && picked.omitted.length > 0
          ? t('sh.ps.omitted', {
              days: picked.omitted.map(compactDate).join(', '),
            })
          : '',
      emptyHint:
        mealCount === 0
          ? t(session.mode === 'all' ? 'sh.ps.empty.all' : 'sh.ps.empty')
          : '',
      nextLabel: t('sh.ps.next'),
      cancelLabel: t('sh.btn.cancel'),
      closeLabel: t('sh.close'),
      nextDisabled: mealCount === 0,
      onNext: () => {
        const current = sessionRef.current;
        if (!current || current.kind !== 'plan') {
          return;
        }
        const nextBuilt = builtPlanShare(current, plan.items, todayIso()).built;
        if (!nextBuilt) {
          return;
        }
        setSession({
          ...current,
          view: 'compose',
          label: prefillRecipient(storeRef.current, nextBuilt.draft.kind, nextBuilt.draft.tk),
          from: storeRef.current.from,
        });
      },
      onClose: close,
    };
  })();

  const sheet: ShareSheetProps | null = (() => {
    if (!session || session.view === 'length') {
      return null;
    }
    const built = builtFor(session);
    const kind: ShareKind = session.kind === 'recipe' ? 'recipe' : (built?.draft.kind ?? 'dates');
    const tk = built?.draft.tk ?? '';
    const hash = built?.draft.hash ?? '';
    const cleaned = shareDisplayName(session.label);
    const action = shareActionFor(
      matchingShareEntry(store, kind, tk, cleaned),
      hash,
    );
    const primaryKey: UiKey =
      action === 'update' ? 'sh.btn.update' : action === 'again' ? 'sh.btn.again' : 'sh.btn.share';
    const titleKey: UiKey =
      session.view === 'result'
        ? 'sh.res.title'
        : session.kind === 'recipe'
          ? 'sh.title.recipe'
          : built?.draft.kind === 'day'
            ? 'sh.title.day'
            : built?.draft.kind === 'dates'
              ? 'sh.title.dates'
              : 'sh.title.week';
    const portions =
      session.kind === 'recipe' ? session.portions : null;
    const summary = summaryFor(built, titleOf, t, longDate, shortDate);
    const history = tk
      ? shareHistoryFor(store, kind, tk).map((entry) => {
          const changed = entryStatus(entry, hash) === 'changed';
          return {
            key: `${entry.sid}:${entry.rev}`,
            label: entry.label,
            changed,
            text: t(changed ? 'sh.cap.changed' : 'sh.cap.shared', {
              label: entry.label,
              date: stamp(entry.at),
            }),
          };
        })
      : [];
    return {
      title: t(titleKey),
      summary,
      closeLabel: t('sh.close'),
      onClose: close,
      portions,
      portionsLabel: t('sh.portions.label'),
      portionsText: t('sh.plan.portions', { n: portions ?? 1 }),
      portionsMinusLabel: t('sh.portions.minus'),
      portionsPlusLabel: t('sh.portions.plus'),
      onPortions: (next: number) => {
        setSession((prev) =>
          prev && prev.kind === 'recipe'
            ? { ...prev, portions: clampSharePortions(next), error: '' }
            : prev,
        );
      },
      ...(session.kind === 'recipe' && session.canAdapt
        ? {
            variantHeading: t('ai.variant.label'),
            variantOptions: [
              { value: 'original' as const, label: t('ai.variant.original') },
              {
                value: 'anti_inflammatory' as const,
                label: t('ai.variant.adapted'),
              },
            ],
            selectedVariant: session.variant,
            onSelectVariant: (nextVariant: RecipeVariant) => {
              setSession((prev) =>
                prev && prev.kind === 'recipe'
                  ? { ...prev, variant: nextVariant, error: '' }
                  : prev,
              );
            },
          }
        : {}),
      omittedHint: built && built.omittedSnacks > 0 ? t('sh.snack.limit') : '',
      historyTitle: t('sh.hist.title'),
      history,
      onPickHistory: (label: string) => {
        setSession((prev) => (prev ? { ...prev, label, error: '' } : prev));
      },
      labelHeading: t('sh.label.label'),
      labelPlaceholder: t('sh.label.ph'),
      labelHint: t('sh.label.hint'),
      label: session.label,
      onLabel: (value: string) => {
        setSession((prev) => (prev ? { ...prev, label: value, error: '' } : prev));
      },
      chips: tk ? [...otherRecipientLabels(store, kind, tk)] : [],
      onPickChip: (label: string) => {
        setSession((prev) => (prev ? { ...prev, label, error: '' } : prev));
      },
      fromHeading: t('sh.from.label'),
      fromHint: t('sh.from.hint'),
      from: session.from,
      onFrom: (value: string) => {
        setSession((prev) => (prev ? { ...prev, from: value, error: '' } : prev));
      },
      unverified: t('sh.rx.unverified'),
      error:
        session.error === 'label'
          ? t('sh.err.label')
          : session.error === 'encode'
            ? t('sh.err.encode')
            : '',
      primaryLabel: t(primaryKey),
      cancelLabel: t('sh.btn.cancel'),
      busy: session.busy,
      onSubmit: () => {
        void submit();
      },
      view: session.view === 'result' ? 'result' : 'compose',
      resultTo: session.result ? t('sh.res.to', { label: session.result.label }) : '',
      resultVersion:
        session.result && session.result.rev > 1
          ? t('sh.res.version', { n: session.result.rev })
          : '',
      fromLine: session.result?.from ? t('sh.rx.from', { name: session.result.from }) : '',
      qr: session.result?.qr ?? null,
      qrLabel: t('sh.res.alt'),
      noQr: t('sh.res.noqr'),
      url: session.result?.url ?? '',
      showUrl: session.showUrl,
      copyLabel: t('sh.res.copy'),
      systemLabel: t('sh.res.system'),
      status: session.status,
      note: t('sh.res.note'),
      doneLabel: t('sh.btn.done'),
      onCopy: () => {
        void onCopy();
      },
      onSystemShare: () => {
        void onSystemShare();
      },
    };
  })();

  const planHasMeals = plannedDates(plan.items).length > 0;

  return {
    openRecipe,
    openDay,
    openWeek,
    canShareDay: (date: string) =>
      planHasMeals && plan.items.some((item) => item.date === date),
    canShareWeek: planHasMeals,
    recipeCaption: (recipeId: string) => captionText('recipe', recipeId, '', true),
    dayCaption: (date: string) => {
      const built = buildDayShare(date, plan.items);
      if (!built) {
        return captionText('day', date, 'none', false);
      }
      return captionText('day', built.draft.tk, built.draft.hash, false);
    },
    weekCaption: () => {
      const datesBuilt = buildDatesShare(
        pickNearestDates(plannedDates(plan.items), todayIso(), SHARE_MAX_DATES, false).dates,
        plan.items,
      );
      if (datesBuilt) {
        const datesCaption = captionText(
          'dates',
          datesBuilt.draft.tk,
          datesBuilt.draft.hash,
          false,
        );
        if (datesCaption) {
          return datesCaption;
        }
      }
      const weekBuilt = buildWeekShare(shareRangeDates(todayIso(), 7), plan.items);
      if (!weekBuilt) {
        return captionText('dates', 'dates', 'none', false);
      }
      return captionText('week', weekBuilt.draft.tk, weekBuilt.draft.hash, false);
    },
    lengthSheet,
    sheet,
  };
}

function summaryFor(
  built: ShareBuilt | null,
  titleOf: (recipeId: string) => string,
  t: (key: UiKey, vars?: Readonly<Record<string, string | number>>) => string,
  longDate: (iso: string) => string,
  shortDate: (iso: string) => string,
): string {
  if (!built) {
    return '';
  }
  if (built.draft.kind === 'recipe') {
    const base = t('sh.sum.recipe', {
      name: titleOf(built.draft.spec.r),
      portions: t('sh.plan.portions', { n: built.draft.spec.p }),
    });
    return built.draft.spec.variant === 'anti_inflammatory'
      ? `${base} · ${t('ai.variant.adapted')}`
      : base;
  }
  if (built.draft.kind === 'day') {
    return t('sh.sum.day', {
      date: longDate(built.draft.spec.date),
      n: built.draft.spec.items.length,
    });
  }
  if (built.draft.kind === 'week') {
    return t('sh.sum.week', {
      a: shortDate(built.draft.spec.start),
      b: shortDate(addDaysIso(built.draft.spec.start, built.draft.spec.days - 1)),
      n: built.draft.spec.items.length,
    });
  }
  if (built.draft.kind === 'dates') {
    return t('sh.ps.sum.all', {
      n: built.draft.spec.dates.length,
      m: built.draft.spec.items.length,
    });
  }
  return '';
}
