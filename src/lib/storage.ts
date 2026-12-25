import type { DiscoverySession } from '../types';
import { DEFAULT_RL_PARAMS, createInitialRLState } from './constants';

const STORAGE_KEY = 'meridian_research_sessions_v1';
const MAX_SAVED_SESSIONS = 15;

export function createNewSession(
  query = 'non-stationary multi-armed bandit UCB discounting versus Thompson sampling under abrupt drift',
  category: DiscoverySession['category'] = 'stat.ML',
  maxIterations = 3
): DiscoverySession {
  const now = new Date().toISOString();
  return {
    id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    query,
    category,
    maxIterations,
    createdAt: now,
    updatedAt: now,
    papers: [],
    selectedPaperIds: [],
    figures: [],
    iterations: [],
    rlParams: { ...DEFAULT_RL_PARAMS, weights: { ...DEFAULT_RL_PARAMS.weights } },
    rlState: createInitialRLState(DEFAULT_RL_PARAMS),
    manuscript: null,
    trace: [],
  };
}

export function loadSessions(): DiscoverySession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_SAVED_SESSIONS) as DiscoverySession[];
  } catch {
    return [];
  }
}

export function saveSessions(sessions: DiscoverySession[]): void {
  try {
    // Strip heavy image dataUrls only if storage quota is exceeded
    const trimmed = sessions.slice(0, MAX_SAVED_SESSIONS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    try {
      const compact = sessions.slice(0, 8).map((s) => ({
        ...s,
        figures: s.figures.map((f) => ({ ...f, dataUrl: '' })),
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore storage failure gracefully
    }
  }
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
