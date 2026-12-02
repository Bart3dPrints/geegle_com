// Server reports and the scoped management console.
//
// Authorization is never inferred from a username: geegle_is_manager() reads an
// explicit table grant and every manager RPC re-checks it. The client only uses
// the flag to decide whether to show the panel; the server refuses regardless.

import { supabase, isSupabaseConfigured } from './supabase';
import type { OpResult } from '../types';

export interface ServerReport {
  id: string;
  serviceId: string;
  server: number;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
  reporter: string;
  resolution: string | null;
}

export interface ManagedAccount {
  userId: string;
  username: string;
  alias: string | null;
  restriction: 'social' | 'full' | null;
  restrictedUntil: string | null;
  restrictionReason: string | null;
}

export interface ManagerReports {
  servers: ServerReport[];
  users: {
    id: string;
    reportedId: string;
    reportedName: string;
    reason: string;
    createdAt: string;
  }[];
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object';

export async function reportServer(
  serviceId: string,
  server: number,
  reason: string,
): Promise<OpResult<string>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Reports need an account.' };
  const { data, error } = await supabase.rpc('geegle_report_server', {
    p_service: serviceId,
    p_server: server,
    p_reason: reason.trim(),
  });
  if (error) {
    const raw = (error.message ?? '').toLowerCase();
    if (raw.includes('duplicate')) return { ok: false, error: 'You already reported this server recently.' };
    if (raw.includes('reason_required')) return { ok: false, error: 'Describe the problem first.' };
    if (raw.includes('rate_limited')) return { ok: false, error: 'Too many reports. Try again later.' };
    return { ok: false, error: 'That report could not be sent.' };
  }
  return { ok: true, data: text((data as { reportId?: string })?.reportId) };
}

export async function loadMyServerReports(): Promise<ServerReport[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase.rpc('geegle_my_server_reports');
  if (error || !Array.isArray(data)) return [];
  return data
    .map((entry) => {
      if (!isObject(entry)) return null;
      const id = text(entry.id);
      if (!id) return null;
      return {
        id,
        serviceId: text(entry.serviceId),
        server: Number(entry.server ?? 0),
        reason: text(entry.reason),
        status: (text(entry.status) as ServerReport['status']) || 'open',
        createdAt: text(entry.createdAt),
        reporter: '',
        resolution: text(entry.resolution) || null,
      };
    })
    .filter((entry): entry is ServerReport => Boolean(entry));
}

export async function amManager(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  // A signed-out visitor has no manager rights, so ask the server only when
  // there is a session. Without this guard the guest page fired an authenticated
  // RPC on every load and logged a 401.
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return false;
  const { data, error } = await supabase.rpc('geegle_is_manager');
  return !error && data === true;
}

export async function loadManagerReports(): Promise<OpResult<ManagerReports>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Unavailable.' };
  const { data, error } = await supabase.rpc('geegle_manager_reports');
  if (error || !isObject(data)) return { ok: false, error: 'The queue could not be loaded.' };
  const servers = Array.isArray(data.servers) ? data.servers : [];
  const users = Array.isArray(data.users) ? data.users : [];
  return {
    ok: true,
    data: {
      servers: servers
        .map((entry) => {
          if (!isObject(entry)) return null;
          const id = text(entry.id);
          if (!id) return null;
          return {
            id,
            serviceId: text(entry.serviceId),
            server: Number(entry.server ?? 0),
            reason: text(entry.reason),
            status: (text(entry.status) as ServerReport['status']) || 'open',
            createdAt: text(entry.createdAt),
            reporter: text(entry.reporter),
            resolution: text(entry.resolution) || null,
          };
        })
        .filter((entry): entry is ServerReport => Boolean(entry)),
      users: users
        .map((entry) => {
          if (!isObject(entry)) return null;
          const id = text(entry.id);
          if (!id) return null;
          return {
            id,
            reportedId: text(entry.reportedId),
            reportedName: text(entry.reportedName) || 'Unknown',
            reason: text(entry.reason),
            createdAt: text(entry.createdAt),
          };
        })
        .filter((entry): entry is ManagerReports['users'][number] => Boolean(entry)),
    },
  };
}

export async function searchManagedAccounts(query: string): Promise<ManagedAccount[]> {
  if (!isSupabaseConfigured || query.trim().length < 2) return [];
  const { data, error } = await supabase.rpc('geegle_manager_account_search', {
    p_query: query.trim(),
  });
  if (error || !Array.isArray(data)) return [];
  return data
    .map((entry) => {
      if (!isObject(entry)) return null;
      const userId = text(entry.userId);
      if (!userId) return null;
      const restriction = text(entry.restriction);
      return {
        userId,
        username: text(entry.username),
        alias: text(entry.alias) || null,
        restriction: restriction === 'social' || restriction === 'full' ? restriction : null,
        restrictedUntil: text(entry.restrictedUntil) || null,
        restrictionReason: text(entry.restrictionReason) || null,
      } as ManagedAccount;
    })
    .filter((entry): entry is ManagedAccount => Boolean(entry));
}

const actionError = (message: string | undefined): string => {
  const raw = (message ?? '').toLowerCase();
  if (raw.includes('not_manager')) return 'That tool is only available to authorized accounts.';
  if (raw.includes('confirmation_mismatch')) return 'Type the exact username to confirm deletion.';
  if (raw.includes('invalid_target')) return 'That account cannot be changed here.';
  return 'That action did not complete.';
};

export async function restrictAccount(
  userId: string,
  kind: 'social' | 'full',
  minutes: number,
  reason: string,
): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_manager_restrict', {
    p_user: userId,
    p_kind: kind,
    p_minutes: minutes,
    p_reason: reason,
  });
  return error ? { ok: false, error: actionError(error.message) } : { ok: true, data: null };
}

export async function clearRestriction(userId: string): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_manager_clear_restriction', { p_user: userId });
  return error ? { ok: false, error: actionError(error.message) } : { ok: true, data: null };
}

export async function removeFriendshipAsManager(a: string, b: string): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_manager_remove_friendship', { p_a: a, p_b: b });
  return error ? { ok: false, error: actionError(error.message) } : { ok: true, data: null };
}

export async function deleteAccountAsManager(userId: string, confirm: string): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_manager_delete_account', {
    p_user: userId,
    p_confirm: confirm,
  });
  return error ? { ok: false, error: actionError(error.message) } : { ok: true, data: null };
}

export async function resolveServerReport(
  reportId: string,
  resolution: 'resolved' | 'dismissed',
): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_manager_resolve_server_report', {
    p_report: reportId,
    p_resolution: resolution,
  });
  return error ? { ok: false, error: actionError(error.message) } : { ok: true, data: null };
}
