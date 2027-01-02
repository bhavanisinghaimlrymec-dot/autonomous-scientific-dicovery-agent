export type StrategyId =
  | "baseline_comparison"
  | "ablation_study"
  | "sensitivity_sweep"
  | "boundary_stress_test"
  | "cross_domain_synthesis"

export type ArxivCategory =
  | "all"
  | "cs.AI"
  | "cs.LG"
  | "stat.ML"
  | "q-bio"
  | "physics"
  | "quant-ph"
  | "cond-mat"

export type ArxivSort = "relevance" | "submittedDate" | "lastUpdatedDate"

export type Verdict = "Supported" | "Partial" | "Inconclusive" | "Refuted"

export type RunPhase =
  | "literature"
  | "policy"
  | "hypothesis"
  | "code"
  | "sandbox"
  | "repair"
  | "critic"
  | "manuscript"
  | null

export type SessionStatus = "draft" | "ready" | "running" | "completed" | "error"

export interface ArxivPaper {
  id: string
  arxivId: string
  title: string
  authors: string[]
  summary: string
  published: string
  updated?: string | null
  categories?: string[] | null
  primaryCategory: string
  absUrl: string
  pdfUrl?: string | null
}

export interface FigureContext {
  fileName: string
  summary: string
  extractedVariables: string[]
  keyTrends: string[]
  anomalies: string[]
  candidateEquations: string[]
  suggestedHypotheses: string[]
}

export interface RLWeights {
  empiricalRigor: number
  novelty: number
  executionReliability: number
  effectMagnitude: number
}

export interface RLHyperparams {
  explorationConstant: number
  temperature: number
  discountFactor: number
  weights: RLWeights
}

export interface StrategyMeta {
  id: StrategyId
  label: string
  description: string
}

export interface RLStrategyStats {
  id: StrategyId
  label: string
  visits: number
  totalReward: number
  meanReward: number
  ucbScore: number
  policyProb: number
}

export interface RLHistoryPoint {
  iteration: number
  strategy: StrategyId
  strategyLabel: string
  reward: number
  cumulativeReturn: number
  empiricalRigor: number
  novelty: number
  executionReliability: number
  effectMagnitude: number
  verdict: Verdict | string
}

export interface RLState {
  strategies: Record<string, RLStrategyStats>
  history: RLHistoryPoint[]
  nextRecommended: StrategyId
  totalIterations: number
  cumulativeReturn: number
}

export interface Hypothesis {
  id: string
  dbId?: number | null
  iteration: number
  strategy: StrategyId
  title: string
  statement: string
  nullHypothesis: string
  mechanism: string
  noveltyRationale: string
  experimentalProtocol: string
  falsificationCriteria: string
  citedArxivIds: string[]
  targetMetrics: string[]
}

export interface PlotSeries {
  key: string
  label: string
  color?: string
  dashed?: boolean
}

export interface SandboxPlot {
  id: string
  title: string
  type: "line" | "bar" | "scatter" | "area" | string
  xKey: string
  xLabel: string
  yLabel: string
  series: PlotSeries[]
  data: Record<string, unknown>[]
}

export interface SandboxResult {
  success: boolean
  blocked: boolean
  blockReason?: string
  exitCode: number | null
  stdout: string
  stderr: string
  durationMs: number
  plots: SandboxPlot[]
  metrics: Record<string, number | string>
  executedAt: string
}

export interface Reward {
  total: number | null
  empiricalRigor: number | null
  novelty: number | null
  executionReliability: number | null
  effectMagnitude: number | null
  verdict: string
  critique: string
}

export interface ManuscriptSection {
  heading: string
  content: string
}

export interface ManuscriptReference {
  arxivId: string
  citation: string
  url: string
}

export interface Manuscript {
  title: string
  subtitle: string
  abstract: string
  keywords: string[]
  sections: ManuscriptSection[]
  references: ManuscriptReference[]
  bibtex: string
  generatedAt: string
}

export interface DatabaseStatus {
  configured: boolean
  driverInstalled: boolean
  connected: boolean
  database?: string
  error?: string
  counts?: Record<string, number>
}

export interface HealthResponse {
  ok: boolean
  model?: string
  runtime?: string
  database?: DatabaseStatus
  timestamp?: string
}

export interface ServiceInfo {
  service?: string
  version?: string
  model?: string
  endpoints?: string[]
}

export interface OpenAPISpec {
  info?: { title?: string; version?: string }
  paths?: Record<string, unknown>
}

export interface StrategiesResponse {
  strategies: StrategyMeta[]
  defaultParams: RLHyperparams
}

export interface ArxivSearchResponse {
  papers: ArxivPaper[]
  count: number
}

export interface PriorIteration {
  iteration: number
  strategy: string
  hypothesisTitle: string
  verdict: string
  reward: number
  critique: string
  metrics: Record<string, number | string>
}

export interface ActivityEvent {
  id: string
  at: string
  sessionId: string | null
  method: string
  path: string
  status: number
  durationMs: number
  error?: string
}

export interface IterationRecord {
  id: string
  iteration: number
  strategy: StrategyId
  hypothesis: Hypothesis | null
  code: string | null
  codeRationale: string | null
  fixRationale: string | null
  sandbox: SandboxResult | null
  reward: Reward | null
  scoredAt: string | null
  startedAt: string
  finishedAt: string | null
  error: string | null
}

export interface ResearchSession {
  id: string
  query: string
  category: ArxivCategory
  sortBy: ArxivSort
  maxResults: number
  status: SessionStatus
  runPhase: RunPhase
  createdAt: string
  updatedAt: string
  literatureFetched: boolean
  papers: ArxivPaper[]
  figures: FigureContext[]
  rlParams: RLHyperparams | null
  rlState: RLState | null
  iterations: IterationRecord[]
  manuscript: Manuscript | null
  lastError: string | null
}

export interface StoredFigure {
  id: string
  fileName: string
  mimeType: "image/png" | "image/jpeg" | "image/webp"
  researchContext: string
  analysis: FigureContext
  sessionId: string | null
  analyzedAt: string
}

export const ARXIV_CATEGORIES: { id: ArxivCategory; label: string }[] = [
  { id: "all", label: "All categories" },
  { id: "cs.AI", label: "cs.AI" },
  { id: "cs.LG", label: "cs.LG" },
  { id: "stat.ML", label: "stat.ML" },
  { id: "q-bio", label: "q-bio" },
  { id: "physics", label: "physics" },
  { id: "quant-ph", label: "quant-ph" },
  { id: "cond-mat", label: "cond-mat" },
]

export const ARXIV_SORTS: { id: ArxivSort; label: string }[] = [
  { id: "relevance", label: "Relevance" },
  { id: "submittedDate", label: "Submitted date" },
  { id: "lastUpdatedDate", label: "Last updated" },
]

export const API_CONTRACT: { method: string; path: string; purpose: string }[] = [
  { method: "GET", path: "/api/health", purpose: "Process health and configured model id" },
  { method: "GET", path: "/api/arxiv/search", purpose: "ArXiv preprint retrieval" },
  { method: "POST", path: "/api/agent/analyze-figure", purpose: "Multimodal figure analysis" },
  { method: "POST", path: "/api/agent/hypothesize", purpose: "Hypothesis generation" },
  { method: "POST", path: "/api/agent/generate-code", purpose: "Experiment code generation" },
  { method: "POST", path: "/api/agent/fix-code", purpose: "Sandbox failure repair" },
  { method: "POST", path: "/api/agent/evaluate-rl", purpose: "Critic scores and policy update" },
  { method: "POST", path: "/api/agent/synthesize-draft", purpose: "Manuscript synthesis" },
  { method: "POST", path: "/api/sandbox/execute", purpose: "Isolated Python execution" },
  { method: "GET", path: "/api/rl/strategies", purpose: "Strategy catalog and default parameters" },
  { method: "POST", path: "/api/rl/init", purpose: "Initial UCB1 / softmax state" },
  { method: "POST", path: "/api/rl/recompute", purpose: "Recompute policy from parameters" },
]
