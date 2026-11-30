-- Rollback for 0017_geegle_library_customization.sql.
--
-- Destructive by design: it removes only the tables and functions this
-- migration created. Existing accounts, favorites, saves, friends and chat are
-- untouched. Run only with explicit owner approval.

drop function if exists public.geegle_list_collections();
drop function if exists public.geegle_remove_collection_member(uuid, uuid);
drop function if exists public.geegle_add_collection_member(uuid, uuid);
drop function if exists public.geegle_restore_collection(uuid);
drop function if exists public.geegle_delete_collection(uuid);
drop function if exists public.geegle_set_collection_games(uuid, text[]);
drop function if exists public.geegle_update_collection(uuid, text, text, text);
drop function if exists public.geegle_create_collection(text, text, text);
drop function if exists public.geegle_can_edit_collection(uuid, uuid);
drop function if exists public.geegle_can_view_collection(uuid, uuid);

drop table if exists public.geegle_collection_games;
drop table if exists public.geegle_collection_members;
drop table if exists public.geegle_collections;

drop table if exists public.geegle_layouts;
drop table if exists public.geegle_game_queue;
drop table if exists public.geegle_game_notes;
drop table if exists public.geegle_game_nicknames;

drop function if exists public.geegle_game_rating_summary();
drop function if exists public.geegle_my_ratings();
drop function if exists public.geegle_clear_rating(text);
drop function if exists public.geegle_rate_game(text, int);
drop table if exists public.geegle_game_ratings;

drop function if exists public.geegle_enforce_recovery_window();
drop function if exists public.geegle_are_friends(uuid, uuid);
