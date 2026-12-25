import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { getFood, getRecipe } from '../catalog/index.ts';
import { Icon, Screen } from '../components/index.ts';
import {
  SHARE_IMPORT_ROUTE,
  parseShareImport,
  receivedPayloadUsable,
  screenForReceivedKind,
  type ShareImportError,
} from '../domain/index.ts';
import { useI18n, useProfile, useReceivedShares } from '../hooks/index.ts';

/**
 * The payload is removed from the address bar before the async save finishes.
 * A strict-mode remount still needs it, so it stays in module memory until
 * that save settles. A reload starts empty.
 */
let pendingShareHash: string | null = null;

/** Test hook. Production reloads clear this because the module reloads. */
export function resetPendingShareHash(): void {
  pendingShareHash = null;
}

function isKnownRecipe(id: string): boolean {
  return getRecipe(id) !== undefined;
}

function isKnownFood(id: string): boolean {
  return getFood(id) !== undefined;
}

/**
 * `#/geteilt` and `#/geteilt#import=`.
 * A valid link is stored immediately and opened on Recipes, Plan, or the
 * shopping list. It is not written into the meal plan or the shopping list.
 * An unfinished onboarding keeps the share and shows a notice on the start screen.
 */
export function ShareReceivePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { profile, loading: profileLoading } = useProfile();
  const received = useReceivedShares();
  const [rejected, setRejected] = useState<ShareImportError | null>(null);
  const [locationHash, setLocationHash] = useState(
    () => (typeof window === 'undefined' ? '' : window.location.hash),
  );
  const handled = useRef<string | null>(null);

  useEffect(() => {
    const sync = () => setLocationHash(window.location.hash);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    if (profileLoading || received.loading) {
      return;
    }
    const hash = locationHash;
    const source = hash.startsWith(SHARE_IMPORT_ROUTE) ? hash : pendingShareHash;
    if (!source || !source.startsWith(SHARE_IMPORT_ROUTE)) {
      return;
    }
    if (handled.current === source) {
      return;
    }
    handled.current = source;
    pendingShareHash = source;
    if (hash.startsWith(SHARE_IMPORT_ROUTE)) {
      const bare = `${window.location.pathname}${window.location.search}#/geteilt`;
      window.history.replaceState(null, '', bare);
    }

    const parsed = parseShareImport(source);
    if (!parsed.ok) {
      pendingShareHash = null;
      queueMicrotask(() => setRejected(parsed.error));
      return;
    }
    if (!receivedPayloadUsable(parsed.value, isKnownRecipe, isKnownFood)) {
      pendingShareHash = null;
      queueMicrotask(() => setRejected('id'));
      return;
    }
    const token = source.slice(SHARE_IMPORT_ROUTE.length);
    void received.accept(token, Date.now()).then((result) => {
      pendingShareHash = null;
      if (!result.ok) {
        return;
      }
      received.showNotice(result.status);
      if (!profile.onboardingComplete) {
        void navigate('/', { replace: true });
        return;
      }
      void received.openPending().then((entry) => {
        const screen = entry ? screenForReceivedKind(entry.value.kind) : null;
        void navigate(screen ? `/${screen}` : '/rezepte', { replace: true });
      });
    });
  }, [locationHash, navigate, profile.onboardingComplete, profileLoading, received]);

  return (
    <Screen>
      <div className="edo-stack" data-testid="receive-screen">
        {rejected ? (
          <div className="edo-banner edo-banner-bad" role="alert" data-testid="receive-rejected">
            <Icon name="alert" />
            <span>{t('sh.rx.err', { code: rejected })}</span>
          </div>
        ) : (
          <section className="edo-card edo-card-mint" data-testid="receive-empty">
            <p>{t('sh.rx.empty')}</p>
          </section>
        )}
      </div>
    </Screen>
  );
}
