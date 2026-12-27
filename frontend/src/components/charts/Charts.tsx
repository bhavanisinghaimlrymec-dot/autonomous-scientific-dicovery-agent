import { useEffect, useState } from "react"
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { usePreferences } from "@/store/preferences"
import type { RLState, SandboxPlot } from "@/types/api"

const PALETTE = ["#1f6f6a", "#8d5a2b", "#3e5878", "#8a4036", "#4f6b3a", "#5c5346"]

function useIsDark() {
  const theme = usePreferences((state) => state.theme)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches)

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => setSystemDark(media.matches)
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])

  return theme === "dark" || (theme === "system" && systemDark)
}

function chartColors(dark: boolean) {
  return {
    axis: dark ? "#9aa3ad" : "#66707c",
    tooltip: {
      background: dark ? "#16191e" : "#ffffff",
      border: `1px solid ${dark ? "#2a3038" : "#e4e7ec"}`,
      borderRadius: 6,
      fontSize: 12,
      color: dark ? "#edf0f3" : "#1a1f24",
    },
  }
}

export function HistoryChart({ state }: { state: RLState }) {
  const dark = useIsDark()
  if (!state.history.length) return null
  const colors = chartColors(dark)
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={state.history} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={colors.axis} strokeOpacity={0.25} vertical={false} />
          <XAxis dataKey="iteration" tick={{ fill: colors.axis, fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fill: colors.axis, fontSize: 11 }} tickLine={false} axisLine={false} width={36} />
          <Tooltip contentStyle={colors.tooltip} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="reward" name="Reward" fill="#1f6f6a" radius={[2, 2, 0, 0]} isAnimationActive={false} />
          <Line dataKey="cumulativeReturn" name="Discounted return" stroke="#8d5a2b" dot={false} strokeWidth={1.5} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function PolicyChart({ state }: { state: RLState }) {
  const dark = useIsDark()
  const rows = Object.values(state.strategies)
  if (!rows.length) return null
  const colors = chartColors(dark)
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
          <CartesianGrid stroke={colors.axis} strokeOpacity={0.25} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: colors.axis, fontSize: 10 }}
            tickFormatter={(value: string) => value.split(" ")[0]}
            interval={0}
            tickLine={false}
            axisLine={false}
          />
          <YAxis yAxisId="left" domain={[0, 1]} tick={{ fill: colors.axis, fontSize: 11 }} tickLine={false} axisLine={false} width={36} />
          <YAxis yAxisId="right" orientation="right" tick={{ fill: colors.axis, fontSize: 11 }} tickLine={false} axisLine={false} width={36} />
          <Tooltip contentStyle={colors.tooltip} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar yAxisId="left" dataKey="policyProb" name="Policy probability" fill="#3e5878" isAnimationActive={false} />
          <Line yAxisId="right" dataKey="ucbScore" name="UCB score" stroke="#8a4036" dot={{ r: 3 }} strokeWidth={1.75} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function ExperimentPlot({ plot }: { plot: SandboxPlot }) {
  const dark = useIsDark()
  const colors = chartColors(dark)
  const data = plot.data
    .map((row) => {
      if (!row || typeof row !== "object") return null
      const next: Record<string, string | number> = {}
      const x = row[plot.xKey]
      if (typeof x === "number" || typeof x === "string") next[plot.xKey] = x
      else return null
      for (const series of plot.series) {
        const y = row[series.key]
        if (typeof y === "number" && Number.isFinite(y)) next[series.key] = y
        else if (typeof y === "string" && y.trim() && Number.isFinite(Number(y))) next[series.key] = Number(y)
      }
      return next
    })
    .filter((row): row is Record<string, string | number> => Boolean(row))

  if (!data.length || !plot.series.length) {
    return <p className="text-xs text-muted-foreground">This plot payload did not include drawable numeric series.</p>
  }

  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 20, left: 8 }}>
          <CartesianGrid stroke={colors.axis} strokeOpacity={0.25} vertical={false} />
          <XAxis
            dataKey={plot.xKey}
            tick={{ fill: colors.axis, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            label={{ value: plot.xLabel, position: "insideBottom", offset: -10, fill: colors.axis, fontSize: 11 }}
          />
          <YAxis
            tick={{ fill: colors.axis, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={44}
            label={{ value: plot.yLabel, angle: -90, position: "insideLeft", fill: colors.axis, fontSize: 11 }}
          />
          <Tooltip contentStyle={colors.tooltip} />
          <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: 12 }} />
          {plot.series.map((series, index) => {
            const color = series.color || PALETTE[index % PALETTE.length]
            const dash = series.dashed ? "4 4" : undefined
            if (plot.type === "bar") {
              return <Bar key={series.key} dataKey={series.key} name={series.label} fill={color} isAnimationActive={false} />
            }
            if (plot.type === "area") {
              return <Area key={series.key} dataKey={series.key} name={series.label} stroke={color} fill={color} fillOpacity={0.15} strokeDasharray={dash} isAnimationActive={false} />
            }
            if (plot.type === "scatter") {
              return <Scatter key={series.key} dataKey={series.key} name={series.label} fill={color} isAnimationActive={false} />
            }
            return <Line key={series.key} dataKey={series.key} name={series.label} stroke={color} dot={false} strokeWidth={1.5} strokeDasharray={dash} isAnimationActive={false} />
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
