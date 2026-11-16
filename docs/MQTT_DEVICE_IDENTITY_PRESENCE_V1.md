# MQTT Device Identity & Battery View Contract v1

**Status:** Development contract for Mission 021; firmware implementation is
owned by the firmware agent. No existing production topic is renamed.

## Topics

| Direction | Topic | QoS |
|---|---|---:|
| Gateway → Backend | `pinlab/v1/gateways/{gateway_id}/identity` | 1 |
| Gateway → Backend | `pinlab/v1/gateways/{gateway_id}/telemetry` | 1 |
| Backend → Gateway | `pinlab/v1/gateways/{gateway_id}/commands` | 1 |

The identity message is a retained/boot and periodic message. It may be sent on
boot, BMS connection, firmware change and periodically while connected.

## Identity v1

Schema: `backend/app/mqtt/schema/identity-v1.schema.json`  
Examples: `backend/app/mqtt/schema/identity-v1.simulated.json` (legacy flat shape),
`backend/tests/fixtures/mqtt/identity-v1.firmware.json` (verbatim firmware document).

The canonical wire format is the gateway firmware document; the flat document
below is still accepted for backward compatibility.

### Firmware shape (canonical)

```json
{
  "schema_version": 1,
  "gateway": {
    "gateway_id": "GW-000001",
    "mac": "28:84:85:87:db:ec",
    "hardware_model": "Waveshare ESP32-S3-RS485-CAN",
    "hardware_revision": "2.2",
    "firmware_version": "0.3.0-dev",
    "firmware_commit": "22b37ef"
  },
  "bms": {
    "present": true,
    "device_type": "bms",
    "serial": "515015440186P",
    "protocol": "PYLON_485",
    "versions_raw": "503136",
    "sysinfo_raw": null
  },
  "measured_at": "2026-11-16T15:35:00Z",
  "time_quality": "gateway_ntp",
  "updated_ms": 15938,
  "generation": 1
}
```

The backend normalizes this shape: the root `gateway_id` is derived from the
topic (and must agree with `gateway.gateway_id` when both are present),
`bms.serial` maps to the internal `serial_number`, `bms.device_type` to `type`,
and `bms.{hardware_version, firmware_version, protocol}` map to their internal
counterparts. Diagnostic extras (`*_source`, `versions_raw`, `sysinfo_raw`,
`capabilities`, `measured_at`, `time_quality`, `updated_ms`, `generation`) are
accepted and kept only in `raw_payload`; they are not exposed by the API.

`identity_source` defaults to `gateway_mqtt` when the document does not carry
one, and `last_seen_at` is taken from the server receive time.

### Legacy flat shape (still accepted)

```json
{
  "schema_version": 1,
  "gateway_id": "GW-000001",
  "identity_source": "gateway_boot",
  "last_seen": "2026-11-16T10:00:00Z",
  "gateway": {
    "mac": "AA:BB:CC:DD:EE:01",
    "hardware_model": "Waveshare ESP32-S3-RS485-CAN",
    "hardware_revision": "rev-A",
    "firmware_version": "0.6.0",
    "firmware_commit": "abc1234"
  },
  "connected_device": {
    "type": "BMS",
    "serial_number": "BMS-SERIAL-001",
    "hardware_version": "P16S100A-HW",
    "firmware_version": "BMS-1.2.3",
    "protocol": "PYLON_485"
  }
}
```

### Rules

- `schema_version` must be `1`.
- A root `gateway_id` or `gateway.gateway_id` must be present; the resolved id
  must match the topic segment.
- Missing, `null` or empty fields mean **Unknown**; the firmware must not invent
  hardware/firmware values.
- The backend preserves previously known values when a later identity message
  omits a field. A later non-empty value updates the stored value.
- Gateway identity and connected-BMS identity are stored separately.
- Gateway identity is unique by gateway; BMS identity is unique by the
  connected BMS serial when known.
- `last_seen` is optional; if missing, the server receive time is used.
- `identity_source` is a descriptive string (for example `gateway_boot`,
  `gateway_mqtt`, `periodic`, `bms_connected`).

## Battery View Command v1

The backend publishes to the existing commands topic. The payload follows the
gateway `command_dispatcher` contract (`type`, `session_id`, `active`,
optional `lease_ms` / `request_id`); legacy backend fields are kept.

```json
{
  "schema_version": 1,
  "type": "battery_view",
  "command": "battery_view",
  "command_id": "UUID",
  "request_id": "UUID",
  "gateway_id": "GW-000001",
  "battery_id": 17,
  "session_id": "7f3c1a2d-...",
  "active": true,
  "viewer_sessions": 1,
  "lease_ms": 45000,
  "lease_seconds": 45,
  "heartbeat_seconds": 15,
  "sent_at": "2026-11-16T10:00:00Z"
}
```

`session_id` is the presence session that triggered the change; the same
`session_id` is sent with `active=false` when the last viewer closes.
`lease_ms` is the lease in milliseconds (the firmware clamps it to 300000 ms).

### Firmware behavior

- On `active=true`: switch RS485 sampling to **LIVE 5 seconds**.
- Every valid heartbeat refreshes the lease to 45 seconds.
- On `active=false`: switch to **NORMAL 30 seconds** only when
  `viewer_sessions` is zero.
- If no valid heartbeat arrives for 45 seconds: return to NORMAL 30 seconds
  automatically. A reconnect or backend restart must not leave a permanent
  LIVE lease.
- A multi-viewer session is represented by `viewer_sessions`; the Web App
  heartbeats every 15 seconds while visible.
- Unknown commands/fields must be ignored safely; never execute arbitrary
  control actions.

## Broker ACL / delivery requirement

The current production ACL backup contains only:

```text
pinlab-ingest: read pinlab/v1/gateways/+/telemetry
gw-000001:    write pinlab/v1/gateways/GW-000001/telemetry
```

To deliver this contract in production, the operator must approve ACL and
credential additions for:

- backend command publisher: `write pinlab/v1/gateways/+/commands`
- gateway: `read pinlab/v1/gateways/GW-000001/commands`
- gateway: `write pinlab/v1/gateways/GW-000001/identity`
- ingest consumer: `read pinlab/v1/gateways/+/identity`

No production ACL or credential was changed by Mission 021.
