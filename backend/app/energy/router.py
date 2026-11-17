"""Energy / inverter API — read-only normalized façade over simulated data.

Every response is explicitly marked ``simulated: true`` and ``source: SIMULATED``.
The endpoints never write to the database and never send BLE/MQTT configuration
commands; the configuration endpoint is a dry-run preview only.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..authorization import AccessContext, get_access_context
from ..config import settings
from ..database import get_db
from ..models import Battery, Gateway
from . import simulator
from .contract import (
    CONTRACT_VERSION,
    EnergyBreakdown,
    InsightBucket,
    InsightsResponse,
    InverterTelemetryV1,
    SavingsAssumptions,
    SavingsEstimate,
    TelemetryQuality,
)

router = APIRouter(prefix="/energy", tags=["energy"])


class SiteOut(BaseModel):
    id: str
    name: str
    location: str
    timezone: str
    capacity_kwp: float


class OverviewOut(BaseModel):
    site: SiteOut
    device_id: str
    telemetry: InverterTelemetryV1
    today: dict
    simulated: bool = True


class DeviceOut(BaseModel):
    id: str
    kind: Literal["battery", "gateway", "inverter"]
    display_name: str
    status: str
    site_id: str | None = None
    simulated: bool = False
    detail: dict = {}


class ConfigurationField(BaseModel):
    key: str
    label: str
    unit: str | None = None
    supported: bool
    writable: bool
    value: str | None = None
    desired: str | None = None
    reported: str | None = None
    verified: str | None = None
    source: str
    last_read_at: str | None = None


class ConfigurationOut(BaseModel):
    device_id: str
    simulated: bool = True
    read_only: bool = True
    last_read_at: str
    quick: list[ConfigurationField]
    professional: list[ConfigurationField]
    audit: list[dict]
    workflow: list[str] = ["read", "compare", "preview", "dry_run", "verify"]


class PreviewRequest(BaseModel):
    changes: dict[str, str]


class PreviewOut(BaseModel):
    device_id: str
    dry_run: bool = True
    write_performed: bool = False
    applied: bool = False
    changes: list[dict]
    blocked: list[dict]
    requires: list[str]
    note: str


def _site_out(site: simulator.Site) -> SiteOut:
    return SiteOut(id=site.id, name=site.name, location=site.location,
                   timezone=site.timezone, capacity_kwp=site.capacity_kwp)


def _site_or_404(site_id: str) -> simulator.Site:
    try:
        return simulator._site(site_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Unknown site")


def _inverter_or_404(device_id: str) -> simulator.Inverter:
    try:
        return simulator._inverter(device_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Unknown inverter")


@router.get("/contract")
def contract() -> dict:
    return {
        "version": CONTRACT_VERSION,
        "sign_convention": {
            "grid_power_kw": "positive = import, negative = export",
            "battery_power_kw": "positive = charging, negative = discharging",
            "pv_power_kw": "positive = generation (>= 0)",
            "load_power_kw": "positive = site consumption (>= 0)",
        },
        "balance_invariant": "pv + grid == load + battery",
        "units": {"power": "kW", "energy": "kWh"},
        "sources": ["SIMULATED", "CAN", "RS485", "BLE"],
        "quality": ["VALID", "STALE", "INVALID", "UNAVAILABLE"],
        "integration_points": {
            "can": "Adapter must emit InverterTelemetryV1 with source=CAN; no CAN driver exists yet.",
            "ble": "Configuration workflow is read-only in M031; writes require the fail-closed gate.",
            "rs485": "Same contract; RS485 inverter profiles are not implemented.",
        },
    }


@router.get("/sites", response_model=list[SiteOut])
def list_sites(ctx: AccessContext = Depends(get_access_context)) -> list[SiteOut]:
    return [_site_out(s) for s in simulator.SITES]


@router.get("/sites/{site_id}/overview", response_model=OverviewOut)
def overview(
    site_id: str,
    quality: TelemetryQuality = Query(TelemetryQuality.VALID),
    ctx: AccessContext = Depends(get_access_context),
) -> OverviewOut:
    site = _site_or_404(site_id)
    devices = [i for i in simulator.INVERTERS if i.site_id == site.id]
    if not devices:
        raise HTTPException(status_code=404, detail="No inverter at this site")
    inv = devices[0]
    telemetry = simulator.latest_sample(inv.id, quality=quality)
    totals = simulator.today_totals(inv.id)
    return OverviewOut(site=_site_out(site), device_id=inv.id, telemetry=telemetry,
                       today=totals.model_dump())


@router.get("/sites/{site_id}/insights", response_model=InsightsResponse)
def site_insights(
    site_id: str,
    period: Literal["day", "month", "year"] = "day",
    quality: TelemetryQuality = Query(TelemetryQuality.VALID),
    ctx: AccessContext = Depends(get_access_context),
) -> InsightsResponse:
    """Allocated energy breakdown + buckets + a clearly-labelled savings estimate.

    The breakdown comes from the same samples as ``/analytics``; the savings figure
    uses a *demo* tariff from settings and is never presented as a bill.
    """
    site = _site_or_404(site_id)
    devices = [i for i in simulator.INVERTERS if i.site_id == site.id]
    if not devices:
        raise HTTPException(status_code=404, detail="No inverter at this site")
    inv = devices[0]
    telemetry = simulator.latest_sample(inv.id, quality=quality)

    if telemetry.quality is TelemetryQuality.UNAVAILABLE:
        return InsightsResponse(
            site_id=site.id,
            device_id=inv.id,
            period=period,
            source=telemetry.source,
            quality=telemetry.quality,
            simulated=True,
            site_timezone=site.timezone,
            measured_at=telemetry.measured_at,
            received_at=telemetry.received_at,
            breakdown=None,
            buckets=[],
            savings=None,
        )

    data = simulator.insights(inv.id, period)
    breakdown = data["breakdown"]

    tariff = settings.energy_tariff_vnd_per_kwh
    self_supplied = max(0.0, breakdown["consumption_kwh"] - breakdown["grid_import_kwh"])
    savings = SavingsEstimate(
        savings_vnd=round(self_supplied * tariff, 0),
        bill_without_pv_vnd=round(breakdown["consumption_kwh"] * tariff, 0),
        bill_with_pv_vnd=round(breakdown["grid_import_kwh"] * tariff, 0),
        self_supplied_kwh=round(self_supplied, 3),
        assumptions=SavingsAssumptions(
            tariff_import_vnd_per_kwh=tariff,
            currency=settings.energy_tariff_currency,
            assumption_source=settings.energy_tariff_assumption,
            billable=False,
        ),
        disclaimer=(
            "Estimated avoided grid import at a demo tariff. Not a bill, not an EVN "
            "tariff table, and not a financial result."
        ),
    )

    return InsightsResponse(
        site_id=site.id,
        device_id=inv.id,
        period=period,
        source=telemetry.source,
        quality=telemetry.quality,
        simulated=True,
        site_timezone=site.timezone,
        measured_at=telemetry.measured_at,
        received_at=telemetry.received_at,
        breakdown=EnergyBreakdown(**breakdown),
        buckets=[InsightBucket(**bucket) for bucket in data["buckets"]],
        savings=savings,
    )


@router.get("/sites/{site_id}/analytics")
def analytics(
    site_id: str,
    period: Literal["day", "month", "year", "lifetime"] = "day",
    ctx: AccessContext = Depends(get_access_context),
) -> dict:
    site = _site_or_404(site_id)
    devices = [i for i in simulator.INVERTERS if i.site_id == site.id]
    if not devices:
        raise HTTPException(status_code=404, detail="No inverter at this site")
    result = simulator.analytics(devices[0].id, period)
    return result.model_dump(mode="json")


@router.get("/devices", response_model=list[DeviceOut])
def devices(
    db: Session = Depends(get_db),
    ctx: AccessContext = Depends(get_access_context),
) -> list[DeviceOut]:
    items: list[DeviceOut] = []

    batteries = db.scalars(select(Battery).where(Battery.is_deleted.is_(False)).order_by(Battery.id)).all()
    for battery in batteries:
        items.append(DeviceOut(
            id=f"battery-{battery.id}",
            kind="battery",
            display_name=battery.asset_id,
            status=battery.status.value if hasattr(battery.status, "value") else str(battery.status),
            simulated=battery.classification is not None and battery.classification.value == "demo"
            if hasattr(battery.classification, "value") else False,
            detail={
                "serial_number": battery.serial_number,
                "classification": battery.classification.value if hasattr(battery.classification, "value") else None,
            },
        ))

    gateways = db.scalars(select(Gateway).order_by(Gateway.id)).all()
    for gateway in gateways:
        items.append(DeviceOut(
            id=f"gateway-{gateway.id}",
            kind="gateway",
            display_name=gateway.gateway_id,
            status="active" if gateway.is_active else "inactive",
            detail={"gateway_id": gateway.gateway_id, "name": gateway.name},
        ))

    for inv in simulator.INVERTERS:
        items.append(DeviceOut(
            id=inv.id,
            kind="inverter",
            display_name=inv.display_name,
            status="simulated",
            site_id=inv.site_id,
            simulated=True,
            detail={"vendor": inv.vendor, "model": inv.model, "serial": inv.serial,
                    "rated_kw": inv.rated_kw},
        ))
    return items


@router.get("/inverters/{device_id}")
def inverter_detail(
    device_id: str,
    ctx: AccessContext = Depends(get_access_context),
) -> dict:
    inv = _inverter_or_404(device_id)
    telemetry = simulator.latest_sample(inv.id)
    return {
        "simulated": True,
        "device": {
            "id": inv.id,
            "display_name": inv.display_name,
            "vendor": inv.vendor,
            "model": inv.model,
            "serial": inv.serial,
            "rated_kw": inv.rated_kw,
            "site_id": inv.site_id,
        },
        "telemetry": telemetry.model_dump(mode="json"),
        "connectivity": {
            "can": {"available": False, "state": "not_implemented",
                    "note": "CAN telemetry is a future integration point; no driver exists."},
            "ble": {"available": False, "state": "protocol_unverified",
                    "note": "BLE configuration workflow is read-only in M031."},
            "rs485": {"available": False, "state": "not_implemented",
                      "note": "RS485 inverter profiles are not implemented."},
            "gateway": {"available": True, "state": "simulated",
                        "gateway_id": simulator.GATEWAY_ID},
        },
        "capabilities": [
            {"key": "telemetry.pv", "supported": True, "provenance": "SIMULATED"},
            {"key": "telemetry.grid", "supported": True, "provenance": "SIMULATED"},
            {"key": "telemetry.battery", "supported": True, "provenance": "SIMULATED"},
            {"key": "config.read", "supported": True, "provenance": "SIMULATED"},
            {"key": "config.write", "supported": False, "provenance": "NOT_AVAILABLE"},
            {"key": "can.telemetry", "supported": False, "provenance": "NOT_IMPLEMENTED"},
            {"key": "ble.config", "supported": False, "provenance": "PROTOCOL_UNVERIFIED"},
        ],
    }


@router.get("/inverters/{device_id}/events")
def inverter_events(
    device_id: str,
    ctx: AccessContext = Depends(get_access_context),
) -> dict:
    _inverter_or_404(device_id)
    return {"simulated": True, "events": simulator.events(device_id)}


@router.get("/inverters/{device_id}/configuration", response_model=ConfigurationOut)
def configuration(
    device_id: str,
    ctx: AccessContext = Depends(get_access_context),
) -> ConfigurationOut:
    _inverter_or_404(device_id)
    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    quick = [
        ConfigurationField(key="grid_code", label="Grid code", supported=True, writable=False,
                           desired="EN50549-1", reported="EN50549-1", verified="EN50549-1",
                           source="SIMULATED", last_read_at=now),
        ConfigurationField(key="max_export_kw", label="Max export", unit="kW", supported=True,
                           writable=False, desired="5.0", reported="5.0", verified="5.0",
                           source="SIMULATED", last_read_at=now),
        ConfigurationField(key="battery_reserve_pct", label="Battery reserve", unit="%",
                           supported=True, writable=False, desired="20", reported="20",
                           verified="20", source="SIMULATED", last_read_at=now),
        ConfigurationField(key="work_mode", label="Work mode", supported=True, writable=False,
                           desired="self_use", reported="self_use", verified="self_use",
                           source="SIMULATED", last_read_at=now),
    ]
    professional = [
        ConfigurationField(key="grid_voltage_high_v", label="Grid over-voltage", unit="V",
                           supported=True, writable=False, desired="253", reported="253",
                           verified="253", source="SIMULATED", last_read_at=now),
        ConfigurationField(key="grid_voltage_low_v", label="Grid under-voltage", unit="V",
                           supported=True, writable=False, desired="195", reported="195",
                           verified="195", source="SIMULATED", last_read_at=now),
        ConfigurationField(key="grid_freq_high_hz", label="Grid over-frequency", unit="Hz",
                           supported=True, writable=False, desired="50.5", reported="50.5",
                           verified="50.5", source="SIMULATED", last_read_at=now),
        ConfigurationField(key="charge_current_limit_a", label="Charge current limit", unit="A",
                           supported=False, writable=False, desired=None, reported=None,
                           verified=None, source="NOT_AVAILABLE"),
        ConfigurationField(key="can_protocol", label="CAN protocol", supported=False,
                           writable=False, desired=None, reported=None, verified=None,
                           source="NOT_IMPLEMENTED"),
    ]
    audit = [
        {"at": now, "actor": "simulator", "action": "configuration_read",
         "result": "ok", "note": "read-only snapshot"},
        {"at": now, "actor": "simulator", "action": "dry_run_preview",
         "result": "no_write", "note": "M031 never writes inverter configuration"},
    ]
    return ConfigurationOut(device_id=device_id, last_read_at=now, quick=quick,
                            professional=professional, audit=audit)


@router.post("/inverters/{device_id}/configuration/preview", response_model=PreviewOut)
def configuration_preview(
    device_id: str,
    payload: PreviewRequest,
    ctx: AccessContext = Depends(get_access_context),
) -> PreviewOut:
    """Dry-run only. Computes a diff; performs no write and sends no command."""
    _inverter_or_404(device_id)
    supported = {"grid_code", "max_export_kw", "battery_reserve_pct", "work_mode",
                 "grid_voltage_high_v", "grid_voltage_low_v", "grid_freq_high_hz"}
    changes, blocked = [], []
    for key, value in payload.changes.items():
        if key in supported:
            changes.append({"key": key, "to": value, "state": "would_change"})
        else:
            blocked.append({"key": key, "reason": "field not supported or not verified"})
    return PreviewOut(
        device_id=device_id,
        changes=changes,
        blocked=blocked,
        requires=["operator approval", "BLE write gate (not implemented)",
                  "read-back verification"],
        note="Dry run only. No inverter configuration was changed; no BLE or MQTT write was sent.",
    )
