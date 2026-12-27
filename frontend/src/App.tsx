import { lazy, Suspense } from "react"
import { Navigate, Route, Routes } from "react-router-dom"
import { AppShell } from "@/components/layout/AppShell"
import { Skeleton } from "@/components/ui/feedback"
import { DashboardPage } from "@/pages/Dashboard/DashboardPage"

const ResearchPage = lazy(() => import("@/pages/Research/ResearchPage").then((m) => ({ default: m.ResearchPage })))

function PageFallback() {
  return (
    <div className="space-y-3 py-6">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}

export function App() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/research/:id" element={<ResearchPage />} />
          <Route path="/research" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
