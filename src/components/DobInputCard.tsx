import { useMemo, useState } from 'react';
import {
  AGE_MAX,
  AGE_MIN,
  checkBirthDate,
  type DobErrorCode,
} from '../domain/index.ts';

type DobPart = 'day' | 'month' | 'year';

export interface DobInputCardProps {
  readonly idPrefix: string;
  readonly locale: string;
  readonly value: string | undefined;
  readonly label: string;
  readonly dayLabel: string;
  readonly monthLabel: string;
  readonly yearLabel: string;
  readonly dayPlaceholder: string;
  readonly yearPlaceholder: string;
  readonly formatAge: (age: number) => string;
  readonly formatError: (code: DobErrorCode, min: number, max: number) => string;
  readonly minorHint: string;
  readonly onChange: (nextIso: string | undefined) => void;
}

function getDobFieldOrder(locale: string): readonly DobPart[] {
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
      .formatToParts(new Date(2000, 10, 22))
      .map((part) => part.type)
      .filter(
        (type): type is DobPart =>
          type === 'day' || type === 'month' || type === 'year',
      );
    if (
      parts.length === 3 &&
      parts.includes('day') &&
      parts.includes('month') &&
      parts.includes('year')
    ) {
      return parts;
    }
  } catch {
    // Fallback to day-month-year
  }
  return ['day', 'month', 'year'];
}

function getMonthNames(locale: string): readonly string[] {
  const names: string[] = [];
  for (let m = 0; m < 12; m += 1) {
    try {
      names.push(
        new Intl.DateTimeFormat(locale, { month: 'long' }).format(
          new Date(2000, m, 15),
        ),
      );
    } catch {
      names.push(String(m + 1));
    }
  }
  return names;
}

function splitIso(iso: string | undefined): {
  day: string;
  month: string;
  year: string;
} {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return { day: '', month: '', year: '' };
  }
  const [y, m, d] = iso.split('-');
  return {
    year: y ?? '',
    month: m ? String(Number.parseInt(m, 10)) : '',
    day: d ? String(Number.parseInt(d, 10)) : '',
  };
}

/**
 * Date-of-birth input card in locale-native part order (Day/Month/Year via Intl.DateTimeFormat).
 * Age is always derived via `checkBirthDate` and never stored standalone.
 */
export function DobInputCard({
  idPrefix,
  locale,
  value,
  label,
  dayLabel,
  monthLabel,
  yearLabel,
  dayPlaceholder,
  yearPlaceholder,
  formatAge,
  formatError,
  minorHint,
  onChange,
}: DobInputCardProps) {
  const [parts, setParts] = useState<{ day: string; month: string; year: string }>(
    () => splitIso(value),
  );
  const [touchedFinal, setTouchedFinal] = useState<boolean>(false);

  const order = useMemo(() => getDobFieldOrder(locale), [locale]);
  const months = useMemo(() => getMonthNames(locale), [locale]);

  const evaluation = useMemo(() => {
    const complete =
      parts.day.trim() !== '' &&
      parts.month.trim() !== '' &&
      /^\d{4}$/.test(parts.year.trim());
    if (!complete) {
      const anyFilled =
        parts.day.trim() !== '' ||
        parts.month.trim() !== '' ||
        parts.year.trim() !== '';
      return {
        valid: false as const,
        errorText:
          touchedFinal && anyFilled
            ? formatError('dob.err.invalid', AGE_MIN, AGE_MAX)
            : '',
        age: null as number | null,
        isMinor: false,
      };
    }

    const parsedDay = Number.parseInt(parts.day.trim(), 10);
    const parsedMonth = Number.parseInt(parts.month.trim(), 10);
    const parsedYear = Number.parseInt(parts.year.trim(), 10);
    const res = checkBirthDate({
      day: parsedDay,
      month: parsedMonth,
      year: parsedYear,
    });
    if (!res.ok) {
      return {
        valid: false as const,
        errorText: formatError(res.error, AGE_MIN, AGE_MAX),
        age: null as number | null,
        isMinor: false,
      };
    }
    return {
      valid: true as const,
      iso: res.iso,
      age: res.age,
      isMinor: res.isMinorHint,
      errorText: '',
    };
  }, [formatError, parts, touchedFinal]);

  const updatePart = (part: DobPart, rawValue: string, isFinal: boolean) => {
    const cleaned =
      part === 'month' ? rawValue : rawValue.replace(/[^\d]/g, '');
    const next = { ...parts, [part]: cleaned };
    setParts(next);
    if (isFinal) {
      setTouchedFinal(true);
    }

    const complete =
      next.day.trim() !== '' &&
      next.month.trim() !== '' &&
      /^\d{4}$/.test(next.year.trim());
    if (!complete) {
      onChange(undefined);
      return;
    }
    const res = checkBirthDate({
      day: Number.parseInt(next.day.trim(), 10),
      month: Number.parseInt(next.month.trim(), 10),
      year: Number.parseInt(next.year.trim(), 10),
    });
    onChange(res.ok ? res.iso : undefined);
  };

  const labelId = `${idPrefix}-dob-label`;
  const msgId = `${idPrefix}-dob-msg`;
  const hasError = evaluation.errorText !== '';
  const statusText = hasError
    ? evaluation.errorText
    : evaluation.isMinor
      ? minorHint
      : '';

  return (
    <div
      className="edo-card edo-fld"
      role="group"
      aria-labelledby={labelId}
      data-testid="dob-card"
    >
      <div className="edo-row edo-row-between">
        <b id={labelId} className="edo-flab">
          {label}
        </b>
        <output
          className="edo-cap"
          aria-live="polite"
          data-testid="dob-age-output"
        >
          {evaluation.age !== null ? formatAge(evaluation.age) : ''}
        </output>
      </div>

      <div className="edo-dob-row">
        {order.map((part) => {
          if (part === 'month') {
            return (
              <label key="month" className="edo-dob-field edo-dob-month">
                <span className="edo-cap">{monthLabel}</span>
                <select
                  className="edo-inp"
                  value={parts.month}
                  autoComplete="bday-month"
                  aria-describedby={msgId}
                  aria-invalid={hasError ? 'true' : undefined}
                  data-testid="dob-month"
                  onChange={(e) => updatePart('month', e.target.value, true)}
                >
                  <option value="">–</option>
                  {months.map((name, idx) => (
                    <option key={name} value={String(idx + 1)}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            );
          }
          const isYear = part === 'year';
          return (
            <label
              key={part}
              className={
                isYear ? 'edo-dob-field edo-dob-year' : 'edo-dob-field edo-dob-day'
              }
            >
              <span className="edo-cap">{isYear ? yearLabel : dayLabel}</span>
              <input
                type="text"
                className="edo-inp"
                inputMode="numeric"
                maxLength={isYear ? 4 : 2}
                autoComplete={isYear ? 'bday-year' : 'bday-day'}
                placeholder={isYear ? yearPlaceholder : dayPlaceholder}
                value={isYear ? parts.year : parts.day}
                aria-describedby={msgId}
                aria-invalid={hasError ? 'true' : undefined}
                data-testid={isYear ? 'dob-year' : 'dob-day'}
                onChange={(e) => updatePart(part, e.target.value, false)}
                onBlur={(e) => updatePart(part, e.target.value, true)}
              />
            </label>
          );
        })}
      </div>

      <p
        id={msgId}
        className={
          hasError
            ? 'edo-cap edo-fldmsg edo-fldmsg-error'
            : 'edo-cap edo-fldmsg'
        }
        role="status"
        aria-live="polite"
        hidden={statusText === ''}
        data-testid="dob-status"
      >
        {statusText}
      </p>
    </div>
  );
}
