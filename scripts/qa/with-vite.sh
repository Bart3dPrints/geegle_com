#!/usr/bin/env bash
# Starts the dev server for one verification run and always stops it again:
# background processes do not survive this runner between commands.
set -u
PORT="${PORT:-5210}"
npx vite --host 127.0.0.1 --port "$PORT" --strictPort > "/tmp/geegle-43b-wt/vite-$PORT.log" 2>&1 &
VITE=$!
for _ in $(seq 1 40); do
  if curl -sf -o /dev/null "http://127.0.0.1:$PORT"; then break; fi
  sleep 0.5
done
set +e
"$@"
STATUS=$?
kill $VITE 2>/dev/null
pkill -P $VITE 2>/dev/null
exit $STATUS
