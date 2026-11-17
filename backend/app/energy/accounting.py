"""Energy accounting — the only place a power sample becomes an energy breakdown.

The rules are documented in ``docs/m031e-insights/energy-accounting.md``.
Nothing here talks to the database or to a device; it is pure arithmetic over
``inverter-telemetry-v1`` samples so it can be unit-tested exactly.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Callable, Iterable

from .contract import InverterTelemetryV1

EPS = 1e-9

#: The six measured/allocated flows. Every kWh in the system is one of these.
FLOW_FIELDS: tuple[str, ...] = (
    "pv_to_load",
    "pv_to_batt",
    "pv_to_grid",
    "batt_to_load",
    "grid_to_load",
    "batt_from_grid",
)


@dataclass(frozen=True)
class Flows:
    """Instantaneous allocation of the four measured powers, in kW."""

    pv_to_load: float = 0.0
    pv_to_batt: float = 0.0
    pv_to_grid: float = 0.0
    batt_to_load: float = 0.0
    grid_to_load: float = 0.0
    batt_from_grid: float = 0.0

    def as_dict(self) -> dict[str, float]:
        return asdict(self)


def allocate(pv: float, grid: float, batt: float, load: float) -> Flows:
    """Split measured powers into physical energy paths.

    Guarantees (when the sample balances, |pv+grid-load-batt| <= 0.15 kW):
      pv_to_load + pv_to_batt + pv_to_grid                 == pv
      pv_to_load + batt_to_load + grid_to_load             == load
      grid_to_load + batt_from_grid                        == max(grid, 0)
      pv_to_batt + batt_from_grid                          == max(batt, 0)
    """
    pv = max(0.0, pv)
    load = max(0.0, load)
    charge = max(0.0, batt)
    discharge = max(0.0, -batt)
    importing = max(0.0, grid)

    pv_to_load = min(pv, load)
    pv_to_batt = min(charge, max(0.0, pv - pv_to_load))
    pv_to_grid = max(0.0, pv - pv_to_load - pv_to_batt)

    batt_from_grid = max(0.0, charge - pv_to_batt)

    grid_to_load = min(importing, max(0.0, load - pv_to_load))
    batt_to_load = discharge

    # If the battery is discharging more than the remaining load (export while
    # discharging), the surplus is exported, not consumed on site.
    surplus_after_load = pv_to_load + grid_to_load + batt_to_load - load
    if surplus_after_load > EPS:
        batt_to_load = max(0.0, batt_to_load - surplus_after_load)

    return Flows(
        pv_to_load=round(pv_to_load, 6),
        pv_to_batt=round(pv_to_batt, 6),
        pv_to_grid=round(pv_to_grid, 6),
        batt_to_load=round(batt_to_load, 6),
        grid_to_load=round(grid_to_load, 6),
        batt_from_grid=round(batt_from_grid, 6),
    )


def flows_of(sample: InverterTelemetryV1) -> Flows:
    return allocate(
        sample.pv_power_kw,
        sample.grid_power_kw,
        sample.battery_power_kw,
        sample.load_power_kw,
    )


BucketKey = Callable[[datetime], object]
BucketStart = Callable[[datetime], datetime]


def integrate(
    samples: Iterable[tuple[datetime, Flows]],
    bucket_key: BucketKey | None = None,
    bucket_start: BucketStart | None = None,
) -> dict[object, dict[str, float]]:
    """Trapezoidal integration of allocated flows into kWh.

    With ``bucket_key=None`` the result has a single key ``None``. Otherwise each
    interval that crosses a bucket boundary is split exactly at that boundary, so
    ``sum(buckets) == total`` holds to rounding.
    """
    points = list(samples)
    out: dict[object, dict[str, float]] = {}

    def add(key: object, values: dict[str, float]) -> None:
        slot = out.setdefault(key, {field: 0.0 for field in FLOW_FIELDS})
        for field, value in values.items():
            slot[field] += value

    def trapezoid(a: dict[str, float], b: dict[str, float], hours: float) -> dict[str, float]:
        return {field: (a[field] + b[field]) / 2.0 * hours for field in FLOW_FIELDS}

    for (t0, f0), (t1, f1) in zip(points, points[1:]):
        hours = (t1 - t0).total_seconds() / 3600.0
        if hours <= 0:
            continue
        a, b = f0.as_dict(), f1.as_dict()

        if bucket_key is None or bucket_start is None:
            add(None, trapezoid(a, b, hours))
            continue

        if bucket_key(t0) == bucket_key(t1):
            add(bucket_key(t0), trapezoid(a, b, hours))
            continue

        boundary = bucket_start(t1)                 # start of the bucket containing t1
        left_h = (boundary - t0).total_seconds() / 3600.0
        right_h = (t1 - boundary).total_seconds() / 3600.0
        if left_h <= 0 or right_h <= 0:
            add(bucket_key(t0), trapezoid(a, b, hours))
            continue
        w = left_h / hours
        mid = {field: a[field] + (b[field] - a[field]) * w for field in FLOW_FIELDS}
        add(bucket_key(t0), trapezoid(a, mid, left_h))
        add(bucket_key(t1), trapezoid(mid, b, right_h))

    return out
