import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { RLHyperparams, RLState, RLStrategyId } from '../types';
import { RL_STRATEGIES, getStrategyLabel } from '../lib/constants';

interface PolicyViewProps {
  rlState: RLState;
  rlParams: RLHyperparams;
  onUpdateParams: (next: RLHyperparams) => void;
  onSelectStrategyOverride: (strategy: RLStrategyId) => void;
}

export function PolicyView({
  rlState,
  rlParams,
  onUpdateParams,
  onSelectStrategyOverride,
}: PolicyViewProps) {
  const strategyRows = RL_STRATEGIES.map((meta) => {
    const stat = rlState.strategies[meta.id];
    return {
      ...meta,
      visits: stat?.visits ?? 0,
      meanReward: stat?.meanReward ?? 0,
      ucbScore: stat?.ucbScore ?? 0,
      policyProbPct: Math.round((stat?.policyProb ?? 0) * 1000) / 10,
      isRecommended: rlState.nextRecommended === meta.id,
    };
  });

  const axisStyle = {
    fontSize: 11,
    fontFamily: 'IBM Plex Mono, monospace',
    fill: '#64748b',
  };

  const tooltipStyle = {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '6px',
    fontSize: '12px',
    fontFamily: 'IBM Plex Mono, monospace',
    color: '#0f172a',
  };

  const updateWeight = (key: keyof RLHyperparams['weights'], value: number) => {
    onUpdateParams({
      ...rlParams,
      weights: { ...rlParams.weights, [key]: value },
    });
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-100">
            Reinforcement Learning Policy
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            UCB1 + Softmax contextual bandit policy directing which scientific strategy the agent investigates next.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-500 tabular-nums">
          Next action: <span className="text-blue-700 dark:text-blue-400 font-semibold">{getStrategyLabel(rlState.nextRecommended)}</span>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4">
          <div className="text-xs text-slate-500">Completed Iterations</div>
          <div className="mt-1 text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {rlState.totalIterations}
          </div>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4">
          <div className="text-xs text-slate-500">Discounted Return (γ={rlParams.discountFactor.toFixed(2)})</div>
          <div className="mt-1 text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {rlState.cumulativeReturn.toFixed(3)}
          </div>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4">
          <div className="text-xs text-slate-500">Mean Iteration Reward</div>
          <div className="mt-1 text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {rlState.history.length > 0
              ? (rlState.history.reduce((s, h) => s + h.reward, 0) / rlState.history.length).toFixed(3)
              : '0.000'}
          </div>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4">
          <div className="text-xs text-slate-500">Exploration Coefficient (c)</div>
          <div className="mt-1 text-2xl font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
            {rlParams.explorationConstant.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Policy Action Probabilities π(a)
          </h2>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={strategyRows} layout="vertical" margin={{ top: 4, right: 20, left: 16, bottom: 4 }}>
                <CartesianGrid strokeDasharray="2 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={axisStyle} unit="%" axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis type="category" dataKey="label" tick={{ ...axisStyle, fontFamily: 'IBM Plex Sans, sans-serif' }} width={140} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} formatter={(val) => [`${val}%`, 'Policy Prob']} />
                <Bar dataKey="policyProbPct" fill="#1d4ed8" radius={[0, 2, 2, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Reward Trajectory Across Iterations
          </h2>
          {rlState.history.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-sm text-slate-500 text-center px-6">
              Run one or more autonomous discovery iterations to plot empirical reward curves and component trajectories.
            </div>
          ) : (
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rlState.history} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="2 3" stroke="#e2e8f0" />
                  <XAxis dataKey="iteration" tick={axisStyle} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                  <YAxis domain={[0, 1]} tick={axisStyle} axisLine={false} tickLine={false} width={40} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line type="monotone" dataKey="reward" name="Total Reward" stroke="#1d4ed8" strokeWidth={2.2} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="empiricalRigor" name="Empirical Rigor" stroke="#0f766e" strokeWidth={1.5} strokeDasharray="4 4" dot={false} />
                  <Line type="monotone" dataKey="novelty" name="Novelty" stroke="#b45309" strokeWidth={1.5} strokeDasharray="4 4" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Hyperparameter Calibration & Strategy Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Policy & Reward Calibration
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Adjusting parameters immediately recomputes UCB1 indices and softmax probabilities.
            </p>
          </div>

          <div className="space-y-4">
            <label className="block">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-700 dark:text-slate-300">UCB1 Exploration Constant (c)</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{rlParams.explorationConstant.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                value={rlParams.explorationConstant}
                onChange={(e) => onUpdateParams({ ...rlParams, explorationConstant: Number(e.target.value) })}
                className="w-full accent-blue-700"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-700 dark:text-slate-300">Softmax Temperature (τ)</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{rlParams.temperature.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.05"
                max="1.2"
                step="0.05"
                value={rlParams.temperature}
                onChange={(e) => onUpdateParams({ ...rlParams, temperature: Number(e.target.value) })}
                className="w-full accent-blue-700"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-700 dark:text-slate-300">Discount Factor (γ)</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{rlParams.discountFactor.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="1.0"
                step="0.02"
                value={rlParams.discountFactor}
                onChange={(e) => onUpdateParams({ ...rlParams, discountFactor: Number(e.target.value) })}
                className="w-full accent-blue-700"
              />
            </label>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Multi-Objective Reward Weights</div>
              {(
                [
                  ['empiricalRigor', 'Empirical Rigor'],
                  ['novelty', 'Literature Novelty'],
                  ['executionReliability', 'Sandbox Reliability'],
                  ['effectMagnitude', 'Effect Magnitude'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="block">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600 dark:text-slate-400">{label}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {rlParams.weights[key].toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={rlParams.weights[key]}
                    onChange={(e) => updateWeight(key, Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Strategy Value Table</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Strategy</th>
                  <th className="px-3 py-2.5 font-medium text-right">Visits N(a)</th>
                  <th className="px-3 py-2.5 font-medium text-right">Mean Q(a)</th>
                  <th className="px-3 py-2.5 font-medium text-right">UCB1 Index</th>
                  <th className="px-3 py-2.5 font-medium text-right">π(a)</th>
                  <th className="px-4 py-2.5 font-medium text-right">Next Step</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {strategyRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{row.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 max-w-xs">{row.description}</div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.visits}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.meanReward.toFixed(3)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 font-medium">
                      {row.ucbScore.toFixed(3)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                      {row.policyProbPct.toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {row.isRecommended ? (
                        <span className="text-xs font-medium text-blue-700 dark:text-blue-400">Selected</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectStrategyOverride(row.id)}
                          className="text-xs text-slate-600 dark:text-slate-400 hover:text-blue-700 hover:underline cursor-pointer"
                        >
                          Prioritize
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
