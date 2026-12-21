import type { IconName } from '../domain/index.ts';
import type { UiKey } from '../i18n/index.ts';

export type NavTabId = 'heute' | 'rezepte' | 'plan' | 'profil';
export type NavTabPath = '/heute' | '/rezepte' | '/plan' | '/profil';

export interface NavTabSpec {
  readonly id: NavTabId;
  readonly path: NavTabPath;
  readonly icon: IconName;
  readonly labelKey: UiKey;
  readonly enabled: boolean;
}

/**
 * Fixed main-navigation route whitelist (issues #34, #35, #80):
 * Today (Heute), Recipes, Plan, and Profile. Unknown tab IDs are rejected.
 */
export const NAV_TABS: readonly NavTabSpec[] = [
  {
    id: 'heute',
    path: '/heute',
    icon: 'home',
    labelKey: 'heute.tab',
    enabled: true,
  },
  {
    id: 'rezepte',
    path: '/rezepte',
    icon: 'utensils',
    labelKey: 'rezepte.rezepte',
    enabled: true,
  },
  {
    id: 'plan',
    path: '/plan',
    icon: 'cal',
    labelKey: 'plan.title',
    enabled: true,
  },
  {
    id: 'profil',
    path: '/profil',
    icon: 'user',
    labelKey: 'profil.profil',
    enabled: true,
  },
];

export const VISIBLE_NAV_TABS: readonly NavTabSpec[] = NAV_TABS.filter(
  (tab) => tab.enabled,
);

/**
 * Resolves a tab ID strictly against the active tab whitelist.
 * Unknown or disabled values return `null` (no open redirects from user input).
 */
export function resolveNavTabPath(tabId: string): NavTabPath | null {
  for (const tab of VISIBLE_NAV_TABS) {
    if (tab.id === tabId) {
      return tab.path;
    }
  }
  return null;
}

/**
 * Maps the current router pathname to its active bottom navigation tab.
 */
export function resolveActiveNavTab(pathname: string): NavTabId | null {
  if (pathname === '/heute' || pathname.startsWith('/heute/')) {
    return 'heute';
  }
  if (
    pathname === '/rezepte' ||
    pathname === '/rezept' ||
    pathname.startsWith('/rezept/') ||
    pathname === '/einkauf' ||
    pathname === '/geteilt'
  ) {
    return 'rezepte';
  }
  if (pathname === '/plan' || pathname.startsWith('/plan/')) {
    return 'plan';
  }
  if (pathname === '/profil' || pathname.startsWith('/profil/')) {
    return 'profil';
  }
  if (pathname === '/gewicht' || pathname.startsWith('/gewicht/')) {
    return 'profil';
  }
  return null;
}

/**
 * Returns true on onboarding routes (`/onboarding` and `/onboarding/*`),
 * where the main bottom TabBar is intentionally hidden (issue #79).
 */
export function isOnboardingPath(pathname: string): boolean {
  return pathname === '/onboarding' || pathname.startsWith('/onboarding/');
}

/**
 * Second-language switcher whitelist (issue #135).
 * Catalog food names appear on Recipes, recipe detail, and the shopping list.
 * Unknown paths stay hidden (no open matching from user input).
 */
export function showsSecondLangSwitcher(pathname: string): boolean {
  if (pathname === '/rezepte' || pathname === '/einkauf') {
    return true;
  }
  return pathname === '/rezept' || pathname.startsWith('/rezept/');
}
