"""Reinforcement learning bandit policy router."""

from __future__ import annotations

from fastapi import APIRouter

from app.models import RLInitRequest, RLRecomputeRequest
from app.services.rl import (
    DEFAULT_RL_PARAMS,
    RL_STRATEGIES,
    create_initial_rl_state,
    recompute_policy,
)

router = APIRouter(prefix="/api/rl", tags=["rl"])


@router.get("/strategies")
async def list_strategies() -> dict[str, object]:
    return {
        "strategies": RL_STRATEGIES,
        "defaultParams": DEFAULT_RL_PARAMS,
    }


@router.post("/init")
async def init_policy(payload: RLInitRequest | None = None) -> dict[str, object]:
    params = payload.rlParams.model_dump() if (payload and payload.rlParams) else DEFAULT_RL_PARAMS
    return {
        "rlParams": params,
        "rlState": create_initial_rl_state(params),
    }


@router.post("/recompute")
async def recompute(payload: RLRecomputeRequest) -> dict[str, object]:
    updated = recompute_policy(payload.rlState.model_dump(), payload.rlParams.model_dump())
    return {"rlState": updated}
