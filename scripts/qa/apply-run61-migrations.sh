#!/usr/bin/env bash
# Apply the outstanding Geegle production migrations in dependency order.
#
#   SUPABASE_DB_URL='postgresql://...' ./scripts/qa/apply-run61-migrations.sh
#
# The URL must be the project's direct/session connection string. It is never
# echoed. Every file runs in its own transaction with ON_ERROR_STOP=1, so a
# failure leaves the previous migration committed and nothing half-applied.
#
# This project's recorded migration history (supabase_migrations) stops at
# 0006 while 0007/0008 were applied manually. 0009-0019 are therefore applied
# by filename, not by `supabase db push`, which would try to replay 0001-0008.
set -euo pipefail

if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  echo "SUPABASE_DB_URL is required (Project Settings -> Database -> Connection string)." >&2
  exit 2
fi

cd "$(dirname "$0")/../.."

MIGRATIONS=(
  supabase/migrations/0009_geegle_chat_corrections.sql
  supabase/migrations/0010_geegle_pair_locks.sql
  supabase/migrations/0011_geegle_forward_privacy.sql
  supabase/migrations/0012_geegle_presence.sql
  supabase/migrations/0013_geegle_friend_presence.sql
  supabase/migrations/0014_geegle_forward_realtime.sql
  supabase/migrations/0015_geegle_profile_fields.sql
  supabase/migrations/0016_geegle_run43a_social.sql
  supabase/migrations/0017_geegle_library_customization.sql
  supabase/migrations/0018_geegle_run5_reset_snapshots.sql
  supabase/migrations/0019_geegle_recovery_cleanup.sql
)

for file in "${MIGRATIONS[@]}"; do
  [[ -f "$file" ]] || { echo "Missing migration: $file" >&2; exit 2; }
done

psql_one() {
  psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"
}

echo "== Preflight (read-only) =="
psql_one -c "select 'messages' as object, count(*) from public.geegle_messages
             union all select 'conversations', count(*) from public.geegle_conversations
             union all select 'saves', count(*) from public.geegle_game_saves
             union all select 'profiles', count(*) from public.geegle_profiles;"
psql_one -Atc "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
               where n.nspname='public' and p.proname='geegle_chat_send'
                 and pg_get_function_identity_arguments(p.oid)='p_conversation uuid, p_body text, p_reply_to uuid';" \
  | { read -r has_three; [[ "$has_three" == "1" ]] && echo "geegle_chat_send already has three arguments." || echo "geegle_chat_send is the legacy two-argument version."; }

echo "== Back up before continuing =="
echo "Take a dashboard backup (Database -> Backups) or a pg_dump, then re-run with GEEGLE_BACKUP_CONFIRMED=1."
[[ "${GEEGLE_BACKUP_CONFIRMED:-0}" == "1" ]] || exit 3

for file in "${MIGRATIONS[@]}"; do
  echo "== Applying $(basename "$file") =="
  psql_one --single-transaction -f "$file"
done

echo "== Post-verify =="
psql_one -c "select p.proname, pg_get_function_identity_arguments(p.oid) as arguments
             from pg_proc p join pg_namespace n on n.oid=p.pronamespace
             where n.nspname='public' and p.proname in (
               'geegle_chat_send','geegle_chat_react','geegle_chat_pin_message',
               'geegle_chat_acknowledge','geegle_chat_set_typing','geegle_chat_prefs'
             ) order by p.proname;"
psql_one -c "select table_name from information_schema.tables
             where table_schema='public' and table_name in (
               'geegle_presence','geegle_message_reactions','geegle_saved_messages',
               'geegle_message_pins','geegle_message_receipts','geegle_typing',
               'geegle_notifications','geegle_chat_prefs','geegle_game_notes','geegle_layouts'
             ) order by table_name;"
psql_one -c "notify pgrst, 'reload schema';"

echo "Done. Reload the deployed site and run scripts/qa/run4-chat-check.mjs with two accounts."
