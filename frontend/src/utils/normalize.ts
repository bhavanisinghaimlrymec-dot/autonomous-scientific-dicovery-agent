import type {
  ArxivPaper,
  FigureContext,
  Hypothesis,
  Manuscript,
  PriorIteration,
  Reward,
  RLHyperparams,
  RLState,
  SandboxResult,
  StrategyId,
} from "@/types/api"

const STRATEGIES = new Set<StrategyId>([
  "baseline_comparison",
  "ablation_study",
  "sensitivity_sweep",
  "boundary_stress_test",
  "cross_domain_synthesis",
])

export function clip(value: unknown, max: number) {
  return typeof value === "string" ? value.slice(0, max) : ""
}

export function stringList(value: unknown, maxItems: number, maxLen = 400) {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === "string")
    .slice(0, maxItems)
    .map((item) => item.slice(0, maxLen))
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

export function asStrategy(value: unknown, fallback: StrategyId = "baseline_comparison"): StrategyId {
  return typeof value === "string" && STRATEGIES.has(value as StrategyId) ? (value as StrategyId) : fallback
}

export function asPaperIn(paper: ArxivPaper): ArxivPaper {
  return {
    id: clip(paper.id, 120),
    arxivId: clip(paper.arxivId, 120),
    title: clip(paper.title, 500),
    authors: stringList(paper.authors, 25, 200),
    summary: clip(paper.summary, 4000),
    published: clip(paper.published, 60),
    updated: paper.updated ? clip(paper.updated, 60) : null,
    categories: stringList(paper.categories, 15, 40),
    primaryCategory: clip(paper.primaryCategory, 40) || "cs.LG",
    absUrl: clip(paper.absUrl, 300),
    pdfUrl: paper.pdfUrl ? clip(paper.pdfUrl, 300) : null,
  }
}

export function asFigureIn(figure: FigureContext): FigureContext {
  return {
    fileName: clip(figure.fileName, 200),
    summary: clip(figure.summary, 2000),
    extractedVariables: stringList(figure.extractedVariables, 20),
    keyTrends: stringList(figure.keyTrends, 15),
    anomalies: stringList(figure.anomalies, 15),
    candidateEquations: stringList(figure.candidateEquations, 10),
    suggestedHypotheses: stringList(figure.suggestedHypotheses, 10),
  }
}

export function normalizeAnalysis(raw: unknown, fileName: string): FigureContext {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return asFigureIn({
    fileName,
    summary: clip(source.summary, 2000),
    extractedVariables: stringList(source.extractedVariables, 20),
    keyTrends: stringList(source.keyTrends, 15),
    anomalies: stringList(source.anomalies, 15),
    candidateEquations: stringList(source.candidateEquations, 10),
    suggestedHypotheses: stringList(source.suggestedHypotheses, 10),
  })
}

export function normalizeHypothesis(raw: unknown, iteration: number, strategy: StrategyId): Hypothesis {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return {
    id: clip(source.id, 80) || `hyp-${Date.now()}-${iteration}`,
    dbId: typeof source.dbId === "number" && Number.isInteger(source.dbId) && source.dbId > 0 ? source.dbId : null,
    iteration: typeof source.iteration === "number" ? source.iteration : iteration,
    strategy: asStrategy(source.strategy, strategy),
    title: clip(source.title, 500) || "Untitled hypothesis",
    statement: clip(source.statement, 2000),
    nullHypothesis: clip(source.nullHypothesis, 1500),
    mechanism: clip(source.mechanism, 2000),
    noveltyRationale: clip(source.noveltyRationale, 1500),
    experimentalProtocol: clip(source.experimentalProtocol, 2000),
    falsificationCriteria: clip(source.falsificationCriteria, 1500),
    citedArxivIds: stringList(source.citedArxivIds, 20, 120),
    targetMetrics: stringList(source.targetMetrics, 20, 120),
  }
}

export function normalizeSandbox(raw: unknown): SandboxResult {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const metrics: Record<string, number | string> = {}
  if (source.metrics && typeof source.metrics === "object") {
    for (const [key, value] of Object.entries(source.metrics as Record<string, unknown>).slice(0, 20)) {
      if (typeof value === "number" && Number.isFinite(value)) metrics[key.slice(0, 60)] = value
      else if (typeof value === "string") metrics[key.slice(0, 60)] = value.slice(0, 100)
    }
  }
  const plots = Array.isArray(source.plots) ? (source.plots as SandboxResult["plots"]) : []
  return {
    success: Boolean(source.success),
    blocked: Boolean(source.blocked),
    blockReason: typeof source.blockReason === "string" ? source.blockReason : undefined,
    exitCode: typeof source.exitCode === "number" ? source.exitCode : null,
    stdout: clip(source.stdout, 20000),
    stderr: clip(source.stderr, 8000),
    durationMs: typeof source.durationMs === "number" ? source.durationMs : 0,
    plots,
    metrics,
    executedAt: clip(source.executedAt, 60),
  }
}

export function sanitizeMetrics(metrics: Record<string, number | string>) {
  const next: Record<string, number | string> = {}
  for (const [key, value] of Object.entries(metrics).slice(0, 20)) {
    if (typeof value === "number" && Number.isFinite(value)) next[key] = value
    else if (typeof value === "string") next[key] = value.slice(0, 100)
  }
  return next
}

export function toPriorIteration(input: {
  iteration: number
  strategy: string
  hypothesisTitle: string
  verdict: string
  reward: number
  critique: string
  metrics: Record<string, number | string>
}): PriorIteration {
  return {
    iteration: input.iteration,
    strategy: input.strategy.slice(0, 80),
    hypothesisTitle: input.hypothesisTitle.slice(0, 500),
    verdict: input.verdict.slice(0, 40),
    reward: input.reward,
    critique: input.critique.slice(0, 2000),
    metrics: sanitizeMetrics(input.metrics),
  }
}

export function normalizeReward(raw: unknown): Reward {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return {
    total: finite(source.total),
    empiricalRigor: finite(source.empiricalRigor),
    novelty: finite(source.novelty),
    executionReliability: finite(source.executionReliability),
    effectMagnitude: finite(source.effectMagnitude),
    verdict: clip(source.verdict, 40) || "Unknown",
    critique: clip(source.critique, 2000),
  }
}

export function normalizeState(raw: unknown): RLState | null {
  if (!raw || typeof raw !== "object") return null
  const source = raw as RLState
  if (!source.strategies || !Array.isArray(source.history)) return null
  return {
    strategies: source.strategies,
    history: source.history,
    nextRecommended: asStrategy(source.nextRecommended),
    totalIterations: typeof source.totalIterations === "number" ? source.totalIterations : 0,
    cumulativeReturn: typeof source.cumulativeReturn === "number" ? source.cumulativeReturn : 0,
  }
}

export function normalizeParams(raw: unknown): RLHyperparams | null {
  if (!raw || typeof raw !== "object") return null
  const source = raw as RLHyperparams
  if (!source.weights) return null
  return source
}

export function normalizeManuscript(raw: unknown): Manuscript {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const sections = Array.isArray(source.sections)
    ? source.sections
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .map((item) => ({
          heading: clip(item.heading, 200) || "Section",
          content: clip(item.content, 20000),
        }))
    : []
  const references = Array.isArray(source.references)
    ? source.references
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .map((item) => ({
          arxivId: clip(item.arxivId, 120),
          citation: clip(item.citation, 500),
          url: clip(item.url, 300),
        }))
    : []
  return {
    title: clip(source.title, 400) || "Untitled manuscript",
    subtitle: clip(source.subtitle, 400),
    abstract: clip(source.abstract, 8000),
    keywords: stringList(source.keywords, 12, 80),
    sections,
    references,
    bibtex: clip(source.bibtex, 20000),
    generatedAt: clip(source.generatedAt, 60),
  }
}

export function manuscriptMarkdown(manuscript: Manuscript) {
  const lines = [
    `# ${manuscript.title}`,
    "",
    manuscript.subtitle ? `*${manuscript.subtitle}*` : "",
    "",
    manuscript.generatedAt ? `Generated: ${manuscript.generatedAt}` : "",
    "",
    "## Abstract",
    "",
    manuscript.abstract,
    "",
    manuscript.keywords.length ? `**Keywords:** ${manuscript.keywords.join(", ")}` : "",
    "",
  ]
  for (const section of manuscript.sections) {
    lines.push(`## ${section.heading}`, "", section.content, "")
  }
  if (manuscript.references.length) {
    lines.push("## References", "")
    manuscript.references.forEach((ref, index) => {
      lines.push(`${index + 1}. ${ref.citation} (${ref.arxivId}) ${ref.url}`.trim())
    })
    lines.push("")
  }
  if (manuscript.bibtex) {
    lines.push("## BibTeX", "", "```bibtex", manuscript.bibtex, "```", "")
  }
  return lines.filter((line, index, all) => !(line === "" && all[index - 1] === "")).join("\n")
}

const STAT_PATTERN =
  /(p[_-]?value|^p$|conf(idence)?|interval|sample|n[_-]?samples?|^n$|std|stderr|t[_-]?stat|f[_-]?stat|significance|dof|chi)/i

export function statisticalMetrics(metrics: Record<string, number | string>) {
  return Object.entries(metrics).filter(([key]) => STAT_PATTERN.test(key))
}
