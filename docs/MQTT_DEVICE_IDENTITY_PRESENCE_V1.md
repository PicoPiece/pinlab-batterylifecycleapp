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
Example: `backend/app/mqtt/schema/identity-v1.simulated.json`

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
- `gateway_id` must match the topic segment.
- Missing, `null` or empty fields mean **Unknown**; the firmware must not invent
  hardware/firmware values.
- The backend preserves previously known values when a later identity message
  omits a field. A later non-empty value updates the stored value.
- Gateway identity and connected-BMS identity are stored separately.
- Gateway identity is unique by gateway; BMS identity is unique by the
  connected BMS serial when known.
- `last_seen` is optional; if missing, the server receive time is used.
- `identity_source` is a descriptive string (for example `gateway_boot`,
  `periodic`, `bms_connected`).

## Battery View Command v1

The backend publishes to the existing commands topic:

```json
{
  "schema_version": 1,
  "command": "battery_view",
  "command_id": "UUID",
  "gateway_id": "GW-000001",
  "battery_id": 17,
  "active": true,
  "viewer_sessions": 1,
  "lease_seconds": 45,
  "heartbeat_seconds": 15,
  "sent_at": "2026-11-16T10:00:00Z"
}
```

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
