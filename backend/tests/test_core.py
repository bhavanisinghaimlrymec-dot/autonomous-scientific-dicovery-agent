"""Unit tests for pure-stdlib Python backend services."""

from __future__ import annotations

import json
import unittest

from app.services.arxiv import parse_arxiv_feed, sanitize_query, validate_arxiv_https_url
from app.services.database import (
    check_database_status,
    get_database_config,
    normalize_published_date,
)
from app.services.gemini import (
    extract_interaction_output_text,
    extract_json_object,
    format_gemini_error,
)
from app.services.rl import (
    DEFAULT_RL_PARAMS,
    RL_STRATEGIES,
    compute_reward_and_advance,
    create_initial_rl_state,
    recompute_policy,
)
from app.services.sandbox import execute_python_sandbox


class ArxivServiceTests(unittest.TestCase):
    def test_validate_arxiv_https_url(self) -> None:
        self.assertEqual(
            validate_arxiv_https_url("https://arxiv.org/abs/2401.00001"),
            "https://arxiv.org/abs/2401.00001",
        )
        self.assertEqual(
            validate_arxiv_https_url("http://export.arxiv.org/api/query"),
            "https://export.arxiv.org/api/query",
        )
        self.assertEqual(validate_arxiv_https_url("https://evilarxiv.org/abs/123"), "")
        self.assertEqual(validate_arxiv_https_url("javascript:alert(1)"), "")

    def test_sanitize_query_strips_operators(self) -> None:
        self.assertEqual(sanitize_query('quantum "attention"+AND+(test)'), "quantum attention AND test")

    def test_parse_arxiv_feed(self) -> None:
        xml = """<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <id>http://arxiv.org/abs/2401.12345v1</id>
            <published>2024-01-20T00:00:00Z</published>
            <updated>2024-01-21T00:00:00Z</updated>
            <title>Test  Paper   Title</title>
            <summary>Summary   text here.</summary>
            <author><name>Ada Lovelace</name></author>
            <category term="cs.LG"/>
            <link rel="alternate" href="http://arxiv.org/abs/2401.12345v1"/>
            <link title="pdf" href="http://arxiv.org/pdf/2401.12345v1"/>
          </entry>
          <entry>
            <id>http://arxiv.org/abs/2401.12345v1</id>
            <published>2024-01-20T00:00:00Z</published>
            <title>Duplicate Paper Entry</title>
            <summary>Duplicate summary.</summary>
            <author><name>Ada Lovelace</name></author>
          </entry>
        </feed>"""
        papers = parse_arxiv_feed(xml)
        self.assertEqual(len(papers), 1)
        self.assertEqual(papers[0]["arxivId"], "2401.12345v1")
        self.assertEqual(papers[0]["title"], "Test Paper Title")
        self.assertEqual(papers[0]["authors"], ["Ada Lovelace"])
        self.assertEqual(papers[0]["absUrl"], "https://arxiv.org/abs/2401.12345v1")


class RLServiceTests(unittest.TestCase):
    def test_initial_state_and_advance_with_missing_key(self) -> None:
        state = create_initial_rl_state()
        self.assertEqual(len(state["strategies"]), len(RL_STRATEGIES))
        del state["strategies"]["ablation_study"]

        reward, next_state = compute_reward_and_advance(
            state,
            "ablation_study",
            {
                "empiricalRigor": 0.85,
                "novelty": 0.7,
                "executionReliability": 1.0,
                "effectMagnitude": 0.6,
                "verdict": "Supported",
                "critique": "Clean ablation delta.",
            },
            DEFAULT_RL_PARAMS,
        )
        self.assertGreater(reward["total"], 0.0)
        self.assertLessEqual(reward["total"], 1.0)
        self.assertEqual(next_state["totalIterations"], 1)
        self.assertEqual(next_state["strategies"]["ablation_study"]["visits"], 1)

        recomputed = recompute_policy(next_state, DEFAULT_RL_PARAMS)
        prob_sum = sum(s["policyProb"] for s in recomputed["strategies"].values())
        self.assertAlmostEqual(prob_sum, 1.0, places=3)

        _, state2 = compute_reward_and_advance(
            recomputed,
            "baseline_comparison",
            {
                "empiricalRigor": 0.9,
                "novelty": 0.8,
                "executionReliability": 1.0,
                "effectMagnitude": 0.7,
                "verdict": "Supported",
                "critique": "Strong baseline improvement.",
            },
            DEFAULT_RL_PARAMS,
        )
        new_params = {**DEFAULT_RL_PARAMS, "discountFactor": 0.5}
        discounted = recompute_policy(state2, new_params)
        expected_cum = round(
            discounted["history"][0]["reward"] + 0.5 * discounted["history"][1]["reward"],
            4,
        )
        self.assertAlmostEqual(discounted["history"][1]["cumulativeReturn"], expected_cum, places=4)
        self.assertAlmostEqual(discounted["cumulativeReturn"], expected_cum, places=4)


class GeminiHelpersTests(unittest.TestCase):
    def test_extract_json_object_fenced(self) -> None:
        raw = '```json\n{"ok": true, "value": 42}\n```'
        self.assertEqual(extract_json_object(raw, "test"), {"ok": True, "value": 42})

        mixed = 'Notes:\n```text\nnot json\n```\n{"fallback": true}'
        self.assertEqual(extract_json_object(mixed, "test"), {"fallback": True})

    def test_extract_interaction_output_text_from_steps(self) -> None:
        payload = {
            "steps": [
                {"type": "thought", "summary": [{"type": "text", "text": "thinking"}]},
                {"type": "model_output", "content": [{"type": "text", "text": '{"a": 1}'}]},
            ]
        }
        self.assertEqual(extract_interaction_output_text(payload), '{"a": 1}')

    def test_format_gemini_error_mapping(self) -> None:
        status, msg = format_gemini_error(RuntimeError("RESOURCE_EXHAUSTED 429"))
        self.assertEqual(status, 429)
        self.assertIn("quota", msg.lower())
        status_502, _ = format_gemini_error(RuntimeError("Server failed at offset 4012"))
        self.assertEqual(status_502, 502)


class SandboxServiceTests(unittest.TestCase):
    def test_valid_simulation_with_metrics_and_plot(self) -> None:
        code = "\n".join(
            [
                "import math, json",
                "print('pi approx', round(math.pi, 4))",
                "print('__METRICS_JSON__:' + json.dumps({'pi': 3.1416}))",
                "print('__PLOT_JSON__:' + json.dumps({'id':'p1','title':'Curve','type':'line','xKey':'x','xLabel':'X','yLabel':'Y','series':[{'key':'y','label':'Y','color':'#1d4ed8'}],'data':[{'x':1,'y':2}]}))",
            ]
        )
        result = execute_python_sandbox(code)
        self.assertTrue(result["success"], result["stderr"])
        self.assertFalse(result["blocked"])
        self.assertEqual(result["metrics"]["pi"], 3.1416)
        self.assertEqual(len(result["plots"]), 1)
        self.assertEqual(result["stdout"], "pi approx 3.1416")

    def test_blocks_forbidden_imports_and_traversal(self) -> None:
        for snippet in [
            "import os\nprint(os.listdir('.'))",
            'print("{0.__class__}".format(1))',
            'fmt = "{0." + "__class__}"\nprint(fmt.format(1))',
            'fmt = "{0[" + "__class__]}"\nprint(fmt.format(1))',
            'from string import Formatter\nprint(Formatter().vformat("{0}", (1,), {}))',
            "print((1).mro)",
            "open('/etc/passwd')",
        ]:
            result = execute_python_sandbox(snippet)
            self.assertFalse(result["success"])
            self.assertTrue(result["blocked"], f"Expected blocked for: {snippet}")

        safe_fmt = execute_python_sandbox('print("{:.2f}".format(3.14159))')
        self.assertTrue(safe_fmt["success"], safe_fmt["stderr"])
        self.assertEqual(safe_fmt["stdout"], "3.14")

    def test_handles_syntax_error_cleanly(self) -> None:
        result = execute_python_sandbox("def broken(:")
        self.assertFalse(result["success"])
        self.assertFalse(result["blocked"])
        self.assertIn("SyntaxError", result["stderr"])

    def test_sanitizes_non_finite_plot_values(self) -> None:
        code = "\n".join(
            [
                "import json",
                "print('__PLOT_JSON__:' + json.dumps({'id':'p1','title':'BadVals','type':'line','xKey':'x','xLabel':'X','yLabel':'Y','series':[{'key':'y','label':'Y'}],'data':[{'x':1,'y':float('nan')},{'x':2,'y':float('inf')},{'x':3,'y':1.5}]}))",
            ]
        )
        result = execute_python_sandbox(code)
        self.assertTrue(result["success"], result["stderr"])
        self.assertEqual(len(result["plots"]), 1)
        data = result["plots"][0]["data"]
        self.assertIsNone(data[0]["y"])
        self.assertIsNone(data[1]["y"])
        self.assertEqual(data[2]["y"], 1.5)
        json.dumps(result, allow_nan=False)


class DatabaseServiceTests(unittest.TestCase):
    def test_database_config_defaults_and_port_validation(self) -> None:
        import os
        from unittest.mock import patch

        with patch.dict(os.environ, {}, clear=True):
            cfg = get_database_config()
            self.assertEqual(cfg["host"], "localhost")
            self.assertEqual(cfg["port"], 3306)
            self.assertEqual(cfg["database"], "scientific_discovery_db")

            status = check_database_status()
            self.assertFalse(status["configured"])
            self.assertFalse(status["connected"])

        with patch.dict(os.environ, {"DB_PORT": "not-a-port"}, clear=True):
            with self.assertRaises(ValueError):
                get_database_config()

        with patch.dict(os.environ, {"DB_PORT": "99999"}, clear=True):
            with self.assertRaises(ValueError):
                get_database_config()

    def test_normalize_published_date(self) -> None:
        self.assertEqual(normalize_published_date("2024-01-20T00:00:00Z"), "2024-01-20")
        self.assertEqual(normalize_published_date("2025-11-03"), "2025-11-03")
        self.assertIsNone(normalize_published_date("invalid-date"))
        self.assertIsNone(normalize_published_date(None))

    def test_database_crud_helpers_with_mock_connection(self) -> None:
        import datetime as _dt
        from unittest.mock import MagicMock, patch

        from app.services import database as db_svc

        mock_conn = MagicMock()
        mock_cursor = MagicMock()
        mock_conn.cursor.return_value = mock_cursor
        mock_cursor.rowcount = 1
        mock_cursor.lastrowid = 7
        mock_cursor.fetchone.return_value = (3,)
        mock_cursor.fetchall.return_value = [
            {
                "id": 1,
                "arxiv_id": "2401.12345v1",
                "title": "Test",
                "created_at": _dt.datetime(2026, 1, 1, 12, 0, 0),
                "hypothesis_text": '{"title": "H1"}',
                "result_data": '{"metrics": {"acc": 0.9}}',
                "feedback_data": '{"total": 0.8}',
            }
        ]

        with (
            patch.object(db_svc, "get_connection", return_value=mock_conn),
            patch.object(db_svc, "check_database_status", return_value={"configured": True, "driverInstalled": True, "connected": True, "database": "scientific_discovery_db"}),
        ):
            summary = db_svc.get_database_summary()
            self.assertTrue(summary["connected"])
            self.assertEqual(summary["counts"]["research_papers"], 3)

            papers = db_svc.list_papers(limit=10, offset=0)
            self.assertEqual(papers[0]["created_at"], "2026-01-01T12:00:00")
            self.assertTrue(db_svc.delete_paper("arXiv:2401.12345v1"))

            hyps = db_svc.list_hypotheses()
            self.assertEqual(hyps[0]["hypothesis"]["title"], "H1")
            self.assertTrue(db_svc.update_hypothesis_status(1, "supported"))
            self.assertTrue(db_svc.delete_hypothesis(1))

            exps = db_svc.list_experiments()
            self.assertEqual(exps[0]["result"]["metrics"]["acc"], 0.9)
            self.assertTrue(db_svc.delete_experiment(1))

            fbs = db_svc.list_feedback()
            self.assertEqual(fbs[0]["feedback"]["total"], 0.8)


if __name__ == "__main__":
    unittest.main()
