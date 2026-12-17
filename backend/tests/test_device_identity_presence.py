from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import presence as presence_module
from app.main import app
from app.models import (
    Battery,
    BatteryPresenceSession,
    BatteryStatus,
    BmsIdentity,
    Gateway,
    GatewayBatteryAssignment,
    GatewayIdentity,
)
from app.mqtt.ingest import GatewayRejected, PayloadRejected, ingest_identity
from app.presence import update_presence

from .conftest import TEST_BASE_URL


def identity_payload(
    gateway_id: str = "GW-IDENTITY-001",
    *,
    serial: str | None = "BMS-SERIAL-001",
    last_seen: datetime | None = None,
) -> dict:
    return {
        "schema_version": 1,
        "gateway_id": gateway_id,
        "identity_source": "gateway_boot",
        "last_seen": (last_seen or datetime.now(timezone.utc)).isoformat().replace("+00:00", "Z"),
        "gateway": {
            "mac": "AA:BB:CC:DD:EE:01",
            "hardware_model": "Waveshare ESP32-S3-RS485-CAN",
            "hardware_revision": "rev-A",
            "firmware_version": "0.6.0",
            "firmware_commit": "abc1234",
        },
        "connected_device": {
            "type": "BMS",
            "serial_number": serial,
            "hardware_version": "P16S100A-HW",
            "firmware_version": "BMS-1.2.3",
            "protocol": "PYLON_485",
        },
    }


@pytest.fixture()
def mapped_battery(db, admin, pinlab_org):
    battery = Battery(
        asset_id="IDENTITY-BATTERY-001",
        status=BatteryStatus.in_service,
        organization_id=pinlab_org.id,
        created_by_id=admin.id,
        updated_by_id=admin.id,
    )
    gateway = Gateway(
        gateway_id="GW-IDENTITY-001",
        name="Identity test gateway",
        organization_id=pinlab_org.id,
    )
    db.add_all([battery, gateway])
    db.flush()
    db.add(
        GatewayBatteryAssignment(
            gateway_id=gateway.id,
            battery_slot=0,
            battery_id=battery.id,
            assigned_at=datetime.now(timezone.utc) - timedelta(days=1),
        )
    )
    db.commit()
    db.refresh(battery)
    db.refresh(gateway)
    return battery, gateway


def test_identity_upsert_preserves_unknown_and_prevents_duplicates(db, mapped_battery):
    battery, gateway = mapped_battery
    first = ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=identity_payload())
    assert first.status == "stored"
    gateway_identity = db.scalar(select(GatewayIdentity))
    bms_identity = db.scalar(select(BmsIdentity))
    assert gateway_identity is not None
    assert bms_identity is not None
    assert gateway_identity.mac == "AA:BB:CC:DD:EE:01"
    assert bms_identity.serial_number == "BMS-SERIAL-001"
    assert bms_identity.device_type == "BMS"
    assert gateway_identity.firmware_commit == "abc1234"

    payload = identity_payload(serial="BMS-SERIAL-001")
    payload["gateway"]["hardware_revision"] = None
    payload["gateway"]["firmware_version"] = "0.6.1"
    payload["connected_device"]["hardware_version"] = None
    second = ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=payload)
    assert second.status == "stored"
    assert db.query(GatewayIdentity).count() == 1
    assert db.query(BmsIdentity).count() == 1
    db.refresh(gateway_identity)
    db.refresh(bms_identity)
    assert gateway_identity.hardware_revision == "rev-A"  # known value preserved
    assert gateway_identity.firmware_version == "0.6.1"
    assert bms_identity.hardware_version == "P16S100A-HW"  # known value preserved
    assert bms_identity.serial_number == "BMS-SERIAL-001"


def test_identity_requires_matching_active_gateway_and_valid_payload(db, mapped_battery):
    _, gateway = mapped_battery
    payload = identity_payload(gateway_id="GW-OTHER")
    with pytest.raises(GatewayRejected):
        ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=payload)
    invalid = identity_payload()
    invalid["gateway"]["hardware_model"] = 123
    with pytest.raises(PayloadRejected):
        ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=invalid)
    with pytest.raises(GatewayRejected):
        ingest_identity(db, topic_gateway_id="GW-UNKNOWN", payload=identity_payload(gateway_id="GW-UNKNOWN"))


def test_device_identity_api_returns_nullable_fields(admin_client, db, mapped_battery):
    battery, gateway = mapped_battery
    ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=identity_payload())
    response = admin_client.get(f"/api/v1/batteries/{battery.id}/device-identity")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["gateway_id"] == gateway.gateway_id
    assert body["gateway"]["hardware_model"] == "Waveshare ESP32-S3-RS485-CAN"
    assert body["bms"]["serial_number"] == "BMS-SERIAL-001"
    assert body["bms"]["firmware_version"] == "BMS-1.2.3"
    assert body["last_seen_at"] is not None


def test_presence_aggregates_viewers_and_only_stops_after_last(db, mapped_battery, admin_client, monkeypatch):
    battery, gateway = mapped_battery
    calls: list[dict] = []

    class FakePublisher:
        def publish_battery_view(self, **kwargs):
            calls.append(kwargs)
            return {"mid": len(calls)}

    monkeypatch.setattr(presence_module, "publisher", FakePublisher())

    first = admin_client.post(
        f"/api/v1/batteries/{battery.id}/presence",
        json={"session_id": "session-a", "active": True},
    )
    assert first.status_code == 200, first.text
    assert first.json()["viewer_count"] == 1
    assert first.json()["published"] is True
    assert calls[-1]["active"] is True
    assert calls[-1]["viewer_count"] == 1

    second = admin_client.post(
        f"/api/v1/batteries/{battery.id}/presence",
        json={"session_id": "session-b", "active": True},
    )
    assert second.status_code == 200
    assert second.json()["viewer_count"] == 2

    first_close = admin_client.post(
        f"/api/v1/batteries/{battery.id}/presence",
        json={"session_id": "session-a", "active": False},
    )
    assert first_close.status_code == 200
    assert first_close.json()["viewer_count"] == 1
    assert first_close.json()["published"] is False
    assert first_close.json()["reason"] == "other_viewers_active"

    second_close = admin_client.post(
        f"/api/v1/batteries/{battery.id}/presence",
        json={"session_id": "session-b", "active": False},
    )
    assert second_close.status_code == 200
    assert second_close.json()["viewer_count"] == 0
    assert second_close.json()["published"] is True
    assert calls[-1]["active"] is False


def test_presence_requires_authorized_battery_access(db, mapped_battery):
    battery, _ = mapped_battery
    with TestClient(app, base_url=TEST_BASE_URL) as client:
        response = client.post(
            f"/api/v1/batteries/{battery.id}/presence",
            json={"session_id": "unauthorized-session", "active": True},
        )
    assert response.status_code == 401


def test_presence_without_gateway_does_not_publish(db, mapped_battery, admin_client, monkeypatch):
    battery, gateway = mapped_battery
    # Remove the current assignment without deleting the identity test row.
    assignment = db.scalar(select(GatewayBatteryAssignment).where(GatewayBatteryAssignment.battery_id == battery.id))
    assignment.unassigned_at = datetime.now(timezone.utc)
    db.commit()
    calls = []
    monkeypatch.setattr(presence_module, "publisher", type("Fake", (), {"publish_battery_view": lambda self, **kwargs: calls.append(kwargs)})())
    response = admin_client.post(
        f"/api/v1/batteries/{battery.id}/presence",
        json={"session_id": "no-gateway-session", "active": True},
    )
    assert response.status_code == 200
    assert response.json()["gateway_id"] is None
    assert response.json()["published"] is False
    assert response.json()["reason"] == "no_active_gateway"
    assert calls == []


def test_presence_lease_excludes_stale_session(db, mapped_battery, monkeypatch):
    battery, _ = mapped_battery
    now = datetime.now(timezone.utc)
    session = BatteryPresenceSession(
        session_id="stale-session",
        battery_id=battery.id,
        user_id=1,
        is_active=True,
        last_seen_at=now - timedelta(seconds=60),
    )
    db.add(session)
    db.commit()
    calls = []
    monkeypatch.setattr(presence_module, "publisher", type("Fake", (), {"publish_battery_view": lambda self, **kwargs: calls.append(kwargs)})())
    result = update_presence(
        db,
        battery=battery,
        user_id=1,
        session_id="new-session",
        active=True,
        now=now,
    )
    assert result.viewer_count == 1
    assert result.published is True
