import { useMemo } from 'react';
import { RouterProvider } from 'react-router';
import type { LangCode, LanguagesRegistry } from '../domain/index.ts';
import { createDexieStorage, type StorageBundle } from '../storage/index.ts';
import { DeviceDataProvider } from './DeviceDataProvider.tsx';
import { I18nProvider } from './I18nProvider.tsx';
import { JournalProvider } from './JournalProvider.tsx';
import { PlanProvider } from './PlanProvider.tsx';
import { ProfileProvider } from './ProfileProvider.tsx';
import { RatingsProvider } from './RatingsProvider.tsx';
import { ReceivedShareProvider } from './ReceivedShareProvider.tsx';
import { createAppRouter } from './router.tsx';
import { SecondLangProvider } from './SecondLangProvider.tsx';
import { SettingsProvider } from './SettingsProvider.tsx';
import { ShareHistoryProvider } from './ShareHistoryProvider.tsx';
import { ShoppingProvider } from './ShoppingProvider.tsx';
import { ThemeProvider } from './ThemeProvider.tsx';

export interface AppProps {
  initialLang?: LangCode;
  navigatorLanguages?: readonly string[];
  timeZone?: string | null;
  secondLangRegistry?: LanguagesRegistry;
  secondLangGlossaries?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  enablePseudoRtl?: boolean;
  storage?: StorageBundle;
}

let defaultStorage: StorageBundle | null = null;

function getDefaultStorage(): StorageBundle {
  if (!defaultStorage) {
    defaultStorage = createDexieStorage();
  }
  return defaultStorage;
}

/**
 * Wurzelkomponente der Edovita-App.
 * Provider bleiben strikt nach Bereich getrennt (ADR-001 Regel 6),
 * Repositories werden injiziert (Standard: Dexie/IndexedDB, Tests: Memory).
 */
export function App({
  initialLang,
  navigatorLanguages,
  timeZone,
  secondLangRegistry,
  secondLangGlossaries,
  enablePseudoRtl,
  storage,
}: AppProps = {}) {
  const router = useMemo(() => createAppRouter(), []);
  const activeStorage = useMemo(
    () => storage ?? getDefaultStorage(),
    [storage],
  );

  return (
    <SettingsProvider repository={activeStorage.settings}>
      <I18nProvider
        initialLang={initialLang}
        navigatorLanguages={navigatorLanguages}
      >
        <SecondLangProvider
          timeZone={timeZone}
          navigatorLanguages={navigatorLanguages}
          registry={secondLangRegistry}
          glossaries={secondLangGlossaries}
          enablePseudoRtl={enablePseudoRtl}
        >
          <ThemeProvider>
            <DeviceDataProvider storage={activeStorage}>
            <ProfileProvider repository={activeStorage.profile}>
              <JournalProvider
                repository={activeStorage.journal}
                commitWeightDay={activeStorage.commitWeightDay}
                saveProfileWithTodayWeight={
                  activeStorage.saveProfileWithTodayWeight
                }
              >
              <ShoppingProvider repository={activeStorage.shopping}>
                <RatingsProvider repository={activeStorage.ratings}>
                  <PlanProvider
                    repository={activeStorage.plan}
                    applyImport={activeStorage.applyImport}
                  >
                    <ShareHistoryProvider
                      repository={activeStorage.shareHistory}
                      confirmReceivedShare={activeStorage.confirmReceivedShare}
                    >
                      <ReceivedShareProvider repository={activeStorage.receivedShares}>
                        <RouterProvider router={router} />
                      </ReceivedShareProvider>
                    </ShareHistoryProvider>
                  </PlanProvider>
                </RatingsProvider>
              </ShoppingProvider>
              </JournalProvider>
            </ProfileProvider>
            </DeviceDataProvider>
          </ThemeProvider>
        </SecondLangProvider>
      </I18nProvider>
    </SettingsProvider>
  );
}
