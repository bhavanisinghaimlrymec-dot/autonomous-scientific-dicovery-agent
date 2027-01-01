import { create } from "zustand"
import { persist } from "zustand/middleware"
import { api, errorMessage } from "@/services/api"
import type {
  ActivityEvent,
  ArxivCategory,
  ArxivPaper,
  ArxivSort,
  FigureContext,
  HealthResponse,
  IterationRecord,
  ResearchSession,
  StoredFigure,
  StrategiesResponse,
} from "@/types/api"
import { sessionTitle } from "@/utils/format"

interface CreateSessionInput {
  query: string
  category: ArxivCategory
  sortBy: ArxivSort
  maxResults: number
}

interface WorkspaceState {
  sessions: ResearchSession[]
  activeSessionId: string | null
  activeRunId: string | null
  activities: ActivityEvent[]
  figures: StoredFigure[]
  catalog: StrategiesResponse | null
  catalogError: string | null
  health: HealthResponse | null
  healthError: string | null
  healthLoading: boolean
  createSession: (input: CreateSessionInput) => string
  patchSession: (id: string, updater: (session: ResearchSession) => ResearchSession) => void
  updateIteration: (sessionId: string, iterationId: string, partial: Partial<IterationRecord>) => void
  removeSession: (id: string) => void
  setActiveSession: (id: string | null) => void
  setActiveRun: (id: string | null) => void
  appendActivity: (event: Omit<ActivityEvent, "id" | "at">) => void
  clearActivities: () => void
  addFigure: (figure: StoredFigure) => void
  removeFigure: (id: string) => void
  attachFigure: (figureId: string, sessionId: string) => boolean
  detachFigure: (sessionId: string, fileName: string) => void
  addPapers: (sessionId: string, papers: ArxivPaper[]) => number
  setCatalog: (catalog: StrategiesResponse) => void
  setCatalogError: (message: string | null) => void
  refreshConnection: (forceCatalog?: boolean) => Promise<void>
}

function now() {
  return new Date().toISOString()
}

let inflightConnection: Promise<void> | null = null
let inflightToken = 0

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      sessions: [],
      activeSessionId: null,
      activeRunId: null,
      activities: [],
      figures: [],
      catalog: null,
      catalogError: null,
      health: null,
      healthError: null,
      healthLoading: true,
      createSession: (input) => {
        const id = crypto.randomUUID()
        const timestamp = now()
        const session: ResearchSession = {
          id,
          query: input.query.trim(),
          category: input.category,
          sortBy: input.sortBy,
          maxResults: input.maxResults,
          status: "draft",
          runPhase: null,
          createdAt: timestamp,
          updatedAt: timestamp,
          literatureFetched: false,
          papers: [],
          figures: [],
          rlParams: null,
          rlState: null,
          iterations: [],
          manuscript: null,
          lastError: null,
        }
        set((state) => ({
          sessions: [session, ...state.sessions].slice(0, 25),
          activeSessionId: id,
        }))
        return id
      },
      patchSession: (id, updater) =>
        set((state) => ({
          sessions: state.sessions.map((session) => (session.id === id ? updater(session) : session)),
        })),
      updateIteration: (sessionId, iterationId, partial) =>
        set((state) => ({
          sessions: state.sessions.map((session) =>
            session.id !== sessionId
              ? session
              : {
                  ...session,
                  updatedAt: now(),
                  iterations: session.iterations.map((iteration) =>
                    iteration.id === iterationId ? { ...iteration, ...partial } : iteration,
                  ),
                },
          ),
        })),
      removeSession: (id) =>
        set((state) => {
          const sessions = state.sessions.filter((session) => session.id !== id)
          return {
            sessions,
            activeSessionId: state.activeSessionId === id ? (sessions[0]?.id ?? null) : state.activeSessionId,
            figures: state.figures.map((figure) =>
              figure.sessionId === id ? { ...figure, sessionId: null } : figure,
            ),
          }
        }),
      setActiveSession: (id) => set({ activeSessionId: id }),
      setActiveRun: (id) => set({ activeRunId: id }),
      appendActivity: (event) =>
        set((state) => ({
          activities: [{ ...event, id: crypto.randomUUID(), at: now() }, ...state.activities].slice(0, 200),
        })),
      clearActivities: () => set({ activities: [] }),
      addFigure: (figure) => set((state) => ({ figures: [figure, ...state.figures].slice(0, 30) })),
      removeFigure: (id) =>
        set((state) => {
          const figure = state.figures.find((item) => item.id === id)
          return {
            figures: state.figures.filter((item) => item.id !== id),
            sessions: figure
              ? state.sessions.map((session) =>
                  session.id === figure.sessionId ||
                  session.figures.some((item) => item.fileName === figure.analysis.fileName)
                    ? {
                        ...session,
                        figures: session.figures.filter(
                          (item) => item.fileName !== figure.analysis.fileName && item.fileName !== figure.fileName,
                        ),
                        updatedAt: now(),
                      }
                    : session,
                )
              : state.sessions,
          }
        }),
      attachFigure: (figureId, sessionId) => {
        let attached = false
        set((state) => {
          const figure = state.figures.find((item) => item.id === figureId)
          if (!figure) return state
          attached = true
          const previousSessionId = figure.sessionId
          return {
            figures: state.figures.map((item) => (item.id === figureId ? { ...item, sessionId } : item)),
            activeSessionId: sessionId,
            sessions: state.sessions.map((session) => {
              if (session.id === sessionId) {
                const without = session.figures.filter((item) => item.fileName !== figure.analysis.fileName)
                const figures = [...without, figure.analysis].slice(-5)
                return { ...session, figures, updatedAt: now() }
              }
              if (previousSessionId && session.id === previousSessionId && previousSessionId !== sessionId) {
                return {
                  ...session,
                  figures: session.figures.filter((item) => item.fileName !== figure.analysis.fileName),
                  updatedAt: now(),
                }
              }
              return session
            }),
          }
        })
        return attached
      },
      detachFigure: (sessionId, fileName) =>
        set((state) => ({
          sessions: state.sessions.map((session) =>
            session.id === sessionId
              ? {
                  ...session,
                  figures: session.figures.filter((figure) => figure.fileName !== fileName),
                  updatedAt: now(),
                }
              : session,
          ),
          figures: state.figures.map((figure) =>
            figure.sessionId === sessionId && figure.fileName === fileName
              ? { ...figure, sessionId: null }
              : figure,
          ),
        })),
      addPapers: (sessionId, papers) => {
        let added = 0
        set((state) => ({
          sessions: state.sessions.map((session) => {
            if (session.id !== sessionId) return session
            const seen = new Set(session.papers.map((paper) => paper.arxivId))
            const next = [...session.papers]
            for (const paper of papers) {
              if (seen.has(paper.arxivId) || next.length >= 15) continue
              next.push(paper)
              seen.add(paper.arxivId)
              added += 1
            }
            return { ...session, papers: next, updatedAt: now() }
          }),
        }))
        return added
      },
      setCatalog: (catalog) => set({ catalog, catalogError: null }),
      setCatalogError: (catalogError) => set({ catalogError }),
      refreshConnection: async (forceCatalog = false) => {
        if (inflightConnection) return inflightConnection
        const token = ++inflightToken
        const run = (async () => {
          try {
            const data = await api.health()
            set({ health: data, healthError: null, healthLoading: false })
            if (forceCatalog || !get().catalog) {
              try {
                const catalog = await api.rl.strategies()
                set({ catalog, catalogError: null })
              } catch (catErr) {
                set({ catalogError: errorMessage(catErr) })
              }
            }
          } catch (error) {
            const msg = errorMessage(error)
            set({ health: null, healthError: msg, healthLoading: false })
            if (forceCatalog || !get().catalogError) {
              set({ catalogError: msg })
            }
          } finally {
            if (inflightToken === token) inflightConnection = null
          }
        })()
        inflightConnection = run
        return run
      },
    }),
    {
      name: "meridian-workspace",
      partialize: (state) => ({
        sessions: state.sessions.map((session) => ({
          ...session,
          status: session.status === "running" ? "ready" : session.status,
          runPhase: null,
        })),
        activeSessionId: state.activeSessionId,
        activities: state.activities.slice(0, 200),
        figures: state.figures.slice(0, 30),
      }),
    },
  ),
)

export function useActiveSession() {
  return useWorkspace((state) => state.sessions.find((session) => session.id === state.activeSessionId) ?? null)
}

export function strategyLabel(id: string, catalog: StrategiesResponse | null) {
  return catalog?.strategies.find((item) => item.id === id)?.label ?? id.replaceAll("_", " ")
}

export function sessionLabel(session: ResearchSession) {
  return sessionTitle(session.query)
}

export type { FigureContext }
