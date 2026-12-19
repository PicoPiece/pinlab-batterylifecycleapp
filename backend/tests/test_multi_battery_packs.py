from datetime import datetime, timedelta, timezone

from app.models import (
    Battery,
    BatteryClassification,
    BatteryStatus,
    Gateway,
    GatewayBatteryAssignment,
    Organization,
    OrganizationRole,
    TelemetrySample,
)

from .conftest import create_user, login


def _battery(db, org, admin, asset_id: str, *, classification=BatteryClassification.real) -> Battery:
    battery = Battery(
        asset_id=asset_id,
        manufacturer="APESS",
        model="ES-LV-5",
        status=BatteryStatus.in_service,
        classification=classification,
        organization_id=org.id,
        created_by_id=admin.id,
        updated_by_id=admin.id,
    )
    db.add(battery)
    db.flush()
    return battery


def _assignment(db, gateway, battery, slot: int) -> GatewayBatteryAssignment:
    row = GatewayBatteryAssignment(
        gateway_id=gateway.id,
        battery_slot=slot,
        battery_id=battery.id,
        assigned_at=datetime.now(timezone.utc) - timedelta(days=1),
    )
    db.add(row)
    db.flush()
    return row


def _sample(db, org, gateway, battery, slot: int, message_id: str, *, received_at: datetime | None = None) -> TelemetrySample:
    now = datetime.now(timezone.utc)
    sample = TelemetrySample(
        gateway_id=gateway.id,
        battery_id=battery.id,
        organization_id=org.id,
        message_id=message_id,
        schema_version=1,
        battery_slot=slot,
        measured_at=now - timedelta(seconds=2),
        received_at=received_at or now - timedelta(seconds=1),
        time_quality="gateway_ntp",
        source="REAL_BMS",
        protocol="PYLON_485",
        pack_voltage_v=52.7 + slot * 0.01,
        pack_current_a=-5.0 - slot,
        soc_pct=76.0 - slot * 2.5,
        soh_pct=None,
        capacity_remaining_ah=210.0 - slot * 5,
        capacity_full_ah=280.0,
        cell_voltages_mv=[3290] * 16,
        temperatures_c=[35.0, 32.0, 32.0, 32.0, 32.0],
        raw_payload={},
    )
    db.add(sample)
    db.flush()
    return sample


def test_pack_overview_returns_assigned_slots_sorted_with_latest_samples(admin_client, db, admin, pinlab_org):
    gateway = Gateway(
        gateway_id="GW-000001",
        name="APESS pilot gateway",
        organization_id=pinlab_org.id,
    )
    db.add(gateway)
    db.flush()
    batteries = []
    for slot in range(3):
        battery = _battery(db, pinlab_org, admin, f"PL-APESS-000{slot + 1}")
        _assignment(db, gateway, battery, slot)
        _sample(db, pinlab_org, gateway, battery, slot, f"GW-000001:boot1:{slot}")
        batteries.append(battery)
    db.commit()

    response = admin_client.get("/api/v1/telemetry/packs?gateway_id=GW-000001")
    assert response.status_code == 200, response.text
    body = response.json()
    assert [row["gateway"]["battery_slot"] for row in body] == [0, 1, 2]
    assert [row["asset_id"] for row in body] == ["PL-APESS-0001", "PL-APESS-0002", "PL-APESS-0003"]
    assert body[0]["sample"]["soc_pct"] == 76.0
    assert body[1]["sample"]["soc_pct"] == 73.5
    assert body[2]["sample"]["pack_current_a"] == -7.0
    assert all(row["sample"]["source"] == "REAL_BMS" for row in body)
    assert all(row["gateway"]["connectivity"]["status"] == "online" for row in body)
    assert body[0]["sample"]["cell_delta_mv"] == 0


def test_pack_overview_shows_assigned_pack_without_sample(admin_client, db, admin, pinlab_org):
    gateway = Gateway(gateway_id="GW-000002", name="Empty slot gateway", organization_id=pinlab_org.id)
    battery = _battery(db, pinlab_org, admin, "PL-APESS-0004")
    db.add(gateway)
    db.flush()
    _assignment(db, gateway, battery, 1)
    db.commit()

    response = admin_client.get("/api/v1/telemetry/packs")
    assert response.status_code == 200, response.text
    rows = [row for row in response.json() if row["gateway"]["gateway_id"] == "GW-000002"]
    assert len(rows) == 1
    assert rows[0]["gateway"]["battery_slot"] == 1
    assert rows[0]["sample"] is None
    assert rows[0]["has_real_telemetry"] is False
    assert rows[0]["gateway"]["connectivity"]["status"] == "unknown"


def test_pack_overview_enforces_organization_authorization(client, db, admin, pinlab_org):
    other_org = Organization(slug="other-org", name="Other Org", kind="agency")
    db.add(other_org)
    db.flush()
    create_user(
        db,
        "viewer@example.com",
        "viewer",
        organization=pinlab_org,
        organization_role=OrganizationRole.viewer,
    )
    gateway = Gateway(gateway_id="GW-OTHER", name="Other gateway", organization_id=other_org.id)
    battery = _battery(db, other_org, admin, "OTHER-PACK-1")
    db.add(gateway)
    db.flush()
    _assignment(db, gateway, battery, 0)
    _sample(db, other_org, gateway, battery, 0, "other-1")
    db.commit()

    login(client, "viewer@example.com")
    response = client.get("/api/v1/telemetry/packs")
    assert response.status_code == 200, response.text
    assert response.json() == []

    client.cookies.clear()
    assert client.get("/api/v1/telemetry/packs").status_code == 401


def test_pack_overview_excludes_unassigned_and_ignores_unverified_samples(admin_client, db, admin, pinlab_org):
    gateway = Gateway(gateway_id="GW-000003", name="Slot gateway", organization_id=pinlab_org.id)
    battery = _battery(db, pinlab_org, admin, "PL-APESS-0005")
    db.add(gateway)
    db.flush()
    _assignment(db, gateway, battery, 0)
    sample = _sample(db, pinlab_org, gateway, battery, 0, "sim-1")
    sample.source = "SIMULATED"
    db.commit()

    response = admin_client.get("/api/v1/telemetry/packs?gateway_id=GW-000003")
    assert response.status_code == 200, response.text
    rows = response.json()
    assert len(rows) == 1
    assert rows[0]["has_real_telemetry"] is False
    assert rows[0]["sample"] is None
    assert rows[0]["latest_any_source"] == "SIMULATED"
