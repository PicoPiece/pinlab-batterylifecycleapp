# Mission 021 — Server Integration Report

**Status:** **PARTIAL — implementation and simulated integration PASS; real ESP32 E2E BLOCKED by firmware/ACL prerequisites.**  
**Date:** 2026-11-16  
**Branches:** `mission-021-backend`, `mission-021-web` (isolated branches in the existing repository)  
**Production:** unchanged. No deployment, merge or production ACL/credential change.

## 1. Repository discovery

The server currently has one application repository:

```text
/home/picopiece/PinLab/Projects/BatteryLifecycleApp
```

It contains both `backend/` and `frontend/`. No separate Backend or Web App
repository exists on this server. To preserve isolation, changes are committed
on separate local branches (`mission-021-backend` and `mission-021-web`).

## 2. Device identity

Implemented:

- MQTT identity topic ingestion: `pinlab/v1/gateways/{gateway_id}/identity`
- Versioned JSON Schema `identity-v1`
- Separate gateway and connected-BMS identity persistence
- Null/unknown preservation; no invented hardware or firmware values
- Upsert by gateway and BMS serial; no duplicate current records
- Authorized API: `GET /api/v1/batteries/{id}/device-identity`
- Battery Detail identity card:
  - Gateway ID
  - Gateway HW Version
  - Gateway FW Version
  - BMS Serial Number
  - BMS HW Version
  - BMS FW Version
  - Last seen and connection state
  - Unknown for unavailable values

Database migration: `b2c3d4e5f6a7_mission021_identity_presence.py`

## 3. Screen presence

Implemented:

- Web App creates a unique viewer session per Battery Detail mount.
- Active presence starts when the page is visible.
- Heartbeat every 15 seconds while visible.
- Hidden page sends `active=false`; visible again sends `active=true`.
- Navigation/unmount/pagehide sends `active=false` with keepalive.
- Backend persists viewer sessions and aggregates multiple viewers.
- Backend publishes `battery_view` to the existing commands topic.
- 45-second firmware lease field is included in every command.
- Backend publisher reuses one paho client; no connection per heartbeat.

API:

```text
POST /api/v1/batteries/{id}/presence
{
  "session_id": "uuid",
  "active": true
}
```

Authorization uses the existing Battery/Organization access dependency. An
unauthenticated request returns 401; cross-organization access is denied by the
existing battery resolver.

## 4. Simulated integration evidence

Environment:

- Temporary Mosquitto broker on localhost, isolated from production.
- Temporary SQLite database with Alembic migration `b2c3d4e5f6a7`.
- Revised backend branch code mounted into a temporary container.
- Simulated gateway using the existing development device credential (not
  printed or extracted from ESP32 NVS).

Observed:

- Simulated gateway published identity to
  `pinlab/v1/gateways/GW-000001/identity`.
- Consumer logged `Identity stored gateway=GW-000001 ... bms_identity_id=1`.
- `GET /api/v1/batteries/1/device-identity` returned the gateway and BMS fields.
- Open Battery Detail produced commands with `active=true` and
  `viewer_sessions=1`.
- A second browser viewer produced `active=true`, `viewer_sessions=2`.
- Closing one viewer did not publish `active=false` while the other remained.
- Closing the last viewer published `active=false`, `viewer_sessions=0`.
- Heartbeats were repeated at the configured interval and were delivered to the
  simulated gateway.
- Browser E2E: identity card, desktop/mobile layout, two viewers, heartbeat and
  final close lifecycle PASS; console errors 0.

Representative command observed by the simulated gateway:

```json
{
  "schema_version": 1,
  "command": "battery_view",
  "gateway_id": "GW-000001",
  "battery_id": 1,
  "active": true,
  "viewer_sessions": 2,
  "lease_seconds": 45,
  "heartbeat_seconds": 15,
  "sent_at": "2026-11-16T14:37:50Z"
}
```

## 5. Real ESP32 status — BLOCKED / PARTIAL

Not claimed as real-device PASS:

- Firmware is developed separately and was not modified.
- There is no evidence that current firmware publishes `identity` messages.
- There is no evidence that current firmware subscribes to `commands`.
- Production broker ACL/credential permissions for command/identity delivery
  were not changed and require operator approval.
- Therefore the following acceptance items are blocked:
  - real gateway identity message reaching backend
  - firmware reporting LIVE and actual 5-second RS485 intervals
  - missing-heartbeat lease expiring to NORMAL after 45 seconds
  - real-device reconnect behavior

## 6. MQTT delivery investigation

Available production ACL evidence contains only telemetry permissions:

```text
pinlab-ingest: read pinlab/v1/gateways/+/telemetry
gw-000001:    write pinlab/v1/gateways/GW-000001/telemetry
```

No command write/read or identity read/write permission is present. A
subscriber probe against the configured backend broker received a QoS 1 SUBACK
but no command messages; the simulated broker with explicit command/identity
ACL delivered commands successfully to an independent simulated gateway.
This points to **broker authorization**, not topic spelling or payload parsing,
as the first blocker for real command delivery.

Required operator-approved ACL additions:

```text
backend command publisher: write pinlab/v1/gateways/+/commands
gateway:                    read  pinlab/v1/gateways/{gateway_id}/commands
gateway:                    write pinlab/v1/gateways/{gateway_id}/identity
ingest consumer:            read  pinlab/v1/gateways/+/identity
```

No production ACL or credential was modified during this mission.

## 7. Tests

- Backend: **71 passed** (includes identity, API, presence, auth and existing
  telemetry tests).
- Web App: **23 passed**.
- Frontend production build: **PASS**.
- Alembic upgrade to `b2c3d4e5f6a7`: **PASS** on isolated SQLite.
- Simulated MQTT identity/command integration: **PASS**.
- Real ESP32 E2E: **BLOCKED** (firmware/ACL prerequisites).

## 8. Known limitations

- No real gateway identity message or actual RS485 5-second interval was
  observed.
- No firmware lease-expiry test was possible without firmware support.
- Backend uses a process-local presence serialization lock; a multi-worker API
  deployment would need a shared DB lock/transaction strategy.
- The command publisher has no production credentials yet.
- Static `Unknown` is displayed for missing identity fields.
- No Remote CLI/BLE configuration write was implemented.
