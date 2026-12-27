import { useState, type ChangeEvent, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { PageHeader } from "@/components/layout/PageHeader"
import { Definition } from "@/components/research/Blocks"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardBody, CardHeader } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/feedback"
import { Field, Input, Select, Textarea } from "@/components/ui/field"
import { api, errorMessage } from "@/services/api"
import { sessionLabel, useWorkspace } from "@/store/workspace"
import type { StoredFigure } from "@/types/api"
import { formatTime } from "@/utils/format"
import { normalizeAnalysis } from "@/utils/normalize"

const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"] as const)
type AllowedMime = "image/png" | "image/jpeg" | "image/webp"

export function FiguresPage() {
  const navigate = useNavigate()
  const sessions = useWorkspace((state) => state.sessions)
  const activeSessionId = useWorkspace((state) => state.activeSessionId)
  const figures = useWorkspace((state) => state.figures)
  const addFigure = useWorkspace((state) => state.addFigure)
  const removeFigure = useWorkspace((state) => state.removeFigure)
  const attachFigure = useWorkspace((state) => state.attachFigure)

  const [file, setFile] = useState<File | null>(null)
  const [researchContext, setResearchContext] = useState("")
  const [targetSessionId, setTargetSessionId] = useState(activeSessionId ?? "")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0] ?? null
    setError(null)
    if (picked && !ALLOWED_MIME.has(picked.type as AllowedMime)) {
      setError("Unsupported file type. Upload a PNG, JPEG, or WebP image.")
      setFile(null)
      return
    }
    setFile(picked)
  }

  async function handleAnalyze(event: FormEvent) {
    event.preventDefault()
    if (!file) {
      setError("Select a PNG, JPEG, or WebP figure first.")
      return
    }
    if (!ALLOWED_MIME.has(file.type as AllowedMime)) {
      setError("Unsupported file type. Upload a PNG, JPEG, or WebP image.")
      return
    }
    setError(null)
    setLoading(true)
    try {
      const base64Data = await readAsBase64(file)
      if (base64Data.length < 10 || base64Data.length > 8_000_000) {
        throw new Error("Encoded image must be under 8 MB base64.")
      }
      const response = await api.agent.analyzeFigure(
        {
          fileName: file.name.slice(0, 200),
          mimeType: file.type as AllowedMime,
          base64Data,
          researchContext: researchContext.trim().slice(0, 1000) || undefined,
        },
        targetSessionId || null,
      )
      const analysis = normalizeAnalysis(response.analysis, file.name.slice(0, 200))
      const entry: StoredFigure = {
        id: crypto.randomUUID(),
        fileName: analysis.fileName,
        mimeType: file.type as AllowedMime,
        researchContext: researchContext.trim().slice(0, 1000),
        analysis,
        sessionId: null,
        analyzedAt: new Date().toISOString(),
      }
      addFigure(entry)
      if (targetSessionId) {
        attachFigure(entry.id, targetSessionId)
      }
      setFile(null)
      setResearchContext("")
      toast.success(`Analyzed ${analysis.fileName}.`)
    } catch (err) {
      const msg = errorMessage(err)
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        kicker="Multimodal Vision"
        title="Scientific figure analyzer"
        description="Upload plots, charts, or microscopy images to extract variables, trends, anomalies, and governing equations for research sessions."
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Upload & analyze figure" description="POST /api/agent/analyze-figure (PNG, JPEG, WebP)" />
          <CardBody>
            <form className="space-y-3" onSubmit={handleAnalyze}>
              <Field label="Figure image" error={error ?? undefined} hint="PNG, JPEG, or WebP up to ~5.8 MB raw">
                <Input type="file" accept="image/png,image/jpeg,image/webp" onChange={onFileChange} />
              </Field>
              <Field label="Research context (optional)" hint="Guides variable and equation extraction">
                <Textarea
                  value={researchContext}
                  onChange={(event) => setResearchContext(event.target.value)}
                  placeholder="e.g., Learning rate sensitivity curve from Section 4"
                  maxLength={1000}
                />
              </Field>
              <Field label="Attach to session (optional)">
                <Select value={targetSessionId} onChange={(event) => setTargetSessionId(event.target.value)}>
                  <option value="">Save to library only</option>
                  {sessions.map((session) => (
                    <option key={session.id} value={session.id}>
                      {sessionLabel(session)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button className="w-full" type="submit" loading={loading}>
                Analyze Figure
              </Button>
            </form>
          </CardBody>
        </Card>

        <div className="min-w-0 space-y-4">
          {figures.length === 0 ? (
            <EmptyState
              title="No figures analyzed yet"
              body="Upload a scientific plot or diagram on the left to extract structured variables, anomalies, and candidate hypotheses."
            />
          ) : (
            figures.map((item) => {
              const attachedSession = sessions.find((s) => s.id === item.sessionId)
              return (
                <Card key={item.id}>
                  <CardHeader
                    title={item.fileName}
                    description={`Analyzed ${formatTime(item.analyzedAt)} · ${item.mimeType}`}
                    actions={
                      <div className="flex flex-wrap items-center gap-2">
                        {attachedSession ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => navigate(`/research/${attachedSession.id}`)}
                          >
                            Attached: {sessionLabel(attachedSession)}
                          </Button>
                        ) : sessions.length > 0 ? (
                          <Select
                            className="h-8 w-48 text-xs"
                            value=""
                            onChange={(event) => {
                              if (event.target.value && attachFigure(item.id, event.target.value)) {
                                toast.success("Attached figure to session.")
                              }
                            }}
                          >
                            <option value="">Attach to session...</option>
                            {sessions.map((s) => (
                              <option key={s.id} value={s.id}>
                                {sessionLabel(s)}
                              </option>
                            ))}
                          </Select>
                        ) : null}
                        <Button size="sm" variant="ghost" onClick={() => removeFigure(item.id)}>
                          Delete
                        </Button>
                      </div>
                    }
                  />
                  <CardBody className="space-y-3">
                    {item.researchContext ? (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Badge>Context</Badge>
                        <span>{item.researchContext}</span>
                      </div>
                    ) : null}
                    <Definition
                      items={[
                        { label: "Summary", value: item.analysis.summary },
                        { label: "Variables", value: item.analysis.extractedVariables.join(", ") },
                        { label: "Key Trends", value: item.analysis.keyTrends.join("; ") },
                        { label: "Anomalies", value: item.analysis.anomalies.join("; ") },
                        { label: "Candidate Equations", value: item.analysis.candidateEquations.join("; ") },
                        { label: "Suggested Hypotheses", value: item.analysis.suggestedHypotheses.join("; ") },
                      ]}
                    />
                  </CardBody>
                </Card>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : ""
      const idx = value.indexOf(",")
      resolve(idx >= 0 ? value.slice(idx + 1) : value)
    }
    reader.onerror = () => reject(new Error("Could not read image file."))
    reader.readAsDataURL(file)
  })
}
