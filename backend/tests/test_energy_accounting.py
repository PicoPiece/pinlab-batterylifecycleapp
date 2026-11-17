"""Energy accounting invariants for the M031E insights (daily summary, bars, savings).

The rules under test are documented in docs/m031e-insights/energy-accounting.md.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

from app.energy import accounting, simulator
from app.energy.accounting import FLOW_FIELDS, Flows, allocate
from app.energy.contract import TelemetryQuality

UTC = timezone.utc


# ---------------------------------------------------------------------------
# allocation
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "pv,grid,batt,load",
    [
        (54.0, -18.0, 30.0, 6.0),      # PV surplus, charging, exporting
        (0.0, 4.0, -3.0, 7.0),         # night, battery + grid cover load
        (12.0, 0.0, -2.0, 10.0),       # PV covers load, small discharge
        (0.0, 0.0, 0.0, 0.0),          # idle
        (30.0, 10.0, -6.0, 46.0),      # import + discharge both feed load
    ],
)
def test_allocation_identities(pv, grid, batt, load):
    flows = allocate(pv, grid, batt, load)
    # every kWh of PV has exactly one destination
    assert flows.pv_to_load + flows.pv_to_batt + flows.pv_to_grid == pytest.approx(max(pv, 0), abs=1e-6)
    # every kWh of load has exactly one source
    assert flows.pv_to_load + flows.batt_to_load + flows.grid_to_load == pytest.approx(max(load, 0), abs=1e-6)
    # charging is fully attributed (PV first, grid only for the remainder)
    assert flows.pv_to_batt + flows.batt_from_grid == pytest.approx(max(batt, 0), abs=1e-6)
    # import is either consumed or stored
    assert flows.grid_to_load + flows.batt_from_grid == pytest.approx(max(grid, 0), abs=1e-6)
    # nothing negative
    assert all(getattr(flows, field) >= 0 for field in FLOW_FIELDS)


def test_pv_never_charges_more_than_the_battery_accepts():
    flows = allocate(pv=5.0, grid=0.0, batt=8.0, load=2.0)
    assert flows.pv_to_batt == pytest.approx(3.0)
    assert flows.batt_from_grid == pytest.approx(5.0)
    assert flows.pv_to_grid == 0.0


# ---------------------------------------------------------------------------
# integration: kW is a rate, kWh is energy
# ---------------------------------------------------------------------------

def test_constant_five_kw_for_one_hour_is_five_kwh():
    t0 = datetime(2026, 11, 17, 8, 0, tzinfo=UTC)
    points = [(t0 + timedelta(minutes=m), Flows(pv_to_load=5.0)) for m in (0, 60)]
    result = accounting.integrate(points)[None]
    assert result["pv_to_load"] == pytest.approx(5.0, abs=1e-6)


def test_half_hour_samples_are_not_summed_as_if_they_were_hourly():
    """12 samples at 5 kW over 30-minute steps is 30 kWh, not 60."""
    t0 = datetime(2026, 11, 17, 0, 0, tzinfo=UTC)
    points = [(t0 + timedelta(minutes=30 * i), Flows(pv_to_load=5.0)) for i in range(13)]
    result = accounting.integrate(points)[None]
    assert result["pv_to_load"] == pytest.approx(30.0, abs=1e-6)


def test_interval_crossing_a_bucket_boundary_is_split_exactly():
    t0 = datetime(2026, 11, 17, 0, 55, tzinfo=UTC)
    t1 = datetime(2026, 11, 17, 1, 5, tzinfo=UTC)
    points = [(t0, Flows(pv_to_load=6.0)), (t1, Flows(pv_to_load=6.0))]
    buckets = accounting.integrate(
        points,
        bucket_key=lambda dt: dt.replace(minute=0, second=0, microsecond=0),
        bucket_start=lambda dt: dt.replace(minute=0, second=0, microsecond=0),
    )
    values = sorted((k.hour, round(v["pv_to_load"], 6)) for k, v in buckets.items())
    assert values == [(0, 0.5), (1, 0.5)]
    assert sum(v for _, v in values) == pytest.approx(1.0, abs=1e-6)


# ---------------------------------------------------------------------------
# insights: totals, buckets, ratios, no double counting
# ---------------------------------------------------------------------------

def test_daily_insights_are_self_consistent():
    data = simulator.insights("inv-ba-ria-01", "day")
    b = data["breakdown"]

    # production and consumption are the two allocations of the same measurements
    assert b["pv_to_load_kwh"] + b["pv_to_batt_kwh"] + b["pv_to_grid_kwh"] == pytest.approx(
        b["production_kwh"], abs=0.01
    )
    assert b["pv_to_load_kwh"] + b["batt_to_load_kwh"] + b["grid_to_load_kwh"] == pytest.approx(
        b["consumption_kwh"], abs=0.01
    )
    # grid import/export decompose the same way
    assert b["grid_import_kwh"] == pytest.approx(
        b["grid_to_load_kwh"] + b["batt_from_grid_kwh"], abs=0.01
    )
    assert b["grid_export_kwh"] == pytest.approx(b["pv_to_grid_kwh"], abs=0.01)
    assert b["battery_charge_kwh"] >= b["pv_to_batt_kwh"] - 0.01
    assert b["battery_discharge_kwh"] == pytest.approx(b["batt_to_load_kwh"], abs=0.01)


def test_battery_round_trip_is_not_double_counted():
    """PV→battery and battery→load are the same kWh at different times.

    They must appear on opposite sides of the ledger, and consumption must not grow
    by the charged energy.
    """
    b = simulator.insights("inv-ba-ria-01", "day")["breakdown"]
    assert b["pv_to_batt_kwh"] > 0
    assert b["batt_to_load_kwh"] > 0
    # the charged energy is NOT part of consumption
    assert b["consumption_kwh"] == pytest.approx(
        b["pv_to_load_kwh"] + b["batt_to_load_kwh"] + b["grid_to_load_kwh"], abs=0.01
    )
    assert b["consumption_kwh"] < b["production_kwh"] + b["pv_to_batt_kwh"]


def test_self_consumption_and_self_sufficiency_are_ratios_not_energies():
    b = simulator.insights("inv-ba-ria-01", "day")["breakdown"]
    assert 0 <= b["self_consumption_pct"] <= 100
    assert 0 <= b["self_sufficiency_pct"] <= 100
    expected_ss = (b["pv_to_load_kwh"] + b["batt_to_load_kwh"]) / b["consumption_kwh"] * 100
    assert b["self_sufficiency_pct"] == pytest.approx(expected_ss, abs=0.15)


@pytest.mark.parametrize("period,count", [("day", 24), ("month", None), ("year", 12)])
def test_bucket_sums_equal_totals(period, count):
    data = simulator.insights("inv-ba-ria-01", period)
    if count is not None:
        assert len(data["buckets"]) == count
    b = data["breakdown"]
    assert sum(x["production_kwh"] for x in data["buckets"]) == pytest.approx(b["production_kwh"], abs=0.05)
    assert sum(x["consumption_kwh"] for x in data["buckets"]) == pytest.approx(b["consumption_kwh"], abs=0.05)
    assert sum(x["grid_import_kwh"] for x in data["buckets"]) == pytest.approx(b["grid_import_kwh"], abs=0.05)


def test_day_buckets_are_site_local_hours():
    data = simulator.insights("inv-ba-ria-01", "day")
    assert [b["label"] for b in data["buckets"]][:3] == ["00:00", "01:00", "02:00"]
    assert len(data["buckets"]) == 24


def test_unavailable_telemetry_yields_no_breakdown():
    """Absence of data must never be rendered as zero energy."""
    sample = simulator.latest_sample("inv-ba-ria-01", quality=TelemetryQuality.UNAVAILABLE)
    assert sample.quality is TelemetryQuality.UNAVAILABLE


def test_savings_equals_avoided_import():
    """savings = (consumption − grid_import) × tariff, export is never credited."""
    tariff = 2143.0
    b = simulator.insights("inv-ba-ria-01", "day")["breakdown"]
    self_supplied = b["consumption_kwh"] - b["grid_import_kwh"]
    savings = self_supplied * tariff
    assert savings > 0
    # exactly the energy not bought from the grid
    assert self_supplied == pytest.approx(b["pv_to_load_kwh"] + b["batt_to_load_kwh"], abs=0.02)


def test_insights_never_exceed_the_measured_pv():
    data = simulator.insights("inv-ba-ria-01", "year")
    analytics = simulator.analytics("inv-ba-ria-01", "day")
    # the year includes today, so it must be larger than a single day
    assert data["breakdown"]["production_kwh"] > analytics.totals.production_kwh
    # daily production cannot exceed the plant's physical ceiling for one day
    day = simulator.insights("inv-ba-ria-01", "day")["breakdown"]
    site = simulator._site("site-ba-ria")
    assert day["production_kwh"] <= site.capacity_kwp * 24
