import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type UIEventHandler,
} from 'react';
import {
  PLAN_INITIAL_FUTURE_DAYS,
  PLAN_INITIAL_PAST_DAYS,
  PLAN_SCROLL_EXTEND_DAYS,
  PLAN_SCROLL_LIMIT_DAYS,
  PLAN_TODAY_PEEK_PX,
  clampPlanDayOffset,
  parseIsoDateLocal,
  planVisibleDates,
} from '../domain/index.ts';

const EXTEND_EDGE_PX = 160;
const JUMP_AWAY_PX = 96;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function todayCard(body: HTMLElement, today: string): HTMLElement | null {
  return body.querySelector(`[data-plan-date="${today}"]`);
}

export interface PlanInfiniteListState {
  readonly bodyRef: RefObject<HTMLDivElement | null>;
  readonly dates: readonly string[];
  readonly showJump: boolean;
  readonly onBodyScroll: UIEventHandler<HTMLDivElement>;
  readonly scrollToToday: () => void;
}

/**
 * Dated plan window: starts at yesterday…+21, extends on scroll, clamps to ±400.
 * Opening the screen parks today near the top with a slice of yesterday visible.
 */
export function usePlanInfiniteList(today: string): PlanInfiniteListState {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [fromOffset, setFromOffset] = useState(-PLAN_INITIAL_PAST_DAYS);
  const [toOffset, setToOffset] = useState(PLAN_INITIAL_FUTURE_DAYS);
  const [showJump, setShowJump] = useState(false);
  const landingTopRef = useRef<number | null>(null);
  const pendingAnchorRef = useRef<{ date: string; top: number } | null>(null);
  const openedRef = useRef(false);
  const extendingRef = useRef(false);

  const dates = useMemo(
    () => planVisibleDates(fromOffset, toOffset, parseIsoDateLocal(today)),
    [fromOffset, toOffset, today],
  );

  const scrollToToday = useCallback(() => {
    const body = bodyRef.current;
    if (!body) {
      return;
    }
    const card = todayCard(body, today);
    if (!card) {
      return;
    }
    const delta =
      card.getBoundingClientRect().top -
      body.getBoundingClientRect().top -
      PLAN_TODAY_PEEK_PX;
    const nextTop = Math.max(0, body.scrollTop + delta);
    if (typeof body.scrollTo === 'function') {
      body.scrollTo({
        top: nextTop,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    } else {
      body.scrollTop = nextTop;
    }
    landingTopRef.current = nextTop;
    setShowJump(false);
  }, [today]);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) {
      return;
    }
    const pending = pendingAnchorRef.current;
    if (pending) {
      const again = body.querySelector(`[data-plan-date="${pending.date}"]`);
      if (again) {
        body.scrollTop += again.getBoundingClientRect().top - pending.top;
      }
      pendingAnchorRef.current = null;
      extendingRef.current = false;
      return;
    }
    if (!openedRef.current) {
      const card = todayCard(body, today);
      if (card) {
        const delta =
          card.getBoundingClientRect().top -
          body.getBoundingClientRect().top -
          PLAN_TODAY_PEEK_PX;
        body.scrollTop = Math.max(0, body.scrollTop + delta);
        landingTopRef.current = body.scrollTop;
      }
      openedRef.current = true;
    }
  }, [dates, today]);

  const onBodyScroll = useCallback<UIEventHandler<HTMLDivElement>>(
    (event) => {
      const body = event.currentTarget;
      if (body.clientHeight === 0 || body.scrollHeight === 0) {
        return;
      }

      const landing = landingTopRef.current ?? 0;
      const card = todayCard(body, today);
      let away = Math.abs(body.scrollTop - landing) > JUMP_AWAY_PX;
      if (card) {
        const top = card.getBoundingClientRect().top - body.getBoundingClientRect().top;
        away =
          away ||
          top < -JUMP_AWAY_PX ||
          top > body.clientHeight - 48;
      }
      setShowJump(away);

      if (extendingRef.current) {
        return;
      }
      if (
        body.scrollTop + body.clientHeight > body.scrollHeight - EXTEND_EDGE_PX &&
        toOffset < PLAN_SCROLL_LIMIT_DAYS
      ) {
        extendingRef.current = true;
        setToOffset((prev) =>
          clampPlanDayOffset(prev + PLAN_SCROLL_EXTEND_DAYS),
        );
        return;
      }
      if (body.scrollTop < 60 && fromOffset > -PLAN_SCROLL_LIMIT_DAYS) {
        const first = body.querySelector('[data-plan-date]');
        if (first instanceof HTMLElement) {
          pendingAnchorRef.current = {
            date: first.getAttribute('data-plan-date') ?? '',
            top: first.getBoundingClientRect().top,
          };
        }
        extendingRef.current = true;
        setFromOffset((prev) =>
          clampPlanDayOffset(prev - PLAN_SCROLL_EXTEND_DAYS),
        );
      }
    },
    [fromOffset, toOffset, today],
  );

  return { bodyRef, dates, showJump, onBodyScroll, scrollToToday };
}
