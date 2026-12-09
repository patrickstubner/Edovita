import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  FILTER_EXCLUSIONS_KEY,
  applyProfileDislikeChange,
  cloneFilterState,
  emptyFilterState,
  isProfileDislikeTag,
  readStoredExclusions,
  removeFilter,
  serializeExclusions,
  togglePause,
  withProfileExclusions,
  type RecipeFilterState,
} from '../domain/index.ts';

const exclusionMemory = new Map<string, string>();

/**
 * Session memory for profile dislikes. It survives leaving the recipes screen
 * and is cleared on a full reload. A removed dislike stays off until the
 * profile itself changes that tag.
 */
const profileSession: {
  seen: string[] | null;
  dismissed: Set<string>;
  state: RecipeFilterState | null;
  pendingDiscard: boolean;
} = {
  seen: null,
  dismissed: new Set(),
  state: null,
  pendingDiscard: false,
};

export function resetRecipeFilterSession(): void {
  profileSession.seen = null;
  profileSession.dismissed = new Set();
  profileSession.state = null;
  profileSession.pendingDiscard = false;
}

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

/**
 * Folds the current profile dislikes into the session.
 * A tag that stays selected is left as the user set it. A new tag becomes
 * an exclude. A tag that left the profile drops its exclude.
 * The broken-storage delete is recorded and written from an effect.
 */
function syncProfileDislikes(prefs: string, profileLoading: boolean): void {
  if (profileLoading) {
    return;
  }
  const nextTags = profileTagsOf(prefs);
  if (profileSession.seen === null) {
    const raw = readFilterExclusionsRaw();
    const loaded = readStoredExclusions(raw);
    profileSession.pendingDiscard = loaded.discardKey;
    const present = raw !== null && !loaded.discardKey;
    const initial = present
      ? loaded.state
      : withProfileExclusions(loaded.state, nextTags);
    if (present) {
      for (const tag of nextTags) {
        if (isProfileDislikeTag(tag) && initial.tri[tag] !== 'out') {
          profileSession.dismissed.add(tag);
        }
      }
    }
    profileSession.seen = [...nextTags];
    profileSession.state = initial;
    return;
  }
  if (sameTags(profileSession.seen, nextTags)) {
    return;
  }
  const previous = profileSession.seen;
  profileSession.seen = [...nextTags];
  for (const tag of [...profileSession.dismissed]) {
    if (!nextTags.includes(tag)) {
      profileSession.dismissed.delete(tag);
    }
  }
  profileSession.state = applyProfileDislikeChange(
    profileSession.state ?? emptyFilterState(),
    previous,
    nextTags,
  );
}

function chipDislikeTag(key: string): string | null {
  if (!key.startsWith('tri:')) {
    return null;
  }
  const tag = key.slice(4);
  return isProfileDislikeTag(tag) ? tag : null;
}

/**
 * Recipe filters for the recipes screen.
 * Exclusions are written to device storage on apply, remove, and reset.
 * Meal, calories, time, properties, includes, and pause stay in the session.
 * Profile dislikes seed the excludes, and later profile edits still apply.
 * A dislike chip removed here stays off until that profile tag changes.
 */
export function useRecipeFilters(
  preferenceTags: readonly string[] | undefined,
  profileLoading: boolean,
) {
  const prefs = (preferenceTags ?? []).filter(isProfileDislikeTag).join('\u0000');
  syncProfileDislikes(prefs, profileLoading);
  const sessionState = profileSession.state;
  const [state, setState] = useState<RecipeFilterState>(
    () => sessionState ?? emptyFilterState(),
  );
  const [open, setOpen] = useState(false);
  const stateRef = useRef(state);
  if (sessionState && sessionState !== state) {
    setState(sessionState);
  }

  useLayoutEffect(() => {
    stateRef.current = sessionState ?? state;
  }, [sessionState, state]);

  const publish = useCallback((next: RecipeFilterState) => {
    stateRef.current = next;
    profileSession.state = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (!profileSession.pendingDiscard) {
      return;
    }
    profileSession.pendingDiscard = false;
    writeFilterExclusionsRaw(null);
  }, [prefs, profileLoading]);

  const persist = useCallback(
    (next: RecipeFilterState) => {
      const seen = profileSession.seen ?? [];
      for (const tag of seen) {
        if (!isProfileDislikeTag(tag)) {
          continue;
        }
        if (next.tri[tag] === 'out') {
          profileSession.dismissed.delete(tag);
        } else {
          profileSession.dismissed.add(tag);
        }
      }
      publish(next);
      writeFilterExclusionsRaw(serializeExclusions(next));
    },
    [publish],
  );

  const apply = useCallback(
    (next: RecipeFilterState) => {
      persist(next);
      setOpen(false);
    },
    [persist],
  );

  const pause = useCallback(
    (key: string) => {
      publish(togglePause(cloneFilterState(stateRef.current), key));
    },
    [publish],
  );

  const remove = useCallback(
    (key: string) => {
      const tag = chipDislikeTag(key);
      if (tag) {
        profileSession.dismissed.add(tag);
      }
      const next = removeFilter(cloneFilterState(stateRef.current), key);
      publish(next);
      writeFilterExclusionsRaw(serializeExclusions(next));
    },
    [publish],
  );

  const reset = useCallback(() => {
    for (const tag of profileSession.seen ?? []) {
      if (isProfileDislikeTag(tag)) {
        profileSession.dismissed.add(tag);
      }
    }
    publish(emptyFilterState());
    writeFilterExclusionsRaw(null);
  }, [publish]);

  return { state: sessionState ?? state, open, setOpen, apply, pause, remove, reset };
}
