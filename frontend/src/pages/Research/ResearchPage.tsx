import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"
import { ExperimentPlot, HistoryChart, PolicyChart } from "@/components/charts/Charts"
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
import { Field, Input, Textarea } from "@/components/ui/field"
import { api, errorMessage } from "@/services/api"
import {
  bootstrapSession,
  cancelActiveRun,
  executeIterationCode,
  refreshLiterature,
  repairIterationCode,
  runNextIteration,
  synthesizeReport,
} from "@/services/discovery"
import { strategyLabel, useWorkspace } from "@/store/workspace"
import type { StoredFigure } from "@/types/api"
import {
  clipText,
  copyText,
  downloadText,
  formatDuration,
  formatMetric,
  formatScore,
  safeExternalUrl,
  sessionTitle,
} from "@/utils/format"
import { manuscriptMarkdown, normalizeAnalysis, statisticalMetrics } from "@/utils/normalize"

type StepId = "papers" | "experiment" | "paper"

const PAPERS_PER_PAGE = 4
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"] as const)
type AllowedMime = "image/png" | "image/jpeg" | "image/webp"

export function ResearchPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const sessions = useWorkspace((state) => state.sessions)
  const activeSessionId = useWorkspace((state) => state.activeSessionId)
  const activeRunId = useWorkspace((state) => state.activeRunId)
  const catalog = useWorkspace((state) => state.catalog)
  const setActiveSession = useWorkspace((state) => state.setActiveSession)
  const addFigure = useWorkspace((state) => state.addFigure)
  const attachFigure = useWorkspace((state) => state.attachFigure)
  const detachFigure = useWorkspace((state) => state.detachFigure)

  const session = useMemo(() => {
    return sessions.find((item) => item.id === id) ?? null
  }, [id, sessions])

  useEffect(() => {
    if (!session) {
      navigate("/", { replace: true })
      return
    }
    if (activeSessionId !== session.id) {
      setActiveSession(session.id)
    }
  }, [session, activeSessionId, setActiveSession, navigate])

  const [step, setStep] = useState<StepId>("papers")
  const [paperPage, setPaperPage] = useState(1)
  const [selectedIterId, setSelectedIterId] = useState<string | null>(null)
  const [editingCode, setEditingCode] = useState(false)
  const [codeDraft, setCodeDraft] = useState("")
  const [codeRunning, setCodeRunning] = useState(false)

  const [figFile, setFigFile] = useState<File | null>(null)
  const [figContext, setFigContext] = useState("")
  const [figUploading, setFigUploading] = useState(false)
  const figInputRef = useRef<HTMLInputElement | null>(null)
  const prevIterCountRef = useRef(0)

  useEffect(() => {
    setPaperPage(1)
    setEditingCode(false)
    prevIterCountRef.current = session?.iterations.length ?? 0
    if (session?.manuscript) setStep("paper")
    else if (session?.iterations.length) setStep("experiment")
    else setStep("papers")
  }, [session?.id])

  useEffect(() => {
    const count = session?.iterations.length ?? 0
    if (!count) {
      prevIterCountRef.current = 0
      setSelectedIterId(null)
      return
    }
    const exists = session?.iterations.some((item) => item.id === selectedIterId)
    if (!exists || count > prevIterCountRef.current) {
      setSelectedIterId(session!.iterations[count - 1].id)
    }
    prevIterCountRef.current = count
  }, [session?.iterations, selectedIterId])

  const selectedIteration = useMemo(() => {
    if (!session?.iterations.length) return null
    return session.iterations.find((item) => item.id === selectedIterId) ?? session.iterations[session.iterations.length - 1]
  }, [session, selectedIterId])

  useEffect(() => {
    setCodeDraft(selectedIteration?.code ?? "")
    setEditingCode(false)
  }, [selectedIteration?.id, selectedIteration?.code])

  if (!session) return null

  const currentSession = session
  const isRunningHere = activeRunId === currentSession.id
  const anyRunning = Boolean(activeRunId)
  const usableIterations = currentSession.iterations.filter((item) => item.hypothesis && item.reward && item.sandbox)
  const totalPaperPages = Math.max(1, Math.ceil(currentSession.papers.length / PAPERS_PER_PAGE))
  const effectivePaperPage = Math.min(paperPage, totalPaperPages)
  const visiblePapers = currentSession.papers.slice((effectivePaperPage - 1) * PAPERS_PER_PAGE, effectivePaperPage * PAPERS_PER_PAGE)

  async function runAction(action: () => Promise<void>, successMessage: string) {
    try {
      await action()
      toast.success(successMessage)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  async function handleRunCode() {
    if (!selectedIteration) return
    if (!codeDraft.trim()) {
      toast.error("Please enter Python code before running.")
      return
    }
    setCodeRunning(true)
    try {
      const result = await executeIterationCode(currentSession.id, selectedIteration.id, codeDraft)
      if (result.success) setEditingCode(false)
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
    if (!selectedIteration) return
    setCodeRunning(true)
    try {
      const result = await repairIterationCode(currentSession.id, selectedIteration.id)
      toast[result.success ? "success" : "warning"](
        result.success ? "Fixed code ran cleanly." : "Fixed code still had errors.",
      )
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setCodeRunning(false)
    }
  }

  function handleFigurePick(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0] ?? null
    if (picked && !ALLOWED_MIME.has(picked.type as AllowedMime)) {
      toast.error("Please pick a PNG, JPEG, or WebP image.")
      event.target.value = ""
      setFigFile(null)
      return
    }
    if (picked && picked.size > 5.8 * 1024 * 1024) {
      toast.error("Image is too large (max ~5.8 MB).")
      event.target.value = ""
      setFigFile(null)
      return
    }
    setFigFile(picked)
  }

  async function handleAnalyzeAndAttach(event: FormEvent) {
    event.preventDefault()
    if (!figFile) return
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
        currentSession.id,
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
      attachFigure(entry.id, currentSession.id)
      setFigFile(null)
      setFigContext("")
      if (figInputRef.current) figInputRef.current.value = ""
      toast.success(`Attached ${analysis.fileName}.`)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setFigUploading(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div>
          <Link to="/" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
            ← Back to Home
          </Link>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">{sessionTitle(currentSession.query)}</h1>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={currentSession.status} />
          {isRunningHere ? (
            <Button size="sm" variant="destructive" onClick={cancelActiveRun}>
              Stop
            </Button>
          ) : null}
        </div>
      </div>

      <PhaseNotice session={currentSession} />
      {currentSession.lastError ? (
        <Callout tone="danger" title="Something went wrong">
          {currentSession.lastError}
        </Callout>
      ) : null}

      <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-card p-1.5">
        {(
          [
            ["papers", `1. Papers (${currentSession.papers.length})`],
            ["experiment", `2. Experiment (${currentSession.iterations.length})`],
            ["paper", currentSession.manuscript ? "3. Paper Ready" : "3. Paper Draft"],
          ] as [StepId, string][]
        ).map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            variant={step === key ? "default" : "ghost"}
            className="w-full"
            onClick={() => setStep(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {step === "papers" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Step 1: Background Papers"
              description="Found on ArXiv to ground the experiment."
              actions={
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={anyRunning}
                    onClick={() => runAction(() => refreshLiterature(currentSession.id), "Papers refreshed.")}
                  >
                    Refresh
                  </Button>
                  <Button size="sm" onClick={() => setStep("experiment")}>
                    Next: Experiment →
                  </Button>
                </div>
              }
            />
            <CardBody>
              {currentSession.papers.length === 0 ? (
                <EmptyState
                  title="No papers found yet"
                  body="You can retry the search or skip straight to Step 2 — experiments still work."
                  action={
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={anyRunning}
                        onClick={() => runAction(() => bootstrapSession(currentSession.id), "Search complete.")}
                      >
                        Retry Search
                      </Button>
                      <Button size="sm" onClick={() => setStep("experiment")}>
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
                        {paper.authors.length > 3 ? " et al." : ""}
                      </div>
                      <p className="mt-2 text-sm text-muted-foreground">{clipText(paper.summary, 240)}</p>
                      <div className="mt-2 flex gap-3 text-xs">
                        {safeExternalUrl(paper.absUrl) ? (
                          <a className="font-medium underline" href={safeExternalUrl(paper.absUrl)!} target="_blank" rel="noreferrer">
                            Read Paper
                          </a>
                        ) : null}
                        {safeExternalUrl(paper.pdfUrl) ? (
                          <a className="font-medium underline" href={safeExternalUrl(paper.pdfUrl)!} target="_blank" rel="noreferrer">
                            PDF
                          </a>
                        ) : null}
                      </div>
                    </article>
                  ))}
                  <Pager
                    page={effectivePaperPage}
                    pages={totalPaperPages}
                    total={currentSession.papers.length}
                    onPage={setPaperPage}
                  />
                </div>
              )}
            </CardBody>
          </Card>

          <details className="rounded-md border border-border bg-card px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">
              Optional: Attach a Chart or Image ({currentSession.figures.length} attached)
            </summary>
            <div className="mt-3 space-y-3">
              <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={handleAnalyzeAndAttach}>
                <Field label="Image (PNG, JPG, WebP)">
                  <input
                    ref={figInputRef}
                    className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFigurePick}
                  />
                </Field>
                <Field label="Short note (optional)">
                  <Input
                    value={figContext}
                    onChange={(event) => setFigContext(event.target.value)}
                    placeholder="e.g., Training loss curve"
                  />
                </Field>
                <Button type="submit" size="sm" disabled={!figFile} loading={figUploading}>
                  Attach
                </Button>
              </form>
              {currentSession.figures.map((fig) => (
                <div key={fig.fileName} className="flex items-start justify-between gap-2 rounded border border-border p-2.5 text-xs">
                  <div>
                    <div className="font-mono font-semibold">{fig.fileName}</div>
                    <p className="mt-1 text-muted-foreground">{fig.summary}</p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => detachFigure(currentSession.id, fig.fileName)}>
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          </details>
        </div>
      ) : null}

      {step === "experiment" ? (
        <Card>
          <CardHeader
            title="Step 2: Run Experiment"
            description="AI forms a hypothesis, runs safe Python code, and checks the results."
            actions={
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={anyRunning}
                  onClick={() => runAction(() => runNextIteration(currentSession.id), "Experiment complete!")}
                >
                  {currentSession.iterations.length ? "Run Another Experiment" : "Run Experiment"}
                </Button>
                {usableIterations.length > 0 ? (
                  <Button size="sm" variant="outline" onClick={() => setStep("paper")}>
                    Next: Paper Draft →
                  </Button>
                ) : null}
              </div>
            }
          />
          <CardBody className="space-y-4">
            {currentSession.iterations.length === 0 ? (
              <EmptyState
                title="Ready to run your first experiment"
                body="Click Run Experiment to let the AI design a test, run a Python simulation, and show you the results."
                action={
                  <Button
                    disabled={anyRunning}
                    onClick={() => runAction(() => runNextIteration(currentSession.id), "Experiment complete!")}
                  >
                    Run Experiment
                  </Button>
                }
              />
            ) : (
              <div className="space-y-4">
                {currentSession.iterations.length > 1 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {currentSession.iterations.map((iter) => (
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
                        <h3 className="text-base font-semibold">
                          {selectedIteration.hypothesis?.title || "Hypothesis"}
                        </h3>
                        <div className="flex items-center gap-2">
                          <VerdictBadge verdict={selectedIteration.reward?.verdict} />
                          {selectedIteration.reward?.total != null ? (
                            <Badge tone="info">Score: {formatScore(selectedIteration.reward.total)}</Badge>
                          ) : null}
                        </div>
                      </div>
                      {selectedIteration.hypothesis?.statement ? (
                        <p className="mt-2 text-sm">{selectedIteration.hypothesis.statement}</p>
                      ) : null}
                      {selectedIteration.reward?.critique ? (
                        <p className="mt-3 rounded bg-muted/60 p-2.5 text-xs text-muted-foreground">
                          <strong className="text-foreground">Result Summary:</strong> {selectedIteration.reward.critique}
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
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-1"
                              disabled={anyRunning}
                              loading={codeRunning}
                              onClick={handleRepairCode}
                            >
                              Fix Code with AI
                            </Button>
                          </Callout>
                        ) : null}
                      </div>
                    ) : null}

                    <details className="rounded-md border border-border px-4 py-3">
                      <summary className="cursor-pointer text-sm font-medium">
                        View Code & Technical Details
                      </summary>
                      <div className="mt-3 space-y-4">
                        {selectedIteration.hypothesis ? (
                          <Definition
                            items={[
                              { label: "Strategy", value: strategyLabel(selectedIteration.strategy, catalog) },
                              { label: "Null Hypothesis", value: selectedIteration.hypothesis.nullHypothesis },
                              { label: "Mechanism", value: selectedIteration.hypothesis.mechanism },
                              { label: "Protocol", value: selectedIteration.hypothesis.experimentalProtocol },
                              { label: "Falsification", value: selectedIteration.hypothesis.falsificationCriteria },
                            ]}
                          />
                        ) : null}

                        {selectedIteration.code ? (
                          <div className="space-y-2">
                            <div className="flex flex-wrap gap-2">
                              <Button size="sm" variant="outline" onClick={() => setEditingCode((v) => !v)}>
                                {editingCode ? "Cancel Edit" : "Edit Python"}
                              </Button>
                              <Button size="sm" variant="secondary" disabled={anyRunning} loading={codeRunning} onClick={handleRunCode}>
                                Re-run Python
                              </Button>
                              <Button size="sm" variant="outline" disabled={anyRunning} loading={codeRunning} onClick={handleRepairCode}>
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

                        {currentSession.rlState && currentSession.rlState.history.length > 0 ? (
                          <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
                            <HistoryChart state={currentSession.rlState} />
                            <PolicyChart state={currentSession.rlState} />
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

      {step === "paper" ? (
        <Card>
          <CardHeader
            title="Step 3: Research Paper Draft"
            description="Synthesized from your papers and experiment results."
            actions={
              currentSession.manuscript ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      try {
                        await copyText(manuscriptMarkdown(currentSession.manuscript!))
                        toast.success("Copied!")
                      } catch {
                        toast.error("Could not copy to clipboard.")
                      }
                    }}
                  >
                    Copy Text
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadText("paper.md", manuscriptMarkdown(currentSession.manuscript!), "text/markdown;charset=utf-8")
                    }
                  >
                    Download .md
                  </Button>
                  {currentSession.manuscript.bibtex ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadText("references.bib", currentSession.manuscript!.bibtex, "text/plain;charset=utf-8")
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
                  onClick={() => runAction(() => synthesizeReport(currentSession.id), "Paper draft ready!")}
                >
                  Write Research Paper
                </Button>
              )
            }
          />
          <CardBody>
            {!currentSession.manuscript ? (
              <EmptyState
                title="No paper draft yet"
                body={
                  usableIterations.length === 0
                    ? "Run at least 1 experiment in Step 2 first, then generate your paper here."
                    : "Click Write Research Paper to generate a clean draft paper you can copy or download."
                }
                action={
                  usableIterations.length === 0 ? (
                    <Button size="sm" onClick={() => setStep("experiment")}>
                      Go to Step 2 →
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={anyRunning}
                      onClick={() => runAction(() => synthesizeReport(currentSession.id), "Paper draft ready!")}
                    >
                      Write Research Paper
                    </Button>
                  )
                }
              />
            ) : (
              <article className="space-y-6">
                <header className="border-b border-border pb-4">
                  <h2 className="text-2xl font-semibold tracking-tight">{currentSession.manuscript.title}</h2>
                  {currentSession.manuscript.subtitle ? (
                    <p className="mt-1 text-base text-muted-foreground">{currentSession.manuscript.subtitle}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {currentSession.manuscript.keywords.map((kw) => (
                      <Badge key={kw}>{kw}</Badge>
                    ))}
                  </div>
                </header>
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Abstract</h3>
                  <MarkdownView text={currentSession.manuscript.abstract} />
                </section>
                {currentSession.manuscript.sections.map((section, idx) => (
                  <section key={`${idx}-${section.heading}`}>
                    <h3 className="mb-2 text-lg font-semibold tracking-tight">{section.heading}</h3>
                    <MarkdownView text={section.content} />
                  </section>
                ))}
                {currentSession.manuscript.references.length > 0 ? (
                  <section>
                    <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">References</h3>
                    <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                      {currentSession.manuscript.references.map((ref, idx) => (
                        <li key={`${idx}-${ref.arxivId}-${ref.citation}`}>
                          {ref.citation}{" "}
                          {safeExternalUrl(ref.url) ? (
                            <a className="underline" href={safeExternalUrl(ref.url)!} target="_blank" rel="noreferrer">
                              arXiv:{ref.arxivId}
                            </a>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </section>
                ) : null}
                {currentSession.manuscript.bibtex ? (
                  <details className="rounded-md border border-border px-4 py-3">
                    <summary className="cursor-pointer text-sm font-medium">BibTeX Citations</summary>
                    <div className="mt-3">
                      <CodeBlock code={currentSession.manuscript.bibtex} label="references.bib" />
                    </div>
                  </details>
                ) : null}
              </article>
            )}
          </CardBody>
        </Card>
      ) : null}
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
