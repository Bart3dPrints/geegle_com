// 30-day recovery for user-owned deleted items.
//
// The server stores only this account's items and refuses another account's ids.

import { supabase, isSupabaseConfigured } from './supabase';
import type { OpResult } from '../types';

export type RecoveryType =
  | 'layout'
  | 'collection'
  | 'note'
  | 'asset'
  | 'game_save'
  | 'appearance';

export interface DeletedItem {
  id: string;
  itemType: RecoveryType;
  name: string;
  payload: Record<string, unknown>;
  deletedAt: string;
  expiresAt: string;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object';

export const RECOVERY_LABELS: Record<RecoveryType, string> = {
  layout: 'Layout',
  collection: 'Collection',
  note: 'Note',
  asset: 'Uploaded asset',
  game_save: 'Game save',
  appearance: 'Appearance',
};

export async function loadDeletedItems(): Promise<OpResult<DeletedItem[]>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Recovery needs an account.' };
  const { data, error } = await supabase.rpc('geegle_deleted_items');
  if (error) return { ok: false, error: 'Deleted items could not be loaded.' };
  const rows = Array.isArray(data) ? data : [];
  return {
    ok: true,
    data: rows
      .map((entry) => {
        if (!isObject(entry)) return null;
        const id = text(entry.id);
        const type = text(entry.itemType) as RecoveryType;
        if (!id || !(type in RECOVERY_LABELS)) return null;
        return {
          id,
          itemType: type,
          name: text(entry.name) || 'Untitled',
          payload: isObject(entry.payload) ? entry.payload : {},
          deletedAt: text(entry.deletedAt),
          expiresAt: text(entry.expiresAt),
        } as DeletedItem;
      })
      .filter((entry): entry is DeletedItem => Boolean(entry)),
  };
}

/** Records an item this account is deleting, so it can be restored for 30 days. */
export async function recordDeletion(
  type: RecoveryType,
  name: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  if (!isSupabaseConfigured) return;
  await supabase.rpc('geegle_record_deletion', {
    p_type: type,
    p_name: name,
    p_payload: payload,
  });
}

export async function restoreDeletedItem(id: string): Promise<OpResult<DeletedItem>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Recovery needs an account.' };
  const { data, error } = await supabase.rpc('geegle_restore_deleted', { p_id: id });
  if (error) {
    const raw = (error.message ?? '').toLowerCase();
    if (raw.includes('item_expired')) return { ok: false, error: 'That item has expired.' };
    return { ok: false, error: 'That item could not be restored.' };
  }
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    data: {
      id,
      itemType: text(row.itemType) as RecoveryType,
      name: text(row.name),
      payload: isObject(row.payload) ? row.payload : {},
      deletedAt: '',
      expiresAt: '',
    },
  };
}

export async function purgeDeletedItem(id: string): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { error } = await supabase.rpc('geegle_purge_deleted', { p_id: id });
  return !error;
}
