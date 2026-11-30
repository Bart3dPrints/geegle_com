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

## ES256 tokens need a tenant JWKS

Auth in this stack issues **ES256** access tokens with a `kid`, while the
self-hosted Realtime build only reads `API_JWT_SECRET` (HS256) at boot. Without
a JWKS the server logs `JwtSignerError` and refuses authenticated channels.

The tenant stores the public verification keys. Seeding must use the auth
service's `GOTRUE_JWT_KEYS` (a JSON array) wrapped as a JWKS object, and the
value has to be stored as JSON rather than a JSON string:

```sql
update _realtime.tenants
   set jwt_jwks = (jwt_jwks #>> '{}')::jsonb,
       updated_at = now();
```

Restart the container after changing the tenant so it reloads the configuration.

## Verification state

| Check | Result |
|---|---|
| Anonymous `postgres_changes` subscription | **SUBSCRIBED** |
| `geegle_typing` delivery in the browser | **Verified** — the other account sees the indicator without a reload |
| Presence socket | **Verified live** — `data-presence-dot="live"` and a numeric visitor counter |
| Presence recovery after `context.setOffline(true/false)` | **Verified** — returns to live and typing/messages resume |
| Authenticated `geegle_messages` INSERT delivery | **NOT VERIFIED** — server logged `JwtSignerError` before the JWKS change was applied; the container was then OOM-killed |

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
