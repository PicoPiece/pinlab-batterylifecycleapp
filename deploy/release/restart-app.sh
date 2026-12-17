#!/usr/bin/env bash
# Recreate the production application services with the current .env / manifests.
# Used by the rotation script and by normal redeploys.
set -euo pipefail
APP=/home/picopiece/PinLab/Projects/BatteryLifecycleApp
REL=/home/picopiece/PinLab/worktrees/pinlab-release-m021a
CF="$REL/docker-compose.yml"

cd "$APP"
BACKEND_IMAGE_TAG="${BACKEND_IMAGE_TAG:-rc-6f6caeb}" \
FRONTEND_IMAGE_TAG="${FRONTEND_IMAGE_TAG:-rc-6f6caeb}" \
  docker compose --project-directory "$APP" -f "$CF" up -d --no-deps backend

# Rebuild the consumer env file from the live container (if present), changing only
# the DB URL, then recreate the consumer from the manifest.
python3 - <<'PY'
import json, subprocess, pathlib, re, os
APP = pathlib.Path("/home/picopiece/PinLab/Projects/BatteryLifecycleApp")
REL = pathlib.Path("/home/picopiece/PinLab/worktrees/pinlab-release-m021a/deploy/release")
envfile = REL / "consumer.env"

env = {}
try:
    raw = subprocess.run(["docker","inspect","pinlab-prod-mqtt-ingest","--format","{{json .Config.Env}}"],
                         capture_output=True, text=True, check=True).stdout
    for kv in json.loads(raw):
        k, _, v = kv.partition("=")
        env[k] = v
except subprocess.CalledProcessError:
    pass

appenv = {}
for line in (APP/".env").read_text().splitlines():
    if "=" in line and not line.startswith("#"):
        k, _, v = line.partition("="); appenv[k] = v

user = appenv.get("POSTGRES_USER", "pinlab")
pw = appenv["POSTGRES_PASSWORD"]
db = appenv.get("POSTGRES_DB", "pinlab")
env["DATABASE_URL"] = f"postgresql+psycopg://{user}:{pw}@db:5432/{db}"

keep = ["DATABASE_URL","SECRET_KEY","COOKIE_SECURE","MQTT_BROKER_HOST","MQTT_BROKER_PORT",
        "MQTT_TRANSPORT","MQTT_USERNAME","MQTT_PASSWORD","MQTT_ALLOW_SIMULATED",
        "TELEMETRY_RETENTION_DAYS","ENVIRONMENT","ENABLE_DOCS","CORS_ORIGINS","MQTT_CLIENT_ID"]
missing = [k for k in keep if k not in env and k not in ("COOKIE_SECURE","MQTT_TRANSPORT","MQTT_ALLOW_SIMULATED","TELEMETRY_RETENTION_DAYS")]
if missing:
    raise SystemExit(f"consumer env incomplete: {missing}")

lines = [f"{k}={env[k]}" for k in keep if k in env]
envfile.write_text("\n".join(lines) + "\n"); envfile.chmod(0o600)
print(f"consumer.env written: {len(lines)} vars")
PY

CONSUMER_IMAGE_TAG="${CONSUMER_IMAGE_TAG:-pinlab-app-mqtt-consumer:rc-6f6caeb}" \
  docker compose -f "$REL/deploy/release/consumer.compose.yml" up -d
rm -f "$REL/deploy/release/consumer.env"
echo "consumer recreated"
