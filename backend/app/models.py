"""Pydantic v2 validation models matching every API endpoint contract."""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

RLStrategyId = Literal[
    "baseline_comparison",
    "ablation_study",
    "sensitivity_sweep",
    "boundary_stress_test",
    "cross_domain_synthesis",
]

ArxivCategory = Literal[
    "all",
    "cs.AI",
    "cs.LG",
    "stat.ML",
    "q-bio",
    "physics",
    "quant-ph",
    "cond-mat",
]

ArxivSortBy = Literal["relevance", "submittedDate", "lastUpdatedDate"]
Verdict = Literal["Supported", "Partial", "Inconclusive", "Refuted"]

_BASE64_RE = re.compile(r"^[A-Za-z0-9+/=\r\n]+$")


class ArxivPaperIn(BaseModel):
    id: str = Field(max_length=120)
    arxivId: str = Field(max_length=120)
    title: str = Field(max_length=500)
    authors: list[str] = Field(max_length=25)
    summary: str = Field(max_length=4000)
    published: str = Field(max_length=60)
    updated: str | None = Field(default=None, max_length=60)
    categories: list[str] | None = Field(default=None, max_length=15)
    primaryCategory: str = Field(max_length=40)
    absUrl: str = Field(max_length=300)
    pdfUrl: str | None = Field(default=None, max_length=300)


class FigureContextIn(BaseModel):
    fileName: str = Field(max_length=200)
    summary: str = Field(max_length=2000)
    extractedVariables: list[str] = Field(max_length=20)
    keyTrends: list[str] = Field(max_length=15)
    anomalies: list[str] = Field(max_length=15)
    candidateEquations: list[str] = Field(max_length=10)
    suggestedHypotheses: list[str] = Field(max_length=10)


class RLWeights(BaseModel):
    empiricalRigor: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    novelty: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    executionReliability: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    effectMagnitude: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)


class RLHyperparams(BaseModel):
    explorationConstant: float = Field(ge=0.0, le=3.0, allow_inf_nan=False)
    temperature: float = Field(ge=0.05, le=2.0, allow_inf_nan=False)
    discountFactor: float = Field(ge=0.1, le=1.0, allow_inf_nan=False)
    weights: RLWeights


class RLStrategyStatsModel(BaseModel):
    id: RLStrategyId
    label: str = Field(max_length=100)
    visits: int = Field(ge=0, le=10_000)
    totalReward: float = Field(allow_inf_nan=False)
    meanReward: float = Field(allow_inf_nan=False)
    ucbScore: float = Field(allow_inf_nan=False)
    policyProb: float = Field(allow_inf_nan=False)


class RLHistoryPointModel(BaseModel):
    iteration: int = Field(ge=1, le=10_000)
    strategy: RLStrategyId
    strategyLabel: str = Field(max_length=100)
    reward: float = Field(allow_inf_nan=False)
    cumulativeReturn: float = Field(allow_inf_nan=False)
    empiricalRigor: float = Field(allow_inf_nan=False)
    novelty: float = Field(allow_inf_nan=False)
    executionReliability: float = Field(allow_inf_nan=False)
    effectMagnitude: float = Field(allow_inf_nan=False)
    verdict: Verdict


class RLStateModel(BaseModel):
    strategies: dict[str, RLStrategyStatsModel]
    history: list[RLHistoryPointModel] = Field(max_length=200)
    nextRecommended: RLStrategyId
    totalIterations: int = Field(ge=0, le=10_000)
    cumulativeReturn: float = Field(allow_inf_nan=False)


class AnalyzeFigureRequest(BaseModel):
    fileName: str = Field(min_length=1, max_length=200)
    mimeType: Literal["image/png", "image/jpeg", "image/webp"]
    base64Data: str = Field(min_length=10, max_length=8_000_000)
    researchContext: str | None = Field(default=None, max_length=1000)

    @field_validator("base64Data")
    @classmethod
    def validate_base64(cls, value: str) -> str:
        if not _BASE64_RE.match(value):
            raise ValueError("base64Data must contain valid base64 characters.")
        return value


class PriorIterationIn(BaseModel):
    iteration: int = Field(ge=1)
    strategy: str = Field(max_length=80)
    hypothesisTitle: str = Field(max_length=500)
    verdict: str = Field(max_length=40)
    reward: float = Field(allow_inf_nan=False)
    critique: str = Field(max_length=2000)
    metrics: dict[str, float | int | str]


class HypothesizeRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    iteration: int = Field(ge=1, le=20)
    strategy: RLStrategyId
    papers: list[ArxivPaperIn] = Field(max_length=12)
    figures: list[FigureContextIn] = Field(default_factory=list, max_length=5)
    priorIterations: list[PriorIterationIn] = Field(default_factory=list, max_length=12)


class HypothesisForCodeIn(BaseModel):
    title: str = Field(max_length=500)
    statement: str = Field(max_length=2000)
    nullHypothesis: str = Field(max_length=1500)
    mechanism: str = Field(max_length=2000)
    experimentalProtocol: str = Field(max_length=2000)
    falsificationCriteria: str = Field(max_length=1500)
    targetMetrics: list[str] = Field(max_length=20)


class GenerateCodeRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    hypothesis: HypothesisForCodeIn
    strategy: RLStrategyId


class FixCodeRequest(BaseModel):
    code: str = Field(min_length=1, max_length=40_000)
    errorOutput: str = Field(min_length=1, max_length=8_000)
    hypothesisTitle: str | None = Field(default=None, max_length=400)


class SandboxExecuteRequest(BaseModel):
    code: str = Field(min_length=1, max_length=40_000)
    experimentName: str | None = Field(default=None, max_length=255)
    hypothesisId: int | None = Field(default=None, ge=1)

    @field_validator("code")
    @classmethod
    def validate_non_whitespace_code(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Code must be a non-empty string.")
        return value


HypothesisStatus = Literal[
    "generated",
    "testing",
    "supported",
    "partial",
    "inconclusive",
    "refuted",
    "archived",
]


class HypothesisStatusUpdateRequest(BaseModel):
    status: HypothesisStatus


class HypothesisForEvalIn(BaseModel):
    title: str = Field(max_length=500)
    statement: str = Field(max_length=2000)
    falsificationCriteria: str = Field(max_length=1500)
    noveltyRationale: str = Field(max_length=1500)


class SandboxResultForEvalIn(BaseModel):
    success: bool
    blocked: bool
    stdout: str = Field(max_length=12_000)
    stderr: str = Field(max_length=4_000)
    metrics: dict[str, float | int | str]
    plotCount: int = Field(ge=0, le=50)


class EvaluateRLRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    strategy: RLStrategyId
    hypothesis: HypothesisForEvalIn
    sandboxResult: SandboxResultForEvalIn
    rlState: RLStateModel
    rlParams: RLHyperparams


class RLInitRequest(BaseModel):
    rlParams: RLHyperparams | None = None


class RLRecomputeRequest(BaseModel):
    rlState: RLStateModel
    rlParams: RLHyperparams


class HypothesisForDraftIn(BaseModel):
    title: str = Field(max_length=500)
    statement: str = Field(max_length=2000)
    nullHypothesis: str = Field(max_length=1500)
    mechanism: str = Field(max_length=2000)
    falsificationCriteria: str = Field(max_length=1500)
    citedArxivIds: list[str] = Field(max_length=20)


class RewardForDraftIn(BaseModel):
    total: float = Field(allow_inf_nan=False)
    empiricalRigor: float = Field(allow_inf_nan=False)
    novelty: float = Field(allow_inf_nan=False)
    executionReliability: float = Field(allow_inf_nan=False)
    effectMagnitude: float = Field(allow_inf_nan=False)
    verdict: str = Field(max_length=40)
    critique: str = Field(max_length=2000)


class IterationForDraftIn(BaseModel):
    iteration: int = Field(ge=1)
    strategy: str = Field(max_length=80)
    hypothesis: HypothesisForDraftIn
    sandboxSuccess: bool
    stdout: str = Field(max_length=4_000)
    metrics: dict[str, float | int | str]
    reward: RewardForDraftIn


class SynthesizeDraftRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    papers: list[ArxivPaperIn] = Field(max_length=15)
    figures: list[FigureContextIn] = Field(default_factory=list, max_length=5)
    iterations: list[IterationForDraftIn] = Field(max_length=30)
    cumulativeReturn: float = Field(allow_inf_nan=False)
