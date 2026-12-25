import { useEffect, useState } from 'react';
import { Loader2, Play, ShieldCheck, Wrench } from 'lucide-react';
import type { ExperimentIteration, SandboxResult } from '../types';
import { STARTER_PYTHON_EXPERIMENT, getStrategyLabel } from '../lib/constants';
import { ScientificPlot } from './ScientificPlot';

interface ExperimentsViewProps {
  iterations: ExperimentIteration[];
  onExecuteCode: (code: string) => Promise<SandboxResult>;
  onFixCode: (code: string, errorOutput: string, hypothesisTitle?: string) => Promise<{ code: string; rationale: string }>;
}

export function ExperimentsView({ iterations, onExecuteCode, onFixCode }: ExperimentsViewProps) {
  const [selectedIdx, setSelectedIdx] = useState<number>(iterations.length > 0 ? iterations.length - 1 : -1);
  const [code, setCode] = useState<string>(
    iterations.length > 0 ? iterations[iterations.length - 1].code : STARTER_PYTHON_EXPERIMENT
  );
  const [result, setResult] = useState<SandboxResult | null>(
    iterations.length > 0 ? iterations[iterations.length - 1].sandboxResult : null
  );
  const [isRunning, setIsRunning] = useState(false);
  const [isFixing, setIsFixing] = useState(false);
  const [fixNote, setFixNote] = useState<string | null>(null);

  useEffect(() => {
    if (iterations.length > 0 && selectedIdx === -1) {
      const latest = iterations.length - 1;
      setSelectedIdx(latest);
      setCode(iterations[latest].code);
      setResult(iterations[latest].sandboxResult);
    }
  }, [iterations, selectedIdx]);

  const handleSelectIteration = (idx: number) => {
    setSelectedIdx(idx);
    setFixNote(null);
    if (idx === -1) {
      setCode(STARTER_PYTHON_EXPERIMENT);
      setResult(null);
    } else {
      const it = iterations[idx];
      if (it) {
        setCode(it.code);
        setResult(it.sandboxResult);
      }
    }
  };

  const handleRun = async () => {
    setIsRunning(true);
    setFixNote(null);
    try {
      const res = await onExecuteCode(code);
      setResult(res);
    } finally {
      setIsRunning(false);
    }
  };

  const handleFix = async () => {
    if (!result || result.success) return;
    setIsFixing(true);
    setFixNote(null);
    try {
      const errText = result.blockReason || result.stderr || 'Runtime error occurred.';
      const title = selectedIdx >= 0 ? iterations[selectedIdx]?.hypothesis.title : 'Scratchpad experiment';
      const fixed = await onFixCode(code, errText, title);
      setCode(fixed.code);
      setFixNote(fixed.rationale);
    } finally {
      setIsFixing(false);
    }
  };

  const lineCount = code.split('\n').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-100">
            Python Experiment Sandbox
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Execute experimental simulations inside an AST-validated, isolated Python 3.11 runtime with structured plot parsing.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
          <span>Isolated stdlib · 6s timeout · No network or disk I/O</span>
        </div>
      </div>

      {/* Iteration selector strip */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => handleSelectIteration(-1)}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            selectedIdx === -1
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Starter Benchmark
        </button>
        {iterations.map((it, idx) => (
          <button
            key={it.hypothesis.id}
            type="button"
            onClick={() => handleSelectIteration(idx)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              selectedIdx === idx
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Iter {it.iteration}: {getStrategyLabel(it.strategy)}
          </button>
        ))}
      </div>

      {/* Split Editor & Execution Output */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Code Editor Pane */}
        <div className="xl:col-span-6 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
            <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
              experiment.py · {lineCount} lines
            </span>
            <div className="flex items-center gap-2">
              {result && !result.success && (
                <button
                  type="button"
                  onClick={handleFix}
                  disabled={isFixing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isFixing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
                  Repair Code
                </button>
              )}
              <button
                type="button"
                onClick={handleRun}
                disabled={isRunning}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                Run Python
              </button>
            </div>
          </div>

          {fixNote && (
            <div className="px-4 py-2 text-xs text-blue-800 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-800">
              Repair applied: {fixNote}
            </div>
          )}

          <div className="flex bg-slate-950 text-slate-100 font-mono text-xs leading-6 overflow-x-auto">
            <div
              aria-hidden="true"
              className="select-none text-right pr-3 pl-3 py-3 text-slate-500 border-r border-slate-800 tabular-nums shrink-0"
            >
              {Array.from({ length: lineCount }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              spellCheck={false}
              aria-label="Python experiment code editor"
              className="flex-1 min-h-[460px] p-3 bg-transparent text-slate-100 focus:outline-none resize-y leading-6 whitespace-pre"
            />
          </div>

          <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-500">
            Allowlist: math, statistics, random, json, itertools, collections, fractions, decimal, functools, heapq, bisect
          </div>
        </div>

        {/* Execution Output & Plots Pane */}
        <div className="xl:col-span-6 space-y-5">
          {!result ? (
            <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-md p-10 text-center text-sm text-slate-500">
              Click <strong>Run Python</strong> to execute the experiment inside the isolated sandbox and inspect computed statistics and plots.
            </div>
          ) : (
            <>
              {/* Summary Status Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {result.blocked ? (
                    <span className="text-amber-700 dark:text-amber-400">▲ Blocked by Security Policy</span>
                  ) : result.success ? (
                    <span className="text-teal-700 dark:text-teal-400">● Execution Succeeded</span>
                  ) : (
                    <span className="text-rose-700 dark:text-rose-400">✖ Execution Failed</span>
                  )}
                </div>
                <div className="text-xs font-mono text-slate-500 tabular-nums">
                  Exit {result.exitCode ?? '—'} · {result.durationMs} ms · {result.plots.length} plot{result.plots.length === 1 ? '' : 's'}
                </div>
              </div>

              {/* Metrics strip */}
              {Object.keys(result.metrics).length > 0 && (
                <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4">
                  <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-3">
                    Computed Experiment Metrics
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
                    {Object.entries(result.metrics).map(([k, v]) => (
                      <div key={k} className="min-w-0">
                        <div className="text-[11px] font-mono text-slate-500 truncate">{k.replace(/_/g, ' ')}</div>
                        <div className="text-lg font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {typeof v === 'number' ? v.toFixed(Math.abs(v) < 10 ? 3 : 2) : v}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Rendered Plots */}
              {result.plots.map((plot) => (
                <ScientificPlot key={plot.id} plot={plot} height={260} />
              ))}

              {/* Stdout */}
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md overflow-hidden">
                <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-mono text-slate-600 dark:text-slate-300">
                  Standard Output
                </div>
                <pre className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap overflow-x-auto max-h-64">
                  {result.stdout || '(no text output emitted)'}
                </pre>
              </div>

              {/* Stderr */}
              {result.stderr && (
                <div className="border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 rounded-md overflow-hidden">
                  <div className="px-4 py-2 border-b border-rose-200 dark:border-rose-800 text-xs font-mono text-rose-800 dark:text-rose-200">
                    {result.blocked ? 'Sandbox Guardrail Diagnostic' : 'Standard Error / Traceback'}
                  </div>
                  <pre className="p-4 text-xs font-mono leading-relaxed text-rose-900 dark:text-rose-200 whitespace-pre-wrap overflow-x-auto max-h-56">
                    {result.stderr}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
