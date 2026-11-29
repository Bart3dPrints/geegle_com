import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const migration = readFileSync('supabase/migrations/0015_geegle_profile_fields.sql', 'utf8');
const profile = readFileSync('src/lib/profile.ts', 'utf8');
const settings = readFileSync('src/components/Settings.tsx', 'utf8');
const component = readFileSync('src/components/ProfileSettings.tsx', 'utf8');

describe('profile fields', () => {
  it('adds the fields without rewriting existing rows', () => {
    assert.match(migration, /add column if not exists alias text/);
    assert.match(migration, /add column if not exists bio text/);
    assert.match(migration, /add column if not exists avatar_path text/);
    assert.ok(!/drop table|truncate|delete from public\.geegle_profiles/i.test(migration));
  });

  it('keeps the username as the canonical sign-in handle', () => {
    assert.ok(!/update public\.geegle_profiles\s+set username/i.test(migration));
    assert.match(component, /Your sign-in name/);
  });

  it('never exposes a profile to a non-friend', () => {
    assert.match(migration, /if v_target <> v_uid and not exists \(/);
    assert.match(migration, /return null;/);
    assert.ok(!/auth\.users/i.test(migration), 'the migration never touches the auth account');
  });

  it('bounds what one account can write', () => {
    assert.match(migration, /alias_too_long/);
    assert.match(migration, /bio_too_long/);
    assert.match(migration, /\[\[:cntrl:\]\]/);
    assert.match(migration, /v_path not like v_uid::text \|\| '\/%'/);
    assert.match(migration, /geegle_rate_limit\('profile'/);
  });

  it('keeps avatars private and inside the owner folder', () => {
    assert.match(migration, /'geegle-avatars',\s*'geegle-avatars',\s*false,/);
    assert.match(migration, /storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/);
    assert.match(profile, /createSignedUrl\(path, 60 \* 60\)/);
  });

  it('is reachable only by signed-in accounts', () => {
    for (const fn of [
      'geegle_update_profile(text, text)',
      'geegle_set_avatar(text)',
      'geegle_profile(uuid)',
      'geegle_search_users(text)',
    ]) {
      assert.ok(migration.includes(`revoke execute on function public.${fn} from public, anon`), fn);
      assert.ok(migration.includes(`grant execute on function public.${fn} to authenticated`), fn);
    }
  });

  it('is wired into Settings for signed-in accounts', () => {
    assert.match(settings, /\{ key: 'profile', label: 'Profile' \}/);
    assert.match(settings, /<ProfileSettings userId=\{userId\} \/>/);
    assert.match(readFileSync('src/App.tsx', 'utf8'), /userId=\{userId\}/);
  });
});
