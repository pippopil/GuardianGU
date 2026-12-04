import type { RamHistoryPoint } from '../engine/types';

interface MemoryChartProps {
  history: RamHistoryPoint[];
  thresholdPercent: number;
  targetPercent: number;
}

export function MemoryChart({
  history,
  thresholdPercent,
  targetPercent,
}: MemoryChartProps) {
  const width = 720;
  const height = 220;
  const padLeft = 42;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yForPercent = (pct: number) =>
    padTop + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  const points = history.length > 0 ? history : [{ timeLabel: '00:00', usedPercent: 0, usedMb: 0 }];
  const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW;

  const coords = points.map((pt, idx) => ({
    x: padLeft + idx * stepX,
    y: yForPercent(pt.usedPercent),
    ...pt,
  }));

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const thresholdY = yForPercent(thresholdPercent);
  const targetY = yForPercent(targetPercent);
  const latest = coords[coords.length - 1];
  const strokeColor =
    latest.usedPercent >= thresholdPercent
      ? '#EF4444'
      : latest.usedPercent >= thresholdPercent - 10
        ? '#F59E0B'
        : '#3B82F6';

  const yTicks = [0, 25, 50, 75, 100];

  return (
    <div className="w-full" data-testid="memory-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[210px] block"
        role="img"
        aria-label={`График загрузки ОЗУ. Текущая загрузка ${latest.usedPercent}%, порог срабатывания ${thresholdPercent}%.`}
      >
        <defs>
          <linearGradient id="ramAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal grid lines */}
        {yTicks.map((tick) => {
          const y = yForPercent(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#1E293B"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 text-[11px] font-mono tabular-nums"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        {/* Target hysteresis line */}
        <line
          x1={padLeft}
          y1={targetY}
          x2={width - padRight}
          y2={targetY}
          stroke="#16A34A"
          strokeWidth="1"
          strokeDasharray="3 4"
          opacity="0.7"
        />
        <text
          x={width - padRight - 4}
          y={targetY - 5}
          textAnchor="end"
          className="fill-emerald-500 text-[10px] font-mono"
        >
          Цель {targetPercent}%
        </text>

        {/* Threshold trigger line */}
        <line
          x1={padLeft}
          y1={thresholdY}
          x2={width - padRight}
          y2={thresholdY}
          stroke="#EF4444"
          strokeWidth="1.25"
          strokeDasharray="5 4"
        />
        <text
          x={width - padRight - 4}
          y={thresholdY - 5}
          textAnchor="end"
          className="fill-red-400 text-[10px] font-mono"
        >
          Порог {thresholdPercent}%
        </text>

        {/* Area & Line */}
        {areaPath && <path d={areaPath} fill="url(#ramAreaGrad)" />}
        {coords.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Cleanup event markers */}
        {coords.map(
          (c, i) =>
            c.cleaned && (
              <circle
                key={`clean-${i}`}
                cx={c.x}
                cy={c.y}
                r="4"
                fill="#16A34A"
                stroke="#0B0F14"
                strokeWidth="1.5"
              />
            )
        )}

        {/* Latest point */}
        <circle
          cx={latest.x}
          cy={latest.y}
          r="3.5"
          fill={strokeColor}
          stroke="#0B0F14"
          strokeWidth="1.5"
        />

        {/* X axis timestamps */}
        {coords.map((c, idx) => {
          const showLabel =
            idx === 0 ||
            idx === coords.length - 1 ||
            (coords.length >= 6 && idx === Math.floor(coords.length / 2));
          if (!showLabel) return null;
          return (
            <text
              key={`x-${idx}`}
              x={c.x}
              y={height - 8}
              textAnchor={idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}
              className="fill-slate-500 text-[10px] font-mono tabular-nums"
            >
              {c.timeLabel}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
