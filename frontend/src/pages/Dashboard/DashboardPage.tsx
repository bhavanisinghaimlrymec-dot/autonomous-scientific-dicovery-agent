import { Link } from "react-router-dom"
import { PageHeader } from "@/components/layout/PageHeader"
import { StatusBadge } from "@/components/research/Blocks"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardBody, CardHeader } from "@/components/ui/card"
import { Callout, EmptyState, Skeleton } from "@/components/ui/feedback"
import { useWorkspace } from "@/store/workspace"
import { formatDuration, formatTime, sessionTitle } from "@/utils/format"

export function DashboardPage() {
  const sessions = useWorkspace((state) => state.sessions)
  const activities = useWorkspace((state) => state.activities)
  const health = useWorkspace((state) => state.health)
  const healthError = useWorkspace((state) => state.healthError)
  const healthLoading = useWorkspace((state) => state.healthLoading)

  const papers = new Set(sessions.flatMap((session) => session.papers.map((paper) => paper.arxivId))).size
  const experiments = sessions.reduce((count, session) => count + session.iterations.filter((item) => item.sandbox).length, 0)
  const reports = sessions.filter((session) => session.manuscript).length

  return (
    <div className="space-y-4">
      <PageHeader
        kicker="Welcome"
        title="Scientific Discovery Assistant"
        description="Search research papers, run Python experiments, and generate a structured research draft in 3 simple steps."
        actions={
          <>
            <Link to="/sandbox">
              <Button variant="outline">Python Runner</Button>
            </Link>
            <Link to="/research">
              <Button>Start New Research</Button>
            </Link>
          </>
        }
      />

      {healthLoading ? (
        <Skeleton className="h-12 w-full" />
      ) : healthError ? (
        <Callout tone="danger" title="Backend is not running">
          Start the backend with <code className="font-mono text-xs">python backend/serve.py</code>, then refresh or wait a few seconds. ({healthError})
        </Callout>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-4 py-2.5 text-sm">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-success" />
            <span className="font-medium">Backend Connected</span>
            <span className="text-xs text-muted-foreground">
              Model: <code className="font-mono">{health?.model || "gemini"}</code>
              {health?.runtime ? ` · ${health.runtime}` : ""}
            </span>
          </div>
          <Link to="/settings" className="text-xs text-muted-foreground underline hover:text-foreground">
            Settings
          </Link>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <StepCard
          step="Step 1"
          title="Enter Topic & Find Papers"
          body="Type any research question to fetch ArXiv papers and optionally attach charts."
        />
        <StepCard
          step="Step 2"
          title="Run Python Experiment"
          body="AI forms a hypothesis, writes safe Python code, runs it, and scores the result."
        />
        <StepCard
          step="Step 3"
          title="Generate Paper Draft"
          body="Synthesize findings and citations into a downloadable Markdown & BibTeX draft."
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Projects" value={String(sessions.length)} />
        <Stat label="Papers Found" value={String(papers)} />
        <Stat label="Experiments Run" value={String(experiments)} />
        <Stat label="Paper Drafts" value={String(reports)} />
      </div>

      <Card>
        <CardHeader
          title="Your Research Projects"
          description="Pick up where you left off or start a new project."
          actions={
            <Link to="/research">
              <Button size="sm">New Project</Button>
            </Link>
          }
        />
        <CardBody>
          {sessions.length === 0 ? (
            <EmptyState
              title="No research projects yet"
              body="Click Start New Research to pick a topic, find papers, and run your first experiment."
              action={
                <Link to="/research">
                  <Button size="sm">Start New Research</Button>
                </Link>
              }
            />
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {sessions.slice(0, 6).map((session) => (
                <Link
                  key={session.id}
                  to={`/research/${session.id}`}
                  className="flex flex-col justify-between gap-2 rounded-md border border-border bg-card p-3 transition-colors hover:bg-muted/50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium leading-snug">{sessionTitle(session.query)}</span>
                    <StatusBadge status={session.status} />
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {session.papers.length} papers · {session.iterations.length} experiments
                    {session.manuscript ? " · Paper ready" : ""} · {formatTime(session.updatedAt)}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <details className="rounded-md border border-border bg-card px-4 py-3">
        <summary className="cursor-pointer text-sm font-medium">
          Developer API Logs ({activities.length} recent calls)
        </summary>
        <div className="mt-3">
          {activities.length === 0 ? (
            <p className="text-sm text-muted-foreground">No API calls recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Call</th>
                    <th>Status</th>
                    <th>Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {activities.slice(0, 10).map((event) => (
                    <tr key={event.id}>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">{formatTime(event.at)}</td>
                      <td className="font-mono text-xs">
                        {event.method} {event.path.split("?")[0]}
                      </td>
                      <td>
                        <Badge tone={event.status >= 200 && event.status < 300 ? "success" : "danger"}>
                          {event.status || "network"}
                        </Badge>
                      </td>
                      <td className="font-mono text-xs">{formatDuration(event.durationMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </details>
    </div>
  )
}

function StepCard({ step, title, body }: { step: string; title: string; body: string }) {
  return (
    <div className="rounded-md border border-border bg-card p-3.5 shadow-card">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-primary">{step}</div>
      <div className="mt-1 text-sm font-semibold">{title}</div>
      <p className="mt-1 text-xs text-muted-foreground">{body}</p>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-card px-4 py-3 shadow-card">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 font-mono text-2xl tabular-nums">{value}</div>
    </div>
  )
}
