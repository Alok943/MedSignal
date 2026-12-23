"""Shared request limit for everyone: 50 requests per 2-hour window by default.

Counts in memory by default (fine for local use). On Cloud Run set
QUOTA_STORE=firestore so the count survives restarts and is shared by instances.
"""
import os
import threading
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))  # windows are 12-2, 2-4, ... IST

_lock = threading.Lock()
_memory = {"window": "", "count": 0}
_session = None
_project = None


def _limit() -> int:
    return int(os.getenv("REQUEST_LIMIT", "50"))


def _window_hours() -> int:
    return int(os.getenv("LIMIT_WINDOW_HOURS", "2"))  # should divide 24


def _window_start() -> datetime:
    now = datetime.now(IST)
    hours = _window_hours()
    return now.replace(hour=now.hour // hours * hours, minute=0, second=0, microsecond=0)


def limit_message() -> str:
    resets = _window_start() + timedelta(hours=_window_hours())
    return (
        f"The limit of {_limit()} analyses per {_window_hours()} hours has been reached. "
        f"Please try again after {resets.strftime('%I:%M %p').lstrip('0')} IST."
    )


def _count_in_memory(window: str) -> int:
    with _lock:
        if _memory["window"] != window:
            _memory.update(window=window, count=0)
        _memory["count"] += 1
        return _memory["count"]


def _count_in_firestore(window: str) -> int:
    global _session, _project
    with _lock:
        if _session is None:
            import google.auth
            from google.auth.transport.requests import AuthorizedSession

            creds, _project = google.auth.default(
                scopes=["https://www.googleapis.com/auth/datastore"]
            )
            _session = AuthorizedSession(creds)

    docs = f"projects/{_project}/databases/(default)/documents"
    resp = _session.post(
        f"https://firestore.googleapis.com/v1/{docs}:commit",
        json={"writes": [{"transform": {
            "document": f"{docs}/usage/{window}",
            "fieldTransforms": [{"fieldPath": "count", "increment": {"integerValue": "1"}}],
        }}]},
        timeout=10,
    )
    resp.raise_for_status()
    return int(resp.json()["writeResults"][0]["transformResults"][0]["integerValue"])


def consume_request() -> bool:
    """Count one request. Returns False once this window's limit is used up."""
    window = _window_start().strftime("%Y-%m-%dT%H")
    if os.getenv("QUOTA_STORE", "memory") == "firestore":
        count = _count_in_firestore(window)
    else:
        count = _count_in_memory(window)
    return count <= _limit()
