import { useEffect, useState } from "react"
import { Outlet } from "react-router-dom"
import { Toaster } from "sonner"
import { Sidebar } from "@/components/layout/Sidebar"
import { Topbar } from "@/components/layout/Topbar"
import { ErrorBoundary } from "@/components/ui/feedback"
import { usePreferences } from "@/store/preferences"
import { useWorkspace } from "@/store/workspace"

export function AppShell() {
  const [open, setOpen] = useState(false)
  const apiBaseUrl = usePreferences((state) => state.apiBaseUrl)
  const refreshConnection = useWorkspace((state) => state.refreshConnection)
  const theme = usePreferences((state) => state.theme)

  useEffect(() => {
    void refreshConnection(true)
    const timer = window.setInterval(() => {
      void refreshConnection(false)
    }, 20000)
    return () => {
      window.clearInterval(timer)
    }
  }, [apiBaseUrl, refreshConnection])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Sidebar open={open} onClose={() => setOpen(false)} />
      <div className="lg:pl-[232px]">
        <Topbar onMenu={() => setOpen(true)} />
        <main id="main" className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      <Toaster theme={theme === "dark" ? "dark" : theme === "light" ? "light" : "system"} position="bottom-right" />
    </div>
  )
}
