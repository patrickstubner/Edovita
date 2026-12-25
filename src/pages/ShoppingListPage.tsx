import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { foodName, getFood, getRecipe, getRecipeText, listFoods } from '../catalog/index.ts';
import {
  BilingualText,
  BrandsSheet,
  CatalogAddPanel,
  FilterChipBar,
  Icon,
  ListQtyDialog,
  QrImportDialog,
  QrSheet,
  ReceivedShareCard,
  RemoveShareDialog,
  Screen,
  SharedLinkBanner,
  SenderFilterSheet,
  ShareSheet,
  ShopGroup,
  ShopHaveSheet,
  ShopRow,
  ShopSourceSheet,
  Toast,
  type BrandCardData,
  type CatalogFoodOption,
  type ShopSourceLineItem,
} from '../components/index.ts';
import {
  canAdaptForAntiInflammatory,
  emptyFilterState,
  planShoppingDayCount,
  parseShopImport,
  receiveLineKey,
  senderGroupsWithReceived,
  senderNamesFor,
  type FoodId,
  type ImportShopItem,
  type ShopState,
  type ShoppingItem,
} from '../domain/index.ts';
import {
  useI18n,
  usePlan,
  usePlanShopping,
  useSecondLang,
  useListShare,
  useReceivedShares,
  useShareHistory,
  useShareLanding,
  useShareList,
  useShoppingList,
} from '../hooks/index.ts';
import {
  BRAND_LABEL_KEYS,
  FOOD_GROUP_LABEL_KEYS,
  MEAL_SHORT_LABEL_KEYS,
  REGION_LABEL_KEYS,
  displayFilterChips,
  filterOpenLabel,
  senderChipLabel,
} from '../i18n/index.ts';
import {
  STORE_BRANDS,
  buildSourceSummary,
  haveStepOf,
  isHaveAll,
  isPartialHave,
  planWhenLabel,
  planListTakeOver,
  resolveQrImportItems,
  shopBuyQty,
  shopHaveOf,
  shopNeedOf,
  snapHaveQty,
  type ListQtyChoice,
  type ListTakeOverPlan,
} from '../shopping/index.ts';

interface ToastState {
  readonly message: string;
  readonly canUndo: boolean;
  readonly isPlanUndo?: boolean;
}

interface ShopNavigationState {
  readonly shopToast?: ToastState;
}

interface HaveDraftState {
  readonly all: boolean;
  readonly value: number;
}

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Einkaufsliste (`#/einkauf`) gemäss Prototyp v5.10.1 & Issues #11 / #31 / #36:
 * - Drei Zustände (offen / im Korb / schon zu Hause) + Teilmenge (`qtyHave`) persistent über `ShoppingRepository`
 * - Plan-Untertitel `#shopSub` (zweisprachig mit `<bdi>`), sobald Plan-Zutaten auf der Liste stehen
 * - Gruppen nach Lebensmittelbereich, Abschnitte «Im Korb» & «Schon zu Hause»
 * - Rezept-Herkunft über ⓘ-Knopf pro Rezept-Zutat mit Herkunfts-Sheet (Gericht, Plan-Slot `{when} · {qty}`, Summe)
 * - «Hab ich» / «Teilweise» / «Doch kaufen» öffnen einheitlich das Vorrats-Sheet (Alles vorhanden oder Teilmenge)
 * - Manuelle Katalog-Suche (`foods.json`, bewusste Ergänzung), Hausmarken-Info oben
 * - Fixed `BottomActions`: QR shopping list (`#/einkauf#import=`) and list share
 *   (`#/geteilt` list kind). Never G-data, never `qtyHave`.
 * - Hardened QR import (`#/einkauf#import=`) with `resolveQrImportItems` and confirm dialog
 * - Received `#/geteilt` lists stay view-only until take-over. Matching units ask keep or add.
 */
export function ShoppingListPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { lang, t, fmtDate, fmtAmount } = useI18n();
  const { plan } = usePlan();
  const { undoPlanAndShopping } = usePlanShopping();
  const {
    effectiveMeta: secondMeta,
    secondFoodName,
    secondRecipeTitle,
    tSecond,
  } = useSecondLang();
  const {
    items,
    grouped,
    resolveItemName,
    resolveItemAmount,
    toggleCart,
    applyHave,
    resetHave,
    undo,
    addFromCatalog,
    clearCartIds,
    applyImport,
    applySharedList,
  } = useShoppingList();

  const initialShopToast =
    (location.state as ShopNavigationState | null)?.shopToast ?? null;

  const [query, setQuery] = useState<string>('');
  const [qrOpen, setQrOpen] = useState<boolean>(false);
  const [brandsOpen, setBrandsOpen] = useState<boolean>(false);
  const [sourceItemId, setSourceItemId] = useState<string | null>(null);
  const [haveItemId, setHaveItemId] = useState<string | null>(null);
  const [haveDraft, setHaveDraft] = useState<HaveDraftState | null>(null);
  const [dismissedHash, setDismissedHash] = useState<string | null>(null);
  const { store: shareStore } = useShareHistory();
  const { doc: receivedDoc, remove: removeReceivedShare } = useReceivedShares();
  const listShare = useListShare(items);
  const [qtyPlan, setQtyPlan] = useState<ListTakeOverPlan | null>(null);
  const [qtyFrom, setQtyFrom] = useState('');
  const [qtyChoices, setQtyChoices] = useState<Record<string, ListQtyChoice>>({});
  const [removeSid, setRemoveSid] = useState<string | null>(null);
  const [removeFrom, setRemoveFrom] = useState('');
  const [senderName, setSenderName] = useState<string | null>(null);
  const [senderPaused, setSenderPaused] = useState(false);
  const applyLandingSender = useCallback((name: string) => {
    setSenderName(name);
    setSenderPaused(false);
  }, [setSenderName, setSenderPaused]);
  const landing = useShareLanding('einkauf', senderName, applyLandingSender);
  const [filterOpen, setFilterOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(() => initialShopToast);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sourceTriggerRef = useRef<HTMLButtonElement | null>(null);
  const haveTriggerRef = useRef<HTMLButtonElement | null>(null);

  const showToast = useCallback((next: ToastState, durationMs = 3600) => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    setToast(next);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    },
    [],
  );

  // Router-State nach Weiterleitung aus Plan/Rezept zurücksetzen und Toast nach Dauer ausblenden
  useEffect(() => {
    if (!initialShopToast) {
      return;
    }
    toastTimerRef.current = setTimeout(
      () => {
        setToast(null);
        toastTimerRef.current = null;
      },
      initialShopToast.canUndo ? 4500 : 3200,
    );
    // A later route change can land before this effect runs. Replacing the
    // history entry then would send the user back to the shopping list.
    if (!window.location.hash.startsWith('#/einkauf')) {
      return;
    }
    const target = location.hash ? `/einkauf${location.hash}` : '/einkauf';
    void navigate(target, { replace: true, state: null });
  }, [initialShopToast, location.hash, navigate]);

  // Eingehendes QR-Import-Fragment (`#/einkauf#import=...`) direkt aus location.hash ableiten
  // und über `resolveQrImportItems` gegen Live-Liste (inkl. Plan-Zeilen) & Katalog filtern (E11)
  const incomingImport = useMemo(() => {
    const hash = location.hash;
    if (!hash || !hash.startsWith('#import=') || hash === dismissedHash) {
      return null;
    }
    const parsed = parseShopImport(`#/einkauf${hash}`);
    if (!parsed.ok) {
      return { hash, items: null as ImportShopItem[] | null, error: parsed.error };
    }
    const resolved = resolveQrImportItems(parsed.value, items);
    if (resolved.length === 0) {
      return {
        hash,
        items: null as ImportShopItem[] | null,
        error: 'schema' as const,
      };
    }
    return { hash, items: resolved, error: null };
  }, [dismissedHash, items, location.hash]);

  const pendingImportItems = incomingImport?.items ?? null;
  const importError = incomingImport?.error ?? null;

  const clearImportFragment = useCallback(() => {
    if (incomingImport) {
      setDismissedHash(incomingImport.hash);
    }
    navigate('/einkauf', { replace: true });
  }, [incomingImport, navigate]);

  const { qrFragment, qrMatrix, copyQrLink } = useShareList({
    items,
    grouped,
    resolveItemName,
    resolveItemAmount,
    qrEnabled: qrOpen,
  });

  const allCatalogOptions = useMemo<readonly CatalogFoodOption[]>(() => {
    return listFoods()
      .map((food) => ({
        id: food.id,
        name: foodName(food.id, lang) ?? food.id,
        groupLabel: t(FOOD_GROUP_LABEL_KEYS[food.group]),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, lang));
  }, [lang, t]);

  const catalogResults = useMemo<readonly CatalogFoodOption[]>(() => {
    const q = normalizeSearch(query).trim();
    if (!q) return [];
    return allCatalogOptions
      .filter(
        (entry) =>
          normalizeSearch(entry.name).includes(q) ||
          normalizeSearch(entry.id).includes(q),
      )
      .slice(0, 6);
  }, [allCatalogOptions, query]);

  const brandCards = useMemo<readonly BrandCardData[]>(() => {
    return STORE_BRANDS.map((brand) => ({
      id: brand.id,
      name: t(BRAND_LABEL_KEYS[brand.id]),
      storesText: t('marken.stores', {
        s: brand.stores.map((region) => t(REGION_LABEL_KEYS[region])).join(', '),
      }),
      linesText: t('marken.lines', { l: brand.lines.join(' · ') }),
    }));
  }, [t]);

  const stateLabels = useMemo<Readonly<Record<ShopState, string>>>(
    () => ({
      open: t('shop.state.open'),
      cart: t('shop.state.cart'),
      home: t('shop.state.home'),
    }),
    [t],
  );

  const activeSourceItem = useMemo<ShoppingItem | null>(() => {
    if (!sourceItemId) return null;
    const found = items.find((it) => it.id === sourceItemId);
    return found && found.fromRecipes.length > 0 ? found : null;
  }, [items, sourceItemId]);

  const activeHaveItem = useMemo<ShoppingItem | null>(() => {
    if (!haveItemId) return null;
    return items.find((it) => it.id === haveItemId) ?? null;
  }, [haveItemId, items]);

  const handleToggleCart = useCallback(
    (id: string) => {
      void toggleCart(id);
    },
    [toggleCart],
  );

  const handleCloseSource = useCallback(() => {
    setSourceItemId(null);
    const trigger = sourceTriggerRef.current;
    if (trigger && trigger.isConnected) {
      trigger.focus({ preventScroll: true });
    }
  }, []);

  const handleOpenSource = useCallback(
    (id: string, trigger: HTMLButtonElement) => {
      setHaveItemId(null);
      setHaveDraft(null);
      if (sourceItemId === id) {
        setSourceItemId(null);
        trigger.focus({ preventScroll: true });
        return;
      }
      const target = items.find(
        (it) => it.id === id && it.fromRecipes.length > 0,
      );
      if (!target) return;
      sourceTriggerRef.current = trigger;
      setSourceItemId(target.id);
    },
    [items, sourceItemId],
  );

  const handleCloseHave = useCallback(() => {
    setHaveItemId(null);
    setHaveDraft(null);
    const trigger = haveTriggerRef.current;
    if (trigger && trigger.isConnected) {
      trigger.focus({ preventScroll: true });
    }
  }, []);

  const handleOpenHave = useCallback(
    (id: string, trigger: HTMLButtonElement) => {
      setSourceItemId(null);
      if (haveItemId === id) {
        setHaveItemId(null);
        setHaveDraft(null);
        trigger.focus({ preventScroll: true });
        return;
      }
      const target = items.find((it) => it.id === id);
      if (!target) return;
      const need = shopNeedOf(target);
      const have = shopHaveOf(target);
      const all = isHaveAll(target);
      const partial = isPartialHave(target);
      haveTriggerRef.current = trigger;
      setHaveItemId(target.id);
      if (!all && !partial) {
        setHaveDraft({ all: true, value: need ?? 1 });
      } else if (all) {
        setHaveDraft({ all: true, value: need ?? 1 });
      } else {
        setHaveDraft({ all: false, value: have });
      }
    },
    [haveItemId, items],
  );

  const handleToggleHaveAll = useCallback(() => {
    if (!activeHaveItem || !haveDraft) return;
    const need = shopNeedOf(activeHaveItem);
    if (haveDraft.all) {
      setHaveDraft({ all: false, value: 0 });
    } else {
      setHaveDraft({ all: true, value: need ?? 1 });
    }
  }, [activeHaveItem, haveDraft]);

  const handleStepHave = useCallback(
    (delta: -1 | 1) => {
      if (!activeHaveItem || !haveDraft) return;
      const need = shopNeedOf(activeHaveItem);
      if (need === null) return;
      const step = haveStepOf(need, activeHaveItem.unit);
      const base = haveDraft.all ? need : haveDraft.value;
      const next = snapHaveQty(base + delta * step, need, activeHaveItem.unit);
      setHaveDraft({ all: next >= need, value: next });
    },
    [activeHaveItem, haveDraft],
  );

  const handleSliderHave = useCallback(
    (rawValue: number) => {
      if (!activeHaveItem) return;
      const need = shopNeedOf(activeHaveItem);
      if (need === null) return;
      const next = snapHaveQty(rawValue, need, activeHaveItem.unit);
      setHaveDraft({ all: next >= need, value: next });
    },
    [activeHaveItem],
  );

  const handleApplyHave = useCallback(() => {
    if (!activeHaveItem || !haveDraft) return;
    const targetId = activeHaveItem.id;
    const draft = haveDraft;
    setHaveItemId(null);
    setHaveDraft(null);
    void applyHave(targetId, { all: draft.all, qtyHave: draft.value }).then(
      () => {
        const trigger = haveTriggerRef.current;
        if (trigger && trigger.isConnected) {
          trigger.focus({ preventScroll: true });
        }
      },
    );
  }, [activeHaveItem, applyHave, haveDraft]);

  const handleResetHave = useCallback(() => {
    if (!activeHaveItem) return;
    const targetId = activeHaveItem.id;
    setHaveItemId(null);
    setHaveDraft(null);
    void resetHave(targetId).then(() => {
      const trigger = haveTriggerRef.current;
      if (trigger && trigger.isConnected) {
        trigger.focus({ preventScroll: true });
      }
    });
  }, [activeHaveItem, resetHave]);

  const handleUndo = useCallback(() => {
    if (toast?.isPlanUndo) {
      void undoPlanAndShopping().then((didUndo) => {
        if (didUndo) {
          showToast(
            {
              message: t('detail.undone_toast'),
              canUndo: false,
            },
            2400,
          );
        }
      });
      return;
    }
    void undo().then((didUndo) => {
      if (didUndo) {
        showToast(
          {
            message: t('shop.undone_toast'),
            canUndo: false,
          },
          2400,
        );
      }
    });
  }, [showToast, t, toast?.isPlanUndo, undo, undoPlanAndShopping]);

  const handleCatalogAdd = useCallback(
    (foodId: FoodId, name: string) => {
      void addFromCatalog(foodId).then(() => {
        setQuery('');
        showToast(
          {
            message: t('shop.add.added_toast', { name }),
            canUndo: false,
          },
          2400,
        );
      });
    },
    [addFromCatalog, showToast, t],
  );

  const clearVisibleCart = (ids: readonly string[], filtered: boolean) => {
    void clearCartIds(ids).then(() => {
      showToast({
        message: filtered ? t('shop.cleared_shown_toast') : t('shop.cleared_toast'),
        canUndo: true,
      });
    });
  };

  const handleShare = useCallback(() => {
    listShare.openList();
  }, [listShare]);

  const isKnownFood = useCallback((id: string) => getFood(id) !== undefined, []);

  const receivedLists = useMemo(
    () => receivedDoc.entries.filter((entry) => entry.value.kind === 'list'),
    [receivedDoc.entries],
  );

  const finishTakeOver = useCallback(
    (plan: ListTakeOverPlan, choices: Readonly<Record<string, ListQtyChoice>>) => {
      void applySharedList(plan, choices).then((added) => {
        const skipped = plan.skipped;
        const done = t('e.list.done', { n: added });
        showToast(
          {
            message: skipped > 0 ? `${done} ${t('e.list.skipped', { n: skipped })}` : done,
            canUndo: true,
          },
          3600,
        );
      });
    },
    [applySharedList, showToast, t],
  );

  const handleTakeList = useCallback(
    (sid: string) => {
      const entry = receivedDoc.entries.find((item) => item.sid === sid);
      if (!entry || entry.value.kind !== 'list') {
        return;
      }
      const planned = planListTakeOver(entry.value.items, items, isKnownFood);
      if (planned.conflicts.length === 0) {
        finishTakeOver(planned, {});
        return;
      }
      const nextChoices: Record<string, ListQtyChoice> = {};
      for (const conflict of planned.conflicts) {
        nextChoices[conflict.key] = 'keep';
      }
      setQtyPlan(planned);
      setQtyFrom(entry.value.from ?? '');
      setQtyChoices(nextChoices);
    },
    [finishTakeOver, isKnownFood, items, receivedDoc.entries],
  );

  const handleConfirmQty = useCallback(() => {
    if (!qtyPlan) {
      return;
    }
    const plan = qtyPlan;
    const choices = qtyChoices;
    setQtyPlan(null);
    finishTakeOver(plan, choices);
  }, [finishTakeOver, qtyChoices, qtyPlan]);

  const handleCancelQty = useCallback(() => {
    setQtyPlan(null);
    setQtyChoices({});
  }, []);

  const handleAskRemove = useCallback((sid: string, from: string) => {
    setRemoveSid(sid);
    setRemoveFrom(from);
  }, []);

  const handleConfirmRemove = useCallback(() => {
    if (!removeSid) {
      return;
    }
    const sid = removeSid;
    setRemoveSid(null);
    void removeReceivedShare(sid).then((ok) => {
      if (ok) {
        setSenderName(null);
        setSenderPaused(false);
        landing.dismiss();
        showToast({ message: t('e.remove.done'), canUndo: false }, 2400);
      }
    });
  }, [landing, removeReceivedShare, removeSid, showToast, t]);

  const handleCopyQr = useCallback(() => {
    void copyQrLink().then((copied) => {
      showToast(
        {
          message: copied ? t('qrshop.copied') : t('qrshop.copyfail'),
          canUndo: false,
        },
        2600,
      );
    });
  }, [copyQrLink, showToast, t]);

  const handleConfirmImport = useCallback(
    (mode: 'merge' | 'replace') => {
      if (!pendingImportItems) return;
      const count = pendingImportItems.length;
      void applyImport(pendingImportItems, mode).then(() => {
        clearImportFragment();
        showToast(
          {
            message: t('qrshop.imported', { n: count }),
            canUndo: true,
          },
          3600,
        );
      });
    },
    [applyImport, clearImportFragment, pendingImportItems, showToast, t],
  );

  const formatImportAmount = useCallback(
    (item: ImportShopItem): string => {
      if (
        typeof item.amount === 'number' &&
        Number.isFinite(item.amount) &&
        item.unit
      ) {
        return fmtAmount(item.amount, item.unit);
      }
      return '';
    },
    [fmtAmount],
  );

  const renderShopRow = (item: ShoppingItem, rowState: ShopState) => {
    const name = resolveItemName(item);
    const secondaryName = item.customLabel
      ? null
      : secondFoodName(item.food, name);
    const ariaName = secondaryName ? `${name} · ${secondaryName}` : name;
    const needText = resolveItemAmount(item);
    const partial = rowState !== 'home' && isPartialHave(item);
    const buyQty = partial ? shopBuyQty(item) : null;
    const buyAmountText =
      partial && buyQty !== null && item.unit
        ? fmtAmount(buyQty, item.unit)
        : undefined;
    const qtyBuyOfAria =
      partial && buyAmountText && needText
        ? t('shop.qty.buyof', { buy: buyAmountText, need: needText })
        : undefined;
    const baseToggleLabel = t(
      rowState === 'cart' ? 'shop.fromcart' : 'shop.tocart',
      { name: ariaName },
    );
    const toggleLabel = qtyBuyOfAria
      ? `${baseToggleLabel}, ${qtyBuyOfAria}`
      : baseToggleLabel;

    const haveButtonLabel =
      rowState === 'home'
        ? t('shop.undo')
        : partial
          ? t('shop.have.partial')
          : t('shop.have');
    const haveButtonAriaLabel =
      rowState === 'home'
        ? t('shop.have.aria.home', { name: ariaName })
        : partial
          ? t('shop.have.aria.partial', { name: ariaName })
          : t('shop.have.aria', { name: ariaName });

    const hasSource = item.fromRecipes.length > 0;
    const sourceAriaLabel = hasSource
      ? t('shop.usedin', {
          recipes: item.fromRecipes
            .map((rid) => getRecipeText(rid, lang)?.title ?? rid)
            .join(', '),
        })
      : undefined;

    const adaptedLabel =
      item.variant === 'anti_inflammatory' ? t('ai.variant.adapted') : undefined;

    return (
      <ShopRow
        key={item.id}
        id={item.id}
        food={item.food}
        unit={item.unit}
        name={name}
        secondaryName={secondaryName}
        secondaryLocale={secondMeta?.locale}
        secondaryDir={secondMeta?.dir}
        variantLabel={adaptedLabel}
        variantTone={adaptedLabel ? 'anti_inflammatory' : undefined}
        amountText={needText}
        buyAmountText={buyAmountText}
        isPartial={partial}
        qtyBuyOfAria={qtyBuyOfAria}
        state={rowState}
        toggleLabel={toggleLabel}
        haveButtonLabel={haveButtonLabel}
        haveButtonAriaLabel={haveButtonAriaLabel}
        isHaveOpen={haveItemId === item.id}
        hasSource={hasSource}
        sourceAriaLabel={sourceAriaLabel}
        isSourceOpen={sourceItemId === item.id}
        onToggleCart={handleToggleCart}
        onOpenSource={handleOpenSource}
        onOpenHave={handleOpenHave}
      />
    );
  };

  const sourceSheetData = useMemo<{
    readonly title: string;
    readonly titleSecondary: string | null;
    readonly lines: readonly ShopSourceLineItem[];
    readonly sumText: string;
    readonly sumSecondary: string;
  } | null>(() => {
    if (!activeSourceItem) return null;
    const summary = buildSourceSummary(activeSourceItem, {
      plan,
      formatWhen: (iso, slot) =>
        planWhenLabel(iso, slot, fmtDate, (s) => t(MEAL_SHORT_LABEL_KEYS[s])),
    });
    const missingLabel = t('shop.amount.missing');
    const title = resolveItemName(activeSourceItem);
    const titleSecondary = activeSourceItem.customLabel
      ? null
      : secondFoodName(activeSourceItem.food, title);
    const lines: ShopSourceLineItem[] = summary.lines.map((line, idx) => {
      const recipeTitle =
        getRecipeText(line.recipeId, lang)?.title ?? line.recipeId;
      const qty =
        line.amount !== null && line.unit
          ? fmtAmount(line.amount, line.unit)
          : missingLabel;
      const sourceRecipe = getRecipe(line.recipeId);
      const isAdapted = line.variant === 'anti_inflammatory';
      const showOriginal =
        !isAdapted && canAdaptForAntiInflammatory(sourceRecipe);
      return {
        key: `${line.recipeId}-${idx}`,
        recipeTitle,
        recipeTitleSecondary: secondRecipeTitle(line.recipeId, recipeTitle),
        qtyText: line.when
          ? t('shop.src.whenqty', { when: line.when, qty })
          : qty,
        ...(isAdapted
          ? {
              variantLabel: t('ai.variant.adapted'),
              variantTone: 'anti_inflammatory' as const,
            }
          : showOriginal
            ? {
                variantLabel: t('ai.variant.original'),
                variantTone: 'original' as const,
              }
            : {}),
      };
    });
    const sumQty =
      summary.sumAmount !== null && summary.unit
        ? fmtAmount(summary.sumAmount, summary.unit)
        : missingLabel;
    return {
      title,
      titleSecondary,
      lines,
      sumText: t('shop.src.sum', { qty: sumQty }),
      sumSecondary: tSecond('shop.src.sum', { qty: sumQty }),
    };
  }, [
    activeSourceItem,
    fmtAmount,
    fmtDate,
    lang,
    plan,
    resolveItemName,
    secondFoodName,
    secondRecipeTitle,
    t,
    tSecond,
  ]);

  const haveSheetData = useMemo<{
    readonly title: string;
    readonly titleSecondary: string | null;
    readonly need: number | null;
    readonly step: number;
    readonly draftAll: boolean;
    readonly draftValue: number;
    readonly formattedValue: string;
    readonly atHomeLabel: string;
    readonly atHomeSecondary: string;
  } | null>(() => {
    if (!activeHaveItem || !haveDraft) return null;
    const need = shopNeedOf(activeHaveItem);
    const step = need !== null ? haveStepOf(need, activeHaveItem.unit) : 1;
    const displayVal =
      need !== null ? (haveDraft.all ? need : haveDraft.value) : 0;
    const formattedValue =
      need !== null && activeHaveItem.unit
        ? fmtAmount(displayVal, activeHaveItem.unit)
        : t('shop.amount.missing');
    const title = resolveItemName(activeHaveItem);
    const titleSecondary = activeHaveItem.customLabel
      ? null
      : secondFoodName(activeHaveItem.food, title);
    return {
      title,
      titleSecondary,
      need,
      step,
      draftAll: haveDraft.all,
      draftValue: haveDraft.value,
      formattedValue,
      atHomeLabel: t('shop.have.athome', { qty: formattedValue }),
      atHomeSecondary: tSecond('shop.have.athome', { qty: formattedValue }),
    };
  }, [
    activeHaveItem,
    fmtAmount,
    haveDraft,
    resolveItemName,
    secondFoodName,
    t,
    tSecond,
  ]);

  const titleSecondary = tSecond('einkauf.einkaufsliste');

  const shopGroups = useMemo(
    () => senderGroupsWithReceived(shareStore, receivedDoc.entries),
    [receivedDoc.entries, shareStore],
  );
  const shopSenders = useMemo(
    () => senderNamesFor(shopGroups, 'shopping'),
    [shopGroups],
  );
  const senderLines = useMemo(() => {
    if (senderName === null || senderPaused) {
      return null;
    }
    const group = shopGroups.find((item) => item.name === senderName);
    return new Set(
      (group?.lines ?? []).map((line) => receiveLineKey(line.food, line.unit)),
    );
  }, [senderName, senderPaused, shopGroups]);
  const keepShopItem = (item: ShoppingItem): boolean => {
    if (!senderLines || !item.unit) {
      return senderLines === null;
    }
    return senderLines.has(receiveLineKey(item.food, item.unit));
  };
  const visibleOpen = grouped.openGroups
    .map((group) => {
      const nextItems = group.items.filter(keepShopItem);
      return {
        ...group,
        items: nextItems,
        count: nextItems.length,
      };
    })
    .filter((group) => group.items.length > 0);
  const visibleCart = grouped.cartItems.filter(keepShopItem);
  const visibleHome = grouped.homeItems.filter(keepShopItem);
  const visibleItems = items.filter(keepShopItem);
  const visibleRecipeIds = new Set(
    visibleItems.flatMap((item) => item.fromRecipes),
  );
  const hasPlanItems = visibleItems.some((it) => (it.recipesPlan?.length ?? 0) > 0);
  const subtitle =
    visibleRecipeIds.size > 0
      ? t('shop.subtitle.recipes', { n: visibleRecipeIds.size })
      : t('shop.subtitle.items', { n: visibleItems.length });
  const filterHidShopping =
    senderLines !== null &&
    items.length > 0 &&
    visibleOpen.length === 0 &&
    visibleCart.length === 0 &&
    visibleHome.length === 0;
  const shopChips = displayFilterChips(
    t,
    emptyFilterState(),
    senderName === null ? null : { name: senderName, paused: senderPaused },
  );

  return (
    <Screen
      header={
        <div className="edo-row">
          <button
            type="button"
            className="edo-back-btn"
            aria-label={t('status.back')}
            onClick={() => navigate('/rezepte')}
          >
            <Icon name="left" />
          </button>
          <div className="edo-grow">
            <h1>{t('einkauf.einkaufsliste')}</h1>
            {titleSecondary ? (
              <p className="edo-shop-title-sec" data-testid="shop-title-sec">
                <bdi lang={secondMeta?.locale} dir={secondMeta?.dir ?? 'ltr'}>
                  {titleSecondary}
                </bdi>
              </p>
            ) : null}
            {hasPlanItems && senderLines === null ? (
              <p
                id="shopSub"
                className="edo-cap edo-shop-sub"
                data-testid="shop-sub"
              >
                <BilingualText
                  main={t('shop.from.plan', {
                    n: Math.max(1, planShoppingDayCount(plan.items)),
                  })}
                  secondary={tSecond('shop.from.plan', {
                    n: Math.max(1, planShoppingDayCount(plan.items)),
                  })}
                  secondaryLang={secondMeta?.locale}
                  secondaryDir={secondMeta?.dir}
                />
              </p>
            ) : (
              <p className="edo-cap" data-testid="shop-subtitle">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            className="edo-back-btn"
            aria-label={t('marken.title')}
            title={t('marken.title')}
            data-testid="brands-info-btn"
            onClick={() => setBrandsOpen(true)}
          >
            <Icon name="info" />
          </button>
        </div>
      }
      actions={
        <>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="shop-qr-btn"
            onClick={() => setQrOpen(true)}
          >
            <Icon name="qr" size="sm" />
            <span>{t('qrshop.title')}</span>
          </button>
          <button
            type="button"
            className="edo-btn"
            data-testid="shop-share-btn"
            onClick={handleShare}
          >
            <Icon name="users" size="sm" />
            <span>{t('shop.share.button')}</span>
          </button>
        </>
      }
      actionsLabel={t('shop.actions_label')}
    >
      <div className="edo-stack">
        <FilterChipBar
          chips={shopChips}
          openLabel={filterOpenLabel(
            t,
            shopChips.filter((chip) => !chip.paused).length,
          )}
          t={t}
          testId="shop-filters"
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
            screen="einkauf"
            paused={senderPaused}
            senderLabel={senderChipLabel(t, landing.from)}
            t={t}
          />
        ) : null}
        {receivedLists.map((entry) => {
          if (entry.value.kind !== 'list') {
            return null;
          }
          if (
            senderName !== null &&
            !senderPaused &&
            (entry.value.from ?? '') !== senderName
          ) {
            return null;
          }
          const lines = entry.value.items
            .filter((line) => isKnownFood(line.i))
            .map((line) => {
              const name = foodName(line.i, lang) ?? line.i;
              return `${name} · ${fmtAmount(line.a, line.u)}`;
            });
          return (
            <ReceivedShareCard
              key={entry.sid}
              sid={entry.sid}
              from={entry.value.from ?? ''}
              title={t('e.list.title')}
              lines={lines}
              t={t}
              hideUnverified={landing.visible}
              takeLabel={t('e.list.take')}
              removeLabel={t('e.list.remove')}
              onTake={() => handleTakeList(entry.sid)}
              onRemove={() => handleAskRemove(entry.sid, entry.value.from ?? '')}
            />
          );
        })}
        {senderName !== null &&
        !senderPaused &&
        receivedLists.every((entry) => (entry.value.from ?? '') !== senderName) ? (
          <section className="edo-card edo-card-mint" role="status" data-testid="shop-recv-none">
            {t('e.recv.none.list')}
          </section>
        ) : null}

        {importError ? (
          <div
            className="edo-banner edo-banner-bad"
            role="alert"
            data-testid="qr-import-error"
          >
            <Icon name="alert" />
            <span className="edo-grow">
              {t('qrshop.bad', { e: importError })}
            </span>
            <button
              type="button"
              className="edo-havebtn"
              onClick={clearImportFragment}
            >
              {t('dialog.close')}
            </button>
          </div>
        ) : null}

        <CatalogAddPanel
          heading={t('shop.add.heading')}
          query={query}
          placeholder={t('shop.add.placeholder')}
          addLabel={t('shop.add.button')}
          emptyLabel={t('shop.add.empty')}
          results={catalogResults}
          onQueryChange={setQuery}
          onAdd={handleCatalogAdd}
        />

        {items.length > 0 ? (
          <>
            <section className="edo-card edo-card-mint edo-stack">
              <strong>{t('einkauf.so_funktioniert_die_liste')}</strong>
              <p className="edo-row">
                <Icon name="check" size="sm" />
                <span>{t('einkauf.antippen_liegt_im_korb')}</span>
              </p>
              <p className="edo-row">
                <Icon name="home" size="sm" />
                <span>{t('einkauf.hab_ich_schon_zu')}</span>
              </p>
            </section>

            {filterHidShopping && senderName ? (
              <section
                className="edo-card edo-card-mint edo-stack"
                role="status"
                data-testid="shop-filter-empty"
              >
                <h2>
                  {t('e.filter.shop.empty', {
                    name: senderName || t('e.from.unknown'),
                  })}
                </h2>
              </section>
            ) : null}

            {visibleOpen.map((group) => {
              const grpKey = FOOD_GROUP_LABEL_KEYS[group.group];
              return (
                <ShopGroup
                  key={group.group}
                  title={t(grpKey)}
                  secondaryTitle={tSecond(grpKey)}
                  secondaryLocale={secondMeta?.locale}
                  secondaryDir={secondMeta?.dir}
                  count={group.count}
                  testId={`shop-group-${group.group}`}
                >
                  {group.items.map((item) => renderShopRow(item, 'open'))}
                </ShopGroup>
              );
            })}

            {!filterHidShopping && visibleOpen.length === 0 ? (
              <div
                className="edo-banner edo-banner-ok"
                data-testid="shop-all-done"
              >
                <Icon name="check" />
                <strong className="edo-grow">{t('shop.done')}</strong>
              </div>
            ) : null}

            {visibleCart.length > 0 ? (
              <ShopGroup
                title={t('shop.sec.cart')}
                secondaryTitle={tSecond('shop.sec.cart')}
                secondaryLocale={secondMeta?.locale}
                secondaryDir={secondMeta?.dir}
                count={visibleCart.length}
                testId="shop-section-cart"
                action={
                  <button
                    type="button"
                    className="edo-havebtn"
                    data-testid="shop-clear-done"
                    onClick={() =>
                      clearVisibleCart(
                        visibleCart.map((item) => item.id),
                        senderLines !== null,
                      )
                    }
                  >
                    <Icon name="trash" size="sm" />
                    <span>
                      {senderLines !== null
                        ? t('shop.clear_shown')
                        : t('shop.clear_done')}
                    </span>
                  </button>
                }
              >
                {visibleCart.map((item) => renderShopRow(item, 'cart'))}
              </ShopGroup>
            ) : null}

            {visibleHome.length > 0 ? (
              <ShopGroup
                title={t('shop.sec.home')}
                secondaryTitle={tSecond('shop.sec.home')}
                secondaryLocale={secondMeta?.locale}
                secondaryDir={secondMeta?.dir}
                count={visibleHome.length}
                testId="shop-section-home"
              >
                {visibleHome.map((item) => renderShopRow(item, 'home'))}
              </ShopGroup>
            ) : null}
          </>
        ) : receivedLists.length === 0 ? (
          <section
            className="edo-card edo-card-mint edo-stack"
            data-testid="shop-empty"
          >
            <h2>{t('shop.empty.title')}</h2>
            <p className="edo-sub">{t('shop.empty.text')}</p>
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              onClick={() => navigate('/rezepte')}
            >
              <Icon name="utensils" size="sm" />
              <span>{t('shop.empty.cta')}</span>
            </button>
          </section>
        ) : null}
      </div>

      <ShopSourceSheet
        open={sourceSheetData !== null}
        title={sourceSheetData?.title ?? ''}
        titleSecondary={sourceSheetData?.titleSecondary}
        secondaryLocale={secondMeta?.locale}
        secondaryDir={secondMeta?.dir}
        lines={sourceSheetData?.lines ?? []}
        sumText={sourceSheetData?.sumText ?? ''}
        sumSecondary={sourceSheetData?.sumSecondary}
        closeLabel={t('dialog.close')}
        onClose={handleCloseSource}
      />

      <ShopHaveSheet
        open={haveSheetData !== null}
        title={haveSheetData?.title ?? ''}
        titleSecondary={haveSheetData?.titleSecondary}
        secondaryLocale={secondMeta?.locale}
        secondaryDir={secondMeta?.dir}
        hint={t('shop.have.title')}
        hintSecondary={tSecond('shop.have.title')}
        allLabel={t('shop.have.all')}
        allSecondary={tSecond('shop.have.all')}
        atHomeLabel={haveSheetData?.atHomeLabel ?? ''}
        atHomeSecondary={haveSheetData?.atHomeSecondary}
        resetLabel={t('shop.have.reset')}
        resetSecondary={tSecond('shop.have.reset')}
        applyLabel={t('shop.have.apply')}
        applySecondary={tSecond('shop.have.apply')}
        sliderLabel={t('shop.have.slider')}
        minusLabel={t('shop.have.step.minus')}
        plusLabel={t('shop.have.step.plus')}
        closeLabel={t('dialog.close')}
        need={haveSheetData?.need ?? null}
        step={haveSheetData?.step ?? 1}
        draftAll={haveSheetData?.draftAll ?? true}
        draftValue={haveSheetData?.draftValue ?? 0}
        formattedValue={haveSheetData?.formattedValue ?? ''}
        onToggleAll={handleToggleHaveAll}
        onStepMinus={() => handleStepHave(-1)}
        onStepPlus={() => handleStepHave(1)}
        onSliderChange={handleSliderHave}
        onReset={handleResetHave}
        onApply={handleApplyHave}
        onClose={handleCloseHave}
      />

      <SenderFilterSheet
        open={filterOpen}
        names={shopSenders}
        selected={senderName}
        paused={senderPaused}
        t={t}
        testId="shop-filter-sheet"
        onSelect={(name) => {
          setSenderName(name);
          setSenderPaused(false);
          if (name === null) {
            landing.dismiss();
          }
        }}
        onClose={() => setFilterOpen(false)}
      />
      <QrSheet
        open={qrOpen}
        title={t('qrshop.title')}
        subtitle={t('qrshop.sub')}
        qrSize={qrMatrix?.size ?? null}
        qrPath={qrMatrix?.path ?? null}
        errorText={t('qrshop.err')}
        emptyText={t('qrshop.empty')}
        isEmpty={items.length === 0}
        fragmentPreview={
          qrFragment.length > 64 ? `${qrFragment.slice(0, 64)}…` : qrFragment
        }
        copyLabel={t('qrshop.copy')}
        receiveNote={t('qrshop.receive')}
        securityNote={t('qrshop.note')}
        closeLabel={t('dialog.close')}
        onCopy={handleCopyQr}
        onClose={() => setQrOpen(false)}
      />

      <QrImportDialog
        items={pendingImportItems}
        title={t('qrshop.confirm.title', {
          n: pendingImportItems?.length ?? 0,
        })}
        subtitle={t('qrshop.confirm.sub')}
        stateLabels={stateLabels}
        formatAmount={formatImportAmount}
        mergeLabel={t('qrshop.confirm.merge')}
        replaceLabel={t('qrshop.confirm.replace')}
        cancelLabel={t('qrshop.confirm.cancel')}
        closeLabel={t('dialog.close')}
        onMerge={() => handleConfirmImport('merge')}
        onReplace={() => handleConfirmImport('replace')}
        onCancel={clearImportFragment}
      />

      <BrandsSheet
        open={brandsOpen}
        title={t('marken.title')}
        subtitle={t('marken.sub')}
        brands={brandCards}
        note={t('marken.note')}
        closeLabel={t('dialog.close')}
        onClose={() => setBrandsOpen(false)}
      />

      <ListQtyDialog
        open={qtyPlan !== null}
        title={t('e.qty.title')}
        conflicts={(qtyPlan?.conflicts ?? []).map((conflict) => {
          const name = foodName(conflict.food, lang) ?? conflict.food;
          const mine = fmtAmount(conflict.ownAmount, conflict.unit);
          const theirs = fmtAmount(conflict.sharedAmount, conflict.unit);
          const sum = fmtAmount(conflict.sum, conflict.unit);
          const from = qtyFrom.trim()
            ? t('sh.rx.from', { name: qtyFrom.trim() })
            : t('e.from.unknown');
          return {
            key: conflict.key,
            name,
            text: t('e.qty.text', { mine, theirs, name, from }),
            keepLabel: t('e.qty.keep', { amt: mine, name }),
            keepHint: t('e.qty.keep.x'),
            addLabel: t('e.qty.add', { amt: sum, name }),
            addHint: t('e.qty.add.x', { theirs, sum }),
            choice: qtyChoices[conflict.key] ?? 'keep',
          };
        })}
        restText={
          qtyPlan && qtyPlan.plain.length > 0
            ? t('e.qty.rest', {
                names: qtyPlan.plain
                  .map((line) => foodName(line.i, lang) ?? line.i)
                  .join(', '),
              })
            : ''
        }
        confirmLabel={t('e.qty.ok')}
        cancelLabel={t('sh.btn.cancel')}
        closeLabel={t('dialog.close')}
        onChoice={(key, choice) => {
          setQtyChoices((prev) => ({ ...prev, [key]: choice }));
        }}
        onConfirm={handleConfirmQty}
        onCancel={handleCancelQty}
      />

      <RemoveShareDialog
        open={removeSid !== null}
        title={t('e.remove.title')}
        text={t('e.remove.text', {
          what: t('e.remove.what.list'),
          from: removeFrom.trim()
            ? t('sh.rx.from', { name: removeFrom.trim() })
            : t('e.from.unknown'),
        })}
        note={t('e.remove.note')}
        removeLabel={t('e.remove')}
        cancelLabel={t('sh.btn.cancel')}
        closeLabel={t('dialog.close')}
        onRemove={handleConfirmRemove}
        onCancel={() => setRemoveSid(null)}
      />

      {listShare.sheet ? <ShareSheet {...listShare.sheet} /> : null}

      <Toast
        message={toast?.message ?? null}
        undoLabel={toast?.canUndo ? t('detail.undo') : undefined}
        onUndo={toast?.canUndo ? handleUndo : undefined}
      />
    </Screen>
  );
}
