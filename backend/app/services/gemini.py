"""Server-side Gemini Interactions API client (pure stdlib urllib, zero key exposure)."""

from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.request
from typing import Any, Callable, TypeVar

from app.config import GeminiConfig

T = TypeVar("T")

_TRANSIENT_RE = re.compile(
    r"503|502|504|ECONNRESET|ETIMEDOUT|overloaded|unavailable|timed out",
    re.IGNORECASE,
)


class GeminiAPIError(RuntimeError):
    """Raised when a Gemini API call fails with an HTTP status mapping."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def format_gemini_error(err: Exception) -> tuple[int, str]:
    msg = str(err) or "Unexpected model API error."
    if isinstance(err, GeminiAPIError):
        return err.status, err.message
    if re.search(r"API_KEY_INVALID|GEMINI_API_KEY is not configured|\b401\b", msg, re.IGNORECASE):
        return 400, "API key is missing or invalid. Set GEMINI_API_KEY in your environment."
    if re.search(r"PERMISSION_DENIED|\b403\b", msg, re.IGNORECASE):
        return 403, "Permission denied by the Gemini API. Please verify your GEMINI_API_KEY."
    if re.search(r"RESOURCE_EXHAUSTED|\b429\b", msg, re.IGNORECASE):
        return (
            429,
            "Rate limit or quota reached for the Gemini API. Please wait briefly or check your billing tier.",
        )
    return 502, msg


def extract_json_object(raw_text: str | None, fallback_hint: str) -> dict[str, Any]:
    if not raw_text:
        raise ValueError(f"Model returned empty output while generating {fallback_hint}.")
    trimmed = raw_text.strip()
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.IGNORECASE)
    candidates = [fenced.group(1).strip(), trimmed] if fenced else [trimmed]
    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass

        start = candidate.find("{")
        end = candidate.rfind("}")
        if start != -1 and end > start:
            try:
                parsed = json.loads(candidate[start : end + 1])
                if isinstance(parsed, dict):
                    return parsed
            except json.JSONDecodeError:
                pass
    raise ValueError(f"Failed to parse structured JSON for {fallback_hint}.")


def extract_interaction_output_text(interaction: dict[str, Any]) -> str | None:
    """Extract trailing model text from a Gemini Interaction payload."""
    direct = interaction.get("output_text")
    if isinstance(direct, str) and direct.strip():
        return direct

    outputs = interaction.get("outputs")
    if isinstance(outputs, list):
        parts = [
            item.get("text", "")
            for item in outputs
            if isinstance(item, dict) and item.get("type") == "text"
        ]
        joined = "".join(parts).strip()
        if joined:
            return joined

    steps = interaction.get("steps")
    if isinstance(steps, list):
        parts: list[str] = []
        for step in reversed(steps):
            if not isinstance(step, dict):
                continue
            if step.get("type") != "model_output":
                if parts:
                    break
                continue
            content = step.get("content")
            if isinstance(content, list):
                step_text = "".join(
                    block.get("text", "")
                    for block in content
                    if isinstance(block, dict) and block.get("type") == "text"
                )
                if step_text:
                    parts.insert(0, step_text)
        joined = "".join(parts).strip()
        if joined:
            return joined

    return None


def run_with_retry(fn: Callable[[], T], max_retries: int = 2, base_delay_seconds: float = 0.6) -> T:
    last_error: Exception | None = None
    for attempt in range(max_retries + 1):
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            if attempt < max_retries and _TRANSIENT_RE.search(str(exc)):
                time.sleep(base_delay_seconds * (2**attempt))
                continue
            raise
    assert last_error is not None
    raise last_error


class GeminiClient:
    """Calls the server-side Gemini Interactions API over HTTPS."""

    def __init__(self, config: GeminiConfig | None = None) -> None:
        self.config = config or GeminiConfig()

    def _require_api_key(self) -> str:
        api_key = self.config.api_key
        if not api_key or api_key == "MY_GEMINI_API_KEY":
            raise GeminiAPIError(
                400, "GEMINI_API_KEY is not configured. Set it in your environment."
            )
        return api_key

    def create_interaction(
        self,
        *,
        input_payload: str | list[dict[str, Any]],
        system_instruction: str,
        response_schema: dict[str, Any],
        thinking_level: str = "low",
        store: bool = False,
    ) -> dict[str, Any]:
        api_key = self._require_api_key()
        url = f"{self.config.base_url}/interactions"
        body = {
            "model": self.config.model_id,
            "input": input_payload,
            "system_instruction": system_instruction,
            "response_format": {
                "type": "text",
                "mime_type": "application/json",
                "schema": response_schema,
            },
            "generation_config": {
                "thinking_level": thinking_level,
            },
            "store": store,
        }
        encoded = json.dumps(body).encode("utf-8")

        def _send() -> dict[str, Any]:
            req = urllib.request.Request(
                url,
                data=encoded,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "x-goog-api-key": api_key,
                    "User-Agent": "aistudio-build",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=self.config.timeout_seconds) as resp:
                    raw = resp.read().decode("utf-8", errors="replace")
                    return json.loads(raw)
            except urllib.error.HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")
                status, message = format_gemini_error(RuntimeError(f"HTTP {exc.code}: {err_body[:400]}"))
                raise GeminiAPIError(status, message) from exc
            except urllib.error.URLError as exc:
                raise GeminiAPIError(502, f"Failed to reach Gemini API: {exc.reason}") from exc
            except TimeoutError as exc:
                raise GeminiAPIError(504, "Gemini API request timed out.") from exc

        return run_with_retry(
            _send,
            max_retries=self.config.max_retries,
            base_delay_seconds=self.config.retry_base_delay_seconds,
        )
