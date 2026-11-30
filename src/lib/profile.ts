import { isSupabaseConfigured, supabase } from './supabase';

/** Where one account's avatars live: <user id>/<timestamp>.jpg. */
export const AVATAR_BUCKET = 'geegle-avatars';
const AVATAR_DIMENSION = 256;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export type ProfileRelation =
  | 'self'
  | 'friend'
  | 'request_sent'
  | 'request_received'
  | 'blocked'
  | 'none';

export type ProfileCard = Profile & {
  relation: ProfileRelation;
  requestId: string | null;
  canMessage: boolean;
  restricted: boolean;
};

export type Profile = {
  userId: string;
  username: string;
  alias: string | null;
  bio: string | null;
  avatarPath: string | null;
  mine: boolean;
};

type OpResult<T> = { ok: true; data: T } | { ok: false; error: string };

function unavailable<T>(): OpResult<T> {
  return { ok: false, error: 'Profiles are not available while accounts are offline.' };
}

/** The signed-in account's profile (or a friend's presentation card). */
export async function loadProfile(userId?: string): Promise<OpResult<Profile>> {
  if (!isSupabaseConfigured) return unavailable();
  const { data, error } = await supabase.rpc('geegle_profile', { p_user: userId ?? null });
  if (error) return { ok: false, error: 'Your profile could not be loaded.' };
  if (!data) return { ok: false, error: 'That profile is not available.' };
  const row = data as Record<string, unknown>;
  return {
    ok: true,
    data: {
      userId: String(row.userId ?? ''),
      username: String(row.username ?? ''),
      alias: typeof row.alias === 'string' ? row.alias : null,
      bio: typeof row.bio === 'string' ? row.bio : null,
      avatarPath: typeof row.avatarPath === 'string' ? row.avatarPath : null,
      mine: Boolean(row.mine),
    },
  };
}

export async function loadProfileCard(userId: string): Promise<OpResult<ProfileCard>> {
  if (!isSupabaseConfigured) return unavailable();
  const { data, error } = await supabase.rpc('geegle_profile_card', { p_user: userId });
  if (error) return { ok: false, error: 'That profile could not be loaded.' };
  if (!data) return { ok: false, error: 'That profile is not available.' };
  const row = data as Record<string, unknown>;
  const relation = String(row.relation ?? 'none') as ProfileRelation;
  return {
    ok: true,
    data: {
      userId: String(row.userId ?? ''),
      username: String(row.username ?? ''),
      alias: typeof row.alias === 'string' ? row.alias : null,
      bio: typeof row.bio === 'string' ? row.bio : null,
      avatarPath: typeof row.avatarPath === 'string' ? row.avatarPath : null,
      mine: Boolean(row.mine),
      relation,
      requestId: typeof row.requestId === 'string' ? row.requestId : null,
      canMessage: row.canMessage === true,
      restricted: row.restricted === true,
    },
  };
}

export async function changeUsername(next: string): Promise<OpResult<string>> {
  if (!isSupabaseConfigured) return unavailable();
  const { data, error } = await supabase.rpc('geegle_change_username', {
    p_username: next.trim().toLowerCase(),
  });
  if (error) {
    const raw = (error.message ?? '').toLowerCase();
    if (raw.includes('username_taken')) return { ok: false, error: 'That username is already taken.' };
    if (raw.includes('username_invalid')) {
      return { ok: false, error: 'Use 3–20 letters, numbers or underscores.' };
    }
    if (raw.includes('rate_limited')) return { ok: false, error: 'Too many changes. Try again later.' };
    return { ok: false, error: 'Your username could not be changed.' };
  }
  // The auth token still carries the old synthetic address until refreshed;
  // refreshing makes the new handle show immediately and keeps sign-in valid.
  await supabase.auth.refreshSession();
  return { ok: true, data: String((data as { username?: string })?.username ?? next) };
}

export async function saveProfile(alias: string, bio: string): Promise<OpResult<null>> {
  if (!isSupabaseConfigured) return unavailable();
  const { error } = await supabase.rpc('geegle_update_profile', {
    p_alias: alias.trim() || null,
    p_bio: bio.trim() || null,
  });
  if (!error) return { ok: true, data: null };
  const raw = (error.message ?? '').toLowerCase();
  if (raw.includes('alias_too_long')) return { ok: false, error: 'That display name is too long (32 characters).' };
  if (raw.includes('bio_too_long')) return { ok: false, error: 'That bio is too long (280 characters).' };
  if (raw.includes('invalid_text')) return { ok: false, error: 'Remove line breaks or control characters.' };
  return { ok: false, error: 'Your profile could not be saved.' };
}

/**
 * Downscales to a small square JPEG before upload, so avatars stay cheap and
 * can never carry an unexpected format.
 */
export async function prepareAvatar(
  file: File,
): Promise<{ ok: boolean; blob?: Blob; error?: string }> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return { ok: false, error: 'Choose a PNG, JPEG or WebP image.' };
  }
  if (file.size > 15 * 1024 * 1024) {
    return { ok: false, error: 'That image is too large (15 MB maximum).' };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_DIMENSION;
    canvas.height = AVATAR_DIMENSION;
    const context = canvas.getContext('2d');
    if (!context) return { ok: false, error: 'That image could not be processed.' };
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_DIMENSION,
      AVATAR_DIMENSION,
    );
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', 0.88);
    });
    if (!blob) return { ok: false, error: 'That image could not be processed.' };
    return { ok: true, blob };
  } catch {
    return { ok: false, error: 'That image could not be read.' };
  }
}

export async function uploadAvatar(userId: string, blob: Blob): Promise<OpResult<string>> {
  if (!isSupabaseConfigured) return unavailable();
  const path = `${userId}/${Date.now()}.jpg`;
  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) {
    const raw = (error.message ?? '').toLowerCase();
    if (raw.includes('bucket') || raw.includes('not found')) {
      return { ok: false, error: 'Profile pictures are not available on this deployment yet.' };
    }
    return { ok: false, error: 'That picture could not be uploaded.' };
  }
  const saved = await supabase.rpc('geegle_set_avatar', { p_path: path });
  if (saved.error) return { ok: false, error: 'That picture could not be attached to your profile.' };
  return { ok: true, data: path };
}

/** Short-lived authenticated link; the avatar bucket is never public. */
export async function avatarUrl(path: string): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function deleteAvatar(path: string, userId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  if (!path.startsWith(`${userId}/`)) return;
  await supabase.rpc('geegle_set_avatar', { p_path: null });
  await supabase.storage.from(AVATAR_BUCKET).remove([path]);
}
