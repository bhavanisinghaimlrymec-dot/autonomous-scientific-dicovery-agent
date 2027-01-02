"""FastAPI application factory for the Meridian Research Python backend."""

from __future__ import annotations

import logging
import time

from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

_BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(_BACKEND_DIR.parent / ".env", override=False)
load_dotenv(_BACKEND_DIR / ".env", override=False)

from app.config import get_settings  # noqa: E402
from app.routers import agent, arxiv, db, health, rl, sandbox  # noqa: E402
from app.security import (  # noqa: E402
    RateLimitExceeded,
    build_rate_limit_response,
    resolve_request_id,
)
from app.services.database import check_database_status  # noqa: E402

_ENDPOINTS = [
    "GET  /api/health",
    "GET  /api/arxiv/search?q=...&category=all&maxResults=8&sortBy=relevance",
    "POST /api/agent/analyze-figure",
    "POST /api/agent/hypothesize",
    "POST /api/agent/generate-code",
    "POST /api/agent/fix-code",
    "POST /api/agent/evaluate-rl",
    "POST /api/agent/synthesize-draft",
    "POST /api/sandbox/execute",
    "GET  /api/rl/strategies",
    "POST /api/rl/init",
    "POST /api/rl/recompute",
    "GET  /api/db/status",
    "GET  /api/db/papers",
    "DELETE /api/db/papers/{arxiv_id}",
    "GET  /api/db/hypotheses",
    "PATCH /api/db/hypotheses/{id}",
    "DELETE /api/db/hypotheses/{id}",
    "GET  /api/db/experiments",
    "DELETE /api/db/experiments/{id}",
    "GET  /api/db/feedback",
]

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("meridian.api")


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="Meridian Research API",
        description=(
            "Python backend for autonomous scientific discovery: ArXiv retrieval, "
            "Gemini Interactions API orchestration, UCB1/Softmax RL bandit policy, "
            "and isolated Python 3.11 experiment execution."
        ),
        version="1.0.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Request-Id"],
    )

    @app.middleware("http")
    async def request_context_middleware(request: Request, call_next):
        req_id = resolve_request_id(request)
        request.state.request_id = req_id

        content_length = request.headers.get("content-length")
        if content_length and content_length.isdigit():
            if int(content_length) > settings.max_request_bytes:
                return JSONResponse(
                    status_code=413,
                    content={"error": "Request payload exceeds the maximum allowed size."},
                    headers={"X-Request-Id": req_id},
                )

        start = time.monotonic()
        response = await call_next(request)
        duration_ms = int((time.monotonic() - start) * 1000)

        response.headers["X-Request-Id"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-DNS-Prefetch-Control"] = "off"

        rl_headers = getattr(request.state, "rate_limit_headers", None)
        if isinstance(rl_headers, dict):
            for k, v in rl_headers.items():
                response.headers[k] = v

        if request.url.path != "/api/health":
            logger.info(
                "%s %s %s %dms req=%s",
                request.method,
                request.url.path,
                response.status_code,
                duration_ms,
                req_id,
            )
        return response

    @app.exception_handler(RateLimitExceeded)
    async def handle_rate_limit(_request: Request, exc: RateLimitExceeded) -> JSONResponse:
        return build_rate_limit_response(exc)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=400,
            content={
                "error": "Invalid request payload.",
                "details": jsonable_encoder(exc.errors()),
            },
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": str(exc.detail)},
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        req_id = getattr(request.state, "request_id", "-")
        logger.exception("Unhandled error req=%s: %s", req_id, exc)
        return JSONResponse(
            status_code=500,
            content={"error": "Internal server error."},
        )

    @app.get("/")
    @app.get("/api")
    async def service_info() -> dict[str, object]:
        current = get_settings()
        return {
            "service": "Meridian Research API",
            "version": "1.0.0",
            "model": current.gemini.model_id,
            "database": check_database_status(),
            "endpoints": _ENDPOINTS,
        }

    app.include_router(health.router)
    app.include_router(arxiv.router)
    app.include_router(agent.router)
    app.include_router(sandbox.router)
    app.include_router(rl.router)
    app.include_router(db.router)

    return app


app = create_app()
