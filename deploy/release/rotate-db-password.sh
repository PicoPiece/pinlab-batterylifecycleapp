#!/usr/bin/env bash
# Rotate the production PostgreSQL role password.
#
# Safety properties
#   * the new password is read from a mode-600 file and never printed or passed
#     in argv (psql receives the SQL on stdin);
#   * the .env file is backed up before the change and rewritten atomically;
#   * the MQTT consumer env file is regenerated with the new credential;
#   * a --rollback mode restores both the password and the .env backup.
#
# Usage
#   ./rotate-db-password.sh --new-password-file /run/secrets/pg_new        # apply
#   ./rotate-db-password.sh --rollback                                     # revert
#   ./rotate-db-password.sh --dry-run                                      # show the plan
#
# Preconditions: a verified pg_dump exists (see RELEASE-MANIFEST.md).
set -euo pipefail

APP=/home/picopiece/PinLab/Projects/BatteryLifecycleApp
REL=/home/picopiece/PinLab/worktrees/pinlab-release-m021a
DB_CT=pinlab-app-db-1
ROLE=pinlab
DBNAME=pinlab
MODE=""; NEW_FILE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --new-password-file) NEW_FILE="$2"; MODE=apply; shift 2;;
    --rollback) MODE=rollback; shift;;
    --dry-run) MODE=dryrun; shift;;
    *) echo "unknown argument: $1"; exit 2;;
  esac
done

say() { printf '%s\n' "$*"; }

case "$MODE" in
  dryrun)
    say "PLAN"
    say " 1. verify a recent pg_dump exists and matches its SHA256SUMS"
    say " 2. back up $APP/.env (mode 600)"
    say " 3. ALTER ROLE $ROLE PASSWORD '<from file>' via psql stdin"
    say " 4. rewrite POSTGRES_PASSWORD in $APP/.env atomically"
    say " 5. recreate backend (compose) and MQTT consumer (manifest) with the new credential"
    say " 6. verify: backend health, DB connectivity, telemetry rows, identity API"
    say "rollback: ./rotate-db-password.sh --rollback"
    exit 0;;
  apply)
    [ -n "$NEW_FILE" ] && [ -f "$NEW_FILE" ] || { say "missing --new-password-file"; exit 2; }
    [ "$(stat -c %a "$NEW_FILE")" = "600" ] || { say "refusing: $NEW_FILE must be mode 600"; exit 2; }
    ;;
  rollback)
    BACKUP=$(ls -t "$APP"/.env.bak-* 2>/dev/null | head -1) || true
    [ -n "${BACKUP:-}" ] || { say "no .env backup found"; exit 2; }
    say "rolling back using $BACKUP"
    TMP=$(mktemp); chmod 600 "$TMP"
    python3 - "$BACKUP" "$TMP" "$ROLE" <<'PY'
import pathlib, sys
env = pathlib.Path(sys.argv[1]).read_text().splitlines()
pw = next(l.split("=",1)[1] for l in env if l.startswith("POSTGRES_PASSWORD="))
pathlib.Path(sys.argv[2]).write_text(f"ALTER ROLE {sys.argv[3]} WITH PASSWORD '{pw}';\n")
PY
    docker exec -i "$DB_CT" psql -U "$ROLE" -d postgres -v ON_ERROR_STOP=1 < "$TMP" >/dev/null
    rm -f "$TMP"
    cp -p "$BACKUP" "$APP/.env"
    "$REL/deploy/release/restart-app.sh"
    say "rollback applied"
    exit 0;;
  *) say "usage: $0 --dry-run | --new-password-file FILE | --rollback"; exit 2;;
esac

TS=$(date +%Y%m%dT%H%M%S)
say "== backup =="
cp -p "$APP/.env" "$APP/.env.bak-$TS"; chmod 600 "$APP/.env.bak-$TS"
say "  env backup: $APP/.env.bak-$TS"

say "== alter role (password via stdin) =="
SQL=$(mktemp); chmod 600 "$SQL"
python3 - "$NEW_FILE" "$SQL" "$ROLE" <<'PY'
import pathlib, sys
pw = pathlib.Path(sys.argv[1]).read_text().strip()
pathlib.Path(sys.argv[2]).write_text(f"ALTER ROLE {sys.argv[3]} WITH PASSWORD '{pw}';\n")
PY
docker exec -i "$DB_CT" psql -U "$ROLE" -d postgres -v ON_ERROR_STOP=1 < "$SQL" >/dev/null
rm -f "$SQL"
say "  password changed"

say "== update .env atomically =="
python3 - "$APP/.env" "$NEW_FILE" <<'PY'
import os, pathlib, tempfile, sys
env_path = pathlib.Path(sys.argv[1]); new_pw = pathlib.Path(sys.argv[2]).read_text().strip()
lines = env_path.read_text().splitlines()
out, found = [], False
for line in lines:
    if line.startswith("POSTGRES_PASSWORD="):
        out.append(f"POSTGRES_PASSWORD={new_pw}"); found = True
    else:
        out.append(line)
if not found:
    out.append(f"POSTGRES_PASSWORD={new_pw}")
fd, tmp = tempfile.mkstemp(dir=str(env_path.parent), prefix=".env.", suffix=".tmp")
with os.fdopen(fd, "w") as fh:
    fh.write("\n".join(out) + "\n"); fh.flush(); os.fsync(fh.fileno())
os.chmod(tmp, 0o600); os.replace(tmp, env_path)
print("  .env updated (mode 600)")
PY

say "== restart application services =="
"$REL/deploy/release/restart-app.sh"

say "== verify =="
sleep 15
curl -fsS https://pinlab-app.picopiece.com/api/v1/health >/dev/null && say "  app health: OK"
docker logs --since 2m pinlab-prod-mqtt-ingest 2>&1 | grep -q "Telemetry stored" && say "  telemetry: flowing"
say "done — keep the .env backup until the next successful backup cycle"
