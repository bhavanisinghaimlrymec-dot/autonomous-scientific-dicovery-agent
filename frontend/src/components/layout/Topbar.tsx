import { Menu, Moon, Sun } from "lucide-react"
import { useEffect, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { applyTheme, usePreferences } from "@/store/preferences"
import { sessionLabel, useWorkspace } from "@/store/workspace"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/field"

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const navigate = useNavigate()
  const location = useLocation()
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

  const running = sessions.find((session) => session.id === activeRunId)
  const statusText = running
    ? "Run in progress"
    : healthError
      ? "API unreachable"
      : healthLoading
        ? "Checking API"
        : health?.ok
          ? health.model || "API ready"
          : "API unhealthy"

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur">
      <button className="rounded p-1 text-muted-foreground lg:hidden" onClick={onMenu} aria-label="Open navigation">
        <Menu className="h-4 w-4" />
      </button>
      <div className="hidden min-w-0 text-sm text-muted-foreground sm:block">
        <span className="text-foreground">Meridian</span>
        <span className="mx-1.5">/</span>
        <span>Autonomous discovery</span>
      </div>
      <div className="ml-auto flex min-w-0 items-center gap-2">
        <label className="sr-only" htmlFor="session-switcher">
          Active session
        </label>
        <Select
          id="session-switcher"
          className="h-8 max-w-[42vw] truncate py-0 sm:max-w-[240px]"
          value={activeSessionId ?? ""}
          onChange={(event) => {
            const nextId = event.target.value || null
            setActiveSession(nextId)
            if (nextId && location.pathname.startsWith("/research")) {
              navigate(`/research/${nextId}`)
            }
          }}
        >
          <option value="">No session</option>
          {sessions.map((session) => (
            <option key={session.id} value={session.id}>
              {sessionLabel(session)}
            </option>
          ))}
        </Select>
        <div className="hidden items-center gap-2 rounded-md border border-border bg-card px-2 py-1 text-xs md:flex">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              health?.ok && !healthError
                ? "bg-success"
                : healthError || (health && !health.ok)
                  ? "bg-destructive"
                  : "bg-muted-foreground"
            }`}
          />
          <span className="max-w-[180px] truncate text-muted-foreground">{statusText}</span>
        </div>
        <Button
          variant="outline"
          size="icon"
          aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          onClick={() => setTheme(dark ? "light" : "dark")}
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>
    </header>
  )
}
