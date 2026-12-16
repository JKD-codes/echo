from datetime import datetime, timezone

from app.queries import range_bounds
from app.rate_limit import take_token
from app.shape import money
from app.transaction_input import parse_amount

def test_parse_amount_rounds_half_up_to_whole_units():
    assert parse_amount(12.5) == 13
    assert parse_amount(150) == 150
    assert parse_amount(-1) is None
    assert parse_amount(float("inf")) is None
    assert parse_amount(0.2) is None
    assert parse_amount(1e15) is None


def test_rate_limiter_blocks_after_the_limit():
    for _ in range(3):
        assert take_token("k", 3, 60)
    assert not take_token("k", 3, 60)
    assert take_token("other", 3, 60)


def test_money_uses_indian_grouping():
    assert money(1200) == "₹1,200.00"
    assert money(123456.5) == "₹1,23,456.50"
    assert money(12345678) == "₹1,23,45,678.00"
    assert money(999) == "₹999.00"


def test_range_bounds_use_ist_days():
    # 20:00 UTC on Sun 30 Aug is already Mon 31 Aug in IST.
    now = datetime(2026, 8, 30, 20, 0, tzinfo=timezone.utc)
    start, end = range_bounds("today", now)
    assert start == datetime(2026, 8, 30, 18, 30, tzinfo=timezone.utc)
    assert end == datetime(2026, 8, 31, 18, 30, tzinfo=timezone.utc)
    week_start, _ = range_bounds("this_week", now)
    assert week_start == start  # Monday
    last_start, last_end = range_bounds("last_month", datetime(2026, 1, 10, tzinfo=timezone.utc))
    assert last_start == datetime(2025, 11, 30, 18, 30, tzinfo=timezone.utc)
    assert last_end == datetime(2025, 12, 31, 18, 30, tzinfo=timezone.utc)
    assert range_bounds("all", now) is None
