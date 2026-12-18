# Production release manifest — rc-129d65c

Release candidate: **`rc-129d65c`**
Source: `main` @ `129d65cee2e1a2e3438cadde9222bf849de85ba8` (PR #6)
Previous release: `rc-6f6caeb` (archived manifest:
`deploy/release/history/RELEASE-MANIFEST-rc-6f6caeb-20261117.md`)
Firmware: unchanged, flashed build `053e33f` — **no flash in this release**
Contract: `m021-wire-v1` (fixture sha256 `544766ee…`)
Deployed: 2026-12-18 08:05–08:06 UTC

## Services and images

| Service | Before | After | Action |
|---|---|---|---|
| backend | `pinlab-app-backend:rc-6f6caeb` | `pinlab-app-backend:rc-129d65c` | recreate, `--no-deps` |
| frontend | `pinlab-app-frontend:rc-6f6caeb` | `pinlab-app-frontend:rc-129d65c` | recreate, `--no-deps` |
| MQTT consumer (`pinlab-prod-mqtt-ingest`) | `pinlab-app-mqtt-consumer:rc-6f6caeb` | `pinlab-app-mqtt-consumer:rc-129d65c` | replace container |
| db | `postgres:17-alpine`, revision `b2c3d4e5f6a7` | unchanged | no migration |
| broker | unchanged | unchanged | ACL unchanged |

Image digests:
- backend / consumer: `sha256:66062d1c5b2a4570f99409b7d96ce1dc13905a72cce7a6502644aeb9ddb29e13`
- frontend: `sha256:2a214f4184acab62e6e27d4b069ad30b3cb71e8d6a93cb32dc80bd74967522de`

Compose files now resolve from the canonical repository:
- `/home/picopiece/PinLab/Projects/BatteryLifecycleApp/docker-compose.yml`
- `/home/picopiece/PinLab/Projects/BatteryLifecycleApp/deploy/release/consumer.compose.yml`

Images are pinned per service (`BACKEND_IMAGE_TAG`, `FRONTEND_IMAGE_TAG`;
consumer via `CONSUMER_IMAGE_TAG`). `deploy/release/preflight.sh` refuses to run
if backend/frontend resolves to `:latest`.

## Database and ACL

- No migration: schema stays `b2c3d4e5f6a7`.
- Rollback is application-only. Do not downgrade/drop the database.
- Pre-deploy backup:
  `/home/picopiece/PinLab/backups/battery-lifecycle-app/deploy-129d65c-20261218T150542`
  - dump: `db.dump`, sha256 `285eaa57c9cd99a25c3b3ff203ce2df301eb7bde2805a481fd3787c2e779d245`
  - restore TOC check: 202 entries
  - `.env`, previous compose files and manifest backed up under `config/` (mode 600).
- ACL unchanged:
  `deploy/mqtt-dev/acl` sha256 `924130e25d00998d166e849f36a528993872263b16a7ca4ec971a1637a1afbd4`.

## Verification

- Backend tests: 80 passed
- Frontend tests: 23 passed; production build PASS
- Preflight: `preflight OK` (`backend`/`frontend` = `rc-129d65c`)
- Mission 019A production E2E: 5/5 PASS
- Mission 018.2 production E2E: 5/5 PASS with live-voltage tooltip check
- Identity/mobile smoke: gateway `GW-000001` identity visible, MAC visible,
  `REAL_BMS` latest with 16 cells, 390 px overflow 0, 0 console errors
- Presence endpoint returned HTTP 200; telemetry returned to 30 s cadence after
  short LIVE burst
- Post-deploy soak: ~17 minutes; backend/frontend/consumer restart count 0;
  health stayed OK; telemetry continued (`max_id` 146917 → 146962 at final check)
- Evidence: `/home/picopiece/PinLab/backups/battery-lifecycle-app/smoke-129d65c-20261218T150727`
  and soak logs under `/home/picopiece/PinLab/backups/battery-lifecycle-app/`

## Rollback (application-only)

Rollback images are retained:
- `pinlab-app-backend:rc-6f6caeb`
- `pinlab-app-frontend:rc-6f6caeb`
- `pinlab-app-mqtt-consumer:rc-6f6caeb`

Use the canonical restart script with explicit previous tags:

```bash
cd /home/picopiece/PinLab/Projects/BatteryLifecycleApp
BACKEND_IMAGE_TAG=rc-6f6caeb FRONTEND_IMAGE_TAG=rc-6f6caeb \
CONSUMER_IMAGE_TAG=pinlab-app-mqtt-consumer:rc-6f6caeb \
  deploy/release/restart-app.sh
```

Then verify health, telemetry ingestion, and UI. Schema remains
`b2c3d4e5f6a7`; no automatic `alembic downgrade` and no DB restore unless a
separate data-incident decision requires it.

## Operational notes

- `deploy/release/restart-app.sh` now derives its root from its own location,
  reads image tags from environment or `.env`, validates tags, and recreates
  backend, frontend, and consumer from the canonical repository.
- `deploy/release/rotate-db-password.sh` uses the same canonical paths and
  restart script.
- Historical release manifests are kept under `deploy/release/history/`.
- Secret values are never recorded in this manifest.
