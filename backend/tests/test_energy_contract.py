"""Energy contract, integration and simulator invariants (M031)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.energy import simulator
from app.energy.contract import (
    CONTRACT_VERSION,
    TelemetryQuality,
    TelemetrySource,
    integrate_kwh,
)


def test_sign_convention_and_balance():
    sample = simulator.latest_sample("inv-cergy-01")
    assert sample.contract_version == CONTRACT_VERSION
    assert sample.balanced(), f"balance error {sample.balance_error_kw():.4f} kW"
    # invariant: pv + grid == load + battery
    assert abs((sample.pv_power_kw + sample.grid_power_kw)
               - (sample.load_power_kw + sample.battery_power_kw)) <= 0.15


def test_source_is_simulated_and_labelled():
    sample = simulator.latest_sample("inv-cergy-01")
    assert sample.source is TelemetrySource.SIMULATED
    resp = simulator.analytics("inv-cergy-01", "day")
    assert resp.simulated is True
    assert resp.source is TelemetrySource.SIMULATED


def test_balancing_points():
    """Every sampled instant of a day must satisfy the balance invariant."""
    now = datetime(2026, 11, 17, 12, 0, tzinfo=timezone.utc)
    fine = simulator._fine_samples("inv-cergy-01", "day", now)
    assert fine
    for _, s in fine:
        assert s.balanced(), f"{s.measured_at} unbalanced by {s.balance_error_kw():.3f}"
        assert s.pv_power_kw >= 0 and s.load_power_kw >= 0
        assert 0 <= s.battery_soc_pct <= 100


def test_integration_is_trapezoidal_not_sum():
    t0 = datetime(2026, 1, 1, tzinfo=timezone.utc)
    # 1 kW over 2 hours = 2 kWh
    pts = [(t0, 1.0), (t0 + timedelta(hours=1), 1.0), (t0 + timedelta(hours=2), 1.0)]
    assert integrate_kwh(pts) == pytest.approx(2.0)
    # summing samples would give 3.0 — proves the difference
    assert sum(v for _, v in pts) == 3.0
    # 0.5 kW over 30 min = 0.25 kWh
    assert integrate_kwh([(t0, 0.5), (t0 + timedelta(minutes=30), 0.5)]) == pytest.approx(0.25)


def test_periods_have_expected_resolution_and_points():
    now = datetime(2026, 11, 17, 12, 0, tzinfo=timezone.utc)
    expectations = {"day": ("5m", 280, 300), "month": ("1h", 700, 740),
                    "year": ("1d", 360, 370), "lifetime": ("1w", 150, 170)}
    for period, (res, lo, hi) in expectations.items():
        r = simulator.analytics("inv-cergy-01", period, now=now)
        assert r.resolution == res
        assert lo <= len(r.series) <= hi, f"{period}: {len(r.series)} points"


def test_energy_totals_are_positive_and_consistent():
    r = simulator.analytics("inv-cergy-01", "day")
    t = r.totals
    assert t.production_kwh > 0
    assert t.consumption_kwh > 0
    assert t.grid_import_kwh >= 0 and t.grid_export_kwh >= 0
    assert t.battery_charge_kwh >= 0 and t.battery_discharge_kwh >= 0


def test_simulator_is_deterministic():
    now = datetime(2026, 11, 17, 9, 30, tzinfo=timezone.utc)
    a = simulator.sample_at(simulator._inverter("inv-cergy-01"),
                            simulator._site("site-cergy"), now)
    b = simulator.sample_at(simulator._inverter("inv-cergy-01"),
                            simulator._site("site-cergy"), now)
    assert a.model_dump() == b.model_dump()


def test_stale_quality_carries_alarm_and_no_gateway():
    s = simulator.latest_sample("inv-cergy-01", quality=TelemetryQuality.STALE)
    assert s.quality is TelemetryQuality.STALE
    assert "INVERTER_COMM_TIMEOUT" in s.alarms
    assert s.connectivity.gateway is False


def test_unknown_device_and_site_raise():
    with pytest.raises(KeyError):
        simulator._inverter("does-not-exist")
    with pytest.raises(KeyError):
        simulator._site("does-not-exist")
