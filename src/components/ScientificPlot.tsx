import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ExperimentPlot } from '../types';

const DEFAULT_COLORS = ['#1d4ed8', '#64748b', '#0f766e', '#b45309', '#be123c', '#475569'];

export function ScientificPlot({ plot, height = 270 }: { plot: ExperimentPlot; height?: number }) {
  const safeData = Array.isArray(plot.data) ? plot.data : [];
  const safeSeries = Array.isArray(plot.series) ? plot.series : [];

  if (safeData.length === 0 || safeSeries.length === 0) {
    return (
      <div className="border border-slate-200 dark:border-slate-800 rounded-md p-6 text-center text-sm text-slate-500">
        No plottable data series emitted for {plot.title}.
      </div>
    );
  }

  const axisStyle = {
    fontSize: 11,
    fontFamily: 'IBM Plex Mono, monospace',
    fill: '#64748b',
  };

  const tooltipStyle = {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '6px',
    fontSize: '12px',
    fontFamily: 'IBM Plex Mono, monospace',
    color: '#0f172a',
    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
  };

  return (
    <figure className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{plot.title}</span>
        <span className="text-xs font-mono text-slate-500 tabular-nums">
          {plot.xLabel} vs. {plot.yLabel}
        </span>
      </figcaption>

      <div style={{ width: '100%', height }}>
        <ResponsiveContainer width="100%" height="100%">
          {plot.type === 'bar' ? (
            <BarChart data={safeData} margin={{ top: 8, right: 16, left: 4, bottom: 18 }}>
              <CartesianGrid strokeDasharray="2 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey={plot.xKey}
                tick={axisStyle}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
                label={{ value: plot.xLabel, position: 'insideBottom', offset: -10, style: axisStyle }}
              />
              <YAxis tick={axisStyle} axisLine={false} tickLine={false} width={54} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11, fontFamily: 'IBM Plex Sans, sans-serif', paddingTop: 8 }} />
              {safeSeries.map((s, idx) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]}
                  radius={[2, 2, 0, 0]}
                />
              ))}
            </BarChart>
          ) : plot.type === 'area' ? (
            <AreaChart data={safeData} margin={{ top: 8, right: 16, left: 4, bottom: 18 }}>
              <CartesianGrid strokeDasharray="2 3" stroke="#e2e8f0" />
              <XAxis
                dataKey={plot.xKey}
                tick={axisStyle}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
                label={{ value: plot.xLabel, position: 'insideBottom', offset: -10, style: axisStyle }}
              />
              <YAxis tick={axisStyle} axisLine={false} tickLine={false} width={54} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11, fontFamily: 'IBM Plex Sans, sans-serif', paddingTop: 8 }} />
              {safeSeries.map((s, idx) => {
                const color = s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
                return (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={color}
                    fill={color}
                    fillOpacity={0.1}
                    strokeWidth={2}
                    strokeDasharray={s.dashed ? '5 4' : undefined}
                  />
                );
              })}
            </AreaChart>
          ) : plot.type === 'scatter' ? (
            <ScatterChart margin={{ top: 8, right: 16, left: 4, bottom: 18 }}>
              <CartesianGrid strokeDasharray="2 3" stroke="#e2e8f0" />
              <XAxis
                type="number"
                dataKey={plot.xKey}
                name={plot.xLabel}
                tick={axisStyle}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                type="number"
                dataKey={safeSeries[0].key}
                name={plot.yLabel}
                tick={axisStyle}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip contentStyle={tooltipStyle} cursor={{ strokeDasharray: '3 3' }} />
              <Legend wrapperStyle={{ fontSize: 11, fontFamily: 'IBM Plex Sans, sans-serif', paddingTop: 8 }} />
              {safeSeries.map((s, idx) => (
                <Scatter
                  key={s.key}
                  name={s.label}
                  data={safeData}
                  fill={s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]}
                />
              ))}
            </ScatterChart>
          ) : (
            <LineChart data={safeData} margin={{ top: 8, right: 16, left: 4, bottom: 18 }}>
              <CartesianGrid strokeDasharray="2 3" stroke="#e2e8f0" />
              <XAxis
                dataKey={plot.xKey}
                tick={axisStyle}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
                label={{ value: plot.xLabel, position: 'insideBottom', offset: -10, style: axisStyle }}
              />
              <YAxis tick={axisStyle} axisLine={false} tickLine={false} width={54} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11, fontFamily: 'IBM Plex Sans, sans-serif', paddingTop: 8 }} />
              {safeSeries.map((s, idx) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length]}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? '5 4' : undefined}
                  dot={{ r: 2 }}
                  activeDot={{ r: 4 }}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
