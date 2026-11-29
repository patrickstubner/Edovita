import { createHashRouter, Navigate } from 'react-router';
import { BodyDataPage } from '../pages/BodyDataPage.tsx';
import { GoalPacePage } from '../pages/GoalPacePage.tsx';
import { HelpSupportPage } from '../pages/HelpSupportPage.tsx';
import { HomePage } from '../pages/HomePage.tsx';
import { LanguageSettingsPage } from '../pages/LanguageSettingsPage.tsx';
import { LegalDisclaimerPage } from '../pages/LegalDisclaimerPage.tsx';
import { OnboardingPage } from '../pages/OnboardingPage.tsx';
import { PlanPage } from '../pages/PlanPage.tsx';
import { PreferencesPage } from '../pages/PreferencesPage.tsx';
import { PrivacyPage } from '../pages/PrivacyPage.tsx';
import { ProfilePage } from '../pages/ProfilePage.tsx';
import { RecipeDetailPage } from '../pages/RecipeDetailPage.tsx';
import { RecipesPage } from '../pages/RecipesPage.tsx';
import { ShareReceivePage } from '../pages/ShareReceivePage.tsx';
import { ShoppingListPage } from '../pages/ShoppingListPage.tsx';
import { TodayPage } from '../pages/TodayPage.tsx';
import { WeightLogPage } from '../pages/WeightLogPage.tsx';
import { Shell } from './Shell.tsx';

export const appRoutes = [
  {
    path: '/',
    element: <Shell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'heute', element: <TodayPage /> },
      { path: 'gewicht', element: <WeightLogPage /> },
      { path: 'onboarding', element: <OnboardingPage /> },
      { path: 'profil', element: <ProfilePage /> },
      { path: 'profil/daten', element: <BodyDataPage /> },
      { path: 'profil/ziel', element: <GoalPacePage /> },
      { path: 'profil/vorlieben', element: <PreferencesPage /> },
      { path: 'profil/sprache', element: <LanguageSettingsPage /> },
      { path: 'profil/datenschutz', element: <PrivacyPage /> },
      { path: 'profil/rechtliches', element: <LegalDisclaimerPage /> },
      { path: 'profil/hilfe', element: <HelpSupportPage /> },
      { path: 'plan', element: <PlanPage /> },
      { path: 'rezepte', element: <RecipesPage /> },
      { path: 'rezept/:id', element: <RecipeDetailPage /> },
      { path: 'einkauf', element: <ShoppingListPage /> },
      { path: 'geteilt', element: <ShareReceivePage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];

export function createAppRouter() {
  return createHashRouter(appRoutes);
}
