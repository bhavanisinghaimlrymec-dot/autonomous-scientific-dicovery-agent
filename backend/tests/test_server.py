"""End-to-end HTTP tests for the pure-stdlib Python API server (backend/serve.py)."""

from __future__ import annotations

import json
import threading
import unittest
import urllib.error
import urllib.request

from serve import create_http_server


def _request(
    base_url: str,
    method: str,
    path: str,
    body: dict | bytes | None = None,
    headers: dict[str, str] | None = None,
) -> tuple[int, dict]:
    data = None
    req_headers = dict(headers or {})
    if isinstance(body, dict):
        data = json.dumps(body).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    elif isinstance(body, bytes):
        data = body
        req_headers.setdefault("Content-Type", "application/json")

    req = urllib.request.Request(base_url + path, data=data, method=method, headers=req_headers)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(req, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8"))


class PythonHTTPServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = create_http_server("127.0.0.1", 0)
        port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def test_root_and_health(self) -> None:
        status, root = _request(self.base_url, "GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("endpoints", root)

        status, health = _request(self.base_url, "GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(health["ok"])
        self.assertTrue(health["runtime"].startswith("python-"))
        self.assertIn("database", health)

    def test_rl_endpoints(self) -> None:
        status, strategies = _request(self.base_url, "GET", "/api/rl/strategies")
        self.assertEqual(status, 200)
        self.assertEqual(len(strategies["strategies"]), 5)

        status, init = _request(self.base_url, "POST", "/api/rl/init", {})
        self.assertEqual(status, 200)
        self.assertEqual(init["rlState"]["totalIterations"], 0)

        status, rec = _request(
            self.base_url,
            "POST",
            "/api/rl/recompute",
            {"rlState": init["rlState"], "rlParams": init["rlParams"]},
        )
        self.assertEqual(status, 200)
        self.assertIn("nextRecommended", rec["rlState"])

    def test_sandbox_endpoint(self) -> None:
        status, ok = _request(
            self.base_url,
            "POST",
            "/api/sandbox/execute",
            {"code": "import math\nprint(round(math.sqrt(16), 2))"},
        )
        self.assertEqual(status, 200)
        self.assertTrue(ok["success"])
        self.assertEqual(ok["stdout"], "4.0")

        status, blocked = _request(
            self.base_url,
            "POST",
            "/api/sandbox/execute",
            {"code": "import os\nprint(os.getcwd())", "experimentName": "Blocked check"},
        )
        self.assertEqual(status, 200)
        self.assertTrue(blocked["blocked"])

    def test_db_endpoints_unconfigured(self) -> None:
        status, db_status = _request(self.base_url, "GET", "/api/db/status")
        self.assertEqual(status, 200)
        self.assertFalse(db_status["connected"])

        for path in ("/api/db/papers", "/api/db/hypotheses", "/api/db/experiments", "/api/db/feedback"):
            status, payload = _request(self.base_url, "GET", path)
            self.assertEqual(status, 503)
            self.assertIn("error", payload)

        status, _ = _request(self.base_url, "PATCH", "/api/db/hypotheses/1", {"status": "bad"})
        self.assertEqual(status, 400)

        status, _ = _request(self.base_url, "PATCH", "/api/db/hypotheses/1", {"status": "supported"})
        self.assertEqual(status, 503)

        status, _ = _request(self.base_url, "DELETE", "/api/db/papers/2401.00001")
        self.assertEqual(status, 503)

    def test_validation_and_error_responses(self) -> None:
        status, _ = _request(self.base_url, "GET", "/api/unknown")
        self.assertEqual(status, 404)

        status, _ = _request(self.base_url, "GET", "/api/arxiv/search?q=a")
        self.assertEqual(status, 400)

        status, _ = _request(self.base_url, "POST", "/api/rl/recompute", body=b"{bad-json")
        self.assertEqual(status, 400)

        status, _ = _request(
            self.base_url,
            "POST",
            "/api/rl/recompute",
            {
                "rlState": {
                    "strategies": {"baseline_comparison": {"visits": 1, "totalReward": 0.5}},
                    "history": [{"reward": "bad-value"}],
                    "nextRecommended": "baseline_comparison",
                    "totalIterations": 1,
                    "cumulativeReturn": 0.5,
                },
                "rlParams": {
                    "explorationConstant": 0.45,
                    "temperature": 0.25,
                    "discountFactor": 0.9,
                    "weights": {
                        "empiricalRigor": 0.3,
                        "novelty": 0.25,
                        "executionReliability": 0.2,
                        "effectMagnitude": 0.25,
                    },
                },
            },
        )
        self.assertEqual(status, 400)

        status, _ = _request(
            self.base_url,
            "POST",
            "/api/agent/hypothesize",
            {
                "query": "attention efficiency",
                "iteration": 1,
                "strategy": "baseline_comparison",
                "papers": [],
                "figures": "not-a-list",
            },
        )
        self.assertEqual(status, 400)

        status, _ = _request(
            self.base_url,
            "POST",
            "/api/agent/analyze-figure",
            {
                "fileName": "plot.png",
                "mimeType": "image/png",
                "base64Data": "not-valid-base64!!!",
            },
        )
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main()
