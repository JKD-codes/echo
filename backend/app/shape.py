"""Shared number and money formatting."""

from typing import Any


def to_number(value: Any) -> int | float:
    """Coerces a numeric value (which may arrive as a string) to a number."""
    n = float(value)
    return int(n) if n.is_integer() else n


def money(value: float) -> str:
    """Formats rupees with Indian digit grouping, e.g. 123456.5 -> "₹1,23,456.50"."""
    sign = "-" if value < 0 else ""
    whole, frac = f"{abs(value):.2f}".split(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups) + "," + tail
    return f"{sign}₹{whole}.{frac}"
