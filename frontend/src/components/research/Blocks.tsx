import { useState } from "react"
import ReactMarkdown from "react-markdown"
import rehypeKatex from "rehype-katex"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import { Badge, statusTone, verdictTone } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { phaseLabel } from "@/services/discovery"
import type { ResearchSession } from "@/types/api"
import { formatMetric } from "@/utils/format"
import "katex/dist/katex.min.css"

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone(status)}>{status}</Badge>
}

export function VerdictBadge({ verdict }: { verdict?: string | null }) {
  return <Badge tone={verdictTone(verdict)}>{verdict || "Not evaluated"}</Badge>
}

export function PhaseNotice({ session }: { session: ResearchSession }) {
  if (session.status !== "running" || !session.runPhase) return null
  return (
    <div className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-sm">
      <span className="font-medium">{phaseLabel(session.runPhase)}</span>
      <span className="text-muted-foreground"> · model and sandbox calls can take up to a couple of minutes.</span>
    </div>
  )
}

export function MetricTable({ metrics }: { metrics: Record<string, number | string> }) {
  const entries = Object.entries(metrics)
  if (!entries.length) return <p className="text-sm text-muted-foreground">No metrics were parsed from stdout.</p>
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="data-table">
        <thead>
          <tr>
            <th>Metric</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([key, value]) => (
            <tr key={key}>
              <td className="font-mono text-xs">{key}</td>
              <td className="font-mono text-xs">{formatMetric(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [expanded, setExpanded] = useState(false)
  const lines = code.split("\n")
  const hidden = !expanded && lines.length > 28
  const visible = hidden ? lines.slice(0, 28).join("\n") : code
  return (
    <div className="overflow-hidden rounded-md border border-border bg-muted/40">
      {label ? <div className="border-b border-border px-3 py-1.5 font-mono text-[11px] text-muted-foreground">{label}</div> : null}
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-5">{visible}</pre>
      {lines.length > 28 ? (
        <div className="border-t border-border px-3 py-2">
          <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Collapse" : `Show all ${lines.length} lines`}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export function MarkdownView({ text }: { text: string }) {
  return (
    <div className="prose-report">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
        {text}
      </ReactMarkdown>
    </div>
  )
}

export function Definition({ items }: { items: { label: string; value: string }[] }) {
  return (
    <dl className="divide-y divide-border rounded-md border border-border">
      {items.map((item) => (
        <div key={item.label} className="grid gap-1 px-3 py-2.5 sm:grid-cols-[180px_1fr]">
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{item.label}</dt>
          <dd className="text-sm leading-6">{item.value || "—"}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Pager({
  page,
  pages,
  total,
  onPage,
}: {
  page: number
  pages: number
  total: number
  onPage: (page: number) => void
}) {
  if (total === 0) return null
  return (
    <div className="flex items-center justify-between gap-3 pt-3 text-xs text-muted-foreground">
      <span>
        Page {page} of {pages} · {total} rows
      </span>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  )
}
