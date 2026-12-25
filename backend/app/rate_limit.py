"""Thread-safe in-memory sliding-window rate limiter (pure stdlib)."""

from __future__ import annotations

import math
import threading
import time


class SlidingWindowRateLimiter:
    """In-memory per-IP rate limiter (swap for Redis in multi-replica deployments)."""

    def __init__(self, name: str, window_seconds: int, max_requests: int) -> None:
        self.name = name
        self.window_seconds = window_seconds
        self.max_requests = max_requests
        self._lock = threading.Lock()
        self._buckets: dict[str, tuple[int, float]] = {}

    def check(self, client_key: str) -> tuple[bool, int, int]:
        """Return (allowed, remaining, retry_after_seconds)."""
        now = time.monotonic()
        with self._lock:
            if len(self._buckets) > 1024:
                expired = [k for k, (_, reset_at) in self._buckets.items() if reset_at <= now]
                for k in expired:
                    self._buckets.pop(k, None)

            entry = self._buckets.get(client_key)
            if entry is None or entry[1] <= now:
                self._buckets[client_key] = (1, now + self.window_seconds)
                return True, max(0, self.max_requests - 1), 0

            count, reset_at = entry
            count += 1
            self._buckets[client_key] = (count, reset_at)
            remaining = max(0, self.max_requests - count)
            if count > self.max_requests:
                retry_after = max(1, math.ceil(reset_at - now))
                return False, 0, retry_after
            return True, remaining, 0
