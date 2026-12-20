from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    Battery,
    BmsIdentity,
    BmsSlotIdentity,
    Gateway,
    GatewayBatteryAssignment,
    GatewayIdentity,
    Organization,
    TelemetrySample,
)
from app.mqtt.contract import (
    IdentityValidationError,
    TelemetryValidationError,
    validate_identity_payload,
    validate_payload,
)


class GatewayRejected(ValueError):
    """Gateway is unknown, disabled, or not authorized for the topic."""


class PayloadRejected(ValueError):
    """Payload is invalid or does not map to an authorized battery."""


@dataclass(frozen=True)
class IngestResult:
    status: str
    sample_id: int
    battery_id: int
    gateway_id: str


@dataclass(frozen=True)
class IdentityIngestResult:
    status: str
    gateway_id: str
    gateway_identity_id: int
    bms_identity_id: int
    last_seen_at: datetime
    slot_count: int = 0


def _clean(value: object) -> str | None:
    """Keep unknown values unknown instead of inventing a value."""
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value or None


def _apply_identity_fields(target, values: dict, fields: tuple[str, ...]) -> None:
    """Update only values that are present; never overwrite known values with null."""
    for field in fields:
        value = _clean(values.get(field))
        if value is not None:
            setattr(target, field, value)


def _resolve_assignment(
    db: Session,
    gateway_db_id: int,
    battery_slot: int,
    measured_at: datetime,
) -> GatewayBatteryAssignment | None:
    return db.scalar(
        select(GatewayBatteryAssignment)
        .where(
            GatewayBatteryAssignment.gateway_id == gateway_db_id,
            GatewayBatteryAssignment.battery_slot == battery_slot,
            GatewayBatteryAssignment.assigned_at <= measured_at,
            or_(
                GatewayBatteryAssignment.unassigned_at.is_(None),
                GatewayBatteryAssignment.unassigned_at > measured_at,
            ),
        )
        .order_by(GatewayBatteryAssignment.assigned_at.desc())
        .limit(1)
    )


def ingest_telemetry(
    db: Session,
    *,
    topic_gateway_id: str,
    payload: object,
    allow_simulated: bool = False,
) -> IngestResult:
    """Validate and persist one MQTT telemetry message.

    A returned result means the database transaction committed. A duplicate
    result is an application-level deduplication acknowledgment, not a new
    MQTT PUBACK/durability guarantee.
    """
    try:
        normalized = validate_payload(payload, allow_simulated=allow_simulated)
    except TelemetryValidationError as exc:
        raise PayloadRejected(str(exc)) from exc

    if normalized["gateway_id"] != topic_gateway_id:
        raise GatewayRejected("Topic gateway_id does not match payload gateway_id")

    gateway = db.scalar(
        select(Gateway).where(
            Gateway.gateway_id == topic_gateway_id,
            Gateway.is_active.is_(True),
        )
    )
    if not gateway:
        raise GatewayRejected("Unknown or disabled gateway")
    organization = db.get(Organization, gateway.organization_id)
    if not organization or not organization.is_active:
        raise GatewayRejected("Gateway organization is unavailable")

    assignment = _resolve_assignment(
        db,
        gateway.id,
        normalized["battery_slot"],
        normalized["measured_at"],
    )
    if not assignment:
        raise PayloadRejected("No authorized battery mapping for this gateway slot and measured_at")
    battery = db.get(Battery, assignment.battery_id)
    if not battery or battery.is_deleted:
        raise PayloadRejected("Mapped battery is unavailable")
    if battery.organization_id != gateway.organization_id:
        raise PayloadRejected("Gateway and battery organization do not match")

    existing = db.scalar(
        select(TelemetrySample).where(
            TelemetrySample.gateway_id == gateway.id,
            TelemetrySample.message_id == normalized["message_id"],
        )
    )
    if existing:
        return IngestResult("duplicate", existing.id, existing.battery_id, gateway.gateway_id)

    sample = TelemetrySample(
        gateway_id=gateway.id,
        battery_id=battery.id,
        organization_id=gateway.organization_id,
        message_id=normalized["message_id"],
        schema_version=normalized["schema_version"],
        battery_slot=normalized["battery_slot"],
        measured_at=normalized["measured_at"],
        received_at=datetime.now(timezone.utc),
        time_quality=normalized["time_quality"],
        source=normalized["source"],
        protocol=normalized["protocol"],
        pack_voltage_v=normalized["pack_voltage_v"],
        pack_current_a=normalized["pack_current_a"],
        soc_pct=normalized["soc_pct"],
        soh_pct=normalized["soh_pct"],
        capacity_remaining_ah=normalized["capacity_remaining_ah"],
        capacity_full_ah=normalized["capacity_full_ah"],
        cell_voltages_mv=normalized["cell_voltages_mv"],
        temperatures_c=normalized["temperatures_c"],
        raw_payload=payload,
    )
    db.add(sample)
    try:
        db.commit()
        db.refresh(sample)
    except IntegrityError:
        db.rollback()
        duplicate = db.scalar(
            select(TelemetrySample).where(
                TelemetrySample.gateway_id == gateway.id,
                TelemetrySample.message_id == normalized["message_id"],
            )
        )
        if duplicate:
            return IngestResult("duplicate", duplicate.id, duplicate.battery_id, gateway.gateway_id)
        raise
    return IngestResult("stored", sample.id, sample.battery_id, gateway.gateway_id)


def ingest_identity(
    db: Session,
    *,
    topic_gateway_id: str,
    payload: object,
    received_at: datetime | None = None,
) -> IdentityIngestResult:
    """Validate and upsert gateway + connected-BMS identity.

    Identity is separate from telemetry and from the Battery Passport. Unknown
    fields remain NULL and are displayed as Unknown by the Web App.
    """
    try:
        normalized = validate_identity_payload(payload, topic_gateway_id=topic_gateway_id)
    except IdentityValidationError as exc:
        raise PayloadRejected(str(exc)) from exc

    if normalized["gateway_id"] != topic_gateway_id:
        raise GatewayRejected("Topic gateway_id does not match payload gateway_id")

    gateway = db.scalar(
        select(Gateway).where(
            Gateway.gateway_id == topic_gateway_id,
            Gateway.is_active.is_(True),
        )
    )
    if not gateway:
        raise GatewayRejected("Unknown or disabled gateway")
    organization = db.get(Organization, gateway.organization_id)
    if not organization or not organization.is_active:
        raise GatewayRejected("Gateway organization is unavailable")

    seen_at = normalized["last_seen_at"] or received_at or datetime.now(timezone.utc)
    gateway_values = normalized.get("gateway") or {}
    device_values = normalized.get("connected_device") or {}

    gateway_identity = db.scalar(
        select(GatewayIdentity).where(GatewayIdentity.gateway_id == gateway.id)
    )
    if gateway_identity is None:
        gateway_identity = GatewayIdentity(gateway_id=gateway.id, raw_payload=payload)
        db.add(gateway_identity)
        db.flush()
    _apply_identity_fields(
        gateway_identity,
        gateway_values,
        ("mac", "hardware_model", "hardware_revision", "firmware_version", "firmware_commit"),
    )
    identity_source = _clean(normalized.get("identity_source"))
    if identity_source is not None:
        gateway_identity.identity_source = identity_source
    gateway_identity.last_seen_at = seen_at
    gateway_identity.raw_payload = payload

    if normalized.get("schema_version") == 2:
        slot_rows = []
        for item in normalized.get("packs", []):
            if not isinstance(item, dict):
                continue
            slot = item.get("battery_slot")
            if not isinstance(slot, int) or isinstance(slot, bool) or slot < 0 or slot > 15:
                continue
            row = db.scalar(
                select(BmsSlotIdentity).where(
                    BmsSlotIdentity.gateway_id == gateway.id,
                    BmsSlotIdentity.battery_slot == slot,
                )
            )
            if row is None:
                row = BmsSlotIdentity(
                    gateway_id=gateway.id,
                    battery_slot=slot,
                    raw_payload=item,
                )
                db.add(row)
                db.flush()
            values = {
                "serial_number": item.get("serial"),
                "device_type": item.get("device_type"),
                "manufacturer": item.get("manufacturer"),
                "model": item.get("model"),
                "battery_model": item.get("battery_model"),
                "software": item.get("software"),
                "software_code": item.get("software_code"),
                "hardware_version": item.get("hardware_version"),
                "firmware_version": item.get("firmware_version"),
                "protocol": item.get("protocol"),
                "ble_mac": item.get("ble_mac"),
            }
            _apply_identity_fields(
                row,
                values,
                (
                    "serial_number", "device_type", "manufacturer", "model",
                    "battery_model", "software", "software_code",
                    "hardware_version", "firmware_version", "protocol", "ble_mac",
                ),
            )
            address = item.get("rs485_address")
            if isinstance(address, int) and not isinstance(address, bool):
                row.rs485_address = address
            row.identity_source = _clean(item.get("identity_source")) or "unknown"
            row.identity_verified = bool(item.get("identity_verified"))
            row.last_seen_at = seen_at
            row.raw_payload = item
            if row.identity_verified and row.serial_number:
                assignment = db.scalar(
                    select(GatewayBatteryAssignment)
                    .where(
                        GatewayBatteryAssignment.gateway_id == gateway.id,
                        GatewayBatteryAssignment.battery_slot == slot,
                        GatewayBatteryAssignment.unassigned_at.is_(None),
                    )
                    .order_by(
                        GatewayBatteryAssignment.assigned_at.desc(),
                        GatewayBatteryAssignment.id.desc(),
                    )
                    .limit(1)
                )
                if assignment is not None:
                    assigned_battery = db.get(Battery, assignment.battery_id)
                    if (
                        assigned_battery is not None
                        and not assigned_battery.is_deleted
                        and not assigned_battery.serial_number
                    ):
                        assigned_battery.serial_number = row.serial_number
            slot_rows.append(row)

        try:
            db.commit()
            db.refresh(gateway_identity)
            for row in slot_rows:
                db.refresh(row)
        except IntegrityError:
            db.rollback()
            raise
        return IdentityIngestResult(
            status="stored",
            gateway_id=gateway.gateway_id,
            gateway_identity_id=gateway_identity.id,
            bms_identity_id=slot_rows[0].id if slot_rows else 0,
            last_seen_at=seen_at,
            slot_count=len(slot_rows),
        )

    serial_number = _clean(device_values.get("serial_number"))
    bms_identity = None
    if serial_number is not None:
        bms_identity = db.scalar(
            select(BmsIdentity).where(BmsIdentity.serial_number == serial_number)
        )
    if bms_identity is None:
        bms_identity = db.scalar(
            select(BmsIdentity).where(BmsIdentity.gateway_id == gateway.id)
        )
    if bms_identity is None:
        bms_identity = BmsIdentity(gateway_id=gateway.id, raw_payload=payload)
        db.add(bms_identity)
        db.flush()
    elif bms_identity.gateway_id != gateway.id:
        bms_identity.gateway_id = gateway.id
    _apply_identity_fields(
        bms_identity,
        device_values,
        ("serial_number", "hardware_version", "firmware_version", "protocol"),
    )
    device_type = _clean(device_values.get("type"))
    if device_type is not None:
        bms_identity.device_type = device_type
    if identity_source is not None:
        bms_identity.identity_source = identity_source
    bms_identity.last_seen_at = seen_at
    bms_identity.raw_payload = payload

    try:
        db.commit()
        db.refresh(gateway_identity)
        db.refresh(bms_identity)
    except IntegrityError:
        db.rollback()
        raise
    return IdentityIngestResult(
        status="stored",
        gateway_id=gateway.gateway_id,
        gateway_identity_id=gateway_identity.id,
        bms_identity_id=bms_identity.id,
        last_seen_at=seen_at,
    )
