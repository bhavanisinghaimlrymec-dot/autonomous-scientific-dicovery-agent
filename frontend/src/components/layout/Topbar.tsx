import { Moon, Sun } from "lucide-react"
import { useEffect, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/field"
import { applyTheme, usePreferences } from "@/store/preferences"
import { sessionLabel, useWorkspace } from "@/store/workspace"

export function Topbar() {
  const navigate = useNavigate()
  const theme = usePreferences((state) => state.theme)
  const setTheme = usePreferences((state) => state.setTheme)
  const sessions = useWorkspace((state) => state.sessions)
  const activeSessionId = useWorkspace((state) => state.activeSessionId)
  const setActiveSession = useWorkspace((state) => state.setActiveSession)
  const activeRunId = useWorkspace((state) => state.activeRunId)
  const health = useWorkspace((state) => state.health)
  const healthError = useWorkspace((state) => state.healthError)
  const healthLoading = useWorkspace((state) => state.healthLoading)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches)
  const dark = theme === "dark" || (theme === "system" && systemDark)

  useEffect(() => {
    applyTheme(theme)
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => {
      setSystemDark(media.matches)
      applyTheme(theme)
    }
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [theme])

  const running = Boolean(activeRunId)
  const statusText = running
    ? "Working..."
    : healthError
      ? "Offline"
      : healthLoading
        ? "Connecting..."
        : health?.ok
          ? "Ready"
          : "Issue"

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5" onClick={() => setActiveSession(null)}>
          <div className="grid h-7 w-7 place-items-center rounded bg-primary font-mono text-xs text-primary-foreground">
            M
          </div>
          <span className="text-sm font-semibold tracking-tight text-foreground">Meridian</span>
        </Link>

        <div className="flex min-w-0 items-center gap-2">
          {sessions.length > 0 ? (
            <>
              <label className="sr-only" htmlFor="session-switcher">
                Recent topics
              </label>
              <Select
                id="session-switcher"
                className="h-8 max-w-[44vw] truncate py-0 text-xs sm:max-w-[220px]"
                value={activeSessionId ?? ""}
                onChange={(event) => {
                  const nextId = event.target.value || null
                  setActiveSession(nextId)
                  if (nextId) navigate(`/research/${nextId}`)
                  else navigate("/")
                }}
              >
                <option value="">New research...</option>
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {sessionLabel(session)}
                  </option>
                ))}
              </Select>
            </>
          ) : null}

          <div
            className="flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs"
            title={
              healthError ||
              (health?.model
                ? `Model: ${health.model} · DB: ${
                    health.database?.connected
                      ? "connected"
                      : health.database?.configured
                        ? "unavailable"
                        : "not configured"
                  }`
                : "Backend status")
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health?.ok && !healthError
                  ? "bg-success"
                  : healthError || (health && !health.ok)
                    ? "bg-destructive"
                    : "bg-muted-foreground"
              }`}
            />
            <span className="hidden text-muted-foreground sm:inline">{statusText}</span>
          </div>

          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => setTheme(dark ? "light" : "dark")}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </header>
  )
}
