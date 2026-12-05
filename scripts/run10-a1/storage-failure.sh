#!/usr/bin/env bash
# Run 10A.1: inject a genuine Storage outage, not a database flag.
#
# Stops only the isolated QA Storage container, proves the release worker fails
# closed, then restarts Storage and proves the same row recovers. Production is
# never touched. Requires the QA env values already exported by the caller.
set -euo pipefail

cd "$(dirname "$0")/../.."
STACK=geegle-run8-qa
DB="supabase_db_${STACK}"
STORAGE="supabase_storage_${STACK}"
KONG="supabase_kong_${STACK}"

if [ -z "${SUPABASE_URL:-}" ] || [ -z "${SUPABASE_ANON_KEY:-}" ] || [ -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ]; then
  echo "SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY must be exported." >&2
  exit 2
fi
case "$SUPABASE_URL" in
  *oizdbkxnzwatytxcrvoo*) echo "Refusing to run against production." >&2; exit 2 ;;
esac

cleanup() {
  # Always restore the isolated stack, even if a check fails.
  docker start "$STORAGE" >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do
    if curl -fsS -o /dev/null "${SUPABASE_URL}/storage/v1/status" 2>/dev/null; then break; fi
    sleep 1
  done
}
trap cleanup EXIT

echo "PHASE 1: prepare a queued attachment with real bytes"
bun scripts/run10-a1/attachment-races.mjs --phase=prepare-failure

echo "PHASE 2: stop real Storage"
docker stop "$STORAGE" >/dev/null
for _ in $(seq 1 20); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "${SUPABASE_URL}/storage/v1/status" || true)
  [ "$code" = "000" ] || [ "$code" = "502" ] || [ "$code" = "503" ] || [ "$code" = "504" ] && break
  sleep 0.5
done
echo "Storage status while stopped: ${code:-unreachable}"

echo "PHASE 3: prove the worker fails closed while Storage is down"
bun scripts/run10-a1/attachment-races.mjs --phase=verify-failure

echo "PHASE 4: restart Storage and verify the same row recovers"
cleanup
trap - EXIT
STATUS=$(curl -s -o /dev/null -w '%{http_code}' "${SUPABASE_URL}/storage/v1/status")
echo "Storage status after restart: $STATUS"
[ "$STATUS" = "200" ] || { echo "Storage did not come back" >&2; exit 1; }

bun scripts/run10-a1/attachment-races.mjs --phase=recover

rm -f "${ATTACHMENT_STATE:-/tmp/run10a1-attachment-state.json}"
echo "ALL STORAGE-FAILURE CHECKS PASSED"
