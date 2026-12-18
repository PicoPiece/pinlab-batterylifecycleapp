# M021A production release manifest

Release candidate: **`rc-6f6caeb`** (app `integration/mission-021` @ `6f6caeb`)
Firmware: unchanged, flashed build from `053e33f` — **no flash in this release**
Contract: `m021-wire-v1` (fixture sha256 `544766ee…`)

## Services and images

| Service | Before | After | Action |
|---|---|---|---|
| backend | `pinlab-app-backend:rc-933d8d6` | `pinlab-app-backend:rc-6f6caeb` | recreate, `--no-deps` |
| frontend | `pinlab-app-frontend:rc-c467f77` | `pinlab-app-frontend:rc-6f6caeb` | recreate, `--no-deps` |
| MQTT consumer (`pinlab-prod-mqtt-ingest`) | `pinlab-app-mqtt-consumer:rc-mqtt-2f068da` | `pinlab-app-mqtt-consumer:rc-6f6caeb` | replace container |
| db | `postgres:17-alpine` | unchanged | migration only |
| broker | unchanged | unchanged | ACL +1 line, SIGHUP |

Images are pinned **per service** (`BACKEND_IMAGE_TAG`, `FRONTEND_IMAGE_TAG`), so
deploying or rolling back one service cannot change the other. `deploy/release/
preflight.sh` refuses to run if any service resolves to `:latest`.

## Database

- Migration: `f6a7b8c9d0e1 → b2c3d4e5f6a7`, **additive only** (3 new tables).
- Forward-compatible: the previous backend/frontend ignore the new tables.
- **Rollback is application-only.** No automatic `alembic downgrade`; no DB restore
  unless a data incident requires it (separate decision).
- Pre-release backup: `backups/pinlab-app/m021a-release-20261117T004525/db.dump`
  (2.3 MB, sha256 `eca12ca094414711d9d3d65747f54d08da88a9c68d45afa43a0ba41ba0533fe0`).

## ACL change (exactly one line)

```diff
 user pinlab-prod-ingest
 topic read pinlab/v1/gateways/+/telemetry
+topic read pinlab/v1/gateways/+/identity
```

- Backup: `backups/mqtt-acl/20261117T004950-release/acl.before-identity-read`
  (sha256 `9521e610…`, identical to the live file before the edit).
- The current ACL already contains the M021A gateway identity/commands entries and
  the two E2E credentials; this release **adds one line** and removes nothing.
- Never restore the pre-M021A ACL (7 non-blank lines) as part of a rollback.

## Rollback (application-only)

```bash
cd ~/PinLab/worktrees/pinlab-release-m021a
APP_IMAGE_TAG=rc-c467f77 BACKEND_IMAGE_TAG=rc-933d8d6 FRONTEND_IMAGE_TAG=rc-c467f77 \
  docker compose up -d --no-deps backend
APP_IMAGE_TAG=rc-c467f77 BACKEND_IMAGE_TAG=rc-933d8d6 FRONTEND_IMAGE_TAG=rc-c467f77 \
  docker compose up -d --no-deps frontend
CONSUMER_IMAGE_TAG=pinlab-app-mqtt-consumer:rc-mqtt-2f068da \
  docker compose -f deploy/release/consumer.compose.yml up -d
# ACL: only if the identity-read line causes a problem
cp ~/PinLab/backups/mqtt-acl/20261117T004950-release/acl.before-identity-read \
   ~/PinLab/Projects/BatteryLifecycleApp/deploy/mqtt-dev/acl
docker kill -s HUP pinlab-mqtt-dev-broker-1
```

The schema stays at `b2c3d4e5f6a7` after an application rollback.

## Consumer configuration captured before replacement

| Field | Value |
|---|---|
| image | `pinlab-app-mqtt-consumer:rc-mqtt-2f068da` |
| command | `python -m app.mqtt_consumer` |
| user / workdir | `appuser` / `/app` |
| restart | `unless-stopped` |
| networks | `pinlab-app-network`, `pinlab-mqtt-dev-net` |
| binds / labels | none |
| logging | `json-file` |
| env keys | `MQTT_PASSWORD`, `DATABASE_URL`, `COOKIE_SECURE`, `MQTT_BROKER_HOST`, `MQTT_BROKER_PORT`, `MQTT_TRANSPORT`, `MQTT_USERNAME`, `MQTT_ALLOW_SIMULATED`, `TELEMETRY_RETENTION_DAYS`, `SECRET_KEY`, `ENVIRONMENT`, `ENABLE_DOCS`, `CORS_ORIGINS`, `MQTT_CLIENT_ID` |

Secret values are **not** recorded here; they are copied into a mode-600 env file at
deploy time and deleted afterwards.
