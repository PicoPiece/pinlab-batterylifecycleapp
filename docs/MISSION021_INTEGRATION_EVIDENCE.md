# Mission 021 — Integration Evidence

**Date:** 2026-11-16  
**Environment:** isolated temporary backend + temporary Mosquitto broker + simulated gateway.  
**Production:** untouched.

## Identity

Simulated gateway published an `identity-v1` payload for `GW-000001`. Consumer log:

```text
Identity stored gateway=GW-000001 gateway_identity_id=1 bms_identity_id=1
```

Authorized API response summary:

```json
{
  "battery_id": 1,
  "asset_id": "M021-BATTERY-001",
  "gateway_id": "GW-000001",
  "gateway": {
    "hardware_model": "Waveshare ESP32-S3-RS485-CAN",
    "hardware_revision": "rev-A",
    "firmware_version": "0.6.0",
    "firmware_commit": "abc1234"
  },
  "bms": {
    "serial_number": "BMS-SERIAL-001",
    "device_type": "BMS",
    "hardware_version": "P16S100A-HW",
    "firmware_version": "BMS-1.2.3",
    "protocol": "PYLON_485"
  }
}
```

## Presence commands observed by simulated gateway

```text
active=true  viewer_sessions=1
active=true  viewer_sessions=2
active=false viewer_sessions=0
```

The command payload includes:

```json
{
  "schema_version": 1,
  "command": "battery_view",
  "lease_seconds": 45,
  "heartbeat_seconds": 15
}
```

## Browser integration

- Identity card rendered all requested fields.
- Desktop and 390px mobile screenshots captured.
- Two concurrent browser viewers produced `viewer_sessions=2`.
- One viewer closing produced no `active=false` command while the second was
  still active.
- The final viewer close produced `active=false`, `viewer_sessions=0`.
- Heartbeat requests continued while the page was visible.
- Console errors: 0.
- Horizontal overflow: 0 at desktop and mobile widths.

## Test totals

- Backend: 71 passed.
- Web: 23 passed.
- Web build: PASS.
- Alembic upgrade on isolated SQLite: PASS to `b2c3d4e5f6a7`.

## Not verified / blocked

- Actual ESP32 firmware publishing identity.
- Actual ESP32 receiving commands and switching to LIVE 5 seconds.
- Actual 45-second firmware lease expiry.
- Actual RS485 sample cadence.
- Production broker command/identity delivery (ACL/credential approval absent).
