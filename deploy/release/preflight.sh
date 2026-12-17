#!/usr/bin/env bash
# Resolve and validate the release images BEFORE any compose action.
# Fails if a service would resolve to :latest or an empty tag.
set -euo pipefail
cd "$(dirname "$0")/../.."
CFG=$(docker compose config 2>/dev/null)
for svc in backend frontend; do
  img=$(printf '%s\n' "$CFG" | awk -v s="  $svc:" 'f&&/image:/{print $2; exit} $0==s{f=1}')
  printf '%-10s %s\n' "$svc" "${img:-<unresolved>}"
  case "$img" in
    ""|*:latest) echo "REFUSING: $svc resolves to ${img:-nothing}"; exit 1;;
  esac
done
echo "preflight OK"
