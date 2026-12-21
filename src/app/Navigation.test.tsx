import { afterEach, describe, expect, it } from '@rstest/core';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { createMemoryStorage } from '../storage/index.ts';
import { App } from './App.tsx';
import {
  NAV_TABS,
  VISIBLE_NAV_TABS,
  isOnboardingPath,
  resolveActiveNavTab,
  resolveNavTabPath,
  showsSecondLangSwitcher,
} from './navigation.ts';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

describe('E9 + E10 + E17d Navigation: Whitelist & Tab-Zuordnung (navigation.ts)', () => {
  it('allows strictly active whitelisted tabs (Heute, Rezepte, Plan, Profil) and rejects unknown inputs', () => {
    expect(NAV_TABS.map((t) => t.id)).toEqual([
      'heute',
      'rezepte',
      'plan',
      'profil',
    ]);
    expect(VISIBLE_NAV_TABS.map((t) => t.id)).toEqual([
      'heute',
      'rezepte',
      'plan',
      'profil',
    ]);

    expect(resolveNavTabPath('heute')).toBe('/heute');
    expect(resolveNavTabPath('rezepte')).toBe('/rezepte');
    expect(resolveNavTabPath('plan')).toBe('/plan');
    expect(resolveNavTabPath('profil')).toBe('/profil');
    expect(resolveNavTabPath('status')).toBeNull();
    expect(resolveNavTabPath('__proto__')).toBeNull();
    expect(resolveNavTabPath(`${'java'}script:alert(1)`)).toBeNull();
    expect(resolveNavTabPath('../etc/passwd')).toBeNull();
  });

  it('maps routes accurately to the active tab', () => {
    expect(resolveActiveNavTab('/heute')).toBe('heute');
    expect(resolveActiveNavTab('/rezepte')).toBe('rezepte');
    expect(resolveActiveNavTab('/rezept/oven_salmon')).toBe('rezepte');
    expect(resolveActiveNavTab('/einkauf')).toBe('rezepte');
    expect(resolveActiveNavTab('/geteilt')).toBe('rezepte');
    expect(resolveActiveNavTab('/plan')).toBe('plan');
    expect(resolveActiveNavTab('/profil')).toBe('profil');
    expect(resolveActiveNavTab('/profil/sprache')).toBe('profil');
    expect(resolveActiveNavTab('/profil/datenschutz')).toBe('profil');
    expect(resolveActiveNavTab('/profil/daten')).toBe('profil');
    expect(resolveActiveNavTab('/profil/ziel')).toBe('profil');
    expect(resolveActiveNavTab('/profil/vorlieben')).toBe('profil');
    expect(resolveActiveNavTab('/profil/rechtliches')).toBe('profil');
    expect(resolveActiveNavTab('/profil/hilfe')).toBe('profil');
    expect(resolveActiveNavTab('/gewicht')).toBe('heute');
    expect(resolveActiveNavTab('/gewicht/erfassen')).toBe('heute');
    expect(resolveActiveNavTab('/onboarding')).toBeNull();
    expect(resolveActiveNavTab('/')).toBeNull();
    expect(resolveActiveNavTab('/status')).toBeNull();
    expect(resolveActiveNavTab('/unbekannt')).toBeNull();

    expect(isOnboardingPath('/onboarding')).toBe(true);
    expect(isOnboardingPath('/onboarding/step-2')).toBe(true);
    expect(isOnboardingPath('/profil')).toBe(false);
    expect(isOnboardingPath('/')).toBe(false);
  });

  it('shows the second-language switcher only on recipes, recipe detail, and the shopping list', () => {
    expect(showsSecondLangSwitcher('/rezepte')).toBe(true);
    expect(showsSecondLangSwitcher('/rezept')).toBe(true);
    expect(showsSecondLangSwitcher('/rezept/oven_salmon')).toBe(true);
    expect(showsSecondLangSwitcher('/einkauf')).toBe(true);

    expect(showsSecondLangSwitcher('/heute')).toBe(false);
    expect(showsSecondLangSwitcher('/gewicht')).toBe(false);
    expect(showsSecondLangSwitcher('/plan')).toBe(false);
    expect(showsSecondLangSwitcher('/profil')).toBe(false);
    expect(showsSecondLangSwitcher('/profil/sprache')).toBe(false);
    expect(showsSecondLangSwitcher('/geteilt')).toBe(false);
    expect(showsSecondLangSwitcher('/onboarding')).toBe(false);
    expect(showsSecondLangSwitcher('/')).toBe(false);
    expect(showsSecondLangSwitcher('/rezepte/extra')).toBe(false);
    expect(showsSecondLangSwitcher('/einkauf/extra')).toBe(false);
    expect(showsSecondLangSwitcher('/rezept-evil')).toBe(false);
    expect(showsSecondLangSwitcher('/__proto__')).toBe(false);
  });
});

describe('E9 + E10 + E17d Navigation: Tab-Leiste, #/heute, #/plan, #/profil, #/profil/sprache & Fallback-Route', () => {
  it('navigates Start -> Tab Profil -> Sprache -> back -> Tab Rezepte and shows Heute tab without demo section', async () => {
    render(
      <App navigatorLanguages={['de-CH']} storage={createMemoryStorage()} />,
    );

    const nav = screen.getByRole('navigation', { name: 'Hauptnavigation' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((el) => el.getAttribute('data-tabid'))).toEqual([
      'heute',
      'rezepte',
      'plan',
      'profil',
    ]);
    // Auf der Startseite ist kein Tab aktiv markiert
    for (const link of links) {
      expect(link).not.toHaveAttribute('aria-current');
    }

    // Start -> Tab Profil
    fireEvent.click(within(nav).getByRole('link', { name: 'Profil' }));
    expect(
      await screen.findByRole('heading', { name: 'Profil' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('tab-profil')).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByTestId('tab-rezepte')).not.toHaveAttribute(
      'aria-current',
    );

    // Profil zeigt Zeile «Sprache» mit aktuellem Sprachnamen, aber keinen Demo-Abschnitt
    const langBtn = screen.getByTestId('profil-sprache-btn');
    expect(langBtn).toHaveTextContent('Sprache');
    expect(langBtn).toHaveTextContent('Deutsch');
    expect(screen.queryByText(/Weitere Funktionen/i)).toBeNull();

    // Profil -> Sprache (#/profil/sprache)
    fireEvent.click(langBtn);
    expect(
      await screen.findByRole('heading', { name: 'Sprache' }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/profil/sprache');
    expect(screen.getByTestId('tab-profil')).toHaveAttribute(
      'aria-current',
      'page',
    );

    // Zurück-Knopf auf #/profil/sprache führt nach #/profil
    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(
      await screen.findByRole('heading', { name: 'Profil' }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/profil');

    // Tab Rezepte aktiviert Rezepte-Tab (auch auf Detailseite und Einkaufsliste)
    fireEvent.click(screen.getByTestId('tab-rezepte'));
    expect(
      await screen.findByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('tab-rezepte')).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByTestId('tab-profil')).not.toHaveAttribute(
      'aria-current',
    );

    fireEvent.click(screen.getByRole('button', { name: /Einkaufsliste öffnen/i }));
    expect(
      await screen.findByRole('heading', { name: 'Einkaufsliste' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('tab-rezepte')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('unterstützt direkten Hash #/profil/sprache (Alias), leitet unbekannte Routen auf / um und übersetzt Tab-Leiste live', async () => {
    window.location.hash = '#/profil/sprache';
    render(
      <App navigatorLanguages={['de-CH']} storage={createMemoryStorage()} />,
    );

    expect(
      await screen.findByRole('heading', { name: 'Sprache' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('tab-profil')).toHaveAttribute(
      'aria-current',
      'page',
    );

    // Sprachwechsel auf Englisch aktualisiert Tab-Leiste und Profil-Untertitel sofort
    fireEvent.click(
      within(screen.getByTestId('lang-list')).getByRole('button', {
        name: /English/i,
      }),
    );
    expect(
      await screen.findByRole('navigation', { name: 'Main navigation' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('tab-rezepte')).toHaveTextContent('Recipes');
    expect(screen.getByTestId('tab-profil')).toHaveTextContent('Profile');

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      await screen.findByRole('heading', { name: 'Profile' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('profil-sprache-btn')).toHaveTextContent(
      'Language',
    );
    expect(screen.getByTestId('profil-sprache-btn')).toHaveTextContent(
      'English',
    );
  });

  it('leitet unbekannte Routen sicher auf die Startseite / um', async () => {
    window.location.hash = '#/nicht-vorhanden';
    render(
      <App navigatorLanguages={['de-CH']} storage={createMemoryStorage()} />,
    );
    expect(
      await screen.findByRole('heading', { name: 'Willkommen bei Edovita' }),
    ).toBeInTheDocument();
  });
});
