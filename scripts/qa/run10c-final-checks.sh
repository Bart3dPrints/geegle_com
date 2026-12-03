#!/usr/bin/env bash
# Run 10C — final check sweep at the exact current candidate.
# Every check echoes its own exit status so no failure can hide in a pipe.
set -u
cd "$(dirname "$0")/../.." || exit 1

OUT=${OUT:-docs/run10c/checks}
mkdir -p "$OUT"
# .txt, not .log: the repository gitignores *.log, and evidence that cannot be
# checked out cannot be reviewed.
LOG="$OUT/final-checks.txt"
: > "$LOG"

SHA=$(git rev-parse HEAD)
# The tree has to be clean for the log to describe the tree, not just the commit.
# The log's own directory is excluded: the file this run writes is not a change.
DIRTY=$(git status --porcelain | grep -v "docs/run10c/checks/" | wc -l | tr -d ' ')
{
  echo "Run 10C final checks"
  echo "head: $SHA"
  echo "dirty-files: $DIRTY"
  echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo
} | tee -a "$LOG"
if [ "$DIRTY" != "0" ]; then
  echo "WARNING: $DIRTY uncommitted files — this log then proves the tree, not $SHA" | tee -a "$LOG"
fi

run() {
  local name=$1; shift
  echo "=== $name ===" | tee -a "$LOG"
  "$@" >>"$LOG" 2>&1
  local code=$?
  echo "EXIT[$name]=$code" | tee -a "$LOG"
  echo >>"$LOG"
  return $code
}

fail=0
run typecheck bun run typecheck || fail=1
run lint bun run lint || fail=1
run tests bun test tests || fail=1
run build bun run build || fail=1
run build-local bun run build:local || fail=1
run emulator-save-location-check node scripts/apply-emulator-save-location.mjs --check || fail=1

echo "=== all checks done, aggregate=$fail ===" | tee -a "$LOG"
echo "SHA=$SHA" | tee -a "$LOG"
exit $fail
