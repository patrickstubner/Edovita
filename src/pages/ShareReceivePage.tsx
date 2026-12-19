import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { foodName, getRecipe, getRecipeTitle, listFoods, listRecipes } from '../catalog/index.ts';
import { Icon, Screen } from '../components/index.ts';
import {
  SHARE_IMPORT_ROUTE,
  adaptableAntiInflammatoryChanges,
  aggregateSharedMealQuantities,
  canAdaptForAntiInflammatory,
  parseIsoDateLocal,
  parseShareImport,
  planReceiveUpdate,
  receiveLineKey,
  receiveRevisionNotice,
  receiveToastKind,
  resolveShareImport,
  rxKnown,
  shareDisplayNameRejected,
  type CatalogRecipeQuantities,
  type PreferenceTag,
  type ReceiveChangeKind,
  type RecipeVariant,
  type ShareImportError,
  type Unit,
  type SharePayload,
  type SharedMealCatalog,
} from '../domain/index.ts';
import { useI18n, useProfile, useShareHistory, useShopping } from '../hooks/index.ts';
import { MEAL_LABEL_KEYS } from '../i18n/index.ts';
import { effectiveShopState } from '../shopping/index.ts';

/**
 * Session memory for the payload after `history.replaceState` removes it from
 * the address bar. A reload starts empty. Strict Mode remounts still see it.
 */
let rememberedShareFragment: string | null = null;

/** Test hook. Production reloads clear this because the module reloads. */
export function resetRememberedShareFragment(): void {
  rememberedShareFragment = null;
}

type Incoming =
  | { readonly kind: 'empty' }
  | { readonly kind: 'rejected'; readonly code: ShareImportError }
  | { readonly kind: 'preview'; readonly payload: SharePayload };

interface MealRow {
  readonly key: string;
  readonly dateLabel: string;
  readonly showDate: boolean;
  readonly slotLabel: string;
  readonly title: string;
  readonly portionsLabel: string;
  readonly variant: RecipeVariant;
  readonly preferenceMismatch: boolean;
}

let shareCatalog: SharedMealCatalog | null = null;

function catalogForShare(): SharedMealCatalog {
  if (shareCatalog) {
    return shareCatalog;
  }
  const recipes: Record<string, CatalogRecipeQuantities> = Object.create(null);
  for (const recipe of listRecipes()) {
    const adaptableChanges = adaptableAntiInflammatoryChanges(recipe);
    recipes[recipe.id] = {
      servings: recipe.servings,
      ingredients: recipe.ingredients.map((ingredient) => ({
        food: ingredient.food,
        amount: ingredient.amount,
        unit: ingredient.unit,
      })),
      ...(adaptableChanges
        ? { antiInflammatoryChanges: adaptableChanges }
        : {}),
    };
  }
  shareCatalog = {
    recipes,
    foodIds: new Set(listFoods().map((food) => food.id)),
  };
  return shareCatalog;
}

function parseShareFragment(fragment: string): Incoming {
  const parsed = parseShareImport(fragment);
  if (!parsed.ok) {
    return { kind: 'rejected', code: parsed.error };
  }
  if (shareDisplayNameRejected(parsed.value.from)) {
    return { kind: 'rejected', code: 'name' };
  }
  return { kind: 'preview', payload: parsed.value };
}

function readInitialIncoming(): Incoming {
  if (typeof window === 'undefined') {
    return { kind: 'empty' };
  }
  const hash = window.location.hash;
  if (hash.startsWith(SHARE_IMPORT_ROUTE)) {
    rememberedShareFragment = hash;
    return parseShareFragment(hash);
  }
  if (rememberedShareFragment) {
    return parseShareFragment(rememberedShareFragment);
  }
  return { kind: 'empty' };
}

function preferenceMismatch(
  recipeId: string,
  excluded: readonly PreferenceTag[] | undefined,
): boolean {
  if (!excluded || excluded.length === 0) {
    return false;
  }
  const tags = getRecipe(recipeId)?.preferenceTags;
  if (!tags || tags.length === 0) {
    return false;
  }
  return tags.some((tag) => excluded.includes(tag));
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled])';

interface ConfirmRow {
  readonly key: string;
  readonly name: string;
  readonly amount: string;
  readonly note?: string;
}

const RECEIVE_CHANGE_KEY = {
  add: 'sh.rx.change.add',
  raise: 'sh.rx.change.raise',
  lower: 'sh.rx.change.lower',
  remove: 'sh.rx.change.remove',
  home: 'sh.rx.stayhome',
  same: 'sh.rx.change.same',
  skip: 'sh.rx.change.skip',
} as const satisfies Record<ReceiveChangeKind, string>;

/** Amount already on this device. A locked at-home row keeps this, not the new share amount. */
function keptListAmount(
  items: readonly { readonly food: string; readonly unit?: string; readonly amount?: number }[],
  food: string,
  unit: string,
): number | null {
  const hit = items.find((item) => item.food === food && (item.unit ?? '') === unit);
  const amount = hit?.amount;
  if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
    return amount;
  }
  return null;
}

function receiveChangeLabelKey(
  kind: ReceiveChangeKind,
): (typeof RECEIVE_CHANGE_KEY)[ReceiveChangeKind] {
  return RECEIVE_CHANGE_KEY[kind];
}

const RECEIVE_TOAST_KEY = {
  updated: 'sh.rx.updated',
  lowered: 'sh.rx.lowered',
  removed: 'sh.rx.removed',
  adjusted: 'sh.rx.adjusted',
  unchanged: 'sh.rx.unchanged',
} as const;

interface ConfirmDialogProps {
  readonly title: string;
  readonly sub: string;
  readonly rows: readonly ConfirmRow[];
  readonly okLabel: string;
  readonly cancelLabel: string;
  readonly closeLabel: string;
  readonly busy: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

function ConfirmDialog({
  title,
  sub,
  rows,
  okLabel,
  cancelLabel,
  closeLabel,
  busy,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const onCloseRef = useRef(onClose);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus({ preventScroll: true });
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const card = cardRef.current;
      if (!card) {
        return;
      }
      const items = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => !el.hidden && el.tabIndex !== -1,
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !card.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      root?.removeAttribute('inert');
      previous?.focus();
    };
  }, []);

  return createPortal(
    <div
      className="edo-sheet-backdrop"
      data-testid="receive-confirm-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={cardRef}
        className="edo-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receive-confirm-title"
        data-testid="receive-confirm"
      >
        <div className="edo-row edo-row-between">
          <h2 id="receive-confirm-title" ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
          <button
            type="button"
            className="edo-back-btn"
            aria-label={closeLabel}
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="edo-sheet-scroll edo-stack">
          <p className="edo-sub">{sub}</p>
          <ul className="edo-receive-list">
            {rows.map((row) => (
              <li key={row.key} className="edo-receive-row">
                <span>
                  <bdi>{row.name}</bdi>
                  {row.note ? <span className="edo-cap">{row.note}</span> : null}
                </span>
                <span className="edo-cap">{row.amount}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="edo-sheet-actions">
          <button
            type="button"
            className="edo-btn"
            data-testid="receive-confirm-ok"
            disabled={busy}
            onClick={onConfirm}
          >
            {okLabel}
          </button>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="receive-confirm-cancel"
            onClick={onClose}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Receive preview for `#/geteilt` and `#/geteilt#import=` (E15e, E15g).
 * Nothing is written until the confirm dialog is accepted.
 * The same or an older revision is not added again. A higher revision
 * replaces that snapshot's previous contribution instead of summing both.
 * The shared plan is not copied onto this device.
 */
export function ShareReceivePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { lang, t, fmtAmount, fmtDate } = useI18n();
  const { profile, loading: profileLoading } = useProfile();
  const { items, loading: shopLoading, reload } = useShopping();
  const { store, loading: historyLoading, confirmReceived } = useShareHistory();
  const liveHash = typeof window === 'undefined' ? '' : window.location.hash;
  const liveIncoming = liveHash.startsWith(SHARE_IMPORT_ROUTE)
    ? parseShareFragment(liveHash)
    : null;
  const [incoming, setIncoming] = useState<Incoming>(
    () => liveIncoming ?? readInitialIncoming(),
  );
  const [heldHash, setHeldHash] = useState(liveIncoming ? liveHash : '');
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const [tickSeed, setTickSeed] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [writeError, setWriteError] = useState(false);
  const [againArmed, setAgainArmed] = useState(false);
  const [peerNotice, setPeerNotice] = useState(false);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);

  if (liveIncoming && heldHash !== liveHash) {
    setHeldHash(liveHash);
    setIncoming(liveIncoming);
    setDialogOpen(false);
    setAgainArmed(false);
    setPeerNotice(false);
  }

  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith(SHARE_IMPORT_ROUTE)) {
      return;
    }
    rememberedShareFragment = hash;
    const bare = `${window.location.pathname}${window.location.search}#/geteilt`;
    window.history.replaceState(window.history.state, '', bare);
    void navigate('/geteilt', { replace: true });
  }, [location.hash, navigate]);

  const model = useMemo(() => {
    if (incoming.kind !== 'preview') {
      return null;
    }
    const payload = incoming.payload;
    const resolved = resolveShareImport(payload, (recipeId) => getRecipe(recipeId) !== undefined);
    const excluded = profile.excludedPreferences;
    let lastDate = '';
    const meals: MealRow[] = resolved.meals.map((meal, index) => {
      const dateLabel = meal.date
        ? fmtDate(parseIsoDateLocal(meal.date), {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })
        : '';
      const showDate = payload.kind === 'week' && dateLabel !== '' && dateLabel !== lastDate;
      if (showDate) {
        lastDate = dateLabel;
      }
      const slot = t(MEAL_LABEL_KEYS[meal.s]);
      const slotLabel =
        payload.kind === 'recipe'
          ? ''
          : payload.kind === 'day' && dateLabel
            ? `${dateLabel} · ${slot}`
            : slot;
      return {
        key: `${meal.date ?? 'recipe'}-${meal.s}-${meal.r}-${index}`,
        dateLabel,
        showDate,
        slotLabel,
        title: getRecipeTitle(meal.r, lang) ?? '',
        portionsLabel: t('sh.plan.portions', { n: meal.p }),
        variant:
          meal.variant === 'anti_inflammatory' &&
          canAdaptForAntiInflammatory(getRecipe(meal.r))
            ? 'anti_inflammatory'
            : 'original',
        preferenceMismatch: preferenceMismatch(meal.r, excluded),
      };
    });
    const quantities = aggregateSharedMealQuantities(
      resolved.meals.map((meal) => ({
        recipeId: meal.r,
        portions: meal.p,
        ...(meal.variant ? { variant: meal.variant } : {}),
      })),
      catalogForShare(),
    );
    return {
      payload,
      meals,
      skipped: resolved.skipped,
      lines: quantities.lines,
      notice: receiveRevisionNotice(rxKnown(store, payload.sid), payload.rev),
    };
  }, [fmtDate, incoming, lang, profile.excludedPreferences, store, t]);

  const lines = model?.lines ?? [];
  const blocked =
    (model?.notice === 'same' || model?.notice === 'stale') && !againArmed;
  const seedKey =
    incoming.kind === 'preview'
      ? `${incoming.payload.sid}:${incoming.payload.rev}:${againArmed ? 'again' : 'open'}`
      : '';
  const storageReady = !shopLoading && !historyLoading && !profileLoading;

  const recordedLines =
    model === null
      ? undefined
      : store.rx.find((entry) => entry.sid === model.payload.sid)?.lines;
  const isUpdate = model?.notice === 'update' && !againArmed;

  if (storageReady && seedKey && tickSeed !== seedKey) {
    const keys = new Set<string>();
    if (!isUpdate) {
      for (const line of lines) {
        const atHome = items.some(
          (item) =>
            item.food === line.food &&
            (item.unit ?? '') === line.unit &&
            effectiveShopState(item) === 'home',
        );
        if (atHome) {
          keys.add(receiveLineKey(line.food, line.unit));
        }
      }
    }
    setTickSeed(seedKey);
    setTicked(keys);
  }

  const ticksReady = !seedKey || tickSeed === seedKey;

  const missing = lines.filter((line) => !ticked.has(receiveLineKey(line.food, line.unit)));
  const homeKeyList: string[] = [];
  if (isUpdate) {
    const seenHome = new Set<string>();
    for (const line of [...lines, ...(recordedLines ?? [])]) {
      const key = receiveLineKey(line.food, line.unit);
      if (seenHome.has(key)) {
        continue;
      }
      seenHome.add(key);
      const atHome = items.some(
        (item) =>
          item.food === line.food &&
          (item.unit ?? '') === line.unit &&
          effectiveShopState(item) === 'home',
      );
      if (atHome) {
        homeKeyList.push(key);
      }
    }
  }
  const homeKeySet = new Set(homeKeyList);
  const updatePlan = isUpdate
    ? planReceiveUpdate(recordedLines, lines, homeKeyList, [...ticked])
    : null;
  const subKey =
    model?.payload.kind === 'day'
      ? 'sh.rx.sub.day'
      : model?.payload.kind === 'week'
        ? 'sh.rx.sub.week'
        : 'sh.rx.sub.recipe';

  const header = (
    <div className="edo-row">
      <button
        type="button"
        className="edo-back-btn"
        aria-label={t('onboarding.back')}
        onClick={() => void navigate('/rezepte')}
      >
        <Icon name="left" />
      </button>
      <div className="edo-grow">
        <h1>{t('sh.rx.title')}</h1>
        {model ? <p className="edo-cap">{t(subKey)}</p> : null}
      </div>
    </div>
  );

  const closeDialog = () => {
    if (busy) {
      return;
    }
    setDialogOpen(false);
  };

  const confirm = () => {
    if (!model || busy || blocked) {
      return;
    }
    if (!isUpdate && missing.length === 0) {
      return;
    }
    const payload = model.payload;
    const chosen = isUpdate
      ? lines.filter((line) => {
          const key = receiveLineKey(line.food, line.unit);
          return !homeKeySet.has(key) && !ticked.has(key);
        })
      : missing;
    const linesToAdd = chosen.map((line) => ({
      food: line.food,
      unit: line.unit,
      amount: line.amount,
      ...(line.variant === 'anti_inflammatory' ? { variant: 'anti_inflammatory' as const } : {}),
    }));
    const mode = againArmed ? 'again' : 'confirm';
    setBusy(true);
    setWriteError(false);
    const recipeIds =
      payload.kind === 'recipe'
        ? [payload.r]
        : payload.items.map((item) => item.r);
    const resolvedMeals = resolveShareImport(
      payload,
      (recipeId) => getRecipe(recipeId) !== undefined,
    ).meals;
    const sharedMeals =
      payload.kind === 'recipe'
        ? undefined
        : resolvedMeals.flatMap((meal) =>
            meal.date
              ? [
                  {
                    date: meal.date,
                    slot: meal.s,
                    recipeId: meal.r,
                    portions: meal.p,
                    ...(meal.variant === 'anti_inflammatory'
                      ? { variant: 'anti_inflammatory' as const }
                      : {}),
                  },
                ]
              : [],
          );
    void confirmReceived({
      sid: payload.sid,
      rev: payload.rev,
      lines: linesToAdd,
      mode,
      from: payload.from ?? '',
      kind: payload.kind,
      recipes: recipeIds,
      ...(sharedMeals ? { meals: sharedMeals } : {}),
      ...(isUpdate
        ? {
            holdHome: homeKeyList.map((key) => {
              const splitAt = key.indexOf('\u0000');
              return { food: key.slice(0, splitAt), unit: key.slice(splitAt + 1) };
            }),
          }
        : {}),
    })
      .then(async (result) => {
        if (!result) {
          setWriteError(true);
          return;
        }
        if (result.action === 'noop') {
          setDialogOpen(false);
          setAgainArmed(false);
          setPeerNotice(true);
          await reload();
          return;
        }
        rememberedShareFragment = null;
        setPeerNotice(false);
        await reload();
        setDialogOpen(false);
        void navigate('/einkauf', {
          state: {
            shopToast: {
              message: t(RECEIVE_TOAST_KEY[receiveToastKind(result)]),
              canUndo: false,
            },
          },
        });
      })
      .finally(() => {
        setBusy(false);
      });
  };

  if (incoming.kind === 'rejected') {
    return (
      <Screen header={header}>
        <div className="edo-stack" data-testid="receive-screen">
          <div className="edo-banner edo-banner-bad" role="alert" data-testid="receive-rejected">
            <Icon name="alert" />
            <span>{t('sh.rx.err', { code: incoming.code })}</span>
          </div>
        </div>
      </Screen>
    );
  }

  const waiting =
    incoming.kind === 'preview' &&
    (shopLoading || historyLoading || profileLoading || !ticksReady || !model);

  if (incoming.kind === 'empty' || waiting || !model) {
    return (
      <Screen header={header}>
        <div className="edo-stack" data-testid="receive-screen">
          {incoming.kind === 'empty' ? (
            <section className="edo-card edo-card-mint" data-testid="receive-empty">
              <p>{t('sh.rx.empty')}</p>
            </section>
          ) : null}
        </div>
      </Screen>
    );
  }

  const confirmRows: ConfirmRow[] = updatePlan
    ? updatePlan.rows
        .filter((row) => row.kind !== 'same')
        .map((row) => ({
          key: receiveLineKey(row.food, row.unit),
          name: foodName(row.food, lang) ?? '',
          amount: fmtAmount(
            row.kind === 'home'
              ? (keptListAmount(items, row.food, row.unit) ?? row.amount)
              : row.amount,
            row.unit as Unit,
          ),
          note: t(receiveChangeLabelKey(row.kind)),
        }))
    : missing.map((line) => ({
        key: receiveLineKey(line.food, line.unit),
        name: foodName(line.food, lang) ?? '',
        amount: fmtAmount(line.amount, line.unit),
      }));

  return (
    <Screen
      header={header}
      actionsLabel={t('sh.rx.title')}
      actions={
        blocked ? (
          <button
            type="button"
            className="edo-btn"
            data-testid="receive-done"
            onClick={() => void navigate('/einkauf')}
          >
            <span>{t('sh.rx.tolist')}</span>
          </button>
        ) : (
          <button
            ref={addButtonRef}
            type="button"
            className="edo-btn"
            data-testid="receive-add"
            disabled={busy || (!isUpdate && missing.length === 0)}
            onClick={() => {
              if (!isUpdate && missing.length === 0) {
                return;
              }
              setDialogOpen(true);
            }}
          >
            <span>
              {isUpdate
                ? t('sh.rx.update.ok')
                : missing.length === 0
                  ? t('sh.rx.allhome')
                  : t('sh.rx.add')}
            </span>
          </button>
        )
      }
    >
      <div className="edo-stack" data-testid="receive-screen">
        {model.payload.from ? (
          <section className="edo-card edo-row edo-row-top" data-testid="receive-from">
            <span className="edo-circ" aria-hidden="true">
              <Icon name="users" />
            </span>
            <div className="edo-grow">
              <b>
                <bdi>{t('sh.rx.from', { name: model.payload.from })}</bdi>
              </b>
              <p className="edo-sub" data-testid="receive-unverified">
                {t('sh.rx.unverified')}
              </p>
            </div>
          </section>
        ) : null}

        {model.notice === 'update' ? (
          <div className="edo-banner" role="status" data-testid="receive-banner-update">
            <Icon name="info" />
            <span>{t('sh.rx.update', { n: model.payload.rev })}</span>
          </div>
        ) : null}
        {model.notice === 'update' ? (
          <div className="edo-banner" role="status" data-testid="receive-banner-older">
            <Icon name="info" />
            <span>{t('sh.rx.known.older')}</span>
          </div>
        ) : null}
        {model.notice === 'same' ? (
          <div className="edo-banner" role="status" data-testid="receive-banner-known">
            <Icon name="info" />
            <span>{t('sh.rx.known')}</span>
          </div>
        ) : null}
        {model.notice === 'stale' ? (
          <div className="edo-banner" role="status" data-testid="receive-banner-newer">
            <Icon name="info" />
            <span>{t('sh.rx.known.newer')}</span>
          </div>
        ) : null}
        {blocked ? (
          <div className="edo-receive-again" data-testid="receive-again-block">
            <p id="receive-again-hint" className="edo-sub">
              {t('sh.rx.again.hint')}
            </p>
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              data-testid="receive-add-again"
              aria-describedby="receive-again-hint"
              onClick={() => setAgainArmed(true)}
            >
              {t('sh.rx.again')}
            </button>
          </div>
        ) : null}
        {model.skipped > 0 ? (
          <div className="edo-banner" role="status" data-testid="receive-skipped">
            <Icon name="alert" />
            <span>{t('sh.rx.skipped', { n: model.skipped })}</span>
          </div>
        ) : null}
        {peerNotice ? (
          <div className="edo-banner" role="status" data-testid="receive-peer">
            <Icon name="info" />
            <span>{t('sh.rx.peer')}</span>
          </div>
        ) : null}
        {writeError ? (
          <div className="edo-banner edo-banner-bad" role="alert" data-testid="receive-write-error">
            <Icon name="alert" />
            <span>{t('storage.error.write')}</span>
          </div>
        ) : null}

        <section className="edo-stack">
          <h2>{t('sh.rx.meals')}</h2>
          <div className="edo-card">
            {model.meals.map((meal) => (
              <div key={meal.key} className="edo-receive-meal" data-testid="receive-meal">
                {meal.showDate ? <p className="edo-cap">{meal.dateLabel}</p> : null}
                {meal.slotLabel ? <p className="edo-cap">{meal.slotLabel}</p> : null}
                <p className="edo-receive-title">
                  <bdi>{meal.title}</bdi>
                </p>
                <p className="edo-cap">{meal.portionsLabel}</p>
                <span
                  className={
                    meal.variant === 'anti_inflammatory'
                      ? 'edo-ai-variant-tag edo-ai-variant-adapted'
                      : 'edo-ai-variant-tag edo-ai-variant-original'
                  }
                  data-testid="receive-meal-variant"
                  data-variant={meal.variant}
                >
                  {t(
                    meal.variant === 'anti_inflammatory'
                      ? 'ai.variant.adapted'
                      : 'ai.variant.original',
                  )}
                </span>
                {meal.preferenceMismatch ? (
                  <span className="edo-chip edo-chip-warn" data-testid="receive-pref-chip">
                    {t('sh.rx.noprefs')}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section className="edo-stack">
          <h2>{t('sh.rx.ing')}</h2>
          <p className="edo-sub">{t('sh.rx.ing.hint')}</p>
          {blocked ? (
            <p className="edo-cap" role="status" data-testid="receive-already">
              {t(model.notice === 'stale' ? 'sh.rx.added.olderlink' : 'sh.rx.added.review')}
            </p>
          ) : updatePlan ? (
            <p className="edo-cap" role="status" data-testid="receive-change-summary">
              {t('sh.rx.change.summary', {
                add: updatePlan.add,
                raise: updatePlan.raise,
                lower: updatePlan.lower,
                remove: updatePlan.remove,
                home: updatePlan.home,
              })}
            </p>
          ) : (
            <p className="edo-cap" role="status" data-testid="receive-missing">
              {t('sh.rx.missing', { n: missing.length, m: lines.length })}
            </p>
          )}
          <div className="edo-card">
            {lines.map((line, index) => {
              const key = receiveLineKey(line.food, line.unit);
              const name = foodName(line.food, lang) ?? '';
              const amountLabel = fmtAmount(line.amount, line.unit);
              if (blocked) {
                const recorded = store.rx.find((entry) => entry.sid === model.payload.sid);
                const hasBaseline = recorded?.lines !== undefined;
                const onList =
                  recorded?.lines?.some(
                    (entry) => entry.food === line.food && entry.unit === line.unit,
                  ) ?? false;
                const noteKey =
                  model.notice === 'stale'
                    ? 'sh.rx.added.olderlink'
                    : ticked.has(key) || (hasBaseline && !onList)
                      ? 'sh.rx.added.home'
                      : onList
                        ? 'sh.rx.added.lines'
                        : 'sh.rx.added.unlisted';
                return (
                  <div
                    key={key}
                    className="edo-receive-tick"
                    data-testid={`receive-added-${index}`}
                    data-food={line.food}
                    data-unit={line.unit}
                    data-note={noteKey}
                  >
                    <span className="edo-receive-box" aria-hidden="true">
                      ✓
                    </span>
                    <span className="edo-receive-name edo-grow">
                      <bdi>{name}</bdi>
                    </span>
                    <span className="edo-cap">{amountLabel}</span>
                    <span className="edo-cap">{t(noteKey)}</span>
                  </div>
                );
              }
              if (updatePlan) {
                const planned = updatePlan.rows.find(
                  (row) => row.food === line.food && row.unit === line.unit,
                );
                if (planned?.kind === 'home') {
                  const kept = keptListAmount(items, line.food, line.unit);
                  const shownLabel =
                    kept === null ? amountLabel : fmtAmount(kept, line.unit);
                  return (
                    <div
                      key={key}
                      className="edo-receive-tick"
                      data-testid="receive-stay"
                      data-food={line.food}
                      data-unit={line.unit}
                      data-change="home"
                    >
                      <span className="edo-receive-box" aria-hidden="true">
                        ✓
                      </span>
                      <span className="edo-receive-name edo-grow">
                        <bdi>{name}</bdi>
                      </span>
                      <span className="edo-cap">{shownLabel}</span>
                      <span className="edo-cap">{t('sh.rx.stayhome')}</span>
                    </div>
                  );
                }
              }
              const on = ticked.has(key);
              const plannedKind = updatePlan?.rows.find(
                (row) => row.food === line.food && row.unit === line.unit,
              )?.kind;
              return (
                <button
                  key={key}
                  type="button"
                  className="edo-receive-tick"
                  data-testid={`receive-tick-${index}`}
                  data-food={line.food}
                  data-unit={line.unit}
                  data-change={plannedKind}
                  aria-pressed={on}
                  aria-label={t('sh.rx.tick.aria', { name, amount: amountLabel })}
                  onClick={() => {
                    setTicked((current) => {
                      const next = new Set(current);
                      if (next.has(key)) {
                        next.delete(key);
                      } else {
                        next.add(key);
                      }
                      return next;
                    });
                  }}
                >
                  <span className="edo-receive-box" aria-hidden="true">
                    {on ? '✓' : ''}
                  </span>
                  <span className="edo-receive-name edo-grow">
                    <bdi>{name}</bdi>
                  </span>
                  <span className="edo-cap">{amountLabel}</span>
                  {plannedKind ? (
                    <span className="edo-cap">{t(receiveChangeLabelKey(plannedKind))}</span>
                  ) : null}
                </button>
              );
            })}
            {updatePlan
              ? updatePlan.rows
                  .filter(
                    (row) => !lines.some((line) => line.food === row.food && line.unit === row.unit),
                  )
                  .map((row) => {
                    const name = foodName(row.food, lang) ?? '';
                    const shown =
                      row.kind === 'home'
                        ? (keptListAmount(items, row.food, row.unit) ?? row.amount)
                        : row.amount;
                    return (
                      <div
                        key={receiveLineKey(row.food, row.unit)}
                        className="edo-receive-tick"
                        data-testid={row.kind === 'home' ? 'receive-stay' : 'receive-drop'}
                        data-food={row.food}
                        data-unit={row.unit}
                        data-change={row.kind}
                      >
                        <span className="edo-receive-box" aria-hidden="true">
                          {row.kind === 'home' ? '✓' : ''}
                        </span>
                        <span className="edo-receive-name edo-grow">
                          <bdi>{name}</bdi>
                        </span>
                        <span className="edo-cap">{fmtAmount(shown, row.unit as Unit)}</span>
                        <span className="edo-cap">{t(receiveChangeLabelKey(row.kind))}</span>
                      </div>
                    );
                  })
              : null}
          </div>
        </section>

        <p className="edo-sub" data-testid="receive-note">
          {t('sh.rx.note')}
        </p>
      </div>

      {dialogOpen ? (
        <ConfirmDialog
          title={
            updatePlan ? t('sh.rx.update.title') : t('sh.cf.title', { n: missing.length })
          }
          sub={updatePlan ? t('sh.rx.update.sub') : t('sh.cf.sub')}
          rows={confirmRows}
          okLabel={updatePlan ? t('sh.rx.update.ok') : t('sh.cf.ok')}
          cancelLabel={t('sh.btn.cancel')}
          closeLabel={t('sh.close')}
          busy={busy}
          onConfirm={confirm}
          onClose={closeDialog}
        />
      ) : null}
    </Screen>
  );
}
