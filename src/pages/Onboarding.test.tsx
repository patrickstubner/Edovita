import { afterEach, describe, expect, it } from '@rstest/core';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { App } from '../app/App.tsx';
import { DobInputCard, StepperCard } from '../components/index.ts';
import { todayIso } from '../domain/index.ts';
import { resetRecipeFilterSession } from '../hooks/useRecipeFilters.ts';
import {
  createMemoryStorage,
  exportPlanTransferBundle,
} from '../storage/index.ts';

afterEach(() => {
  cleanup();
  resetRecipeFilterSession();
  window.localStorage.clear();
  window.location.hash = '';
  document.documentElement.removeAttribute('data-eff');
  document.documentElement.removeAttribute('data-pref');
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

function setStepperValue(prefix: string, raw: string) {
  const input = screen.getByTestId(`${prefix}-input`);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: raw } });
  fireEvent.blur(input);
}

function setDob(day: string, month: string, year: string) {
  fireEvent.change(screen.getByTestId('dob-day'), { target: { value: day } });
  fireEvent.change(screen.getByTestId('dob-month'), {
    target: { value: month },
  });
  fireEvent.change(screen.getByTestId('dob-year'), { target: { value: year } });
}

describe('E17c Onboarding 1-4, safety notices, profile editors & ADR-004 privacy', () => {
  it('completes onboarding steps 1-4, hides TabBar during onboarding, enforces required sexForCalc, sanitizes bidi/control chars (I2), persists locally, and keeps G-data out of plan-transfer export', async () => {
    const storage = createMemoryStorage();
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    // Home shows short wellness disclaimer and onboarding CTA
    expect(await screen.findByTestId('home-disclaimer')).toBeVisible();
    expect(
      screen.getByRole('navigation', { name: 'Hauptnavigation' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('home-onboarding-btn'));
    expect(await screen.findByTestId('onboarding-step-1')).toBeInTheDocument();

    // TabBar is hidden while inside /onboarding
    expect(
      screen.queryByRole('navigation', { name: 'Hauptnavigation' }),
    ).toBeNull();
    expect(screen.getByTestId('onboarding-disclaimer')).toBeInTheDocument();

    // Step 1 -> Step 2 (goal lose)
    fireEvent.click(screen.getByTestId('goal-option-lose'));
    fireEvent.click(screen.getByTestId('onboarding-next-btn'));
    expect(await screen.findByTestId('onboarding-step-2')).toBeInTheDocument();

    // Enter name with bidi RLO + C0 control char (I2), height 175, DOB 1990-05-15, weight 80
    fireEvent.change(screen.getByTestId('profile-name-input'), {
      target: { value: 'Alex\u202E\u0007Test' },
    });
    setStepperValue('height', '175');
    setDob('15', '5', '1990');
    setStepperValue('weight', '80');

    // Step 2 blocks Next while sexForCalc is missing
    fireEvent.click(screen.getByTestId('onboarding-next-btn'));
    expect(screen.getByTestId('sex-required-error')).toBeVisible();
    expect(screen.queryByTestId('onboarding-step-3')).toBeNull();

    // Selecting sexForCalc clears the error and allows proceeding to Step 3
    fireEvent.click(screen.getByTestId('sex-option-m'));
    expect(screen.getByTestId('sex-required-error')).not.toBeVisible();
    expect(screen.getByTestId('summary-bmi-value').textContent).toMatch(
      /26[.,]1/,
    );
    expect(screen.getByTestId('summary-kcal-line')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('onboarding-next-btn'));
    expect(await screen.findByTestId('onboarding-step-3')).toBeInTheDocument();

    // Target floor note for 175 cm (ceil(18.5 * 1.75^2 / 0.5) * 0.5 = 57.0 kg)
    expect(screen.getByTestId('target-floor-note').textContent).toMatch(
      /57[.,]0/,
    );

    // Trying to set target below floor clamps up to 57.0
    setStepperValue('tweight', '45');
    expect(
      (screen.getByTestId('tweight-input') as HTMLInputElement).value,
    ).toMatch(/^57[.,]0$/);
    expect(screen.getByTestId('tweight-msg')).not.toBeEmptyDOMElement();

    // Proceed to Step 4 (preferences)
    fireEvent.click(screen.getByTestId('onboarding-next-btn'));
    expect(await screen.findByTestId('onboarding-step-4')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('onboarding-pref-cilantro'));
    fireEvent.click(screen.getByTestId('onboarding-finish-btn'));

    // Lands on Today (#/heute) with TabBar visible again and sanitized greeting
    expect(await screen.findByTestId('today-page')).toBeInTheDocument();
    expect(screen.getByTestId('today-heading')).toHaveTextContent(
      'Heute, AlexTest',
    );
    expect(
      screen.getByRole('navigation', { name: 'Hauptnavigation' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('tab-heute')).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await storage.journal.listWeights()).toEqual([
      { date: todayIso(), kg: 80 },
    ]);

    // Navigating to Profile shows sanitized name banner and hides setup CTA
    fireEvent.click(screen.getByTestId('tab-profil'));
    expect(
      await screen.findByRole('heading', { name: 'Profil' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('profil-name-banner')).toHaveTextContent(
      'AlexTest',
    );
    expect(screen.queryByTestId('profil-setup-btn')).toBeNull();

    // Verify stored profile is complete and sanitized (I2)
    const saved = await storage.profile.get();
    expect(saved).not.toBeNull();
    expect(saved?.onboardingComplete).toBe(true);
    expect(saved?.name).toBe('AlexTest');
    expect(saved?.sexForCalc).toBe('m');
    expect(saved?.birthDate).toBe('1990-05-15');
    expect(saved?.excludedPreferences).toEqual(['cilantro']);

    // ADR-004: plan-transfer export must NEVER include health/profile data
    const transfer = await exportPlanTransferBundle(storage);
    const serialized = JSON.stringify(transfer);
    expect(serialized).not.toContain('AlexTest');
    expect(serialized).not.toContain('1990-05-15');
    expect(serialized).not.toContain('sexForCalc');
    expect(serialized).not.toContain('currentWeightKg');
  });

  it('blocks lose at BMI < 18.5 (switches to keep, disables lose card, never shows lose wording on gain) and shows doctor hints for minor, BMI >= 35, pregnancy, and ED risk without blocking lose', async () => {
    const storage = createMemoryStorage();
    window.location.hash = '#/onboarding';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('onboarding-step-1')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('goal-option-lose'));
    fireEvent.click(screen.getByTestId('onboarding-next-btn'));
    expect(await screen.findByTestId('onboarding-step-2')).toBeInTheDocument();

    // Enter underweight body metrics: 180 cm / 54 kg (BMI 16.7 < 17)
    setStepperValue('height', '180');
    setStepperValue('weight', '54');

    // Protection banner appears and lose was switched to keep
    expect(await screen.findByTestId('goal-protection-banner')).toBeVisible();

    // Navigate back to Step 1: lose card is disabled (aria-disabled="true")
    fireEvent.click(screen.getByTestId('onboarding-back-btn'));
    expect(await screen.findByTestId('onboarding-step-1')).toBeInTheDocument();
    const loseCard = screen.getByTestId('goal-option-lose');
    expect(loseCard).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(loseCard);
    expect(screen.getByTestId('goal-option-keep')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Switch to gain at low BMI -> banner uses gain copy with ZERO Abnehmen/Defizit wording
    fireEvent.click(screen.getByTestId('goal-option-gain'));
    fireEvent.click(screen.getByTestId('onboarding-next-btn'));
    const gainBanner = await screen.findByTestId('goal-protection-banner');
    expect(gainBanner.textContent).not.toMatch(/abnehmen|defizit/i);

    // Raise weight to BMI >= 35 (180 cm / 115 kg -> BMI 35.5) and enter under-16 DOB (15 years old)
    const today = new Date();
    const minorYear = String(today.getFullYear() - 15);
    setStepperValue('weight', '115');
    setDob('15', '1', minorYear);

    expect(await screen.findByTestId('doctor-hint-bmi-high')).toBeVisible();
    expect(screen.getByTestId('doctor-hint-minor')).toBeVisible();
    expect(screen.getByTestId('dob-status')).toBeVisible();

    // Enable pregnancy and eating-disorder-risk self-report flags
    fireEvent.click(screen.getByTestId('selfreport-pregnancy'));
    fireEvent.click(screen.getByTestId('selfreport-ed-risk'));
    expect(screen.getByTestId('doctor-hint-pregnancy')).toBeVisible();
    expect(screen.getByTestId('doctor-hint-ed-risk')).toBeVisible();

    // Owner decision #74: pregnancy & ED-risk NEVER disable lose
    fireEvent.click(screen.getByTestId('onboarding-back-btn'));
    expect(await screen.findByTestId('onboarding-step-1')).toBeInTheDocument();
    const loseCardAfterSelfReport = screen.getByTestId('goal-option-lose');
    expect(loseCardAfterSelfReport).not.toHaveAttribute('aria-disabled');
    fireEvent.click(loseCardAfterSelfReport);
    expect(loseCardAfterSelfReport).toHaveAttribute('aria-pressed', 'true');
  });

  it('enforces below-kcalSafe warning, keeps safe kcal until confirmed, and clears confirmation when customKcal changes (L1)', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set({
      id: 'primary',
      name: 'User',
      birthDate: '1988-03-10',
      sexForCalc: 'm',
      heightCm: 180,
      currentWeightKg: 85,
      targetWeightKg: 75,
      goal: 'lose',
      pace: 'sustainable',
      proteinTargetG: 110,
      onboardingComplete: true,
    });

    window.location.hash = '#/profil/ziel';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    expect(await screen.findByTestId('pace-mode-group')).toBeInTheDocument();

    // Switch to custom kcal and pick the neutral 1'200 kcal example preset (below male kcalSafe ~1'850)
    fireEvent.click(screen.getByTestId('pace-mode-custom_kcal'));
    fireEvent.click(screen.getByTestId('kcal-preset-med-1200'));

    expect(await screen.findByTestId('low-kcal-warning')).toBeVisible();
    expect(screen.getByTestId('low-kcal-pending-note')).toBeVisible();

    // Before confirmation, effective kcal stays at kcalSafe (not 1'200)
    const pendingKcalText =
      screen.getByTestId('pace-effective-kcal').textContent ?? '';
    expect(pendingKcalText).not.toContain("1'200");
    expect(pendingKcalText).not.toContain('1200');

    // Toggle confirmation checkbox -> effective kcal switches to 1'200
    const confirmBox = screen.getByTestId('low-kcal-confirm-checkbox');
    fireEvent.click(confirmBox);
    expect(confirmBox).toBeChecked();
    expect(screen.queryByTestId('low-kcal-pending-note')).toBeNull();
    expect(screen.getByTestId('pace-effective-kcal').textContent).toMatch(
      /1.?200/,
    );

    // L1: changing customKcal clears the confirmation checkbox immediately
    setStepperValue('custom-kcal', '1150');
    expect(screen.getByTestId('low-kcal-confirm-checkbox')).not.toBeChecked();
    expect(screen.getByTestId('low-kcal-pending-note')).toBeVisible();

    // Adjust protein target and save
    setStepperValue('protein', '130');
    fireEvent.click(screen.getByTestId('goal-pace-save-btn'));

    await waitFor(async () => {
      const updated = await storage.profile.get();
      expect(updated?.proteinTargetG).toBe(130);
      expect(updated?.customKcal).toBe(1150);
      expect(updated?.customKcalConfirmedAt).toBeUndefined();
      expect(updated?.customKcalConfirmedAtKcal).toBeUndefined();
    });
  });

  it('supports Profile sub-editors (#/profil/daten, #/profil/vorlieben -> recipe default filter), legal disclaimer, and Switzerland help contacts', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set({
      id: 'primary',
      name: 'Sam',
      birthDate: '1992-08-20',
      sexForCalc: 'f',
      heightCm: 165,
      currentWeightKg: 62,
      targetWeightKg: 62,
      goal: 'keep',
      pace: 'sustainable',
      proteinTargetG: 110,
      onboardingComplete: true,
    });

    window.location.hash = '#/profil';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);

    // Open Body Data editor, update weight, and save
    fireEvent.click(await screen.findByTestId('profil-daten-btn'));
    expect(await screen.findByTestId('body-data-save-btn')).toBeInTheDocument();
    setStepperValue('weight', '63.5');
    fireEvent.click(screen.getByTestId('body-data-save-btn'));
    expect(
      await screen.findByRole('heading', { name: 'Profil' }),
    ).toBeInTheDocument();
    expect((await storage.profile.get())?.currentWeightKg).toBe(63.5);
    expect(await storage.journal.listWeights()).toEqual([
      { date: todayIso(), kg: 63.5 },
    ]);

    // Open Preferences editor, select mushrooms (saves immediately), then verify Recipes defaults to mushrooms excluded
    fireEvent.click(screen.getByTestId('profil-vorlieben-btn'));
    fireEvent.click(await screen.findByTestId('profil-pref-mushrooms'));
    await waitFor(async () => {
      expect((await storage.profile.get())?.excludedPreferences).toEqual([
        'mushrooms',
      ]);
    });

    fireEvent.click(screen.getByTestId('tab-rezepte'));
    expect(
      await screen.findByRole('heading', { name: 'Rezepte für dich' }),
    ).toBeInTheDocument();
    const mushroomChip = screen.getByTestId('recipe-filters-chip-tri:mushrooms');
    expect(mushroomChip.querySelector('button')).toHaveAttribute('aria-pressed', 'true');

    // Open Legal disclaimer page
    fireEvent.click(screen.getByTestId('tab-profil'));
    fireEvent.click(await screen.findByTestId('profil-rechtliches-btn'));
    expect(
      await screen.findByTestId('legal-disclaimer-page'),
    ).toBeInTheDocument();

    // Open Help & Support page via Legal CTA: only the 3 drafted Switzerland contacts (143, PEP, AES)
    fireEvent.click(screen.getByTestId('legal-open-help-btn'));
    expect(await screen.findByTestId('help-support-page')).toBeInTheDocument();
    expect(screen.getByTestId('help-support-page')).toHaveTextContent('143');
    expect(screen.getByTestId('help-support-page')).toHaveTextContent('PEP');
    expect(screen.getByTestId('help-support-page')).toHaveTextContent('AES');
  });

  it('StepperCard handles keyboard navigation, Escape revert, invalid input, and DobInputCard respects locale part order and error codes', () => {
    let latest = 70;
    const { rerender } = render(
      <StepperCard
        id="test-w"
        label="Weight"
        unit="kg"
        value={latest}
        min={25}
        max={200}
        step={0.1}
        sliderStep={0.5}
        decimals={1}
        inputMode="decimal"
        formatValue={(v) => v.toFixed(1)}
        decrementLabel="Decrease"
        incrementLabel="Increase"
        invalidMessage="Invalid number"
        formatClampedMessage={(v, lo, hi) => `Clamped to ${v} (${lo}-${hi})`}
        onChange={(next) => {
          latest = next;
        }}
        testIdPrefix="unit-step"
      />,
    );

    const input = screen.getByTestId('unit-step-input');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(latest).toBe(70.1);

    rerender(
      <StepperCard
        id="test-w"
        label="Weight"
        unit="kg"
        value={latest}
        min={25}
        max={200}
        step={0.1}
        sliderStep={0.5}
        decimals={1}
        inputMode="decimal"
        formatValue={(v) => v.toFixed(1)}
        decrementLabel="Decrease"
        incrementLabel="Increase"
        invalidMessage="Invalid number"
        formatClampedMessage={(v, lo, hi) => `Clamped to ${v} (${lo}-${hi})`}
        onChange={(next) => {
          latest = next;
        }}
        testIdPrefix="unit-step"
      />,
    );

    // Invalid input shows error and reverts on blur
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.blur(input);
    expect(screen.getByTestId('unit-step-msg')).toHaveTextContent(
      'Invalid number',
    );
    expect(input).toHaveValue('70.1');

    // Escape reverts unsaved edit
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '99' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue('70.1');

    cleanup();

    // DobInputCard locale ordering: en-US starts with month, ja-JP starts with year
    const { container: usContainer } = render(
      <DobInputCard
        idPrefix="us"
        locale="en-US"
        value={undefined}
        label="Birth date"
        dayLabel="Day"
        monthLabel="Month"
        yearLabel="Year"
        dayPlaceholder="DD"
        yearPlaceholder="YYYY"
        formatAge={(n) => `${n} years`}
        formatError={(code, min, max) => `${code}:${min}-${max}`}
        minorHint="Minor hint"
        onChange={() => undefined}
      />,
    );
    const usIds = Array.from(
      usContainer.querySelectorAll('[data-testid^="dob-"]'),
    )
      .map((el) => el.getAttribute('data-testid'))
      .filter((id) => id === 'dob-day' || id === 'dob-month' || id === 'dob-year');
    expect(usIds[0]).toBe('dob-month');

    // Future date yields dob.err.future
    fireEvent.change(screen.getByTestId('dob-month'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('dob-day'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('dob-year'), {
      target: { value: '2099' },
    });
    expect(screen.getByTestId('dob-status')).toHaveTextContent('dob.err.future');

    // Out-of-range age (< 13) yields dob.err.range
    fireEvent.change(screen.getByTestId('dob-year'), {
      target: { value: String(new Date().getFullYear() - 5) },
    });
    expect(screen.getByTestId('dob-status')).toHaveTextContent(
      'dob.err.range:13-110',
    );
  });
});
