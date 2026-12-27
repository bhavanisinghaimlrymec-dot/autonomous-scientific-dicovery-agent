import type { ReactNode } from "react"
import { cn } from "@/utils/cn"

const tones = {
  neutral: "border-border bg-muted text-muted-foreground",
  info: "border-border bg-card text-foreground",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-destructive/30 bg-destructive/10 text-destructive",
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode
  tone?: keyof typeof tones
  className?: string
}) {
  return (
    <span className={cn("inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium", tones[tone], className)}>
      {children}
    </span>
  )
}

export function verdictTone(verdict?: string | null): keyof typeof tones {
  if (verdict === "Supported") return "success"
  if (verdict === "Partial") return "warning"
  if (verdict === "Refuted") return "danger"
  return "neutral"
}

export function statusTone(status?: string | null): keyof typeof tones {
  if (status === "completed" || status === "ready") return "success"
  if (status === "running") return "warning"
  if (status === "error") return "danger"
  return "neutral"
}
