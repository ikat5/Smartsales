"""Counts events per key in a time window, in this process."""
import time
from collections import deque


class Limit:
    # shortcut: memory of one process, so a restart resets it; use a table when the API runs more than one process.
    # Keys are not client addresses: every request reaches the API from the website's server.
    MAX_KEYS = 10_000

    def __init__(self, most: int, seconds: float, clock=time.monotonic):
        self.most, self.seconds, self.clock = most, seconds, clock
        self._seen: dict[str, deque] = {}

    def _recent(self, key: str) -> deque:
        q = self._seen.get(key, deque())
        while q and self.clock() - q[0] >= self.seconds:
            q.popleft()
        if not q:
            self._seen.pop(key, None)
        return q

    def full(self, key: str) -> bool:
        return len(self._recent(key)) >= self.most

    def add(self, key: str) -> None:
        q = self._recent(key)
        q.append(self.clock())
        if key not in self._seen and len(self._seen) >= self.MAX_KEYS:
            self._seen.pop(next(iter(self._seen)))  # drop the oldest key, so made-up names cannot fill the memory
        self._seen[key] = q

    def clear(self, key: str) -> None:
        self._seen.pop(key, None)
