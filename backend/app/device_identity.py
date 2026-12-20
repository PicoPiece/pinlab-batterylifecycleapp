"""Authorized read model for gateway and connected-BMS identity."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Battery, BmsIdentity, BmsSlotIdentity, GatewayBatteryAssignment, GatewayIdentity
from app.schemas import BmsIdentityRead, DeviceIdentityRead, GatewayIdentityRead


def _utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _current_assignment(db: Session, battery_id: int) -> GatewayBatteryAssignment | None:
    return db.scalar(
        select(GatewayBatteryAssignment)
        .where(
            GatewayBatteryAssignment.battery_id == battery_id,
            GatewayBatteryAssignment.unassigned_at.is_(None),
        )
        .order_by(GatewayBatteryAssignment.assigned_at.desc(), GatewayBatteryAssignment.id.desc())
        .limit(1)
    )


def device_identity(db: Session, battery: Battery) -> DeviceIdentityRead:
    assignment = _current_assignment(db, battery.id)
    if assignment is None:
        return DeviceIdentityRead(
            battery_id=battery.id,
            asset_id=battery.asset_id,
            gateway_id=None,
            battery_slot=None,
            gateway=None,
            bms=None,
            last_seen_at=None,
            identity_source=None,
        )

    gateway = assignment.gateway
    gateway_row = db.scalar(
        select(GatewayIdentity).where(GatewayIdentity.gateway_id == gateway.id)
    )
    slot_row = db.scalar(
        select(BmsSlotIdentity).where(
            BmsSlotIdentity.gateway_id == gateway.id,
            BmsSlotIdentity.battery_slot == assignment.battery_slot,
        )
    )
    bms_row = db.scalar(
        select(BmsIdentity).where(BmsIdentity.gateway_id == gateway.id)
    )
    gateway_read = GatewayIdentityRead(
        mac=gateway_row.mac if gateway_row else None,
        hardware_model=gateway_row.hardware_model if gateway_row else None,
        hardware_revision=gateway_row.hardware_revision if gateway_row else None,
        firmware_version=gateway_row.firmware_version if gateway_row else None,
        firmware_commit=gateway_row.firmware_commit if gateway_row else None,
        identity_source=gateway_row.identity_source if gateway_row else None,
        last_seen_at=_utc(gateway_row.last_seen_at) if gateway_row else None,
    )
    if slot_row is not None:
        bms_read = BmsIdentityRead(
            serial_number=slot_row.serial_number,
            device_type=slot_row.device_type,
            hardware_version=slot_row.hardware_version,
            firmware_version=slot_row.firmware_version,
            protocol=slot_row.protocol,
            identity_source=slot_row.identity_source,
            last_seen_at=_utc(slot_row.last_seen_at),
            model=slot_row.model,
            software=slot_row.software,
            ble_mac=slot_row.ble_mac,
            rs485_address=slot_row.rs485_address,
            identity_verified=slot_row.identity_verified,
        )
    else:
        bms_read = BmsIdentityRead(
            serial_number=bms_row.serial_number if bms_row else None,
            device_type=bms_row.device_type if bms_row else None,
            hardware_version=bms_row.hardware_version if bms_row else None,
            firmware_version=bms_row.firmware_version if bms_row else None,
            protocol=bms_row.protocol if bms_row else None,
            identity_source=bms_row.identity_source if bms_row else None,
            last_seen_at=_utc(bms_row.last_seen_at) if bms_row else None,
        )
    last_seen = max(
        [value for value in (gateway_read.last_seen_at, bms_read.last_seen_at) if value],
        default=None,
    )
    return DeviceIdentityRead(
        battery_id=battery.id,
        asset_id=battery.asset_id,
        gateway_id=gateway.gateway_id,
        battery_slot=assignment.battery_slot,
        gateway=gateway_read,
        bms=bms_read,
        last_seen_at=last_seen,
        identity_source=gateway_read.identity_source or bms_read.identity_source,
    )
