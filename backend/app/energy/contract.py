"""Normalized inverter telemetry contract — version 1.

Power sign convention (single convention for the whole energy module):

    grid_power_kw    > 0  import from grid      < 0  export to grid
    battery_power_kw > 0  charging              < 0  discharging
    pv_power_kw      >= 0  generation
    load_power_kw    >= 0  site consumption

Balance invariant (per sample):

    pv_power_kw + grid_power_kw == load_power_kw + battery_power_kw

All power values are kW, energies kWh. Timestamps are timezone-aware ISO-8601.
Energy totals are produced by trapezoidal integration, never by summing kW samples.
"""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field, field_validator

CONTRACT_VERSION = "inverter-telemetry-v1"

#: Tolerance used when validating the balance invariant (kW).
BALANCE_EPSILON_KW = 0.15


class TelemetrySource(str, Enum):
    SIMULATED = "SIMULATED"
    CAN = "CAN"
    RS485 = "RS485"
    BLE = "BLE"


class TelemetryQuality(str, Enum):
    VALID = "VALID"
    STALE = "STALE"
    INVALID = "INVALID"
    UNAVAILABLE = "UNAVAILABLE"


class OperatingMode(str, Enum):
    SELF_USE = "self_use"
    BACKUP = "backup"
    CHARGE = "charge"
    DISCHARGE = "discharge"
    IDLE = "idle"
    FAULT = "fault"


class AlarmSeverity(str, Enum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


class ConnectivityState(BaseModel):
    can: bool = False
    ble: bool = False
    rs485: bool = False
    gateway: bool = False


class InverterTelemetryV1(BaseModel):
    """One normalized inverter sample."""

    contract_version: Literal["inverter-telemetry-v1"] = CONTRACT_VERSION
    site_id: str
    device_id: str
    gateway_id: str | None = None

    vendor: str
    model: str
    serial: str

    source: TelemetrySource
    quality: TelemetryQuality

    measured_at: datetime
    received_at: datetime

    pv_power_kw: float = Field(ge=0)
    load_power_kw: float = Field(ge=0)
    battery_power_kw: float
    battery_soc_pct: float = Field(ge=0, le=100)
    grid_power_kw: float
    operating_mode: OperatingMode

    alarms: list[str] = Field(default_factory=list)
    connectivity: ConnectivityState = Field(default_factory=ConnectivityState)

    @field_validator("measured_at", "received_at")
    @classmethod
    def _aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("timestamps must be timezone-aware")
        return value

    def balance_error_kw(self) -> float:
        return (self.pv_power_kw + self.grid_power_kw) - (self.load_power_kw + self.battery_power_kw)

    def balanced(self, epsilon: float = BALANCE_EPSILON_KW) -> bool:
        return abs(self.balance_error_kw()) <= epsilon


class EnergyTotals(BaseModel):
    """Integrated energy over a period (kWh)."""

    production_kwh: float
    consumption_kwh: float
    grid_import_kwh: float
    grid_export_kwh: float
    battery_charge_kwh: float
    battery_discharge_kwh: float


class SeriesPoint(BaseModel):
    t: datetime
    pv_power_kw: float
    load_power_kw: float
    battery_power_kw: float
    battery_soc_pct: float
    grid_power_kw: float


class AnalyticsResponse(BaseModel):
    contract_version: str = CONTRACT_VERSION
    site_id: str
    period: Literal["day", "month", "year", "lifetime"]
    source: TelemetrySource
    simulated: bool
    site_timezone: str = "UTC"
    resolution: str
    totals: EnergyTotals
    series: list[SeriesPoint]


def integrate_kwh(points: list[tuple[datetime, float]]) -> float:
    """Trapezoidal integration of a kW series into kWh.

    ``points`` must be time-ordered. This is the only place energy is derived;
    summing kW samples would over-count whenever the interval is not one hour.
    """
    if len(points) < 2:
        return 0.0
    total = 0.0
    for (t0, p0), (t1, p1) in zip(points, points[1:]):
        hours = (t1 - t0).total_seconds() / 3600.0
        if hours <= 0:
            continue
        total += (p0 + p1) / 2.0 * hours
    return round(total, 3)
