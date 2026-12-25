import { useEffect, useRef, useState } from 'react';
import type {
  ArxivCategory,
  DiscoverySession,
  ExperimentIteration,
  FigureAnalysis,
  NavTab,
  RLHyperparams,
  RLState,
  RLStrategyId,
  SandboxResult,
  TraceEvent,
} from './types';
import { getStrategyLabel } from './lib/constants';
import { createNewSession, loadSessions, saveSessions } from './lib/storage';
import { WorkspaceView } from './components/WorkspaceView';
import { LiteratureView } from './components/LiteratureView';
import { ExperimentsView } from './components/ExperimentsView';
import { PolicyView } from './components/PolicyView';
import { ManuscriptView } from './components/ManuscriptView';

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'literature', label: 'Literature' },
  { id: 'experiments', label: 'Experiments' },
  { id: 'policy', label: 'Policy RL' },
  { id: 'manuscript', label: 'Manuscript' },
];

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(body.error || `Request failed (HTTP ${res.status})`);
  }
  return body;
}

function makeTrace(
  stage: TraceEvent['stage'],
  message: string,
  detail?: string
): TraceEvent {
  return {
    id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    stage,
    message,
    detail,
  };
}

function readFileAsBase64(file: File): Promise<{ base64: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      resolve({ base64, dataUrl });
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [sessions, setSessions] = useState<DiscoverySession[]>(() => {
    const loaded = loadSessions();
    return loaded.length > 0 ? loaded : [createNewSession()];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const loaded = loadSessions();
    return loaded.length > 0 ? loaded[0].id : '';
  });
  const [activeTab, setActiveTab] = useState<NavTab>('workspace');
  const [isRunning, setIsRunning] = useState(false);
  const [isSearchingArxiv, setIsSearchingArxiv] = useState(false);
  const [isAnalyzingFigure, setIsAnalyzingFigure] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [activeStage, setActiveStage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const stopRequestedRef = useRef(false);

  const session =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  useEffect(() => {
    if (!activeSessionId && sessions[0]) {
      setActiveSessionId(sessions[0].id);
    }
  }, [activeSessionId, sessions]);

  useEffect(() => {
    saveSessions(sessions);
  }, [sessions]);

  const mutateSession = (
    targetId: string,
    updater: (prev: DiscoverySession) => DiscoverySession
  ) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === targetId ? updater(s) : s))
    );
  };

  const handleNewDiscovery = () => {
    if (isRunning) return;
    const fresh = createNewSession('', 'cs.LG', 3);
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setActiveTab('workspace');
    setErrorBanner(null);
    setStatusMessage(null);
    setActiveStage(null);
  };

  const handleDeleteSession = (id: string) => {
    if (isRunning || sessions.length <= 1) return;
    const remaining = sessions.filter((s) => s.id !== id);
    setSessions(remaining);
    if (activeSessionId === id && remaining[0]) {
      setActiveSessionId(remaining[0].id);
    }
  };

  const handleSearchArxiv = async (
    query: string,
    category: ArxivCategory,
    sortBy: 'relevance' | 'submittedDate' | 'lastUpdatedDate' = 'relevance'
  ) => {
    const targetId = session.id;
    setIsSearchingArxiv(true);
    setErrorBanner(null);
    try {
      const qs = new URLSearchParams({
        q: query,
        category,
        maxResults: '8',
        sortBy,
      });
      const data = await apiJson<{ papers: DiscoverySession['papers'] }>(
        `/api/arxiv/search?${qs.toString()}`
      );
      mutateSession(targetId, (prev) => ({
        ...prev,
        query,
        category,
        papers: data.papers,
        selectedPaperIds: data.papers.slice(0, 6).map((p) => p.id),
        updatedAt: new Date().toISOString(),
        trace: [
          ...prev.trace,
          makeTrace('literature', `Scraped ${data.papers.length} ArXiv preprints`, `Query: "${query}"`),
        ],
      }));
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ArXiv search failed.';
      setErrorBanner(msg);
      mutateSession(targetId, (prev) => ({
        ...prev,
        trace: [...prev.trace, makeTrace('error', 'ArXiv retrieval failed', msg)],
      }));
    } finally {
      setIsSearchingArxiv(false);
    }
  };

  const handleAnalyzeFigure = async (file: File) => {
    const targetId = session.id;
    setIsAnalyzingFigure(true);
    setErrorBanner(null);
    setActiveStage('multimodal');
    setStatusMessage(`Analyzing uploaded scientific figure "${file.name}"...`);
    try {
      const { base64, dataUrl } = await readFileAsBase64(file);
      const res = await apiJson<{
        analysis: Omit<FigureAnalysis, 'id' | 'fileName' | 'mimeType' | 'dataUrl' | 'analyzedAt'>;
      }>('/api/agent/analyze-figure', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          base64Data: base64,
          researchContext: session.query,
        }),
      });
      const fig: FigureAnalysis = {
        id: `fig-${Date.now()}`,
        fileName: file.name,
        mimeType: file.type,
        dataUrl,
        ...res.analysis,
        analyzedAt: new Date().toISOString(),
      };
      mutateSession(targetId, (prev) => ({
        ...prev,
        figures: [fig, ...prev.figures],
        updatedAt: new Date().toISOString(),
        trace: [
          ...prev.trace,
          makeTrace('multimodal', `Analyzed figure "${file.name}"`, fig.summary.slice(0, 120)),
        ],
      }));
      setStatusMessage(`Figure "${file.name}" analyzed and grounded into session context.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Figure analysis failed.';
      setErrorBanner(msg);
      mutateSession(targetId, (prev) => ({
        ...prev,
        trace: [...prev.trace, makeTrace('error', 'Multimodal figure analysis failed', msg)],
      }));
    } finally {
      setIsAnalyzingFigure(false);
      setActiveStage(null);
    }
  };

  const handleExecuteCode = async (code: string): Promise<SandboxResult> => {
    return apiJson<SandboxResult>('/api/sandbox/execute', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  };

  const handleFixCode = async (
    code: string,
    errorOutput: string,
    hypothesisTitle?: string
  ): Promise<{ code: string; rationale: string }> => {
    return apiJson<{ code: string; rationale: string }>('/api/agent/fix-code', {
      method: 'POST',
      body: JSON.stringify({ code, errorOutput, hypothesisTitle }),
    });
  };

  const executeSingleIteration = async (
    snapshot: DiscoverySession,
    strategyOverride?: RLStrategyId
  ): Promise<DiscoverySession> => {
    const targetId = snapshot.id;
    const iterationNumber = snapshot.iterations.length + 1;
    const chosenStrategy = strategyOverride ?? snapshot.rlState.nextRecommended;
    const stratLabel = getStrategyLabel(chosenStrategy);

    const selectedPapers = snapshot.papers.filter((p) =>
      snapshot.selectedPaperIds.includes(p.id)
    );
    const contextPapers = selectedPapers.length > 0 ? selectedPapers : snapshot.papers.slice(0, 6);

    // 1. Hypothesis formulation
    setActiveStage('hypothesis');
    setStatusMessage(`Iteration ${iterationNumber}: Formulating hypothesis (${stratLabel})...`);
    const { hypothesis } = await apiJson<{ hypothesis: ExperimentIteration['hypothesis'] }>(
      '/api/agent/hypothesize',
      {
        method: 'POST',
        body: JSON.stringify({
          query: snapshot.query,
          iteration: iterationNumber,
          strategy: chosenStrategy,
          papers: contextPapers,
          figures: snapshot.figures.map((f) => ({
            fileName: f.fileName,
            summary: f.summary,
            extractedVariables: f.extractedVariables,
            keyTrends: f.keyTrends,
            anomalies: f.anomalies,
            candidateEquations: f.candidateEquations,
            suggestedHypotheses: f.suggestedHypotheses,
          })),
          priorIterations: snapshot.iterations.map((it) => ({
            iteration: it.iteration,
            strategy: it.strategy,
            hypothesisTitle: it.hypothesis.title,
            verdict: it.reward.verdict,
            reward: it.reward.total,
            critique: it.reward.critique,
            metrics: it.sandboxResult.metrics,
          })),
        }),
      }
    );

    if (stopRequestedRef.current) throw new Error('Run stopped by user.');

    mutateSession(targetId, (prev) => ({
      ...prev,
      trace: [
        ...prev.trace,
        makeTrace('hypothesis', `Iter ${iterationNumber}: Formulated "${hypothesis.title}"`, stratLabel),
      ],
    }));

    // 2. Python experiment code generation
    setActiveStage('sandbox');
    setStatusMessage(`Iteration ${iterationNumber}: Writing experimental Python 3.11 simulation...`);
    let codeResp = await apiJson<{ code: string; rationale: string }>(
      '/api/agent/generate-code',
      {
        method: 'POST',
        body: JSON.stringify({
          query: snapshot.query,
          hypothesis: {
            title: hypothesis.title,
            statement: hypothesis.statement,
            nullHypothesis: hypothesis.nullHypothesis,
            mechanism: hypothesis.mechanism,
            experimentalProtocol: hypothesis.experimentalProtocol,
            falsificationCriteria: hypothesis.falsificationCriteria,
            targetMetrics: hypothesis.targetMetrics,
          },
          strategy: chosenStrategy,
        }),
      }
    );

    if (stopRequestedRef.current) throw new Error('Run stopped by user.');

    // 3. Execute in isolated Python sandbox (+1 autonomous self-repair pass on error)
    setStatusMessage(`Iteration ${iterationNumber}: Executing code inside isolated Python sandbox...`);
    let sandboxResult = await handleExecuteCode(codeResp.code);

    if (!sandboxResult.success && !stopRequestedRef.current) {
      mutateSession(targetId, (prev) => ({
        ...prev,
        trace: [
          ...prev.trace,
          makeTrace(
            'code',
            `Iter ${iterationNumber}: Sandbox error detected — attempting autonomous repair`,
            (sandboxResult.blockReason || sandboxResult.stderr).slice(0, 120)
          ),
        ],
      }));
      setStatusMessage(`Iteration ${iterationNumber}: Repairing Python script after sandbox diagnostic...`);
      const repaired = await handleFixCode(
        codeResp.code,
        sandboxResult.blockReason || sandboxResult.stderr || 'Execution failed.',
        hypothesis.title
      );
      codeResp = repaired;
      sandboxResult = await handleExecuteCode(codeResp.code);
    }

    mutateSession(targetId, (prev) => ({
      ...prev,
      trace: [
        ...prev.trace,
        makeTrace(
          'sandbox',
          `Iter ${iterationNumber}: Sandbox ${sandboxResult.success ? 'succeeded' : 'failed'} (${sandboxResult.durationMs} ms)`,
          `${sandboxResult.plots.length} plot(s), ${Object.keys(sandboxResult.metrics).length} metric(s)`
        ),
      ],
    }));

    if (stopRequestedRef.current) throw new Error('Run stopped by user.');

    // 4. RL Critic evaluation & policy update
    setActiveStage('rl');
    setStatusMessage(`Iteration ${iterationNumber}: Evaluating evidence and updating RL policy...`);
    const { reward, nextState } = await apiJson<{
      reward: ExperimentIteration['reward'];
      nextState: RLState;
    }>('/api/agent/evaluate-rl', {
      method: 'POST',
      body: JSON.stringify({
        query: snapshot.query,
        strategy: chosenStrategy,
        hypothesis: {
          title: hypothesis.title,
          statement: hypothesis.statement,
          falsificationCriteria: hypothesis.falsificationCriteria,
          noveltyRationale: hypothesis.noveltyRationale,
        },
        sandboxResult: {
          success: sandboxResult.success,
          blocked: sandboxResult.blocked,
          stdout: sandboxResult.stdout,
          stderr: sandboxResult.stderr,
          metrics: sandboxResult.metrics,
          plotCount: sandboxResult.plots.length,
        },
        rlState: snapshot.rlState,
        rlParams: snapshot.rlParams,
      }),
    });

    const newIteration: ExperimentIteration = {
      iteration: iterationNumber,
      strategy: chosenStrategy,
      hypothesis,
      code: codeResp.code,
      codeRationale: codeResp.rationale,
      sandboxResult,
      reward,
      timestamp: new Date().toISOString(),
    };

    const nextSnapshot: DiscoverySession = {
      ...snapshot,
      iterations: [...snapshot.iterations, newIteration],
      rlState: nextState,
      updatedAt: new Date().toISOString(),
      trace: [
        ...snapshot.trace,
        makeTrace(
          'rl',
          `Iter ${iterationNumber}: ${reward.verdict} · Reward ${reward.total.toFixed(3)}`,
          `Next RL action: ${getStrategyLabel(nextState.nextRecommended)}`
        ),
      ],
    };

    mutateSession(targetId, (prev) => ({
      ...prev,
      iterations: [...prev.iterations, newIteration],
      rlState: nextState,
      updatedAt: nextSnapshot.updatedAt,
      trace: [
        ...prev.trace,
        makeTrace(
          'rl',
          `Iter ${iterationNumber}: ${reward.verdict} · Reward ${reward.total.toFixed(3)}`,
          `Next RL action: ${getStrategyLabel(nextState.nextRecommended)}`
        ),
      ],
    }));

    return nextSnapshot;
  };

  const synthesizeManuscriptForSession = async (snapshot: DiscoverySession) => {
    setActiveStage('manuscript');
    setStatusMessage('Synthesizing formatted research manuscript from verified outputs...');
    setIsSynthesizing(true);
    try {
      const selectedPapers = snapshot.papers.filter((p) =>
        snapshot.selectedPaperIds.includes(p.id)
      );
      const contextPapers = selectedPapers.length > 0 ? selectedPapers : snapshot.papers.slice(0, 8);

      const { manuscript } = await apiJson<{
        manuscript: NonNullable<DiscoverySession['manuscript']>;
      }>('/api/agent/synthesize-draft', {
        method: 'POST',
        body: JSON.stringify({
          query: snapshot.query,
          papers: contextPapers,
          figures: snapshot.figures.map((f) => ({
            fileName: f.fileName,
            summary: f.summary,
            extractedVariables: f.extractedVariables,
            keyTrends: f.keyTrends,
            anomalies: f.anomalies,
            candidateEquations: f.candidateEquations,
            suggestedHypotheses: f.suggestedHypotheses,
          })),
          iterations: snapshot.iterations.map((it) => ({
            iteration: it.iteration,
            strategy: it.strategy,
            hypothesis: {
              title: it.hypothesis.title,
              statement: it.hypothesis.statement,
              nullHypothesis: it.hypothesis.nullHypothesis,
              mechanism: it.hypothesis.mechanism,
              falsificationCriteria: it.hypothesis.falsificationCriteria,
              citedArxivIds: it.hypothesis.citedArxivIds,
            },
            sandboxSuccess: it.sandboxResult.success,
            stdout: it.sandboxResult.stdout,
            metrics: it.sandboxResult.metrics,
            reward: it.reward,
          })),
          cumulativeReturn: snapshot.rlState.cumulativeReturn,
        }),
      });

      mutateSession(snapshot.id, (prev) => ({
        ...prev,
        manuscript,
        updatedAt: new Date().toISOString(),
        trace: [
          ...prev.trace,
          makeTrace('manuscript', `Draft synthesized: "${manuscript.title}"`),
        ],
      }));
      return manuscript;
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleRunAutonomous = async () => {
    if (!session.query.trim() || isRunning) return;
    stopRequestedRef.current = false;
    setIsRunning(true);
    setErrorBanner(null);

    let working: DiscoverySession = { ...session };

    try {
      // Step 1: Scrape live ArXiv preprints if none loaded for this session
      if (working.papers.length === 0) {
        setActiveStage('literature');
        setStatusMessage(`Scraping ArXiv preprints for "${working.query}"...`);
        const qs = new URLSearchParams({
          q: working.query,
          category: working.category,
          maxResults: '8',
          sortBy: 'relevance',
        });
        try {
          const arxivData = await apiJson<{ papers: DiscoverySession['papers'] }>(
            `/api/arxiv/search?${qs.toString()}`
          );
          working = {
            ...working,
            papers: arxivData.papers,
            selectedPaperIds: arxivData.papers.slice(0, 6).map((p) => p.id),
          };
          mutateSession(working.id, (prev) => ({
            ...prev,
            papers: arxivData.papers,
            selectedPaperIds: arxivData.papers.slice(0, 6).map((p) => p.id),
            trace: [
              ...prev.trace,
              makeTrace(
                'literature',
                `Retrieved ${arxivData.papers.length} ArXiv preprints`,
                working.category
              ),
            ],
          }));
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'ArXiv unavailable.';
          mutateSession(working.id, (prev) => ({
            ...prev,
            trace: [
              ...prev.trace,
              makeTrace('literature', 'ArXiv unreachable — proceeding from first principles', msg),
            ],
          }));
        }
      }

      if (stopRequestedRef.current) throw new Error('Run stopped by user.');

      // Step 2: Autonomous RL Discovery Loop
      const remaining = Math.max(1, working.maxIterations - working.iterations.length);
      for (let i = 0; i < remaining; i++) {
        if (stopRequestedRef.current) break;
        working = await executeSingleIteration(working);
      }

      if (stopRequestedRef.current) throw new Error('Run stopped by user.');

      // Step 3: Synthesize complete research manuscript
      await synthesizeManuscriptForSession(working);
      setStatusMessage(
        `Discovery complete: ${working.iterations.length} iteration${working.iterations.length === 1 ? '' : 's'} executed and manuscript drafted.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Autonomous discovery encountered an error.';
      if (msg !== 'Run stopped by user.') {
        setErrorBanner(msg);
      }
      setStatusMessage(msg === 'Run stopped by user.' ? 'Autonomous run stopped.' : null);
      mutateSession(session.id, (prev) => ({
        ...prev,
        trace: [...prev.trace, makeTrace('error', msg)],
      }));
    } finally {
      setIsRunning(false);
      setActiveStage(null);
    }
  };

  const handleRunNextIteration = async () => {
    if (isRunning) return;
    stopRequestedRef.current = false;
    setIsRunning(true);
    setErrorBanner(null);
    try {
      await executeSingleIteration(session);
      setStatusMessage('Additional RL iteration completed.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Iteration failed.';
      setErrorBanner(msg);
    } finally {
      setIsRunning(false);
      setActiveStage(null);
    }
  };

  const handleUpdateRLParams = async (nextParams: RLHyperparams) => {
    mutateSession(session.id, (prev) => ({ ...prev, rlParams: nextParams }));
    try {
      const { rlState } = await apiJson<{ rlState: RLState }>('/api/rl/recompute', {
        method: 'POST',
        body: JSON.stringify({ rlState: session.rlState, rlParams: nextParams }),
      });
      mutateSession(session.id, (prev) => ({ ...prev, rlState }));
    } catch {
      // keep optimistic param update
    }
  };

  const handleSelectStrategyOverride = (strategy: RLStrategyId) => {
    mutateSession(session.id, (prev) => ({
      ...prev,
      rlState: { ...prev.rlState, nextRecommended: strategy },
      trace: [
        ...prev.trace,
        makeTrace('rl', `Prioritized next strategy: ${getStrategyLabel(strategy)}`),
      ],
    }));
  };

  const handleManualSynthesize = async () => {
    if (isRunning || session.iterations.length === 0) return;
    setErrorBanner(null);
    try {
      await synthesizeManuscriptForSession(session);
      setStatusMessage('Research manuscript updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to synthesize manuscript.';
      setErrorBanner(msg);
    } finally {
      setActiveStage(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('workspace')}
            className="font-editorial text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Meridian
          </button>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-6 text-sm font-medium">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-700 text-slate-900 dark:text-slate-100'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleNewDiscovery}
              disabled={isRunning}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              New Discovery
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav aria-label="Mobile" className="md:hidden flex items-center gap-4 px-4 py-2 overflow-x-auto border-t border-slate-100 dark:border-slate-800 text-xs font-medium">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 pb-1 border-b-2 ${
                  active ? 'border-blue-700 text-slate-900 dark:text-slate-100' : 'border-transparent text-slate-500'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9">
        {activeTab === 'workspace' && (
          <WorkspaceView
            session={session}
            sessions={sessions}
            isRunning={isRunning}
            activeStage={activeStage}
            statusMessage={statusMessage}
            errorBanner={errorBanner}
            onUpdateConfig={(patch) => mutateSession(session.id, (prev) => ({ ...prev, ...patch }))}
            onRunAutonomous={handleRunAutonomous}
            onRunNextIteration={handleRunNextIteration}
            onStopRun={() => {
              stopRequestedRef.current = true;
            }}
            onAnalyzeFigure={handleAnalyzeFigure}
            onSelectSession={(id) => {
              if (!isRunning) setActiveSessionId(id);
            }}
            onDeleteSession={handleDeleteSession}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'literature' && (
          <LiteratureView
            query={session.query}
            category={session.category}
            papers={session.papers}
            selectedPaperIds={session.selectedPaperIds}
            figures={session.figures}
            isSearching={isSearchingArxiv}
            isAnalyzingFigure={isAnalyzingFigure}
            onSearchArxiv={handleSearchArxiv}
            onTogglePaper={(paperId) =>
              mutateSession(session.id, (prev) => ({
                ...prev,
                selectedPaperIds: prev.selectedPaperIds.includes(paperId)
                  ? prev.selectedPaperIds.filter((id) => id !== paperId)
                  : [...prev.selectedPaperIds, paperId],
              }))
            }
            onAnalyzeFigure={handleAnalyzeFigure}
            onRemoveFigure={(id) =>
              mutateSession(session.id, (prev) => ({
                ...prev,
                figures: prev.figures.filter((f) => f.id !== id),
              }))
            }
          />
        )}

        {activeTab === 'experiments' && (
          <ExperimentsView
            iterations={session.iterations}
            onExecuteCode={handleExecuteCode}
            onFixCode={handleFixCode}
          />
        )}

        {activeTab === 'policy' && (
          <PolicyView
            rlState={session.rlState}
            rlParams={session.rlParams}
            onUpdateParams={handleUpdateRLParams}
            onSelectStrategyOverride={handleSelectStrategyOverride}
          />
        )}

        {activeTab === 'manuscript' && (
          <ManuscriptView
            manuscript={session.manuscript}
            iterations={session.iterations}
            isSynthesizing={isSynthesizing}
            onSynthesize={handleManualSynthesize}
          />
        )}
      </main>

      <footer className="no-print border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>Meridian Research · Autonomous Scientific Discovery Workbench</span>
          <span>Live ArXiv API · Isolated Python 3.11 Sandbox · UCB1 Reinforcement Learning</span>
        </div>
      </footer>
    </div>
  );
}
