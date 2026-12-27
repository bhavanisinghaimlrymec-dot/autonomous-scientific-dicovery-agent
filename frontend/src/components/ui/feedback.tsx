import { AlertTriangle, Inbox } from "lucide-react"
import { Component, type ErrorInfo, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

export function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-muted ${className ?? "h-4 w-full"}`} />
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-border bg-card px-4 py-8">
      <Inbox className="h-4 w-4 text-muted-foreground" />
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">{body}</p>
      </div>
      {action}
    </div>
  )
}

export function Callout({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "warning" | "danger"
  title: string
  children: ReactNode
}) {
  const toneClass =
    tone === "danger"
      ? "border-destructive/40 bg-destructive/5"
      : tone === "warning"
        ? "border-warning/40 bg-warning/5"
        : "border-border bg-muted/40"
  return (
    <div className={`rounded-md border px-3 py-2.5 ${toneClass}`}>
      <div className="flex items-center gap-2 text-sm font-medium">
        {tone !== "info" ? <AlertTriangle className="h-3.5 w-3.5" /> : null}
        {title}
      </div>
      <div className="mt-1 text-sm text-muted-foreground">{children}</div>
    </div>
  )
}

interface BoundaryState {
  error: Error | null
}

export class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="rounded-md border border-destructive/40 bg-card p-4">
        <h2 className="text-sm font-semibold">This view hit an unexpected error</h2>
        <p className="mt-1 font-mono text-xs text-muted-foreground">{this.state.error.message}</p>
        <Button className="mt-3" variant="outline" onClick={() => this.setState({ error: null })}>
          Try again
        </Button>
      </div>
    )
  }
}
