import { useRef, type ChangeEvent } from 'react';
import {
  ArrowRight,
  ImagePlus,
  Loader2,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  ArxivCategory,
  DiscoverySession,
  NavTab,
} from '../types';
import {
  ARXIV_CATEGORIES,
  EXAMPLE_PROMPTS,
  getStrategyLabel,
} from '../lib/constants';
import { PipelineDiagram } from './PipelineDiagram';
import { ScientificPlot } from './ScientificPlot';

interface WorkspaceViewProps {
  session: DiscoverySession;
  sessions: DiscoverySession[];
  isRunning: boolean;
  activeStage: string | null;
  statusMessage: string | null;
  errorBanner: string | null;
  onUpdateConfig: (patch: Partial<Pick<DiscoverySession, 'query' | 'category' | 'maxIterations'>>) => void;
  onRunAutonomous: () => Promise<void>;
  onRunNextIteration: () => Promise<void>;
  onStopRun: () => void;
  onAnalyzeFigure: (file: File) => Promise<void>;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onNavigate: (tab: NavTab) => void;
}

export function WorkspaceView({
  session,
  sessions,
  isRunning,
  activeStage,
  statusMessage,
  errorBanner,
  onUpdateConfig,
  onRunAutonomous,
  onRunNextIteration,
  onStopRun,
  onAnalyzeFigure,
  onSelectSession,
  onDeleteSession,
  onNavigate,
}: WorkspaceViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return;
    if (file.size > 5 * 1024 * 1024) return;
    await onAnalyzeFigure(file);
  };

  const latestIteration =
    session.iterations.length > 0 ? session.iterations[session.iterations.length - 1] : null;

  const pipelineSteps = [
    {
      id: 'literature',
      label: '01 Literature',
      meta: `${session.papers.length} papers`,
      tab: 'literature' as NavTab,
    },
    {
      id: 'hypothesis',
      label: '02 Hypothesis',
      meta: `${session.iterations.length} formulated`,
      tab: 'workspace' as NavTab,
    },
    {
      id: 'sandbox',
      label: '03 Python Sandbox',
      meta: `${session.iterations.filter((i) => i.sandboxResult.success).length}/${session.iterations.length} passed`,
      tab: 'experiments' as NavTab,
    },
    {
      id: 'rl',
      label: '04 RL Policy',
      meta: `Return ${session.rlState.cumulativeReturn.toFixed(2)}`,
      tab: 'policy' as NavTab,
    },
    {
      id: 'manuscript',
      label: '05 Manuscript',
      meta: session.manuscript ? 'Draft ready' : 'Pending',
      tab: 'manuscript' as NavTab,
    },
  ];

  const getVerdictColor = (verdict: string) => {
    switch (verdict) {
      case 'Supported':
        return 'text-teal-700 dark:text-teal-400';
      case 'Partial':
        return 'text-blue-700 dark:text-blue-400';
      case 'Refuted':
        return 'text-rose-700 dark:text-rose-400';
      default:
        return 'text-amber-700 dark:text-amber-400';
    }
  };

  const getVerdictGlyph = (verdict: string) => {
    switch (verdict) {
      case 'Supported':
        return '●';
      case 'Partial':
        return '◐';
      case 'Refuted':
        return '✖';
      default:
        return '▲';
    }
  };

  return (
    <div className="space-y-7">
      {/* Compact Editorial Inquiry Header */}
      <section className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-3xl">
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-slate-900 dark:text-slate-100 leading-tight text-balance">
              Autonomous Multimodal Scientific Discovery
            </h1>
            <p className="mt-2 text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed max-w-[68ch]">
              Retrieve recent ArXiv preprints, ground hypotheses in uploaded scientific figures, run isolated Python simulations, steer exploration with UCB1 reinforcement learning, and synthesize formatted research drafts.
            </p>
          </div>
          {session.manuscript && (
            <button
              type="button"
              onClick={() => onNavigate('manuscript')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer self-start lg:self-end"
            >
              Read synthesized manuscript
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Research Launch Panel */}
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-5 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-6">
              <label
                htmlFor="research-query"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Research Question
              </label>
              <input
                id="research-query"
                type="text"
                value={session.query}
                onChange={(e) => onUpdateConfig({ query: e.target.value })}
                disabled={isRunning}
                placeholder="Describe the scientific phenomenon or algorithmic hypothesis to investigate..."
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 disabled:opacity-60"
              />
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="arxiv-domain"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                ArXiv Domain
              </label>
              <select
                id="arxiv-domain"
                value={session.category}
                onChange={(e) => onUpdateConfig({ category: e.target.value as ArxivCategory })}
                disabled={isRunning}
                className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 disabled:opacity-60"
              >
                {ARXIV_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-1">
              <label
                htmlFor="rl-iterations"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                RL Cycles
              </label>
              <input
                id="rl-iterations"
                type="number"
                min={1}
                max={5}
                value={session.maxIterations}
                onChange={(e) =>
                  onUpdateConfig({
                    maxIterations: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                  })
                }
                disabled={isRunning}
                className="w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 disabled:opacity-60"
              />
            </div>

            <div className="lg:col-span-3 flex items-center gap-2">
              {isRunning ? (
                <button
                  type="button"
                  onClick={onStopRun}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  Stop Run
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRunAutonomous}
                  disabled={!session.query.trim()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  Start Discovery
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isRunning}
                title="Attach scientific figure for multimodal grounding"
                aria-label="Attach scientific figure"
                className="p-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors shrink-0 cursor-pointer disabled:opacity-50"
              >
                <ImagePlus className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </div>
          </div>

          {/* Example Inquiries & Attached Figures */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500">
              <span className="font-medium text-slate-600 dark:text-slate-400">Presets:</span>
              {EXAMPLE_PROMPTS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isRunning}
                  onClick={() =>
                    onUpdateConfig({ query: preset.query, category: preset.category })
                  }
                  className="hover:text-blue-700 dark:hover:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {session.figures.length > 0 && (
              <span className="font-mono text-teal-700 dark:text-teal-400">
                {session.figures.length} figure{session.figures.length === 1 ? '' : 's'} attached
              </span>
            )}
          </div>
        </div>

        {/* Live Progress / Error Strip */}
        {(isRunning || statusMessage) && (
          <div className="flex items-center gap-2.5 px-4 py-2.5 border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 rounded-md text-sm text-blue-900 dark:text-blue-200">
            {isRunning && <Loader2 className="w-4 h-4 animate-spin shrink-0 text-blue-700 dark:text-blue-400" />}
            <span>{statusMessage}</span>
          </div>
        )}

        {errorBanner && (
          <div className="px-4 py-2.5 border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 rounded-md text-sm text-rose-800 dark:text-rose-200">
            {errorBanner}
          </div>
        )}
      </section>

      {/* 5-Stage Unboxed Progress Ribbon */}
      <nav aria-label="Pipeline stages" className="grid grid-cols-2 sm:grid-cols-5 border-b border-slate-200 dark:border-slate-800">
        {pipelineSteps.map((st) => {
          const active = activeStage === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => onNavigate(st.tab)}
              className={`text-left py-3 px-2 border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-blue-700 text-blue-700 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="text-xs font-medium whitespace-nowrap truncate">{st.label}</div>
              <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5 whitespace-nowrap truncate">
                {st.meta}
              </div>
            </button>
          );
        })}
      </nav>

      {/* Asymmetric Split Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: Execution Trace + Saved Sessions */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Agent Activity Log
              </h2>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {session.trace.length} events
              </span>
            </div>
            <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {session.trace.length === 0 ? (
                <div className="p-5 text-xs text-slate-500">
                  Activity events from ArXiv scraping, hypothesis generation, sandbox execution, and RL policy updates will appear here.
                </div>
              ) : (
                [...session.trace].reverse().map((ev) => (
                  <div key={ev.id} className="px-4 py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                      <span className={ev.stage === 'error' ? 'text-rose-600' : 'text-slate-500'}>
                        {ev.stage}
                      </span>
                      <span className="tabular-nums">{ev.timestamp.slice(11, 19)}</span>
                    </div>
                    <div className="text-slate-800 dark:text-slate-200 leading-snug">{ev.message}</div>
                    {ev.detail && <div className="text-[11px] text-slate-500 leading-snug">{ev.detail}</div>}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Saved Discovery Runs
              </h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[260px] overflow-y-auto">
              {sessions.map((s) => {
                const isCurrent = s.id === session.id;
                return (
                  <div
                    key={s.id}
                    className={`px-4 py-3 flex items-start gap-2 transition-colors ${
                      isCurrent ? 'bg-blue-50/50 dark:bg-blue-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSession(s.id)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className={`text-xs font-medium line-clamp-2 ${isCurrent ? 'text-blue-800 dark:text-blue-300' : 'text-slate-800 dark:text-slate-200'}`}>
                        {s.query}
                      </div>
                      <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
                        {s.iterations.length} iter · {s.papers.length} papers · {s.category}
                      </div>
                    </button>
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteSession(s.id)}
                        aria-label="Delete saved run"
                        className="p-1 text-slate-400 hover:text-rose-600 rounded shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Main Viewport Stage */}
        <div className="lg:col-span-8 space-y-6">
          {!latestIteration ? (
            <div className="space-y-6">
              <PipelineDiagram activeStage={activeStage} />

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-200 dark:border-slate-800 pt-5">
                <div>
                  <div className="text-xs font-mono text-slate-500">Literature Grounding</div>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    Queries the live ArXiv Atom feed directly and parses citations, abstracts, and publication metadata.
                  </p>
                </div>
                <div>
                  <div className="text-xs font-mono text-slate-500">Sandboxed Validation</div>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    Executes generated Python 3.11 code in an AST-checked, isolated runtime with auto-repair on failures.
                  </p>
                </div>
                <div>
                  <div className="text-xs font-mono text-slate-500">RL Strategy Steering</div>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    Updates a UCB1 and softmax policy across five experimental strategies using calibrated critic rewards.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Latest Hypothesis Summary */}
              <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-500">
                  <span>
                    Iteration {latestIteration.iteration} · {getStrategyLabel(latestIteration.strategy)}
                  </span>
                  <span className={`font-semibold ${getVerdictColor(latestIteration.reward.verdict)}`}>
                    {getVerdictGlyph(latestIteration.reward.verdict)} {latestIteration.reward.verdict} · Reward {latestIteration.reward.total.toFixed(3)}
                  </span>
                </div>

                <h2 className="font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                  {latestIteration.hypothesis.title}
                </h2>

                <p className="text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  {latestIteration.hypothesis.statement}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">Null Hypothesis</div>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                      {latestIteration.hypothesis.nullHypothesis}
                    </p>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">Falsification Criteria</div>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                      {latestIteration.hypothesis.falsificationCriteria}
                    </p>
                  </div>
                </div>

                {/* Critic Feedback */}
                <div className="bg-slate-50 dark:bg-slate-800/50 rounded-md p-4 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                    <span>Rigor {latestIteration.reward.empiricalRigor.toFixed(2)}</span>
                    <span>Novelty {latestIteration.reward.novelty.toFixed(2)}</span>
                    <span>Reliability {latestIteration.reward.executionReliability.toFixed(2)}</span>
                    <span>Effect {latestIteration.reward.effectMagnitude.toFixed(2)}</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                    {latestIteration.reward.critique}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('experiments')}
                    className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Inspect Python code & stdout →
                  </button>
                  <button
                    type="button"
                    onClick={onRunNextIteration}
                    disabled={isRunning}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Run +1 RL Iteration ({getStrategyLabel(session.rlState.nextRecommended)})
                  </button>
                </div>
              </section>

              {/* Latest Plot(s) */}
              {latestIteration.sandboxResult.plots.map((plot) => (
                <ScientificPlot key={plot.id} plot={plot} height={280} />
              ))}

              {/* Iteration History Table */}
              <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Experiment Iteration Summary
                  </h3>
                  <button
                    type="button"
                    onClick={() => onNavigate('policy')}
                    className="text-xs text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Policy details
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 bg-slate-50 dark:bg-slate-800/40">
                        <th className="px-4 py-2 font-medium">#</th>
                        <th className="px-3 py-2 font-medium">Strategy</th>
                        <th className="px-3 py-2 font-medium">Hypothesis</th>
                        <th className="px-3 py-2 font-medium">Verdict</th>
                        <th className="px-4 py-2 font-medium text-right">Reward</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {session.iterations.map((it) => (
                        <tr key={it.hypothesis.id}>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">{it.iteration}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {getStrategyLabel(it.strategy)}
                          </td>
                          <td className="px-3 py-2.5 text-slate-900 dark:text-slate-100 max-w-xs truncate">
                            {it.hypothesis.title}
                          </td>
                          <td className={`px-3 py-2.5 whitespace-nowrap font-medium ${getVerdictColor(it.reward.verdict)}`}>
                            {getVerdictGlyph(it.reward.verdict)} {it.reward.verdict}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {it.reward.total.toFixed(3)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
