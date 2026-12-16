"""Query engine for spoken questions about transactions.

Resolves relative date ranges, category/merchant filters, and builds the
headline and spoken summary for the voice UI. Runs over the transactions the
browser sends with the question; nothing is stored server-side.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from app.shape import money, to_number
from app.timeutil import parse_datetime

QueryKind = Literal["sum", "list", "biggest"]
QueryRange = Literal["today", "yesterday", "this_week", "this_month", "last_month", "all"]
Direction = Literal["expense", "income"]

# Echo's "today" means IST-day boundaries wherever the server runs.
# Asia/Kolkata is +5:30 with no DST.
IST_OFFSET = timedelta(hours=5, minutes=30)


@dataclass
class QueryFilters:
    kind: QueryKind
    range: QueryRange | None
    # Category name, resolved to an id against the client's categories.
    category_name: str | None
    # Merchant name, matched as a case-insensitive substring.
    merchant: str | None
    limit: int | None
    # Restrict to one direction. None = both.
    direction: Direction | None


def range_bounds(range_: QueryRange | None, now: datetime) -> tuple[datetime, datetime] | None:
    """The [start, end) UTC instants for the named period, or None for "all"."""
    ist_now = now.astimezone(timezone.utc) + IST_OFFSET
    # Midnight IST today, expressed as a real UTC instant.
    ist_midnight = datetime(ist_now.year, ist_now.month, ist_now.day, tzinfo=timezone.utc) - IST_OFFSET

    def day_start(offset_days: int) -> datetime:
        return ist_midnight + timedelta(days=offset_days)

    def month_start(year: int, month: int) -> datetime:
        if month == 0:
            year, month = year - 1, 12
        return datetime(year, month, 1, tzinfo=timezone.utc) - IST_OFFSET

    if range_ == "today":
        return day_start(0), day_start(1)
    if range_ == "yesterday":
        return day_start(-1), day_start(0)
    if range_ == "this_week":
        # en-IN weeks start on Monday.
        return day_start(-ist_now.weekday()), day_start(1)
    if range_ == "this_month":
        return month_start(ist_now.year, ist_now.month), day_start(1)
    if range_ == "last_month":
        return (
            month_start(ist_now.year, ist_now.month - 1),
            month_start(ist_now.year, ist_now.month),
        )
    return None


def _range_label(range_: QueryRange | None) -> str:
    return {
        "today": "today",
        "yesterday": "yesterday",
        "this_week": "this week",
        "this_month": "this month",
        "last_month": "last month",
    }.get(range_ or "all", "so far")


def _matches(
    tx: dict[str, Any],
    filters: QueryFilters,
    bounds: tuple[datetime, datetime] | None,
    category_id: str | None,
) -> bool:
    if bounds:
        at = parse_datetime(tx.get("transactedAt") or "")
        if at is None or not (bounds[0] <= at < bounds[1]):
            return False
    if filters.category_name and tx.get("categoryId") != category_id:
        return False
    if filters.direction and tx.get("direction") != filters.direction:
        return False
    if filters.merchant:
        wanted = filters.merchant.strip().lower()
        names = f"{tx.get('merchantRaw') or ''} {tx.get('merchantCanonical') or ''}".lower()
        if wanted and wanted not in names:
            return False
    return True


def run_query(
    transactions: list[dict[str, Any]],
    categories: list[dict[str, Any]],
    filters: QueryFilters,
) -> dict[str, Any]:
    """Runs a spoken query over the given transactions (UI shape, see
    lib/schema.ts) and returns the matching rows plus readable summaries."""
    range_ = filters.range or "all"
    bounds = range_bounds(range_, datetime.now(timezone.utc))

    category_id = None
    if filters.category_name:
        wanted = filters.category_name.lower()
        category_id = next(
            (c.get("id") for c in categories if str(c.get("name", "")).lower() == wanted), None
        )

    data = [t for t in transactions if _matches(t, filters, bounds, category_id)]
    data.sort(key=lambda t: t.get("transactedAt") or "", reverse=True)

    top = data
    if filters.kind == "biggest":
        top = sorted(data, key=lambda t: to_number(t["amountMinor"]), reverse=True)[:1]
    elif filters.kind == "list":
        top = data[: filters.limit or 5]

    if filters.kind == "biggest":
        total = to_number(top[0]["amountMinor"]) if top else None
    else:
        total = sum(to_number(t["amountMinor"]) for t in top)

    return {
        "kind": filters.kind,
        "range": range_,
        "headline": _build_headline(filters, total or 0, len(top)),
        "spoken": _build_spoken(filters, total or 0, len(top)),
        "total": None if filters.kind == "list" else total,
        "rows": top,
        "filters": {"categoryName": filters.category_name, "merchant": filters.merchant},
    }


def _where(f: QueryFilters) -> str:
    where = ""
    if f.category_name:
        where += f" on {f.category_name.lower()}"
    if f.merchant:
        where += f" on {f.merchant}"
    return where


def _verb(direction: Direction | None) -> tuple[str, str]:
    """(past tense, noun) for the direction."""
    return ("earned", "income") if direction == "income" else ("spent", "expense")


def _build_headline(f: QueryFilters, total: float, row_count: int) -> str:
    range_ = _range_label(f.range)
    where = _where(f)
    past, noun = _verb(f.direction)
    where_part = f" {where.strip()}" if where else ""

    if f.kind == "biggest":
        if row_count == 0:
            return f"No {noun}s found{where_part} {range_}."
        count = f"1 {noun}" if row_count == 1 else f"{row_count} {noun}s"
        return f"Biggest {range_}: {money(total)}{where} — {count}."
    if f.kind == "list":
        if row_count == 0:
            return f"No {noun}s found{where_part} {range_}."
        return f"Last {min(f.limit or row_count, row_count)} {noun}s{where} {range_}."
    if row_count == 0:
        return f"You haven't {past} anything{where_part} {range_}."
    return f"You {past} {money(total)}{where} {range_}."


def _build_spoken(f: QueryFilters, total: float, row_count: int) -> str:
    range_ = _range_label(f.range)
    where = _where(f)
    past, noun = _verb(f.direction)

    if f.kind == "biggest":
        if row_count == 0:
            return f"You have no {noun}s{where} {range_}."
        return f"Your biggest {noun}{where} {range_} was {money(total)}."
    if f.kind == "list":
        return f"{row_count} {noun}s{where} {range_}. Want details?"
    if row_count == 0:
        return f"You haven't {past} anything{where} {range_}."
    return f"You {past} {money(total)}{where} {range_}."
