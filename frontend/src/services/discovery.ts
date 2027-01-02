import { api, ApiError, errorMessage } from "@/services/api"
import { useWorkspace } from "@/store/workspace"
import type { Hypothesis, ResearchSession, StrategyId, RLHyperparams } from "@/types/api"
import {
  asFigureIn,
  asPaperIn,
  normalizeHypothesis,
  normalizeManuscript,
  normalizeParams,
  normalizeReward,
  normalizeSandbox,
  normalizeState,
  sanitizeMetrics,
  toPriorIteration,
} from "@/utils/normalize"

let activeController: AbortController | null = null

export function cancelActiveRun() {
  activeController?.abort()
}

function beginAbortScope() {
  activeController = new AbortController()
  return activeController.signal
}

function endAbortScope() {
  activeController = null
}

function requireSession(id: string) {
  const session = useWorkspace.getState().sessions.find((item) => item.id === id)
  if (!session) throw new ApiError("This session is no longer available.", 0)
  return session
}

function touch(id: string, recipe: (session: ResearchSession) => ResearchSession) {
  useWorkspace.getState().patchSession(id, (session) => ({
    ...recipe(session),
    updatedAt: new Date().toISOString(),
  }))
}

function isCancel(error: unknown) {
  return error instanceof ApiError && error.status === 0 && error.message === "Request cancelled."
}

export async function bootstrapSession(sessionId: string) {
  const existing = requireSession(sessionId)
  const store = useWorkspace.getState()
  if (store.activeRunId) throw new ApiError("Another session is already running.", 0)
  store.setActiveRun(sessionId)
  const signal = beginAbortScope()
  touch(sessionId, (session) => ({ ...session, status: "running", runPhase: "literature", lastError: null }))
  const errors: string[] = []
  let papers = existing.papers
  let literatureFetched = existing.literatureFetched
  let rlParams = existing.rlParams
  let rlState = existing.rlState

  try {
    try {
      const search = await api.arxiv.search(
        {
          q: existing.query,
          category: existing.category,
          maxResults: existing.maxResults,
          sortBy: existing.sortBy,
        },
        sessionId,
        signal,
      )
      papers = Array.isArray(search.papers) ? search.papers : []
      literatureFetched = true
    } catch (error) {
      if (isCancel(error)) throw error
      errors.push(errorMessage(error))
    }

    touch(sessionId, (session) => ({ ...session, runPhase: "policy", papers, literatureFetched }))
    try {
      const init = await api.rl.init(existing.rlParams ?? undefined, sessionId, signal)
      rlParams = normalizeParams(init.rlParams)
      rlState = normalizeState(init.rlState)
    } catch (error) {
      if (isCancel(error)) throw error
      errors.push(errorMessage(error))
    }

    touch(sessionId, (session) => ({
      ...session,
      papers,
      literatureFetched,
      rlParams,
      rlState,
      status: errors.length ? "error" : "ready",
      runPhase: null,
      lastError: errors.join(" "),
    }))
    if (errors.length) throw new ApiError(errors.join(" "), 0)
  } catch (error) {
    if (isCancel(error)) {
      touch(sessionId, (session) => ({ ...session, status: "ready", runPhase: null, lastError: "Run cancelled." }))
    }
    throw error
  } finally {
    endAbortScope()
    useWorkspace.getState().setActiveRun(null)
  }
}

export async function refreshLiterature(sessionId: string) {
  const session = requireSession(sessionId)
  const store = useWorkspace.getState()
  if (store.activeRunId) throw new ApiError("Another session is already running.", 0)
  store.setActiveRun(sessionId)
  const signal = beginAbortScope()
  touch(sessionId, (item) => ({ ...item, status: "running", runPhase: "literature", lastError: null }))
  try {
    const search = await api.arxiv.search(
      { q: session.query, category: session.category, maxResults: session.maxResults, sortBy: session.sortBy },
      sessionId,
      signal,
    )
    touch(sessionId, (item) => ({
      ...item,
      papers: Array.isArray(search.papers) ? search.papers : [],
      literatureFetched: true,
      status: "ready",
      runPhase: null,
      lastError: null,
    }))
  } catch (error) {
    const message = isCancel(error) ? "Run cancelled." : errorMessage(error)
    touch(sessionId, (item) => ({
      ...item,
      status: isCancel(error) ? "ready" : "error",
      runPhase: null,
      lastError: message,
    }))
    throw error
  } finally {
    endAbortScope()
    useWorkspace.getState().setActiveRun(null)
  }
}

export async function runNextIteration(sessionId: string, options: { autoRepair?: boolean } = {}) {
  const store = useWorkspace.getState()
  if (store.activeRunId) throw new ApiError("Another session is already running.", 0)
  store.setActiveRun(sessionId)
  const signal = beginAbortScope()
  let recordId: string | null = null
  try {
    touch(sessionId, (session) => ({ ...session, status: "running", runPhase: "policy", lastError: null }))
    let session = requireSession(sessionId)
    if (!session.rlState || !session.rlParams) {
      const init = await api.rl.init(session.rlParams ?? undefined, sessionId, signal)
      const rlParams = normalizeParams(init.rlParams)
      const rlState = normalizeState(init.rlState)
      if (!rlParams || !rlState) throw new ApiError("Policy initialization returned an incomplete state.", 502)
      touch(sessionId, (item) => ({ ...item, rlParams, rlState }))
    }
    touch(sessionId, (item) => ({ ...item, runPhase: "hypothesis" }))
    session = requireSession(sessionId)
    const rlState = session.rlState
    const rlParams = session.rlParams
    if (!rlState || !rlParams) throw new ApiError("RL state is unavailable.", 0)
    const strategy = rlState.nextRecommended
    const iteration = (rlState.totalIterations ?? 0) + 1
    const priorIterations = session.iterations
      .filter((item) => item.hypothesis && item.reward && item.reward.total != null)
      .slice(-4)
      .map((item) =>
        toPriorIteration({
          iteration: item.iteration,
          strategy: item.strategy,
          hypothesisTitle: item.hypothesis?.title ?? "",
          verdict: item.reward?.verdict ?? "",
          reward: item.reward?.total ?? 0,
          critique: item.reward?.critique ?? "",
          metrics: item.sandbox?.metrics ?? {},
        }),
      )

    const hypothesized = await api.agent.hypothesize(
      {
        query: session.query.slice(0, 500),
        iteration,
        strategy,
        papers: session.papers.slice(0, 4).map(compactPaper),
        figures: session.figures.slice(0, 3).map(asFigureIn),
        priorIterations,
      },
      sessionId,
      signal,
    )
    const hypothesis = normalizeHypothesis(hypothesized.hypothesis, iteration, strategy)
    recordId = crypto.randomUUID()
    const createdId = recordId
    touch(sessionId, (item) => ({
      ...item,
      runPhase: "code",
      iterations: [
        ...item.iterations,
        {
          id: createdId,
          iteration,
          strategy,
          hypothesis,
          code: null,
          codeRationale: null,
          fixRationale: null,
          sandbox: null,
          reward: null,
          scoredAt: null,
          startedAt: new Date().toISOString(),
          finishedAt: null,
          error: null,
        },
      ],
    }))

    const generated = await api.agent.generateCode(
      {
        query: session.query.slice(0, 500),
        strategy,
        hypothesis: hypothesisPayload(hypothesis),
      },
      sessionId,
      signal,
    )
    if (!generated.code) throw new ApiError("The model response did not include executable code.", 502)
    let code = generated.code.slice(0, 40000)
    useWorkspace.getState().updateIteration(sessionId, createdId, {
      code,
      codeRationale: generated.rationale ?? "",
    })
    touch(sessionId, (item) => ({ ...item, runPhase: "sandbox" }))

    let sandbox = normalizeSandbox(
      await api.sandbox.execute(code, sessionId, signal, {
        experimentName: hypothesis.title,
        hypothesisId: hypothesis.dbId,
      }),
    )
    if (options.autoRepair && !sandbox.success && !sandbox.blocked) {
      touch(sessionId, (item) => ({ ...item, runPhase: "repair" }))
      const errorOutput = (sandbox.stderr || sandbox.blockReason || "Execution failed.").slice(0, 8000)
      const fixed = await api.agent.fixCode(
        {
          code,
          errorOutput,
          hypothesisTitle: hypothesis.title.slice(0, 400),
        },
        sessionId,
        signal,
      )
      if (!fixed.code) throw new ApiError("The repair response did not include code.", 502)
      code = fixed.code.slice(0, 40000)
      useWorkspace.getState().updateIteration(sessionId, createdId, {
        code,
        fixRationale: fixed.rationale ?? "",
      })
      touch(sessionId, (item) => ({ ...item, runPhase: "sandbox" }))
      sandbox = normalizeSandbox(
        await api.sandbox.execute(code, sessionId, signal, {
          experimentName: `${hypothesis.title} (repaired)`,
          hypothesisId: hypothesis.dbId,
        }),
      )
    }
    useWorkspace.getState().updateIteration(sessionId, createdId, { sandbox })
    touch(sessionId, (item) => ({ ...item, runPhase: "critic" }))

    const current = requireSession(sessionId)
    const evaluation = await api.agent.evaluateRl(
      {
        query: current.query.slice(0, 500),
        strategy,
        hypothesis: {
          title: hypothesis.title.slice(0, 500),
          statement: hypothesis.statement.slice(0, 2000),
          falsificationCriteria: hypothesis.falsificationCriteria.slice(0, 1500),
          noveltyRationale: hypothesis.noveltyRationale.slice(0, 1500),
        },
        sandboxResult: {
          success: sandbox.success,
          blocked: sandbox.blocked,
          stdout: sandbox.stdout.slice(0, 12000),
          stderr: sandbox.stderr.slice(0, 4000),
          metrics: sanitizeMetrics(sandbox.metrics),
          plotCount: Math.min(50, sandbox.plots.length),
        },
        rlState,
        rlParams,
      },
      sessionId,
      signal,
    )
    const reward = normalizeReward(evaluation.reward)
    const nextState = normalizeState(evaluation.nextState)
    if (!nextState) throw new ApiError("The critic response did not include the next policy state.", 502)
    useWorkspace.getState().updateIteration(sessionId, createdId, {
      reward,
      scoredAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      error: sandbox.success ? null : sandbox.stderr || sandbox.blockReason || "Sandbox run did not succeed.",
    })
    touch(sessionId, (item) => ({
      ...item,
      rlState: nextState,
      status: "ready",
      runPhase: null,
      lastError: null,
    }))
  } catch (error) {
    const cancelled = isCancel(error)
    const message = cancelled ? "Run cancelled." : errorMessage(error)
    const current = useWorkspace.getState().sessions.find((item) => item.id === sessionId)
    if (current) {
      touch(sessionId, (item) => ({
        ...item,
        status: cancelled ? "ready" : "error",
        runPhase: null,
        lastError: message,
        iterations: item.iterations.map((iteration) =>
          iteration.id === recordId && !iteration.finishedAt
            ? { ...iteration, error: message, finishedAt: new Date().toISOString() }
            : iteration,
        ),
      }))
    }
    throw error
  } finally {
    endAbortScope()
    useWorkspace.getState().setActiveRun(null)
  }
}

export async function synthesizeReport(sessionId: string) {
  const session = requireSession(sessionId)
  const usable = session.iterations.filter((item) => item.hypothesis && item.reward && item.sandbox)
  if (!usable.length) throw new ApiError("Synthesis needs at least one iteration with a hypothesis, sandbox result, and critic reward.", 0)
  const store = useWorkspace.getState()
  if (store.activeRunId) throw new ApiError("Another session is already running.", 0)
  store.setActiveRun(sessionId)
  const signal = beginAbortScope()
  touch(sessionId, (item) => ({ ...item, status: "running", runPhase: "manuscript", lastError: null }))
  try {
    const response = await api.agent.synthesizeDraft(
      {
        query: session.query.slice(0, 500),
        papers: session.papers.slice(0, 6).map(compactPaper),
        figures: session.figures.slice(0, 3).map(asFigureIn),
        cumulativeReturn: session.rlState?.cumulativeReturn ?? 0,
        iterations: usable.slice(-30).map((item) => ({
          iteration: item.iteration,
          strategy: item.strategy.slice(0, 80),
          hypothesis: {
            title: (item.hypothesis?.title ?? "").slice(0, 500),
            statement: (item.hypothesis?.statement ?? "").slice(0, 2000),
            nullHypothesis: (item.hypothesis?.nullHypothesis ?? "").slice(0, 1500),
            mechanism: (item.hypothesis?.mechanism ?? "").slice(0, 2000),
            falsificationCriteria: (item.hypothesis?.falsificationCriteria ?? "").slice(0, 1500),
            citedArxivIds: (item.hypothesis?.citedArxivIds ?? []).slice(0, 20),
          },
          sandboxSuccess: Boolean(item.sandbox?.success),
          stdout: (item.sandbox?.stdout ?? "").slice(0, 4000),
          metrics: sanitizeMetrics(item.sandbox?.metrics ?? {}),
          reward: {
            total: item.reward?.total ?? 0,
            empiricalRigor: item.reward?.empiricalRigor ?? 0,
            novelty: item.reward?.novelty ?? 0,
            executionReliability: item.reward?.executionReliability ?? 0,
            effectMagnitude: item.reward?.effectMagnitude ?? 0,
            verdict: (item.reward?.verdict ?? "").slice(0, 40),
            critique: (item.reward?.critique ?? "").slice(0, 2000),
          },
        })),
      },
      sessionId,
      signal,
    )
    touch(sessionId, (item) => ({
      ...item,
      manuscript: normalizeManuscript(response.manuscript),
      status: "completed",
      runPhase: null,
      lastError: null,
    }))
  } catch (error) {
    const cancelled = isCancel(error)
    touch(sessionId, (item) => ({
      ...item,
      status: cancelled ? "ready" : "error",
      runPhase: null,
      lastError: cancelled ? "Run cancelled." : errorMessage(error),
    }))
    throw error
  } finally {
    endAbortScope()
    useWorkspace.getState().setActiveRun(null)
  }
}

export async function applyRlParams(sessionId: string, rlParams: RLHyperparams) {
  const session = requireSession(sessionId)
  if (session.rlState) {
    const response = await api.rl.recompute(session.rlState, rlParams, sessionId)
    const rlState = normalizeState(response.rlState)
    if (!rlState) throw new ApiError("Recompute did not return a policy state.", 502)
    touch(sessionId, (item) => ({ ...item, rlParams, rlState, lastError: null }))
    return
  }
  const response = await api.rl.init(rlParams, sessionId)
  const nextParams = normalizeParams(response.rlParams)
  const rlState = normalizeState(response.rlState)
  if (!nextParams || !rlState) throw new ApiError("Policy initialization returned an incomplete state.", 502)
  touch(sessionId, (item) => ({ ...item, rlParams: nextParams, rlState, lastError: null }))
}

export async function executeIterationCode(sessionId: string, iterationId: string, code: string) {
  const session = requireSession(sessionId)
  const iteration = session.iterations.find((item) => item.id === iterationId)
  const sandbox = normalizeSandbox(
    await api.sandbox.execute(code.slice(0, 40000), sessionId, undefined, {
      experimentName: iteration?.hypothesis?.title,
      hypothesisId: iteration?.hypothesis?.dbId,
    }),
  )
  useWorkspace.getState().updateIteration(sessionId, iterationId, {
    code,
    sandbox,
    finishedAt: iteration?.finishedAt ?? new Date().toISOString(),
    error: sandbox.success ? null : sandbox.stderr || sandbox.blockReason || "Sandbox run did not succeed.",
  })
  return sandbox
}

export async function repairIterationCode(sessionId: string, iterationId: string) {
  const session = requireSession(sessionId)
  const iteration = session.iterations.find((item) => item.id === iterationId)
  if (!iteration?.code) throw new ApiError("This iteration has no code to repair.", 0)
  const errorOutput = (iteration.sandbox?.stderr || iteration.sandbox?.blockReason || iteration.error || "Execution failed.").slice(0, 8000)
  const fixed = await api.agent.fixCode(
    {
      code: iteration.code.slice(0, 40000),
      errorOutput,
      hypothesisTitle: iteration.hypothesis?.title.slice(0, 400),
    },
    sessionId,
  )
  if (!fixed.code) throw new ApiError("The repair response did not include code.", 502)
  const repairedCode = fixed.code.slice(0, 40000)
  const sandbox = normalizeSandbox(
    await api.sandbox.execute(repairedCode, sessionId, undefined, {
      experimentName: iteration.hypothesis?.title ? `${iteration.hypothesis.title} (repaired)` : undefined,
      hypothesisId: iteration.hypothesis?.dbId,
    }),
  )
  useWorkspace.getState().updateIteration(sessionId, iterationId, {
    code: repairedCode,
    fixRationale: fixed.rationale ?? "",
    sandbox,
    finishedAt: iteration.finishedAt ?? new Date().toISOString(),
    error: sandbox.success ? null : sandbox.stderr || sandbox.blockReason || "Sandbox run did not succeed.",
  })
  return sandbox
}

function compactPaper(paper: ReturnType<typeof asPaperIn>) {
  const normalized = asPaperIn(paper)
  return {
    ...normalized,
    summary: normalized.summary.slice(0, 500),
  }
}

function hypothesisPayload(hypothesis: Hypothesis) {
  return {
    title: hypothesis.title.slice(0, 500),
    statement: hypothesis.statement.slice(0, 2000),
    nullHypothesis: hypothesis.nullHypothesis.slice(0, 1500),
    mechanism: hypothesis.mechanism.slice(0, 2000),
    experimentalProtocol: hypothesis.experimentalProtocol.slice(0, 2000),
    falsificationCriteria: hypothesis.falsificationCriteria.slice(0, 1500),
    targetMetrics: hypothesis.targetMetrics.slice(0, 20),
  }
}

export function phaseLabel(phase: ResearchSession["runPhase"]) {
  switch (phase) {
    case "literature":
      return "Finding research papers"
    case "policy":
      return "Preparing experiment plan"
    case "hypothesis":
      return "Generating hypothesis"
    case "code":
      return "Writing Python experiment"
    case "sandbox":
      return "Running Python code"
    case "repair":
      return "Fixing code error"
    case "critic":
      return "Evaluating results"
    case "manuscript":
      return "Writing research paper"
    default:
      return "Idle"
  }
}

export type { StrategyId }
