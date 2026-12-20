# Mission 035 — Identity-v2 Per-Slot BMS Identity (App)

**Date:** 2026-12-20
**Repository:** `BatteryLifecycleApp`
**Branch:** `mission-033-multi-battery-telemetry` (code commit `2cff60e`)
**Contract:** `identity-multibms-v2`
**Status:** implemented, migrated, deployed as `rc-2cff60e`, E2E PASS.

## 1. Scope

Consume gateway identity-v2 (`schema_version: 2`, per-slot BMS identities
produced automatically by firmware from RS485 sweep + BLE PACK_INFO/CELL_INFO
matching) and show verified serial/model/software/BLE MAC/RS485 address per
Battery Passport. Identity-v1 remains accepted for backward compatibility.

## 2. Backend

- New strict schema `backend/app/mqtt/schema/identity-v2.schema.json`
  (SHA-256 `8ccb3294…`), fixture
  `backend/tests/fixtures/mqtt/identity-v2.firmware.json` (SHA-256 `5bfc870c…`).
- `app/mqtt/contract.py`: selects identity-v2 schema when
  `schema_version == 2`; normalizes `packs` list + `last_seen` from
  `measured_at`; v1 path unchanged.
- New model `BmsSlotIdentity` (`bms_slot_identities`, unique
  `(gateway_id, battery_slot)`) and migration
  `d4e5f6a7b8c9_identity_v2_slot_identity.py` (down_revision `b2c3d4e5f6a7`).
- `app/mqtt/ingest.py`: v2 ingests gateway identity + upserts one slot identity
  per `bms[]` entry; null values do not overwrite known values; `slot_count`
  added to ingest result. v1 legacy `BmsIdentity` path unchanged.
- `app/device_identity.py`: `GET /api/v1/batteries/{id}/device-identity` uses the
  slot identity for the battery assignment slot (by `gateway_id`,
  `battery_slot`), falling back to legacy single-BMS identity when absent.
  `BmsIdentityRead` extended with `model`, `software`, `ble_mac`,
  `rs485_address`, `identity_verified` (optional/null-safe).
- Tests: `backend/tests/test_identity_v2.py` (4 tests: fixture validation +
  ingest, API per-slot identity, null-preservation/update, wrong gateway/strict
  schema). Full backend suite **88 passed**.

## 3. Frontend

- `types.ts` `BmsIdentity` extended optional fields.
- `DeviceIdentityCard` displays BMS model, software, BLE MAC, RS485 address and
  Identity verified (Yes/No) when present; existing serial/HW/FW/unknown
  fallbacks preserved. i18n vi/en keys added.
- Frontend suite **29 passed**; `npm run build` PASS.
- E2E `frontend/e2e/mission035-identity-v2.mjs`: **4/4 PASS** against
  production — Battery 17/18/19 identity cards show:
  - `PL-APESS-0001` slot 0: serial `315815320191P`, MAC `24:86:02:6a:20:aa`, ADR 2
  - `PL-APESS-0002` slot 1: serial `315815210248P`, MAC `7c:3e:82:aa:fe:f6`, ADR 3
  - `PL-APESS-0003` slot 2: serial `315815320029P`, MAC `24:86:02:69:9d:4e`, ADR 4
  model P16S200A, software `P16S200A-31581-2.30/2.00`, verified; 0 console errors.

## 4. Deployment / rollback

- Pre-migration backup:
  `~/PinLab/backups/battery-lifecycle-app/m035-identityv2-20261220T021043Z/`
  (`db.dump` sha256 `6439bcfc…`, `.env`, compose, container digests).
- Migration `alembic upgrade head` → `d4e5f6a7b8c9` applied successfully.
- Images `pinlab-app-backend:rc-2cff60e`, `pinlab-app-frontend:rc-2cff60e`,
  `pinlab-app-mqtt-consumer:rc-2cff60e`; `.env` tags updated; restart-app
  preflight OK; backend/frontend/consumer healthy, 0 restarts.
- Rollback application: previous `rc-c917fff` images retained:
  ```bash
  BACKEND_IMAGE_TAG=rc-c917fff FRONTEND_IMAGE_TAG=rc-c917fff \
  CONSUMER_IMAGE_TAG=pinlab-app-mqtt-consumer:rc-c917fff \
    deploy/release/restart-app.sh
  ```
  Schema column/table `bms_slot_identities` is additive; Alembic downgrade
  `b2c3d4e5f6a7` drops it if required (prefer restoring DB backup for data).
- Live API verified: all three battery identities return slot serial/model/
  software/MAC/ADR/verified. DB table has 3 rows; gateway identity commit updated.

## 5. Known limitations

- Identity only as accurate as firmware discovery; unverified/missing packs
  return unverified/null fields rather than guesses.
- Hardware version remains unknown/null (SYS_INFO not decoded).
- Automatic discovery firmware supports up to 4 packs (slots 0..3).
- OpenProject write token remains read-only; proposal note updated.

## 6. Evidence

- `~/PinLab/evidence/m032-033/phase5-identityv2-20261220/` (test logs,
  `e2e/e2e-identity-result.json`, screenshots, `MANIFEST.sha256`).

## 7. Passport field sync fix (2026-12-20, commit cf032d5)

User found two missing Passport fields: nominal voltage on new packs and serial
number on all three packs. Root cause: battery records 18/19 were created with
`nominal_voltage_v=NULL`; `Battery.serial_number` stayed NULL because identity-v2
stored serials only in `bms_slot_identities`.

- Backend ingest now also populates `Battery.serial_number` from a verified
  identity-v2 slot serial when the assigned Battery serial is empty (manual
  serials are preserved). Test added in `test_identity_v2.py`.
- Production DB backfilled (backup `m035-passport-fix-20261220T030811Z`,
  `db.dump` sha256 `daa5d2d3…`): serials `315815320191P` (17),
  `315815210248P` (18), `315815320029P` (19); nominal voltage 51.2 V set for
  packs 18/19 (same ES-LV-5 16S LiFePO4 model as pack 17); notes updated.
- Deployed `rc-cf032d5` (backend/frontend/consumer). Identity E2E extended to
  assert Passport serial and 51.2 V visible — 4/4 PASS.
- Nominal capacity for packs 18/19 intentionally still NULL (existing pack 17
  nominal 100 Ah conflicts with BMS full ~279-295 Ah; not guessed).
