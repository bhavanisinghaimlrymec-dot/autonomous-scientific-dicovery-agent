import { Link } from "react-router-dom"
import { HistoryChart, PolicyChart } from "@/components/charts/Charts"
import { PageHeader } from "@/components/layout/PageHeader"
import { MetricTable, StatusBadge, VerdictBadge } from "@/components/research/Blocks"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardBody, CardHeader } from "@/components/ui/card"
import { Callout, EmptyState, Skeleton } from "@/components/ui/feedback"
import { useWorkspace } from "@/store/workspace"
import { formatDuration, formatScore, formatTime, sessionTitle } from "@/utils/format"

export function DashboardPage() {
  const sessions = useWorkspace((state) => state.sessions)
  const activities = useWorkspace((state) => state.activities)
  const catalog = useWorkspace((state) => state.catalog)
  const catalogError = useWorkspace((state) => state.catalogError)
  const health = useWorkspace((state) => state.health)
  const healthError = useWorkspace((state) => state.healthError)
  const healthLoading = useWorkspace((state) => state.healthLoading)

  const papers = new Set(sessions.flatMap((session) => session.papers.map((paper) => paper.arxivId))).size
  const active = sessions.filter((session) => session.status === "running").length
  const experiments = sessions.reduce((count, session) => count + session.iterations.filter((item) => item.sandbox).length, 0)
  const reports = sessions.filter((session) => session.manuscript).length
  const latest = sessions
    .flatMap((session) => session.iterations.map((iteration) => ({ session, iteration })))
    .filter((item) => item.iteration.sandbox)
    .sort((a, b) => (b.iteration.finishedAt ?? b.iteration.startedAt).localeCompare(a.iteration.finishedAt ?? a.iteration.startedAt))[0]
  const errors = activities.filter((event) => event.status >= 400 || event.status === 0).slice(0, 6)
  const latestPolicy = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).find((session) => session.rlState)?.rlState

  return (
    <div>
      <PageHeader
        kicker="Overview"
        title="Discovery workspace"
        description="Counts below come from sessions stored in this browser and from live health and policy calls. The API does not persist projects."
        actions={
          <>
            <Link to="/sandbox">
              <Button variant="outline">Python Sandbox</Button>
            </Link>
            <Link to="/research">
              <Button>New Research Session</Button>
            </Link>
          </>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Research sessions" value={String(sessions.length)} hint="Local workspace" />
        <Stat label="Papers retrieved" value={String(papers)} hint="Unique ArXiv ids" />
        <Stat label="Active runs" value={String(active)} hint="Currently executing" />
        <Stat label="Sandbox runs" value={String(experiments)} hint={`${reports} manuscripts drafted`} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.8fr)]">
        <div className="min-w-0">
          <Card>
            <CardHeader title="Recent activity" description="Recorded API calls from this browser." />
            <CardBody>
              {activities.length === 0 ? (
                <EmptyState
                  title="No API activity yet"
                  body="Create a research session to retrieve papers and initialize the exploration policy."
                  action={
                    <Link to="/research">
                      <Button size="sm">Create Session</Button>
                    </Link>
                  }
                />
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
                      {activities.slice(0, 8).map((event) => (
                        <tr key={event.id}>
                          <td className="whitespace-nowrap text-xs text-muted-foreground">{formatTime(event.at)}</td>
                          <td className="font-mono text-xs">
                            {event.method} {event.path.split("?")[0]}
                          </td>
                          <td>
                            <Badge tone={event.status >= 200 && event.status < 300 ? "success" : "danger"}>{event.status || "network"}</Badge>
                          </td>
                          <td className="font-mono text-xs">{formatDuration(event.durationMs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="min-w-0">
          <Card>
            <CardHeader title="System health" description="GET /api/health" />
            <CardBody className="space-y-3">
              {healthLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-48" />
                </div>
              ) : healthError ? (
                <Callout tone="danger" title="API unreachable">
                  {healthError} The interface is ready. Start the backend when you want live data.
                </Callout>
              ) : (
                <dl className="space-y-2 text-sm">
                  <Row label="Status" value={health?.ok ? "ok" : "not ok"} />
                  <Row label="Model" value={health?.model || "—"} />
                  <Row label="Runtime" value={health?.runtime || "Not returned by this server"} />
                  <Row label="Timestamp" value={formatTime(health?.timestamp)} />
                </dl>
              )}
              {catalogError ? (
                <Callout tone="warning" title="Strategy catalog unavailable">
                  {catalogError}
                </Callout>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Strategies</div>
                  {(catalog?.strategies ?? []).map((strategy) => (
                    <div key={strategy.id} className="text-sm">
                      <div className="font-medium">{strategy.label}</div>
                      <div className="text-xs text-muted-foreground">{strategy.description}</div>
                    </div>
                  ))}
                  {!catalog && !catalogError ? <Skeleton className="h-16" /> : null}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="min-w-0">
          <Card>
            <CardHeader title="Latest experiment" description="Most recent sandbox result in this workspace." />
            <CardBody>
              {!latest ? (
                <EmptyState
                  title="No experiments yet"
                  body="Run an iteration from a research session after the backend is available."
                  action={
                    <Link to="/research">
                      <Button size="sm" variant="outline">
                        Open Research Workbench
                      </Button>
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link className="font-medium hover:underline" to={`/research/${latest.session.id}`}>
                      {sessionTitle(latest.session.query)}
                    </Link>
                    <StatusBadge status={latest.iteration.sandbox?.success ? "completed" : "error"} />
                    <VerdictBadge verdict={latest.iteration.reward?.verdict} />
                  </div>
                  <p className="text-sm text-muted-foreground">{latest.iteration.hypothesis?.title || "Hypothesis not stored."}</p>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <Mini label="Duration" value={formatDuration(latest.iteration.sandbox?.durationMs)} />
                    <Mini label="Reward" value={formatScore(latest.iteration.reward?.total)} />
                    <Mini label="Exit" value={latest.iteration.sandbox?.exitCode == null ? "—" : String(latest.iteration.sandbox.exitCode)} />
                  </div>
                  <MetricTable metrics={latest.iteration.sandbox?.metrics ?? {}} />
                </div>
              )}
            </CardBody>
          </Card>
        </div>
        <div className="min-w-0">
          <Card>
            <CardHeader title="Policy trajectory" description="Returned by evaluate-rl and rl/init. Nothing is estimated here." />
            <CardBody>
              {latestPolicy ? (
                <div className="space-y-4">
                  <HistoryChart state={latestPolicy} />
                  <PolicyChart state={latestPolicy} />
                </div>
              ) : (
                <EmptyState title="No policy state" body="Initializing a session calls POST /api/rl/init and stores the returned bandit state." />
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader title="Recent errors" description="Failed or unreachable calls from this browser." />
        <CardBody>
          {errors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No failed calls recorded.</p>
          ) : (
            <ul className="space-y-2">
              {errors.map((event) => (
                <li key={event.id} className="text-sm">
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatTime(event.at)} {event.method} {event.path.split("?")[0]}
                  </span>
                  <div>{event.error || `HTTP ${event.status}`}</div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-md border border-border bg-card px-4 py-3 shadow-card">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 font-mono text-2xl tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate font-mono text-xs">{value}</dd>
    </div>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border px-2 py-1.5">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="font-mono">{value}</div>
    </div>
  )
}
