#!/usr/bin/env python3
"""Standalone pure-Python 3.11 HTTP API server for Meridian Research.

Runs directly with zero third-party packages (e.g., `python3 backend/serve.py`),
while reusing the exact same service layer as the FastAPI app (`app/main.py`).
"""

from __future__ import annotations

import datetime as _dt
import json
import logging
import math
import os
import re
import signal
import sys
import threading
import time
import urllib.parse
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

# Ensure `app.*` imports resolve regardless of working directory
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _load_dotenv(env_path: Path) -> None:
    if not env_path.is_file():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if len(val) >= 2 and val[0] == val[-1] and val[0] in {'"', "'"}:
                val = val[1:-1]
            if key and key not in os.environ:
                os.environ[key] = val
    except OSError:
        pass


_load_dotenv(BACKEND_DIR.parent / ".env")
_load_dotenv(BACKEND_DIR / ".env")

from app.config import get_settings  # noqa: E402
from app.rate_limit import SlidingWindowRateLimiter  # noqa: E402
from app.services.arxiv import (  # noqa: E402
    ALLOWED_CATEGORIES,
    ALLOWED_SORT_BY,
    search_arxiv_papers,
    validate_arxiv_https_url,
)
from app.services.database import (  # noqa: E402
    check_database_status,
    delete_experiment,
    delete_hypothesis,
    delete_paper,
    get_database_summary,
    list_experiments,
    list_feedback,
    list_hypotheses,
    list_papers,
    persist_agent_run,
    persist_feedback,
    persist_hypothesis,
    persist_research_papers,
    persist_sandbox_execution,
    update_hypothesis_status,
)
from app.services.gemini import (  # noqa: E402
    GeminiClient,
    extract_interaction_output_text,
    extract_json_object,
    format_gemini_error,
)
from app.services.rl import (  # noqa: E402
    DEFAULT_RL_PARAMS,
    RL_STRATEGIES,
    compute_reward_and_advance,
    create_initial_rl_state,
    recompute_policy,
)
from app.services.sandbox import execute_python_sandbox  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s meridian.api %(message)s",
)
logger = logging.getLogger("meridian.api")

_SETTINGS = get_settings()
_STRATEGY_BY_ID = {item["id"]: item for item in RL_STRATEGIES}
_VALID_STRATEGIES = frozenset(_STRATEGY_BY_ID.keys())
_VALID_MIME_TYPES = frozenset({"image/png", "image/jpeg", "image/webp"})
_VALID_VERDICTS = frozenset({"Supported", "Partial", "Inconclusive", "Refuted"})
_VALID_HYPOTHESIS_STATUSES = frozenset(
    {"generated", "testing", "supported", "partial", "inconclusive", "refuted", "archived"}
)
_BASE64_RE = re.compile(r"^[A-Za-z0-9+/=\r\n]+$")
_REQ_ID_RE = re.compile(r"^[a-zA-Z0-9._-]{1,64}$")

_LIMITERS = {
    "arxiv": SlidingWindowRateLimiter(
        "arxiv", _SETTINGS.rate_limit.window_seconds, _SETTINGS.rate_limit.arxiv_max_requests
    ),
    "agent": SlidingWindowRateLimiter(
        "agent", _SETTINGS.rate_limit.window_seconds, _SETTINGS.rate_limit.agent_max_requests
    ),
    "sandbox": SlidingWindowRateLimiter(
        "sandbox", _SETTINGS.rate_limit.window_seconds, _SETTINGS.rate_limit.sandbox_max_requests
    ),
}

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


def _utc_now() -> str:
    return _dt.datetime.now(_dt.timezone.utc).isoformat().replace("+00:00", "Z")


def _is_finite_num(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _validate_rl_params(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    exp = raw.get("explorationConstant")
    temp = raw.get("temperature")
    disc = raw.get("discountFactor")
    weights = raw.get("weights")
    if not (_is_finite_num(exp) and 0 <= exp <= 3):
        return None
    if not (_is_finite_num(temp) and 0.05 <= temp <= 2):
        return None
    if not (_is_finite_num(disc) and 0.1 <= disc <= 1):
        return None
    if not isinstance(weights, dict):
        return None
    for key in ("empiricalRigor", "novelty", "executionReliability", "effectMagnitude"):
        val = weights.get(key)
        if not (_is_finite_num(val) and 0 <= val <= 1):
            return None
    return raw


def _validate_rl_state(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    strategies = raw.get("strategies")
    if not isinstance(strategies, dict):
        return None
    for val in strategies.values():
        if not isinstance(val, dict):
            return None
        visits = val.get("visits", 0)
        if not (isinstance(visits, int) and not isinstance(visits, bool) and 0 <= visits <= 10_000):
            return None
        if not _is_finite_num(val.get("totalReward", 0.0)):
            return None
    history = raw.get("history")
    if not isinstance(history, list) or len(history) > 200:
        return None
    for item in history:
        if not isinstance(item, dict) or not _is_finite_num(item.get("reward", 0.0)):
            return None
    if raw.get("nextRecommended") not in _VALID_STRATEGIES:
        return None
    total_iter = raw.get("totalIterations")
    if not (isinstance(total_iter, int) and not isinstance(total_iter, bool) and 0 <= total_iter <= 10_000):
        return None
    if not _is_finite_num(raw.get("cumulativeReturn")):
        return None
    return raw


def _gemini() -> GeminiClient:
    return GeminiClient(get_settings().gemini)


class MeridianAPIHandler(BaseHTTPRequestHandler):
    server_version = "MeridianPythonAPI/1.0"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Suppress default stderr access logs; we emit structured logs ourselves
        return

    def _request_id(self) -> str:
        incoming = self.headers.get("X-Request-Id", "")
        if incoming and _REQ_ID_RE.match(incoming):
            return incoming
        return str(uuid.uuid4())

    def _cors_origin(self) -> str | None:
        origin = self.headers.get("Origin", "")
        if origin and origin in _SETTINGS.cors_origins:
            return origin
        return None

    def _send_json(
        self,
        status: int,
        payload: dict[str, Any],
        req_id: str,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Request-Id", req_id)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-DNS-Prefetch-Control", "off")
        origin = self._cors_origin()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Request-Id")
            self.send_header("Access-Control-Allow-Credentials", "true")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _check_rate_limit(self, limiter_name: str, req_id: str) -> dict[str, str] | None:
        limiter = _LIMITERS[limiter_name]
        client_ip = self.client_address[0] if self.client_address else "unknown"
        allowed, remaining, retry_after = limiter.check(f"{limiter_name}:{client_ip}")
        headers = {
            "X-RateLimit-Limit": str(limiter.max_requests),
            "X-RateLimit-Remaining": str(remaining),
        }
        if not allowed:
            headers["Retry-After"] = str(retry_after)
            self._send_json(
                429,
                {
                    "error": (
                        f"Too many requests for {limiter_name}. Please retry in {retry_after}s."
                    )
                },
                req_id,
                headers,
            )
            return None
        return headers

    def _read_json_body(self, req_id: str) -> tuple[dict[str, Any] | None, bool]:
        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            return {}, True
        try:
            length = int(raw_len)
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length header."}, req_id)
            return None, False
        if length < 0:
            self._send_json(400, {"error": "Invalid Content-Length header."}, req_id)
            return None, False
        if length > _SETTINGS.max_request_bytes:
            self._send_json(
                413, {"error": "Request payload exceeds the maximum allowed size."}, req_id
            )
            return None, False
        if length == 0:
            return {}, True
        raw_body = self.rfile.read(length)
        try:
            parsed = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"error": "Malformed JSON request body."}, req_id)
            return None, False
        if not isinstance(parsed, dict):
            self._send_json(400, {"error": "JSON request body must be an object."}, req_id)
            return None, False
        return parsed, True

    def do_OPTIONS(self) -> None:  # noqa: N802
        req_id = self._request_id()
        self.send_response(204)
        self.send_header("X-Request-Id", req_id)
        origin = self._cors_origin()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Request-Id")
            self.send_header("Access-Control-Allow-Credentials", "true")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        started = time.monotonic()
        req_id = self._request_id()
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path
        qs = urllib.parse.parse_qs(parsed_url.query)

        try:
            if path in {"/", "/api"}:
                self._send_json(
                    200,
                    {
                        "service": "Meridian Research Python Backend",
                        "version": "1.0.0",
                        "model": get_settings().gemini.model_id,
                        "endpoints": _ENDPOINTS,
                    },
                    req_id,
                )
                return

            if path == "/api/health":
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "model": get_settings().gemini.model_id,
                        "runtime": f"python-{sys.version_info.major}.{sys.version_info.minor}",
                        "database": check_database_status(),
                        "timestamp": _utc_now(),
                    },
                    req_id,
                )
                return

            if path == "/api/rl/strategies":
                self._send_json(
                    200,
                    {"strategies": RL_STRATEGIES, "defaultParams": DEFAULT_RL_PARAMS},
                    req_id,
                )
                return

            if path == "/api/db/status":
                self._send_json(200, get_database_summary(), req_id)
                return

            if path in {"/api/db/papers", "/api/db/hypotheses", "/api/db/experiments", "/api/db/feedback"}:
                try:
                    limit = int(qs.get("limit", ["50"])[0])
                    offset = int(qs.get("offset", ["0"])[0])
                except ValueError:
                    self._send_json(400, {"error": "limit and offset must be integers."}, req_id)
                    return
                if not (1 <= limit <= 100) or offset < 0:
                    self._send_json(
                        400,
                        {"error": "limit must be between 1 and 100 and offset must be >= 0."},
                        req_id,
                    )
                    return
                status = check_database_status()
                if not status.get("connected"):
                    self._send_json(
                        503,
                        {
                            "error": str(status.get("error") or "MySQL database is not configured or unavailable."),
                            "database": status,
                        },
                        req_id,
                    )
                    return
                if path == "/api/db/papers":
                    rows = list_papers(limit, offset)
                    self._send_json(200, {"papers": rows, "count": len(rows)}, req_id)
                elif path == "/api/db/hypotheses":
                    rows = list_hypotheses(limit, offset)
                    self._send_json(200, {"hypotheses": rows, "count": len(rows)}, req_id)
                elif path == "/api/db/experiments":
                    rows = list_experiments(limit, offset)
                    self._send_json(200, {"experiments": rows, "count": len(rows)}, req_id)
                else:
                    rows = list_feedback(limit, offset)
                    self._send_json(200, {"feedback": rows, "count": len(rows)}, req_id)
                return

            if path == "/api/arxiv/search":
                rl_headers = self._check_rate_limit("arxiv", req_id)
                if rl_headers is None:
                    return
                query = (qs.get("q", [""])[0] or "").strip()
                if len(query) < 2 or len(query) > 200:
                    self._send_json(
                        400,
                        {"error": "Search query must be between 2 and 200 characters."},
                        req_id,
                        rl_headers,
                    )
                    return
                cat_raw = qs.get("category", ["all"])[0]
                if cat_raw != "all" and cat_raw not in ALLOWED_CATEGORIES:
                    self._send_json(400, {"error": "Invalid ArXiv category."}, req_id, rl_headers)
                    return
                category = cat_raw
                sort_raw = qs.get("sortBy", ["relevance"])[0]
                if sort_raw not in ALLOWED_SORT_BY:
                    self._send_json(400, {"error": "Invalid sortBy parameter."}, req_id, rl_headers)
                    return
                sort_by = sort_raw
                max_raw = qs.get("maxResults", ["8"])[0]
                try:
                    max_results = int(max_raw)
                except ValueError:
                    self._send_json(400, {"error": "maxResults must be an integer between 1 and 20."}, req_id, rl_headers)
                    return
                if not (1 <= max_results <= 20):
                    self._send_json(400, {"error": "maxResults must be between 1 and 20."}, req_id, rl_headers)
                    return

                try:
                    papers = search_arxiv_papers(
                        query=query,
                        category=category,
                        max_results=max_results,
                        sort_by=sort_by,
                        config=_SETTINGS.arxiv,
                    )
                    persist_research_papers(papers)
                    self._send_json(
                        200, {"papers": papers, "count": len(papers)}, req_id, rl_headers
                    )
                except Exception as exc:  # noqa: BLE001
                    self._send_json(
                        502,
                        {"error": str(exc) or "Failed to fetch ArXiv preprints."},
                        req_id,
                        rl_headers,
                    )
                return

            self._send_json(404, {"error": f"API route not found: GET {path}"}, req_id)
        except Exception:  # noqa: BLE001
            logger.exception("Unhandled GET error path=%s req=%s", path, req_id)
            self._send_json(500, {"error": "Internal server error."}, req_id)
        finally:
            if path != "/api/health":
                logger.info("GET %s %dms req=%s", path, int((time.monotonic() - started) * 1000), req_id)

    def do_POST(self) -> None:  # noqa: N802
        started = time.monotonic()
        req_id = self._request_id()
        path = urllib.parse.urlparse(self.path).path

        try:
            if path == "/api/rl/init":
                body, ok = self._read_json_body(req_id)
                if not ok or body is None:
                    return
                if "rlParams" in body and body["rlParams"] is not None:
                    params = _validate_rl_params(body["rlParams"])
                    if params is None:
                        self._send_json(400, {"error": "Invalid RL hyperparameters."}, req_id)
                        return
                else:
                    params = DEFAULT_RL_PARAMS
                self._send_json(
                    200, {"rlParams": params, "rlState": create_initial_rl_state(params)}, req_id
                )
                return

            if path == "/api/rl/recompute":
                body, ok = self._read_json_body(req_id)
                if not ok or body is None:
                    return
                state = _validate_rl_state(body.get("rlState"))
                params = _validate_rl_params(body.get("rlParams"))
                if state is None or params is None:
                    self._send_json(
                        400, {"error": "Invalid RL state or hyperparameters."}, req_id
                    )
                    return
                self._send_json(200, {"rlState": recompute_policy(state, params)}, req_id)
                return

            if path == "/api/sandbox/execute":
                rl_headers = self._check_rate_limit("sandbox", req_id)
                if rl_headers is None:
                    return
                body, ok = self._read_json_body(req_id)
                if not ok or body is None:
                    return
                code = body.get("code")
                if not isinstance(code, str) or not code.strip() or len(code) > _SETTINGS.sandbox.max_code_length:
                    self._send_json(
                        400,
                        {"error": "Code must be a non-empty string under 40,000 characters."},
                        req_id,
                        rl_headers,
                    )
                    return
                exp_name = body.get("experimentName")
                hyp_id = body.get("hypothesisId")
                if exp_name is not None and (not isinstance(exp_name, str) or len(exp_name) > 255):
                    self._send_json(400, {"error": "Invalid experimentName."}, req_id, rl_headers)
                    return
                if hyp_id is not None and (
                    not isinstance(hyp_id, int) or isinstance(hyp_id, bool) or hyp_id < 1
                ):
                    self._send_json(400, {"error": "hypothesisId must be a positive integer."}, req_id, rl_headers)
                    return
                safe_exp_name = exp_name.strip() if isinstance(exp_name, str) and exp_name.strip() else "Sandbox Execution"
                safe_hyp_id = hyp_id
                result = execute_python_sandbox(code, _SETTINGS.sandbox)
                persist_sandbox_execution(
                    code,
                    result,
                    hypothesis_id=safe_hyp_id,
                    experiment_name=safe_exp_name,
                )
                self._send_json(200, result, req_id, rl_headers)
                return

            if path.startswith("/api/agent/"):
                rl_headers = self._check_rate_limit("agent", req_id)
                if rl_headers is None:
                    return
                body, ok = self._read_json_body(req_id)
                if not ok or body is None:
                    return
                self._handle_agent_route(path, body, req_id, rl_headers)
                return

            self._send_json(404, {"error": f"API route not found: POST {path}"}, req_id)
        except Exception:  # noqa: BLE001
            logger.exception("Unhandled POST error path=%s req=%s", path, req_id)
            self._send_json(500, {"error": "Internal server error."}, req_id)
        finally:
            logger.info("POST %s %dms req=%s", path, int((time.monotonic() - started) * 1000), req_id)

    def _handle_agent_route(
        self, path: str, body: dict[str, Any], req_id: str, rl_headers: dict[str, str]
    ) -> None:
        try:
            if path == "/api/agent/analyze-figure":
                file_name = body.get("fileName")
                mime_type = body.get("mimeType")
                b64 = body.get("base64Data")
                ctx = body.get("researchContext")
                if (
                    not isinstance(file_name, str)
                    or not (1 <= len(file_name) <= 200)
                    or mime_type not in _VALID_MIME_TYPES
                    or not isinstance(b64, str)
                    or not (10 <= len(b64) <= 8_000_000)
                    or not _BASE64_RE.match(b64)
                    or (ctx is not None and (not isinstance(ctx, str) or len(ctx) > 1000))
                ):
                    self._send_json(
                        400,
                        {
                            "error": "Invalid figure upload payload. Supported formats: PNG, JPEG, WebP (base64)."
                        },
                        req_id,
                        rl_headers,
                    )
                    return

                suffix = f" Research context: {ctx}" if ctx else ""
                interaction = _gemini().create_interaction(
                    system_instruction=(
                        "You are a multimodal scientific figure analyst. Carefully inspect plots, diagrams, "
                        "tables, or microscopy images. Extract concrete visual observations, variables, axes, "
                        "trends, anomalies, plausible governing equations, and testable scientific hypotheses. "
                        "Respond ONLY with valid JSON matching the requested schema."
                    ),
                    input_payload=[
                        {"type": "image", "mime_type": mime_type, "data": b64},
                        {
                            "type": "text",
                            "text": (
                                f'Analyze this scientific figure ("{file_name}").{suffix} '
                                "Provide structured observations for formulating testable Python simulations."
                            ),
                        },
                    ],
                    response_schema={
                        "type": "object",
                        "properties": {
                            "summary": {"type": "string"},
                            "extractedVariables": {"type": "array", "items": {"type": "string"}},
                            "keyTrends": {"type": "array", "items": {"type": "string"}},
                            "anomalies": {"type": "array", "items": {"type": "string"}},
                            "candidateEquations": {"type": "array", "items": {"type": "string"}},
                            "suggestedHypotheses": {"type": "array", "items": {"type": "string"}},
                        },
                        "required": [
                            "summary",
                            "extractedVariables",
                            "keyTrends",
                            "anomalies",
                            "candidateEquations",
                            "suggestedHypotheses",
                        ],
                    },
                    thinking_level="low",
                )
                analysis = extract_json_object(
                    extract_interaction_output_text(interaction), "figure analysis"
                )
                self._send_json(200, {"analysis": analysis}, req_id, rl_headers)
                return

            if path == "/api/agent/hypothesize":
                query = body.get("query")
                iteration = body.get("iteration")
                strategy = body.get("strategy")
                papers = body.get("papers")
                figures = body.get("figures")
                if figures is None:
                    figures = []
                priors = body.get("priorIterations")
                if priors is None:
                    priors = []
                if (
                    not isinstance(query, str)
                    or not (2 <= len(query) <= 500)
                    or not isinstance(iteration, int)
                    or isinstance(iteration, bool)
                    or not (1 <= iteration <= 20)
                    or strategy not in _VALID_STRATEGIES
                    or not isinstance(papers, list)
                    or len(papers) > 12
                    or not isinstance(figures, list)
                    or len(figures) > 5
                    or not isinstance(priors, list)
                    or len(priors) > 12
                ):
                    self._send_json(
                        400, {"error": "Invalid hypothesis generation request."}, req_id, rl_headers
                    )
                    return

                strategy_meta = _STRATEGY_BY_ID[strategy]
                paper_block = (
                    "\n\n".join(
                        f"[{i + 1}] arXiv:{p.get('arxivId', '')} ({str(p.get('published', ''))[:10]}) — "
                        f"\"{p.get('title', '')}\"\nAuthors: {', '.join(str(a) for a in (p.get('authors') if isinstance(p.get('authors'), list) else [])[:4])}\n"
                        f"Abstract: {str(p.get('summary', ''))[:650]}"
                        for i, p in enumerate(papers)
                        if isinstance(p, dict)
                    )
                    or "No external preprints provided; reason from first principles and note assumptions."
                )
                figure_block = (
                    "\n\n".join(
                        f"Figure \"{f.get('fileName', '')}\": {f.get('summary', '')}"
                        for f in figures[:5]
                        if isinstance(f, dict)
                    )
                    or "None uploaded."
                )
                def _safe_float(val: Any) -> float:
                    try:
                        num = float(val)
                        return num if math.isfinite(num) else 0.0
                    except (TypeError, ValueError):
                        return 0.0

                history_block = (
                    "\n".join(
                        f"Iter {it.get('iteration')} ({it.get('strategy')}): "
                        f"\"{it.get('hypothesisTitle')}\" | Verdict: {it.get('verdict')} | "
                        f"Reward: {_safe_float(it.get('reward', 0)):.3f} | Critique: {it.get('critique', '')}"
                        for it in priors[:12]
                        if isinstance(it, dict)
                    )
                    or "This is the initial discovery iteration."
                )

                interaction = _gemini().create_interaction(
                    system_instruction=(
                        "You are an autonomous principal research scientist. Formulate one sharp, quantitatively "
                        "falsifiable hypothesis testable via pure Python 3.11 standard-library simulation. "
                        "Return ONLY valid JSON."
                    ),
                    input_payload=(
                        f"Research Inquiry: {query}\n"
                        f"Current RL Iteration: {iteration}\n"
                        f"Selected Strategy: {strategy_meta['label']} — {strategy_meta['description']}\n\n"
                        f"ArXiv Preprints:\n{paper_block}\n\n"
                        f"Figures:\n{figure_block}\n\n"
                        f"Prior Trajectory:\n{history_block}"
                    ),
                    response_schema={
                        "type": "object",
                        "properties": {
                            "title": {"type": "string"},
                            "statement": {"type": "string"},
                            "nullHypothesis": {"type": "string"},
                            "mechanism": {"type": "string"},
                            "noveltyRationale": {"type": "string"},
                            "experimentalProtocol": {"type": "string"},
                            "falsificationCriteria": {"type": "string"},
                            "citedArxivIds": {"type": "array", "items": {"type": "string"}},
                            "targetMetrics": {"type": "array", "items": {"type": "string"}},
                        },
                        "required": [
                            "title",
                            "statement",
                            "nullHypothesis",
                            "mechanism",
                            "noveltyRationale",
                            "experimentalProtocol",
                            "falsificationCriteria",
                            "citedArxivIds",
                            "targetMetrics",
                        ],
                    },
                    thinking_level="low",
                )
                raw = extract_json_object(extract_interaction_output_text(interaction), "hypothesis")
                hypothesis = {
                    "id": f"hyp-{int(time.time() * 1000)}-{iteration}",
                    "iteration": iteration,
                    "strategy": strategy,
                    **raw,
                }
                db_id = persist_hypothesis(
                    hypothesis,
                    hypothesis.get("citedArxivIds") if isinstance(hypothesis.get("citedArxivIds"), list) else None,
                )
                if db_id is not None:
                    hypothesis["dbId"] = db_id
                self._send_json(200, {"hypothesis": hypothesis}, req_id, rl_headers)
                return

            if path == "/api/agent/generate-code":
                query = body.get("query")
                h = body.get("hypothesis")
                strategy = body.get("strategy")
                target_metrics = h.get("targetMetrics")
                if (
                    not isinstance(query, str)
                    or not (2 <= len(query) <= 500)
                    or not isinstance(h, dict)
                    or not isinstance(target_metrics, list)
                    or not all(isinstance(m, str) for m in target_metrics)
                    or strategy not in _VALID_STRATEGIES
                ):
                    self._send_json(
                        400, {"error": "Invalid code generation request."}, req_id, rl_headers
                    )
                    return

                strategy_meta = _STRATEGY_BY_ID[strategy]
                interaction = _gemini().create_interaction(
                    system_instruction=(
                        "You are a computational research engineer writing self-contained, deterministic "
                        "experimental Python 3.11 code for an isolated security sandbox. Allowed imports ONLY: "
                        "math, cmath, statistics, random, json, itertools, collections, functools, operator, "
                        "fractions, decimal, time, heapq, bisect, copy, dataclasses, typing. No open(), eval(), "
                        "exec(), numpy, matplotlib, os, sys, or dunder attributes. Print __METRICS_JSON__: and "
                        '__PLOT_JSON__: single-line JSON outputs. Return ONLY valid JSON with "code" and "rationale".'
                    ),
                    input_payload=(
                        f"Research Inquiry: {query}\nStrategy: {strategy_meta['label']}\n"
                        f"Hypothesis: {h.get('title', '')}\nStatement: {h.get('statement', '')}\n"
                        f"Null Hypothesis: {h.get('nullHypothesis', '')}\nMechanism: {h.get('mechanism', '')}\n"
                        f"Protocol: {h.get('experimentalProtocol', '')}\n"
                        f"Falsification: {h.get('falsificationCriteria', '')}\n"
                        f"Target Metrics: {', '.join(h.get('targetMetrics') or [])}"
                    ),
                    response_schema={
                        "type": "object",
                        "properties": {
                            "code": {"type": "string"},
                            "rationale": {"type": "string"},
                        },
                        "required": ["code", "rationale"],
                    },
                    thinking_level="low",
                )
                result = extract_json_object(
                    extract_interaction_output_text(interaction), "experiment code"
                )
                self._send_json(200, result, req_id, rl_headers)
                return

            if path == "/api/agent/fix-code":
                code = body.get("code")
                err_out = body.get("errorOutput")
                title = body.get("hypothesisTitle") or "Scientific Experiment"
                if (
                    not isinstance(code, str)
                    or not (1 <= len(code) <= 40_000)
                    or not isinstance(err_out, str)
                    or not (1 <= len(err_out) <= 8_000)
                ):
                    self._send_json(
                        400, {"error": "Invalid code repair payload."}, req_id, rl_headers
                    )
                    return

                interaction = _gemini().create_interaction(
                    system_instruction=(
                        "You repair pure Python 3.11 scientific scripts for an isolated sandbox. "
                        "Allowed stdlib math/stats imports only. No open(), eval(), exec(), os, sys, "
                        'or dunder attributes. Preserve __METRICS_JSON__: and __PLOT_JSON__: outputs. '
                        'Return ONLY valid JSON with "code" and "rationale".'
                    ),
                    input_payload=(
                        f"Hypothesis: {title}\nCode:\n```python\n{code}\n```\n\nError:\n```\n{err_out}\n```"
                    ),
                    response_schema={
                        "type": "object",
                        "properties": {
                            "code": {"type": "string"},
                            "rationale": {"type": "string"},
                        },
                        "required": ["code", "rationale"],
                    },
                    thinking_level="low",
                )
                result = extract_json_object(
                    extract_interaction_output_text(interaction), "code fix"
                )
                self._send_json(200, result, req_id, rl_headers)
                return

            if path == "/api/agent/evaluate-rl":
                query = body.get("query")
                strategy = body.get("strategy")
                h = body.get("hypothesis")
                sbx = body.get("sandboxResult")
                rl_state = _validate_rl_state(body.get("rlState"))
                rl_params = _validate_rl_params(body.get("rlParams"))
                if (
                    not isinstance(query, str)
                    or not (2 <= len(query) <= 500)
                    or strategy not in _VALID_STRATEGIES
                    or not isinstance(h, dict)
                    or not isinstance(sbx, dict)
                    or rl_state is None
                    or rl_params is None
                ):
                    self._send_json(
                        400, {"error": "Invalid RL evaluation payload."}, req_id, rl_headers
                    )
                    return

                blocked = bool(sbx.get("blocked"))
                success = bool(sbx.get("success"))
                metrics = sbx.get("metrics") if isinstance(sbx.get("metrics"), dict) else {}
                raw_plot_count = sbx.get("plotCount", 0)
                plot_count = (
                    raw_plot_count
                    if isinstance(raw_plot_count, int) and not isinstance(raw_plot_count, bool)
                    else 0
                )
                if blocked:
                    reliability = 0.0
                elif not success:
                    reliability = 0.15
                elif plot_count > 0 and len(metrics) > 0:
                    reliability = 1.0
                elif len(metrics) > 0 or plot_count > 0:
                    reliability = 0.8
                else:
                    reliability = 0.6

                interaction = _gemini().create_interaction(
                    system_instruction=(
                        "You are an impartial scientific RL critic. Score empiricalRigor, novelty, "
                        "and effectMagnitude strictly in [0, 1]. Choose verdict from Supported, Partial, "
                        "Inconclusive, Refuted. Respond ONLY with valid JSON."
                    ),
                    input_payload=(
                        f"Research Inquiry: {query}\nStrategy: {strategy}\n"
                        f"Hypothesis: {h.get('title', '')}\nStatement: {h.get('statement', '')}\n"
                        f"Falsification: {h.get('falsificationCriteria', '')}\n"
                        f"Success: {success} (Blocked: {blocked})\n"
                        f"Metrics: {json.dumps(metrics)}\nPlots: {plot_count}\n"
                        f"Stdout:\n{str(sbx.get('stdout', ''))[:3500]}\n"
                        f"Stderr:\n{str(sbx.get('stderr', ''))[:1200]}"
                    ),
                    response_schema={
                        "type": "object",
                        "properties": {
                            "empiricalRigor": {"type": "number"},
                            "novelty": {"type": "number"},
                            "effectMagnitude": {"type": "number"},
                            "verdict": {
                                "type": "string",
                                "enum": ["Supported", "Partial", "Inconclusive", "Refuted"],
                            },
                            "critique": {"type": "string"},
                        },
                        "required": [
                            "empiricalRigor",
                            "novelty",
                            "effectMagnitude",
                            "verdict",
                            "critique",
                        ],
                    },
                    thinking_level="low",
                )
                critic = extract_json_object(
                    extract_interaction_output_text(interaction), "RL critic evaluation"
                )
                verdict = critic.get("verdict")
                if verdict not in _VALID_VERDICTS:
                    verdict = "Inconclusive"
                reward, next_state = compute_reward_and_advance(
                    prev_state=rl_state,
                    strategy_id=strategy,
                    scores={
                        "empiricalRigor": critic.get("empiricalRigor", 0),
                        "novelty": critic.get("novelty", 0),
                        "executionReliability": reliability,
                        "effectMagnitude": critic.get("effectMagnitude", 0),
                        "verdict": verdict,
                        "critique": str(critic.get("critique", "")),
                    },
                    params=rl_params,
                )
                persist_feedback(strategy, reward, "rl_critic", query)
                self._send_json(200, {"reward": reward, "nextState": next_state}, req_id, rl_headers)
                return

            if path == "/api/agent/synthesize-draft":
                query = body.get("query")
                papers = body.get("papers")
                figures = body.get("figures")
                if figures is None:
                    figures = []
                iterations = body.get("iterations")
                cumulative_return = body.get("cumulativeReturn")
                if (
                    not isinstance(query, str)
                    or not (2 <= len(query) <= 500)
                    or not isinstance(papers, list)
                    or len(papers) > 15
                    or not isinstance(figures, list)
                    or len(figures) > 5
                    or not isinstance(iterations, list)
                    or len(iterations) > 30
                    or not _is_finite_num(cumulative_return)
                ):
                    self._send_json(
                        400, {"error": "Invalid manuscript synthesis request."}, req_id, rl_headers
                    )
                    return

                papers_summary = (
                    "\n".join(
                        f'arXiv:{p.get("arxivId", "")} | "{p.get("title", "")}" | '
                        f'{", ".join(str(a) for a in (p.get("authors") if isinstance(p.get("authors"), list) else [])[:4])} ({str(p.get("published", ""))[:4]}) | '
                        f'{p.get("absUrl", "")}'
                        for p in papers
                        if isinstance(p, dict)
                    )
                    or "No ArXiv papers retrieved."
                )
                iter_summary = "\n\n".join(
                    f"Iteration {it.get('iteration')} ({it.get('strategy')})\n"
                    f"Hypothesis: {(it.get('hypothesis') or {}).get('title', '')}\n"
                    f"Executed OK: {it.get('sandboxSuccess')}\n"
                    f"Metrics: {json.dumps(it.get('metrics') or {})}\n"
                    f"Stdout: {str(it.get('stdout', ''))[:1200]}"
                    for it in iterations
                    if isinstance(it, dict)
                )
                figures_summary = (
                    "\n".join(
                        f"{f.get('fileName', '')}: {f.get('summary', '')}"
                        for f in figures[:5]
                        if isinstance(f, dict)
                    )
                    or "No multimodal figure attachments."
                )

                interaction = _gemini().create_interaction(
                    system_instruction=(
                        "You are an academic research author drafting a rigorous preprint manuscript "
                        "based strictly on actual retrieved ArXiv citations, uploaded figure observations, "
                        "and executed Python simulation outputs. Never fabricate numbers or citations. "
                        "Respond ONLY with valid JSON."
                    ),
                    input_payload=(
                        f"Research Inquiry: {query}\n"
                        f"Total RL Discounted Return: {float(cumulative_return):.4f}\n\n"
                        f"ArXiv References:\n{papers_summary}\n\n"
                        f"Figures:\n{figures_summary}\n\n"
                        f"Iterations:\n{iter_summary}"
                    ),
                    response_schema={
                        "type": "object",
                        "properties": {
                            "title": {"type": "string"},
                            "subtitle": {"type": "string"},
                            "abstract": {"type": "string"},
                            "keywords": {"type": "array", "items": {"type": "string"}},
                            "sections": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "heading": {"type": "string"},
                                        "content": {"type": "string"},
                                    },
                                    "required": ["heading", "content"],
                                },
                            },
                            "references": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "arxivId": {"type": "string"},
                                        "citation": {"type": "string"},
                                        "url": {"type": "string"},
                                    },
                                    "required": ["arxivId", "citation", "url"],
                                },
                            },
                            "bibtex": {"type": "string"},
                        },
                        "required": [
                            "title",
                            "subtitle",
                            "abstract",
                            "keywords",
                            "sections",
                            "references",
                            "bibtex",
                        ],
                    },
                    thinking_level="medium",
                )
                raw = extract_json_object(
                    extract_interaction_output_text(interaction), "research manuscript"
                )
                safe_refs = []
                for ref in raw.get("references", []):
                    if not isinstance(ref, dict):
                        continue
                    raw_arxiv_id = str(ref.get("arxivId", "")).strip()
                    clean_arxiv_id = re.sub(r"^arxiv:\s*", "", raw_arxiv_id, flags=re.IGNORECASE)
                    safe_url = validate_arxiv_https_url(str(ref.get("url", ""))) or (
                        f"https://arxiv.org/abs/{urllib.parse.quote(clean_arxiv_id, safe='')}"
                        if clean_arxiv_id
                        else ""
                    )
                    safe_refs.append({**ref, "arxivId": clean_arxiv_id or raw_arxiv_id, "url": safe_url})

                manuscript = {**raw, "references": safe_refs, "generatedAt": _utc_now()}
                persist_agent_run("manuscript_synthesizer", query, "completed")
                self._send_json(200, {"manuscript": manuscript}, req_id, rl_headers)
                return

            self._send_json(404, {"error": f"API route not found: POST {path}"}, req_id, rl_headers)
        except Exception as exc:  # noqa: BLE001
            status, message = format_gemini_error(exc)
            self._send_json(status, {"error": message}, req_id, rl_headers)


    def do_PATCH(self) -> None:  # noqa: N802
        req_id = self._request_id()
        path = urllib.parse.urlparse(self.path).path
        match = re.match(r"^/api/db/hypotheses/(\d+)$", path)
        if not match:
            self._send_json(404, {"error": f"API route not found: PATCH {path}"}, req_id)
            return
        body, ok = self._read_json_body(req_id)
        if not ok or body is None:
            return
        new_status = body.get("status")
        if new_status not in _VALID_HYPOTHESIS_STATUSES:
            self._send_json(400, {"error": "Invalid hypothesis status."}, req_id)
            return
        status = check_database_status()
        if not status.get("connected"):
            self._send_json(
                503,
                {"error": str(status.get("error") or "MySQL database is not configured or unavailable."), "database": status},
                req_id,
            )
            return
        hyp_id = int(match.group(1))
        try:
            updated = update_hypothesis_status(hyp_id, new_status)
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"error": str(exc) or "Failed to update hypothesis."}, req_id)
            return
        if not updated:
            self._send_json(404, {"error": "Hypothesis not found."}, req_id)
            return
        self._send_json(200, {"updated": True, "id": hyp_id, "status": new_status}, req_id)

    def do_DELETE(self) -> None:  # noqa: N802
        req_id = self._request_id()
        path = urllib.parse.urlparse(self.path).path
        paper_match = re.match(r"^/api/db/papers/(.+)$", path)
        hyp_match = re.match(r"^/api/db/hypotheses/(\d+)$", path)
        exp_match = re.match(r"^/api/db/experiments/(\d+)$", path)
        if not (paper_match or hyp_match or exp_match):
            self._send_json(404, {"error": f"API route not found: DELETE {path}"}, req_id)
            return
        status = check_database_status()
        if not status.get("connected"):
            self._send_json(
                503,
                {"error": str(status.get("error") or "MySQL database is not configured or unavailable."), "database": status},
                req_id,
            )
            return
        try:
            if paper_match:
                arxiv_id = urllib.parse.unquote(paper_match.group(1))
                if not delete_paper(arxiv_id):
                    self._send_json(404, {"error": "Paper not found."}, req_id)
                    return
                self._send_json(200, {"deleted": True, "arxivId": arxiv_id}, req_id)
            elif hyp_match:
                hyp_id = int(hyp_match.group(1))
                if not delete_hypothesis(hyp_id):
                    self._send_json(404, {"error": "Hypothesis not found."}, req_id)
                    return
                self._send_json(200, {"deleted": True, "id": hyp_id}, req_id)
            elif exp_match:
                exp_id = int(exp_match.group(1))
                if not delete_experiment(exp_id):
                    self._send_json(404, {"error": "Experiment not found."}, req_id)
                    return
                self._send_json(200, {"deleted": True, "id": exp_id}, req_id)
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"error": str(exc) or "Failed to delete record."}, req_id)


def create_http_server(host: str = "0.0.0.0", port: int = 8000) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), MeridianAPIHandler)


def main() -> None:
    settings = get_settings()
    host = settings.host
    port = settings.port
    server = create_http_server(host, port)

    def _shutdown(signum: int, _frame: Any) -> None:
        logger.info("Received signal %s, shutting down...", signum)
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _shutdown)
    signal.signal(signal.SIGTERM, _shutdown)

    logger.info("Meridian Research Python API listening on http://%s:%d", host, port)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
