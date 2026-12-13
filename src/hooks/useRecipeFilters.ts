import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  FILTER_EXCLUSIONS_KEY,
  cloneFilterState,
  emptyFilterState,
  emptyProfileExclusionMemory,
  isProfileDislikeTag,
  memoryAfterChipRemove,
  memoryAfterProfileChange,
  memoryAfterReset,
  memoryFromAppliedFilters,
  projectFilterState,
  readProfileExclusionMemory,
  removeFilter,
  resolveProfileExclusions,
  serializeProfileExclusionMemory,
  togglePause,
  type ProfileExclusionMemory,
  type RecipeFilterState,
} from '../domain/index.ts';

import { resetRecipeListScroll } from './useRecipeListScroll.ts';

const exclusionMemory = new Map<string, string>();

interface FilterStore {
  memory: ProfileExclusionMemory;
  session: RecipeFilterState;
  senderName: string | null;
  senderPaused: boolean;
  seen: string[] | null;
  hydrated: boolean;
  pendingDiscard: boolean;
  version: number;
}

const store: FilterStore = {
  memory: emptyProfileExclusionMemory(),
  session: emptyFilterState(),
  senderName: null,
  senderPaused: false,
  seen: null,
  hydrated: false,
  pendingDiscard: false,
  version: 0,
};

const listeners = new Set<() => void>();

interface FilterSnapshot {
  readonly version: number;
  readonly memory: ProfileExclusionMemory;
  readonly session: RecipeFilterState;
  readonly senderName: string | null;
  readonly senderPaused: boolean;
}

let snapshot: FilterSnapshot = {
  version: store.version,
  memory: store.memory,
  session: store.session,
  senderName: store.senderName,
  senderPaused: store.senderPaused,
};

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

function profileTagsOf(joined: string): string[] {
  if (joined.length === 0) {
    return [];
  }
  return joined.split('\u0000').filter(isProfileDislikeTag);
}

function sameTags(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function emit(): void {
  store.version += 1;
  snapshot = {
    version: store.version,
    memory: store.memory,
    session: store.session,
    senderName: store.senderName,
    senderPaused: store.senderPaused,
  };
  for (const listener of listeners) {
    listener();
  }
}

function hydrateFromStorage(): void {
  if (store.hydrated) {
    return;
  }
  const raw = readFilterExclusionsRaw();
  const loaded = readProfileExclusionMemory(raw);
  store.memory = loaded.memory;
  store.pendingDiscard = loaded.discardKey;
  store.hydrated = true;
  snapshot = {
    version: store.version,
    memory: store.memory,
    session: store.session,
    senderName: store.senderName,
    senderPaused: store.senderPaused,
  };
}

function persistMemory(memory: ProfileExclusionMemory): void {
  store.memory = memory;
  writeFilterExclusionsRaw(serializeProfileExclusionMemory(memory));
}

/**
 * Clears the in-memory filter and scroll session. Stored exclusions stay.
 * Tests use this to simulate a reload.
 */
export function resetRecipeFilterSession(): void {
  store.memory = emptyProfileExclusionMemory();
  store.session = emptyFilterState();
  store.senderName = null;
  store.senderPaused = false;
  store.seen = null;
  store.hydrated = false;
  store.pendingDiscard = false;
  resetRecipeListScroll();
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): FilterSnapshot {
  hydrateFromStorage();
  return snapshot;
}

/**
 * Watches profile dislikes while any screen is open, including when Recipes
 * is not mounted. A tag that is turned off and on again is a new selection.
 * Storage writes happen here, not during render.
 */
export function useRecipeFilterProfileSync(
  preferenceTags: readonly string[] | undefined,
  profileLoading: boolean,
): void {
  const prefs = (preferenceTags ?? []).filter(isProfileDislikeTag).join('\u0000');
  useEffect(() => {
    if (profileLoading) {
      return;
    }
    hydrateFromStorage();
    if (store.pendingDiscard) {
      store.pendingDiscard = false;
      writeFilterExclusionsRaw(null);
    }
    const nextTags = profileTagsOf(prefs);
    if (store.seen === null) {
      store.seen = [...nextTags];
      return;
    }
    if (sameTags(store.seen, nextTags)) {
      return;
    }
    const nextMemory = memoryAfterProfileChange(store.memory, store.seen, nextTags);
    store.seen = [...nextTags];
    if (nextMemory === store.memory) {
      return;
    }
    persistMemory(nextMemory);
    emit();
  }, [prefs, profileLoading]);
}

/**
 * Recipe filters for the recipes screen.
 * Manual exclusions and removed profile dislikes are stored.
 * After a reload the chips are the current profile dislikes, minus removed
 * ones, plus manual exclusions. Calories stay in the session.
 */
export function useRecipeFilters(
  preferenceTags: readonly string[] | undefined,
  profileLoading: boolean,
) {
  const stored = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [open, setOpen] = useState(false);
  const prefs = (preferenceTags ?? []).filter(isProfileDislikeTag).join('\u0000');
  const profileTags = useMemo(
    () => (profileLoading ? [] : profileTagsOf(prefs)),
    [prefs, profileLoading],
  );
  const state = useMemo(
    () =>
      projectFilterState(
        stored.session,
        resolveProfileExclusions(stored.memory, profileTags),
      ),
    [profileTags, stored],
  );
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

  const publishSession = useCallback((next: RecipeFilterState, memory: ProfileExclusionMemory) => {
    store.session = next;
    persistMemory(memory);
    emit();
  }, []);

  const apply = useCallback(
    (next: RecipeFilterState) => {
      const tags = store.seen ?? profileTags;
      publishSession(next, memoryFromAppliedFilters(next, tags, store.memory));
      setOpen(false);
    },
    [profileTags, publishSession],
  );

  const pause = useCallback((key: string) => {
    store.session = togglePause(cloneFilterState(stateRef.current), key);
    emit();
  }, []);

  const remove = useCallback(
    (key: string) => {
      const tags = store.seen ?? profileTags;
      const next = removeFilter(cloneFilterState(stateRef.current), key);
      publishSession(next, memoryAfterChipRemove(store.memory, key, tags));
    },
    [profileTags, publishSession],
  );

  const reset = useCallback(() => {
    const tags = store.seen ?? profileTags;
    store.session = emptyFilterState();
    store.senderName = null;
    store.senderPaused = false;
    persistMemory(memoryAfterReset(tags));
    emit();
  }, [profileTags]);

  const setSenderFilter = useCallback(
    (name: string | null, paused: boolean) => {
      store.senderName = name;
      store.senderPaused = name === null ? false : paused;
      emit();
    },
    [],
  );

  const toggleSenderPaused = useCallback(() => {
    if (store.senderName === null) {
      return;
    }
    store.senderPaused = !store.senderPaused;
    emit();
  }, []);

  return {
    state,
    open,
    setOpen,
    apply,
    pause,
    remove,
    reset,
    senderName: stored.senderName,
    senderPaused: stored.senderPaused,
    setSenderFilter,
    toggleSenderPaused,
  };
}
