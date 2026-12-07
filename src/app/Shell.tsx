import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import {
  Icon,
  IconSprite,
  LangSwitcher,
  SecondLangSwitcher,
  TabBar,
  Toast,
  UpdateBanner,
  type LangSwitcherOption,
  type SecondLangOptionValue,
  type SecondLangSwitcherOption,
  type TabBarItem,
} from '../components/index.ts';
import { useI18n, useSecondLang } from '../hooks/index.ts';
import {
  defaultPwaUpdateController,
  type PwaUpdateState,
} from '../pwa/index.ts';
import { screenForReceivedKind } from '../domain/index.ts';
import { setHoldingHomeRedirect } from './receivedLanding.ts';
import {
  VISIBLE_NAV_TABS,
  isOnboardingPath,
  resolveActiveNavTab,
  resolveNavTabPath,
  type NavTabId,
} from './navigation.ts';
import { PlanContext } from './PlanProvider.tsx';
import { ProfileContext } from './ProfileProvider.tsx';
import { RatingsContext } from './RatingsProvider.tsx';
import { SettingsContext } from './SettingsProvider.tsx';
import { ReceivedShareContext } from './ReceivedShareProvider.tsx';
import { ShareHistoryContext } from './ShareHistoryProvider.tsx';
import { ShoppingContext } from './ShoppingProvider.tsx';
import type { StorageErrorCode } from './storageError.ts';

type OpenHeaderMenu = 'ui' | 'second' | null;

/**
 * App-Shell: Handy-Container (max. 480 px), synchronisiert `--edo-app-h`
 * mit `visualViewport`, damit die fixe Aktionsleiste auch bei geöffneter Tastatur
 * sichtbar bleibt (Muster aus Prototyp v5.4).
 * Zeigt oben rechts (in RTL oben links) die beiden kompakten Sprachumschalter
 * (`SecondLangSwitcher` links neben `LangSwitcher`, nur ein Menü gleichzeitig offen;
 * Prototyp v5.5–v5.10), unten die Hauptnavigation (`TabBar`, Prototyp v5.10 / E9;
 * während Onboarding ausgeblendet per E17c / Issue #79)
 * und bei Speicherfehlern nur eine generische Meldung (G1).
 */
export function Shell() {
  const { lang, meta, uiLanguages, isApproved, metaFor, setLang, t } =
    useI18n();
  const {
    setting: secondSetting,
    effective: secondEffective,
    autoCode: secondAutoCode,
    isAuto: secondIsAuto,
    secondaryLanguages,
    metaFor: secondMetaFor,
    setSecondLang,
  } = useSecondLang();
  const location = useLocation();
  const navigate = useNavigate();
  const settingsCtx = useContext(SettingsContext);
  const profileCtx = useContext(ProfileContext);
  const shoppingCtx = useContext(ShoppingContext);
  const ratingsCtx = useContext(RatingsContext);
  const planCtx = useContext(PlanContext);
  const shareCtx = useContext(ShareHistoryContext);
  const receivedCtx = useContext(ReceivedShareContext);

  const [activeMenu, setActiveMenu] = useState<OpenHeaderMenu>(null);
  const [sameToast, setSameToast] = useState<string | null>(null);
  const [pwaUpdate, setPwaUpdate] = useState<PwaUpdateState>(() =>
    defaultPwaUpdateController.getState(),
  );
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => defaultPwaUpdateController.subscribe(setPwaUpdate), []);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    },
    [],
  );

  const activeError: StorageErrorCode | null =
    settingsCtx?.error ??
    profileCtx?.error ??
    shoppingCtx?.error ??
    ratingsCtx?.error ??
    planCtx?.error ??
    shareCtx?.error ??
    receivedCtx?.error ??
    null;

  const dismissAllErrors = () => {
    settingsCtx?.clearError();
    profileCtx?.clearError();
    shoppingCtx?.clearError();
    ratingsCtx?.clearError();
    planCtx?.clearError();
    shareCtx?.clearError();
    receivedCtx?.clearError();
  };

  const landingSid = receivedCtx?.doc.landingSid ?? null;
  const receivedLoading = receivedCtx?.loading ?? true;
  const profileReady = profileCtx !== null && !profileCtx.loading;
  const onboarded = profileReady && profileCtx.profile.onboardingComplete;
  const openPending = receivedCtx?.openPending;
  useEffect(() => {
    if (!openPending || receivedLoading || !onboarded || !landingSid) {
      return;
    }
    if (location.pathname !== '/') {
      return;
    }
    const sid = landingSid;
    setHoldingHomeRedirect(true);
    void openPending().then((entry) => {
      if (!entry || entry.sid !== sid) {
        setHoldingHomeRedirect(false);
        return;
      }
      const screen = screenForReceivedKind(entry.value.kind);
      if (!screen) {
        setHoldingHomeRedirect(false);
        return;
      }
      void navigate(`/${screen}`, { replace: true });
    });
  }, [landingSid, location.pathname, navigate, onboarded, openPending, receivedLoading]);

  useEffect(() => {
    if (location.pathname !== '/') {
      setHoldingHomeRedirect(false);
    }
  }, [location.pathname]);

  const hideTabBar = isOnboardingPath(location.pathname);
  const activeNavTab = resolveActiveNavTab(location.pathname);

  const tabItems = useMemo<readonly TabBarItem<NavTabId>[]>(
    () =>
      VISIBLE_NAV_TABS.map((tab) => ({
        id: tab.id,
        path: tab.path,
        icon: tab.icon,
        label: t(tab.labelKey),
      })),
    [t],
  );

  const handleSelectTab = useCallback(
    (tabId: NavTabId) => {
      const target = resolveNavTabPath(tabId);
      if (!target) return;
      setActiveMenu(null);
      void navigate(target);
    },
    [navigate],
  );

  const langOptions = useMemo<readonly LangSwitcherOption[]>(() => {
    return uiLanguages
      .filter((code) => isApproved(code))
      .map((code) => {
        const m = metaFor(code);
        return {
          code,
          name: m?.name ?? code.toUpperCase(),
          locale: m?.locale ?? code,
        };
      });
  }, [isApproved, metaFor, uiLanguages]);

  const secondOptions = useMemo<readonly SecondLangSwitcherOption[]>(() => {
    const autoLabel = secondAutoCode
      ? t('second.auto.current', { code: secondAutoCode.toUpperCase() })
      : t('second.auto.none');
    const autoLocale = secondAutoCode
      ? secondMetaFor(secondAutoCode)?.locale
      : undefined;

    const list: SecondLangSwitcherOption[] = [
      {
        value: 'auto',
        label: autoLabel,
        flagCode: secondAutoCode,
        locale: autoLocale,
        selected: secondIsAuto,
      },
      {
        value: 'none',
        label: t('second.none'),
        flagCode: null,
        selected: secondSetting === 'none',
      },
    ];

    for (const code of secondaryLanguages) {
      if (code === lang) continue;
      const m = secondMetaFor(code);
      list.push({
        value: code,
        label: m?.name ?? code.toUpperCase(),
        flagCode: code,
        locale: m?.locale ?? code,
        showCodeBadge: true,
        selected: secondSetting === code,
      });
    }

    return list;
  }, [
    lang,
    secondAutoCode,
    secondIsAuto,
    secondMetaFor,
    secondSetting,
    secondaryLanguages,
    t,
  ]);

  const secondButtonLabel = useMemo(() => {
    if (secondEffective && secondIsAuto) {
      return t('second.auto.current', { code: secondEffective.toUpperCase() });
    }
    if (secondEffective) {
      return t('second.label.current', {
        name: secondMetaFor(secondEffective)?.name ?? secondEffective,
      });
    }
    if (secondIsAuto) {
      return t('second.auto.none');
    }
    return t('second.label.none');
  }, [secondEffective, secondIsAuto, secondMetaFor, t]);

  const handleSelectSecond = useCallback(
    (value: SecondLangOptionValue) => {
      const outcome = setSecondLang(value);
      if (outcome === 'same') {
        if (toastTimerRef.current !== null) {
          clearTimeout(toastTimerRef.current);
        }
        setSameToast(t('second.same'));
        toastTimerRef.current = setTimeout(() => {
          setSameToast(null);
          toastTimerRef.current = null;
        }, 3200);
      }
    },
    [setSecondLang, t],
  );

  useEffect(() => {
    const syncHeight = () => {
      const vv = window.visualViewport;
      const height = vv ? Math.round(vv.height) : window.innerHeight;
      if (height > 0) {
        document.documentElement.style.setProperty('--edo-app-h', `${height}px`);
      }
    };

    syncHeight();
    window.addEventListener('resize', syncHeight);
    window.visualViewport?.addEventListener('resize', syncHeight);
    window.visualViewport?.addEventListener('scroll', syncHeight);

    return () => {
      window.removeEventListener('resize', syncHeight);
      window.visualViewport?.removeEventListener('resize', syncHeight);
      window.visualViewport?.removeEventListener('scroll', syncHeight);
    };
  }, []);

  return (
    <main
      id="app"
      className={
        hideTabBar
          ? 'edo-app-shell has-lang-switch'
          : 'edo-app-shell has-lang-switch has-tab'
      }
      {...(receivedCtx?.intent
        ? {
            'data-received-screen': receivedCtx.intent.screen,
            'data-received-sid': receivedCtx.intent.sid,
            'data-received-sender-only': 'true',
          }
        : {})}
    >
      <IconSprite />
      {activeError ? (
        <div
          className="edo-storage-alert"
          role="alert"
          data-testid="storage-error-banner"
        >
          <Icon name="alert" size="sm" />
          <span className="edo-grow">{t(activeError)}</span>
          <button
            type="button"
            className="edo-storage-alert-close"
            aria-label={t('storage.error.dismiss')}
            onClick={dismissAllErrors}
          >
            <Icon name="x" size="sm" />
          </button>
        </div>
      ) : null}
      <Outlet />
      <UpdateBanner
        visible={pwaUpdate.updateAvailable}
        message={t('pwa.update.message')}
        actionLabel={t('pwa.update.action')}
        dismissLabel={t('pwa.update.dismiss')}
        disabled={pwaUpdate.isReloading}
        onUpdate={() => defaultPwaUpdateController.applyUpdate()}
        onDismiss={() => defaultPwaUpdateController.dismissUpdate()}
      />
      {!hideTabBar ? (
        <TabBar
          items={tabItems}
          activeId={activeNavTab}
          ariaLabel={t('nav.hauptnavigation')}
          onSelect={handleSelectTab}
        />
      ) : null}
      <div
        id="langBackdrop"
        className="edo-lang-backdrop"
        hidden={activeMenu === null}
        onClick={() => setActiveMenu(null)}
        data-testid="lang-switch-backdrop"
      />
      <SecondLangSwitcher
        effectiveCode={secondEffective}
        options={secondOptions}
        buttonLabel={secondButtonLabel}
        menuLabel={t('second.label')}
        open={activeMenu === 'second'}
        onOpenChange={(next) => setActiveMenu(next ? 'second' : null)}
        hideBackdrop
        onSelect={handleSelectSecond}
      />
      <LangSwitcher
        currentCode={lang}
        options={langOptions}
        buttonLabel={t('lang.switch.current', {
          name: meta.name || lang.toUpperCase(),
        })}
        menuLabel={t('lang.switch')}
        open={activeMenu === 'ui'}
        onOpenChange={(next) => setActiveMenu(next ? 'ui' : null)}
        hideBackdrop
        onSelect={setLang}
      />
      <Toast
        message={
          receivedCtx?.noticeKey ? t(receivedCtx.noticeKey) : sameToast
        }
      />
    </main>
  );
}
