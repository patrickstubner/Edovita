import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cloneFilterState,
  emptyFilterState,
  readStoredExclusions,
  removeFilter,
  serializeExclusions,
  togglePause,
  withProfileExclusions,
  type RecipeFilterState,
} from '../domain/index.ts';
import { FILTER_EXCLUSIONS_KEY } from '../domain/index.ts';

const exclusionMemory = new Map<string, string>();

function readFilterExclusionsRaw(): string | null {
  try {
    return window.localStorage.getItem(FILTER_EXCLUSIONS_KEY);
  } catch {
    return exclusionMemory.has(FILTER_EXCLUSIONS_KEY)
      ? (exclusionMemory.get(FILTER_EXCLUSIONS_KEY) ?? null)
      : null;
  }
}

function writeFilterExclusionsRaw(value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(FILTER_EXCLUSIONS_KEY);
    } else {
      window.localStorage.setItem(FILTER_EXCLUSIONS_KEY, value);
    }
    exclusionMemory.delete(FILTER_EXCLUSIONS_KEY);
  } catch {
    if (value === null) {
      exclusionMemory.delete(FILTER_EXCLUSIONS_KEY);
    } else {
      exclusionMemory.set(FILTER_EXCLUSIONS_KEY, value);
    }
  }
}

function tagKey(tags: readonly string[] | undefined): string {
  return (tags ?? []).join('\u0000');
}

/**
 * Recipe filters for the recipes screen.
 * Exclusions are written to device storage on apply, remove, and reset.
 * Meal, calories, time, properties, includes, and pause stay in the session.
 */
export function useRecipeFilters(
  preferenceTags: readonly string[] | undefined,
  profileLoading: boolean,
) {
  const [state, setState] = useState<RecipeFilterState>(emptyFilterState);
  const [open, setOpen] = useState(false);
  const touched = useRef(false);
  const prefs = tagKey(preferenceTags);

  useEffect(() => {
    if (touched.current) {
      return;
    }
    const raw = readFilterExclusionsRaw();
    const loaded = readStoredExclusions(raw);
    if (loaded.discardKey) {
      writeFilterExclusionsRaw(null);
    }
    const present = raw !== null && !loaded.discardKey;
    const tags = prefs.length > 0 ? prefs.split('\u0000') : [];
    setState(
      present || profileLoading ? loaded.state : withProfileExclusions(loaded.state, tags),
    );
  }, [prefs, profileLoading]);

  const persist = useCallback((next: RecipeFilterState) => {
    touched.current = true;
    setState(next);
    writeFilterExclusionsRaw(serializeExclusions(next));
  }, []);

  const apply = useCallback(
    (next: RecipeFilterState) => {
      persist(next);
      setOpen(false);
    },
    [persist],
  );

  const pause = useCallback((key: string) => {
    touched.current = true;
    setState((prev) => togglePause(cloneFilterState(prev), key));
  }, []);

  const remove = useCallback((key: string) => {
    touched.current = true;
    setState((prev) => {
      const next = removeFilter(cloneFilterState(prev), key);
      writeFilterExclusionsRaw(serializeExclusions(next));
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    persist(emptyFilterState());
  }, [persist]);

  return { state, open, setOpen, apply, pause, remove, reset };
}
