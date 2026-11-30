# Local Storage for Run 4.3A verification

The recovery stack was created without a Storage service, so Kong answered 503
for `/storage/v1` and no uploaded DM background could be verified. This file
records the disposable local container and the one configuration detail that
matters: Storage must verify the same ES256 tokens auth issues.

Nothing here touches a hosted project or another run's containers.

## What Kong expects

`supabase_kong_geegle-recovery-dev` routes `/storage/v1` to
`http://supabase_storage_geegle-recovery-dev:5000`.

## Container

The image is already present locally. Values are read from the running auth
container and the tenant JWKS; no secret is printed.

```bash
NET=supabase_network_geegle-recovery-dev
ANON=$(grep -m1 '^VITE_SUPABASE_ANON_KEY=' .env.qa.local | cut -d= -f2-)
JWT=$(docker exec supabase_auth_geegle-recovery-dev printenv GOTRUE_JWT_SECRET)
JWKS=$(docker exec -i supabase_db_geegle-recovery-dev psql -U postgres -d postgres \
  -tA -c "select jwt_jwks::text from _realtime.tenants limit 1")

docker run -d --name supabase_storage_geegle-recovery-dev \
  --network "$NET" --memory 300m \
  -e ANON_KEY="$ANON" -e SERVICE_KEY="$ANON" \
  -e POSTGREST_URL=http://supabase_rest_geegle-recovery-dev:3000 \
  -e PGRST_JWT_SECRET="$JWT" -e PGRST_JWT_SECRET_IS_BASE64=false \
  -e JWT_JWKS="$JWKS" -e JWT_ALGORITHMS="ES256,HS256" \
  -e DATABASE_URL="postgres://supabase_admin:postgres@supabase_db_geegle-recovery-dev:5432/postgres" \
  -e TENANT_ID=stub -e REGION=stub -e GLOBAL_S3_BUCKET=stub \
  -e STORAGE_BACKEND=file -e FILE_STORAGE_BACKEND_PATH=/var/lib/storage \
  -e FILE_SIZE_LIMIT=52428800 -e ENABLE_IMAGE_TRANSFORMATION=false \
  -e DB_INSTALL_ROLES=false -e IS_MULTITENANT=false \
  -v geegle-recovery-storage:/var/lib/storage \
  public.ecr.aws/supabase/storage-api:v1.98.8
```

Then reload Kong so it resolves the new container, and check health:

```bash
docker exec supabase_kong_geegle-recovery-dev kong reload
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:55431/storage/v1/status   # 200
```

## Why `JWT_JWKS` is required

Without it, every authenticated upload failed with:

```
403 {"statusCode":"403","error":"Unauthorized",
     "message":"\"alg\" (Algorithm) Header Parameter value not allowed"}
```

That is not a policy failure: the token is ES256 and the service was configured
with only the HS256 secret. `JWT_JWKS` gives it the public verification keys and
`JWT_ALGORITHMS` admits ES256 alongside HS256. The public anon key keeps working
through `PGRST_JWT_SECRET`. No verification step was weakened.

The bucketed file backend (`STORAGE_BACKEND=file`) keeps objects on the
`geegle-recovery-storage` volume, so uploads, signed URLs and deletions are real
Storage behaviour without an S3 service on a 2 GB VM.

## Verified

`bun scripts/qa/run43a-storage-backgrounds.mjs` — 15/15: upload, signed-URL
readability (`200 image/jpeg`), private ownership, reload persistence, the other
DM participant sees nothing, replacement removes the previous object, Reset
leaves zero objects, ambient lighting follows the picture, and the palette is
sampled once per URL (`getImageData` count 1 → 1 across a re-render).

Screenshots: `docs/evidence/run43a/dm-background-*.png`.

## Teardown

```bash
docker rm -f supabase_storage_geegle-recovery-dev
```

The volume is disposable; remove it only if the local recovery database is being
rebuilt.
