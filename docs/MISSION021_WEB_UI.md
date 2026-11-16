# Mission 021 — Web UI Integration

- **Status:** Implemented and browser-tested against the isolated Mission 021 backend; not deployed.
- **Branch:** `mission-021-web`
- **Base:** `8a072be` (`main`)
- **Production:** unchanged.
- **Backend pairing:** `mission-021-backend` (`20ae8dd`) in the local integration test.

## Battery Detail identity card

The Battery Detail page now shows a read-only **Device & BMS** card:

- Gateway ID
- Gateway HW Version
- Gateway FW Version
- BMS Serial Number
- BMS HW Version
- BMS FW Version
- Connection state and last-seen time

Missing or null values render as `Unknown`. The card uses the authorized
`GET /api/v1/batteries/{id}/device-identity` endpoint; it does not bypass the
existing Battery/Organization authorization.

## Screen presence

`BatteryPresence` creates one random session per Battery Detail mount and sends:

- `active=true` immediately when the page is visible;
- a heartbeat every 15 seconds while visible;
- `active=false` when hidden, unmounted, navigated away, or page-hidden.

The backend receives the session through the existing authenticated API and
publishes the `battery_view` MQTT command. The Web App never connects directly
to MQTT.

The UI does not treat visibility or hidden controls as a security boundary;
the backend remains authoritative.

## Tests

- Web tests: **23/23 PASS**.
- Production build: **PASS**.
- Browser integration against temporary backend and MQTT broker:
  - identity card renders persisted gateway/BMS identity;
  - desktop/mobile no horizontal overflow;
  - two concurrent viewer pages create `viewer_sessions=2`;
  - closing one viewer keeps the other active;
  - closing the last viewer publishes `active=false`;
  - heartbeat commands were received by the simulated gateway;
  - console errors: 0.

Screenshots:

- `docs/mission021/identity-desktop.png`
- `docs/mission021/identity-mobile-390.png`

## Limitations

- Firmware support for the commands topic and identity publication is not part
  of this branch.
- Real ESP32 live 5-second sampling and lease expiry remain BLOCKED until
  firmware and broker ACL/credentials are available.
