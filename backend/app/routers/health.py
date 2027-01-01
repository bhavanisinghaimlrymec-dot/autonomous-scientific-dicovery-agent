"""Health check router."""

from __future__ import annotations

import datetime as _dt
import sys

from fastapi import APIRouter

from app.config import get_settings
from app.services.database import check_database_status

router = APIRouter(prefix="/api/health", tags=["health"])


@router.get("")
async def health_check() -> dict[str, object]:
    settings = get_settings()
    return {
        "ok": True,
        "model": settings.gemini.model_id,
        "runtime": f"python-{sys.version_info.major}.{sys.version_info.minor}",
        "database": check_database_status(),
        "timestamp": _dt.datetime.now(_dt.timezone.utc).isoformat().replace("+00:00", "Z"),
    }
