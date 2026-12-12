import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type UIEvent,
} from 'react';

interface RecipeListScrollState {
  scrollTop: number;
  filterKey: string | null;
}

const scrollState: RecipeListScrollState = {
  scrollTop: 0,
  filterKey: null,
};

const resetListeners = new Set<() => void>();

function normalizeScrollTop(top: number): number {
  if (!Number.isFinite(top) || top <= 0) {
    return 0;
  }
  return top;
}

/** Returns the current in-memory recipe list scroll offset in pixels. */
export function getRecipeListScrollTop(): number {
  return scrollState.scrollTop;
}

/** Stores the recipe list scroll offset in memory alongside the active filter key. */
export function saveRecipeListScroll(top: number, filterKey: string): void {
  scrollState.scrollTop = normalizeScrollTop(top);
  scrollState.filterKey = filterKey;
}

/**
 * Resets the stored recipe list scroll position to the top and immediately
 * scrolls any mounted RecipesPage back to 0.
 * Called when the user deliberately taps the Recipes tab in TabBar or when
 * tests reset the in-memory session.
 */
export function resetRecipeListScroll(): void {
  scrollState.scrollTop = 0;
  for (const listener of resetListeners) {
    listener();
  }
}

/**
 * Manages in-memory scroll save/restore for the Recipes list's Screen body
 * container. Restores synchronously in `useLayoutEffect` before paint when
 * returning with the same filters active, and resets to the top when filters
 * change or when `resetRecipeListScroll()` is triggered via the bottom tab bar.
 */
export function useRecipeListScroll(filterKey: string, ready: boolean) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const filterKeyRef = useRef(filterKey);
  const lastAppliedKeyRef = useRef<string | null>(null);
  const restoredRef = useRef(false);

  useLayoutEffect(() => {
    filterKeyRef.current = filterKey;
    if (!ready) {
      return;
    }
    const el = bodyRef.current;

    if (!restoredRef.current) {
      restoredRef.current = true;
      lastAppliedKeyRef.current = filterKey;
      if (scrollState.filterKey === filterKey && scrollState.scrollTop > 0) {
        if (el) {
          el.scrollTop = scrollState.scrollTop;
        }
      } else {
        scrollState.scrollTop = 0;
        scrollState.filterKey = filterKey;
        if (el) {
          el.scrollTop = 0;
        }
      }
      return;
    }

    if (lastAppliedKeyRef.current !== filterKey) {
      lastAppliedKeyRef.current = filterKey;
      scrollState.scrollTop = 0;
      scrollState.filterKey = filterKey;
      if (el) {
        el.scrollTop = 0;
      }
    }
  }, [filterKey, ready]);

  useEffect(() => {
    const onReset = () => {
      const el = bodyRef.current;
      if (el) {
        el.scrollTop = 0;
      }
    };
    resetListeners.add(onReset);
    return () => {
      resetListeners.delete(onReset);
    };
  }, []);

  const handleBodyScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    if (!restoredRef.current) {
      return;
    }
    saveRecipeListScroll(event.currentTarget.scrollTop, filterKeyRef.current);
  }, []);

  const saveNow = useCallback(() => {
    const el = bodyRef.current;
    if (!el) {
      return;
    }
    saveRecipeListScroll(el.scrollTop, filterKeyRef.current);
  }, []);

  return { bodyRef, handleBodyScroll, saveNow };
}
