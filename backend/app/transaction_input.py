"""Validation helpers for values the LLM extracts from a transcript."""

import math
import re
from datetime import datetime, timezone
from typing import Any

from app.timeutil import iso, parse_datetime

# Upper bound on a single amount; anything larger is a typo or abuse.
MAX_AMOUNT = 1_000_000_000_000

_DATE_ONLY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def js_round(n: float) -> int:
    """Rounds half up, like JS `Math.round` (Python's `round` is banker's)."""
    return math.floor(n + 0.5)


def parse_amount(value: Any) -> int | None:
    """Validates an amount. Amounts are whole currency units, so fractional
    input is rounded."""
    if not is_number(value) or not math.isfinite(value) or value <= 0 or value > MAX_AMOUNT:
        return None
    rounded = js_round(value)
    return rounded if rounded > 0 else None


def parse_date(value: Any) -> str | None:
    """Parses a date string to an ISO timestamp. YYYY-MM-DD means midnight UTC."""
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip()
    if _DATE_ONLY_RE.match(text):
        try:
            return iso(datetime.fromisoformat(text).replace(tzinfo=timezone.utc))
        except ValueError:
            return None
    dt = parse_datetime(text)
    return iso(dt) if dt else None
