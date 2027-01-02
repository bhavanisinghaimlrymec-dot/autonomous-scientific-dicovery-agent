import { create } from "zustand"
import { persist } from "zustand/middleware"

export type ThemePreference = "system" | "light" | "dark"

interface PreferencesState {
  theme: ThemePreference
  apiBaseUrl: string
  setTheme: (theme: ThemePreference) => void
  setApiBaseUrl: (url: string) => void
}

const envBase = (import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/$/, "")

export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      theme: "system",
      apiBaseUrl: envBase,
      setTheme: (theme) => set({ theme }),
      setApiBaseUrl: (apiBaseUrl) => set({ apiBaseUrl: apiBaseUrl.replace(/\/$/, "") }),
    }),
    {
      name: "meridian-preferences",
      partialize: (state) => ({ theme: state.theme }),
    },
  ),
)

export function applyTheme(theme: ThemePreference) {
  const dark =
    theme === "dark" ||
    (theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  document.documentElement.classList.toggle("dark", dark)
}
