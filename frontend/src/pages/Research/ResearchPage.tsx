import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react"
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
import { api, errorMessage } from "@/services/api"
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
  type StoredFigure,
} from "@/types/api"
import {
  clipText,
  copyText,
  downloadText,
  formatDuration,
  formatMetric,
  formatScore,
  sessionTitle,
} from "@/utils/format"
import { manuscriptMarkdown, normalizeAnalysis, statisticalMetrics } from "@/utils/normalize"

type TabId = "literature" | "experiments" | "paper" | "policy"

const PAPERS_PER_PAGE = 4
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"] as const)
type AllowedMime = "image/png" | "image/jpeg" | "image/webp"

const SAMPLE_TOPICS = [
  "Transformer attention efficiency",
  "Adaptive learning rate optimization",
  "Federated learning privacy",
]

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
  const catalog = useWorkspace((state) => state.catalog)
  const createSession = useWorkspace((state) => state.createSession)
  const removeSession = useWorkspace((state) => state.removeSession)
  const setActiveSession = useWorkspace((state) => state.setActiveSession)
  const addFigure = useWorkspace((state) => state.addFigure)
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
  const [category, setCategory] = useState<ArxivCategory>("all")
  const [sortBy, setSortBy] = useState<ArxivSort>("relevance")
  const [maxResults, setMaxResults] = useState(4)
  const [formError, setFormError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabId>("literature")
  const [paperPage, setPaperPage] = useState(1)
  const [selectedIterId, setSelectedIterId] = useState<string | null>(null)
  const [autoRepair, setAutoRepair] = useState(false)
  const [editingCode, setEditingCode] = useState(false)
  const [codeDraft, setCodeDraft] = useState("")
  const [codeRunning, setCodeRunning] = useState(false)
  const [rlDraft, setRlDraft] = useState<RLHyperparams>(DEFAULT_RL)
  const [rlSaving, setRlSaving] = useState(false)

  // Quick inline figure upload state
  const [figFile, setFigFile] = useState<File | null>(null)
  const [figContext, setFigContext] = useState("")
  const [figUploading, setFigUploading] = useState(false)

  useEffect(() => {
    setPaperPage(1)
    setEditingCode(false)
    if (session?.manuscript) setTab("paper")
    else if (session?.iterations.length) setTab("experiments")
    else setTab("literature")
  }, [session?.id])

  useEffect(() => {
    if (!session) return
    setRlDraft(session.rlParams ?? catalog?.defaultParams ?? DEFAULT_RL)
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
      setFormError("Please enter a short research topic (2–500 characters).")
      return
    }
    setFormError(null)
    const clampedMax = Math.max(1, Math.min(15, Number(maxResults) || 4))
    const newId = createSession({ query: trimmed, category, sortBy, maxResults: clampedMax })
    setQuery("")
    navigate(`/research/${newId}`)
    try {
      await bootstrapSession(newId)
      toast.success("Papers loaded! Continue to Step 2 to run an experiment.")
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

  async function handleRunCode() {
    if (!session || !selectedIteration) return
    setCodeRunning(true)
    try {
      const result = await executeIterationCode(session.id, selectedIteration.id, codeDraft)
      setEditingCode(false)
      toast[result.success ? "success" : "warning"](
        result.success ? "Python code ran cleanly." : "Python code ran with errors.",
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
        result.success ? "Fixed code ran cleanly." : "Fixed code still had errors.",
      )
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setCodeRunning(false)
    }
  }

  async function handleSaveRl(event: FormEvent) {
    event.preventDefault()
    if (!session) return
    setRlSaving(true)
    try {
      await applyRlParams(session.id, rlDraft)
      toast.success("RL settings updated.")
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setRlSaving(false)
    }
  }

  function handleFigurePick(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0] ?? null
    if (picked && !ALLOWED_MIME.has(picked.type as AllowedMime)) {
      toast.error("Please select a PNG, JPEG, or WebP image.")
      setFigFile(null)
      return
    }
    setFigFile(picked)
  }

  async function handleAnalyzeAndAttach(event: FormEvent) {
    event.preventDefault()
    if (!session || !figFile) return
    setFigUploading(true)
    try {
      const base64Data = await readAsBase64(figFile)
      if (base64Data.length < 10 || base64Data.length > 8_000_000) {
        throw new Error("Image is too large (max ~5.8 MB).")
      }
      const response = await api.agent.analyzeFigure(
        {
          fileName: figFile.name.slice(0, 200),
          mimeType: figFile.type as AllowedMime,
          base64Data,
          researchContext: figContext.trim().slice(0, 1000) || undefined,
        },
        session.id,
      )
      const analysis = normalizeAnalysis(response.analysis, figFile.name.slice(0, 200))
      const entry: StoredFigure = {
        id: crypto.randomUUID(),
        fileName: analysis.fileName,
        mimeType: figFile.type as AllowedMime,
        researchContext: figContext.trim().slice(0, 1000),
        analysis,
        sessionId: null,
        analyzedAt: new Date().toISOString(),
      }
      addFigure(entry)
      attachFigure(entry.id, session.id)
      setFigFile(null)
      setFigContext("")
      toast.success(`Analyzed and attached ${analysis.fileName}.`)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setFigUploading(false)
    }
  }

  const totalPaperPages = Math.max(1, Math.ceil((session?.papers.length ?? 0) / PAPERS_PER_PAGE))
  const visiblePapers = (session?.papers ?? []).slice((paperPage - 1) * PAPERS_PER_PAGE, paperPage * PAPERS_PER_PAGE)

  return (
    <div className="space-y-4">
      <PageHeader
        kicker="Research Workbench"
        title={session ? sessionTitle(session.query) : "Start a Research Project"}
        description="Follow the 3 simple steps: gather papers, run an experiment, and generate your draft paper."
        actions={
          isRunningHere ? (
            <Button variant="destructive" onClick={cancelActiveRun}>
              Stop Running
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="Start New Project" description="Uses free ArXiv search (0 AI quota)." />
            <CardBody>
              <form className="space-y-3" onSubmit={handleCreateSession}>
                <Field label="What do you want to research?" error={formError ?? undefined}>
                  <Textarea
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="e.g., Transformer attention efficiency"
                    rows={2}
                  />
                </Field>
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_TOPICS.map((topic) => (
                    <button
                      key={topic}
                      type="button"
                      className="rounded border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() => setQuery(topic)}
                    >
                      {topic}
                    </button>
                  ))}
                </div>
                <details className="rounded-md border border-border px-3 py-2">
                  <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                    More options (Category, Max papers: {maxResults})
                  </summary>
                  <div className="mt-3 space-y-2.5">
                    <Field label="Category">
                      <Select value={category} onChange={(event) => setCategory(event.target.value as ArxivCategory)}>
                        {ARXIV_CATEGORIES.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Sort">
                        <Select value={sortBy} onChange={(event) => setSortBy(event.target.value as ArxivSort)}>
                          {ARXIV_SORTS.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Max papers">
                        <Input
                          type="number"
                          min={1}
                          max={15}
                          value={maxResults}
                          onChange={(event) => setMaxResults(Number(event.target.value))}
                        />
                      </Field>
                    </div>
                  </div>
                </details>
                <Button className="w-full" type="submit" disabled={anyRunning}>
                  Start Research
                </Button>
              </form>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`Saved Projects (${sessions.length})`} />
            <CardBody className="space-y-2">
              {sessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No saved projects yet.</p>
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
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>
                          {item.papers.length} papers · {item.iterations.length} runs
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
              title="Ready to start"
              body="Type a research topic on the left (or click one of the example chips) and press Start Research."
            />
          ) : (
            <>
              <PhaseNotice session={session} />
              {session.lastError ? (
                <Callout tone="danger" title="Something went wrong">
                  {session.lastError}
                </Callout>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["literature", `1. Papers (${session.papers.length})`],
                      ["experiments", `2. Experiments (${session.iterations.length})`],
                      ["paper", session.manuscript ? "3. Paper (Ready)" : "3. Write Paper"],
                      ["policy", "RL Stats"],
                    ] as [TabId, string][]
                  ).map(([key, label]) => (
                    <Button key={key} size="sm" variant={tab === key ? "default" : "ghost"} onClick={() => setTab(key)}>
                      {label}
                    </Button>
                  ))}
                </div>
                <StatusBadge status={session.status} />
              </div>

              {tab === "literature" ? (
                <div className="space-y-4">
                  <Card>
                    <CardHeader
                      title="Step 1: Background Papers"
                      description="Papers from ArXiv give the AI real citations for your experiment."
                      actions={
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={anyRunning}
                            onClick={() => runAction(() => refreshLiterature(session.id), "Papers refreshed.")}
                          >
                            Refresh Papers
                          </Button>
                          <Button size="sm" onClick={() => setTab("experiments")}>
                            Next: Run Experiment →
                          </Button>
                        </div>
                      }
                    />
                    <CardBody>
                      {session.papers.length === 0 ? (
                        <EmptyState
                          title="No papers found yet"
                          body="Try refreshing with a shorter 2–3 word topic, or continue straight to Step 2 — experiments still work from first principles."
                          action={
                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={anyRunning}
                                onClick={() => runAction(() => bootstrapSession(session.id), "Papers checked.")}
                              >
                                Retry Paper Search
                              </Button>
                              <Button size="sm" onClick={() => setTab("experiments")}>
                                Go to Step 2 →
                              </Button>
                            </div>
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
                                {paper.authors.slice(0, 3).join(", ")}
                                {paper.authors.length > 3 ? " et al." : ""} · arXiv:{paper.arxivId}
                              </div>
                              <p className="mt-2 text-sm text-muted-foreground">{clipText(paper.summary, 280)}</p>
                              <div className="mt-2 flex gap-3 text-xs">
                                <a className="font-medium underline" href={paper.absUrl} target="_blank" rel="noreferrer">
                                  Read Abstract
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

                  <details className="rounded-md border border-border bg-card px-4 py-3">
                    <summary className="cursor-pointer text-sm font-medium">
                      Optional: Attach a Chart or Image ({session.figures.length} attached)
                    </summary>
                    <div className="mt-3 space-y-4">
                      <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={handleAnalyzeAndAttach}>
                        <Field label="Chart/Plot Image (PNG, JPG, WebP)">
                          <Input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFigurePick} />
                        </Field>
                        <Field label="Short note (optional)">
                          <Input
                            value={figContext}
                            onChange={(event) => setFigContext(event.target.value)}
                            placeholder="e.g., Baseline accuracy plot"
                          />
                        </Field>
                        <Button type="submit" size="sm" disabled={!figFile} loading={figUploading}>
                          Analyze & Attach
                        </Button>
                      </form>
                      {session.figures.map((fig) => (
                        <div key={fig.fileName} className="flex items-start justify-between gap-2 rounded border border-border p-2.5 text-xs">
                          <div>
                            <div className="font-mono font-semibold">{fig.fileName}</div>
                            <p className="mt-1 text-muted-foreground">{fig.summary}</p>
                          </div>
                          <Button size="sm" variant="ghost" onClick={() => detachFigure(session.id, fig.fileName)}>
                            Remove
                          </Button>
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              ) : null}

              {tab === "experiments" ? (
                <Card>
                  <CardHeader
                    title="Step 2: Run AI Experiment"
                    description="Generates a hypothesis, runs safe Python code, and evaluates the results."
                    actions={
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          disabled={anyRunning}
                          onClick={() => runAction(() => runNextIteration(session.id, { autoRepair }), "Experiment completed!")}
                        >
                          {session.iterations.length ? "Run Another Experiment" : "Run Experiment"}
                        </Button>
                        {usableIterations.length > 0 ? (
                          <Button size="sm" variant="outline" onClick={() => setTab("paper")}>
                            Next: Write Paper →
                          </Button>
                        ) : null}
                      </div>
                    }
                  />
                  <CardBody className="space-y-4">
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={autoRepair}
                        onChange={(event) => setAutoRepair(event.target.checked)}
                      />
                      Auto-fix failed Python code automatically (uses 1 extra AI call if an error happens)
                    </label>

                    {session.iterations.length === 0 ? (
                      <EmptyState
                        title="No experiments run yet"
                        body="Click Run Experiment above to generate a hypothesis, run a Python simulation, and see metrics and charts."
                        action={
                          <Button
                            size="sm"
                            disabled={anyRunning}
                            onClick={() => runAction(() => runNextIteration(session.id, { autoRepair }), "Experiment completed!")}
                          >
                            Run First Experiment
                          </Button>
                        }
                      />
                    ) : (
                      <div className="space-y-4">
                        {session.iterations.length > 1 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {session.iterations.map((iter) => (
                              <Button
                                key={iter.id}
                                size="sm"
                                variant={selectedIteration?.id === iter.id ? "default" : "outline"}
                                onClick={() => setSelectedIterId(iter.id)}
                              >
                                Run #{iter.iteration} · {iter.reward?.verdict || (iter.error ? "Error" : "Running")}
                              </Button>
                            ))}
                          </div>
                        ) : null}

                        {selectedIteration ? (
                          <div className="space-y-4">
                            <div className="rounded-md border border-border p-4">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="text-xs text-muted-foreground">
                                    Run #{selectedIteration.iteration} · {strategyLabel(selectedIteration.strategy, catalog)}
                                  </div>
                                  <h3 className="mt-0.5 text-base font-semibold">
                                    {selectedIteration.hypothesis?.title || "Generating hypothesis..."}
                                  </h3>
                                </div>
                                <div className="flex items-center gap-2">
                                  <VerdictBadge verdict={selectedIteration.reward?.verdict} />
                                  {selectedIteration.reward?.total != null ? (
                                    <Badge tone="info">Score: {formatScore(selectedIteration.reward.total)}</Badge>
                                  ) : null}
                                </div>
                              </div>
                              {selectedIteration.hypothesis?.statement ? (
                                <p className="mt-2 text-sm text-foreground">{selectedIteration.hypothesis.statement}</p>
                              ) : null}
                              {selectedIteration.reward?.critique ? (
                                <p className="mt-2 rounded bg-muted/60 p-2.5 text-xs text-muted-foreground">
                                  <strong className="text-foreground">AI Review:</strong> {selectedIteration.reward.critique}
                                </p>
                              ) : null}
                            </div>

                            {selectedIteration.sandbox ? (
                              <div className="space-y-3">
                                <MetricTable metrics={selectedIteration.sandbox.metrics} />
                                {statisticalMetrics(selectedIteration.sandbox.metrics).length > 0 ? (
                                  <Callout tone="info" title="Key statistical values">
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
                                {!selectedIteration.sandbox.success && selectedIteration.code ? (
                                  <Callout tone="warning" title="Python code had an error">
                                    <div className="mt-1 flex flex-wrap gap-2">
                                      <Button size="sm" variant="outline" loading={codeRunning} onClick={handleRepairCode}>
                                        Fix Code with AI (1 call)
                                      </Button>
                                    </div>
                                  </Callout>
                                ) : null}
                              </div>
                            ) : null}

                            <details className="rounded-md border border-border px-4 py-3">
                              <summary className="cursor-pointer text-sm font-medium">
                                Technical Details, Python Code & Raw Logs
                              </summary>
                              <div className="mt-3 space-y-4">
                                {selectedIteration.hypothesis ? (
                                  <Definition
                                    items={[
                                      { label: "Null Hypothesis", value: selectedIteration.hypothesis.nullHypothesis },
                                      { label: "Mechanism", value: selectedIteration.hypothesis.mechanism },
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
                                    <div className="flex flex-wrap gap-2">
                                      <Button size="sm" variant="outline" onClick={() => setEditingCode((v) => !v)}>
                                        {editingCode ? "Cancel Edit" : "Edit Code"}
                                      </Button>
                                      <Button size="sm" variant="secondary" loading={codeRunning} onClick={handleRunCode}>
                                        Re-run Python (0 AI quota)
                                      </Button>
                                      <Button size="sm" variant="outline" loading={codeRunning} onClick={handleRepairCode}>
                                        Fix with AI
                                      </Button>
                                    </div>
                                    {editingCode ? (
                                      <Textarea
                                        className="min-h-60 font-mono text-xs"
                                        value={codeDraft}
                                        onChange={(event) => setCodeDraft(event.target.value)}
                                      />
                                    ) : (
                                      <CodeBlock code={selectedIteration.code} label="experiment.py" />
                                    )}
                                  </div>
                                ) : null}

                                {selectedIteration.sandbox ? (
                                  <div className="space-y-2">
                                    <div className="text-xs text-muted-foreground">
                                      Exit: {selectedIteration.sandbox.exitCode ?? "—"} · Duration:{" "}
                                      {formatDuration(selectedIteration.sandbox.durationMs)}
                                    </div>
                                    {selectedIteration.sandbox.stdout ? (
                                      <CodeBlock code={selectedIteration.sandbox.stdout} label="stdout" />
                                    ) : null}
                                    {selectedIteration.sandbox.stderr ? (
                                      <CodeBlock code={selectedIteration.sandbox.stderr} label="stderr" />
                                    ) : null}
                                  </div>
                                ) : null}
                              </div>
                            </details>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </CardBody>
                </Card>
              ) : null}

              {tab === "paper" ? (
                <Card>
                  <CardHeader
                    title="Step 3: Generated Research Paper"
                    description="Synthesizes your papers, experiments, and results into a draft paper."
                    actions={
                      session.manuscript ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              await copyText(manuscriptMarkdown(session.manuscript!))
                              toast.success("Copied Markdown!")
                            }}
                          >
                            Copy Text
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              downloadText("paper.md", manuscriptMarkdown(session.manuscript!), "text/markdown;charset=utf-8")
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
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          disabled={anyRunning || usableIterations.length === 0}
                          onClick={() => runAction(() => synthesizeReport(session.id), "Paper draft generated!")}
                        >
                          Write Research Paper
                        </Button>
                      )
                    }
                  />
                  <CardBody>
                    {!session.manuscript ? (
                      <EmptyState
                        title="No paper draft yet"
                        body={
                          usableIterations.length === 0
                            ? "Run at least 1 experiment in Step 2 first, then come back here to generate the paper."
                            : "Click Write Research Paper to turn your experiment results into a structured paper draft."
                        }
                        action={
                          usableIterations.length === 0 ? (
                            <Button size="sm" onClick={() => setTab("experiments")}>
                              Go to Step 2: Run Experiment
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              disabled={anyRunning}
                              onClick={() => runAction(() => synthesizeReport(session.id), "Paper draft generated!")}
                            >
                              Write Research Paper
                            </Button>
                          )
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
                          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Abstract</h3>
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
                            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">References</h3>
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
                        {session.manuscript.bibtex ? <CodeBlock code={session.manuscript.bibtex} label="references.bib" /> : null}
                      </article>
                    )}
                  </CardBody>
                </Card>
              ) : null}

              {tab === "policy" ? (
                <div className="space-y-4">
                  <Card>
                    <CardHeader
                      title="RL Strategy Progress"
                      description="Tracks which experiment strategies score highest across runs."
                      actions={
                        session.rlState ? (
                          <Badge tone="success">Next: {strategyLabel(session.rlState.nextRecommended, catalog)}</Badge>
                        ) : null
                      }
                    />
                    <CardBody>
                      {!session.rlState ? (
                        <EmptyState title="No RL stats yet" body="Run an experiment to start tracking strategy rewards." />
                      ) : (
                        <div className="space-y-4">
                          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                            <HistoryChart state={session.rlState} />
                            <PolicyChart state={session.rlState} />
                          </div>
                          <div className="overflow-x-auto rounded-md border border-border">
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Strategy</th>
                                  <th>Runs</th>
                                  <th>Avg Score</th>
                                  <th>UCB</th>
                                  <th>Prob</th>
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

                  <details className="rounded-md border border-border bg-card px-4 py-3">
                    <summary className="cursor-pointer text-sm font-medium">Advanced RL Parameters</summary>
                    <form className="mt-3 space-y-3" onSubmit={handleSaveRl}>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Exploration (0–3)">
                          <Input
                            type="number"
                            step="0.05"
                            min={0}
                            max={3}
                            value={rlDraft.explorationConstant}
                            onChange={(e) => setRlDraft((p) => ({ ...p, explorationConstant: Number(e.target.value) }))}
                          />
                        </Field>
                        <Field label="Temperature (0.05–2)">
                          <Input
                            type="number"
                            step="0.05"
                            min={0.05}
                            max={2}
                            value={rlDraft.temperature}
                            onChange={(e) => setRlDraft((p) => ({ ...p, temperature: Number(e.target.value) }))}
                          />
                        </Field>
                        <Field label="Discount (0.1–1)">
                          <Input
                            type="number"
                            step="0.05"
                            min={0.1}
                            max={1}
                            value={rlDraft.discountFactor}
                            onChange={(e) => setRlDraft((p) => ({ ...p, discountFactor: Number(e.target.value) }))}
                          />
                        </Field>
                      </div>
                      <Button type="submit" size="sm" loading={rlSaving}>
                        Update Policy
                      </Button>
                    </form>
                  </details>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : ""
      const idx = value.indexOf(",")
      resolve(idx >= 0 ? value.slice(idx + 1) : value)
    }
    reader.onerror = () => reject(new Error("Could not read image file."))
    reader.readAsDataURL(file)
  })
}
