"""Isolated Python 3.11 AST-validated subprocess sandbox for scientific simulations."""

from __future__ import annotations

import datetime as _dt
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any

from app.config import SandboxConfig

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{3,8}$")

# Fixed Python validator + isolated executor runner.
# User code arrives strictly via stdin JSON and is never shell-interpolated.
_RUNNER_TEMPLATE = r"""
import ast
import json
import re
import sys
import traceback

ALLOWED_MODULES = {
    "math", "cmath", "statistics", "random", "json", "csv",
    "fractions", "decimal", "itertools", "collections",
    "functools", "operator", "re", "string", "time",
    "heapq", "bisect", "copy", "dataclasses", "typing",
    "enum", "numbers", "array", "struct", "textwrap",
}

FORBIDDEN_CALLS = {
    "eval", "exec", "open", "compile", "__import__",
    "globals", "locals", "vars", "dir",
    "getattr", "setattr", "delattr", "breakpoint",
    "input", "memoryview", "exit", "quit", "help",
}

FORBIDDEN_ATTRS = {
    "format_map", "mro", "Formatter", "vformat", "get_field", "get_value",
    "f_globals", "f_locals", "f_builtins", "f_code", "f_back",
    "gi_frame", "gi_code", "cr_frame", "cr_code", "ag_frame", "ag_code",
    "tb_frame", "tb_next", "func_globals", "func_code",
    "im_func", "im_self", "co_consts",
}

def _is_safe_literal_format_call(node):
    if (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == "format"
        and isinstance(node.func.value, ast.Constant)
        and isinstance(node.func.value.value, str)
    ):
        tmpl = node.func.value.value
        if "__" in tmpl:
            return False
        # Reject attribute/index traversal in replacement field names (before ':' or '!')
        if re.search(r"\{[^}:!]*[\.\[]", tmpl):
            return False
        return True
    return False

def validate_ast(code_str):
    tree = ast.parse(code_str, filename="<experiment>", mode="exec")
    safe_format_attrs = set()
    for node in ast.walk(tree):
        if _is_safe_literal_format_call(node):
            safe_format_attrs.add(id(node.func))

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root not in ALLOWED_MODULES:
                    return f"Blocked import: '{alias.name}' is not in the scientific stdlib allowlist."
        elif isinstance(node, ast.ImportFrom):
            mod = (node.module or "").split(".")[0]
            if node.level > 0 or mod not in ALLOWED_MODULES:
                return f"Blocked import from: '{node.module}' is not allowed in the sandbox."
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__") or node.attr in FORBIDDEN_ATTRS:
                return f"Blocked attribute access: '{node.attr}'."
            if node.attr == "format" and id(node) not in safe_format_attrs:
                return "Blocked dynamic str.format() access; use f-strings or literal format templates without attribute/index traversal."
        elif isinstance(node, ast.Name):
            if node.id.startswith("__") and node.id != "__name__":
                return f"Blocked dunder name reference: '{node.id}'."
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in FORBIDDEN_CALLS:
                return f"Blocked call: '{node.func.id}()' is disabled inside the sandbox."
            if isinstance(node.func, ast.Name) and node.func.id == "type" and len(node.args) != 1:
                return "Blocked dynamic class creation via 3-argument type()."
            if (
                isinstance(node.func, ast.Attribute)
                and node.func.attr == "format"
                and id(node.func) not in safe_format_attrs
            ):
                return "Blocked dunder traversal or dynamic template inside str.format()."
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            if ".__" in node.value or "[__" in node.value:
                return "Blocked dunder attribute reference inside string literal."
    return None

def apply_limits(cpu_seconds, memory_bytes):
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_CPU, (cpu_seconds, cpu_seconds))
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
        resource.setrlimit(resource.RLIMIT_AS, (memory_bytes, memory_bytes))
    except Exception:
        pass

def main():
    payload = json.loads(sys.stdin.read())
    code_str = payload.get("code", "")
    max_len = int(payload.get("maxCodeLength", 40000))
    cpu_seconds = int(payload.get("cpuLimitSeconds", 5))
    memory_bytes = int(payload.get("memoryLimitBytes", 536870912))

    if not isinstance(code_str, str) or len(code_str) > max_len:
        sys.stderr.write(f"__SANDBOX_BLOCKED__:Code exceeds maximum allowed length ({max_len} chars).\n")
        sys.exit(2)

    try:
        violation = validate_ast(code_str)
    except SyntaxError as exc:
        sys.stderr.write(f"SyntaxError: {exc.msg} (line {exc.lineno})\n")
        sys.exit(1)

    if violation:
        sys.stderr.write(f"__SANDBOX_BLOCKED__:{violation}\n")
        sys.exit(2)

    def safe_import(name, globals=None, locals=None, fromlist=(), level=0):
        root = name.split(".")[0]
        if level != 0 or root not in ALLOWED_MODULES:
            raise ImportError(f"Blocked import: '{name}' is not allowed in the sandbox.")
        return __import__(name, globals, locals, fromlist, level)

    safe_builtins = {
        "__import__": safe_import,
        "abs": abs, "all": all, "any": any, "bool": bool, "chr": chr,
        "complex": complex, "dict": dict, "divmod": divmod, "enumerate": enumerate,
        "filter": filter, "float": float, "format": format, "frozenset": frozenset,
        "hash": hash, "hex": hex, "int": int, "isinstance": isinstance,
        "issubclass": issubclass, "iter": iter, "len": len, "list": list,
        "map": map, "max": max, "min": min, "next": next, "object": object,
        "oct": oct, "ord": ord, "pow": pow, "print": print, "range": range,
        "repr": repr, "reversed": reversed, "round": round, "set": set,
        "slice": slice, "sorted": sorted, "str": str, "sum": sum, "tuple": tuple,
        "type": lambda x: type(x), "zip": zip,
        "Exception": Exception, "ValueError": ValueError, "TypeError": TypeError,
        "ZeroDivisionError": ZeroDivisionError, "KeyError": KeyError,
        "IndexError": IndexError, "RuntimeError": RuntimeError, "StopIteration": StopIteration,
        "__build_class__": __build_class__,
    }

    safe_globals = {
        "__builtins__": safe_builtins,
        "__name__": "__main__",
    }

    apply_limits(cpu_seconds, memory_bytes)
    compiled = compile(code_str, "<experiment>", "exec")
    try:
        exec(compiled, safe_globals, safe_globals)
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else 0
        sys.exit(code)
    except Exception:
        traceback.print_exc(file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
"""

_SEMAPHORE_LOCK = threading.Lock()
_SEMAPHORES: dict[int, threading.BoundedSemaphore] = {}


def _get_semaphore(max_concurrent: int) -> threading.BoundedSemaphore:
    with _SEMAPHORE_LOCK:
        if max_concurrent not in _SEMAPHORES:
            _SEMAPHORES[max_concurrent] = threading.BoundedSemaphore(max_concurrent)
        return _SEMAPHORES[max_concurrent]


def _sanitize_series(raw_series: list[Any]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for item in raw_series[:6]:
        if not isinstance(item, dict):
            continue
        key = item.get("key")
        label = item.get("label")
        if not isinstance(key, str) or not isinstance(label, str):
            continue
        entry: dict[str, Any] = {
            "key": key[:60],
            "label": label[:100],
        }
        color = item.get("color")
        if isinstance(color, str) and _HEX_COLOR_RE.match(color):
            entry["color"] = color
        dashed = item.get("dashed")
        if isinstance(dashed, bool):
            entry["dashed"] = dashed
        result.append(entry)
    return result


def _sanitize_plot_data(raw_data: list[Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for row in raw_data[:200]:
        if not isinstance(row, dict):
            continue
        cleaned: dict[str, Any] = {}
        for k, v in list(row.items())[:20]:
            key = str(k)[:60]
            if isinstance(v, bool) or v is None:
                cleaned[key] = v
            elif isinstance(v, (int, float)):
                cleaned[key] = v if math.isfinite(v) else None
            elif isinstance(v, str):
                cleaned[key] = v[:120]
        if cleaned:
            rows.append(cleaned)
    return rows


def parse_structured_output(raw_stdout: str) -> tuple[str, list[dict[str, Any]], dict[str, int | float | str]]:
    kept_lines: list[str] = []
    plots: list[dict[str, Any]] = []
    metrics: dict[str, int | float | str] = {}

    for line in raw_stdout.splitlines():
        if line.startswith("__PLOT_JSON__:"):
            json_part = line[len("__PLOT_JSON__:") :].strip()
            try:
                parsed = json.loads(json_part)
                if (
                    isinstance(parsed, dict)
                    and isinstance(parsed.get("title"), str)
                    and isinstance(parsed.get("data"), list)
                    and isinstance(parsed.get("series"), list)
                    and isinstance(parsed.get("xKey"), str)
                ):
                    series = _sanitize_series(parsed["series"])
                    safe_data = _sanitize_plot_data(parsed["data"])
                    if series and safe_data:
                        plot_type = parsed.get("type")
                        if plot_type not in {"line", "bar", "scatter", "area"}:
                            plot_type = "line"
                        x_key = parsed["xKey"][:60]
                        plots.append(
                            {
                                "id": (parsed.get("id") if isinstance(parsed.get("id"), str) else f"plot-{len(plots) + 1}")[:60],
                                "title": parsed["title"][:120],
                                "type": plot_type,
                                "xKey": x_key,
                                "xLabel": (parsed.get("xLabel") if isinstance(parsed.get("xLabel"), str) else x_key)[:80],
                                "yLabel": (parsed.get("yLabel") if isinstance(parsed.get("yLabel"), str) else "Value")[:80],
                                "series": series,
                                "data": safe_data,
                            }
                        )
            except (json.JSONDecodeError, TypeError, ValueError):
                kept_lines.append(line)
            continue

        if line.startswith("__METRICS_JSON__:"):
            json_part = line[len("__METRICS_JSON__:") :].strip()
            try:
                parsed = json.loads(json_part)
                if isinstance(parsed, dict):
                    for key, value in list(parsed.items())[:20]:
                        k = str(key)[:60]
                        if isinstance(value, bool):
                            continue
                        if isinstance(value, (int, float)) and abs(value) != float("inf") and value == value:
                            metrics[k] = round(value, 4) if isinstance(value, float) else value
                        elif isinstance(value, str):
                            metrics[k] = value[:100]
            except (json.JSONDecodeError, TypeError, ValueError):
                kept_lines.append(line)
            continue

        kept_lines.append(line)

    return "\n".join(kept_lines).strip(), plots, metrics


def execute_python_sandbox(code: str, config: SandboxConfig | None = None) -> dict[str, Any]:
    """Validate and execute pure Python 3.11 experiment code in an isolated subprocess."""
    cfg = config or SandboxConfig()
    executed_at = _dt.datetime.now(_dt.timezone.utc).isoformat().replace("+00:00", "Z")

    if not isinstance(code, str) or not code.strip():
        return {
            "success": False,
            "blocked": False,
            "exitCode": 1,
            "stdout": "",
            "stderr": "No Python code provided.",
            "durationMs": 0,
            "plots": [],
            "metrics": {},
            "executedAt": executed_at,
        }

    if len(code) > cfg.max_code_length:
        msg = f"Code exceeds maximum allowed length ({cfg.max_code_length} chars)."
        return {
            "success": False,
            "blocked": True,
            "blockReason": msg,
            "exitCode": 2,
            "stdout": "",
            "stderr": msg,
            "durationMs": 0,
            "plots": [],
            "metrics": {},
            "executedAt": executed_at,
        }

    semaphore = _get_semaphore(cfg.max_concurrent_runs)
    with semaphore:
        temp_dir = tempfile.mkdtemp(prefix="meridian-sbx-")
        start = time.monotonic()
        payload = json.dumps(
            {
                "code": code,
                "maxCodeLength": cfg.max_code_length,
                "cpuLimitSeconds": cfg.cpu_limit_seconds,
                "memoryLimitBytes": cfg.memory_limit_bytes,
            }
        ).encode("utf-8")

        sandbox_env: dict[str, str] = {}
        if os.name == "nt":
            for key in ("SYSTEMROOT", "SYSTEMDRIVE", "WINDIR"):
                value = os.environ.get(key)
                if value:
                    sandbox_env[key] = value

        try:
            proc = subprocess.Popen(
                [sys.executable, "-I", "-u", "-c", _RUNNER_TEMPLATE],
                cwd=temp_dir,
                env=sandbox_env,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                shell=False,
            )
            try:
                raw_stdout, raw_stderr = proc.communicate(input=payload, timeout=cfg.timeout_seconds)
            except subprocess.TimeoutExpired:
                proc.kill()
                raw_stdout, raw_stderr = proc.communicate()
                duration_ms = int((time.monotonic() - start) * 1000)
                return {
                    "success": False,
                    "blocked": True,
                    "blockReason": f"Execution exceeded {cfg.timeout_seconds:.0f}s timeout limit and was terminated.",
                    "exitCode": -1,
                    "stdout": raw_stdout[: cfg.max_output_bytes].decode("utf-8", errors="replace").strip(),
                    "stderr": raw_stderr[: cfg.max_output_bytes].decode("utf-8", errors="replace").strip() or "Timeout exceeded.",
                    "durationMs": duration_ms,
                    "plots": [],
                    "metrics": {},
                    "executedAt": executed_at,
                }

            duration_ms = int((time.monotonic() - start) * 1000)
            stdout_text = raw_stdout[: cfg.max_output_bytes].decode("utf-8", errors="replace")
            stderr_text = raw_stderr[: cfg.max_output_bytes].decode("utf-8", errors="replace")

            if stderr_text.startswith("__SANDBOX_BLOCKED__:"):
                reason = stderr_text.replace("__SANDBOX_BLOCKED__:", "", 1).strip()
                return {
                    "success": False,
                    "blocked": True,
                    "blockReason": reason,
                    "exitCode": proc.returncode,
                    "stdout": "",
                    "stderr": reason,
                    "durationMs": duration_ms,
                    "plots": [],
                    "metrics": {},
                    "executedAt": executed_at,
                }

            clean_stdout, plots, metrics = parse_structured_output(stdout_text)
            return {
                "success": proc.returncode == 0,
                "blocked": False,
                "exitCode": proc.returncode,
                "stdout": clean_stdout,
                "stderr": stderr_text.strip(),
                "durationMs": duration_ms,
                "plots": plots,
                "metrics": metrics,
                "executedAt": executed_at,
            }
        except OSError as exc:
            return {
                "success": False,
                "blocked": False,
                "exitCode": -1,
                "stdout": "",
                "stderr": f"Failed to launch Python runtime: {exc}",
                "durationMs": int((time.monotonic() - start) * 1000),
                "plots": [],
                "metrics": {},
                "executedAt": executed_at,
            }
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)
