"""How often one browser, and everyone together, may use the costly parts of a public site.

Only on a public site (PROJECTCRAFT_PUBLIC=1). Counts live in this process, so they restart with it.
A browser that clears its cookies gets a new key, which is why every bucket also has a total for the
whole site, and builds also queue behind the compiler's two slots.
"""
from __future__ import annotations

import math
import time
from collections import deque
from contextlib import asynccontextmanager

from fastapi import HTTPException, Request

from app.access import owner_of

# bucket: (per browser: count, seconds), (whole site: count, seconds), what it is called in the message
BUCKETS = {
    'build': ((6, 60), (120, 60), 'builds'),
    'create': ((10, 60), (300, 3600), 'new projects'),
    'save': ((240, 60), (6000, 60), 'saves'),
    'ai': ((10, 60), (120, 60), 'assistant messages'),
    'ai-setup': ((10, 60), (200, 60), 'AI connection checks'),
}
_hits: dict[tuple[str, str], deque[float]] = {}
_building: set[str] = set()


def reset() -> None:
    _hits.clear()
    _building.clear()


def _take(key: tuple[str, str], count: int, seconds: int, now: float) -> float:
    """Records a use and returns 0, or returns the seconds until the next use is allowed."""
    hits = _hits.setdefault(key, deque())
    while hits and hits[0] <= now - seconds:
        hits.popleft()
    if len(hits) >= count:
        return hits[0] + seconds - now
    hits.append(now)
    return 0


def _tidy(now: float) -> None:
    if len(_hits) > 20_000:
        longest = max(seconds for (_, (_, seconds), _) in BUCKETS.values())
        for key in [k for k, v in _hits.items() if not v or v[-1] <= now - longest]:
            del _hits[key]


def check(request: Request, bucket: str) -> None:
    owner = owner_of(request)
    if owner is None:
        return
    (mine, mine_s), (site, site_s), label = BUCKETS[bucket]
    now = time.monotonic()
    _tidy(now)
    wait = _take(('site', bucket), site, site_s, now)
    if wait:
        raise HTTPException(429, f'Studio is busy with {label} right now. Try again in {math.ceil(wait)} s.', headers={'Retry-After': str(math.ceil(wait))})
    wait = _take((owner, bucket), mine, mine_s, now)
    if wait:
        _hits[('site', bucket)].pop()  # Not used after all.
        raise HTTPException(429, f'That is a lot of {label} in a short time. Try again in {math.ceil(wait)} s.', headers={'Retry-After': str(math.ceil(wait))})


def limit(bucket: str):
    """A FastAPI dependency for one bucket."""
    def dependency(request: Request) -> None:
        check(request, bucket)
    return dependency


@asynccontextmanager
async def one_build(request: Request):
    """One build at a time for each browser on a public site."""
    owner = owner_of(request)
    if owner is not None and owner in _building:
        raise HTTPException(429, 'Your last build is still running. Wait for it to finish, then build again.')
    if owner is not None:
        _building.add(owner)
    try:
        yield
    finally:
        if owner is not None:
            _building.discard(owner)
