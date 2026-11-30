# Local Realtime container for Run 4.3A verification

The recovery stack used for Run 4.3A was created without a Realtime service, so
`/realtime/v1` returned 503 through Kong and every `postgres_changes` probe
failed with `CHANNEL_ERROR`. This file records how the container was restored
and exactly how far the transport was verified.

Everything here is local: one disposable container on the recovery network. No
hosted project, production setting or other run's stack was touched.

## What Kong expects

`supabase_kong_geegle-recovery-dev` already routes `/realtime/v1` to
`http://realtime-dev:4000/socket` (websocket) and `/api` (REST). The upstream
container simply did not exist, which is why the route answered 503.

## Container

Use the image already present locally. Values are read from the existing local
auth container so the JWT secret is never printed or committed.

```bash
NET=supabase_network_geegle-recovery-dev
JWT=$(docker exec supabase_auth_geegle-recovery-dev printenv GOTRUE_JWT_SECRET)
docker run -d --name realtime-dev --network "$NET" \
  -e PORT=4000 -e APP_NAME=realtime \
  -e DB_HOST=supabase_db_geegle-recovery-dev -e DB_PORT=5432 \
  -e DB_NAME=postgres -e DB_USER=supabase_admin -e DB_PASSWORD=postgres -e DB_SSL=false \
  -e API_JWT_SECRET="$JWT" -e METRICS_JWT_SECRET="$JWT" \
  -e SECRET_KEY_BASE="$(openssl rand -hex 32)" -e DB_ENC_KEY="$(openssl rand -hex 8)" \
  -e SEED_SELF_HOST=true -e RUN_JANITOR=true \
  public.ecr.aws/supabase/realtime:v2.86.3
```

`DB_USER` must be `supabase_admin`: the `postgres` role in this stack is not a
superuser and its migrations fail with "must be owner of table".

The seed creates the `realtime-dev` tenant, which matches the Kong upstream
host name.

## ES256 tokens need a tenant JWKS (resolved)

Auth in this stack issues **ES256** access tokens with a `kid`, while the
self-hosted Realtime build only reads `API_JWT_SECRET` (HS256) at boot. Without
a JWKS the server logs `JwtSignerError` and refuses authenticated channels.

The tenant stores the public verification keys. Two things had to be true, and
both were wrong before:

1. The value must be a **JSON object** (`{"keys":[…]}`), not a JSON string. The
   earlier attempt double-encoded it (`jsonb_typeof = string`).
2. It must be written by a role that owns the table. `postgres` is not the
   owner of `_realtime.tenants`; the update failed with
   `permission denied for table tenants`, which the previous session recorded
   as a timeout. `supabase_admin` is the owner.

```bash
docker exec -i -e PGPASSWORD=postgres supabase_db_geegle-recovery-dev \
  psql -U supabase_admin -d postgres -c \
  "update _realtime.tenants set jwt_jwks = (jwt_jwks #>> '{}')::jsonb, updated_at = now();"
```

Verified afterwards: `jsonb_typeof = object`, one key, `alg = ES256`. The token
algorithm was not weakened and the HS256 secret is still accepted for the anon
key.

## Why authenticated delivery is still not verified here

The ES256/JWKS half is fixed, but the container cannot stay alive in this
environment. Docker Desktop has **1.9 GB total** shared with two other active
runs (a full Run 5 stack and a Run 4.3C stack, including their own Realtime).
Four start attempts were made and each ended in `exit 137`, `oom=true`:

| Attempt | Configuration | Outcome |
|---|---|---|
| 1 | documented defaults, 400 MB cap | OOM during boot |
| 2 | `+hmax 2000000` added | BEAM killed processes; endpoint died (self-inflicted, removed) |
| 3 | `SEED_SELF_HOST=false`, `+MMscs 64`, 600 MB | OOM during boot |
| 4 | `+MMscs 8 +MBas aobf`, 700 MB | OOM during CDC scope start-up |

`SEED_SELF_HOST=false` matters for memory: seeding starts a second BEAM node
each boot, doubling the peak. Keep it `false` once the tenant exists. Beyond
that, no further retries were made, per the run instruction not to repeat known
environmental failures.

**Reproduction on a host with ≥ 4 GB free for Docker:**

```bash
# 1. tenant JWKS as above (object, ES256)
# 2. start the container exactly as in "Container" with SEED_SELF_HOST=false
docker exec supabase_kong_geegle-recovery-dev kong reload
# 3. probe authenticated delivery without the UI
bun scripts/qa/run43a-realtime.mjs
```

Expected: message INSERT delivery, typing and Seen receipts pass; the suite
currently fails those three checks only because the socket never survives long
enough to subscribe.

## Verification state

| Check | Result |
|---|---|
| Anonymous `postgres_changes` subscription | **SUBSCRIBED** |
| `geegle_typing` delivery in the browser | **Verified** — the other account sees the indicator without a reload |
| Presence socket | **Verified live** — `data-presence-dot="live"` and a numeric visitor counter |
| Presence recovery after `context.setOffline(true/false)` | **Verified** — returns to live and typing/messages resume |
| Tenant JWKS stored as ES256 object | **Verified** — `jsonb_typeof = object`, 1 key, `alg = ES256` |
| Authenticated `geegle_messages` INSERT delivery | **NOT VERIFIED (environment)** — JWKS fixed, but every start is OOM-killed in the 1.9 GB shared VM |

## Environment limit

Docker Desktop has **2 GB** total memory for all containers, shared with the
other active runs. The Realtime BEAM node was OOM-killed (`exit 137`,
`oom=true`) after roughly ten minutes under probe load. Starting it again is
safe, but long suites should be expected to lose it. This is a local resource
limit, not a Geegle behaviour.

When the container is gone, `/realtime/v1` returns 503 again and the app falls
back to its polling/refresh paths; that fallback is not evidence of Realtime.

## Teardown

```bash
docker rm -f realtime-dev
```

The tenant row and its JWKS stay in the local `_realtime` schema and are
harmless; delete the row only if the local database itself is being rebuilt.
