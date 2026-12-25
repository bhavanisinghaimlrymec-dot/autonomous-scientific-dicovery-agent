import type { ArxivCategory, RLHyperparams, RLState, RLStrategyId, RLStrategyMeta } from '../types';

export const ARXIV_CATEGORIES: Array<{ id: ArxivCategory; label: string }> = [
  { id: 'all', label: 'All Domains' },
  { id: 'cs.LG', label: 'Machine Learning' },
  { id: 'cs.AI', label: 'Artificial Intelligence' },
  { id: 'stat.ML', label: 'Statistical ML' },
  { id: 'quant-ph', label: 'Quantum Physics' },
  { id: 'physics', label: 'Physics' },
  { id: 'q-bio', label: 'Quantitative Bio' },
  { id: 'cond-mat', label: 'Condensed Matter' },
];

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

export const EXAMPLE_PROMPTS: Array<{ label: string; query: string; category: ArxivCategory }> = [
  {
    label: 'Adaptive Learning Rate Schedules',
    query: 'cosine annealing warm restarts versus adaptive step size under heavy-tailed gradient noise',
    category: 'cs.LG',
  },
  {
    label: 'Bandit Exploration Under Shift',
    query: 'non-stationary multi-armed bandit UCB discounting versus Thompson sampling under abrupt drift',
    category: 'stat.ML',
  },
  {
    label: 'Quantum Circuit Noise Mitigation',
    query: 'zero-noise extrapolation stability under depolarizing channel error scaling',
    category: 'quant-ph',
  },
  {
    label: 'Sparse Attention Scaling Laws',
    query: 'sparse attention entropy decay versus dense softmax variance across long sequence lengths',
    category: 'cs.AI',
  },
];

export function createInitialRLState(params: RLHyperparams = DEFAULT_RL_PARAMS): RLState {
  const strategies = {} as RLState['strategies'];
  for (const meta of RL_STRATEGIES) {
    strategies[meta.id] = {
      id: meta.id,
      label: meta.label,
      visits: 0,
      totalReward: 0,
      meanReward: 0,
      ucbScore: 1 + params.explorationConstant,
      policyProb: 1 / RL_STRATEGIES.length,
    };
  }
  return {
    strategies,
    history: [],
    nextRecommended: 'baseline_comparison',
    totalIterations: 0,
    cumulativeReturn: 0,
  };
}

export function getStrategyLabel(id: RLStrategyId): string {
  return RL_STRATEGIES.find((s) => s.id === id)?.label ?? id;
}

export const STARTER_PYTHON_EXPERIMENT = `import math
import random
import statistics
import json

# Controlled comparison: Discounted UCB vs Stationary UCB under abrupt reward drift
random.seed(42)

def run_trial(n_steps=400, change_point=160, discount=0.985, seed=0):
    rng = random.Random(seed)
    n_arms = 4
    true_means_before = [0.82, 0.40, 0.25, 0.20]
    true_means_after = [0.15, 0.25, 0.85, 0.30]

    def sim(use_discount):
        counts = [1e-6] * n_arms
        sums = [0.0] * n_arms
        regrets = []
        cum_regret = 0.0
        c = 0.35 if use_discount else 0.55
        for t in range(1, n_steps + 1):
            means = true_means_before if t <= change_point else true_means_after
            best = max(means)
            if t <= n_arms:
                arm = t - 1
            else:
                total_n = max(1.0, sum(counts))
                scores = [
                    (sums[a] / max(counts[a], 1e-6)) + c * math.sqrt(math.log(total_n + 1) / max(counts[a], 1e-6))
                    for a in range(n_arms)
                ]
                arm = max(range(n_arms), key=lambda a: scores[a])
            reward = 1.0 if rng.random() < means[arm] else 0.0
            if use_discount:
                counts = [cnt * discount for cnt in counts]
                sums = [s * discount for s in sums]
            counts[arm] += 1.0
            sums[arm] += reward
            cum_regret += (best - means[arm])
            regrets.append(cum_regret)
        return regrets

    return sim(True), sim(False)

n_replicates = 24
d_curves = []
s_curves = []
for r in range(n_replicates):
    dc, sc = run_trial(seed=100 + r)
    d_curves.append(dc)
    s_curves.append(sc)

d_final = [c[-1] for c in d_curves]
s_final = [c[-1] for c in s_curves]

mean_d = statistics.mean(d_final)
mean_s = statistics.mean(s_final)
std_d = statistics.stdev(d_final)
std_s = statistics.stdev(s_final)
pooled_sd = math.sqrt((std_d ** 2 + std_s ** 2) / 2.0) or 1e-9
cohens_d = (mean_s - mean_d) / pooled_sd
reduction_pct = ((mean_s - mean_d) / mean_s) * 100.0

print(f"Replicates: {n_replicates} | Change point: t=160 | Discount gamma=0.985")
print(f"Discounted UCB final regret: {mean_d:.2f} +/- {std_d:.2f}")
print(f"Stationary UCB final regret: {mean_s:.2f} +/- {std_s:.2f}")
print(f"Regret reduction: {reduction_pct:.1f}% | Cohen's d: {cohens_d:.2f}")

metrics = {
    "discounted_regret_mean": round(mean_d, 3),
    "stationary_regret_mean": round(mean_s, 3),
    "regret_reduction_pct": round(reduction_pct, 2),
    "cohens_d": round(cohens_d, 3),
    "replicates": n_replicates
}
print("__METRICS_JSON__:" + json.dumps(metrics))

plot_data = []
for t_idx in range(0, 400, 20):
    plot_data.append({
        "step": t_idx + 1,
        "discounted_ucb": round(statistics.mean(c[t_idx] for c in d_curves), 2),
        "stationary_ucb": round(statistics.mean(c[t_idx] for c in s_curves), 2)
    })

plot = {
    "id": "plot-regret",
    "title": "Cumulative Regret Under Abrupt Reward Drift (t = 160)",
    "type": "line",
    "xKey": "step",
    "xLabel": "Decision Step (t)",
    "yLabel": "Mean Cumulative Regret",
    "series": [
        {"key": "discounted_ucb", "label": "Discounted UCB (γ=0.985)", "color": "#1d4ed8"},
        {"key": "stationary_ucb", "label": "Stationary UCB Baseline", "color": "#64748b", "dashed": True}
    ],
    "data": plot_data
}
print("__PLOT_JSON__:" + json.dumps(plot))
`;
