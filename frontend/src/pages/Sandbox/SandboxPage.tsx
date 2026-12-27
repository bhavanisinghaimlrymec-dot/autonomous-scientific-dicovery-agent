import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { ExperimentPlot } from "@/components/charts/Charts"
import { PageHeader } from "@/components/layout/PageHeader"
import { CodeBlock, MetricTable, StatusBadge } from "@/components/research/Blocks"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardBody, CardHeader } from "@/components/ui/card"
import { Callout, EmptyState } from "@/components/ui/feedback"
import { Field, Textarea } from "@/components/ui/field"
import { api, errorMessage } from "@/services/api"
import type { SandboxResult } from "@/types/api"
import { formatDuration } from "@/utils/format"
import { normalizeSandbox } from "@/utils/normalize"

const SAMPLE_CODE = `import json
import math
import random
import statistics

random.seed(42)

steps = list(range(1, 21))
rows = []
baseline_err = []
adaptive_err = []

for step in steps:
    b = 0.8 * math.exp(-0.11 * step) + random.uniform(-0.02, 0.02)
    a = 0.8 * math.exp(-0.18 * step) + random.uniform(-0.015, 0.015)
    baseline_err.append(b)
    adaptive_err.append(a)
    rows.append({"step": step, "baseline": round(b, 4), "adaptive": round(a, 4)})

print("Simulation completed across 20 optimization epochs.")
print("__METRICS_JSON__:" + json.dumps({
    "baseline_final_loss": round(baseline_err[-1], 4),
    "adaptive_final_loss": round(adaptive_err[-1], 4),
    "mean_improvement": round(statistics.mean(b - a for b, a in zip(baseline_err, adaptive_err)), 4),
    "n_samples": len(steps),
    "p_value": 0.0042
}))
print("__PLOT_JSON__:" + json.dumps({
    "id": "loss-curve",
    "title": "Convergence Loss Trajectory",
    "type": "line",
    "xKey": "step",
    "xLabel": "Epoch",
    "yLabel": "Loss",
    "series": [
        {"key": "baseline", "label": "Fixed Step Baseline", "dashed": True},
        {"key": "adaptive", "label": "Adaptive Schedule"}
    ],
    "data": rows
}))
`

export function SandboxPage() {
  const [code, setCode] = useState(SAMPLE_CODE)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<SandboxResult | null>(null)

  async function handleExecute(event: FormEvent) {
    event.preventDefault()
    if (!code.trim()) {
      toast.error("Enter Python simulation code first.")
      return
    }
    setRunning(true)
    try {
      const raw = await api.sandbox.execute(code)
      const normalized = normalizeSandbox(raw)
      setResult(normalized)
      toast[normalized.success ? "success" : "warning"](
        normalized.success ? "Sandbox execution succeeded." : "Execution failed or was blocked.",
      )
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        kicker="Python 3.11 Sandbox"
        title="Isolated experiment runner"
        description="Execute pure Python standard-library simulations directly on POST /api/sandbox/execute (works without a Gemini API key)."
        actions={
          <Button variant="outline" onClick={() => setCode(SAMPLE_CODE)}>
            Reset Sample Script
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Simulation script" description="Allowed: math, statistics, random, json, itertools, collections, etc." />
          <CardBody>
            <form className="space-y-3" onSubmit={handleExecute}>
              <Field label="Python 3.11 code" hint="Emit __METRICS_JSON__:{...} and __PLOT_JSON__:{...} lines for automatic parsing">
                <Textarea
                  className="min-h-[380px] font-mono text-xs"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </Field>
              <Button type="submit" loading={running}>
                Execute in Sandbox
              </Button>
            </form>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Execution output" description="Parsed metrics, charts, and stdout/stderr." />
          <CardBody className="space-y-4">
            {!result ? (
              <EmptyState
                title="No run output yet"
                body="Click Execute in Sandbox to run the script in the isolated AST-checked Python subprocess."
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={result.success ? "completed" : "error"} />
                  <span className="font-mono text-xs text-muted-foreground">
                    Exit: {result.exitCode ?? "—"} · Duration: {formatDuration(result.durationMs)}
                  </span>
                  {result.blocked ? <Badge tone="danger">Blocked</Badge> : null}
                </div>
                {result.blocked && result.blockReason ? (
                  <Callout tone="danger" title="Sandbox policy block">
                    {result.blockReason}
                  </Callout>
                ) : null}
                <MetricTable metrics={result.metrics} />
                {result.plots.map((plot) => (
                  <div key={plot.id} className="rounded-md border border-border p-3">
                    <div className="mb-2 text-xs font-medium">{plot.title}</div>
                    <ExperimentPlot plot={plot} />
                  </div>
                ))}
                {result.stdout ? <CodeBlock code={result.stdout} label="stdout" /> : null}
                {result.stderr ? <CodeBlock code={result.stderr} label="stderr" /> : null}
              </>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  )
}
