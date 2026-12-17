# Mission 021 — MQTT Delivery Investigation

**Status:** Broker authorization is the first blocker for real command delivery.  
**Production broker changes:** none.  
**Operator approval:** required before adding command/identity ACL or credentials.

## 1. Available ACL evidence

The production ACL artifact available on the server contains only:

```text
pinlab-ingest: read  pinlab/v1/gateways/+/telemetry
gw-000001:     write pinlab/v1/gateways/GW-000001/telemetry
```

It has no entry for:

- backend command publishing to `.../commands`
- gateway consuming `.../commands`
- gateway publishing `.../identity`
- consumer reading `.../identity`

## 2. Independent production-side probe

A read-only probe using the configured backend consumer client subscribed to
`pinlab/v1/gateways/+/commands` with QoS 1. Result:

```text
connect=Success
suback=Granted QoS 1
messages=0
```

The broker accepted the subscription but no command messages were available.
This alone does not prove all delivery behavior; it confirms that the currently
provisioned path has no command traffic and no visible command-read permission.

## 3. Isolated broker delivery test

A temporary Mosquitto broker was started outside the production Compose project
with explicit test ACLs for:

- `pinlab-ingest` read identity + write commands
- `gw-000001` write identity + read commands

Independent simulated gateway subscriber result:

```text
gw connect rc Success
pub rc 0 is_published True
gw received pinlab/v1/gateways/GW-000001/commands {"test":"delivery"}
received_count 1
```

This confirms the topic spelling, QoS 1 path, client IDs and subscriber behavior
work when ACL explicitly permits delivery. The payload parser test was performed
with the actual `battery_view` command through the backend API; the simulated
gateway received:

```text
active=true, viewer_sessions=1
active=true, viewer_sessions=2
active=false, viewer_sessions=0
```

## 4. Conclusion

Do not change firmware parsing first. The server-side blockers are:

1. No approved backend command-publisher credential/ACL.
2. No gateway ACL to read commands.
3. No gateway ACL to publish identity.
4. No consumer ACL to read identity.

The application code is ready to use a single reused command client. Production
delivery cannot be claimed until the operator approves the ACL/credential
additions documented in `MQTT_DEVICE_IDENTITY_PRESENCE_V1.md`.

## 5. Client IDs and connection reuse

- Ingest consumer: existing configured client ID; subscribes telemetry and
  identity.
- Command publisher: `MQTT_COMMAND_CLIENT_ID` (default
  `pinlab-command-publisher`), a single process-level paho client.
- No MQTT connection is created per heartbeat.
- The publisher uses `loop_start()` and paho reconnect handling.
