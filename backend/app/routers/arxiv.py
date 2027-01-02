"""ArXiv search router."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.models import ArxivCategory, ArxivSortBy
from app.security import SlidingWindowRateLimiter, rate_limit_dependency
from app.services.arxiv import search_arxiv_papers
from app.services.database import persist_research_papers

settings = get_settings()
_limiter = SlidingWindowRateLimiter(
    name="arxiv",
    window_seconds=settings.rate_limit.window_seconds,
    max_requests=settings.rate_limit.arxiv_max_requests,
)

router = APIRouter(
    prefix="/api/arxiv",
    tags=["arxiv"],
    dependencies=[Depends(rate_limit_dependency(_limiter))],
)


@router.get("/search")
async def search_papers(
    q: str = Query(default="", min_length=0, max_length=200),
    category: ArxivCategory = Query(default="all"),
    maxResults: int = Query(default=8, ge=1, le=20),
    sortBy: ArxivSortBy = Query(default="relevance"),
) -> JSONResponse:
    query = q.strip()
    if len(query) < 2:
        return JSONResponse(
            status_code=400,
            content={"error": "Search query must be at least 2 characters."},
        )

    try:
        papers = await asyncio.to_thread(
            search_arxiv_papers,
            query=query,
            category=category,
            max_results=maxResults,
            sort_by=sortBy,
            config=get_settings().arxiv,
        )
        await asyncio.to_thread(persist_research_papers, papers)
        return JSONResponse(content={"papers": papers, "count": len(papers)})
    except Exception as exc:  # noqa: BLE001
        return JSONResponse(
            status_code=502,
            content={"error": str(exc) or "Failed to fetch ArXiv preprints."},
        )
