import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { PageHeader } from "@/components/layout/PageHeader"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardBody, CardHeader } from "@/components/ui/card"
import { Callout } from "@/components/ui/feedback"
import { Field, Input, Select } from "@/components/ui/field"
import { api, errorMessage } from "@/services/api"
import { applyTheme, usePreferences, type ThemePreference } from "@/store/preferences"
import { useWorkspace } from "@/store/workspace"
import { API_CONTRACT, type ServiceInfo } from "@/types/api"

export function SettingsPage() {
  const theme = usePreferences((state) => state.theme)
  const setTheme = usePreferences((state) => state.setTheme)
  const apiBaseUrl = usePreferences((state) => state.apiBaseUrl)
  const setApiBaseUrl = usePreferences((state) => state.setApiBaseUrl)

  const refreshConnection = useWorkspace((state) => state.refreshConnection)
  const clearActivities = useWorkspace((state) => state.clearActivities)

  const [urlDraft, setUrlDraft] = useState(apiBaseUrl)
  const [testing, setTesting] = useState(false)
  const [serviceInfo, setServiceInfo] = useState<ServiceInfo | null>(null)
  const [testError, setTestError] = useState<string | null>(null)

  async function handleSaveUrl(event: FormEvent) {
    event.preventDefault()
    const cleaned = urlDraft.trim().replace(/\/$/, "")
    if (!cleaned) {
      toast.error("Backend API URL cannot be empty.")
      return
    }
    setApiBaseUrl(cleaned)
    setUrlDraft(cleaned)
    await handleTestConnection(cleaned)
  }

  async function handleTestConnection(overrideUrl?: string) {
    setTesting(true)
    setTestError(null)
    try {
      if (overrideUrl) setApiBaseUrl(overrideUrl)
      const [info] = await Promise.all([api.serviceInfo(), refreshConnection()])
      setServiceInfo(info)
      toast.success("Connected to backend API.")
    } catch (error) {
      const msg = errorMessage(error)
      setTestError(msg)
      toast.error(msg)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        kicker="Configuration"
        title="Settings & API diagnostics"
        description="Configure the backend endpoint, select theme mode, and verify API routes."
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Backend API connection" description="Default FastAPI / Python backend port is 8000." />
          <CardBody className="space-y-4">
            <form className="space-y-3" onSubmit={handleSaveUrl}>
              <Field
                label="API Base URL"
                hint="Example: http://127.0.0.1:8000 (make sure backend CORS_ORIGINS allows this origin)"
              >
                <Input value={urlDraft} onChange={(event) => setUrlDraft(event.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={testing}>
                  Save & Test Connection
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const fallback = "http://127.0.0.1:8000"
                    setUrlDraft(fallback)
                    setApiBaseUrl(fallback)
                    void handleTestConnection(fallback)
                  }}
                >
                  Reset Default
                </Button>
              </div>
            </form>

            {testError ? (
              <Callout tone="danger" title="Connection failed">
                {testError}
              </Callout>
            ) : null}

            {serviceInfo ? (
              <dl className="space-y-1.5 rounded-md border border-border p-3 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Service</dt>
                  <dd className="font-mono">{serviceInfo.service || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Version</dt>
                  <dd className="font-mono">{serviceInfo.version || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Model</dt>
                  <dd className="font-mono">{serviceInfo.model || "—"}</dd>
                </div>
              </dl>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Appearance & workspace" description="Preferences and browser-local storage controls." />
          <CardBody className="space-y-4">
            <Field label="Theme preference">
              <Select
                value={theme}
                onChange={(event) => {
                  const next = event.target.value as ThemePreference
                  setTheme(next)
                  applyTheme(next)
                }}
              >
                <option value="system">System default</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </Select>
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3">
              <div>
                <div className="text-sm font-medium">API activity log</div>
                <div className="text-xs text-muted-foreground">Clear recorded API request history in this browser.</div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  clearActivities()
                  toast.success("Activity log cleared.")
                }}
              >
                Clear Log
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Backend API contract" description="Expected FastAPI / serve.py endpoints." />
        <CardBody>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Endpoint</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
                {API_CONTRACT.map((row) => (
                  <tr key={row.path}>
                    <td>
                      <Badge tone={row.method === "GET" ? "info" : "neutral"}>{row.method}</Badge>
                    </td>
                    <td className="font-mono text-xs">{row.path}</td>
                    <td className="text-sm text-muted-foreground">{row.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardBody>
      </Card>
    </div>
  )
}
