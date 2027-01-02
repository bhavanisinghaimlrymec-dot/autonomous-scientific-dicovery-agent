export function formatTime(iso?: string | null) {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export function formatDuration(ms?: number | null) {
  if (ms == null || Number.isNaN(ms)) return "—"
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

export function formatScore(value: number | null | undefined, digits = 3) {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  })
}

export function formatMetric(value: number | string) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "—"
    const abs = Math.abs(value)
    if (abs !== 0 && (abs < 0.001 || abs >= 100000)) return value.toExponential(3)
    return value.toLocaleString(undefined, { maximumFractionDigits: 4 })
  }
  return value
}

export function sessionTitle(query: string) {
  const compact = query.trim().replace(/\s+/g, " ")
  return compact.length > 84 ? `${compact.slice(0, 81)}…` : compact
}

export function clipText(value: string, max: number) {
  const compact = value.replace(/\s+/g, " ").trim()
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact
}

export function downloadText(filename: string, contents: string, mime: string) {
  const blob = new Blob([contents], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function copyText(value: string) {
  await navigator.clipboard.writeText(value)
}

export function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}
