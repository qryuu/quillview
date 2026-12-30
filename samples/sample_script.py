"""Sample Python module for QuillView multi-language syntax highlighting."""

from dataclasses import dataclass
from typing import Iterable


@dataclass(frozen=True)
class SalesRecord:
    """Represents a single normalized transaction row."""

    transaction_id: str
    region: str
    amount_jpy: float
    verified: bool = True


def summarize_by_region(records: Iterable[SalesRecord]) -> dict[str, float]:
    """Aggregate verified transaction amounts per region."""
    totals: dict[str, float] = {}
    for record in records:
        if not record.verified:
            # Skip unverified draft entries
            continue
        current = totals.get(record.region, 0.0)
        totals[record.region] = round(current + record.amount_jpy, 2)
    return totals


def format_region_report(totals: dict[str, float], currency: str = "JPY") -> list[str]:
    """Format sorted region totals for human review."""
    lines: list[str] = []
    for region, amount in sorted(totals.items(), key=lambda pair: pair[1], reverse=True):
        lines.append(f"{region}: {amount:,.2f} {currency}")
    return lines


if __name__ == "__main__":
    sample_rows = [
        SalesRecord("TX-1001", "Tokyo", 125000.0),
        SalesRecord("TX-1002", "Osaka", 84500.5),
        SalesRecord("TX-1003", "Tokyo", 42000.0),
        SalesRecord("TX-1004", "Nagoya", 15000.0, verified=False),
    ]
    summary = summarize_by_region(sample_rows)
    for line in format_region_report(summary):
        print(line)
