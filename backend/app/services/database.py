"""Optional MySQL persistence layer for Meridian Research.

Connects to `scientific_discovery_db` when `mysql-connector-python` and DB_*
environment variables are configured, and degrades gracefully without breaking
API endpoints when running in zero-dependency or offline mode.
"""

from __future__ import annotations

import datetime as _dt
import json
import logging
import os
import re
from typing import Any

logger = logging.getLogger("meridian.db")

_DATE_PREFIX_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})")


def _load_mysql_connector():
    try:
        import mysql.connector  # type: ignore[import-not-found]

        return mysql.connector
    except ImportError:
        return None


def get_database_config() -> dict[str, Any]:
    """Read MySQL connection parameters from environment variables safely."""
    raw_port = (os.getenv("DB_PORT") or "3306").strip()
    try:
        port = int(raw_port)
    except ValueError as exc:
        raise ValueError(f"Invalid DB_PORT value: {raw_port!r}. Expected an integer.") from exc
    if not (1 <= port <= 65535):
        raise ValueError(f"Invalid DB_PORT value: {port}. Expected 1-65535.")

    return {
        "host": (os.getenv("DB_HOST") or "localhost").strip(),
        "port": port,
        "user": (os.getenv("DB_USER") or "root").strip(),
        "password": os.getenv("DB_PASSWORD") or "",
        "database": (os.getenv("DB_NAME") or "scientific_discovery_db").strip(),
        "connection_timeout": 5,
    }


def is_database_configured() -> bool:
    """Return True when minimal DB settings (DB_HOST or DB_PASSWORD or DB_NAME) are explicitly set."""
    return any(
        os.getenv(key) is not None and os.getenv(key, "").strip() != ""
        for key in ("DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME")
    )


def get_connection():
    """Open and return a MySQL connection using configured environment variables."""
    connector = _load_mysql_connector()
    if connector is None:
        raise RuntimeError(
            "mysql-connector-python is not installed. Run: pip install -r backend/requirements.txt"
        )
    config = get_database_config()
    if not config["host"] or not config["user"] or not config["database"]:
        raise ValueError("DB_HOST, DB_USER, and DB_NAME must be non-empty.")
    return connector.connect(**config)


def check_database_status() -> dict[str, Any]:
    """Return a non-throwing health summary of the optional MySQL link."""
    configured = is_database_configured()
    connector_installed = _load_mysql_connector() is not None
    if not configured:
        return {
            "configured": False,
            "driverInstalled": connector_installed,
            "connected": False,
        }
    if not connector_installed:
        return {
            "configured": True,
            "driverInstalled": False,
            "connected": False,
            "error": "mysql-connector-python is not installed.",
        }
    conn = None
    try:
        conn = get_connection()
        cursor = conn.cursor()
        try:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        finally:
            cursor.close()
        return {
            "configured": True,
            "driverInstalled": True,
            "connected": True,
            "database": get_database_config()["database"],
        }
    except Exception as exc:  # noqa: BLE001
        return {
            "configured": True,
            "driverInstalled": True,
            "connected": False,
            "error": str(exc),
        }
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:  # noqa: BLE001
                pass


def normalize_published_date(raw_value: Any) -> str | None:
    """Convert an ArXiv ISO timestamp (e.g. 2024-01-20T00:00:00Z) to YYYY-MM-DD."""
    if not isinstance(raw_value, str):
        return None
    match = _DATE_PREFIX_RE.match(raw_value.strip())
    if not match:
        return None
    candidate = match.group(1)
    try:
        _dt.date.fromisoformat(candidate)
        return candidate
    except ValueError:
        return None


def _safe_close(cursor, conn) -> None:
    if cursor is not None:
        try:
            cursor.close()
        except Exception:  # noqa: BLE001
            pass
    if conn is not None:
        try:
            conn.close()
        except Exception:  # noqa: BLE001
            pass


def _serialize_value(value: Any) -> Any:
    if isinstance(value, (_dt.datetime, _dt.date)):
        return value.isoformat()
    return value


def _serialize_row(row: dict[str, Any]) -> dict[str, Any]:
    return {key: _serialize_value(val) for key, val in row.items()}


def _clean_arxiv_id(raw_id: Any) -> str:
    return re.sub(r"^arxiv:\s*", "", str(raw_id or "").strip(), flags=re.IGNORECASE)[:100]


def _try_connect():
    if not is_database_configured() or _load_mysql_connector() is None:
        return None
    try:
        return get_connection()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Skipping DB persistence; connection failed: %s", exc)
        return None


def persist_research_papers(papers: list[dict[str, Any]]) -> int:
    """Upsert ArXiv papers into `research_papers` if DB is available."""
    if not papers:
        return 0
    conn = _try_connect()
    if conn is None:
        return 0
    inserted = 0
    cursor = None
    try:
        cursor = conn.cursor()
        sql = """
            INSERT INTO research_papers (arxiv_id, title, authors, abstract, published_date, pdf_url)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON DUPLICATE KEY UPDATE
                title = VALUES(title),
                authors = VALUES(authors),
                abstract = VALUES(abstract),
                published_date = VALUES(published_date),
                pdf_url = VALUES(pdf_url)
        """
        for paper in papers:
            if not isinstance(paper, dict):
                continue
            arxiv_id = _clean_arxiv_id(paper.get("arxivId"))
            title = str(paper.get("title") or "").strip()
            if not arxiv_id or not title:
                continue
            raw_authors = paper.get("authors")
            authors = ", ".join(str(a) for a in raw_authors) if isinstance(raw_authors, list) else ""
            abstract = str(paper.get("summary") or "")
            published_date = normalize_published_date(paper.get("published"))
            pdf_url = str(paper.get("pdfUrl") or "") or None
            cursor.execute(sql, (arxiv_id, title, authors, abstract, published_date, pdf_url))
            inserted += 1
        conn.commit()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to persist research_papers: %s", exc)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
    finally:
        _safe_close(cursor, conn)
    return inserted


def persist_hypothesis(
    hypothesis: dict[str, Any],
    cited_arxiv_ids: list[str] | None = None,
    status: str = "generated",
) -> int | None:
    """Insert a generated hypothesis into `hypotheses` and return its row ID."""
    if not isinstance(hypothesis, dict):
        return None
    conn = _try_connect()
    if conn is None:
        return None
    cursor = None
    try:
        cursor = conn.cursor()
        paper_id = None
        if cited_arxiv_ids:
            first_id = _clean_arxiv_id(cited_arxiv_ids[0])
            if first_id:
                cursor.execute("SELECT id FROM research_papers WHERE arxiv_id = %s LIMIT 1", (first_id,))
                row = cursor.fetchone()
                if row:
                    paper_id = row[0]

        text = json.dumps(hypothesis)
        cursor.execute(
            "INSERT INTO hypotheses (paper_id, hypothesis_text, status) VALUES (%s, %s, %s)",
            (paper_id, text, status[:50]),
        )
        conn.commit()
        return cursor.lastrowid
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to persist hypothesis: %s", exc)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        return None
    finally:
        _safe_close(cursor, conn)


def persist_sandbox_execution(
    code: str,
    result: dict[str, Any],
    *,
    hypothesis_id: int | None = None,
    experiment_name: str = "Sandbox Execution",
    description: str = "Isolated Python simulation",
) -> int | None:
    """Persist a sandbox run across `experiments` and `experiment_results`."""
    if not isinstance(result, dict):
        return None
    conn = _try_connect()
    if conn is None:
        return None
    cursor = None
    try:
        cursor = conn.cursor()
        linked_hypothesis_id = None
        if isinstance(hypothesis_id, int) and hypothesis_id > 0:
            cursor.execute("SELECT id FROM hypotheses WHERE id = %s LIMIT 1", (hypothesis_id,))
            if cursor.fetchone():
                linked_hypothesis_id = hypothesis_id

        success = bool(result.get("success"))
        blocked = bool(result.get("blocked"))
        exec_status = "blocked" if blocked else ("success" if success else "error")
        cursor.execute(
            """
            INSERT INTO experiments (hypothesis_id, experiment_name, description, code_reference, status)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (
                linked_hypothesis_id,
                (experiment_name or "Sandbox Execution")[:255],
                (description or "Isolated Python simulation")[:2000],
                code[:65000],
                exec_status,
            ),
        )
        experiment_id = cursor.lastrowid
        duration_seconds = float(result.get("durationMs") or 0) / 1000.0
        result_payload = json.dumps(
            {
                "stdout": str(result.get("stdout") or "")[:20000],
                "metrics": result.get("metrics") or {},
                "plotCount": len(result.get("plots") or []),
            }
        )
        error_msg = str(result.get("blockReason") or result.get("stderr") or "")[:10000] or None
        cursor.execute(
            """
            INSERT INTO experiment_results (experiment_id, result_data, execution_status, execution_time, error_message)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (experiment_id, result_payload, exec_status, duration_seconds, error_msg),
        )
        conn.commit()
        return experiment_id
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to persist sandbox execution: %s", exc)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        return None
    finally:
        _safe_close(cursor, conn)


def persist_agent_run(
    agent_name: str,
    task_description: str = "",
    status: str = "completed",
) -> int | None:
    """Record an agent run in `agent_runs` and return its row ID."""
    conn = _try_connect()
    if conn is None:
        return None
    cursor = None
    try:
        cursor = conn.cursor()
        completed_sql = "CURRENT_TIMESTAMP" if status in {"completed", "failed"} else "NULL"
        cursor.execute(
            f"""
            INSERT INTO agent_runs (agent_name, task_description, status, completed_at)
            VALUES (%s, %s, %s, {completed_sql})
            """,
            (agent_name[:255], task_description[:2000], status[:50]),
        )
        conn.commit()
        return cursor.lastrowid
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to persist agent_run: %s", exc)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        return None
    finally:
        _safe_close(cursor, conn)


def persist_feedback(
    strategy: str,
    reward: dict[str, Any],
    agent_name: str = "rl_critic",
    task_description: str = "",
) -> int | None:
    """Create an `agent_runs` record and link a `feedback` row for an RL update."""
    if not isinstance(reward, dict):
        return None
    conn = _try_connect()
    if conn is None:
        return None
    cursor = None
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            INSERT INTO agent_runs (agent_name, task_description, status, completed_at)
            VALUES (%s, %s, %s, CURRENT_TIMESTAMP)
            """,
            (agent_name[:255], task_description[:2000], "completed"),
        )
        run_id = cursor.lastrowid
        cursor.execute(
            """
            INSERT INTO feedback (agent_run_id, strategy, reward, feedback_data)
            VALUES (%s, %s, %s, %s)
            """,
            (run_id, str(strategy)[:100], float(reward.get("total") or 0.0), json.dumps(reward)),
        )
        conn.commit()
        return cursor.lastrowid
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to persist feedback: %s", exc)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        return None
    finally:
        _safe_close(cursor, conn)


# --- Read / Update / Delete helpers over existing scientific_discovery_db tables ---

_SUMMARY_TABLES = (
    "agent_runs",
    "research_papers",
    "hypotheses",
    "experiments",
    "experiment_results",
    "citations",
    "feedback",
)


def _clamp_pagination(limit: int, offset: int) -> tuple[int, int]:
    return max(1, min(100, int(limit))), max(0, int(offset))


def get_database_summary() -> dict[str, Any]:
    """Return connection status plus row counts for each schema table when connected."""
    status = check_database_status()
    if not status.get("connected"):
        return {**status, "counts": {}}
    conn = None
    cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor()
        counts: dict[str, int] = {}
        for table in _SUMMARY_TABLES:
            cursor.execute(f"SELECT COUNT(*) FROM {table}")
            row = cursor.fetchone()
            counts[table] = int(row[0]) if row else 0
        return {**status, "counts": counts}
    except Exception as exc:  # noqa: BLE001
        return {**status, "connected": False, "error": str(exc), "counts": {}}
    finally:
        _safe_close(cursor, conn)


def list_papers(limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
    safe_limit, safe_offset = _clamp_pagination(limit, offset)
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT id, arxiv_id, title, authors, abstract, published_date, pdf_url, created_at
            FROM research_papers
            ORDER BY created_at DESC, id DESC
            LIMIT %s OFFSET %s
            """,
            (safe_limit, safe_offset),
        )
        return [_serialize_row(row) for row in cursor.fetchall()]
    finally:
        _safe_close(cursor, conn)


def delete_paper(arxiv_id: str) -> bool:
    cleaned = _clean_arxiv_id(arxiv_id)
    if not cleaned:
        return False
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM research_papers WHERE arxiv_id = %s", (cleaned,))
        conn.commit()
        return cursor.rowcount > 0
    except Exception:
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        raise
    finally:
        _safe_close(cursor, conn)


def list_hypotheses(limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
    safe_limit, safe_offset = _clamp_pagination(limit, offset)
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT h.id, h.paper_id, p.arxiv_id, h.hypothesis_text, h.status, h.created_at
            FROM hypotheses h
            LEFT JOIN research_papers p ON p.id = h.paper_id
            ORDER BY h.created_at DESC, h.id DESC
            LIMIT %s OFFSET %s
            """,
            (safe_limit, safe_offset),
        )
        rows = []
        for row in cursor.fetchall():
            serialized = _serialize_row(row)
            raw_text = serialized.get("hypothesis_text")
            if isinstance(raw_text, str):
                try:
                    serialized["hypothesis"] = json.loads(raw_text)
                except json.JSONDecodeError:
                    serialized["hypothesis"] = None
            rows.append(serialized)
        return rows
    finally:
        _safe_close(cursor, conn)


def update_hypothesis_status(hypothesis_id: int, status: str) -> bool:
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE hypotheses SET status = %s WHERE id = %s",
            (status[:50], int(hypothesis_id)),
        )
        conn.commit()
        return cursor.rowcount > 0
    except Exception:
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        raise
    finally:
        _safe_close(cursor, conn)


def delete_hypothesis(hypothesis_id: int) -> bool:
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM hypotheses WHERE id = %s", (int(hypothesis_id),))
        conn.commit()
        return cursor.rowcount > 0
    except Exception:
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        raise
    finally:
        _safe_close(cursor, conn)


def list_experiments(limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
    safe_limit, safe_offset = _clamp_pagination(limit, offset)
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT e.id, e.hypothesis_id, e.experiment_name, e.description,
                   e.code_reference, e.status, e.created_at,
                   r.id AS result_id, r.result_data, r.execution_status,
                   r.execution_time, r.error_message
            FROM experiments e
            LEFT JOIN experiment_results r ON r.id = (
                SELECT MAX(r2.id) FROM experiment_results r2 WHERE r2.experiment_id = e.id
            )
            ORDER BY e.created_at DESC, e.id DESC
            LIMIT %s OFFSET %s
            """,
            (safe_limit, safe_offset),
        )
        rows = []
        for row in cursor.fetchall():
            serialized = _serialize_row(row)
            raw_data = serialized.get("result_data")
            if isinstance(raw_data, str):
                try:
                    serialized["result"] = json.loads(raw_data)
                except json.JSONDecodeError:
                    serialized["result"] = None
            rows.append(serialized)
        return rows
    finally:
        _safe_close(cursor, conn)


def delete_experiment(experiment_id: int) -> bool:
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM experiments WHERE id = %s", (int(experiment_id),))
        conn.commit()
        return cursor.rowcount > 0
    except Exception:
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        raise
    finally:
        _safe_close(cursor, conn)


def list_feedback(limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
    safe_limit, safe_offset = _clamp_pagination(limit, offset)
    conn = get_connection()
    cursor = None
    try:
        cursor = conn.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT f.id, f.agent_run_id, a.agent_name, a.task_description,
                   f.strategy, f.reward, f.feedback_data, f.created_at
            FROM feedback f
            LEFT JOIN agent_runs a ON a.id = f.agent_run_id
            ORDER BY f.created_at DESC, f.id DESC
            LIMIT %s OFFSET %s
            """,
            (safe_limit, safe_offset),
        )
        rows = []
        for row in cursor.fetchall():
            serialized = _serialize_row(row)
            raw_fb = serialized.get("feedback_data")
            if isinstance(raw_fb, str):
                try:
                    serialized["feedback"] = json.loads(raw_fb)
                except json.JSONDecodeError:
                    serialized["feedback"] = None
            rows.append(serialized)
        return rows
    finally:
        _safe_close(cursor, conn)
