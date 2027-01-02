"""Database inspection and CRUD router over existing scientific_discovery_db tables."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from app.models import HypothesisStatusUpdateRequest
from app.services.database import (
    check_database_status,
    delete_experiment,
    delete_hypothesis,
    delete_paper,
    get_database_summary,
    list_experiments,
    list_feedback,
    list_hypotheses,
    list_papers,
    update_hypothesis_status,
)

router = APIRouter(prefix="/api/db", tags=["database"])


def _unavailable_response(status: dict[str, object]) -> JSONResponse:
    return JSONResponse(
        status_code=503,
        content={
            "error": str(status.get("error") or "MySQL database is not configured or unavailable."),
            "database": status,
        },
    )


async def _ensure_connected() -> JSONResponse | None:
    status = await asyncio.to_thread(check_database_status)
    if not status.get("connected"):
        return _unavailable_response(status)
    return None


@router.get("/status")
async def db_status() -> dict[str, object]:
    return await asyncio.to_thread(get_database_summary)


@router.get("/papers")
async def get_papers(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> JSONResponse:
    err = await _ensure_connected()
    if err:
        return err
    try:
        rows = await asyncio.to_thread(list_papers, limit, offset)
        return JSONResponse(content={"papers": rows, "count": len(rows)})
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(status_code=500, content={"error": str(exc) or "Failed to query papers."})


@router.delete("/papers/{arxiv_id:path}")
async def remove_paper(arxiv_id: str) -> JSONResponse:
    err = await _ensure_connected()
    if err:
        return err
    try:
        deleted = await asyncio.to_thread(delete_paper, arxiv_id)
        if not deleted:
            return JSONResponse(status_code=404, content={"error": "Paper not found."})
        return JSONResponse(content={"deleted": True, "arxivId": arxiv_id})
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(status_code=500, content={"error": str(exc) or "Failed to delete paper."})


@router.get("/hypotheses")
async def get_hypotheses(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> JSONResponse:
    err = await _ensure_connected()
    if err:
        return err
    try:
        rows = await asyncio.to_thread(list_hypotheses, limit, offset)
        return JSONResponse(content={"hypotheses": rows, "count": len(rows)})
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(
            status_code=500, content={"error": str(exc) or "Failed to query hypotheses."}
        )


@router.patch("/hypotheses/{hypothesis_id}")
async def patch_hypothesis_status(
    hypothesis_id: int,
    payload: HypothesisStatusUpdateRequest,
) -> JSONResponse:
    err = await _ensure_connected()
    if err:
        return err
    try:
        updated = await asyncio.to_thread(update_hypothesis_status, hypothesis_id, payload.status)
        if not updated:
            return JSONResponse(status_code=404, content={"error": "Hypothesis not found."})
        return JSONResponse(
            content={"updated": True, "id": hypothesis_id, "status": payload.status}
        )
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(
            status_code=500, content={"error": str(exc) or "Failed to update hypothesis."}
        )


@router.delete("/hypotheses/{hypothesis_id}")
async def remove_hypothesis(hypothesis_id: int) -> JSONResponse:
    err = await _ensure_connected()
    if err:
        return err
    try:
        deleted = await asyncio.to_thread(delete_hypothesis, hypothesis_id)
        if not deleted:
            return JSONResponse(status_code=404, content={"error": "Hypothesis not found."})
        return JSONResponse(content={"deleted": True, "id": hypothesis_id})
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(
            status_code=500, content={"error": str(exc) or "Failed to delete hypothesis."}
        )


@router.get("/experiments")
async def get_experiments(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> JSONResponse:
    err = await _ensure_connected()
    if err:
        return err
    try:
        rows = await asyncio.to_thread(list_experiments, limit, offset)
        return JSONResponse(content={"experiments": rows, "count": len(rows)})
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(
            status_code=500, content={"error": str(exc) or "Failed to query experiments."}
        )


@router.delete("/experiments/{experiment_id}")
async def remove_experiment(experiment_id: int) -> JSONResponse:
    err = await _ensure_connected()
    if err:
        return err
    try:
        deleted = await asyncio.to_thread(delete_experiment, experiment_id)
        if not deleted:
            return JSONResponse(status_code=404, content={"error": "Experiment not found."})
        return JSONResponse(content={"deleted": True, "id": experiment_id})
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(
            status_code=500, content={"error": str(exc) or "Failed to delete experiment."}
        )


@router.get("/feedback")
async def get_feedback(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> JSONResponse:
    err = await _ensure_connected()
    if err:
        return err
    try:
        rows = await asyncio.to_thread(list_feedback, limit, offset)
        return JSONResponse(content={"feedback": rows, "count": len(rows)})
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(
            status_code=500, content={"error": str(exc) or "Failed to query feedback."}
        )
