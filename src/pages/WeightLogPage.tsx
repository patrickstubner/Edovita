import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Icon, Screen, StepperCard, Toast } from '../components/index.ts';
import {
  WEIGHT_LOG_MIN_YEAR,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  isValidWeightKg,
  isValidWeightLogDate,
  type Goal,
  type Profile,
} from '../domain/index.ts';
import {
  bmiOf,
  buildWeightChart,
  measurementDateKind,
  remainingToTarget,
  weightBmiBand,
  weightJourneySummary,
  type BmiBandId,
  type WeightChartRangeId,
} from '../health/index.ts';
import { useI18n, useJournal, useProfile, useTodayDate } from '../hooks/index.ts';
import type { UiKey } from '../i18n/index.ts';
import { HealthSafetyNotices } from './HealthSafetyNotices.tsx';
import { WeightTrendChart } from './WeightTrendChart.tsx';

const RANGE_IDS: readonly WeightChartRangeId[] = ['3m', 'all'];

const RANGE_KEYS: Readonly<Record<WeightChartRangeId, UiKey>> = {
  '3m': 'weight.range.3m',
  all: 'weight.range.all',
};

const SUMMARY_KEYS: Readonly<Record<Goal, UiKey>> = {
  lose: 'weight.summary.lose',
  gain: 'weight.summary.gain',
  keep: 'weight.summary.keep',
};

const GOAL_LABEL_KEYS: Readonly<Record<Goal, UiKey>> = {
  lose: 'goal.lose',
  gain: 'goal.gain',
  keep: 'goal.keep',
};

const BMI_BAND_KEYS: Readonly<Record<BmiBandId, UiKey>> = {
  under: 'bmi.under',
  normal: 'bmi.normal',
  over: 'bmi.over',
  ob1: 'bmi.obese1',
  ob2: 'bmi.obese2',
  ob3: 'bmi.obese3',
};

function isoToLocalDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map((part) => Number(part));
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

/**
 * Progress and weight log (`#/gewicht`, issues #82 and #136).
 * Reached from Today and from Profile. The Today tab stays active.
 * One local value per day, stored only in the journal repository.
 */
export function WeightLogPage() {
  const { profile, safety, loading: profileLoading, reload } = useProfile();
  const { entries, loading: journalLoading, error, commitWeightDay } =
    useJournal();
  const { todayDate, todayKey } = useTodayDate();

  if (profileLoading || journalLoading) {
    return <Screen>{null}</Screen>;
  }

  return (
    <WeightLogReady
      profile={profile}
      safety={safety}
      entries={entries}
      todayDate={todayDate}
      todayKey={todayKey}
      storageError={error}
      commitWeightDay={commitWeightDay}
      reloadProfile={reload}
    />
  );
}

interface WeightLogReadyProps {
  readonly profile: Profile;
  readonly safety: ReturnType<typeof useProfile>['safety'];
  readonly entries: readonly { date: string; kg: number }[];
  readonly todayDate: Date;
  readonly todayKey: string;
  readonly storageError: UiKey | null;
  readonly commitWeightDay: (change: {
    readonly date: string;
    readonly kg: number | null;
    readonly today: string;
  }) => Promise<{
    readonly switchedToKeep: boolean;
    readonly restoredLose: boolean;
  } | null>;
  readonly reloadProfile: () => Promise<Profile>;
}

function WeightLogReady({
  profile,
  safety,
  entries,
  todayDate,
  todayKey,
  storageError,
  commitWeightDay,
  reloadProfile,
}: WeightLogReadyProps) {
  const { t, fmtNumber, fmtDate } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const backTo =
    location.state !== null &&
    typeof location.state === 'object' &&
    'from' in location.state &&
    location.state.from === 'profil'
      ? '/profil'
      : '/heute';

  const [date, setDate] = useState<string>(todayKey);
  const [kg, setKg] = useState<number>(() => {
    const todayEntry = entries.find((entry) => entry.date === todayKey);
    return todayEntry ? todayEntry.kg : (profile.currentWeightKg ?? 70);
  });
  const [range, setRange] = useState<WeightChartRangeId>('3m');
  const [formError, setFormError] = useState<string>('');
  const [toast, setToast] = useState<string | null>(null);
  const [restoredNotice, setRestoredNotice] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    if (toast === null) {
      return;
    }
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const existing = entries.find((entry) => entry.date === date);
  const latest = entries.length > 0 ? entries[entries.length - 1] : undefined;
  const displayKg = latest ? latest.kg : profile.currentWeightKg;
  const heightCm = profile.heightCm;

  const geometry = useMemo(
    () =>
      buildWeightChart({
        entries,
        range,
        today: todayKey,
        heightCm,
        targetKg: profile.targetWeightKg,
      }),
    [entries, heightCm, profile.targetWeightKg, range, todayKey],
  );

  const journey = useMemo(
    () => weightJourneySummary(entries, todayKey),
    [entries, todayKey],
  );
  const latestDate = latest?.date ?? null;
  const latestKind = latest
    ? measurementDateKind(latest.date, todayKey, latestDate)
    : null;
  const selectedKind = measurementDateKind(date, todayKey, latestDate);

  const bmi =
    displayKg !== undefined && heightCm !== undefined
      ? bmiOf(displayKg, heightCm)
      : null;
  const bandId =
    displayKg !== undefined && heightCm !== undefined
      ? weightBmiBand(displayKg, heightCm)
      : null;
  const remaining =
    displayKg !== undefined && profile.targetWeightKg !== undefined
      ? remainingToTarget(displayKg, profile.targetWeightKg, profile.goal)
      : null;

  const remembered = profile.goalBeforeLoseBlock === 'lose';
  const showSwitch =
    remembered && safety !== null && safety.loseBlocked === true;

  const formatShortDate = (iso: string) =>
    fmtDate(isoToLocalDate(iso), { day: 'numeric', month: 'short' });

  const handleSave = async () => {
    if (saving) {
      return;
    }
    setFormError('');
    setRestoredNotice(false);
    if (date.trim() === '' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError(t('weight.date.invalid'));
      return;
    }
    if (date > todayKey) {
      setFormError(t('weight.future'));
      return;
    }
    if (!isValidWeightLogDate(date, todayDate)) {
      setFormError(t('weight.date.invalid'));
      return;
    }
    if (!isValidWeightKg(kg, 'keep')) {
      setFormError(
        t('weight.invalid', {
          min: fmtNumber(WEIGHT_MIN_KG, 0),
          max: fmtNumber(WEIGHT_MAX_KG, 0),
        }),
      );
      return;
    }

    setSaving(true);
    try {
      const result = await commitWeightDay({
        date,
        kg,
        today: todayKey,
      });
      if (!result) {
        return;
      }
      await reloadProfile();
      if (result.switchedToKeep) {
        setToast(t('goal.lose.blocked_toast'));
      } else if (result.restoredLose) {
        setRestoredNotice(true);
        setToast(t('weight.goal.restored'));
      } else {
        setToast(t('weight.saved'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (saving || !existing) {
      return;
    }
    setFormError('');
    setRestoredNotice(false);
    setSaving(true);
    try {
      const result = await commitWeightDay({
        date,
        kg: null,
        today: todayKey,
      });
      if (!result) {
        return;
      }
      await reloadProfile();
      if (result.restoredLose) {
        setRestoredNotice(true);
        setToast(t('weight.goal.restored'));
      } else if (result.switchedToKeep) {
        setToast(t('goal.lose.blocked_toast'));
      } else {
        setToast(t('weight.deleted'));
      }
    } finally {
      setSaving(false);
    }
  };

  const selectEntry = (nextDate: string, nextKg: number) => {
    setFormError('');
    setDate(nextDate);
    setKg(nextKg);
  };

  return (
    <Screen
      header={
        <div className="edo-row">
          <button
            type="button"
            className="edo-back-btn"
            aria-label={t('onboarding.back')}
            data-testid="weight-back"
            onClick={() => void navigate(backTo)}
          >
            <Icon name="left" />
          </button>
          <div className="edo-grow">
            <h1 data-testid="weight-heading">{t('progress.title')}</h1>
            <p className="edo-cap">{t('progress.sub')}</p>
            <p className="edo-cap">{t('weight.sub')}</p>
          </div>
        </div>
      }
      actions={
        <button
          type="button"
          className="edo-btn"
          disabled={saving}
          data-testid="weight-save"
          onClick={() => void handleSave()}
        >
          <span>{existing ? t('weight.update') : t('weight.save')}</span>
        </button>
      }
      actionsLabel={t('progress.title')}
    >
      <div className="edo-stack" data-testid="weight-page">
        <h2 className="edo-sr-only">{t('weight.title')}</h2>
        <label className="edo-card edo-fld" htmlFor="weight-log-date">
          <span className="edo-flab">{t('weight.date')}</span>
          <span className="edo-cap" data-testid="weight-date-label">
            {selectedKind === 'today'
              ? t('progress.date.today')
              : selectedKind === 'latest'
                ? t('progress.latest_measurement')
                : formatShortDate(date)}
          </span>
          <input
            id="weight-log-date"
            className="edo-date-input"
            type="date"
            min={`${WEIGHT_LOG_MIN_YEAR}-01-01`}
            max={todayKey}
            value={date}
            data-testid="weight-date"
            onChange={(event) => {
              const nextDate = event.target.value;
              setFormError('');
              setDate(nextDate);
              const match = entries.find((entry) => entry.date === nextDate);
              setKg(match ? match.kg : (profile.currentWeightKg ?? 70));
            }}
          />
        </label>

        <StepperCard
          id="weight-log-kg"
          label={t('form.weight')}
          unit={t('unit.kg')}
          value={kg}
          min={WEIGHT_MIN_KG}
          max={WEIGHT_MAX_KG}
          step={0.1}
          sliderStep={0.5}
          decimals={1}
          inputMode="decimal"
          holdMode="weight"
          formatValue={(value) => fmtNumber(value, 1)}
          decrementLabel={t('step.dec', {
            label: t('form.weight'),
            step: `${fmtNumber(0.1, 1)} ${t('unit.kg')}`,
          })}
          incrementLabel={t('step.inc', {
            label: t('form.weight'),
            step: `${fmtNumber(0.1, 1)} ${t('unit.kg')}`,
          })}
          invalidMessage={t('step.invalid')}
          formatClampedMessage={(value, minStr, maxStr) =>
            t('step.clamped', {
              v: value,
              unit: t('unit.kg'),
              min: minStr,
              max: maxStr,
            })
          }
          onChange={setKg}
          testIdPrefix="weight-log"
        />

        {existing ? (
          <button
            type="button"
            className="edo-btn edo-btn-secondary"
            disabled={saving}
            data-testid="weight-delete"
            onClick={() => void handleDelete()}
          >
            <Icon name="trash" size="sm" />
            <span>{t('weight.delete')}</span>
          </button>
        ) : null}

        <p
          className="edo-cap edo-fldmsg edo-fldmsg-error"
          role="status"
          aria-live="polite"
          hidden={formError === '' && storageError === null}
          data-testid="weight-form-error"
        >
          {formError !== ''
            ? formError
              : storageError
                ? t(storageError)
                : ''}
        </p>

        <section
          className="edo-card edo-stack"
          aria-label={t('progress.title')}
          data-testid="weight-summary"
        >
          {latest && latestKind ? (
            <p className="edo-cap" data-testid="weight-latest-label">
              {latestKind === 'today'
                ? t('progress.date.today')
                : t('progress.latest_measurement')}
              {' · '}
              {formatShortDate(latest.date)}
              {' · '}
              {fmtNumber(latest.kg, 1)} {t('unit.kg')}
            </p>
          ) : null}
          <p className="edo-cap" data-testid="weight-current-goal">
            {t(SUMMARY_KEYS[profile.goal])}
            {' · '}
            {t(GOAL_LABEL_KEYS[profile.goal])}
          </p>
          {bmi !== null && bandId ? (
            <div className="edo-row edo-row-between">
              <div>
                <p className="edo-cap">{t('sum.bmi')}</p>
                <div className="edo-big-n" data-testid="weight-summary-bmi">
                  {fmtNumber(bmi, 1)}
                </div>
              </div>
              <span className="edo-chip" data-testid="weight-summary-band">
                {t(BMI_BAND_KEYS[bandId])}
              </span>
            </div>
          ) : null}
          {remaining ? (
            <p data-testid="weight-summary-remain">
              {remaining.kind === 'at'
                ? t('weight.remain.at')
                : remaining.kind === 'up'
                  ? t('weight.remain.up', { kg: fmtNumber(remaining.kg, 1) })
                  : remaining.kind === 'down'
                    ? t('weight.remain.down', {
                        kg: fmtNumber(remaining.kg, 1),
                      })
                    : t('weight.remain.keep', {
                        kg: fmtNumber(remaining.kg, 1),
                      })}
            </p>
          ) : null}
          {journey ? (
            <p data-testid="weight-summary-delta">
              {journey.deltaKg < -0.05
                ? t('weight.delta.down', {
                    kg: fmtNumber(Math.abs(journey.deltaKg), 1),
                    date: formatShortDate(journey.startDate),
                  })
                : journey.deltaKg > 0.05
                  ? t('weight.delta.up', {
                      kg: fmtNumber(journey.deltaKg, 1),
                      date: formatShortDate(journey.startDate),
                    })
                  : t('weight.delta.flat', {
                      date: formatShortDate(journey.startDate),
                    })}
            </p>
          ) : null}
          <p className="edo-cap">{t('sum.pal_note')}</p>
        </section>

        {showSwitch ? (
          <p className="edo-cap" role="status" data-testid="weight-goal-switch">
            {t('weight.goal.switched')}
          </p>
        ) : null}
        {restoredNotice ? (
          <p className="edo-cap" role="status" data-testid="weight-goal-restored">
            {t('weight.goal.restored')}
          </p>
        ) : null}

        <HealthSafetyNotices
          goal={profile.goal}
          safety={safety}
          wasLoseBlocked={remembered}
          onOpenHelp={() => void navigate('/profil/hilfe')}
        />

        <div
          className="edo-segmented"
          role="group"
          aria-label={t('weight.range')}
          data-testid="weight-range"
        >
          {RANGE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="edo-seg-btn"
              aria-pressed={range === id}
              data-testid={`weight-range-${id}`}
              onClick={() => setRange(id)}
            >
              {t(RANGE_KEYS[id])}
            </button>
          ))}
        </div>

        {geometry ? (
          <section className="edo-card edo-stack" data-testid="weight-chart-card">
            <WeightTrendChart
              geometry={geometry}
              ariaLabel={t('weight.chart.aria', {
                from: formatShortDate(geometry.fromDate),
                to: formatShortDate(geometry.toDate),
                kg: fmtNumber(geometry.points[geometry.points.length - 1]!.kg, 1),
              })}
              unitLabel={t('unit.kg')}
              targetLabel={
                geometry.target
                  ? t('weight.target', {
                      kg: fmtNumber(geometry.target.kg, 1),
                    })
                  : null
              }
              startLabel={t('progress.chart.start', {
                kg: fmtNumber(geometry.points[0]!.kg, 1),
              })}
              nowLabel={t('progress.chart.now', {
                kg: fmtNumber(
                  geometry.points[geometry.points.length - 1]!.kg,
                  1,
                ),
              })}
              formatKg={(value) => fmtNumber(value, value % 1 === 0 ? 0 : 1)}
              formatBmi={(value) => fmtNumber(value, value % 1 === 0 ? 0 : 1)}
              formatDate={formatShortDate}
            />
            {geometry.bands.length > 0 ? (
              <div>
                <p className="edo-cap">{t('weight.bands')}</p>
                <ul className="edo-chart-legend">
                  {(
                    [
                      'under',
                      'normal',
                      'over',
                      'ob1',
                      'ob2',
                      'ob3',
                    ] as const
                  ).map((id) => (
                    <li
                      key={id}
                      className={id === bandId ? 'is-current' : undefined}
                    >
                      <i className={`edo-chart-swatch edo-chart-band-${id}`} />
                      <span>
                        {t(BMI_BAND_KEYS[id])}
                        {id === bandId ? ` (${t('weight.legend.current')})` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ) : (
          <p className="edo-sub" data-testid="weight-log-empty">
            {t('weight.empty')}
          </p>
        )}

        <table className="edo-weight-table" data-testid="weight-journal-table">
          <caption>{t('weight.table.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('weight.table.date')}</th>
              <th scope="col">{t('weight.table.kg')}</th>
              <th scope="col">
                <span className="edo-sr-only">{t('weight.edit')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={3}>{t('weight.empty')}</td>
              </tr>
            ) : (
              entries.map((point) => (
                <tr
                  key={point.date}
                  data-testid={`weight-journal-row-${point.date}`}
                >
                  <td>{formatShortDate(point.date)}</td>
                  <td>{fmtNumber(point.kg, 1)}</td>
                  <td>
                    <button
                      type="button"
                      className="edo-text-btn"
                      aria-label={t('weight.edit.day', {
                        date: formatShortDate(point.date),
                      })}
                      data-testid={`weight-row-edit-${point.date}`}
                      onClick={() => selectEntry(point.date, point.kg)}
                    >
                      {t('weight.edit')}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <p className="edo-cap edo-row">
          <Icon name="lock" size="sm" />
          <span>{t('profil.privacy_note')}</span>
        </p>
      </div>
      <Toast message={toast} />
    </Screen>
  );
}
