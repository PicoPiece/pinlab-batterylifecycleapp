import contextlib
import json
from datetime import datetime, timezone
from pathlib import Path

import jsonschema

SCHEMA_PATH = Path(__file__).with_name("schema") / "telemetry-v1.schema.json"
IDENTITY_SCHEMA_PATH = Path(__file__).with_name("schema") / "identity-v1.schema.json"
IDENTITY_V2_SCHEMA_PATH = Path(__file__).with_name("schema") / "identity-v2.schema.json"

# Recorded as identity_source for documents that do not carry their own value
# (the gateway firmware document does not send one).
DEFAULT_IDENTITY_SOURCE = "gateway_mqtt"

# internal field -> field name used inside the firmware `bms` block
_DEVICE_FIELD_MAP = {
    "serial_number": "serial",
    "type": "device_type",
    "hardware_version": "hardware_version",
    "firmware_version": "firmware_version",
    "protocol": "protocol",
}


class TelemetryValidationError(ValueError):
    pass


class IdentityValidationError(ValueError):
    pass


@contextlib.contextmanager
def _schema(path: Path = SCHEMA_PATH):
    with path.open("r", encoding="utf-8") as handle:
        yield json.load(handle)


def validate_payload(payload: object, *, allow_simulated: bool = False) -> dict:
    if not isinstance(payload, dict):
        raise TelemetryValidationError("Telemetry payload must be a JSON object")
    with _schema() as schema:
        try:
            jsonschema.validate(payload, schema)
        except jsonschema.ValidationError as exc:
            raise TelemetryValidationError(f"Schema validation failed: {exc.message}") from exc
    if payload["source"] == "SIMULATED" and not allow_simulated:
        raise TelemetryValidationError("SIMULATED telemetry is disabled for this consumer")
    try:
        measured_at = datetime.fromisoformat(payload["measured_at"].replace("Z", "+00:00"))
    except (AttributeError, TypeError, ValueError) as exc:
        raise TelemetryValidationError("measured_at must be an ISO-8601 timestamp") from exc
    if measured_at.tzinfo is None:
        raise TelemetryValidationError("measured_at must include a timezone")
    payload = dict(payload)
    payload["measured_at"] = measured_at.astimezone(timezone.utc)
    return payload


def _text(value: object) -> str | None:
    """Return a stripped non-empty string, or None for anything unusable."""
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value or None


def _resolve_gateway_id(payload: dict, topic_gateway_id: str | None) -> str:
    """Resolve the root gateway id from the payload, falling back to the topic.

    The firmware document only has ``gateway.gateway_id``. If both the root and
    the nested field are present they must agree; a disagreement is a payload
    error, not something to silently overwrite.
    """
    root = _text(payload.get("gateway_id"))
    gateway = payload.get("gateway")
    nested = _text(gateway.get("gateway_id")) if isinstance(gateway, dict) else None
    if root is not None and nested is not None and root != nested:
        raise IdentityValidationError("gateway_id in payload root and gateway block disagree")
    resolved = root or nested or _text(topic_gateway_id)
    if resolved is None:
        raise IdentityValidationError("gateway_id is missing from payload and topic")
    return resolved


def _connected_device(payload: dict) -> dict:
    """Map the firmware ``bms`` block onto the internal connected_device shape.

    A ``bms.present == false`` block describes an absent device, so its fields
    are ignored. Diagnostic extras (``versions_raw``, ``sysinfo_raw``,
    ``*_source``, ``capabilities``) stay in ``raw_payload`` only.
    """
    connected = payload.get("connected_device")
    if not isinstance(connected, dict):
        connected = {}
    bms = payload.get("bms")
    if not isinstance(bms, dict) or bms.get("present") is False:
        bms = {}

    device: dict = {}
    for field, firmware_field in _DEVICE_FIELD_MAP.items():
        value = _text(connected.get(field)) or _text(bms.get(firmware_field))
        if value is not None:
            device[field] = value
    return device


def validate_identity_payload(payload: object, *, topic_gateway_id: str | None = None) -> dict:
    """Validate one identity document and normalize it to the internal shape.

    Two wire shapes are accepted:

    * the gateway firmware document, which carries the gateway id inside the
      ``gateway`` block (the MQTT topic is the authoritative root id) and the
      connected device under ``bms``;
    * the legacy backend/simulated document with a root ``gateway_id`` and a
      ``connected_device`` block.

    Normalization only renames fields; it never invents hardware values. The
    original payload is still what the consumer stores as ``raw_payload``.
    """
    if not isinstance(payload, dict):
        raise IdentityValidationError("Identity payload must be a JSON object")
    schema_path = IDENTITY_V2_SCHEMA_PATH if payload.get("schema_version") == 2 else IDENTITY_SCHEMA_PATH
    with _schema(schema_path) as schema:
        try:
            jsonschema.validate(payload, schema)
        except jsonschema.ValidationError as exc:
            raise IdentityValidationError(f"Schema validation failed: {exc.message}") from exc

    last_seen = payload.get("last_seen")
    if last_seen is None:
        parsed_last_seen = None
    else:
        try:
            parsed_last_seen = datetime.fromisoformat(last_seen.replace("Z", "+00:00"))
        except (AttributeError, TypeError, ValueError) as exc:
            raise IdentityValidationError("last_seen must be an ISO-8601 timestamp") from exc
        if parsed_last_seen.tzinfo is None:
            raise IdentityValidationError("last_seen must include a timezone")
        parsed_last_seen = parsed_last_seen.astimezone(timezone.utc)

    normalized = dict(payload)
    normalized["gateway_id"] = _resolve_gateway_id(payload, topic_gateway_id)
    if payload.get("schema_version") == 2:
        normalized["connected_device"] = {}
        normalized["packs"] = list(payload.get("bms") or [])
        normalized["last_seen"] = payload.get("measured_at")
    else:
        normalized["connected_device"] = _connected_device(payload)
    if _text(payload.get("identity_source")) is None:
        # The firmware does not send an identity_source; the document itself is
        # the source of truth, so record how it arrived instead of leaving NULL.
        normalized["identity_source"] = DEFAULT_IDENTITY_SOURCE
    normalized["last_seen_at"] = parsed_last_seen
    return normalized
