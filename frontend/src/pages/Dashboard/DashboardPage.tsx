import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { StatusBadge } from "@/components/research/Blocks"
import { Button } from "@/components/ui/button"
import { Card, CardBody } from "@/components/ui/card"
import { Callout } from "@/components/ui/feedback"
import { Field, Input, Select } from "@/components/ui/field"
import { errorMessage } from "@/services/api"
import { bootstrapSession } from "@/services/discovery"
import { useWorkspace } from "@/store/workspace"
import { ARXIV_CATEGORIES, type ArxivCategory } from "@/types/api"
import { formatTime, sessionTitle } from "@/utils/format"

const SAMPLE_TOPICS = [
  "Transformer attention efficiency",
  "Adaptive learning rate optimization",
  "Federated learning privacy",
]

export function DashboardPage() {
  const navigate = useNavigate()
  const sessions = useWorkspace((state) => state.sessions)
  const activeRunId = useWorkspace((state) => state.activeRunId)
  const healthError = useWorkspace((state) => state.healthError)
  const healthLoading = useWorkspace((state) => state.healthLoading)
  const createSession = useWorkspace((state) => state.createSession)
  const removeSession = useWorkspace((state) => state.removeSession)
  const setActiveSession = useWorkspace((state) => state.setActiveSession)

  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<ArxivCategory>("all")
  const [maxResults, setMaxResults] = useState(4)
  const [error, setError] = useState<string | null>(null)

  async function handleStart(event: FormEvent) {
    event.preventDefault()
    const trimmed = query.trim()
    if (trimmed.length < 2 || trimmed.length > 500) {
      setError("Please enter a topic (at least 2 characters).")
      return
    }
    setError(null)
    const newId = createSession({
      query: trimmed,
      category,
      sortBy: "relevance",
      maxResults: Math.max(1, Math.min(15, Number(maxResults) || 4)),
    })
    setQuery("")
    navigate(`/research/${newId}`)
    try {
      await bootstrapSession(newId)
      toast.success("Papers ready! Continue to Step 2 to run an experiment.")
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  return (
    <div className="space-y-6 py-2">
      {!healthLoading && healthError ? (
        <Callout tone="danger" title="Backend is not running">
          Start the server by running{" "}
          <code className="font-mono text-xs">uvicorn app.main:app --app-dir backend --port 8000</code> or{" "}
          <code className="font-mono text-xs">python backend/serve.py</code>, then wait a moment.
        </Callout>
      ) : null}

      <Card>
        <CardBody className="space-y-4 p-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">What do you want to discover?</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Enter a research topic. Meridian finds papers, runs a Python experiment, and writes a draft paper.
            </p>
          </div>

          <form className="space-y-3" onSubmit={handleStart}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                className="flex-1"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="e.g., Transformer attention efficiency"
                aria-label="Research topic"
              />
              <Button type="submit" disabled={Boolean(activeRunId)} className="sm:px-5">
                Start Research
              </Button>
            </div>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Try:</span>
              {SAMPLE_TOPICS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  onClick={() => setQuery(topic)}
                >
                  {topic}
                </button>
              ))}
            </div>

            <details className="pt-1">
              <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                Options (Category, Max papers: {maxResults})
              </summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Subject category">
                  <Select value={category} onChange={(event) => setCategory(event.target.value as ArxivCategory)}>
                    {ARXIV_CATEGORIES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Papers to fetch (1–15)">
                  <Input
                    type="number"
                    min={1}
                    max={15}
                    value={maxResults}
                    onChange={(event) => {
                      const raw = event.target.value
                      if (raw === "") {
                        setMaxResults(4)
                        return
                      }
                      const parsed = Number(raw)
                      if (Number.isFinite(parsed)) setMaxResults(Math.max(1, Math.min(15, Math.trunc(parsed))))
                    }}
                  />
                </Field>
              </div>
            </details>
          </form>
        </CardBody>
      </Card>

      {sessions.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="text-sm font-medium text-muted-foreground">Recent Topics</h2>
          <div className="space-y-2">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-3"
              >
                <Link
                  to={`/research/${session.id}`}
                  className="min-w-0 flex-1"
                  onClick={() => setActiveSession(session.id)}
                >
                  <div className="truncate text-sm font-medium hover:underline">{sessionTitle(session.query)}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {session.papers.length} papers · {session.iterations.length} experiments
                    {session.manuscript ? " · Paper ready" : ""} · {formatTime(session.updatedAt)}
                  </div>
                </Link>
                <div className="flex items-center gap-2">
                  <StatusBadge status={session.status} />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={activeRunId === session.id}
                    onClick={() => removeSession(session.id)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
