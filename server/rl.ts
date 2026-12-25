import type {
  RLHistoryPoint,
  RLHyperparams,
  RLState,
  RLStrategyId,
  RLStrategyMeta,
  RLStrategyStats,
  RewardBreakdown,
} from './types.ts';

export const RL_STRATEGIES: RLStrategyMeta[] = [
  {
    id: 'baseline_comparison',
    label: 'Baseline Comparison',
    description: 'Benchmark the proposed mechanism directly against canonical control baselines.',
  },
  {
    id: 'ablation_study',
    label: 'Ablation Study',
    description: 'Isolate and remove individual mechanism components to quantify causal contributions.',
  },
  {
    id: 'sensitivity_sweep',
    label: 'Sensitivity Sweep',
    description: 'Vary key parameters across log or linear grids to map stability and phase transitions.',
  },
  {
    id: 'boundary_stress_test',
    label: 'Boundary Stress Test',
    description: 'Probe edge regimes, noise variance, and extreme scaling to attempt falsification.',
  },
  {
    id: 'cross_domain_synthesis',
    label: 'Cross-Domain Synthesis',
    description: 'Transfer formal structure across adjacent ArXiv findings to uncover invariant laws.',
  },
];

export const DEFAULT_RL_PARAMS: RLHyperparams = {
  explorationConstant: 0.45,
  temperature: 0.25,
  discountFactor: 0.9,
  weights: {
    empiricalRigor: 0.3,
    novelty: 0.25,
    executionReliability: 0.2,
    effectMagnitude: 0.25,
  },
};

function defaultStrategyStats(meta: RLStrategyMeta, params: RLHyperparams): RLStrategyStats {
  return {
    id: meta.id,
    label: meta.label,
    visits: 0,
    totalReward: 0,
    meanReward: 0,
    ucbScore: 1 + params.explorationConstant,
    policyProb: 1 / RL_STRATEGIES.length,
  };
}

export function createInitialRLState(params: RLHyperparams = DEFAULT_RL_PARAMS): RLState {
  const strategies = {} as Record<RLStrategyId, RLStrategyStats>;
  for (const s of RL_STRATEGIES) {
    strategies[s.id] = defaultStrategyStats(s, params);
  }
  return {
    strategies,
    history: [],
    nextRecommended: 'baseline_comparison',
    totalIterations: 0,
    cumulativeReturn: 0,
  };
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

export function recomputePolicy(state: RLState, params: RLHyperparams): RLState {
  const t = Math.max(1, state.totalIterations);
  const strategies = {} as Record<RLStrategyId, RLStrategyStats>;

  for (const meta of RL_STRATEGIES) {
    const prev = state.strategies[meta.id] ?? defaultStrategyStats(meta, params);
    const meanReward = prev.visits > 0 ? prev.totalReward / prev.visits : 0;
    const ucbScore =
      prev.visits === 0
        ? 1.0 + params.explorationConstant * Math.sqrt(Math.log(t + 1) + 0.5)
        : meanReward + params.explorationConstant * Math.sqrt(Math.log(t + 1) / prev.visits);

    strategies[meta.id] = {
      ...prev,
      id: meta.id,
      label: meta.label,
      meanReward: Math.round(meanReward * 10000) / 10000,
      ucbScore: Math.round(ucbScore * 10000) / 10000,
    };
  }

  const temp = Math.max(0.05, params.temperature);
  const scores = RL_STRATEGIES.map((m) => strategies[m.id].ucbScore);
  const maxScore = Math.max(...scores);
  const exps = scores.map((sc) => Math.exp((sc - maxScore) / temp));
  const sumExp = exps.reduce((a, b) => a + b, 0) || 1;

  let bestId: RLStrategyId = RL_STRATEGIES[0].id;
  let bestScore = -Infinity;

  RL_STRATEGIES.forEach((meta, i) => {
    const prob = exps[i] / sumExp;
    strategies[meta.id].policyProb = Math.round(prob * 10000) / 10000;
    if (strategies[meta.id].ucbScore > bestScore) {
      bestScore = strategies[meta.id].ucbScore;
      bestId = meta.id;
    }
  });

  const cumulativeReturn = state.history.reduce((acc, point, idx) => {
    return acc + Math.pow(params.discountFactor, idx) * point.reward;
  }, 0);

  return {
    ...state,
    strategies,
    nextRecommended: bestId,
    cumulativeReturn: Math.round(cumulativeReturn * 10000) / 10000,
  };
}

export function computeRewardAndAdvance(
  prevState: RLState,
  strategyId: RLStrategyId,
  scores: {
    empiricalRigor: number;
    novelty: number;
    executionReliability: number;
    effectMagnitude: number;
    verdict: RewardBreakdown['verdict'];
    critique: string;
  },
  params: RLHyperparams
): { reward: RewardBreakdown; nextState: RLState } {
  const w = params.weights;
  const wSum = w.empiricalRigor + w.novelty + w.executionReliability + w.effectMagnitude || 1;

  const empiricalRigor = clamp01(scores.empiricalRigor);
  const novelty = clamp01(scores.novelty);
  const executionReliability = clamp01(scores.executionReliability);
  const effectMagnitude = clamp01(scores.effectMagnitude);

  const total =
    (w.empiricalRigor * empiricalRigor +
      w.novelty * novelty +
      w.executionReliability * executionReliability +
      w.effectMagnitude * effectMagnitude) /
    wSum;

  const roundedTotal = Math.round(total * 10000) / 10000;

  const reward: RewardBreakdown = {
    total: roundedTotal,
    empiricalRigor: Math.round(empiricalRigor * 10000) / 10000,
    novelty: Math.round(novelty * 10000) / 10000,
    executionReliability: Math.round(executionReliability * 10000) / 10000,
    effectMagnitude: Math.round(effectMagnitude * 10000) / 10000,
    verdict: scores.verdict,
    critique: scores.critique,
  };

  const iteration = prevState.totalIterations + 1;
  const meta = RL_STRATEGIES.find((s) => s.id === strategyId) ?? RL_STRATEGIES[0];
  const prevStrat = prevState.strategies[strategyId] ?? defaultStrategyStats(meta, params);

  const updatedStrategies: Record<RLStrategyId, RLStrategyStats> = {
    ...prevState.strategies,
    [strategyId]: {
      ...prevStrat,
      id: meta.id,
      label: meta.label,
      visits: prevStrat.visits + 1,
      totalReward: Math.round((prevStrat.totalReward + roundedTotal) * 10000) / 10000,
    },
  };

  const tempCumulative =
    prevState.history.reduce(
      (acc, pt, idx) => acc + Math.pow(params.discountFactor, idx) * pt.reward,
      0
    ) +
    Math.pow(params.discountFactor, prevState.history.length) * roundedTotal;

  const point: RLHistoryPoint = {
    iteration,
    strategy: strategyId,
    strategyLabel: meta.label,
    reward: roundedTotal,
    cumulativeReturn: Math.round(tempCumulative * 10000) / 10000,
    empiricalRigor: reward.empiricalRigor,
    novelty: reward.novelty,
    executionReliability: reward.executionReliability,
    effectMagnitude: reward.effectMagnitude,
    verdict: reward.verdict,
  };

  const nextState = recomputePolicy(
    {
      ...prevState,
      strategies: updatedStrategies,
      history: [...prevState.history, point],
      totalIterations: iteration,
    },
    params
  );

  return { reward, nextState };
}
