-- 0015: profile fields — alias, bio and a private avatar.
--
-- Additive only. The canonical handle stays geegle_profiles.username: the
-- sign-in flow maps it to the synthetic auth email, so a username change needs
-- a server-side auth migration and is deliberately not offered here.
--
-- Avatars live in a private bucket under <user id>/<file>. The reader never
-- gets a public URL; the client requests a short-lived signed link for its own
-- picture, and friends read the alias/bio through geegle_profile().

alter table public.geegle_profiles
  add column if not exists alias text,
  add column if not exists bio text,
  add column if not exists avatar_path text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.geegle_profiles'::regclass
      and conname = 'geegle_profiles_alias_check'
  ) then
    alter table public.geegle_profiles
      add constraint geegle_profiles_alias_check
      check (alias is null or char_length(alias) between 1 and 32);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.geegle_profiles'::regclass
      and conname = 'geegle_profiles_bio_check'
  ) then
    alter table public.geegle_profiles
      add constraint geegle_profiles_bio_check
      check (bio is null or char_length(bio) <= 280);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.geegle_profiles'::regclass
      and conname = 'geegle_profiles_avatar_check'
  ) then
    alter table public.geegle_profiles
      add constraint geegle_profiles_avatar_check
      check (avatar_path is null or avatar_path like id::text || '/%');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Editing
-- ---------------------------------------------------------------------------

create or replace function public.geegle_update_profile(p_alias text, p_bio text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_alias text := nullif(btrim(coalesce(p_alias, '')), '');
  v_bio text := nullif(btrim(coalesce(p_bio, '')), '');
begin
  perform public.geegle_rate_limit('profile', 20, interval '1 hour');

  if v_alias is not null and char_length(v_alias) > 32 then
    raise exception 'alias_too_long' using errcode = 'P0001';
  end if;
  -- Control characters would let one profile forge lines in another surface.
  if v_alias ~ '[[:cntrl:]]' or v_bio ~ '[[:cntrl:]]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;
  if v_bio is not null and char_length(v_bio) > 280 then
    raise exception 'bio_too_long' using errcode = 'P0001';
  end if;

  update public.geegle_profiles
  set alias = v_alias,
      bio = v_bio,
      updated_at = now()
  where id = v_uid;

  return jsonb_build_object('ok', true, 'alias', v_alias, 'bio', v_bio);
end;
$$;

/** Records an avatar the account has already uploaded into its own folder. */
create or replace function public.geegle_set_avatar(p_path text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_path text := nullif(btrim(coalesce(p_path, '')), '');
begin
  perform public.geegle_rate_limit('avatar', 20, interval '1 hour');

  -- A null path clears the picture.
  if v_path is null then
    update public.geegle_profiles set avatar_path = null, updated_at = now()
    where id = v_uid;
    return jsonb_build_object('ok', true, 'avatarPath', null);
  end if;
  if v_path not like v_uid::text || '/%' or v_path ~ '\.\.' then
    raise exception 'invalid_path' using errcode = 'P0001';
  end if;

  update public.geegle_profiles set avatar_path = v_path, updated_at = now()
  where id = v_uid;

  return jsonb_build_object('ok', true, 'avatarPath', v_path);
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

/**
 * The caller's own profile, or a friend's. Returns only presentation fields:
 * never the synthetic email address. Non-friends get an empty result, so the
 * function cannot be used to enumerate accounts.
 */
create or replace function public.geegle_profile(p_user uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_target uuid := coalesce(p_user, v_uid);
  v_row public.geegle_profiles;
begin
  if v_target <> v_uid and not exists (
    select 1 from public.geegle_friendships
    where user_low = least(v_uid, v_target)
      and user_high = greatest(v_uid, v_target)
      and removed_at is null
  ) then
    return null;
  end if;

  select * into v_row from public.geegle_profiles where id = v_target;
  if v_row.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'userId', v_row.id,
    'username', v_row.username,
    'alias', v_row.alias,
    'bio', v_row.bio,
    'avatarPath', v_row.avatar_path,
    'mine', v_row.id = v_uid
  );
end;
$$;

-- Search now also offers a matching alias (still prefix-only, still friends of
-- nobody: this only helps find an account to add).
drop function if exists public.geegle_search_users(text);
create function public.geegle_search_users(p_query text)
returns table (user_id uuid, username text, alias text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_term text;
begin
  perform public.geegle_rate_limit('search', 30, interval '1 minute');

  v_term := lower(btrim(coalesce(p_query, '')));
  if char_length(v_term) < 2 then
    return;
  end if;
  v_term := replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_');

  return query
    select p.id, p.username, p.alias
    from public.geegle_profiles p
    where p.id <> v_uid
      and (lower(p.username) like v_term || '%' or lower(coalesce(p.alias, '')) like v_term || '%')
      and not public.geegle_is_blocked(v_uid, p.id)
    order by (lower(p.username) = v_term) desc, p.username
    limit 10;
end;
$$;

-- ---------------------------------------------------------------------------
-- Private avatar bucket
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present; avatar bucket skipped';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'geegle-avatars',
      'geegle-avatars',
      false,
      1048576,
      array['image/png', 'image/jpeg', 'image/webp']
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

  begin
    drop policy if exists geegle_avatars_select on storage.objects;
    create policy geegle_avatars_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'geegle-avatars'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      );

    drop policy if exists geegle_avatars_insert on storage.objects;
    create policy geegle_avatars_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'geegle-avatars'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      );

    drop policy if exists geegle_avatars_update on storage.objects;
    create policy geegle_avatars_update on storage.objects
      for update to authenticated
      using (
        bucket_id = 'geegle-avatars'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      );

    drop policy if exists geegle_avatars_delete on storage.objects;
    create policy geegle_avatars_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'geegle-avatars'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      );
  exception when insufficient_privilege then
    raise notice 'no privilege on storage.objects; avatar policies skipped';
  end;
end
$$;

revoke execute on function public.geegle_update_profile(text, text) from public, anon;
revoke execute on function public.geegle_set_avatar(text) from public, anon;
revoke execute on function public.geegle_profile(uuid) from public, anon;
revoke execute on function public.geegle_search_users(text) from public, anon;
grant execute on function public.geegle_update_profile(text, text) to authenticated;
grant execute on function public.geegle_set_avatar(text) to authenticated;
grant execute on function public.geegle_profile(uuid) to authenticated;
grant execute on function public.geegle_search_users(text) to authenticated;
