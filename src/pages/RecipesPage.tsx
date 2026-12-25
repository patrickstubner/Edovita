import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  getRecipePhoto,
  getRecipeTitle,
  listRecipes,
  recipeMatches,
} from '../catalog/index.ts';
import {
  AntiInflammatoryInfoDialog,
  FilterChipBar,
  Icon,
  RecipeCard,
  RecipeFilterSheet,
  ReceivedShareCard,
  Screen,
  SharedLinkBanner,
  ShareSheet,
  Toast,
  type RecipePaletteTone,
} from '../components/index.ts';
import {
  senderGroupsWithReceived,
  senderNamesFor,
  type RecipeFilterState,
  type RecipeId,
} from '../domain/index.ts';
import {
  useI18n,
  useMealShare,
  usePlanShopping,
  useProfile,
  useRatings,
  useRecipeFilters,
  useReceivedShares,
  useRecipeListScroll,
  useRecipes,
  useShareLanding,
  useShareHistory,
  useTodayEnergy,
} from '../hooks/index.ts';
import {
  ANTI_INFLAMMATORY_BADGE_KEYS,
  MEAL_LABEL_KEYS,
  displayFilterChips,
  filterOpenLabel,
  getCuisineLabelKey,
  senderChipLabel,
} from '../i18n/index.ts';

interface RecipesToastState {
  readonly message: string;
  readonly canUndo: boolean;
}

const PALETTE_BY_ID: Readonly<Record<string, RecipePaletteTone>> = {
  oven_salmon: 'c1',
  lentil_curry: 'c2',
  thai_curry: 'c3',
  pho: 'c4',
  birchermuesli: 'c6',
};

const PALETTE_CYCLE: readonly RecipePaletteTone[] = [
  'c1',
  'c2',
  'c3',
  'c4',
  'c5',
  'c6',
];

function toneForRecipe(id: RecipeId, index: number): RecipePaletteTone {
  if (Object.hasOwn(PALETTE_BY_ID, id)) {
    return PALETTE_BY_ID[id] ?? 'c1';
  }
  return PALETTE_CYCLE[index % PALETTE_CYCLE.length] ?? 'c1';
}

/**
 * Recipe list. A filter icon opens the sheet. Selected filters are chips.
 * Ranking, the top-card shopping action, stars, and saved stay as before.
 */
export function RecipesPage() {
  const navigate = useNavigate();
  const { t, fmtNumber, lang } = useI18n();
  const { doc: receivedDoc } = useReceivedShares();
  const receivedRecipes = receivedDoc.entries.filter(
    (entry) => entry.value.kind === 'recipe',
  );
  const { profile, loading: profileLoading } = useProfile();
  const { budgetFitIds } = useTodayEnergy();
  const { saved, setRating, toggleSaved } = useRatings();
  const { addRecipeToList, undoPlanAndShopping } = usePlanShopping();
  const share = useMealShare();
  const { store: shareStore } = useShareHistory();
  const filters = useRecipeFilters(profile.excludedPreferences, profileLoading);
  const { senderName, senderPaused, setSenderFilter, toggleSenderPaused } =
    filters;
  const applyLandingSender = useCallback(
    (name: string) => {
      setSenderFilter(name, false);
    },
    [setSenderFilter],
  );
  const landing = useShareLanding('rezepte', senderName, applyLandingSender);
  const [aiInfoOpen, setAiInfoOpen] = useState(false);
  const [toast, setToast] = useState<RecipesToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const filterKey = useMemo(
    () =>
      JSON.stringify({
        filters: filters.state,
        senderName,
        senderPaused,
      }),
    [filters.state, senderName, senderPaused],
  );
  const { bodyRef, handleBodyScroll, saveNow } = useRecipeListScroll(filterKey);

  const senderList = useMemo(() => {
    const groups = senderGroupsWithReceived(shareStore, receivedDoc.entries);
    return {
      groups,
      names: senderNamesFor(groups, 'recipes'),
    };
  }, [receivedDoc.entries, shareStore]);
  const senderRecipes = useMemo(() => {
    if (senderName === null || senderPaused) {
      return null;
    }
    const group = senderList.groups.find((item) => item.name === senderName);
    return new Set(group?.recipes ?? []);
  }, [senderList.groups, senderName, senderPaused]);

  const items = useRecipes({
    filters: filters.state,
    recipeIds: senderRecipes,
    budgetFitIds,
  });
  const chips = displayFilterChips(
    t,
    filters.state,
    senderName === null ? null : { name: senderName, paused: senderPaused },
  );
  const activeFilters = chips.filter((chip) => !chip.paused).length;

  const countFor = useCallback(
    (next: RecipeFilterState, sender: string | null) => {
      const savedSet = new Set(saved);
      const only =
        sender === null
          ? null
          : new Set(
              senderList.groups.find((item) => item.name === sender)?.recipes ?? [],
            );
      return listRecipes().filter((recipe) =>
        recipeMatches(recipe, next, savedSet.has(recipe.id), only),
      ).length;
    },
    [saved, senderList.groups],
  );

  const showToast = useCallback(
    (next: RecipesToastState, durationMs = 2600) => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
      setToast(next);
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, durationMs);
    },
    [],
  );

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
      if (navTimerRef.current !== null) {
        clearTimeout(navTimerRef.current);
      }
    },
    [],
  );

  const handleOpen = useCallback(
    (id: RecipeId) => {
      saveNow();
      navigate(`/rezept/${id}`);
    },
    [navigate, saveNow],
  );

  const handleRate = useCallback(
    (id: RecipeId, stars: number | null) => {
      void setRating(id, stars).then(() => {
        if (stars !== null) {
          showToast({ message: t('recipe.rated.toast'), canUndo: false });
        }
      });
    },
    [setRating, showToast, t],
  );

  const handleToggleSave = useCallback(
    (id: RecipeId) => {
      void toggleSaved(id).then((isNowSaved) => {
        if (isNowSaved) {
          showToast({ message: t('recipe.saved.toast'), canUndo: false });
        }
      });
    },
    [showToast, t, toggleSaved],
  );

  const handleTopCardAddToList = useCallback(
    (id: RecipeId) => {
      const target = items.find((entry) => entry.recipe.id === id);
      if (!target) return;
      if (navTimerRef.current !== null) {
        clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
      void addRecipeToList(target.recipe).then((feedback) => {
        showToast(
          { message: feedback.message, canUndo: feedback.canUndo },
          feedback.canUndo ? 4500 : 3200,
        );
        navTimerRef.current = setTimeout(() => {
          navTimerRef.current = null;
          void navigate('/einkauf', {
            state: {
              shopToast: {
                message: feedback.message,
                canUndo: feedback.canUndo,
                isPlanUndo: feedback.canUndo,
              },
            },
          });
        }, 700);
      });
    },
    [addRecipeToList, items, navigate, showToast],
  );

  const handleUndo = useCallback(() => {
    if (navTimerRef.current !== null) {
      clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    void undoPlanAndShopping().then((didUndo) => {
      if (didUndo) {
        showToast({ message: t('detail.undone_toast'), canUndo: false }, 2400);
      }
    });
  }, [showToast, t, undoPlanAndShopping]);

  return (
    <Screen
      bodyRef={bodyRef}
      onBodyScroll={handleBodyScroll}
      header={
        <div className="edo-row">
          <button
            type="button"
            className="edo-back-btn"
            aria-label={t('status.back')}
            onClick={() => navigate('/')}
          >
            <Icon name="left" />
          </button>
          <h1 className="edo-grow">{t('rezepte.rezepte_fur_dich')}</h1>
          <button
            type="button"
            className="edo-ai-infobtn"
            aria-label={t('ai.info.open')}
            data-testid="recipes-ai-info-btn"
            onClick={() => setAiInfoOpen(true)}
          >
            <Icon name="info" size="sm" />
          </button>
        </div>
      }
      actions={
        <>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            data-testid="open-shopping-btn"
            onClick={() => navigate('/einkauf')}
          >
            <Icon name="cart" size="sm" />
            <span>{t('rezepte.einkaufsliste_offnen')}</span>
          </button>
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            onClick={() => navigate('/')}
          >
            <Icon name="home" size="sm" />
            <span>{t('status.back_home')}</span>
          </button>
        </>
      }
      actionsLabel={t('rezepte.actions_label')}
    >
      <div className="edo-stack">
        <FilterChipBar
          chips={chips}
          openLabel={filterOpenLabel(t, activeFilters)}
          t={t}
          testId="recipe-filters"
          onOpen={() => filters.setOpen(true)}
          onPause={(key) => {
            if (key === 'from') {
              toggleSenderPaused();
              return;
            }
            filters.pause(key);
          }}
          onRemove={(key) => {
            if (key === 'from') {
              setSenderFilter(null, false);
              landing.dismiss();
              return;
            }
            filters.remove(key);
          }}
        />
        {landing.visible ? (
          <SharedLinkBanner
            screen="rezepte"
            paused={senderPaused}
            senderLabel={senderChipLabel(t, landing.from)}
            t={t}
          />
        ) : null}
        {receivedRecipes.map((entry) => {
          const value = entry.value;
          if (value.kind !== 'recipe') {
            return null;
          }
          if (
            senderName !== null &&
            !senderPaused &&
            (value.from ?? '') !== senderName
          ) {
            return null;
          }
          const title = getRecipeTitle(value.r, lang) ?? value.r;
          return (
            <ReceivedShareCard
              key={entry.sid}
              sid={entry.sid}
              from={value.from ?? ''}
              lines={[`${title} · ${t('sh.plan.portions', { n: value.p })}`]}
              t={t}
              hideUnverified={landing.visible}
            />
          );
        })}

        <div className="edo-stack" data-testid="recipe-list">
          {items.length > 0 ? (
            items.map((item, index) => {
              const { recipe, title, rating, saved } = item;
              const cuisineKey = getCuisineLabelKey(recipe.cuisine);
              const cuisineLabel = cuisineKey ? t(cuisineKey) : recipe.cuisine;
              const mealLabel = t(MEAL_LABEL_KEYS[recipe.meal]);
              const kcalVal = Math.round(recipe.nutritionPerServing.values.kcal);
              const proteinVal = Math.round(
                recipe.nutritionPerServing.values.protein,
              );
              const shareCaption = share.recipeCaption(recipe.id);
              const aiStatus = recipe.antiInflammatory?.status;
              const aiBadgeLabel = aiStatus
                ? t(ANTI_INFLAMMATORY_BADGE_KEYS[aiStatus])
                : undefined;

              return (
                <RecipeCard
                  key={recipe.id}
                  id={recipe.id}
                  title={title}
                  mealLabel={mealLabel}
                  cuisineLabel={cuisineLabel}
                  kcalLabel={t('recipe.kcal', { n: fmtNumber(kcalVal) })}
                  minutesLabel={t('recipe.min', { n: recipe.minutes })}
                  proteinLabel={t('recipe.protein', {
                    n: fmtNumber(proteinVal),
                  })}
                  imageLabel={t('recipe.img')}
                  photo={getRecipePhoto(
                    recipe,
                    index === 0 ? 'full' : 'thumb',
                  )}
                  openLabel={t('rezepte.open_recipe', { title })}
                  topLabel={index === 0 ? t('recipe.top') : undefined}
                  antiInflammatory={
                    aiStatus && aiBadgeLabel
                      ? {
                          status: aiStatus,
                          label: aiBadgeLabel,
                          ariaLabel: t('ai.badge.aria', {
                            status: aiBadgeLabel,
                          }),
                        }
                      : undefined
                  }
                  featured={index === 0}
                  tone={toneForRecipe(recipe.id, index)}
                  rating={rating}
                  saved={saved}
                  ratingGroupLabel={
                    rating
                      ? t('recipe.rated', { n: rating })
                      : t('recipe.rate', { n: '1–5' })
                  }
                  starLabel={(n) => t('recipe.rate', { n })}
                  saveLabel={t('recipe.save')}
                  unsaveLabel={t('recipe.unsave')}
                  addToListLabel={
                    index === 0 ? t('detail.add_to_list') : undefined
                  }
                  onOpen={handleOpen}
                  onRate={handleRate}
                  onToggleSave={handleToggleSave}
                  onAddToList={
                    index === 0 ? handleTopCardAddToList : undefined
                  }
                  shareLabel={t('sh.recipe.share.aria', { name: title })}
                  shareCaption={shareCaption?.text}
                  shareCaptionChanged={shareCaption?.changed}
                  onShare={share.openRecipe}
                />
              );
            })
          ) : (
            <section
              className="edo-card edo-card-mint edo-stack"
              role="status"
              data-testid="recipes-empty"
            >
              <h2>{t('ef.none.title')}</h2>
              <p className="edo-sub">{t('ef.none.text')}</p>
              <button
                type="button"
                className="edo-btn edo-btn-secondary"
                onClick={() => {
                  filters.reset();
                  landing.dismiss();
                }}
              >
                {t('ef.none.reset')}
              </button>
            </section>
          )}
        </div>

        <section className="edo-card edo-card-mint edo-row edo-row-top">
          <Icon name="spark" />
          <div className="edo-grow">
            <h2>{t('rezepte.so_wahlen_wir_aus')}</h2>
            <p className="edo-cap">
              {t('rezepte.gut_bewertete_rezepte_schlagen')}
            </p>
          </div>
        </section>
      </div>

      <RecipeFilterSheet
        open={filters.open}
        state={filters.state}
        senderName={senderName}
        senderPaused={senderPaused}
        senders={senderList.names}
        countFor={countFor}
        t={t}
        onApply={(next, name, paused) => {
          filters.apply(next);
          setSenderFilter(name, paused);
          if (name === null) {
            landing.dismiss();
          }
        }}
        onClose={() => filters.setOpen(false)}
      />
      <AntiInflammatoryInfoDialog
        open={aiInfoOpen}
        title={t('ai.info.title')}
        disclaimer={t('ai.info.disclaimer')}
        recommended={t('ai.info.recommended')}
        avoid={t('ai.info.avoid')}
        closeLabel={t('dialog.close')}
        onClose={() => setAiInfoOpen(false)}
      />
      <Toast
        message={toast?.message ?? null}
        undoLabel={toast?.canUndo ? t('detail.undo') : undefined}
        onUndo={toast?.canUndo ? handleUndo : undefined}
      />
      {share.sheet ? <ShareSheet {...share.sheet} /> : null}
    </Screen>
  );
}
