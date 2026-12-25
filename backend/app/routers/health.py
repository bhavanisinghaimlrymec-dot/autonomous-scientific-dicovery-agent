"""Health check router."""

from __future__ import annotations

import datetime as _dt

from fastapi import APIRouter

from app.config import get_settings

router = APIRouter(prefix="/api/health", tags=["health"])


@router.get("")
async def health_check() -> dict[str, object]:
    settings = get_settings()
    return {
        "ok": True,
        "model": settings.gemini.model_id,
        "timestamp": _dt.datetime.now(_dt.timezone.utc).isoformat().replace("+00:00", "Z"),
    }
