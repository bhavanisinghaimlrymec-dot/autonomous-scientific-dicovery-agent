import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { SERVER_CONFIG } from './config.ts';
import type { ExperimentPlot, PlotSeries, SandboxResult } from './types.ts';

const { maxCodeLength, maxOutputBytes, timeoutMs, cpuLimitSeconds, memoryLimitBytes, maxConcurrentRuns } =
  SERVER_CONFIG.sandbox;

let activeRuns = 0;
const waitQueue: Array<() => void> = [];

async function acquireSandboxSlot(): Promise<void> {
  if (activeRuns < maxConcurrentRuns) {
    activeRuns += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    waitQueue.push(resolve);
  });
  activeRuns += 1;
}

function releaseSandboxSlot(): void {
  activeRuns = Math.max(0, activeRuns - 1);
  const next = waitQueue.shift();
  if (next) next();
}

// Fixed Python validator + isolated executor runner.
// User code arrives solely via stdin JSON and is never shell-interpolated.
const PYTHON_SANDBOX_RUNNER = `
import ast
import json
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
    "format_map", "mro",
    "f_globals", "f_locals", "f_builtins", "f_code", "f_back",
    "gi_frame", "gi_code", "cr_frame", "cr_code", "ag_frame", "ag_code",
    "tb_frame", "tb_next", "func_globals", "func_code",
    "im_func", "im_self", "co_consts",
}

def validate_ast(code_str):
    tree = ast.parse(code_str, filename="<experiment>", mode="exec")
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
                and isinstance(node.func.value, ast.Constant)
                and isinstance(node.func.value.value, str)
                and "__" in node.func.value.value
            ):
                return "Blocked dunder traversal inside str.format() template."
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            if ".__" in node.value or "[__" in node.value:
                return "Blocked dunder attribute reference inside string literal."
    return None

def apply_limits():
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_CPU, (${cpuLimitSeconds}, ${cpuLimitSeconds}))
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
        mem = ${memoryLimitBytes}
        resource.setrlimit(resource.RLIMIT_AS, (mem, mem))
    except Exception:
        pass

def main():
    raw = sys.stdin.read()
    payload = json.loads(raw)
    code_str = payload.get("code", "")
    if not isinstance(code_str, str) or len(code_str) > ${maxCodeLength}:
        sys.stderr.write("__SANDBOX_BLOCKED__:Code exceeds maximum allowed length (${maxCodeLength} chars).\\n")
        sys.exit(2)

    try:
        violation = validate_ast(code_str)
    except SyntaxError as exc:
        sys.stderr.write(f"SyntaxError: {exc.msg} (line {exc.lineno})\\n")
        sys.exit(1)

    if violation:
        sys.stderr.write(f"__SANDBOX_BLOCKED__:{violation}\\n")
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

    apply_limits()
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
`;

function sanitizeSeries(rawSeries: unknown[]): PlotSeries[] {
  const result: PlotSeries[] = [];
  for (const item of rawSeries.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.key !== 'string' || typeof rec.label !== 'string') continue;
    result.push({
      key: rec.key.slice(0, 60),
      label: rec.label.slice(0, 100),
      color: typeof rec.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(rec.color) ? rec.color : undefined,
      dashed: typeof rec.dashed === 'boolean' ? rec.dashed : undefined,
    });
  }
  return result;
}

function parseStructuredOutput(rawStdout: string): {
  cleanStdout: string;
  plots: ExperimentPlot[];
  metrics: Record<string, number | string>;
} {
  const lines = rawStdout.split(/\r?\n/);
  const keptLines: string[] = [];
  const plots: ExperimentPlot[] = [];
  const metrics: Record<string, number | string> = {};

  for (const line of lines) {
    if (line.startsWith('__PLOT_JSON__:')) {
      const jsonPart = line.slice('__PLOT_JSON__:'.length).trim();
      try {
        const parsed = JSON.parse(jsonPart) as Partial<ExperimentPlot>;
        if (
          parsed &&
          typeof parsed.title === 'string' &&
          Array.isArray(parsed.data) &&
          Array.isArray(parsed.series) &&
          typeof parsed.xKey === 'string'
        ) {
          const series = sanitizeSeries(parsed.series);
          if (series.length > 0) {
            plots.push({
              id: typeof parsed.id === 'string' ? parsed.id.slice(0, 60) : `plot-${plots.length + 1}`,
              title: parsed.title.slice(0, 120),
              type:
                parsed.type === 'bar' || parsed.type === 'scatter' || parsed.type === 'area'
                  ? parsed.type
                  : 'line',
              xKey: parsed.xKey.slice(0, 60),
              xLabel: typeof parsed.xLabel === 'string' ? parsed.xLabel.slice(0, 80) : parsed.xKey,
              yLabel: typeof parsed.yLabel === 'string' ? parsed.yLabel.slice(0, 80) : 'Value',
              series,
              data: parsed.data.slice(0, 200),
            });
          }
        }
      } catch {
        keptLines.push(line);
      }
      continue;
    }

    if (line.startsWith('__METRICS_JSON__:')) {
      const jsonPart = line.slice('__METRICS_JSON__:'.length).trim();
      try {
        const parsed = JSON.parse(jsonPart) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed).slice(0, 20)) {
            if (typeof v === 'number' && Number.isFinite(v)) {
              metrics[k.slice(0, 60)] = Math.round(v * 10000) / 10000;
            } else if (typeof v === 'string') {
              metrics[k.slice(0, 60)] = v.slice(0, 100);
            }
          }
        }
      } catch {
        keptLines.push(line);
      }
      continue;
    }

    keptLines.push(line);
  }

  return {
    cleanStdout: keptLines.join('\n').trim(),
    plots,
    metrics,
  };
}

export async function executePythonSandbox(code: string): Promise<SandboxResult> {
  const executedAt = new Date().toISOString();
  if (!code || !code.trim()) {
    return {
      success: false,
      blocked: false,
      exitCode: 1,
      stdout: '',
      stderr: 'No Python code provided.',
      durationMs: 0,
      plots: [],
      metrics: {},
      executedAt,
    };
  }

  if (code.length > maxCodeLength) {
    return {
      success: false,
      blocked: true,
      blockReason: `Code exceeds maximum allowed length (${maxCodeLength} chars).`,
      exitCode: 2,
      stdout: '',
      stderr: `Code exceeds maximum allowed length (${maxCodeLength} chars).`,
      durationMs: 0,
      plots: [],
      metrics: {},
      executedAt,
    };
  }

  await acquireSandboxSlot();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-sbx-'));
  const start = Date.now();

  try {
    return await new Promise<SandboxResult>((resolve) => {
      const proc = spawn('python3', ['-I', '-u', '-c', PYTHON_SANDBOX_RUNNER], {
        cwd: tempDir,
        env: {},
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        proc.kill('SIGKILL');
      }, timeoutMs);

      proc.stdout.on('data', (chunk: Buffer) => {
        if (stdoutBytes < maxOutputBytes) {
          const remaining = maxOutputBytes - stdoutBytes;
          const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
          stdoutChunks.push(slice);
          stdoutBytes += slice.length;
        }
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        if (stderrBytes < maxOutputBytes) {
          const remaining = maxOutputBytes - stderrBytes;
          const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
          stderrChunks.push(slice);
          stderrBytes += slice.length;
        }
      });

      // Prevent unhandled EPIPE if the child exits before draining stdin
      proc.stdin.on('error', () => {
        // handled in 'close'
      });

      proc.on('error', (err) => {
        clearTimeout(timer);
        resolve({
          success: false,
          blocked: false,
          exitCode: -1,
          stdout: '',
          stderr: `Failed to launch Python runtime: ${err.message}`,
          durationMs: Date.now() - start,
          plots: [],
          metrics: {},
          executedAt,
        });
      });

      proc.on('close', (exitCode) => {
        clearTimeout(timer);
        const durationMs = Date.now() - start;
        const stdoutBuf = Buffer.concat(stdoutChunks).toString('utf8');
        const stderrBuf = Buffer.concat(stderrChunks).toString('utf8');

        if (timedOut) {
          resolve({
            success: false,
            blocked: true,
            blockReason: `Execution exceeded ${timeoutMs / 1000}s timeout limit and was terminated.`,
            exitCode: -1,
            stdout: stdoutBuf.trim(),
            stderr: stderrBuf.trim() || 'Timeout exceeded.',
            durationMs,
            plots: [],
            metrics: {},
            executedAt,
          });
          return;
        }

        if (stderrBuf.startsWith('__SANDBOX_BLOCKED__:')) {
          const reason = stderrBuf.replace('__SANDBOX_BLOCKED__:', '').trim();
          resolve({
            success: false,
            blocked: true,
            blockReason: reason,
            exitCode,
            stdout: '',
            stderr: reason,
            durationMs,
            plots: [],
            metrics: {},
            executedAt,
          });
          return;
        }

        const { cleanStdout, plots, metrics } = parseStructuredOutput(stdoutBuf);
        resolve({
          success: exitCode === 0,
          blocked: false,
          exitCode,
          stdout: cleanStdout,
          stderr: stderrBuf.trim(),
          durationMs,
          plots,
          metrics,
          executedAt,
        });
      });

      proc.stdin.write(JSON.stringify({ code }));
      proc.stdin.end();
    });
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // best effort cleanup
    }
    releaseSandboxSlot();
  }
}
