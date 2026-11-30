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
  type MealPlan,
  type PlanItem,
  type Profile,
} from '../domain/index.ts';
import { computeProfileTargets } from '../health/index.ts';
import { nutrientsForServings } from '../nutrition/index.ts';
import {
  createMemoryStorage,
  exportPlanTransferBundle,
  type StorageBundle,
} from '../storage/index.ts';
import { refreshPlanQuantities } from '../shopping/index.ts';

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

function stablePlan(storage: StorageBundle): {
  bundle: StorageBundle;
  live: () => MealPlan | null;
} {
  let held: MealPlan | null = null;
  const plan = {
    async get(now?: Date): Promise<MealPlan> {
      if (!held) {
        held = await storage.plan.get(now);
      }
      return held;
    },
    async set(next: MealPlan, now?: Date): Promise<MealPlan> {
      const saved = await storage.plan.set(next, now);
      held = saved;
      return saved;
    },
    async clear(): Promise<void> {
      held = null;
      await storage.plan.clear();
    },
  };
  return {
    bundle: { ...storage, plan },
    live: () => held,
  };
}

function overTargetPlan(today: string): MealPlan {
  return {
    days: 5,
    items: [
      {
        id: 'pshrimp01',
        date: today,
        slot: 'snack',
        recipeId: asRecipeId('shrimp_cocktail'),
        portions: 4,
      },
      {
        id: 'psalmon01',
        date: today,
        slot: 'dinner',
        recipeId: asRecipeId('oven_salmon'),
        portions: 4,
      },
    ],
  };
}

describe('E17e plan adaptation: confirm, cancel, floor, gain copy, shopping refresh', () => {
  it('requires confirm before a lose-day portion cut, leaves the plan unchanged on cancel or dismiss, and refreshes shopping', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    const profile = makeProfile({ pregnancySelfReport: true });
    const plan = overTargetPlan(today);
    const targets = computeProfileTargets(profile);
    expect(targets.ok).toBe(true);
    if (!targets.ok) {
      return;
    }
    const shrimp = getRecipe('shrimp_cocktail');
    const salmon = getRecipe('oven_salmon');
    expect(shrimp).toBeDefined();
    expect(salmon).toBeDefined();
    if (!shrimp || !salmon) {
      return;
    }
    const projected =
      nutrientsForServings(shrimp, 4).kcal + nutrientsForServings(salmon, 4).kcal;
    expect(projected).toBeGreaterThan(targets.goalKcal);
    const shrimpStep =
      nutrientsForServings(shrimp, 4).kcal - nutrientsForServings(shrimp, 3).kcal;
    expect(shrimpStep).toBeLessThanOrEqual(150);
    const salmonStep =
      nutrientsForServings(salmon, 4).kcal - nutrientsForServings(salmon, 3).kcal;
    expect(salmonStep).toBeGreaterThan(150);

    await storage.profile.set(profile);
    await storage.plan.set(plan);
    const seededShop = refreshPlanQuantities([], plan);
    await storage.shopping.replaceAll(seededShop);
    const shrimpBefore = seededShop.find((item) =>
      item.recipesPlan?.includes(asRecipeId('shrimp_cocktail')),
    );
    expect(shrimpBefore?.qtyPlan).toBeGreaterThan(0);

    window.location.hash = '#/heute';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('today-page')).toBeInTheDocument();
    expect(screen.getByTestId('tab-heute')).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('doctor-hint-pregnancy')).toBeInTheDocument();
    const banner = await screen.findByTestId('adapt-banner');
    expect(banner).toHaveTextContent('Heute etwas mehr, das ist okay');
    expect(screen.getByTestId('adapt-section')).toHaveAttribute(
      'data-adapt-kind',
      'reduce',
    );

    fireEvent.click(screen.getByTestId('adapt-dismiss'));
    await waitFor(() => {
      expect(screen.queryByTestId('adapt-banner')).not.toBeInTheDocument();
    });
    expect(
      (await storage.plan.get()).items.find((item) => item.id === 'pshrimp01')
        ?.portions,
    ).toBe(4);

    cleanup();
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    const review = await screen.findByTestId('adapt-review');
    expect(screen.getByTestId('adapt-dismiss').tagName).toBe('BUTTON');
    review.focus();
    fireEvent.click(review);

    const dialog = await screen.findByTestId('adapt-confirm-dialog');
    expect(dialog).toHaveAttribute('role', 'dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('adapt-confirm-dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(review);
    expect((await storage.plan.get()).items.find((item) => item.id === 'pshrimp01')?.portions).toBe(4);

    fireEvent.click(review);
    fireEvent.click(await screen.findByTestId('adapt-confirm-cancel'));
    await waitFor(() => {
      expect(screen.queryByTestId('adapt-confirm-dialog')).not.toBeInTheDocument();
    });
    expect((await storage.plan.get()).items.find((item) => item.id === 'pshrimp01')?.portions).toBe(4);
    expect((await storage.plan.get()).items.find((item) => item.id === 'psalmon01')?.portions).toBe(4);

    fireEvent.click(review);
    fireEvent.click(await screen.findByTestId('adapt-confirm-apply'));
    await waitFor(async () => {
      const next = await storage.plan.get();
      expect(next.items.find((item) => item.id === 'pshrimp01')?.portions).toBe(3);
    });
    const after = await storage.plan.get();
    expect(after.items.find((item) => item.id === 'psalmon01')).toMatchObject({
      recipeId: 'oven_salmon',
      portions: 4,
    });
    expect(after.items.find((item) => item.id === 'pshrimp01')?.recipeId).toBe(
      'shrimp_cocktail',
    );

    const shopAfter = await storage.shopping.list();
    const qty = (
      rows: readonly { food: string; qtyPlan?: number }[],
      food: string,
    ) => rows.find((item) => item.food === food)?.qtyPlan ?? 0;
    expect(qty(shopAfter, 'shrimp')).toBeLessThan(qty(seededShop, 'shrimp'));
    expect(qty(shopAfter, 'potato')).toBe(qty(seededShop, 'potato'));
    expect(qty(shopAfter, 'salmon')).toBe(qty(seededShop, 'salmon'));
    expect(shrimpBefore?.qtyPlan).toBeGreaterThan(0);

    const bundle = await exportPlanTransferBundle(storage);
    const raw = JSON.stringify(bundle);
    expect(raw).not.toMatch(/sexForCalc|birthDate|kcalFloor|pregnant/);
    expect(raw).not.toMatch(/"eaten"/);

    fireEvent.click(screen.getByTestId('adapt-dismiss'));
    await waitFor(() => {
      expect(screen.queryByTestId('adapt-banner')).not.toBeInTheDocument();
    });
    expect((await storage.plan.get()).items.find((item) => item.id === 'pshrimp01')?.portions).toBe(3);
  });

  it('keeps a gain day free of deficit wording and does not cut portions', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    const profile = makeProfile({
      goal: 'gain',
      targetWeightKg: 84,
    });
    await storage.profile.set(profile);
    await storage.plan.set({
      days: 5,
      items: [
        {
          id: 'psalmon01',
          date: today,
          slot: 'lunch',
          recipeId: asRecipeId('oven_salmon'),
          portions: 1,
        },
      ],
    });

    window.location.hash = '#/heute';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    const banner = await screen.findByTestId('adapt-banner');
    expect(screen.getByTestId('adapt-section')).toHaveAttribute(
      'data-adapt-kind',
      'gain_room',
    );
    expect(banner).toHaveTextContent('Noch Platz bis zum Tagesziel');
    expect(banner.textContent ?? '').not.toMatch(/abnehmen|defizit|weniger/i);
    expect(screen.queryByTestId('adapt-review')).not.toBeInTheDocument();
    expect(screen.getByTestId('adapt-open-plan')).toBeInTheDocument();
    expect(screen.getByTestId('adapt-larger')).toBeInTheDocument();

    const before = await storage.plan.get();
    if (screen.queryByTestId('adapt-larger')) {
      fireEvent.click(screen.getByTestId('adapt-larger'));
      fireEvent.click(await screen.findByTestId('adapt-confirm-cancel'));
      expect((await storage.plan.get()).items[0]?.portions).toBe(1);
      fireEvent.click(screen.getByTestId('adapt-larger'));
      fireEvent.click(await screen.findByTestId('adapt-confirm-apply'));
      await waitFor(async () => {
        expect((await storage.plan.get()).items[0]?.portions).toBe(2);
      });
      const raised = await storage.plan.get();
      expect(raised.items[0]?.recipeId).toBe('oven_salmon');
      const targets = computeProfileTargets(profile);
      expect(targets.ok).toBe(true);
      if (targets.ok) {
        const kcal = nutrientsForServings(getRecipe('oven_salmon')!, 2).kcal;
        expect(kcal).toBeLessThanOrEqual(targets.customKcalMax);
      }
    } else {
      expect(before.items[0]?.portions).toBe(1);
    }
  });

  it('shows the generic write error when a confirmed row is no longer on the plan', async () => {
    const base = createMemoryStorage();
    const today = todayIso();
    await base.profile.set(makeProfile());
    await base.plan.set(overTargetPlan(today));
    const held = stablePlan(base);

    window.location.hash = '#/heute';
    render(<App navigatorLanguages={['de-CH']} storage={held.bundle} />);

    expect(await screen.findByTestId('adapt-review')).toBeInTheDocument();
    const live = held.live();
    expect(live).not.toBeNull();
    if (!live) {
      return;
    }
    const rows = live.items as PlanItem[];
    const index = rows.findIndex((item) => item.id === 'pshrimp01');
    expect(index).toBeGreaterThanOrEqual(0);
    rows.splice(index, 1);

    fireEvent.click(screen.getByTestId('adapt-review'));
    fireEvent.click(await screen.findByTestId('adapt-confirm-apply'));

    expect(await screen.findByTestId('storage-error-banner')).toHaveTextContent(
      'Änderungen konnten lokal nicht gespeichert werden.',
    );
    expect(screen.getByTestId('adapt-confirm-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('adapt-confirm-apply')).toBeEnabled();
    const persisted = await base.plan.get();
    expect(persisted.items.find((item) => item.id === 'pshrimp01')?.portions).toBe(4);
    expect(persisted.items.find((item) => item.id === 'psalmon01')?.portions).toBe(4);
    expect(screen.getByTestId('adapt-confirm-dialog')).toHaveAttribute('role', 'dialog');
  });

  it('shows no adaptation banner when the profile has no calculable target', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/heute';
    render(<App navigatorLanguages={['en']} storage={storage} />);
    expect(await screen.findByTestId('today-setup-card')).toBeInTheDocument();
    expect(screen.queryByTestId('adapt-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('tab-heute')).toBeInTheDocument();
  });
});
