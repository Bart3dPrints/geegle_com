#!/usr/bin/env bash
# Run 10: storage content backup/restore rehearsal.
#
#   bash scripts/run10/storage-rehearsal.sh
#
# Proves the part a database dump cannot cover: object bytes. It uploads a probe
# into a private Geegle bucket, backs the buckets up, deletes the probe, restores
# from the backup, and compares the downloaded bytes. The probe is removed at the
# end. Only the isolated local stack is used; the service key is read from the
# storage container and never printed.
set -uo pipefail

STORAGE_CONTAINER="${STORAGE_CONTAINER:-supabase_storage_geegle-run8-qa}"
STORAGE_URL="${STORAGE_URL:-http://127.0.0.1:58321}"
BUCKET="${BUCKET:-geegle-chat-attachments}"
OUT="${OUT:-${TMPDIR:-/tmp}/run10-storage-rehearsal}"
# The attachments bucket only accepts image MIME types, which is itself a
# control worth exercising: a text payload must be refused, so the probe is a
# real 1x1 PNG and the byte comparison is meaningful.
PROBE="run10-probe/$(date -u +%Y%m%dT%H%M%SZ).png"
PROBE_B64="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
PROBE_TYPE="image/png"

rm -rf "$OUT"
mkdir -p "$OUT"

SERVICE_KEY="$(docker exec -i "$STORAGE_CONTAINER" printenv SERVICE_KEY)"
if [ -z "$SERVICE_KEY" ]; then
  echo "FAIL  could not read the storage service key" >&2
  exit 1
fi

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); printf 'PASS  %s\n' "$1"; }
fail() { FAIL=$((FAIL + 1)); printf 'FAIL  %s\n' "$1"; }
api() {
  local method="$1" path="$2" body="${3:-}"
  if [ -n "$body" ]; then
    curl -s -X "$method" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
      -H 'Content-Type: text/plain' --data-binary "$body" "$STORAGE_URL/storage/v1$path"
  else
    curl -s -X "$method" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
      "$STORAGE_URL/storage/v1$path"
  fi
}
status() {
  local method="$1" path="$2"
  curl -s -o /dev/null -w '%{http_code}' -X "$method" \
    -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
    "$STORAGE_URL/storage/v1$path"
}

echo "== storage content round trip =="
printf '%s' "$PROBE_B64" | base64 -D >"$OUT/probe.png" 2>/dev/null \
  || printf '%s' "$PROBE_B64" | base64 -d >"$OUT/probe.png"

upload_code="$(curl -s -o /dev/null -w '%{http_code}' -X POST \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  -H "Content-Type: $PROBE_TYPE" -H 'x-upsert: true' \
  --data-binary "@$OUT/probe.png" "$STORAGE_URL/storage/v1/object/$BUCKET/$PROBE")"
if [ "$upload_code" = "200" ]; then
  pass "probe uploaded to $BUCKET"
else
  fail "probe upload returned HTTP $upload_code"
  printf 'RESULT pass=%d fail=%d\n' "$PASS" "$FAIL"
  exit 1
fi

if node "$(dirname "$0")/storage-backup.mjs" backup \
    --url "$STORAGE_URL" --key "$SERVICE_KEY" --out "$OUT" >"$OUT/backup.log" 2>&1; then
  pass "storage backup completed"
else
  fail "storage backup failed (see $OUT/backup.log)"
  tail -5 "$OUT/backup.log"
fi

if [ -f "$OUT/storage/$BUCKET/$PROBE" ] \
    && cmp -s "$OUT/probe.png" "$OUT/storage/$BUCKET/$PROBE"; then
  pass "backup contains the exact probe bytes"
else
  fail "backup does not contain the probe"
fi

delete_code="$(status DELETE "/object/$BUCKET/$PROBE")"
download_after_delete="$(status GET "/object/$BUCKET/$PROBE")"
if [ "$delete_code" = "200" ] && { [ "$download_after_delete" = "400" ] || [ "$download_after_delete" = "404" ]; }; then
  pass "probe removed before the restore (download HTTP $download_after_delete)"
else
  fail "probe removal was not proven (delete $delete_code, download $download_after_delete)"
fi

if node "$(dirname "$0")/storage-backup.mjs" restore \
    --url "$STORAGE_URL" --key "$SERVICE_KEY" --dir "$OUT" >"$OUT/restore.log" 2>&1; then
  pass "storage restore completed"
else
  fail "storage restore failed (see $OUT/restore.log)"
  tail -5 "$OUT/restore.log"
fi

curl -s -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  "$STORAGE_URL/storage/v1/object/$BUCKET/$PROBE" -o "$OUT/restored.png"
if cmp -s "$OUT/probe.png" "$OUT/restored.png"; then
  pass "restored object matches the original bytes"
else
  fail "restored object differs from the original"
fi

# The manifest is the auditable record; it must name the probe and a size.
if grep -q "\"name\": \"$PROBE\"" "$OUT/storage-manifest.json" 2>/dev/null; then
  pass "storage manifest records the probe"
else
  fail "storage manifest does not record the probe"
fi

# Cleanup: the probe must not outlive the rehearsal.
status DELETE "/object/$BUCKET/$PROBE" >/dev/null
after_cleanup="$(status GET "/object/$BUCKET/$PROBE")"
if [ "$after_cleanup" = "400" ] || [ "$after_cleanup" = "404" ]; then
  pass "probe cleaned up"
else
  fail "probe cleanup could not be proven (download HTTP $after_cleanup)"
fi

echo
printf 'RESULT pass=%d fail=%d out=%s\n' "$PASS" "$FAIL" "$OUT"
[ "$FAIL" -eq 0 ]
