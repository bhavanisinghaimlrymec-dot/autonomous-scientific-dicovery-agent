"""Centralized runtime configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if not raw:
        return default
    try:
        value = int(raw)
        return value if value > 0 else default
    except ValueError:
        return default


def _env_list(name: str, default: tuple[str, ...]) -> tuple[str, ...]:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    items = tuple(part.strip() for part in raw.split(",") if part.strip())
    return items or default


@dataclass(frozen=True)
class GeminiConfig:
    api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", ""))
    model_id: str = field(default_factory=lambda: os.getenv("GEMINI_MODEL_ID", "gemini-helium"))
    base_url: str = field(
        default_factory=lambda: os.getenv(
            "GEMINI_API_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"
        ).rstrip("/")
    )
    timeout_seconds: float = 90.0
    max_retries: int = 2
    retry_base_delay_seconds: float = 0.6


@dataclass(frozen=True)
class ArxivConfig:
    endpoint: str = "https://export.arxiv.org/api/query"
    timeout_seconds: float = 14.0
    max_xml_bytes: int = 2 * 1024 * 1024
    user_agent: str = "MeridianResearch/1.0 (Academic Discovery Workbench)"


@dataclass(frozen=True)
class SandboxConfig:
    max_code_length: int = 40_000
    max_output_bytes: int = 64 * 1024
    timeout_seconds: float = 6.0
    cpu_limit_seconds: int = 5
    memory_limit_bytes: int = 512 * 1024 * 1024
    max_concurrent_runs: int = 4


@dataclass(frozen=True)
class RateLimitConfig:
    window_seconds: int = 60
    agent_max_requests: int = 60
    sandbox_max_requests: int = 40
    arxiv_max_requests: int = 30


@dataclass(frozen=True)
class Settings:
    host: str = field(default_factory=lambda: os.getenv("HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: _env_int("PORT", 8000))
    environment: str = field(default_factory=lambda: os.getenv("ENVIRONMENT", "development"))
    max_request_bytes: int = 10 * 1024 * 1024
    cors_origins: tuple[str, ...] = field(
        default_factory=lambda: _env_list(
            "CORS_ORIGINS", ("http://localhost:3000", "http://127.0.0.1:3000")
        )
    )
    gemini: GeminiConfig = field(default_factory=GeminiConfig)
    arxiv: ArxivConfig = field(default_factory=ArxivConfig)
    sandbox: SandboxConfig = field(default_factory=SandboxConfig)
    rate_limit: RateLimitConfig = field(default_factory=RateLimitConfig)


def get_settings() -> Settings:
    """Build a Settings instance reflecting the current environment."""
    return Settings()
