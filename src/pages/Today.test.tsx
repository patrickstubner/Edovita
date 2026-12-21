import { afterEach, describe, expect, it } from '@rstest/core';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { App } from '../app/App.tsx';
import { getRecipe } from '../catalog/index.ts';
import {
  asRecipeId,
  todayIso,
  type Profile,
} from '../domain/index.ts';
import { computeProfileTargets } from '../health/index.ts';
import { dayPlanNutrition } from '../nutrition/index.ts';
import {
  createMemoryStorage,
  exportPlanTransferBundle,
} from '../storage/index.ts';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'primary',
    name: 'Sam',
    birthDate: '1990-05-15',
    sexForCalc: 'm',
    heightCm: 178,
    currentWeightKg: 82,
    targetWeightKg: 75,
    goal: 'lose',
    pace: 'sustainable',
    proteinTargetG: 110,
    onboardingComplete: true,
    ...overrides,
  };
}

describe('E17d Today (#/heute): calorie ring, protein bar, eaten toggles, goal copy, doctor hints & ADR-004', () => {
  it('redirects / to #/heute after onboarding, keeps planned separate from eaten (0 until marked), matches dayPlanNutrition, updates ring on toggle, and excludes eaten/G-data from plan-transfer export', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    const profile = makeProfile();
    await storage.profile.set(profile);
    await storage.plan.set({
      days: 5,
      items: [
        {
          id: 'plunch01',
          date: today,
          slot: 'lunch',
          recipeId: asRecipeId('oven_salmon'),
          portions: 1,
        },
        {
          id: 'pdinn01',
          date: today,
          slot: 'dinner',
          recipeId: asRecipeId('lentil_curry'),
          portions: 1,
        },
      ],
    });

    const expectedPlanned = dayPlanNutrition(
      [
        { recipeId: 'oven_salmon', portions: 1 },
        { recipeId: 'lentil_curry', portions: 1 },
      ],
      getRecipe,
    );
    const expectedLunch = dayPlanNutrition(
      [{ recipeId: 'oven_salmon', portions: 1 }],
      getRecipe,
    );
    const expectedTargets = computeProfileTargets(profile);
    expect(expectedTargets.ok).toBe(true);
    const goalKcal = expectedTargets.ok ? expectedTargets.goalKcal : 0;

    // Opening #/ with completed onboarding lands directly on #/heute
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(await screen.findByTestId('today-page')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/heute');
    expect(screen.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByTestId('today-heading')).toHaveTextContent('Heute, Sam');

    // Eaten starts at 0 kcal (never invented); planned matches dayPlanNutrition
    expect(screen.getByTestId('today-stat-eaten')).toHaveTextContent('0 kcal');
    expect(screen.getByTestId('today-stat-planned').textContent).toMatch(
      new RegExp(String(expectedPlanned.kcal).replace(/\B(?=(\d{3})+(?!\d))/g, '.?')),
    );
    expect(screen.getByTestId('today-ring-label')).toHaveTextContent(
      'kcal übrig',
    );
    expect(screen.getByTestId('today-protein-value')).toHaveTextContent(
      '0 / 110 g',
    );

    // Mark lunch eaten -> ring, eaten stat, protein bar, and live summary update immediately
    const lunchToggle = screen.getByTestId('today-eaten-toggle-plunch01');
    expect(lunchToggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(lunchToggle);

    await waitFor(() => {
      expect(
        screen.getByTestId('today-eaten-toggle-plunch01'),
      ).toHaveAttribute('aria-pressed', 'true');
    });

    const remainingAfterLunch = goalKcal - expectedLunch.kcal;
    expect(screen.getByTestId('today-stat-eaten').textContent).toMatch(
      new RegExp(String(expectedLunch.kcal).replace(/\B(?=(\d{3})+(?!\d))/g, '.?')),
    );
    expect(screen.getByTestId('today-ring-number').textContent).toMatch(
      new RegExp(
        String(Math.abs(remainingAfterLunch)).replace(/\B(?=(\d{3})+(?!\d))/g, '.?'),
      ),
    );
    expect(screen.getByTestId('today-protein-value')).toHaveTextContent(
      `${expectedLunch.protein} / 110 g`,
    );
    expect(screen.getByTestId('today-ring-live')).not.toBeEmptyDOMElement();

    // ADR-004: plan-transfer export must NEVER include G-data or eaten flags
    const transfer = await exportPlanTransferBundle(storage);
    const serialized = JSON.stringify(transfer);
    expect(serialized).not.toContain('Sam');
    expect(serialized).not.toContain('1990-05-15');
    expect(serialized).not.toContain('sexForCalc');
    expect(serialized).not.toContain('"eaten"');

    // Theme remains accessible from Profile after onboarding completes
    fireEvent.click(screen.getByTestId('tab-profil'));
    expect(await screen.findByTestId('profil-theme-card')).toBeInTheDocument();
  });

  it('uses gain-specific ring labels (kcal bis Ziel -> Tagesziel erreicht) with zero lose/deficit wording anywhere on the page', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    await storage.profile.set(
      makeProfile({
        goal: 'gain',
        pace: 'custom_kcal',
        customKcal: 1600,
        heightCm: 170,
        currentWeightKg: 60,
        targetWeightKg: 66,
      }),
    );
    // Plan a big meal (4 portions of oven_salmon) that exceeds 1'600 kcal once marked eaten
    await storage.plan.set({
      days: 5,
      items: [
        {
          id: 'pgain01',
          date: today,
          slot: 'dinner',
          recipeId: asRecipeId('oven_salmon'),
          portions: 4,
        },
      ],
    });

    window.location.hash = '#/heute';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('today-calorie-ring-card')).toBeVisible();
    expect(screen.getByTestId('today-ring-label')).toHaveTextContent(
      'kcal bis Ziel',
    );
    expect(screen.getByTestId('today-page').textContent).not.toMatch(
      /abnehmen|defizit/i,
    );

    // Mark meal eaten -> crosses 1'600 kcal -> ring label becomes "Tagesziel erreicht"
    fireEvent.click(screen.getByTestId('today-eaten-toggle-pgain01'));
    await waitFor(() => {
      expect(screen.getByTestId('today-ring-label')).toHaveTextContent(
        'Tagesziel erreicht',
      );
    });
    expect(screen.getByTestId('today-page').textContent).not.toMatch(
      /abnehmen|defizit/i,
    );
  });

  it('shows doctor hints on #/heute for pregnancy, ED-risk, high BMI, and minor age while keeping lose targets active for pregnancy/ED-risk, and shows setup card without inventing sex when incomplete', async () => {
    const storage = createMemoryStorage();
    const minorYear = new Date().getFullYear() - 15;
    await storage.profile.set(
      makeProfile({
        birthDate: `${minorYear}-01-10`,
        heightCm: 170,
        currentWeightKg: 105, // BMI 36.3 >= 35
        goal: 'lose',
        pregnancySelfReport: true,
        eatingDisorderRiskSelfReport: true,
        pace: 'custom_kcal',
        customKcal: 1200, // below male kcalSafe -> awaiting confirmation
      }),
    );

    window.location.hash = '#/heute';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('today-calorie-ring-card')).toBeVisible();
    expect(screen.getByTestId('doctor-hint-bmi-high')).toBeVisible();
    expect(screen.getByTestId('doctor-hint-minor')).toBeVisible();
    expect(screen.getByTestId('doctor-hint-pregnancy')).toBeVisible();
    expect(screen.getByTestId('doctor-hint-ed-risk')).toBeVisible();
    expect(screen.getByTestId('today-low-kcal-banner')).toBeVisible();
    expect(screen.getByTestId('today-disclaimer-card')).toBeVisible();

    // Incomplete profile (no sexForCalc) -> shows setup card, NEVER invents a calorie target
    cleanup();
    const emptyStorage = createMemoryStorage();
    window.location.hash = '#/heute';
    render(<App navigatorLanguages={['de-CH']} storage={emptyStorage} />);

    expect(await screen.findByTestId('today-setup-card')).toBeVisible();
    expect(screen.queryByTestId('today-calorie-ring-card')).toBeNull();
    expect(screen.getByTestId('today-plan-empty')).toBeVisible();
  });

  it('shows a Progress card with start, now, and change since the journey start, then opens Progress on the Today tab', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    const start = '2026-08-01';
    await storage.profile.set(makeProfile({ currentWeightKg: 78.4 }));
    await storage.journal.putWeight({ date: start, kg: 80.5 });
    await storage.journal.putWeight({ date: today, kg: 78.4 });

    window.location.hash = '#/heute';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    const card = await screen.findByTestId('today-progress-card');
    expect(card).toHaveTextContent('Fortschritt');
    expect(screen.getByTestId('today-progress-sub').textContent ?? '').toMatch(
      /80[,.]5/,
    );
    expect(screen.getByTestId('today-progress-sub').textContent ?? '').toMatch(
      /78[,.]4/,
    );
    expect(screen.getByTestId('today-progress-sub').textContent ?? '').toMatch(
      /2[,.]1/,
    );
    expect(screen.getByTestId('today-calorie-ring-card')).toBeVisible();
    expect(screen.getByTestId('today-disclaimer-card')).toBeVisible();
    expect(screen.queryByTestId('today-weight-log')).toBeNull();

    fireEvent.click(card);
    expect(await screen.findByTestId('weight-page')).toBeInTheDocument();
    expect(screen.getByTestId('weight-heading')).toHaveTextContent('Fortschritt');
    expect(screen.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByTestId('tab-profil')).not.toHaveAttribute('aria-current');
    fireEvent.click(screen.getByTestId('weight-back'));
    expect(await screen.findByTestId('today-page')).toBeInTheDocument();
    expect(screen.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('recalculates calorie targets when today date advances past a birthday (derived age from DOB)', () => {
    const profile = makeProfile({
      birthDate: '1990-06-01',
      heightCm: 180,
      currentWeightKg: 80,
      sexForCalc: 'm',
      goal: 'keep',
      pace: 'sustainable',
    });

    const beforeBirthday = computeProfileTargets(
      profile,
      new Date(2026, 4, 31, 12, 0, 0), // 2026-05-31 -> age 35
    );
    const onBirthday = computeProfileTargets(
      profile,
      new Date(2026, 5, 1, 12, 0, 0), // 2026-06-01 -> age 36
    );
    expect(beforeBirthday.ok).toBe(true);
    expect(onBirthday.ok).toBe(true);
    if (beforeBirthday.ok && onBirthday.ok) {
      expect(onBirthday.bmr).toBeLessThan(beforeBirthday.bmr);
    }
  });
});
