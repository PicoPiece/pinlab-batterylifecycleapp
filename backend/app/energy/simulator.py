"""Deterministic inverter simulator behind the real telemetry contract.

Nothing here writes to the database. The simulator is the development/demo adapter;
a future CAN/RS485/BLE adapter must produce the same ``InverterTelemetryV1`` shape
and flip ``source`` to CAN / RS485 / BLE.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from zoneinfo import ZoneInfo

from . import accounting
from .contract import (
    CONTRACT_VERSION,
    AnalyticsResponse,
    ConnectivityState,
    EnergyTotals,
    InverterTelemetryV1,
    OperatingMode,
    SeriesPoint,
    TelemetryQuality,
    TelemetrySource,
    integrate_kwh,
)

GATEWAY_ID = "GW-000001"


@dataclass(frozen=True)
class Site:
    id: str
    name: str
    location: str
    timezone: str
    capacity_kwp: float
    battery_kwh: float = 10.0


@dataclass(frozen=True)
class Inverter:
    id: str
    site_id: str
    display_name: str
    vendor: str
    model: str
    serial: str
    rated_kw: float


SITES: tuple[Site, ...] = (
    # Default demo site (owner request): 60 kWp PV, 80 kW inverter, 220 kWh BESS.
    Site("site-ba-ria", "Bà Rịa Pilot", "Bà Rịa — Vũng Tàu, Vietnam", "Asia/Ho_Chi_Minh", 60.0, 220.0),
    Site("site-cergy", "Cergy Energy", "Cergy, France", "Europe/Paris", 6.0, 10.0),
    Site("site-hanoi", "PinLab Hanoi Lab", "Hanoi, Vietnam", "Asia/Ho_Chi_Minh", 3.2, 10.0),
)

INVERTERS: tuple[Inverter, ...] = (
    Inverter(
        id="inv-ba-ria-01",
        site_id="site-ba-ria",
        display_name="Bà Rịa Inverter",
        vendor="Deye",
        model="SUN-80K-G",
        serial="SIM-DEYE-80K-0001",
        rated_kw=80.0,
    ),
    Inverter(
        id="inv-cergy-01",
        site_id="site-cergy",
        display_name="Cergy Inverter",
        vendor="Deye",
        model="SUN-5K-SG03LP1-EU",
        serial="SIM-DEYE-0001",
        rated_kw=5.0,
    ),
    Inverter(
        id="inv-hanoi-01",
        site_id="site-hanoi",
        display_name="Hanoi Lab Inverter",
        vendor="Solis",
        model="S6-GR1P3K",
        serial="SIM-SOLIS-0001",
        rated_kw=3.0,
    ),
)

#: Fine sampling step used for energy integration (accurate daily cycles).
FINE_STEP: dict[str, timedelta] = {
    "day": timedelta(minutes=5),
    "month": timedelta(minutes=30),
    "year": timedelta(hours=3),
    "lifetime": timedelta(hours=3),
}

#: Display step of the returned series (bucket size).
DISPLAY_STEP: dict[str, tuple[str, timedelta]] = {
    "day": ("5m", timedelta(minutes=5)),
    "month": ("1h", timedelta(hours=1)),
    "year": ("1d", timedelta(days=1)),
    "lifetime": ("1w", timedelta(days=7)),
}

PERIOD_SPAN: dict[str, timedelta] = {
    "day": timedelta(days=1),
    "month": timedelta(days=30),
    "year": timedelta(days=365),
    "lifetime": timedelta(days=365 * 3),
}


def _site(site_id: str) -> Site:
    for site in SITES:
        if site.id == site_id:
            return site
    raise KeyError(site_id)


def _inverter(device_id: str) -> Inverter:
    for inv in INVERTERS:
        if inv.id == device_id:
            return inv
    raise KeyError(device_id)


def _solar_shape(hour: float) -> float:
    """Normalized PV production curve, zero outside daylight."""
    if hour <= 6 or hour >= 20:
        return 0.0
    return max(0.0, math.sin(math.pi * (hour - 6) / 14.0)) ** 1.4


def _load_shape(hour: float) -> float:
    """Two-peak household/office load shape (0.15 … 1.0)."""
    morning = math.exp(-((hour - 7.5) ** 2) / 4.0)
    evening = math.exp(-((hour - 19.0) ** 2) / 6.0)
    base = 0.18 + 0.10 * math.sin(hour / 24.0 * 2 * math.pi)
    return min(1.0, base + 0.55 * morning + 0.7 * evening)


def sample_at(inverter: Inverter, site: Site, when: datetime, *, quality: TelemetryQuality = TelemetryQuality.VALID) -> InverterTelemetryV1:
    """Deterministic sample for a given instant (same input → same output)."""
    # The daily solar/load curves follow the *site* local time, not UTC.
    local = when.astimezone(ZoneInfo(site.timezone))
    hour = local.hour + local.minute / 60.0
    rng = random.Random(f"{inverter.id}:{when.strftime('%Y%m%d%H%M')}")

    pv = round(site.capacity_kwp * _solar_shape(hour) * (0.82 + 0.16 * rng.random()), 3)
    # Load scales with the site's PV size (industrial site ~ 35 % of peak PV).
    load_scale = max(0.6, site.capacity_kwp * 0.35)
    load = round((0.04 * load_scale + 0.96 * load_scale * _load_shape(hour)) * (0.85 + 0.25 * rng.random()), 3)

    # Plant limits: inverter AC rating and a 0.5C battery.
    pv = min(pv, inverter.rated_kw)
    batt_cap = min(inverter.rated_kw, site.battery_kwh * 0.5)

    soc_base = 45 + 35 * _solar_shape(hour) + 5 * math.sin(hour / 24.0 * 2 * math.pi)
    soc_preview = min(98.0, max(12.0, soc_base))
    # Charge headroom shrinks as the pack fills; discharge needs usable energy.
    charge_room = min(1.0, max(0.1, (95.0 - soc_preview) / 30.0))
    discharge_room = min(1.0, max(0.1, (soc_preview - 10.0) / 25.0))

    # Battery absorbs part of the surplus PV, the rest is exported.
    surplus = pv - load
    if surplus >= 0:
        charge = min(surplus * 0.6, batt_cap * charge_room)
        battery = round(charge, 3)
        export = max(0.0, surplus - charge)
        grid = round(-export, 3)                   # negative = export
    else:
        deficit = -surplus
        discharge = -min(deficit * 0.9, batt_cap * discharge_room)
        battery = round(discharge, 3)
        grid = round(deficit + discharge, 3)       # import what the battery cannot cover

    soc_base = 45 + 35 * _solar_shape(hour) + 5 * math.sin(hour / 24.0 * 2 * math.pi)
    soc = round(min(98.0, max(12.0, soc_base + 3 * (rng.random() - 0.5))), 1)

    if pv > load + 0.2:
        mode = OperatingMode.CHARGE if battery > 0.1 else OperatingMode.SELF_USE
    elif load > pv + 0.2:
        mode = OperatingMode.DISCHARGE if battery < -0.1 else OperatingMode.SELF_USE
    else:
        mode = OperatingMode.IDLE

    received = when + timedelta(seconds=4)
    stale = quality is TelemetryQuality.STALE
    return InverterTelemetryV1(
        contract_version=CONTRACT_VERSION,
        site_id=site.id,
        device_id=inverter.id,
        gateway_id=GATEWAY_ID,
        vendor=inverter.vendor,
        model=inverter.model,
        serial=inverter.serial,
        source=TelemetrySource.SIMULATED,
        quality=quality,
        measured_at=when,
        received_at=received,
        pv_power_kw=round(pv, 3),
        load_power_kw=round(load, 3),
        battery_power_kw=round(battery, 3),
        battery_soc_pct=soc,
        grid_power_kw=round(grid, 3),
        operating_mode=mode,
        alarms=[] if not stale else ["INVERTER_COMM_TIMEOUT"],
        connectivity=ConnectivityState(
            can=False, ble=False, rs485=False, gateway=not stale
        ),
    )


def latest_sample(device_id: str, *, now: datetime | None = None, quality: TelemetryQuality = TelemetryQuality.VALID) -> InverterTelemetryV1:
    inv = _inverter(device_id)
    when = (now or datetime.now(timezone.utc)).replace(second=0, microsecond=0)
    return sample_at(inv, _site(inv.site_id), when, quality=quality)


def _fine_samples(device_id: str, period: str, now: datetime) -> list[tuple[datetime, InverterTelemetryV1]]:
    """Samples used for energy integration — fine enough to cover the day cycle."""
    inv = _inverter(device_id)
    site = _site(inv.site_id)
    step = FINE_STEP[period]
    span = PERIOD_SPAN[period]
    start = (now - span).replace(second=0, microsecond=0)
    points: list[tuple[datetime, InverterTelemetryV1]] = []
    t = start
    while t <= now:
        points.append((t, sample_at(inv, site, t)))
        t += step
    return points


def _series(device_id: str, period: str, now: datetime) -> tuple[list[tuple[datetime, InverterTelemetryV1]], str]:
    """Down-sample fine samples to the display bucket, keeping totals accurate."""
    fine = _fine_samples(device_id, period, now)
    resolution, step = DISPLAY_STEP[period]
    stride = max(1, int(step.total_seconds() // FINE_STEP[period].total_seconds()))
    display = fine[::stride]
    if fine and display and display[-1][0] != fine[-1][0]:
        display.append(fine[-1])
    return display, resolution


@lru_cache(maxsize=64)
def _analytics_cached(device_id: str, period: str, now: datetime) -> AnalyticsResponse:
    return _analytics_uncached(device_id, period, now)


def analytics(device_id: str, period: str, *, now: datetime | None = None) -> AnalyticsResponse:
    now = (now or datetime.now(timezone.utc)).replace(second=0, microsecond=0)
    bucket = now.replace(minute=now.minute - now.minute % 5)
    return _analytics_cached(device_id, period, bucket)


def _analytics_uncached(device_id: str, period: str, now: datetime) -> AnalyticsResponse:
    display, resolution = _series(device_id, period, now)
    fine = _fine_samples(device_id, period, now)

    pv = [(t, s.pv_power_kw) for t, s in fine]
    load = [(t, s.load_power_kw) for t, s in fine]
    grid = [(t, s.grid_power_kw) for t, s in fine]
    batt = [(t, s.battery_power_kw) for t, s in fine]

    totals = EnergyTotals(
        production_kwh=integrate_kwh(pv),
        consumption_kwh=integrate_kwh(load),
        grid_import_kwh=integrate_kwh([(t, max(0.0, v)) for t, v in grid]),
        grid_export_kwh=integrate_kwh([(t, max(0.0, -v)) for t, v in grid]),
        battery_charge_kwh=integrate_kwh([(t, max(0.0, v)) for t, v in batt]),
        battery_discharge_kwh=integrate_kwh([(t, max(0.0, -v)) for t, v in batt]),
    )

    return AnalyticsResponse(
        site_id=_inverter(device_id).site_id,
        period=period,
        source=TelemetrySource.SIMULATED,
        simulated=True,
        site_timezone=_inverter(device_id).site_id and _site(_inverter(device_id).site_id).timezone or "UTC",
        resolution=resolution,
        totals=totals,
        series=[
            SeriesPoint(
                t=t,
                pv_power_kw=s.pv_power_kw,
                load_power_kw=s.load_power_kw,
                battery_power_kw=s.battery_power_kw,
                battery_soc_pct=s.battery_soc_pct,
                grid_power_kw=s.grid_power_kw,
            )
            for t, s in display
        ],
    )


def today_totals(device_id: str, *, now: datetime | None = None) -> EnergyTotals:
    return analytics(device_id, "day", now=now).totals


def events(device_id: str, *, now: datetime | None = None) -> list[dict]:
    """Fixture events — clearly simulated, never mixed with real alarm history."""
    now = (now or datetime.now(timezone.utc)).replace(microsecond=0)
    return [
        {
            "id": "evt-001",
            "device_id": device_id,
            "kind": "gateway",
            "severity": "info",
            "source": "SIMULATED",
            "title": "Gateway reconnect",
            "detail": "Gateway link re-established after 5 s drop (simulated)",
            "at": (now - timedelta(minutes=42)).isoformat(),
        },
        {
            "id": "evt-002",
            "device_id": device_id,
            "kind": "alarm",
            "severity": "warning",
            "source": "SIMULATED",
            "title": "Grid voltage high",
            "detail": "Grid voltage above 253 V for 90 s (simulated)",
            "at": (now - timedelta(hours=3, minutes=12)).isoformat(),
        },
        {
            "id": "evt-003",
            "device_id": device_id,
            "kind": "configuration",
            "severity": "info",
            "source": "SIMULATED",
            "title": "Dry-run completed",
            "detail": "Configuration preview for grid code — no write performed",
            "at": (now - timedelta(hours=6)).isoformat(),
        },
        {
            "id": "evt-004",
            "device_id": device_id,
            "kind": "fault",
            "severity": "critical",
            "source": "SIMULATED",
            "title": "Battery over-temperature (cleared)",
            "detail": "Simulated fault, cleared after 4 minutes",
            "at": (now - timedelta(days=1, hours=2)).isoformat(),
        },
    ]


# ---------------------------------------------------------------------------
# Energy insights (M031E) — allocation + bucketed energy, see
# docs/m031e-insights/energy-accounting.md. Same fine samples as the analytics
# endpoint, so the summary panel and the chart can never disagree.
# ---------------------------------------------------------------------------

INSIGHT_PERIODS = ("day", "month", "year")


def _bucket_helpers(site: Site, period: str):
    tz = ZoneInfo(site.timezone)
    if period == "day":
        def key(dt: datetime) -> str:
            local = dt.astimezone(tz)
            return local.strftime("%Y-%m-%dT%H")
        def start(dt: datetime) -> datetime:
            local = dt.astimezone(tz)
            return local.replace(minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        def label(dt: datetime) -> str:
            return dt.astimezone(tz).strftime("%H:%M")
        def step(dt: datetime) -> datetime:
            return dt + timedelta(hours=1)
    elif period == "month":
        def key(dt: datetime) -> str:
            return dt.astimezone(tz).strftime("%Y-%m-%d")
        def start(dt: datetime) -> datetime:
            local = dt.astimezone(tz)
            return local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        def label(dt: datetime) -> str:
            return dt.astimezone(tz).strftime("%d/%m")
        def step(dt: datetime) -> datetime:
            return (dt.astimezone(tz) + timedelta(days=1)).astimezone(timezone.utc)
    else:
        def key(dt: datetime) -> str:
            return dt.astimezone(tz).strftime("%Y-%m")
        def start(dt: datetime) -> datetime:
            local = dt.astimezone(tz)
            return local.replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        def label(dt: datetime) -> str:
            return dt.astimezone(tz).strftime("%m/%Y")
        def step(dt: datetime) -> datetime:
            local = dt.astimezone(tz)
            year, month = local.year, local.month + 1
            if month > 12:
                year, month = year + 1, 1
            return local.replace(year=year, month=month, day=1).astimezone(timezone.utc)
    return key, start, label, step


def _breakdown_from_kwh(kwh: dict[str, float]) -> dict:
    production = kwh["pv_to_load"] + kwh["pv_to_batt"] + kwh["pv_to_grid"]
    consumption = kwh["pv_to_load"] + kwh["batt_to_load"] + kwh["grid_to_load"]
    grid_import = kwh["grid_to_load"] + kwh["batt_from_grid"]
    self_consumed_pv = kwh["pv_to_load"] + kwh["pv_to_batt"]
    self_supplied = kwh["pv_to_load"] + kwh["batt_to_load"]
    return {
        "production_kwh": round(production, 3),
        "consumption_kwh": round(consumption, 3),
        "pv_to_load_kwh": round(kwh["pv_to_load"], 3),
        "pv_to_batt_kwh": round(kwh["pv_to_batt"], 3),
        "pv_to_grid_kwh": round(kwh["pv_to_grid"], 3),
        "batt_to_load_kwh": round(kwh["batt_to_load"], 3),
        "grid_to_load_kwh": round(kwh["grid_to_load"], 3),
        "batt_from_grid_kwh": round(kwh["batt_from_grid"], 3),
        "grid_import_kwh": round(grid_import, 3),
        "grid_export_kwh": round(kwh["pv_to_grid"], 3),
        "battery_charge_kwh": round(kwh["pv_to_batt"] + kwh["batt_from_grid"], 3),
        "battery_discharge_kwh": round(kwh["batt_to_load"], 3),
        "self_consumption_pct": (
            round(100.0 * self_consumed_pv / production, 1) if production > 0.01 else None
        ),
        "self_sufficiency_pct": (
            round(100.0 * self_supplied / consumption, 1) if consumption > 0.01 else None
        ),
    }


def _period_start(site: Site, period: str, now: datetime) -> datetime:
    """Calendar-aligned start (site-local): today 00:00, the 1st, or Jan 1."""
    tz = ZoneInfo(site.timezone)
    local = now.astimezone(tz)
    if period == "day":
        start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == "month":
        start = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    else:
        start = local.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
    return start


def _samples_between(inv: Inverter, site: Site, period: str, start: datetime, now: datetime):
    step = FINE_STEP[period]
    points: list[tuple[datetime, InverterTelemetryV1]] = []
    cursor = start.astimezone(timezone.utc)
    end = now.astimezone(timezone.utc)
    while cursor <= end:
        points.append((cursor, sample_at(inv, site, cursor)))
        cursor += step
    if points and points[-1][0] < end:
        points.append((end, sample_at(inv, site, end)))
    return points


def _calendar_buckets(site: Site, period: str, period_start: datetime) -> list[datetime]:
    """Full bucket axis: 24 hours, every day of the month, or 12 months."""
    _, start, _, step = _bucket_helpers(site, period)
    buckets: list[datetime] = []
    cursor = start(period_start)
    count = 24 if period == "day" else 12
    if period == "month":
        tz = ZoneInfo(site.timezone)
        local = period_start.astimezone(tz)
        next_month = local.replace(year=local.year + (local.month // 12), month=(local.month % 12) + 1, day=1)
        days = (next_month.date() - local.replace(day=1).date()).days
        count = days
    for _ in range(count):
        buckets.append(cursor)
        cursor = start(step(cursor))
    return buckets


def insights(device_id: str, period: str, *, now: datetime | None = None):
    """Allocated calendar-period energy plus bucketed series.

    ``day`` is *today* in the site's timezone (not a rolling 24 h), ``month`` is the
    current calendar month and ``year`` the current calendar year, so the labels and
    the bars always agree with what the header says.
    """
    if period not in INSIGHT_PERIODS:
        raise ValueError(f"period must be one of {INSIGHT_PERIODS}")
    now = (now or datetime.now(timezone.utc)).replace(second=0, microsecond=0)
    inv = _inverter(device_id)
    site = _site(inv.site_id)

    period_start = _period_start(site, period, now)
    fine = _samples_between(inv, site, period, period_start, now)
    flows = [(t, accounting.flows_of(sample)) for t, sample in fine]
    key, start, label, step = _bucket_helpers(site, period)

    per_bucket = accounting.integrate(flows, bucket_key=key, bucket_start=start)
    totals = accounting.integrate(flows)[None]
    breakdown = _breakdown_from_kwh(totals)

    buckets: list[dict] = []
    for bucket_start in _calendar_buckets(site, period, period_start):
        k = key(bucket_start)
        kwh = per_bucket.get(k)
        buckets.append(
            {
                "key": k,
                "label": label(bucket_start),
                "start": bucket_start.astimezone(timezone.utc),
                "production_kwh": round(
                    (kwh["pv_to_load"] + kwh["pv_to_batt"] + kwh["pv_to_grid"]), 3
                ) if kwh else 0.0,
                "consumption_kwh": round(
                    (kwh["pv_to_load"] + kwh["batt_to_load"] + kwh["grid_to_load"]), 3
                ) if kwh else 0.0,
                "grid_import_kwh": round(
                    (kwh["grid_to_load"] + kwh["batt_from_grid"]), 3
                ) if kwh else 0.0,
                "grid_export_kwh": round(kwh["pv_to_grid"], 3) if kwh else 0.0,
                "battery_charge_kwh": round(
                    (kwh["pv_to_batt"] + kwh["batt_from_grid"]), 3
                ) if kwh else 0.0,
                "battery_discharge_kwh": round(kwh["batt_to_load"], 3) if kwh else 0.0,
            }
        )

    return {
        "site_id": site.id,
        "device_id": inv.id,
        "site_timezone": site.timezone,
        "period": period,
        "breakdown": breakdown,
        "buckets": buckets,
        "flows": totals,
    }
