"""Autonomous discovery agent router backed by the Gemini Interactions API."""

from __future__ import annotations

import asyncio
import datetime as _dt
import json
import re
import time
import urllib.parse

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.models import (
    AnalyzeFigureRequest,
    EvaluateRLRequest,
    FixCodeRequest,
    GenerateCodeRequest,
    HypothesizeRequest,
    SynthesizeDraftRequest,
)
from app.security import SlidingWindowRateLimiter, rate_limit_dependency
from app.services.arxiv import validate_arxiv_https_url
from app.services.database import persist_agent_run, persist_feedback, persist_hypothesis
from app.services.gemini import (
    GeminiClient,
    extract_interaction_output_text,
    extract_json_object,
    format_gemini_error,
)
from app.services.rl import RL_STRATEGIES, compute_reward_and_advance

settings = get_settings()
_VALID_VERDICTS = frozenset({"Supported", "Partial", "Inconclusive", "Refuted"})
_limiter = SlidingWindowRateLimiter(
    name="agent",
    window_seconds=settings.rate_limit.window_seconds,
    max_requests=settings.rate_limit.agent_max_requests,
)

router = APIRouter(
    prefix="/api/agent",
    tags=["agent"],
    dependencies=[Depends(rate_limit_dependency(_limiter))],
)

_STRATEGY_BY_ID = {item["id"]: item for item in RL_STRATEGIES}


def _client() -> GeminiClient:
    return GeminiClient(get_settings().gemini)


@router.post("/analyze-figure")
async def analyze_figure(payload: AnalyzeFigureRequest) -> JSONResponse:
    try:
        context_suffix = (
            f" Research context: {payload.researchContext}" if payload.researchContext else ""
        )
        interaction = await asyncio.to_thread(
            _client().create_interaction,
            system_instruction=(
                "You are a multimodal scientific figure analyst. Carefully inspect plots, diagrams, "
                "tables, or microscopy images. Extract concrete visual observations, variables, axes, "
                "trends, anomalies, plausible governing equations, and testable scientific hypotheses. "
                "Respond ONLY with valid JSON matching the requested schema."
            ),
            input_payload=[
                {
                    "type": "image",
                    "mime_type": payload.mimeType,
                    "data": payload.base64Data,
                },
                {
                    "type": "text",
                    "text": (
                        f'Analyze this scientific figure ("{payload.fileName}").{context_suffix} '
                        "Provide structured observations that an autonomous researcher can use to "
                        "formulate testable Python simulations."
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
        return JSONResponse(content={"analysis": analysis})
    except Exception as exc:  # noqa: BLE001
        status, message = format_gemini_error(exc)
        return JSONResponse(status_code=status, content={"error": message})


@router.post("/hypothesize")
async def hypothesize(payload: HypothesizeRequest) -> JSONResponse:
    try:
        strategy_meta = _STRATEGY_BY_ID.get(payload.strategy, RL_STRATEGIES[0])

        if payload.papers:
            paper_block = "\n\n".join(
                f"[{i + 1}] arXiv:{p.arxivId} ({p.published[:10]}) — \"{p.title}\"\n"
                f"Authors: {', '.join(p.authors[:4])}\n"
                f"Abstract: {p.summary[:650]}"
                for i, p in enumerate(payload.papers)
            )
        else:
            paper_block = (
                "No external preprints provided; reason from first principles and clearly note "
                "baseline assumptions."
            )

        if payload.figures:
            figure_block = "\n\n".join(
                f'Figure "{f.fileName}": {f.summary}\n'
                f"Variables: {', '.join(f.extractedVariables)}\n"
                f"Trends: {'; '.join(f.keyTrends)}\n"
                f"Candidate equations: {'; '.join(f.candidateEquations)}"
                for f in payload.figures
            )
        else:
            figure_block = "None uploaded."

        if payload.priorIterations:
            history_block = "\n".join(
                f"Iter {it.iteration} ({it.strategy}): \"{it.hypothesisTitle}\" | "
                f"Verdict: {it.verdict} | Reward: {it.reward:.3f} | "
                f"Metrics: {json.dumps(it.metrics)} | Critique: {it.critique}"
                for it in payload.priorIterations
            )
        else:
            history_block = "This is the initial discovery iteration (no prior experimental outcomes)."

        interaction = await asyncio.to_thread(
            _client().create_interaction,
            system_instruction=(
                "You are an autonomous principal research scientist. Formulate one sharp, quantitatively "
                "falsifiable hypothesis that can be tested via a pure Python 3.11 mathematical/computational "
                "simulation (using only standard library modules such as math, statistics, random, "
                "fractions, decimal, itertools, collections). Avoid vague statements. Ground your hypothesis "
                "directly in the provided ArXiv literature, multimodal figures, and prior iteration feedback. "
                "Return ONLY valid JSON."
            ),
            input_payload=(
                f"Research Inquiry: {payload.query}\n"
                f"Current RL Iteration: {payload.iteration}\n"
                f"Selected RL Exploration Strategy: {strategy_meta['label']} — {strategy_meta['description']}\n\n"
                f"Retrieved ArXiv Preprints:\n{paper_block}\n\n"
                f"Multimodal Figure Insights:\n{figure_block}\n\n"
                f"Prior Experimental Trajectory:\n{history_block}\n\n"
                f'Formulate the next testable hypothesis that advances empirical understanding under the "{strategy_meta["label"]}" strategy.'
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
            "id": f"hyp-{int(time.time() * 1000)}-{payload.iteration}",
            "iteration": payload.iteration,
            "strategy": payload.strategy,
            **raw,
        }
        db_id = await asyncio.to_thread(
            persist_hypothesis,
            hypothesis,
            hypothesis.get("citedArxivIds") if isinstance(hypothesis.get("citedArxivIds"), list) else None,
        )
        if db_id is not None:
            hypothesis["dbId"] = db_id
        return JSONResponse(content={"hypothesis": hypothesis})
    except Exception as exc:  # noqa: BLE001
        status, message = format_gemini_error(exc)
        return JSONResponse(status_code=status, content={"error": message})


@router.post("/generate-code")
async def generate_code(payload: GenerateCodeRequest) -> JSONResponse:
    try:
        strategy_meta = _STRATEGY_BY_ID.get(payload.strategy, RL_STRATEGIES[0])
        h = payload.hypothesis
        interaction = await asyncio.to_thread(
            _client().create_interaction,
            system_instruction=(
                "You are a computational research engineer writing self-contained, deterministic "
                "experimental Python 3.11 code for an isolated security sandbox.\n\n"
                "STRICT SANDBOX CONSTRAINTS (CRITICAL):\n"
                "- Allowed imports ONLY: math, cmath, statistics, random, json, itertools, collections, "
                "functools, operator, fractions, decimal, time, heapq, bisect, copy, dataclasses, typing.\n"
                "- DO NOT import numpy, scipy, pandas, matplotlib, os, sys, subprocess, socket, urllib, "
                "http, pathlib, io, shutil, or any third-party package.\n"
                "- DO NOT call open(), eval(), exec(), compile(), getattr(), setattr(), globals(), locals(), "
                "vars(), dir(), or access any dunder attribute (anything starting with __).\n"
                "- Keep total runtime strictly under 2 seconds.\n"
                "- Set random.seed(42) so results are reproducible.\n\n"
                "REQUIRED STRUCTURED OUTPUTS:\n"
                "1. Print human-readable scientific summary lines.\n"
                "2. Print EXACTLY ONE metrics line starting with __METRICS_JSON__: followed by compact single-line JSON.\n"
                "3. Print 1 or 2 plot lines starting with __PLOT_JSON__: followed by compact single-line JSON.\n"
                '4. Return ONLY valid JSON with fields "code" and "rationale".'
            ),
            input_payload=(
                f"Research Inquiry: {payload.query}\n"
                f"Strategy: {strategy_meta['label']}\n"
                f"Hypothesis: {h.title}\n"
                f"Statement: {h.statement}\n"
                f"Null Hypothesis: {h.nullHypothesis}\n"
                f"Mechanism: {h.mechanism}\n"
                f"Protocol: {h.experimentalProtocol}\n"
                f"Falsification Criteria: {h.falsificationCriteria}\n"
                f"Target Metrics: {', '.join(h.targetMetrics)}\n\n"
                "Write a genuine mathematical/algorithmic simulation in pure Python 3.11 that directly "
                "tests this hypothesis against the null/baseline and prints __METRICS_JSON__: and __PLOT_JSON__: outputs."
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
        result = extract_json_object(extract_interaction_output_text(interaction), "experiment code")
        return JSONResponse(content=result)
    except Exception as exc:  # noqa: BLE001
        status, message = format_gemini_error(exc)
        return JSONResponse(status_code=status, content={"error": message})


@router.post("/fix-code")
async def fix_code(payload: FixCodeRequest) -> JSONResponse:
    try:
        interaction = await asyncio.to_thread(
            _client().create_interaction,
            system_instruction=(
                "You repair pure Python 3.11 scientific scripts for an isolated sandbox. Allowed imports "
                "ONLY: math, cmath, statistics, random, json, itertools, collections, functools, operator, "
                "fractions, decimal, time, heapq, bisect, copy, dataclasses, typing. Never use open(), eval(), "
                "exec(), numpy, matplotlib, os, sys, or dunder attributes. Preserve __METRICS_JSON__: and "
                '__PLOT_JSON__: single-line stdout outputs. Return ONLY valid JSON with "code" and "rationale".'
            ),
            input_payload=(
                f"Hypothesis: {payload.hypothesisTitle or 'Scientific Experiment'}\n"
                f"Original Python Code:\n```python\n{payload.code}\n```\n\n"
                f"Sandbox Error / Traceback:\n```\n{payload.errorOutput}\n```\n\n"
                "Fix the issue cleanly while preserving the scientific validity and structured JSON output markers."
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
        result = extract_json_object(extract_interaction_output_text(interaction), "code fix")
        return JSONResponse(content=result)
    except Exception as exc:  # noqa: BLE001
        status, message = format_gemini_error(exc)
        return JSONResponse(status_code=status, content={"error": message})


@router.post("/evaluate-rl")
async def evaluate_rl(payload: EvaluateRLRequest) -> JSONResponse:
    try:
        sbx = payload.sandboxResult
        if sbx.blocked:
            execution_reliability = 0.0
        elif not sbx.success:
            execution_reliability = 0.15
        elif sbx.plotCount > 0 and len(sbx.metrics) > 0:
            execution_reliability = 1.0
        elif len(sbx.metrics) > 0 or sbx.plotCount > 0:
            execution_reliability = 0.8
        else:
            execution_reliability = 0.6

        h = payload.hypothesis
        interaction = await asyncio.to_thread(
            _client().create_interaction,
            system_instruction=(
                "You are an impartial scientific RL critic evaluating an experiment run. Score "
                "empiricalRigor, novelty, and effectMagnitude strictly between 0.0 and 1.0 based on the "
                "actual Python execution output and falsification criteria. Be calibrated and critical: "
                "penalize failed runs, missing baselines, or weak evidence. Choose verdict from Supported, "
                "Partial, Inconclusive, Refuted. Respond ONLY with valid JSON."
            ),
            input_payload=(
                f"Research Inquiry: {payload.query}\n"
                f"Strategy Executed: {payload.strategy}\n"
                f"Hypothesis: {h.title}\n"
                f"Statement: {h.statement}\n"
                f"Falsification Criteria: {h.falsificationCriteria}\n"
                f"Novelty Claim: {h.noveltyRationale}\n\n"
                f"Sandbox Execution Success: {sbx.success} (Blocked: {sbx.blocked})\n"
                f"Extracted Metrics: {json.dumps(sbx.metrics)}\n"
                f"Plot Series Count: {sbx.plotCount}\n"
                f"Stdout Excerpt:\n{sbx.stdout[:3500]}\n"
                f"Stderr Excerpt:\n{sbx.stderr[:1200]}\n\n"
                "Provide calibrated critic scores in [0, 1], an objective verdict, and a concise 2-3 "
                "sentence scientific critique suggesting what should be investigated next."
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
                "required": ["empiricalRigor", "novelty", "effectMagnitude", "verdict", "critique"],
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
            prev_state=payload.rlState.model_dump(),
            strategy_id=payload.strategy,
            scores={
                "empiricalRigor": critic.get("empiricalRigor", 0),
                "novelty": critic.get("novelty", 0),
                "executionReliability": execution_reliability,
                "effectMagnitude": critic.get("effectMagnitude", 0),
                "verdict": verdict,
                "critique": str(critic.get("critique", "")),
            },
            params=payload.rlParams.model_dump(),
        )
        await asyncio.to_thread(
            persist_feedback,
            payload.strategy,
            reward,
            "rl_critic",
            payload.query,
        )
        return JSONResponse(content={"reward": reward, "nextState": next_state})
    except Exception as exc:  # noqa: BLE001
        status, message = format_gemini_error(exc)
        return JSONResponse(status_code=status, content={"error": message})


@router.post("/synthesize-draft")
async def synthesize_draft(payload: SynthesizeDraftRequest) -> JSONResponse:
    try:
        papers_summary = (
            "\n".join(
                f'arXiv:{p.arxivId} | "{p.title}" | {", ".join(p.authors[:4])} ({p.published[:4]}) | {p.absUrl}'
                for p in payload.papers
            )
            or "No ArXiv papers retrieved."
        )
        iter_summary = "\n\n".join(
            f"Iteration {it.iteration} ({it.strategy})\n"
            f"Hypothesis: {it.hypothesis.title} — {it.hypothesis.statement}\n"
            f"Null: {it.hypothesis.nullHypothesis}\n"
            f"Falsification: {it.hypothesis.falsificationCriteria}\n"
            f"Executed OK: {it.sandboxSuccess}\n"
            f"Metrics: {json.dumps(it.metrics)}\n"
            f"RL Reward: {it.reward.total:.3f} (Verdict: {it.reward.verdict})\n"
            f"Critique: {it.reward.critique}\n"
            f"Stdout: {it.stdout[:1200]}"
            for it in payload.iterations
        )
        figures_summary = (
            "\n".join(
                f"{f.fileName}: {f.summary} Trends: {'; '.join(f.keyTrends)}"
                for f in payload.figures
            )
            if payload.figures
            else "No multimodal figure attachments."
        )

        interaction = await asyncio.to_thread(
            _client().create_interaction,
            system_instruction=(
                "You are an academic research author drafting a rigorous preprint manuscript based strictly "
                "on actual retrieved ArXiv citations, uploaded figure observations, and executed Python "
                "simulation outputs. Never fabricate numbers or citations not present in the provided context. "
                "Clearly distinguish simulation/computational results from physical laboratory experiments and "
                "document limitations honestly. Produce clean academic prose using plain paragraphs and "
                "markdown tables where appropriate (avoid raw HTML). Respond ONLY with valid JSON."
            ),
            input_payload=(
                f"Research Inquiry: {payload.query}\n"
                f"Total RL Discounted Return: {payload.cumulativeReturn:.4f}\n\n"
                f"Retrieved ArXiv References:\n{papers_summary}\n\n"
                f"Multimodal Figure Observations:\n{figures_summary}\n\n"
                f"Executed Experimental Iterations:\n{iter_summary}\n\n"
                "Draft a cohesive scientific research paper with: title, subtitle, abstract (160-240 words), "
                "keywords (4-6 terms), sections (Introduction, Literature Context, Hypothesis & Methodology, "
                "Experimental Results & RL Trajectory, Discussion & Limitations, Conclusion), references "
                "(only referencing actual provided arXivIds and URLs), and bibtex."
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

        manuscript = {
            **raw,
            "references": safe_refs,
            "generatedAt": _dt.datetime.now(_dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        }
        await asyncio.to_thread(persist_agent_run, "manuscript_synthesizer", payload.query, "completed")
        return JSONResponse(content={"manuscript": manuscript})
    except Exception as exc:  # noqa: BLE001
        status, message = format_gemini_error(exc)
        return JSONResponse(status_code=status, content={"error": message})
