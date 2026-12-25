"""Security headers, request correlation IDs, and thread-safe sliding-window rate limiting."""

from __future__ import annotations

import logging
import re
import uuid

from fastapi import Request
from fastapi.responses import JSONResponse

from app.rate_limit import SlidingWindowRateLimiter

logger = logging.getLogger("meridian.api")

_REQ_ID_RE = re.compile(r"^[a-zA-Z0-9._-]{1,64}$")


def resolve_request_id(request: Request) -> str:
    incoming = request.headers.get("x-request-id", "")
    if incoming and _REQ_ID_RE.match(incoming):
        return incoming
    return str(uuid.uuid4())


def rate_limit_dependency(limiter: SlidingWindowRateLimiter):
    """Build a FastAPI dependency that enforces a sliding-window rate limit."""

    async def _enforce(request: Request) -> None:
        client_host = request.client.host if request.client else "unknown"
        allowed, remaining, retry_after = limiter.check(f"{limiter.name}:{client_host}")
        request.state.rate_limit_headers = {
            "X-RateLimit-Limit": str(limiter.max_requests),
            "X-RateLimit-Remaining": str(remaining),
        }
        if not allowed:
            raise RateLimitExceeded(limiter.name, retry_after)

    return _enforce


class RateLimitExceeded(Exception):
    def __init__(self, limiter_name: str, retry_after_seconds: int) -> None:
        super().__init__(f"Rate limit exceeded for {limiter_name}")
        self.limiter_name = limiter_name
        self.retry_after_seconds = retry_after_seconds


def build_rate_limit_response(exc: RateLimitExceeded) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        content={
            "error": (
                f"Too many requests for {exc.limiter_name}. "
                f"Please retry in {exc.retry_after_seconds}s."
            )
        },
        headers={"Retry-After": str(exc.retry_after_seconds)},
    )
