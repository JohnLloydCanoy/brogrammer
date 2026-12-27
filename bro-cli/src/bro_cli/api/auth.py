from __future__ import annotations

import secrets
import threading
import time
from collections import deque
from collections.abc import Callable

DEFAULT_AUTH_MAX_FAILURES = 20
DEFAULT_AUTH_WINDOW_SEC = 60.0
DEFAULT_AUTH_MAX_TRACKED_IPS = 1024


def extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1]


def verify_bearer_token(authorization: str | None, expected_key: str) -> bool:
    token = extract_bearer_token(authorization)
    if token is None or not expected_key:
        return False
    return secrets.compare_digest(token, expected_key)


class AuthRateLimiter:
    """Thread-safe sliding-window per-IP limiter for failed Bearer auth attempts."""

    def __init__(
        self,
        *,
        max_failures: int = DEFAULT_AUTH_MAX_FAILURES,
        window_sec: float = DEFAULT_AUTH_WINDOW_SEC,
        max_tracked_ips: int = DEFAULT_AUTH_MAX_TRACKED_IPS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if max_failures < 1:
            raise ValueError("max_failures must be >= 1")
        if window_sec <= 0:
            raise ValueError("window_sec must be > 0")
        if max_tracked_ips < 1:
            raise ValueError("max_tracked_ips must be >= 1")
        self.max_failures = max_failures
        self.window_sec = window_sec
        self._max_tracked_ips = max_tracked_ips
        self._clock = clock
        self._lock = threading.Lock()
        self._failures: dict[str, deque[float]] = {}

    def _prune(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self.window_sec
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def _evict_if_needed(self, now: float) -> None:
        if len(self._failures) < self._max_tracked_ips:
            return
        empty_keys: list[str] = []
        for ip, bucket in self._failures.items():
            self._prune(bucket, now)
            if not bucket:
                empty_keys.append(ip)
        for ip in empty_keys:
            del self._failures[ip]
        if len(self._failures) >= self._max_tracked_ips:
            oldest_key = next(iter(self._failures))
            del self._failures[oldest_key]

    def is_limited(self, client_ip: str) -> bool:
        now = self._clock()
        with self._lock:
            bucket = self._failures.get(client_ip)
            if bucket is None:
                return False
            self._prune(bucket, now)
            if not bucket:
                del self._failures[client_ip]
                return False
            return len(bucket) >= self.max_failures

    def record_failure(self, client_ip: str) -> bool:
        now = self._clock()
        with self._lock:
            bucket = self._failures.get(client_ip)
            if bucket is None:
                self._evict_if_needed(now)
                bucket = deque()
                self._failures[client_ip] = bucket
            else:
                self._prune(bucket, now)
            bucket.append(now)
            return len(bucket) >= self.max_failures

    def reset(self, client_ip: str) -> None:
        with self._lock:
            self._failures.pop(client_ip, None)
