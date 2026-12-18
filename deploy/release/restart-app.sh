#!/usr/bin/env bash
# Recreate the production application services (backend, frontend, MQTT consumer)
# using the canonical repository checkout and current env-driven image tags.
# Used by the rotation script and by normal redeploys.
set -euo pipefail

APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
REL="$APP/deploy/release"
CF="$APP/docker-compose.yml"

env_value() {
  local key="$1"
  [ -f "$APP/.env" ] || return 0
  sed -n "s/^${key}=//p" "$APP/.env" | tail -n 1
}

BACKEND_TAG="${BACKEND_IMAGE_TAG:-$(env_value BACKEND_IMAGE_TAG)}"
FRONTEND_TAG="${FRONTEND_IMAGE_TAG:-$(env_value FRONTEND_IMAGE_TAG)}"
APP_TAG="$(env_value APP_IMAGE_TAG)"
BACKEND_TAG="${BACKEND_TAG:-$APP_TAG}"
FRONTEND_TAG="${FRONTEND_TAG:-$APP_TAG}"
CONSUMER_TAG="${CONSUMER_IMAGE_TAG:-pinlab-app-mqtt-consumer:${BACKEND_TAG}}"

for tag in "$BACKEND_TAG" "$FRONTEND_TAG" "$CONSUMER_TAG"; do
  case "$tag" in
    ""|*:latest)
      echo "REFUSING: unresolved or latest image tag: '${tag:-<empty>}'" >&2
      exit 1
      ;;
  esac
done

cleanup() {
  rm -f "$REL/consumer.env"
}
trap cleanup EXIT

cd "$APP"
BACKEND_IMAGE_TAG="$BACKEND_TAG" FRONTEND_IMAGE_TAG="$FRONTEND_TAG" "$REL/preflight.sh"

BACKEND_IMAGE_TAG="$BACKEND_TAG" FRONTEND_IMAGE_TAG="$FRONTEND_TAG" \
  docker compose --project-directory "$APP" -f "$CF" up -d --no-deps backend frontend

# Rebuild the consumer env file from the live container (if present), changing only
# the DB URL, then recreate the consumer from the canonical manifest.
APP_DIR="$APP" REL_DIR="$REL" python3 - <<'PY'
import json, subprocess, pathlib, os
APP = pathlib.Path(os.environ["APP_DIR"])
REL = pathlib.Path(os.environ["REL_DIR"])
envfile = REL / "consumer.env"

env = {}
try:
    raw = subprocess.run(["docker", "inspect", "pinlab-prod-mqtt-ingest", "--format", "{{json .Config.Env}}"],
                         capture_output=True, text=True, check=True).stdout
    for kv in json.loads(raw):
        k, _, v = kv.partition("=")
        env[k] = v
except subprocess.CalledProcessError:
    pass

appenv = {}
for line in (APP / ".env").read_text().splitlines():
    if "=" in line and not line.startswith("#"):
        k, _, v = line.partition("=")
        appenv[k] = v

user = appenv.get("POSTGRES_USER", "pinlab")
pw = appenv["POSTGRES_PASSWORD"]
db = appenv.get("POSTGRES_DB", "pinlab")
env["DATABASE_URL"] = f"postgresql+psycopg://{user}:{pw}@db:5432/{db}"

keep = ["DATABASE_URL", "SECRET_KEY", "COOKIE_SECURE", "MQTT_BROKER_HOST", "MQTT_BROKER_PORT",
        "MQTT_TRANSPORT", "MQTT_USERNAME", "MQTT_PASSWORD", "MQTT_ALLOW_SIMULATED",
        "TELEMETRY_RETENTION_DAYS", "ENVIRONMENT", "ENABLE_DOCS", "CORS_ORIGINS", "MQTT_CLIENT_ID"]
missing = [k for k in keep if k not in env and k not in ("COOKIE_SECURE", "MQTT_TRANSPORT", "MQTT_ALLOW_SIMULATED", "TELEMETRY_RETENTION_DAYS")]
if missing:
    raise SystemExit(f"consumer env incomplete: {missing}")

lines = [f"{k}={env[k]}" for k in keep if k in env]
envfile.write_text("\n".join(lines) + "\n")
envfile.chmod(0o600)
print(f"consumer.env written: {len(lines)} vars")
PY

cd "$REL"
CONSUMER_IMAGE_TAG="$CONSUMER_TAG" \
  docker compose -f "$REL/consumer.compose.yml" up -d
echo "application services recreated: backend, frontend, consumer"
