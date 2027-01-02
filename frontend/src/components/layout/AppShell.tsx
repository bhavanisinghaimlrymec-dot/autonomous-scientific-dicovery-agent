import { useEffect } from "react"
import { Outlet } from "react-router-dom"
import { Toaster } from "sonner"
import { Topbar } from "@/components/layout/Topbar"
import { ErrorBoundary } from "@/components/ui/feedback"
import { usePreferences } from "@/store/preferences"
import { useWorkspace } from "@/store/workspace"

export function AppShell() {
  const apiBaseUrl = usePreferences((state) => state.apiBaseUrl)
  const refreshConnection = useWorkspace((state) => state.refreshConnection)
  const theme = usePreferences((state) => state.theme)

  useEffect(() => {
    void refreshConnection(true)
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshConnection(false)
    }, 20000)
    const onVisibilityChange = () => {
      if (!document.hidden) void refreshConnection(false)
    }
    document.addEventListener("visibilitychange", onVisibilityChange)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [apiBaseUrl, refreshConnection])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <Topbar />
      <main id="main" className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
      <Toaster theme={theme === "dark" ? "dark" : theme === "light" ? "light" : "system"} position="bottom-right" />
    </div>
  )
}
