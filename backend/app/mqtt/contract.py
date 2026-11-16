import contextlib
import json
from datetime import datetime, timezone
from pathlib import Path

import jsonschema

SCHEMA_PATH = Path(__file__).with_name("schema") / "telemetry-v1.schema.json"
IDENTITY_SCHEMA_PATH = Path(__file__).with_name("schema") / "identity-v1.schema.json"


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


def validate_identity_payload(payload: object) -> dict:
    if not isinstance(payload, dict):
        raise IdentityValidationError("Identity payload must be a JSON object")
    with _schema(IDENTITY_SCHEMA_PATH) as schema:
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
    normalized["last_seen_at"] = parsed_last_seen
    return normalized
