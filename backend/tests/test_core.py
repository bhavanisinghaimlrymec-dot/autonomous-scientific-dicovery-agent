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


class GeminiHelpersTests(unittest.TestCase):
    def test_extract_json_object_fenced(self) -> None:
        raw = '```json\n{"ok": true, "value": 42}\n```'
        self.assertEqual(extract_json_object(raw, "test"), {"ok": True, "value": 42})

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
            "print((1).mro)",
            "open('/etc/passwd')",
        ]:
            result = execute_python_sandbox(snippet)
            self.assertFalse(result["success"])
            self.assertTrue(result["blocked"], f"Expected blocked for: {snippet}")

    def test_handles_syntax_error_cleanly(self) -> None:
        result = execute_python_sandbox("def broken(:")
        self.assertFalse(result["success"])
        self.assertFalse(result["blocked"])
        self.assertIn("SyntaxError", result["stderr"])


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


if __name__ == "__main__":
    unittest.main()
