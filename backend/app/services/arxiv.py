"""Pure-stdlib ArXiv Atom XML search client with strict URL and size validation."""

from __future__ import annotations

import re
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any

from app.config import ArxivConfig

ATOM_NS = {"atom": "http://www.w3.org/2005/Atom"}

ALLOWED_CATEGORIES = frozenset(
    {
        "cs.AI",
        "cs.LG",
        "stat.ML",
        "q-bio",
        "physics",
        "quant-ph",
        "cond-mat",
    }
)

ALLOWED_SORT_BY = frozenset({"relevance", "submittedDate", "lastUpdatedDate"})


def sanitize_query(raw: str) -> str:
    cleaned = re.sub(r"[^\w\s\-]", " ", raw)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:200]


def clean_whitespace(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def extract_arxiv_id(raw_id: str) -> str:
    match = re.search(r"abs/(.+)$", raw_id)
    if match:
        return match.group(1).strip()
    return raw_id.rsplit("/", 1)[-1].strip()


def validate_arxiv_https_url(raw_url: str) -> str:
    """Allow only HTTPS URLs pointing to arxiv.org or its subdomains."""
    if not raw_url:
        return ""
    normalized = re.sub(r"^http://", "https://", raw_url.strip(), flags=re.IGNORECASE)
    try:
        parsed = urllib.parse.urlparse(normalized)
    except ValueError:
        return ""
    host = (parsed.hostname or "").lower()
    if parsed.scheme == "https" and (host == "arxiv.org" or host.endswith(".arxiv.org")):
        return urllib.parse.urlunparse(parsed)
    return ""


def parse_arxiv_feed(xml_text: str, default_category: str = "cs.LG") -> list[dict[str, Any]]:
    """Parse an ArXiv Atom XML feed into normalized paper dictionaries."""
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise ValueError(f"Failed to parse ArXiv XML feed: {exc}") from exc

    papers: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for idx, entry in enumerate(root.findall("atom:entry", ATOM_NS)):
        raw_id = (entry.findtext("atom:id", default="", namespaces=ATOM_NS) or "").strip()
        arxiv_id = extract_arxiv_id(raw_id)
        dedupe_key = arxiv_id or f"unknown-{idx}"
        if dedupe_key in seen_ids:
            continue
        title = clean_whitespace(entry.findtext("atom:title", default="", namespaces=ATOM_NS) or "")
        summary = clean_whitespace(entry.findtext("atom:summary", default="", namespaces=ATOM_NS) or "")
        if not title or not summary:
            continue
        seen_ids.add(dedupe_key)

        authors = [
            clean_whitespace(a.findtext("atom:name", default="", namespaces=ATOM_NS) or "")
            for a in entry.findall("atom:author", ATOM_NS)
        ]
        authors = [name for name in authors if name]

        categories = [
            (c.attrib.get("term") or "").strip()
            for c in entry.findall("atom:category", ATOM_NS)
        ]
        categories = [cat for cat in categories if cat]

        pdf_href = ""
        abs_href = raw_id
        for link in entry.findall("atom:link", ATOM_NS):
            href = (link.attrib.get("href") or "").strip()
            if link.attrib.get("title") == "pdf" and href:
                pdf_href = href
            elif link.attrib.get("rel") == "alternate" and href:
                abs_href = href

        encoded_id = urllib.parse.quote(arxiv_id, safe="")
        safe_abs = validate_arxiv_https_url(abs_href) or f"https://arxiv.org/abs/{encoded_id}"
        safe_pdf = validate_arxiv_https_url(pdf_href) or f"https://arxiv.org/pdf/{encoded_id}"

        papers.append(
            {
                "id": arxiv_id or f"paper-{idx}",
                "arxivId": arxiv_id or f"unknown-{idx}",
                "title": title,
                "authors": authors,
                "summary": summary,
                "published": (entry.findtext("atom:published", default="", namespaces=ATOM_NS) or "").strip(),
                "updated": (entry.findtext("atom:updated", default="", namespaces=ATOM_NS) or "").strip(),
                "categories": categories,
                "primaryCategory": categories[0] if categories else default_category,
                "absUrl": safe_abs,
                "pdfUrl": safe_pdf,
            }
        )
    return papers


def search_arxiv_papers(
    query: str,
    category: str = "all",
    max_results: int = 8,
    sort_by: str = "relevance",
    config: ArxivConfig | None = None,
) -> list[dict[str, Any]]:
    """Fetch matching preprints from export.arxiv.org safely."""
    cfg = config or ArxivConfig()
    cleaned = sanitize_query(query)
    if not cleaned:
        raise ValueError("Please provide a valid research query.")

    bounded_max = max(1, min(20, int(max_results)))
    safe_sort = sort_by if sort_by in ALLOWED_SORT_BY else "relevance"
    safe_cat = category if category in ALLOWED_CATEGORIES else None

    tokens = [urllib.parse.quote(tok, safe="") for tok in cleaned.split(" ") if tok][:8]
    term_query = "+AND+".join(f"all:{tok}" for tok in tokens)
    if safe_cat:
        search_query = f"cat:{urllib.parse.quote(safe_cat, safe='')}*+AND+({term_query})"
    else:
        search_query = term_query

    url = (
        f"{cfg.endpoint}?search_query={search_query}"
        f"&start=0&max_results={bounded_max}"
        f"&sortBy={urllib.parse.quote(safe_sort, safe='')}&sortOrder=descending"
    )

    req = urllib.request.Request(
        url,
        method="GET",
        headers={
            "User-Agent": cfg.user_agent,
            "Accept": "application/atom+xml, application/xml, text/xml",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=cfg.timeout_seconds) as resp:
            status = getattr(resp, "status", 200)
            if status >= 400:
                raise RuntimeError(f"ArXiv API returned HTTP {status}")
            content_length = resp.headers.get("Content-Length")
            if content_length:
                try:
                    if int(content_length) > cfg.max_xml_bytes:
                        raise RuntimeError("ArXiv response exceeded maximum permitted size.")
                except ValueError:
                    pass
            raw_bytes = resp.read(cfg.max_xml_bytes + 1)
            if len(raw_bytes) > cfg.max_xml_bytes:
                raise RuntimeError("ArXiv response exceeded maximum permitted size.")
            xml_text = raw_bytes.decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"ArXiv API returned HTTP {exc.code}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Failed to contact ArXiv API: {exc.reason}") from exc
    except TimeoutError as exc:
        raise RuntimeError(
            "ArXiv request timed out. Please try again with a narrower query."
        ) from exc

    return parse_arxiv_feed(xml_text, default_category=safe_cat or "cs.LG")
