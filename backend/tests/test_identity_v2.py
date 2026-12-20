import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import select

from app.models import (
    Battery,
    BatteryStatus,
    BmsSlotIdentity,
    Gateway,
    GatewayBatteryAssignment,
    GatewayIdentity,
)
from app.mqtt.contract import validate_identity_payload
from app.mqtt.ingest import ingest_identity

FIXTURE = Path(__file__).parent / "fixtures" / "mqtt" / "identity-v2.firmware.json"


def payload() -> dict:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


@pytest.fixture()
def mapped_three_pack_gateway(db, admin, pinlab_org):
    gateway = Gateway(gateway_id="GW-000001", name="Multi-pack gateway", organization_id=pinlab_org.id)
    db.add(gateway)
    db.flush()
    batteries = []
    for slot in range(3):
        battery = Battery(
            asset_id=f"PL-APESS-000{slot + 1}",
            status=BatteryStatus.in_service,
            organization_id=pinlab_org.id,
            created_by_id=admin.id,
            updated_by_id=admin.id,
        )
        db.add(battery)
        db.flush()
        db.add(
            GatewayBatteryAssignment(
                gateway_id=gateway.id,
                battery_slot=slot,
                battery_id=battery.id,
                assigned_at=datetime.now(timezone.utc) - timedelta(days=1),
            )
        )
        batteries.append(battery)
    db.commit()
    for item in batteries + [gateway]:
        db.refresh(item)
    return gateway, batteries


def test_identity_v2_fixture_validates_and_ingests_three_slot_identities(db, mapped_three_pack_gateway):
    gateway, _ = mapped_three_pack_gateway
    raw = payload()
    normalized = validate_identity_payload(raw, topic_gateway_id=gateway.gateway_id)
    assert normalized["gateway_id"] == "GW-000001"
    assert len(normalized["packs"]) == 3

    result = ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=raw)
    assert result.status == "stored"
    assert result.slot_count == 3
    rows = list(db.scalars(select(BmsSlotIdentity).order_by(BmsSlotIdentity.battery_slot)).all())
    assert [row.battery_slot for row in rows] == [0, 1, 2]
    assert [row.rs485_address for row in rows] == [2, 3, 4]
    assert [row.serial_number for row in rows] == [
        "315815320191P", "315815210248P", "315815320029P",
    ]
    assert [row.ble_mac for row in rows] == [
        "24:86:02:6a:20:aa", "7c:3e:82:aa:fe:f6", "24:86:02:69:9d:4e",
    ]
    assert all(row.identity_verified for row in rows)
    assert rows[0].model == "P16S200A"
    assert rows[0].software == "P16S200A-31581-2.30"
    assert rows[1].firmware_version == "2.00"
    gateway_identity = db.scalar(select(GatewayIdentity))
    assert gateway_identity is not None
    assert gateway_identity.firmware_commit == "fixture-m035"
    # Verified per-slot serials populate empty Passport serials.
    serially_filled = list(db.scalars(select(Battery).order_by(Battery.id)).all())
    assert [battery.serial_number for battery in serially_filled] == [
        "315815320191P", "315815210248P", "315815320029P",
    ]


def test_identity_v2_api_returns_slot_specific_identity(admin_client, db, mapped_three_pack_gateway):
    gateway, batteries = mapped_three_pack_gateway
    ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=payload())

    expected = [
        (0, "315815320191P", 2, "2.30", "24:86:02:6a:20:aa"),
        (1, "315815210248P", 3, "2.00", "7c:3e:82:aa:fe:f6"),
        (2, "315815320029P", 4, "2.30", "24:86:02:69:9d:4e"),
    ]
    for battery, (slot, serial, address, fw, mac) in zip(batteries, expected):
        response = admin_client.get(f"/api/v1/batteries/{battery.id}/device-identity")
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["battery_slot"] == slot
        assert body["bms"]["serial_number"] == serial
        assert body["bms"]["rs485_address"] == address
        assert body["bms"]["firmware_version"] == fw
        assert body["bms"]["ble_mac"] == mac
        assert body["bms"]["model"] == "P16S200A"
        assert body["bms"]["software"].startswith("P16S200A-31581-")
        assert body["bms"]["identity_verified"] is True
        assert body["bms"]["identity_source"] == "ble_pack_info_addr+rs485_sweep"


def test_identity_v2_updates_and_preserves_existing_fields(db, mapped_three_pack_gateway):
    gateway, batteries = mapped_three_pack_gateway
    batteries[0].serial_number = "MANUAL-PACK-SERIAL"
    db.commit()
    ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=payload())
    db.refresh(batteries[0])
    assert batteries[0].serial_number == "MANUAL-PACK-SERIAL"  # manual passport serial preserved
    updated = payload()
    updated["bms"][0]["serial"] = None
    updated["bms"][0]["identity_verified"] = False
    updated["bms"][0]["model"] = None
    updated["generation"] = 2
    ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=updated)
    row = db.scalar(select(BmsSlotIdentity).where(BmsSlotIdentity.battery_slot == 0))
    db.refresh(row)
    # known values are not overwritten by null
    assert row.serial_number == "315815320191P"
    assert row.model == "P16S200A"
    assert row.identity_verified is False
    assert db.query(BmsSlotIdentity).count() == 3


def test_identity_v2_rejects_wrong_gateway_and_strict_schema(db, mapped_three_pack_gateway):
    gateway, _ = mapped_three_pack_gateway
    raw = payload()
    raw["gateway"]["gateway_id"] = "GW-OTHER"
    with pytest.raises(Exception):
        ingest_identity(db, topic_gateway_id=gateway.gateway_id, payload=raw)
    invalid = payload()
    invalid["pack_discovery"]["pack_count"] = "three"
    with pytest.raises(Exception):
        validate_identity_payload(invalid, topic_gateway_id=gateway.gateway_id)
