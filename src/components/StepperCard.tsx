import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';

export interface StepperCardProps {
  readonly id: string;
  readonly label: string;
  readonly unit: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly sliderStep: number;
  readonly decimals?: 0 | 1 | 2;
  readonly inputMode?: 'numeric' | 'decimal';
  readonly wideInput?: boolean;
  readonly holdMode?: 'default' | 'weight' | 'kcal';
  readonly formatValue: (value: number) => string;
  readonly decrementLabel: string;
  readonly incrementLabel: string;
  readonly invalidMessage: string;
  readonly formatClampedMessage: (
    clamped: string,
    minStr: string,
    maxStr: string,
  ) => string;
  readonly onChange: (nextValue: number) => void;
  readonly children?: ReactNode;
  readonly testIdPrefix?: string;
}

function roundToStep(value: number, step: number, decimals: number): number {
  const snapped = Math.round(value / step) * step;
  const factor = Math.pow(10, decimals);
  return Math.round(snapped * factor) / factor;
}

function parseNumericInput(raw: string, decimals: number): number {
  const cleaned = raw.replace(/[\s'\u2019\u00a0\u202f]/g, '');
  if (decimals === 0) {
    const digitsOnly = cleaned.replace(/[.,]/g, '');
    if (!/^\d{1,5}$/.test(digitsOnly)) {
      return Number.NaN;
    }
    return Number.parseInt(digitsOnly, 10);
  }
  const normalized = cleaned.replace(',', '.');
  if (
    normalized === '' ||
    normalized === '.' ||
    !/^\d{0,4}(\.\d{0,2})?$/.test(normalized)
  ) {
    return Number.NaN;
  }
  return Number.parseFloat(normalized);
}

/**
 * Prototype-style numeric input card with:
 * - Minus / plus 48x48 px buttons with hold-to-repeat acceleration
 * - Tappable direct numeric input (select-all on focus, Enter/blur commit, Escape revert, arrow keys)
 * - Range slider for touch/mouse dragging
 * - Polite `aria-live` feedback when input is invalid or clamped to safe bounds
 */
export function StepperCard({
  id,
  label,
  unit,
  value,
  min,
  max,
  step,
  sliderStep,
  decimals = 0,
  inputMode = 'numeric',
  wideInput = false,
  holdMode = 'default',
  formatValue,
  decrementLabel,
  incrementLabel,
  invalidMessage,
  formatClampedMessage,
  onChange,
  children,
  testIdPrefix,
}: StepperCardProps) {
  const [draft, setDraft] = useState<string>(() => formatValue(value));
  const [focused, setFocused] = useState<boolean>(false);
  const [message, setMessage] = useState<string>('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const freshFocusRef = useRef<boolean>(false);
  const latestValueRef = useRef<number>(value);
  const holdRef = useRef<{
    dir: -1 | 1;
    startedAt: number;
    timer: ReturnType<typeof setTimeout> | null;
  } | null>(null);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  const displayedDraft = focused ? draft : formatValue(value);

  const stopHold = useCallback(() => {
    if (holdRef.current) {
      if (holdRef.current.timer !== null) {
        clearTimeout(holdRef.current.timer);
      }
      holdRef.current = null;
    }
  }, []);

  useEffect(() => {
    const handleVisibility = () => stopHold();
    window.addEventListener('blur', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      stopHold();
      window.removeEventListener('blur', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [stopHold]);

  const applyValue = useCallback(
    (candidate: number, announceClamp: boolean): boolean => {
      const clampedRaw = Math.min(max, Math.max(min, candidate));
      const next = roundToStep(clampedRaw, step, decimals);
      const bounded = Math.min(max, Math.max(min, next));
      const roundedCandidate = roundToStep(candidate, step, decimals);
      const wasClamped = roundedCandidate !== bounded;

      latestValueRef.current = bounded;
      if (wasClamped && announceClamp) {
        setMessage(
          formatClampedMessage(
            formatValue(bounded),
            formatValue(min),
            formatValue(max),
          ),
        );
      } else {
        setMessage('');
      }
      if (bounded !== value) {
        onChange(bounded);
      }
      return !wasClamped;
    },
    [decimals, formatClampedMessage, formatValue, max, min, onChange, step, value],
  );

  const stepBy = useCallback(
    (dir: -1 | 1, multiplier = 1): boolean => {
      return applyValue(latestValueRef.current + dir * step * multiplier, true);
    },
    [applyValue, step],
  );

  const startHoldTimer = useCallback(() => {
    const tick = () => {
      const active = holdRef.current;
      if (!active) return;
      const elapsed = Date.now() - active.startedAt;
      let multiplier = 1;
      let waitMs = 110;
      if (elapsed > 1500) {
        waitMs = 60;
        multiplier = holdMode === 'weight' ? 5 : 1;
      }
      if (elapsed > 3000) {
        waitMs = 50;
        multiplier =
          holdMode === 'weight' ? 10 : holdMode === 'kcal' ? 4 : 2;
      }
      const ok = stepBy(active.dir, multiplier);
      if (!ok) {
        stopHold();
        return;
      }
      active.timer = setTimeout(tick, waitMs);
    };
    return setTimeout(tick, 400);
  }, [holdMode, stepBy, stopHold]);

  const handleStepPointerDown = (
    dir: -1 | 1,
    event: PointerEvent<HTMLButtonElement>,
  ) => {
    if (event.button > 0) return;
    event.preventDefault();
    stopHold();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore environments without pointer capture (e.g. jsdom)
    }
    stepBy(dir, 1);
    holdRef.current = {
      dir,
      startedAt: Date.now(),
      timer: startHoldTimer(),
    };
  };

  const handleStepClick = (
    dir: -1 | 1,
    event: React.MouseEvent<HTMLButtonElement>,
  ) => {
    // Keyboard activation (Enter / Space) fires click with detail === 0
    if (event.detail === 0) {
      stepBy(dir, 1);
    }
  };

  const commitDraft = useCallback(
    (rawText: string) => {
      const parsed = parseNumericInput(rawText, decimals);
      if (!Number.isFinite(parsed)) {
        setMessage(invalidMessage);
        setDraft(formatValue(latestValueRef.current));
        return;
      }
      applyValue(parsed, true);
      setDraft(formatValue(latestValueRef.current));
    },
    [applyValue, decimals, formatValue, invalidMessage],
  );

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitDraft(draft);
      event.currentTarget.select();
    } else if (event.key === 'Escape') {
      setDraft(formatValue(value));
      setMessage('');
      event.currentTarget.blur();
    } else if (
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'PageUp' ||
      event.key === 'PageDown'
    ) {
      event.preventDefault();
      const dir: -1 | 1 =
        event.key === 'ArrowUp' || event.key === 'PageUp' ? 1 : -1;
      const mult = event.key.startsWith('Page') ? 10 : 1;
      stepBy(dir, mult);
      setDraft(formatValue(latestValueRef.current));
    }
  };

  const msgId = `${id}-msg`;

  return (
    <div
      className="edo-card edo-fld"
      data-testid={testIdPrefix ? `${testIdPrefix}-card` : undefined}
    >
      <label className="edo-flab" htmlFor={id}>
        {label}
      </label>
      <div className="edo-stepper-row">
        <button
          type="button"
          className="edo-stepbtn"
          aria-label={decrementLabel}
          aria-controls={id}
          data-testid={testIdPrefix ? `${testIdPrefix}-dec` : undefined}
          onPointerDown={(e) => handleStepPointerDown(-1, e)}
          onPointerUp={stopHold}
          onPointerCancel={stopHold}
          onLostPointerCapture={stopHold}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => handleStepClick(-1, e)}
        >
          <span aria-hidden="true">{'\u2212'}</span>
        </button>

        <div className="edo-stepval">
          <input
            ref={inputRef}
            id={id}
            type="text"
            className={wideInput ? 'edo-valinp edo-valinp-wide' : 'edo-valinp'}
            inputMode={inputMode}
            autoComplete="off"
            enterKeyHint="done"
            maxLength={6}
            value={displayedDraft}
            aria-describedby={msgId}
            aria-invalid={message !== '' ? 'true' : undefined}
            data-testid={testIdPrefix ? `${testIdPrefix}-input` : undefined}
            onFocus={(e) => {
              setFocused(true);
              setDraft(formatValue(value));
              freshFocusRef.current = true;
              try {
                e.currentTarget.select();
              } catch {
                // Ignore selection failures
              }
            }}
            onClick={(e) => {
              if (freshFocusRef.current) {
                freshFocusRef.current = false;
                try {
                  e.currentTarget.select();
                } catch {
                  // Ignore selection failures
                }
              }
            }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => {
              freshFocusRef.current = false;
              setFocused(false);
              commitDraft(e.target.value);
            }}
            onKeyDown={handleInputKeyDown}
          />
          <span className="edo-step-unit">{unit}</span>
        </div>

        <button
          type="button"
          className="edo-stepbtn"
          aria-label={incrementLabel}
          aria-controls={id}
          data-testid={testIdPrefix ? `${testIdPrefix}-inc` : undefined}
          onPointerDown={(e) => handleStepPointerDown(1, e)}
          onPointerUp={stopHold}
          onPointerCancel={stopHold}
          onLostPointerCapture={stopHold}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => handleStepClick(1, e)}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>

      <input
        type="range"
        className="edo-range"
        min={min}
        max={max}
        step={sliderStep}
        value={Math.min(max, Math.max(min, value))}
        aria-label={label}
        aria-valuetext={`${formatValue(value)} ${unit}`}
        tabIndex={-1}
        data-testid={testIdPrefix ? `${testIdPrefix}-slider` : undefined}
        onChange={(e) => {
          const num = Number.parseFloat(e.target.value);
          if (Number.isFinite(num)) {
            applyValue(num, false);
          }
        }}
      />

      <p
        id={msgId}
        className="edo-cap edo-fldmsg"
        role="status"
        aria-live="polite"
        hidden={message === ''}
        data-testid={testIdPrefix ? `${testIdPrefix}-msg` : undefined}
      >
        {message}
      </p>

      {children}
    </div>
  );
}
