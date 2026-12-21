import type { WeightChartGeometry } from '../health/index.ts';

export interface WeightTrendChartProps {
  readonly geometry: WeightChartGeometry;
  readonly ariaLabel: string;
  readonly unitLabel: string;
  readonly targetLabel: string | null;
  readonly startLabel: string | null;
  readonly nowLabel: string | null;
  readonly formatKg: (kg: number) => string;
  readonly formatBmi: (bmi: number) => string;
  readonly formatDate: (iso: string) => string;
}

/**
 * Hand-drawn weight chart (prototype `drawChart`). SVG text uses text nodes.
 * The surrounding page supplies a data table as the text alternative.
 * The chart itself does not animate, so reduced motion needs no extra path.
 */
export function WeightTrendChart({
  geometry,
  ariaLabel,
  unitLabel,
  targetLabel,
  startLabel,
  nowLabel,
  formatKg,
  formatBmi,
  formatDate,
}: WeightTrendChartProps) {
  const first = geometry.points[0];
  const last = geometry.points[geometry.points.length - 1];
  const line = geometry.points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x} ${point.y}`)
    .join(' ');

  return (
    <svg
      className="edo-weight-chart"
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      role="img"
      aria-label={ariaLabel}
      data-testid="weight-chart"
    >
      <rect
        className="edo-chart-bg"
        x={geometry.plotX0}
        y={geometry.plotY0}
        width={geometry.plotX1 - geometry.plotX0}
        height={geometry.plotY1 - geometry.plotY0}
        rx={6}
      />
      {geometry.bands.map((band) => (
        <rect
          key={band.id}
          className={`edo-chart-band edo-chart-band-${band.id}`}
          x={geometry.plotX0}
          y={band.y}
          width={geometry.plotX1 - geometry.plotX0}
          height={band.height}
        />
      ))}
      {geometry.yTicks.map((tick) => (
        <g key={tick.kg}>
          <line
            className="edo-chart-grid"
            x1={geometry.plotX0}
            x2={geometry.plotX1}
            y1={tick.y}
            y2={tick.y}
          />
          <text
            className="edo-chart-axis"
            x={geometry.plotX0 - 6}
            y={tick.y + 4}
            textAnchor="end"
          >
            {formatKg(tick.kg)}
          </text>
        </g>
      ))}
      <text
        className="edo-chart-axis edo-chart-unit"
        x={geometry.plotX0 - 6}
        y={14}
        textAnchor="end"
      >
        {unitLabel}
      </text>
      {geometry.guides.map((guide) => (
        <g key={guide.bmi}>
          <line
            className="edo-chart-guide-tick"
            x1={geometry.plotX1}
            x2={geometry.plotX1 + 4}
            y1={guide.y}
            y2={guide.y}
          />
          <text
            className="edo-chart-guide"
            x={geometry.plotX1 + 7}
            y={guide.y + 4}
          >
            {formatBmi(guide.bmi)}
          </text>
        </g>
      ))}
      {geometry.target && targetLabel ? (
        <g>
          <line
            className="edo-chart-target"
            x1={geometry.plotX0}
            x2={geometry.plotX1}
            y1={geometry.target.y}
            y2={geometry.target.y}
          />
          <text
            className="edo-chart-target-label"
            x={geometry.plotX0 + 6}
            y={geometry.target.y - 6}
          >
            {targetLabel}
          </text>
        </g>
      ) : null}
      {geometry.points.length > 1 ? (
        <path className="edo-chart-line" d={line} />
      ) : null}
      {geometry.points.map((point) => {
        const isLast = point === last;
        const isStart = point.date === geometry.startDate;
        const className = isLast
          ? 'edo-chart-dot'
          : isStart
            ? 'edo-chart-dot edo-chart-dot-start'
            : 'edo-chart-dot edo-chart-dot-past';
        return (
          <circle
            key={point.date}
            className={className}
            cx={point.x}
            cy={point.y}
            r={isLast || isStart ? 6 : 3.5}
            data-testid={`weight-chart-point-${point.date}`}
            data-start={isStart ? 'true' : undefined}
            data-current={isLast ? 'true' : undefined}
          >
            <title>{`${formatDate(point.date)} ${formatKg(point.kg)} ${unitLabel}`}</title>
          </circle>
        );
      })}
      {first && startLabel ? (
        <text
          className="edo-chart-start-label"
          x={first.x}
          y={Math.max(geometry.plotY0 + 12, first.y - 10)}
          textAnchor={first.x < geometry.plotX0 + 40 ? 'start' : 'middle'}
          data-testid="weight-chart-start-label"
        >
          {startLabel}
        </text>
      ) : null}
      {last && nowLabel ? (
        <text
          className="edo-chart-now-label"
          x={last.x}
          y={Math.min(geometry.plotY1 - 4, last.y + 18)}
          textAnchor={last.x > geometry.plotX1 - 40 ? 'end' : 'middle'}
          data-testid="weight-chart-now-label"
        >
          {nowLabel}
        </text>
      ) : null}
      {geometry.xLabels.map((label) => (
        <text
          key={`${label.anchor}-${label.date}`}
          className="edo-chart-axis"
          x={label.x}
          y={232}
          textAnchor={label.anchor}
        >
          {formatDate(label.date)}
        </text>
      ))}
    </svg>
  );
}
