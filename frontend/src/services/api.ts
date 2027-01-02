import { usePreferences } from "@/store/preferences"
import { useWorkspace } from "@/store/workspace"
import type {
  ArxivCategory,
  ArxivSearchResponse,
  ArxivSort,
  DatabaseStatus,
  FigureContext,
  HealthResponse,
  Hypothesis,
  Manuscript,
  OpenAPISpec,
  PriorIteration,
  Reward,
  RLHyperparams,
  RLState,
  SandboxResult,
  ServiceInfo,
  StrategiesResponse,
  StrategyId,
} from "@/types/api"

export class ApiError extends Error {
  status: number
  details?: unknown

  constructor(message: string, status: number, details?: unknown) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.details = details
  }
}

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return "Unexpected error."
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  body?: unknown
  timeoutMs?: number
  signal?: AbortSignal
  sessionId?: string | null
  audit?: boolean
}

function apiBase() {
  return usePreferences.getState().apiBaseUrl.replace(/\/$/, "")
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET"
  const timeoutMs = options.timeoutMs ?? 30000
  const audit = options.audit ?? !path.startsWith("/api/health")
  if (options.signal?.aborted) {
    return Promise.reject(new ApiError("Request cancelled.", 0))
  }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  options.signal?.addEventListener("abort", onAbort)
  const started = performance.now()
  const requestId = crypto.randomUUID()

  try {
    const response = await fetch(`${apiBase()}${path}`, {
      method,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "X-Request-Id": requestId,
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
    const durationMs = Math.round(performance.now() - started)
    let payload: unknown = null
    const text = await response.text()
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = { error: text.slice(0, 300) }
      }
    }
    if (!response.ok) {
      const record = payload && typeof payload === "object" ? (payload as { error?: unknown; detail?: unknown; details?: unknown }) : {}
      const message =
        (typeof record.error === "string" && record.error) ||
        (typeof record.detail === "string" && record.detail) ||
        `Request failed with HTTP ${response.status}.`
      if (audit) {
        useWorkspace.getState().appendActivity({
          sessionId: options.sessionId ?? null,
          method,
          path,
          status: response.status,
          durationMs,
          error: message,
        })
      }
      throw new ApiError(message, response.status, record.details)
    }
    if (audit) {
      useWorkspace.getState().appendActivity({
        sessionId: options.sessionId ?? null,
        method,
        path,
        status: response.status,
        durationMs,
      })
    }
    return payload as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    const durationMs = Math.round(performance.now() - started)
    const cancelled = options.signal?.aborted
    const timedOut = controller.signal.aborted && !cancelled
    const message = cancelled
      ? "Request cancelled."
      : timedOut
        ? "Request timed out."
        : "Cannot reach the API. Confirm the backend is running and CORS_ORIGINS includes http://127.0.0.1:3000."
    if (audit) {
      useWorkspace.getState().appendActivity({
        sessionId: options.sessionId ?? null,
        method,
        path,
        status: 0,
        durationMs,
        error: message,
      })
    }
    throw new ApiError(message, 0)
  } finally {
    window.clearTimeout(timer)
    options.signal?.removeEventListener("abort", onAbort)
  }
}

export const api = {
  health: () => request<HealthResponse>("/api/health", { timeoutMs: 8000, audit: false }),
  serviceInfo: () => request<ServiceInfo>("/", { timeoutMs: 8000 }),
  openapi: () => request<OpenAPISpec>("/openapi.json", { timeoutMs: 8000, audit: false }),
  arxiv: {
    search: (
      query: { q: string; category: ArxivCategory; maxResults: number; sortBy: ArxivSort },
      sessionId?: string | null,
      signal?: AbortSignal,
    ) => {
      const params = new URLSearchParams({
        q: query.q,
        category: query.category,
        maxResults: String(query.maxResults),
        sortBy: query.sortBy,
      })
      return request<ArxivSearchResponse>(`/api/arxiv/search?${params.toString()}`, {
        timeoutMs: 20000,
        sessionId,
        signal,
      })
    },
  },
  agent: {
    analyzeFigure: (
      body: { fileName: string; mimeType: string; base64Data: string; researchContext?: string },
      sessionId?: string | null,
    ) =>
      request<{ analysis: FigureContext }>("/api/agent/analyze-figure", {
        method: "POST",
        body,
        timeoutMs: 180000,
        sessionId,
      }),
    hypothesize: (
      body: {
        query: string
        iteration: number
        strategy: StrategyId
        papers: ArxivPaperPayload[]
        figures: FigureContext[]
        priorIterations: PriorIteration[]
      },
      sessionId?: string | null,
      signal?: AbortSignal,
    ) =>
      request<{ hypothesis: Hypothesis }>("/api/agent/hypothesize", {
        method: "POST",
        body,
        timeoutMs: 180000,
        sessionId,
        signal,
      }),
    generateCode: (
      body: { query: string; hypothesis: HypothesisCodePayload; strategy: StrategyId },
      sessionId?: string | null,
      signal?: AbortSignal,
    ) =>
      request<{ code: string; rationale?: string }>("/api/agent/generate-code", {
        method: "POST",
        body,
        timeoutMs: 180000,
        sessionId,
        signal,
      }),
    fixCode: (
      body: { code: string; errorOutput: string; hypothesisTitle?: string },
      sessionId?: string | null,
      signal?: AbortSignal,
    ) =>
      request<{ code: string; rationale?: string }>("/api/agent/fix-code", {
        method: "POST",
        body,
        timeoutMs: 180000,
        sessionId,
        signal,
      }),
    evaluateRl: (
      body: {
        query: string
        strategy: StrategyId
        hypothesis: {
          title: string
          statement: string
          falsificationCriteria: string
          noveltyRationale: string
        }
        sandboxResult: {
          success: boolean
          blocked: boolean
          stdout: string
          stderr: string
          metrics: Record<string, number | string>
          plotCount: number
        }
        rlState: RLState
        rlParams: RLHyperparams
      },
      sessionId?: string | null,
      signal?: AbortSignal,
    ) =>
      request<{ reward: Reward; nextState: RLState }>("/api/agent/evaluate-rl", {
        method: "POST",
        body,
        timeoutMs: 180000,
        sessionId,
        signal,
      }),
    synthesizeDraft: (
      body: {
        query: string
        papers: ArxivPaperPayload[]
        figures: FigureContext[]
        iterations: DraftIteration[]
        cumulativeReturn: number
      },
      sessionId?: string | null,
      signal?: AbortSignal,
    ) =>
      request<{ manuscript: Manuscript }>("/api/agent/synthesize-draft", {
        method: "POST",
        body,
        timeoutMs: 180000,
        sessionId,
        signal,
      }),
  },
  sandbox: {
    execute: (
      code: string,
      sessionId?: string | null,
      signal?: AbortSignal,
      options?: { experimentName?: string; hypothesisId?: number | null },
    ) =>
      request<SandboxResult>("/api/sandbox/execute", {
        method: "POST",
        body: {
          code,
          ...(options?.experimentName ? { experimentName: options.experimentName.slice(0, 255) } : {}),
          ...(options?.hypothesisId ? { hypothesisId: options.hypothesisId } : {}),
        },
        timeoutMs: 30000,
        sessionId,
        signal,
      }),
  },
  db: {
    status: () => request<DatabaseStatus>("/api/db/status", { timeoutMs: 8000, audit: false }),
    papers: (limit = 50, offset = 0) =>
      request<{ papers: Record<string, unknown>[]; count: number }>(
        `/api/db/papers?limit=${limit}&offset=${offset}`,
        { timeoutMs: 10000 },
      ),
    deletePaper: (arxivId: string) =>
      request<{ deleted: boolean; arxivId: string }>(
        `/api/db/papers/${encodeURIComponent(arxivId)}`,
        { method: "DELETE", timeoutMs: 10000 },
      ),
    hypotheses: (limit = 50, offset = 0) =>
      request<{ hypotheses: Record<string, unknown>[]; count: number }>(
        `/api/db/hypotheses?limit=${limit}&offset=${offset}`,
        { timeoutMs: 10000 },
      ),
    updateHypothesisStatus: (id: number, status: string) =>
      request<{ updated: boolean; id: number; status: string }>(`/api/db/hypotheses/${id}`, {
        method: "PATCH",
        body: { status },
        timeoutMs: 10000,
      }),
    deleteHypothesis: (id: number) =>
      request<{ deleted: boolean; id: number }>(`/api/db/hypotheses/${id}`, {
        method: "DELETE",
        timeoutMs: 10000,
      }),
    experiments: (limit = 50, offset = 0) =>
      request<{ experiments: Record<string, unknown>[]; count: number }>(
        `/api/db/experiments?limit=${limit}&offset=${offset}`,
        { timeoutMs: 10000 },
      ),
    deleteExperiment: (id: number) =>
      request<{ deleted: boolean; id: number }>(`/api/db/experiments/${id}`, {
        method: "DELETE",
        timeoutMs: 10000,
      }),
    feedback: (limit = 50, offset = 0) =>
      request<{ feedback: Record<string, unknown>[]; count: number }>(
        `/api/db/feedback?limit=${limit}&offset=${offset}`,
        { timeoutMs: 10000 },
      ),
  },
  rl: {
    strategies: () => request<StrategiesResponse>("/api/rl/strategies", { timeoutMs: 8000 }),
    init: (rlParams?: RLHyperparams, sessionId?: string | null, signal?: AbortSignal) =>
      request<{ rlParams: RLHyperparams; rlState: RLState }>("/api/rl/init", {
        method: "POST",
        body: rlParams ? { rlParams } : {},
        timeoutMs: 15000,
        sessionId,
        signal,
      }),
    recompute: (rlState: RLState, rlParams: RLHyperparams, sessionId?: string | null) =>
      request<{ rlState: RLState }>("/api/rl/recompute", {
        method: "POST",
        body: { rlState, rlParams },
        timeoutMs: 15000,
        sessionId,
      }),
  },
}

type ArxivPaperPayload = {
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

interface HypothesisCodePayload {
  title: string
  statement: string
  nullHypothesis: string
  mechanism: string
  experimentalProtocol: string
  falsificationCriteria: string
  targetMetrics: string[]
}

interface DraftIteration {
  iteration: number
  strategy: string
  hypothesis: {
    title: string
    statement: string
    nullHypothesis: string
    mechanism: string
    falsificationCriteria: string
    citedArxivIds: string[]
  }
  sandboxSuccess: boolean
  stdout: string
  metrics: Record<string, number | string>
  reward: {
    total: number
    empiricalRigor: number
    novelty: number
    executionReliability: number
    effectMagnitude: number
    verdict: string
    critique: string
  }
}
