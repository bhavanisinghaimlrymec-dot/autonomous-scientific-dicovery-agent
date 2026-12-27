import { useEffect, useMemo, useState, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"
import { ExperimentPlot, HistoryChart, PolicyChart } from "@/components/charts/Charts"
import { PageHeader } from "@/components/layout/PageHeader"
import {
  CodeBlock,
  Definition,
  MarkdownView,
  MetricTable,
  Pager,
  PhaseNotice,
  StatusBadge,
  VerdictBadge,
} from "@/components/research/Blocks"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardBody, CardHeader } from "@/components/ui/card"
import { Callout, EmptyState } from "@/components/ui/feedback"
import { Field, Input, Select, Textarea } from "@/components/ui/field"
import { errorMessage } from "@/services/api"
import {
  applyRlParams,
  bootstrapSession,
  cancelActiveRun,
  executeIterationCode,
  refreshLiterature,
  repairIterationCode,
  runNextIteration,
  synthesizeReport,
} from "@/services/discovery"
import { strategyLabel, useWorkspace } from "@/store/workspace"
import {
  ARXIV_CATEGORIES,
  ARXIV_SORTS,
  type ArxivCategory,
  type ArxivSort,
  type RLHyperparams,
} from "@/types/api"
import {
  clipText,
  copyText,
  downloadText,
  formatDuration,
  formatMetric,
  formatScore,
  formatTime,
  sessionTitle,
} from "@/utils/format"
import { manuscriptMarkdown, statisticalMetrics } from "@/utils/normalize"

type TabId = "literature" | "policy" | "iterations" | "figures" | "manuscript"

const PAPERS_PER_PAGE = 5

const DEFAULT_RL: RLHyperparams = {
  explorationConstant: 0.45,
  temperature: 0.25,
  discountFactor: 0.9,
  weights: {
    empiricalRigor: 0.3,
    novelty: 0.25,
    executionReliability: 0.2,
    effectMagnitude: 0.25,
  },
}

export function ResearchPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const sessions = useWorkspace((state) => state.sessions)
  const activeSessionId = useWorkspace((state) => state.activeSessionId)
  const activeRunId = useWorkspace((state) => state.activeRunId)
  const storedFigures = useWorkspace((state) => state.figures)
  const catalog = useWorkspace((state) => state.catalog)
  const createSession = useWorkspace((state) => state.createSession)
  const removeSession = useWorkspace((state) => state.removeSession)
  const setActiveSession = useWorkspace((state) => state.setActiveSession)
  const attachFigure = useWorkspace((state) => state.attachFigure)
  const detachFigure = useWorkspace((state) => state.detachFigure)

  const session = useMemo(() => {
    if (id) return sessions.find((item) => item.id === id) ?? null
    return sessions.find((item) => item.id === activeSessionId) ?? sessions[0] ?? null
  }, [id, sessions, activeSessionId])

  useEffect(() => {
    if (id && session && activeSessionId !== session.id) {
      setActiveSession(session.id)
    }
  }, [id, session, activeSessionId, setActiveSession])

  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<ArxivCategory>("cs.LG")
  const [sortBy, setSortBy] = useState<ArxivSort>("relevance")
  const [maxResults, setMaxResults] = useState(8)
  const [formError, setFormError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabId>("iterations")
  const [paperPage, setPaperPage] = useState(1)
  const [selectedIterId, setSelectedIterId] = useState<string | null>(null)
  const [editingCode, setEditingCode] = useState(false)
  const [codeDraft, setCodeDraft] = useState("")
  const [codeRunning, setCodeRunning] = useState(false)
  const [rlDraft, setRlDraft] = useState<RLHyperparams>(DEFAULT_RL)
  const [rlSaving, setRlSaving] = useState(false)
  const [figureToAttach, setFigureToAttach] = useState("")

  useEffect(() => {
    setPaperPage(1)
    setEditingCode(false)
  }, [session?.id])

  useEffect(() => {
    if (!session) return
    const nextParams = session.rlParams ?? catalog?.defaultParams ?? DEFAULT_RL
    setRlDraft(nextParams)
  }, [session?.id, session?.rlParams, catalog?.defaultParams])

  useEffect(() => {
    if (!session?.iterations.length) {
      setSelectedIterId(null)
      return
    }
    const exists = session.iterations.some((item) => item.id === selectedIterId)
    if (!exists) {
      setSelectedIterId(session.iterations[session.iterations.length - 1].id)
    }
  }, [session?.iterations, selectedIterId])

  const selectedIteration = useMemo(() => {
    if (!session?.iterations.length) return null
    return session.iterations.find((item) => item.id === selectedIterId) ?? session.iterations[session.iterations.length - 1]
  }, [session, selectedIterId])

  useEffect(() => {
    setCodeDraft(selectedIteration?.code ?? "")
    setEditingCode(false)
  }, [selectedIteration?.id, selectedIteration?.code])

  const isRunningHere = Boolean(session && activeRunId === session.id)
  const anyRunning = Boolean(activeRunId)
  const usableIterations = session?.iterations.filter((item) => item.hypothesis && item.reward && item.sandbox) ?? []

  async function handleCreateSession(event: FormEvent) {
    event.preventDefault()
    const trimmed = query.trim()
    if (trimmed.length < 2 || trimmed.length > 500) {
      setFormError("Research inquiry must be between 2 and 500 characters.")
      return
    }
    setFormError(null)
    const clampedMax = Math.max(1, Math.min(15, Number(maxResults) || 8))
    const newId = createSession({ query: trimmed, category, sortBy, maxResults: clampedMax })
    setQuery("")
    navigate(`/research/${newId}`)
    try {
      await bootstrapSession(newId)
      toast.success("Session initialized with ArXiv papers and RL policy.")
      setTab("literature")
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function runAction(action: () => Promise<void>, successMessage: string) {
    try {
      await action()
      toast.success(successMessage)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function handleSaveRl(event: FormEvent) {
    event.preventDefault()
    if (!session) return
    setRlSaving(true)
    try {
      await applyRlParams(session.id, rlDraft)
      toast.success("Policy hyperparameters updated.")
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setRlSaving(false)
    }
  }

  async function handleRunCode() {
    if (!session || !selectedIteration) return
    setCodeRunning(true)
    try {
      const result = await executeIterationCode(session.id, selectedIteration.id, codeDraft)
      setEditingCode(false)
      toast[result.success ? "success" : "warning"](
        result.success ? "Sandbox execution succeeded." : "Sandbox execution failed or was blocked.",
      )
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setCodeRunning(false)
    }
  }

  async function handleRepairCode() {
    if (!session || !selectedIteration) return
    setCodeRunning(true)
    try {
      const result = await repairIterationCode(session.id, selectedIteration.id)
      toast[result.success ? "success" : "warning"](
        result.success ? "Repaired code ran successfully." : "Repaired code ran with errors.",
      )
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setCodeRunning(false)
    }
  }

  const totalPaperPages = Math.max(1, Math.ceil((session?.papers.length ?? 0) / PAPERS_PER_PAGE))
  const visiblePapers = (session?.papers ?? []).slice((paperPage - 1) * PAPERS_PER_PAGE, paperPage * PAPERS_PER_PAGE)
  const unattachedFigures = storedFigures.filter(
    (fig) => !session?.figures.some((attached) => attached.fileName === fig.analysis.fileName),
  )

  return (
    <div className="space-y-4">
      <PageHeader
        kicker="Research Workbench"
        title={session ? sessionTitle(session.query) : "Research sessions"}
        description="Formulate falsifiable hypotheses grounded in ArXiv preprints and figures, run isolated Python simulations, and synthesize manuscripts."
        actions={
          session ? (
            <>
              <Button
                variant="outline"
                disabled={anyRunning}
                onClick={() => runAction(() => refreshLiterature(session.id), "ArXiv papers refreshed.")}
              >
                Refresh ArXiv
              </Button>
              <Button
                variant="secondary"
                disabled={anyRunning}
                onClick={() =>
                  runAction(async () => {
                    await runNextIteration(session.id)
                    setTab("iterations")
                  }, "Iteration completed and scored.")
                }
              >
                Run Next Iteration
              </Button>
              <Button
                disabled={anyRunning || usableIterations.length === 0}
                onClick={() =>
                  runAction(async () => {
                    await synthesizeReport(session.id)
                    setTab("manuscript")
                  }, "Manuscript drafted.")
                }
              >
                Synthesize Manuscript
              </Button>
              {isRunningHere ? (
                <Button variant="destructive" onClick={cancelActiveRun}>
                  Cancel Run
                </Button>
              ) : null}
            </>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="New research session" description="Retrieves ArXiv papers and initializes the UCB1 bandit." />
            <CardBody>
              <form className="space-y-3" onSubmit={handleCreateSession}>
                <Field label="Research inquiry" error={formError ?? undefined} hint="2–500 characters">
                  <Textarea
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="e.g., Adaptive step-size scheduling in quantized federated optimization"
                    rows={3}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Category">
                    <Select value={category} onChange={(event) => setCategory(event.target.value as ArxivCategory)}>
                      {ARXIV_CATEGORIES.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Sort by">
                    <Select value={sortBy} onChange={(event) => setSortBy(event.target.value as ArxivSort)}>
                      {ARXIV_SORTS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="Max papers" hint="1 to 15 papers per session">
                  <Input
                    type="number"
                    min={1}
                    max={15}
                    value={maxResults}
                    onChange={(event) => setMaxResults(Number(event.target.value))}
                  />
                </Field>
                <Button className="w-full" type="submit" disabled={anyRunning}>
                  Create & Initialize Session
                </Button>
              </form>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`Saved sessions (${sessions.length})`} description="Stored locally in this browser." />
            <CardBody className="space-y-2">
              {sessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No sessions yet. Create one above to begin.</p>
              ) : (
                sessions.map((item) => {
                  const active = session?.id === item.id
                  return (
                    <div
                      key={item.id}
                      className={`rounded-md border p-2.5 ${active ? "border-primary/50 bg-muted/60" : "border-border bg-card"}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to={`/research/${item.id}`}
                          className="text-sm font-medium leading-snug hover:underline"
                          onClick={() => setActiveSession(item.id)}
                        >
                          {sessionTitle(item.query)}
                        </Link>
                        <StatusBadge status={item.status} />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>
                          {item.papers.length} papers · {item.iterations.length} iters
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={activeRunId === item.id}
                          onClick={() => {
                            removeSession(item.id)
                            if (id === item.id) navigate("/research")
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  )
                })
              )}
            </CardBody>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {!session ? (
            <EmptyState
              title="No session selected"
              body="Create a new research session on the left to retrieve ArXiv preprints, initialize the RL exploration bandit, and run Python experiments."
            />
          ) : (
            <>
              <PhaseNotice session={session} />
              {session.lastError ? (
                <Callout tone="danger" title="Session error">
                  {session.lastError}
                </Callout>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["iterations", `Iterations (${session.iterations.length})`],
                      ["literature", `Literature (${session.papers.length})`],
                      ["policy", "Policy & RL"],
                      ["figures", `Figures (${session.figures.length})`],
                      ["manuscript", session.manuscript ? "Manuscript Ready" : "Manuscript"],
                    ] as [TabId, string][]
                  ).map(([key, label]) => (
                    <Button
                      key={key}
                      size="sm"
                      variant={tab === key ? "default" : "ghost"}
                      onClick={() => setTab(key)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <StatusBadge status={session.status} />
                  <span>Updated {formatTime(session.updatedAt)}</span>
                </div>
              </div>

              {tab === "literature" ? (
                <Card>
                  <CardHeader
                    title="Retrieved ArXiv preprints"
                    description={`Query: "${session.query}" · Category: ${session.category}`}
                    actions={
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={anyRunning}
                        onClick={() => runAction(() => refreshLiterature(session.id), "ArXiv papers refreshed.")}
                      >
                        Refresh ArXiv
                      </Button>
                    }
                  />
                  <CardBody>
                    {session.papers.length === 0 ? (
                      <EmptyState
                        title="No papers retrieved yet"
                        body="Click Refresh ArXiv to fetch preprints matching your research inquiry."
                        action={
                          <Button
                            size="sm"
                            disabled={anyRunning}
                            onClick={() => runAction(() => bootstrapSession(session.id), "Session initialized.")}
                          >
                            Fetch Papers & Init Policy
                          </Button>
                        }
                      />
                    ) : (
                      <div className="space-y-3">
                        {visiblePapers.map((paper) => (
                          <article key={paper.arxivId} className="rounded-md border border-border p-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <h3 className="text-sm font-semibold leading-snug">{paper.title}</h3>
                              <Badge tone="info">{paper.primaryCategory}</Badge>
                            </div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              {paper.authors.slice(0, 4).join(", ")}
                              {paper.authors.length > 4 ? " et al." : ""} · arXiv:{paper.arxivId} ·{" "}
                              {paper.published.slice(0, 10)}
                            </div>
                            <p className="mt-2 text-sm text-muted-foreground">{clipText(paper.summary, 360)}</p>
                            <div className="mt-2 flex flex-wrap gap-3 text-xs">
                              <a className="font-medium underline" href={paper.absUrl} target="_blank" rel="noreferrer">
                                View Abstract
                              </a>
                              {paper.pdfUrl ? (
                                <a className="font-medium underline" href={paper.pdfUrl} target="_blank" rel="noreferrer">
                                  PDF
                                </a>
                              ) : null}
                            </div>
                          </article>
                        ))}
                        <Pager
                          page={paperPage}
                          pages={totalPaperPages}
                          total={session.papers.length}
                          onPage={setPaperPage}
                        />
                      </div>
                    )}
                  </CardBody>
                </Card>
              ) : null}

              {tab === "policy" ? (
                <div className="space-y-4">
                  <Card>
                    <CardHeader
                      title="Exploration policy (UCB1 + Softmax)"
                      description="Bandit state computed by the backend RL engine."
                      actions={
                        session.rlState ? (
                          <Badge tone="success">
                            Next: {strategyLabel(session.rlState.nextRecommended, catalog)}
                          </Badge>
                        ) : null
                      }
                    />
                    <CardBody>
                      {!session.rlState ? (
                        <EmptyState
                          title="Policy not initialized"
                          body="Initialize the session or save hyperparameters below to create the initial RL state."
                          action={
                            <Button
                              size="sm"
                              disabled={anyRunning}
                              onClick={() => runAction(() => bootstrapSession(session.id), "Policy initialized.")}
                            >
                              Initialize Policy
                            </Button>
                          }
                        />
                      ) : (
                        <div className="space-y-4">
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            <div className="rounded-md border border-border p-3">
                              <div className="text-[11px] uppercase text-muted-foreground">Iterations</div>
                              <div className="mt-1 font-mono text-lg">{session.rlState.totalIterations}</div>
                            </div>
                            <div className="rounded-md border border-border p-3">
                              <div className="text-[11px] uppercase text-muted-foreground">Cumulative Return</div>
                              <div className="mt-1 font-mono text-lg">{formatScore(session.rlState.cumulativeReturn)}</div>
                            </div>
                            <div className="col-span-2 rounded-md border border-border p-3 sm:col-span-1">
                              <div className="text-[11px] uppercase text-muted-foreground">Next Strategy</div>
                              <div className="mt-1 text-sm font-medium">
                                {strategyLabel(session.rlState.nextRecommended, catalog)}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                            <HistoryChart state={session.rlState} />
                            <PolicyChart state={session.rlState} />
                          </div>

                          <div className="overflow-x-auto rounded-md border border-border">
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Strategy</th>
                                  <th>Visits</th>
                                  <th>Mean Reward</th>
                                  <th>UCB Score</th>
                                  <th>Policy Prob</th>
                                </tr>
                              </thead>
                              <tbody>
                                {Object.values(session.rlState.strategies).map((st) => (
                                  <tr key={st.id}>
                                    <td className="font-medium">{st.label}</td>
                                    <td className="font-mono text-xs">{st.visits}</td>
                                    <td className="font-mono text-xs">{formatScore(st.meanReward)}</td>
                                    <td className="font-mono text-xs">{formatScore(st.ucbScore)}</td>
                                    <td className="font-mono text-xs">{formatScore(st.policyProb)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </CardBody>
                  </Card>

                  <Card>
                    <CardHeader title="RL hyperparameters" description="Tune UCB exploration, softmax temperature, and critic weights." />
                    <CardBody>
                      <form className="space-y-3" onSubmit={handleSaveRl}>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <Field label="Exploration (0–3)">
                            <Input
                              type="number"
                              step="0.05"
                              min={0}
                              max={3}
                              value={rlDraft.explorationConstant}
                              onChange={(event) =>
                                setRlDraft((prev) => ({ ...prev, explorationConstant: Number(event.target.value) }))
                              }
                            />
                          </Field>
                          <Field label="Temperature (0.05–2)">
                            <Input
                              type="number"
                              step="0.05"
                              min={0.05}
                              max={2}
                              value={rlDraft.temperature}
                              onChange={(event) =>
                                setRlDraft((prev) => ({ ...prev, temperature: Number(event.target.value) }))
                              }
                            />
                          </Field>
                          <Field label="Discount (0.1–1)">
                            <Input
                              type="number"
                              step="0.05"
                              min={0.1}
                              max={1}
                              value={rlDraft.discountFactor}
                              onChange={(event) =>
                                setRlDraft((prev) => ({ ...prev, discountFactor: Number(event.target.value) }))
                              }
                            />
                          </Field>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-4">
                          {(
                            [
                              ["empiricalRigor", "Rigor weight"],
                              ["novelty", "Novelty weight"],
                              ["executionReliability", "Reliability weight"],
                              ["effectMagnitude", "Effect weight"],
                            ] as const
                          ).map(([key, label]) => (
                            <Field key={key} label={label}>
                              <Input
                                type="number"
                                step="0.05"
                                min={0}
                                max={1}
                                value={rlDraft.weights[key]}
                                onChange={(event) =>
                                  setRlDraft((prev) => ({
                                    ...prev,
                                    weights: { ...prev.weights, [key]: Number(event.target.value) },
                                  }))
                                }
                              />
                            </Field>
                          ))}
                        </div>
                        <Button type="submit" loading={rlSaving}>
                          Apply & Recompute Policy
                        </Button>
                      </form>
                    </CardBody>
                  </Card>
                </div>
              ) : null}

              {tab === "iterations" ? (
                <Card>
                  <CardHeader
                    title="Experimental iterations"
                    description="Hypothesis generation, Python sandbox simulation, auto-repair, and critic evaluation."
                    actions={
                      <Button
                        size="sm"
                        disabled={anyRunning}
                        onClick={() => runAction(() => runNextIteration(session.id), "Iteration completed.")}
                      >
                        Run Next Iteration
                      </Button>
                    }
                  />
                  <CardBody>
                    {session.iterations.length === 0 ? (
                      <EmptyState
                        title="No iterations executed yet"
                        body="Click Run Next Iteration to generate a hypothesis, write Python simulation code, execute it in the sandbox, and score it with the critic."
                        action={
                          <Button
                            size="sm"
                            disabled={anyRunning}
                            onClick={() => runAction(() => runNextIteration(session.id), "Iteration completed.")}
                          >
                            Run First Iteration
                          </Button>
                        }
                      />
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap gap-1.5">
                          {session.iterations.map((iter) => (
                            <Button
                              key={iter.id}
                              size="sm"
                              variant={selectedIteration?.id === iter.id ? "default" : "outline"}
                              onClick={() => setSelectedIterId(iter.id)}
                            >
                              #{iter.iteration} · {iter.reward?.verdict || (iter.error ? "Error" : "Running")}
                            </Button>
                          ))}
                        </div>

                        {selectedIteration ? (
                          <div className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="text-xs text-muted-foreground">
                                  Iteration {selectedIteration.iteration} · {strategyLabel(selectedIteration.strategy, catalog)}
                                </div>
                                <h3 className="text-base font-semibold">
                                  {selectedIteration.hypothesis?.title || "Hypothesis pending"}
                                </h3>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <VerdictBadge verdict={selectedIteration.reward?.verdict} />
                                {selectedIteration.reward?.total != null ? (
                                  <Badge tone="info">Reward {formatScore(selectedIteration.reward.total)}</Badge>
                                ) : null}
                              </div>
                            </div>

                            {selectedIteration.hypothesis ? (
                              <Definition
                                items={[
                                  { label: "Statement", value: selectedIteration.hypothesis.statement },
                                  { label: "Null Hypothesis", value: selectedIteration.hypothesis.nullHypothesis },
                                  { label: "Mechanism", value: selectedIteration.hypothesis.mechanism },
                                  { label: "Novelty", value: selectedIteration.hypothesis.noveltyRationale },
                                  { label: "Protocol", value: selectedIteration.hypothesis.experimentalProtocol },
                                  { label: "Falsification", value: selectedIteration.hypothesis.falsificationCriteria },
                                  {
                                    label: "Cited ArXiv IDs",
                                    value: selectedIteration.hypothesis.citedArxivIds.join(", ") || "—",
                                  },
                                ]}
                              />
                            ) : null}

                            {selectedIteration.code ? (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                    Experiment Python Code
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => setEditingCode((value) => !value)}
                                    >
                                      {editingCode ? "Cancel Edit" : "Edit Code"}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      loading={codeRunning}
                                      onClick={handleRunCode}
                                    >
                                      Run in Sandbox
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      loading={codeRunning}
                                      onClick={handleRepairCode}
                                    >
                                      AI Repair Code
                                    </Button>
                                  </div>
                                </div>
                                {selectedIteration.codeRationale ? (
                                  <p className="text-xs text-muted-foreground">{selectedIteration.codeRationale}</p>
                                ) : null}
                                {selectedIteration.fixRationale ? (
                                  <Callout tone="warning" title="Auto-repair rationale">
                                    {selectedIteration.fixRationale}
                                  </Callout>
                                ) : null}
                                {editingCode ? (
                                  <Textarea
                                    className="min-h-64 font-mono text-xs"
                                    value={codeDraft}
                                    onChange={(event) => setCodeDraft(event.target.value)}
                                  />
                                ) : (
                                  <CodeBlock code={selectedIteration.code} label="sandbox/experiment.py" />
                                )}
                              </div>
                            ) : null}

                            {selectedIteration.sandbox ? (
                              <div className="space-y-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <StatusBadge status={selectedIteration.sandbox.success ? "completed" : "error"} />
                                  <span className="font-mono text-xs text-muted-foreground">
                                    Exit: {selectedIteration.sandbox.exitCode ?? "—"} · Duration:{" "}
                                    {formatDuration(selectedIteration.sandbox.durationMs)}
                                  </span>
                                  {selectedIteration.sandbox.blocked ? (
                                    <Badge tone="danger">Blocked: {selectedIteration.sandbox.blockReason}</Badge>
                                  ) : null}
                                </div>

                                <MetricTable metrics={selectedIteration.sandbox.metrics} />

                                {statisticalMetrics(selectedIteration.sandbox.metrics).length > 0 ? (
                                  <Callout tone="info" title="Statistical significance metrics detected">
                                    {statisticalMetrics(selectedIteration.sandbox.metrics)
                                      .map(([k, v]) => `${k}: ${formatMetric(v)}`)
                                      .join(" · ")}
                                  </Callout>
                                ) : null}

                                {selectedIteration.sandbox.plots.map((plot) => (
                                  <div key={plot.id} className="rounded-md border border-border p-3">
                                    <div className="mb-2 text-xs font-medium">{plot.title}</div>
                                    <ExperimentPlot plot={plot} />
                                  </div>
                                ))}

                                {selectedIteration.sandbox.stdout ? (
                                  <CodeBlock code={selectedIteration.sandbox.stdout} label="stdout" />
                                ) : null}
                                {selectedIteration.sandbox.stderr ? (
                                  <CodeBlock code={selectedIteration.sandbox.stderr} label="stderr" />
                                ) : null}
                              </div>
                            ) : null}

                            {selectedIteration.reward ? (
                              <div className="space-y-2 rounded-md border border-border p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="text-sm font-semibold">Critic Evaluation</div>
                                  <span className="text-xs text-muted-foreground">
                                    Scored {formatTime(selectedIteration.scoredAt)}
                                  </span>
                                </div>
                                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                                  <div className="rounded border border-border p-2">
                                    <div className="text-muted-foreground">Total</div>
                                    <div className="font-mono">{formatScore(selectedIteration.reward.total)}</div>
                                  </div>
                                  <div className="rounded border border-border p-2">
                                    <div className="text-muted-foreground">Rigor</div>
                                    <div className="font-mono">{formatScore(selectedIteration.reward.empiricalRigor)}</div>
                                  </div>
                                  <div className="rounded border border-border p-2">
                                    <div className="text-muted-foreground">Novelty</div>
                                    <div className="font-mono">{formatScore(selectedIteration.reward.novelty)}</div>
                                  </div>
                                  <div className="rounded border border-border p-2">
                                    <div className="text-muted-foreground">Reliability</div>
                                    <div className="font-mono">
                                      {formatScore(selectedIteration.reward.executionReliability)}
                                    </div>
                                  </div>
                                  <div className="rounded border border-border p-2">
                                    <div className="text-muted-foreground">Effect</div>
                                    <div className="font-mono">{formatScore(selectedIteration.reward.effectMagnitude)}</div>
                                  </div>
                                </div>
                                <p className="text-sm text-muted-foreground">{selectedIteration.reward.critique}</p>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </CardBody>
                </Card>
              ) : null}

              {tab === "figures" ? (
                <Card>
                  <CardHeader
                    title="Attached multimodal figures"
                    description="Up to 5 figure analyses are passed to hypothesis generation and manuscript synthesis."
                    actions={
                      <Link className="text-xs font-medium underline" to="/figures">
                        Analyze New Figure
                      </Link>
                    }
                  />
                  <CardBody className="space-y-4">
                    {unattachedFigures.length > 0 ? (
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-[220px] flex-1">
                          <Field label="Attach analyzed figure from library">
                            <Select value={figureToAttach} onChange={(event) => setFigureToAttach(event.target.value)}>
                              <option value="">Select an analyzed figure...</option>
                              {unattachedFigures.map((fig) => (
                                <option key={fig.id} value={fig.id}>
                                  {fig.fileName}
                                </option>
                              ))}
                            </Select>
                          </Field>
                        </div>
                        <Button
                          size="sm"
                          disabled={!figureToAttach}
                          onClick={() => {
                            if (attachFigure(figureToAttach, session.id)) {
                              setFigureToAttach("")
                              toast.success("Figure attached to session.")
                            }
                          }}
                        >
                          Attach Figure
                        </Button>
                      </div>
                    ) : null}

                    {session.figures.length === 0 ? (
                      <EmptyState
                        title="No figures attached"
                        body="Upload and analyze charts, microscopy images, or tables on the Figures page, then attach them here."
                        action={
                          <Link to="/figures">
                            <Button size="sm" variant="outline">
                              Open Figures Analyzer
                            </Button>
                          </Link>
                        }
                      />
                    ) : (
                      <div className="space-y-3">
                        {session.figures.map((fig) => (
                          <div key={fig.fileName} className="space-y-2 rounded-md border border-border p-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-mono text-xs font-semibold">{fig.fileName}</div>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => detachFigure(session.id, fig.fileName)}
                              >
                                Detach
                              </Button>
                            </div>
                            <Definition
                              items={[
                                { label: "Summary", value: fig.summary },
                                { label: "Variables", value: fig.extractedVariables.join(", ") },
                                { label: "Key Trends", value: fig.keyTrends.join("; ") },
                                { label: "Candidate Equations", value: fig.candidateEquations.join("; ") },
                              ]}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </CardBody>
                </Card>
              ) : null}

              {tab === "manuscript" ? (
                <Card>
                  <CardHeader
                    title="Synthesized research manuscript"
                    description="Grounded strictly in retrieved ArXiv references and executed simulation outputs."
                    actions={
                      session.manuscript ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              await copyText(manuscriptMarkdown(session.manuscript!))
                              toast.success("Markdown copied to clipboard.")
                            }}
                          >
                            Copy Markdown
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              downloadText(
                                "manuscript.md",
                                manuscriptMarkdown(session.manuscript!),
                                "text/markdown;charset=utf-8",
                              )
                            }
                          >
                            Download .md
                          </Button>
                          {session.manuscript.bibtex ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                downloadText("references.bib", session.manuscript!.bibtex, "text/plain;charset=utf-8")
                              }
                            >
                              Download .bib
                            </Button>
                          ) : null}
                        </>
                      ) : null
                    }
                  />
                  <CardBody>
                    {!session.manuscript ? (
                      <EmptyState
                        title="No manuscript generated yet"
                        body="Complete at least one experimental iteration, then click Synthesize Manuscript."
                        action={
                          <Button
                            size="sm"
                            disabled={anyRunning || usableIterations.length === 0}
                            onClick={() => runAction(() => synthesizeReport(session.id), "Manuscript drafted.")}
                          >
                            Synthesize Manuscript
                          </Button>
                        }
                      />
                    ) : (
                      <article className="space-y-6">
                        <header className="border-b border-border pb-4">
                          <h2 className="text-2xl font-semibold tracking-tight">{session.manuscript.title}</h2>
                          {session.manuscript.subtitle ? (
                            <p className="mt-1 text-base text-muted-foreground">{session.manuscript.subtitle}</p>
                          ) : null}
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {session.manuscript.keywords.map((kw) => (
                              <Badge key={kw}>{kw}</Badge>
                            ))}
                          </div>
                        </header>

                        <section>
                          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Abstract
                          </h3>
                          <MarkdownView text={session.manuscript.abstract} />
                        </section>

                        {session.manuscript.sections.map((section) => (
                          <section key={section.heading}>
                            <h3 className="mb-2 text-lg font-semibold tracking-tight">{section.heading}</h3>
                            <MarkdownView text={section.content} />
                          </section>
                        ))}

                        {session.manuscript.references.length > 0 ? (
                          <section>
                            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                              References
                            </h3>
                            <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                              {session.manuscript.references.map((ref) => (
                                <li key={`${ref.arxivId}-${ref.citation}`}>
                                  {ref.citation}{" "}
                                  {ref.url ? (
                                    <a className="underline" href={ref.url} target="_blank" rel="noreferrer">
                                      arXiv:{ref.arxivId}
                                    </a>
                                  ) : null}
                                </li>
                              ))}
                            </ol>
                          </section>
                        ) : null}

                        {session.manuscript.bibtex ? (
                          <CodeBlock code={session.manuscript.bibtex} label="references.bib" />
                        ) : null}
                      </article>
                    )}
                  </CardBody>
                </Card>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
