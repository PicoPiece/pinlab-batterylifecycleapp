# Mission 033 — Multi-Battery Telemetry & Live Packs UI

**Date:** 2026-12-19
**Repository:** `BatteryLifecycleApp`
**Branch:** `mission-033-multi-battery-telemetry` (base `main` @ `5aecb98`)
**Contract:** `multi-battery-telemetry-v1` (reuses `telemetry-v1` unchanged)
**Status:** implemented, deployed as `rc-c917fff`, E2E PASS — owner acceptance pending.

## 1. Scope

Consume the three-pack telemetry published by gateway `GW-000001` (Mission 032)
and plot it on the web app:

- slot 0 → `PL-APESS-0001` (existing battery 17, RS485 ADR 2)
- slot 1 → `PL-APESS-0002` (new battery 18, RS485 ADR 3)
- slot 2 → `PL-APESS-0003` (new battery 19, RS485 ADR 4)

The wire format was not changed: `telemetry-v1` already carries
`battery_slot` 0..15 and the backend already resolves
`GatewayBatteryAssignment(gateway_id, battery_slot)`. No migration was needed.

## 2. Backend

- New authorized read endpoint `GET /api/v1/telemetry/packs` (optional
  `?gateway_id=`), in `backend/app/routers/telemetry_fleet.py`.
  Returns `TelemetryLatestRead[]` for active gateway assignments visible to the
  current access context, sorted by `(gateway_id, battery_slot)`, reusing
  `latest_telemetry()` so freshness/source/authorization are identical to the
  per-battery dashboard.
- Assigned packs without any sample are returned with `sample=null` and
  connectivity `unknown`; unverified simulated samples never populate `sample`.
- Tests: `backend/tests/test_multi_battery_packs.py` (4 tests: slot ordering +
  latest samples, empty slot, org authorization + 401, simulated exclusion).
  Full backend suite: **84 passed** (container `pinlab-app-backend:rc-129d65c`
  runtime, SQLite test DB).

### Data setup (production DB, backed up first)

- Backed up production PostgreSQL before any write
  (`~/PinLab/backups/battery-lifecycle-app/m032-033-20261219T155635Z/`,
  `db.dump` sha256 `ea4454ed…`), plus `.env` and compose files.
- Inserted two Passport records:
  - id 18 `PL-APESS-0002`, APESS / ES-LV-5 / LiFePO4, `in_service`,
    `specification_status=partial`, `classification=real`, org 1, serial null
    (not invented; BLE serial mapping unconfirmed).
  - id 19 `PL-APESS-0003`, same template for address 4.
- Inserted active `GatewayBatteryAssignment` rows for `GW-000001` slots 1 and 2
  (slot 0 → battery 17 already existed).
- Rollback SQL/record: see `db_assign_slots.log` in the Mission 032/033 evidence
  directory; production backup is the authoritative rollback.

## 3. Frontend

- New nav entry **Live packs / Pin trực tiếp** → route `/live`
  (`frontend/src/pages/LivePacksPage.tsx`).
- Page content:
  - summary strip: gateway ID, online packs, combined current, average SOC;
  - one card per assigned slot (slot badge, asset ID, connectivity badge,
    measured time/freshness, SOC, voltage, current, cell delta, capacity,
    max temperature, min/max cell, links to Analytics and Passport);
  - four comparison charts using the existing `TelemetryChart`
    (SOC %, pack voltage V, pack current A, cell delta mV) with one series per
    pack and range selector 1h / 24h / 7d.
- `frontend/src/components/telemetry/multiPackUtils.ts` aligns the three pack
  histories onto one bucket grid (raw 1h data → 60s buckets, otherwise the API
  bucket size), averaging samples per bucket and leaving missing buckets null
  instead of inventing values.
- `frontend/src/components/PackPresence.tsx`: while `/live` is visible it opens
  one presence session per assigned battery (heartbeat 15s, cleanup on
  hide/unmount) so the backend publishes `battery_view` commands and the gateway
  runs in LIVE 5s mode during viewing; returns to NORMAL 30s when closed.
- Automatic refresh: latest data every 5s while visible; history every 20s;
  manual Refresh button. Stale/offline state comes from the backend
  connectivity model.
- i18n vi + en keys under `live.*` and `nav.live`.
- Tests: `frontend/src/tests/multiPack.test.ts` (bucket alignment/averaging/
  nulls) and `PackPresence.test.tsx` (3 sessions + heartbeat + cleanup).
  Full frontend suite: **29 passed**; `npm run build` PASS.

## 4. Deployment (2026-12-19, prototype release)

- Built images from the mission branch at code commit `c917fff`:
  `pinlab-app-backend:rc-c917fff`, `pinlab-app-frontend:rc-c917fff`,
  `pinlab-app-mqtt-consumer:rc-c917fff` (same backend image tag).
- Updated canonical `BatteryLifecycleApp/.env` image tags; ran
  `deploy/release/restart-app.sh` with preflight validation. Containers
  recreated healthy; no DB migration. Final full suites: backend 84 passed,
  frontend 29 passed + production build PASS.
- Previous release `rc-129d65c` images retained for rollback:
  ```bash
  cd /home/picopiece/PinLab/Projects/BatteryLifecycleApp
  BACKEND_IMAGE_TAG=rc-129d65c FRONTEND_IMAGE_TAG=rc-129d65c \
  CONSUMER_IMAGE_TAG=pinlab-app-mqtt-consumer:rc-129d65c \
    deploy/release/restart-app.sh
  ```
  Rollback is application-only; DB rows 18/19 and assignments are additive and
  can remain or be removed with the backup as reference.

## 5. E2E evidence

`frontend/e2e/mission033-live-packs.mjs` run against production
`https://pinlab-app.picopiece.com` after firmware Mission 032 deployment:

- /live renders 3 slot cards `PL-APESS-0001/2/3` with REAL_BMS values.
- `/api/v1/telemetry/packs` returns slots 0/1/2, all REAL_BMS.
- 4 comparison charts render with 3 aligned series; range switch to 24h fetches
  history for batteries 17/18/19.
- Opening Analytics for new battery 18 works.
- 390 px layout has no horizontal overflow; 0 console/page errors.
- Results + screenshots in `~/PinLab/evidence/m032-033/phase3-20261219/e2e/`.

## 6. Known limitations

- BLE serial ↔ RS485 address mapping remains unresolved; Passport serials for
  `PL-APESS-0002/0003` are intentionally null. Identity-v1 still describes one
  BMS identity; multi-BMS identity was deferred (documented in the contract).
- `design_capacity` is not present in telemetry-v1 (only remaining/full).
- LivePacksPage triggers LIVE mode via three presence sessions; the gateway
  polls sequentially so each round takes ~3.5 s, within the 5 s LIVE interval.
- Slot 0 Passport keeps its original `confirmed` spec; new records are `partial`.
