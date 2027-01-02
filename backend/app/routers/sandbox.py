"""Python sandbox execution router."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.models import SandboxExecuteRequest
from app.security import SlidingWindowRateLimiter, rate_limit_dependency
from app.services.database import persist_sandbox_execution
from app.services.sandbox import execute_python_sandbox

settings = get_settings()
_limiter = SlidingWindowRateLimiter(
    name="sandbox",
    window_seconds=settings.rate_limit.window_seconds,
    max_requests=settings.rate_limit.sandbox_max_requests,
)

router = APIRouter(
    prefix="/api/sandbox",
    tags=["sandbox"],
    dependencies=[Depends(rate_limit_dependency(_limiter))],
)


@router.post("/execute")
async def execute_code(payload: SandboxExecuteRequest) -> JSONResponse:
    try:
        result = await asyncio.to_thread(execute_python_sandbox, payload.code, get_settings().sandbox)
        await asyncio.to_thread(
            persist_sandbox_execution,
            payload.code,
            result,
            hypothesis_id=payload.hypothesisId,
            experiment_name=payload.experimentName or "Sandbox Execution",
        )
        return JSONResponse(content=result)
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(
            status_code=500,
            content={"error": str(exc) or "Sandbox execution failed."},
        )
