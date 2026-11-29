import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../app/App.tsx';
import { todayIso, type Profile } from '../domain/index.ts';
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
    name: 'Log',
    birthDate: '1990-05-15',
    sexForCalc: 'm',
    heightCm: 175,
    currentWeightKg: 78,
    targetWeightKg: 72,
    goal: 'lose',
    pace: 'sustainable',
    proteinTargetG: 110,
    onboardingComplete: true,
    ...overrides,
  };
}

async function renderWeightLog(
  storage: ReturnType<typeof createMemoryStorage>,
) {
  window.location.hash = '#/gewicht';
  render(<App navigatorLanguages={['de-CH']} storage={storage} />);
  expect(await screen.findByTestId('weight-page')).toBeInTheDocument();
}

async function commitWeight(raw: string) {
  const input = screen.getByTestId('weight-log-input');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: raw } });
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.click(screen.getByTestId('weight-save'));
}

describe('E17f weight log and trend chart', () => {
  it('saves one point per day, draws it, rejects invalid input, switches lose when blocked, and keeps the weight out of plan transfer', async () => {
    const storage = createMemoryStorage();
    const today = todayIso();
    await storage.profile.set(makeProfile());

    window.location.hash = '#/gewicht';
    const view = render(
      <App navigatorLanguages={['de-CH']} storage={storage} />,
    );
    expect(await screen.findByTestId('weight-log-empty')).toBeInTheDocument();

    await commitWeight('77.4');
    expect(
      await screen.findByTestId(`weight-journal-row-${today}`),
    ).toHaveTextContent('77');
    expect(screen.getByTestId(`weight-chart-point-${today}`)).toBeInTheDocument();
    expect(screen.queryByTestId('weight-goal-switch')).toBeNull();

    const stored = await storage.journal.listWeights();
    expect(stored).toEqual([{ date: today, kg: 77.4 }]);

    view.unmount();
    cleanup();
    await renderWeightLog(storage);
    expect(
      screen.getByTestId(`weight-chart-point-${today}`),
    ).toBeInTheDocument();
    expect(screen.getByTestId(`weight-journal-row-${today}`)).toHaveTextContent(
      '77',
    );

    const input = screen.getByTestId('weight-log-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('weight-log-msg').textContent ?? '').not.toBe('');
    expect(await storage.journal.listWeights()).toEqual([
      { date: today, kg: 77.4 },
    ]);

    fireEvent.change(screen.getByTestId('weight-date'), {
      target: { value: '2099-01-01' },
    });
    fireEvent.click(screen.getByTestId('weight-save'));
    expect(screen.getByTestId('weight-form-error').textContent ?? '').toMatch(
      /nicht gespeichert/i,
    );
    expect(await storage.journal.listWeights()).toEqual([
      { date: today, kg: 77.4 },
    ]);

    fireEvent.change(screen.getByTestId('weight-date'), {
      target: { value: today },
    });
    await commitWeight('77.0');
    await waitFor(async () => {
      expect(await storage.journal.listWeights()).toEqual([
        { date: today, kg: 77 },
      ]);
    });
    expect(screen.getAllByTestId(`weight-journal-row-${today}`)).toHaveLength(1);

    await commitWeight('50');
    expect(await screen.findByTestId('weight-goal-switch')).toBeInTheDocument();
    await waitFor(async () => {
      const profile = await storage.profile.getStored();
      expect(profile?.goal).toBe('keep');
      expect(profile?.goalBeforeLoseBlock).toBe('lose');
      expect(profile?.currentWeightKg).toBe(50);
    });
    expect(screen.getByTestId('weight-current-goal')).toHaveTextContent(
      'Gewicht halten',
    );

    await commitWeight('78');
    await waitFor(async () => {
      const profile = await storage.profile.getStored();
      expect(profile?.goal).toBe('lose');
      expect(profile?.goalBeforeLoseBlock).toBeUndefined();
    });
    expect(screen.queryByTestId('weight-goal-switch')).toBeNull();

    const transfer = await exportPlanTransferBundle(storage);
    const serialized = JSON.stringify(transfer);
    expect(serialized).not.toContain('weightLog');
    expect(serialized).not.toContain('currentWeightKg');
    expect(serialized).not.toContain('goalBeforeLoseBlock');
    expect(serialized).not.toContain('77');
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) ?? '';
      const value = window.localStorage.getItem(key) ?? '';
      expect(value).not.toContain('77.4');
      expect(key.startsWith('edovita.') ? value : '').not.toContain('"kg"');
    }

    fireEvent.click(screen.getByTestId('tab-profil'));
    fireEvent.click(await screen.findByTestId('profil-datenschutz-btn'));
    fireEvent.click(await screen.findByTestId('data-wipe-open'));
    expect(screen.getByTestId('data-wipe-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('data-wipe-apply'));
    await waitFor(async () => {
      expect(await storage.journal.listWeights()).toEqual([]);
      expect(await storage.profile.getStored()).toBeNull();
    });
  });

  it('does not block lose for pregnancy or ED-risk and still shows the doctor hint', async () => {
    const storage = createMemoryStorage();
    await storage.profile.set(
      makeProfile({
        goal: 'lose',
        currentWeightKg: 78,
        pregnancySelfReport: true,
        eatingDisorderRiskSelfReport: true,
      }),
    );
    window.location.hash = '#/gewicht';
    render(<App navigatorLanguages={['de-CH']} storage={storage} />);
    expect(await screen.findByTestId('weight-page')).toBeInTheDocument();
    expect(screen.getByTestId('doctor-hint-pregnancy')).toBeInTheDocument();
    expect(screen.getByTestId('doctor-hint-ed-risk')).toBeInTheDocument();
    expect(screen.queryByTestId('weight-goal-switch')).toBeNull();

    await commitWeight('77.2');
    await waitFor(async () => {
      const profile = await storage.profile.getStored();
      expect(profile?.goal).toBe('lose');
      expect(profile?.goalBeforeLoseBlock).toBeUndefined();
    });
    expect(screen.queryByTestId('weight-goal-switch')).toBeNull();
    expect(screen.getByTestId('weight-current-goal')).toHaveTextContent(
      'Abnehmen',
    );
  });
});
