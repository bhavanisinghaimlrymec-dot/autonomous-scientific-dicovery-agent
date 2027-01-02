"""UCB1 + Softmax contextual exploration bandit engine for Meridian Research."""

from __future__ import annotations

import math
from typing import Any

RL_STRATEGIES: list[dict[str, str]] = [
    {
        "id": "baseline_comparison",
        "label": "Baseline Comparison",
        "description": "Benchmark the proposed mechanism directly against canonical control baselines.",
    },
    {
        "id": "ablation_study",
        "label": "Ablation Study",
        "description": "Isolate and remove individual mechanism components to quantify causal contributions.",
    },
    {
        "id": "sensitivity_sweep",
        "label": "Sensitivity Sweep",
        "description": "Vary key parameters across log or linear grids to map stability and phase transitions.",
    },
    {
        "id": "boundary_stress_test",
        "label": "Boundary Stress Test",
        "description": "Probe edge regimes, noise variance, and extreme scaling to attempt falsification.",
    },
    {
        "id": "cross_domain_synthesis",
        "label": "Cross-Domain Synthesis",
        "description": "Transfer formal structure across adjacent ArXiv findings to uncover invariant laws.",
    },
]

_STRATEGY_BY_ID = {item["id"]: item for item in RL_STRATEGIES}

DEFAULT_RL_PARAMS: dict[str, Any] = {
    "explorationConstant": 0.45,
    "temperature": 0.25,
    "discountFactor": 0.9,
    "weights": {
        "empiricalRigor": 0.3,
        "novelty": 0.25,
        "executionReliability": 0.2,
        "effectMagnitude": 0.25,
    },
}


def _default_strategy_stats(meta: dict[str, str], params: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": meta["id"],
        "label": meta["label"],
        "visits": 0,
        "totalReward": 0.0,
        "meanReward": 0.0,
        "ucbScore": 1.0 + float(params["explorationConstant"]),
        "policyProb": 1.0 / len(RL_STRATEGIES),
    }


def _clamp01(value: float) -> float:
    if not math.isfinite(value):
        return 0.0
    return max(0.0, min(1.0, float(value)))


def create_initial_rl_state(params: dict[str, Any] | None = None) -> dict[str, Any]:
    cfg = params or DEFAULT_RL_PARAMS
    strategies = {
        meta["id"]: _default_strategy_stats(meta, cfg)
        for meta in RL_STRATEGIES
    }
    return {
        "strategies": strategies,
        "history": [],
        "nextRecommended": "baseline_comparison",
        "totalIterations": 0,
        "cumulativeReturn": 0.0,
    }


def recompute_policy(state: dict[str, Any], params: dict[str, Any]) -> dict[str, Any]:
    total_iterations = int(state.get("totalIterations", 0))
    t = max(1, total_iterations)
    exploration = float(params["explorationConstant"])
    temperature = max(0.05, float(params["temperature"]))
    discount = float(params["discountFactor"])

    incoming_strategies = state.get("strategies") or {}
    strategies: dict[str, dict[str, Any]] = {}

    for meta in RL_STRATEGIES:
        sid = meta["id"]
        prev = dict(incoming_strategies.get(sid) or _default_strategy_stats(meta, params))
        visits = int(prev.get("visits", 0))
        total_reward = float(prev.get("totalReward", 0.0))
        mean_reward = (total_reward / visits) if visits > 0 else 0.0
        if visits == 0:
            ucb_score = 1.0 + exploration * math.sqrt(math.log(t + 1) + 0.5)
        else:
            ucb_score = mean_reward + exploration * math.sqrt(math.log(t + 1) / visits)

        prev["id"] = sid
        prev["label"] = meta["label"]
        prev["visits"] = visits
        prev["totalReward"] = total_reward
        prev["meanReward"] = round(mean_reward, 4)
        prev["ucbScore"] = round(ucb_score, 4)
        strategies[sid] = prev

    scores = [strategies[meta["id"]]["ucbScore"] for meta in RL_STRATEGIES]
    max_score = max(scores)
    exps = [math.exp((score - max_score) / temperature) for score in scores]
    sum_exp = sum(exps) or 1.0

    best_id = RL_STRATEGIES[0]["id"]
    best_score = -math.inf
    for meta, exp_val in zip(RL_STRATEGIES, exps):
        sid = meta["id"]
        strategies[sid]["policyProb"] = round(exp_val / sum_exp, 4)
        if strategies[sid]["ucbScore"] > best_score:
            best_score = strategies[sid]["ucbScore"]
            best_id = sid

    raw_history = list(state.get("history") or [])
    history: list[dict[str, Any]] = []
    cumulative_return = 0.0
    for idx, point in enumerate(raw_history):
        updated_point = dict(point)
        cumulative_return += (discount ** idx) * float(updated_point["reward"])
        updated_point["cumulativeReturn"] = round(cumulative_return, 4)
        history.append(updated_point)

    return {
        **state,
        "strategies": strategies,
        "history": history,
        "totalIterations": total_iterations,
        "nextRecommended": best_id,
        "cumulativeReturn": round(cumulative_return, 4),
    }


def compute_reward_and_advance(
    prev_state: dict[str, Any],
    strategy_id: str,
    scores: dict[str, Any],
    params: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    weights = params["weights"]
    w_rigor = float(weights["empiricalRigor"])
    w_novelty = float(weights["novelty"])
    w_reliability = float(weights["executionReliability"])
    w_effect = float(weights["effectMagnitude"])
    w_sum = (w_rigor + w_novelty + w_reliability + w_effect) or 1.0

    rigor = _clamp01(float(scores["empiricalRigor"]))
    novelty = _clamp01(float(scores["novelty"]))
    reliability = _clamp01(float(scores["executionReliability"]))
    effect = _clamp01(float(scores["effectMagnitude"]))

    total = (
        w_rigor * rigor
        + w_novelty * novelty
        + w_reliability * reliability
        + w_effect * effect
    ) / w_sum
    rounded_total = round(total, 4)

    reward = {
        "total": rounded_total,
        "empiricalRigor": round(rigor, 4),
        "novelty": round(novelty, 4),
        "executionReliability": round(reliability, 4),
        "effectMagnitude": round(effect, 4),
        "verdict": scores["verdict"],
        "critique": scores["critique"],
    }

    iteration = int(prev_state.get("totalIterations", 0)) + 1
    meta = _STRATEGY_BY_ID.get(strategy_id, RL_STRATEGIES[0])
    incoming_strategies = dict(prev_state.get("strategies") or {})
    prev_strat = dict(incoming_strategies.get(strategy_id) or _default_strategy_stats(meta, params))

    prev_strat["id"] = meta["id"]
    prev_strat["label"] = meta["label"]
    prev_strat["visits"] = int(prev_strat.get("visits", 0)) + 1
    prev_strat["totalReward"] = round(float(prev_strat.get("totalReward", 0.0)) + rounded_total, 4)
    incoming_strategies[strategy_id] = prev_strat

    discount = float(params["discountFactor"])
    history = list(prev_state.get("history") or [])
    temp_cumulative = sum(
        (discount ** idx) * float(pt["reward"]) for idx, pt in enumerate(history)
    ) + (discount ** len(history)) * rounded_total

    history.append(
        {
            "iteration": iteration,
            "strategy": meta["id"],
            "strategyLabel": meta["label"],
            "reward": rounded_total,
            "cumulativeReturn": round(temp_cumulative, 4),
            "empiricalRigor": reward["empiricalRigor"],
            "novelty": reward["novelty"],
            "executionReliability": reward["executionReliability"],
            "effectMagnitude": reward["effectMagnitude"],
            "verdict": reward["verdict"],
        }
    )

    next_state = recompute_policy(
        {
            **prev_state,
            "strategies": incoming_strategies,
            "history": history,
            "totalIterations": iteration,
        },
        params,
    )
    return reward, next_state
