// User data layer: account-owned preferences and history. Accounts persist
// indefinitely per the owner's cancellation of the inactivity-deletion feature.
import { supabase, isSupabaseConfigured, T } from './supabase';
import type { OpResult, ThemePreference } from '../types';
import { parseAppearance, type LandingAppearance } from '../landing/appearance';
import {
  DEFAULT_PERSONALIZATION,
  parsePersonalization,
  type Personalization,
} from './personalization';
import {
  parseShortcut,
  writeShortcutLocal,
  readShortcutLocal,
  type NavigationShortcut,
} from './navigationShortcut';
import { DEFAULT_THEME_ID, THEME_PRESETS } from '../theme/palette';
import type { TutorialProgress } from '../tutorials/types';
import {
  DEFAULT_ADVANCED_APPEARANCE,
  parseAdvancedAppearance,
  type AdvancedAppearance,
} from './appearanceAdvanced';
import {
  DEFAULT_PERFORMANCE_SETTINGS,
  parsePerformanceSettings,
  type PerformanceSettings,
} from './performanceSettings';
import {
  DEFAULT_INTERACTIVE_BACKGROUND,
  parseInteractiveBackground,
  type InteractiveBackgroundSettings,
} from './interactiveBackground';
import { DEFAULT_DOCK, parseDock, type DockShortcut } from './dock';
import { parseRatingSort, type RatingSort } from './gameMeta';
import type { CardSize, LibraryView } from './layouts';
import {
  DEFAULT_TAB_IDENTITY,
  readTabIdentityLocal,
  validateTabIdentity,
  writeTabIdentityLocal,
  type TabIdentity,
} from './tabIdentity';

function readJson(key: string): unknown { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; } }
function writeJson(key: string, value: unknown): void { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be disabled. */ } }
function readStringArray(key: string): string[] { const v = readJson(key); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; }
export const FAVORITES_KEY = 'geegle-favorites';
export const RECENT_KEY = 'geegle-recently-played';
export const THEME_KEY = 'geegle-theme';
export const SERVERS_KEY = 'geegle-default-servers';
export const RECENT_VISIBLE_KEY = 'geegle-recent-visible';
export const STARTUP_ANIMATION_KEY = 'geegle-startup-animation';
export const LIBRARY_NOTICE_KEY = 'geegle-library-notice-dismissed';
export const APPEARANCE_KEY = 'geegle-appearance';
export const SOCIAL_VISIBLE_KEY = 'geegle-social-visible';
// Storage optimization retained after deletion-feature cancellation: recently
// played history is capped at 50 games per account.
const RECENT_CAP = 50;
const KRILLION_BACKUP = 'clkrillion-backup';
const OLD_KRILLION_BACKUP = 'krillion-backup';

function stableGameId(id: string): string {
  return id === OLD_KRILLION_BACKUP ? KRILLION_BACKUP : id;
}

function libraryIds(ids: string[]): string[] {
  return [...new Set(ids.map(stableGameId))];
}

export function toggleFavoriteLocal(id: string): string[] {
  const stableId = stableGameId(id);
  const favorites = libraryIds(readStringArray(FAVORITES_KEY));
  const next = favorites.includes(stableId) ? favorites.filter((saved) => saved !== stableId) : [...favorites, stableId];
  writeJson(FAVORITES_KEY, next);
  return next;
}

export async function toggleFavorite(gameId: string, userId: string | null): Promise<OpResult<string[]>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: toggleFavoriteLocal(gameId) };
  const id = stableGameId(gameId);
  const ids = id === KRILLION_BACKUP ? [id, OLD_KRILLION_BACKUP] : [id];
  const existing = await supabase.from(T.favorites).select('game_id').eq('user_id', userId).in('game_id', ids).limit(1);
  if (existing.error) return { ok: false, error: existing.error.message };
  const result = existing.data?.length
    ? await supabase.from(T.favorites).delete().eq('user_id', userId).in('game_id', ids)
    : await supabase.from(T.favorites).insert({ user_id: userId, game_id: id });
  if (result.error) return { ok: false, error: result.error.message };
  return loadFavorites(userId);
}

export async function loadFavorites(userId: string | null): Promise<OpResult<string[]>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: libraryIds(readStringArray(FAVORITES_KEY)) };
  const { data, error } = await supabase.from(T.favorites).select('game_id').eq('user_id', userId);
  return error ? { ok: false, error: error.message } : { ok: true, data: libraryIds((data ?? []).map((row) => row.game_id)) };
}

export function pushRecentLocal(id: string): string[] {
  const next = libraryIds([id, ...readStringArray(RECENT_KEY)]).slice(0, RECENT_CAP);
  writeJson(RECENT_KEY, next);
  return next;
}

export async function trackPlay(gameId: string, userId: string | null): Promise<OpResult<string[]>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: pushRecentLocal(gameId) };
  const up = await supabase.from(T.recent).upsert({ user_id: userId, game_id: stableGameId(gameId), played_at: new Date().toISOString() }, { onConflict: 'user_id,game_id' });
  if (up.error) return { ok: false, error: up.error.message };
  return loadRecent(userId);
}

export async function loadRecent(userId: string | null): Promise<OpResult<string[]>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: libraryIds(readStringArray(RECENT_KEY)).slice(0, RECENT_CAP) };
  const { data, error } = await supabase.from(T.recent).select('game_id').eq('user_id', userId).order('played_at', { ascending: false }).limit(RECENT_CAP + 1);
  return error ? { ok: false, error: error.message } : { ok: true, data: libraryIds((data ?? []).map((row) => row.game_id)).slice(0, RECENT_CAP) };
}
export interface HistoryEntry {
  id: string;
  /** ISO timestamp of the last genuine launch, when the account recorded one. */
  playedAt: string | null;
}

/**
 * The account's gameplay history: one row per game, newest launch first.
 * Rows come only from `trackPlay`, which the shell calls when a game actually
 * launches, so favourites, the queue and search results never appear here.
 */
export async function loadRecentHistory(userId: string | null): Promise<OpResult<HistoryEntry[]>> {
  if (!userId || !isSupabaseConfigured) {
    return { ok: true, data: readStringArray(RECENT_KEY).map((id) => ({ id, playedAt: null })) };
  }
  const { data, error } = await supabase
    .from(T.recent)
    .select('game_id,played_at')
    .eq('user_id', userId)
    .order('played_at', { ascending: false })
    .limit(RECENT_CAP + 1);
  if (error) return { ok: false, error: error.message };
  const seen = new Set<string>();
  const rows: HistoryEntry[] = [];
  for (const row of data ?? []) {
    const id = stableGameId(row.game_id as string);
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({ id, playedAt: (row.played_at as string | null) ?? null });
  }
  return { ok: true, data: rows.slice(0, RECENT_CAP) };
}

export function writeThemeLocal(theme: ThemePreference) { try { localStorage.setItem(THEME_KEY, theme); } catch { /* Storage may be disabled. */ } }
export async function saveTheme(theme: ThemePreference, userId: string | null): Promise<OpResult<null>> { if (!userId || !isSupabaseConfigured) { writeThemeLocal(theme); return { ok: true }; } const { error } = await supabase.from(T.settings).upsert({ id: userId, theme }); return error ? { ok: false, error: error.message } : { ok: true }; }
export async function loadTheme(userId: string | null): Promise<OpResult<string | null>> { if (!userId || !isSupabaseConfigured) { try { return { ok: true, data: localStorage.getItem(THEME_KEY) }; } catch { return { ok: true, data: null }; } } const { data, error } = await supabase.from(T.settings).select('theme').eq('id', userId).maybeSingle(); return error ? { ok: false, error: error.message } : { ok: true, data: data?.theme ?? null }; }
export type ServerDefaults = Record<string, number>;

function settingsObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function serverDefaults(value: unknown): ServerDefaults {
  return Object.fromEntries(Object.entries(settingsObject(value)).filter((entry): entry is [string, number] => Number.isInteger(entry[1])));
}

export async function updateSettings(
  userId: string,
  update: (settings: Record<string, unknown>) => Record<string, unknown>,
): Promise<OpResult<null>> {
  // The settings trigger advances updated_at on every update. Retrying a
  // lost comparison preserves sibling preferences written by another tab.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await supabase.from(T.settings).select('settings,updated_at').eq('id', userId).maybeSingle();
    if (row.error) return { ok: false, error: row.error.message };
    const settings = update(settingsObject(row.data?.settings));
    const write = row.data
      ? supabase.from(T.settings).update({ settings }).eq('id', userId).eq('updated_at', row.data.updated_at)
      : supabase.from(T.settings).upsert({ id: userId, settings }, { onConflict: 'id', ignoreDuplicates: true });
    // Read a plain array, not a single object: when a concurrent save changed
    // updated_at, PostgREST answered the object Accept header with 406 instead
    // of an empty result, which looked like a failure in the browser console.
    const applied = await write.select('id');
    if (applied.error) return { ok: false, error: applied.error.message };
    if ((applied.data?.length ?? 0) > 0) return { ok: true };
  }
  return { ok: false, error: 'Your settings changed on another device. Try saving again.' };
}

export function readLocalServerDefaults(): ServerDefaults {
  return serverDefaults(readJson(SERVERS_KEY));
}

export async function saveServerDefault(serviceId: string, index: number, userId: string | null): Promise<OpResult<null>> {
  if (!userId || !isSupabaseConfigured) {
    writeJson(SERVERS_KEY, { ...readLocalServerDefaults(), [serviceId]: index });
    return { ok: true };
  }
  return updateSettings(userId, (settings) => ({
    ...settings,
    defaultServers: { ...serverDefaults(settings.defaultServers), [serviceId]: index },
  }));
}

export async function loadServerDefaults(userId: string | null): Promise<OpResult<ServerDefaults>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: readLocalServerDefaults() };
  const { data, error } = await supabase.from(T.settings).select('defaults:settings->defaultServers').eq('id', userId).maybeSingle();
  return error ? { ok: false, error: error.message } : { ok: true, data: serverDefaults(data?.defaults) };
}

// Invisible mode is gone: an account that is connected is visible to its
// accepted friends. The old `socialStatusVisible` preference is no longer read
// or written here, so accounts that had hidden themselves become visible.

/** Recently Played is hidden until the owner of the settings turns it on. */
export async function saveRecentVisible(visible: boolean, userId: string | null): Promise<OpResult<null>> {
  if (!userId || !isSupabaseConfigured) {
    writeJson(RECENT_VISIBLE_KEY, visible);
    return { ok: true };
  }
  return updateSettings(userId, (settings) => ({ ...settings, recentVisible: visible }));
}

export async function loadRecentVisible(userId: string | null): Promise<OpResult<boolean>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: readJson(RECENT_VISIBLE_KEY) === true };
  const { data, error } = await supabase.from(T.settings).select('value:settings->recentVisible').eq('id', userId).maybeSingle();
  return error ? { ok: false, error: error.message } : { ok: true, data: data?.value === true };
}

/**
 * The startup wordmark is a preference, not a theme: it is on unless the owner
 * of the settings turned it off, it is mirrored locally so guests and
 * signed-out reloads keep it, and it syncs with the account when signed in.
 */
export async function saveStartupAnimation(enabled: boolean, userId: string | null): Promise<OpResult<null>> {
  writeJson(STARTUP_ANIMATION_KEY, enabled);
  if (!userId || !isSupabaseConfigured) return { ok: true };
  return updateSettings(userId, (settings) => ({ ...settings, startupAnimation: enabled }));
}

/** The device's copy of the switch, readable before any network call. */
export function readStartupAnimationLocal(): boolean {
  return readJson(STARTUP_ANIMATION_KEY) !== false;
}

/**
 * Commit an accepted value to the device mirror. Loading is a read: the caller
 * decides whether the account's value still applies, so a request that lands
 * after the visitor used the switch cannot overwrite it.
 */
export function rememberStartupAnimationLocal(enabled: boolean): void {
  writeJson(STARTUP_ANIMATION_KEY, enabled);
}

export async function loadStartupAnimation(userId: string | null): Promise<OpResult<boolean>> {
  const local = readStartupAnimationLocal();
  if (!userId || !isSupabaseConfigured) return { ok: true, data: local };
  const { data, error } = await supabase
    .from(T.settings)
    .select('value:settings->startupAnimation')
    .eq('id', userId)
    .maybeSingle();
  // A failed read must not silently re-enable a switch the visitor turned off:
  // the local mirror is the fallback, with the error still reported upstream.
  if (error) return { ok: false, error: error.message, data: local };
  return { ok: true, data: data?.value !== false };
}

/** Library loading notice: dismissed permanently only when the user opted in. */
export async function saveLibraryNoticeDismissed(dismissed: boolean, userId: string | null): Promise<OpResult<null>> {
  writeJson(LIBRARY_NOTICE_KEY, dismissed);
  if (!userId || !isSupabaseConfigured) return { ok: true };
  return updateSettings(userId, (settings) => ({ ...settings, libraryNoticeDismissed: dismissed }));
}

export async function loadLibraryNoticeDismissed(userId: string | null): Promise<OpResult<boolean>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: readJson(LIBRARY_NOTICE_KEY) === true };
  const { data, error } = await supabase.from(T.settings).select('value:settings->libraryNoticeDismissed').eq('id', userId).maybeSingle();
  return error ? { ok: false, error: error.message } : { ok: true, data: data?.value === true };
}

/**
 * Appearance and personalization. Theme mode and the neutral surface colours
 * come first; accent, typeface, text colour, wallpaper and the optional clock
 * and date widgets follow with their defaults.
 */
export interface AppearanceSettings extends Personalization {
  mode: ThemePreference;
  /** Selected theme preset; a preset is a whole palette, not one accent. */
  theme: string;
  /** Ambient lighting around Geegle-owned surfaces. */
  ambient: boolean;
  /** Shape, density, wallpaper treatment and optional day/night themes. */
  advanced: AdvancedAppearance;
  /** Rendering preferences; kept with appearance so they sync together. */
  performance: PerformanceSettings;
  /** Optional animated background layer behind the library. */
  interactive: InteractiveBackgroundSettings;
  /** Individual overrides on top of the preset. */
  background: string | null;
  card: string | null;
  header: string | null;
  field: string | null;
  fieldText: string | null;
  muted: string | null;
  chat: string | null;
  bubbleOut: string | null;
  bubbleIn: string | null;
}

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  mode: 'system',
  theme: DEFAULT_THEME_ID,
  ambient: true,
  advanced: DEFAULT_ADVANCED_APPEARANCE,
  performance: DEFAULT_PERFORMANCE_SETTINGS,
  interactive: DEFAULT_INTERACTIVE_BACKGROUND,
  background: null,
  card: null,
  header: null,
  field: null,
  fieldText: null,
  muted: null,
  chat: null,
  bubbleOut: null,
  bubbleIn: null,
  ...DEFAULT_PERSONALIZATION,
};
const HEX_COLOR = /^#[\da-f]{6}$/i;

export function parseAppearanceSettings(value: unknown): AppearanceSettings {
  const record = settingsObject(value);
  const mode = record.mode === 'light' || record.mode === 'dark' ? record.mode : 'system';
  const color = (entry: unknown) => (typeof entry === 'string' && HEX_COLOR.test(entry) ? entry : null);
  const known = THEME_PRESETS.some((preset) => preset.id === record.theme);
  return {
    mode,
    theme: known ? (record.theme as string) : DEFAULT_THEME_ID,
    // Ambient lighting is on by default; an explicit false turns it off.
    ambient: record.ambient !== false,
    advanced: parseAdvancedAppearance(record.advanced),
    performance: parsePerformanceSettings(record.performance),
    interactive: parseInteractiveBackground(record.interactive),
    background: color(record.background),
    card: color(record.card),
    header: color(record.header),
    field: color(record.field),
    fieldText: color(record.fieldText),
    muted: color(record.muted),
    chat: color(record.chat),
    bubbleOut: color(record.bubbleOut),
    bubbleIn: color(record.bubbleIn),
    ...parsePersonalization(record),
  };
}

export function readLocalAppearance(): AppearanceSettings {
  return parseAppearanceSettings(readJson(APPEARANCE_KEY));
}

export async function saveAppearanceSettings(value: AppearanceSettings, userId: string | null): Promise<OpResult<null>> {
  const appearance = parseAppearanceSettings(value);
  writeJson(APPEARANCE_KEY, appearance);
  if (!userId || !isSupabaseConfigured) return { ok: true };
  return updateSettings(userId, (settings) => ({ ...settings, appearance }));
}

export async function loadAppearanceSettings(userId: string | null): Promise<OpResult<AppearanceSettings>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: readLocalAppearance() };
  const { data, error } = await supabase.from(T.settings).select('value:settings->appearance').eq('id', userId).maybeSingle();
  return error ? { ok: false, error: error.message } : { ok: true, data: parseAppearanceSettings(data?.value) };
}

/**
 * Library presentation that is not part of the theme: which view and card size
 * each section uses and the chosen rating sort. `dock`, `hiddenSections`,
 * `sectionOrder` and `layoutLocked` are legacy fields from the retired
 * rearrangement UI: they are still parsed and re-saved so older accounts keep
 * their data, but nothing renders or edits them. A saved view writes only view
 * and card size; theme and typography are never touched.
 */
export interface LibraryPreferences {
  gamesView: LibraryView;
  gamesSize: CardSize;
  appsView: LibraryView;
  appsSize: CardSize;
  ratingSort: RatingSort;
  /** Retired quick-dock shortcut list, preserved for compatibility. */
  dock: DockShortcut[];
  /** Retired hidden-section ids, preserved for compatibility. */
  hiddenSections: string[];
  /** Retired section order, preserved for compatibility. */
  sectionOrder: string[];
  /** Retired layout lock, preserved for compatibility. */
  layoutLocked: boolean;
}

export const LIBRARY_PREFERENCES_KEY = 'geegle-library-preferences';

export const DEFAULT_LIBRARY_PREFERENCES: LibraryPreferences = {
  gamesView: 'grid',
  gamesSize: 'default',
  appsView: 'grid',
  appsSize: 'default',
  ratingSort: 'default',
  dock: DEFAULT_DOCK,
  hiddenSections: [],
  sectionOrder: [],
  layoutLocked: false,
};

const VIEW_VALUES = new Set(['grid', 'list']);
const SIZE_VALUES = new Set(['compact', 'default', 'large']);
const SECTION_VALUES = new Set([
  'starred', 'recent', 'categories', 'letter-rail', 'dock', 'clock', 'announcement', 'footer',
]);

function cleanSections(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.filter(
    (item): item is string =>
      typeof item === 'string' && SECTION_VALUES.has(item) && !seen.has(item) && Boolean(seen.add(item)),
  );
}

export function parseLibraryPreferences(value: unknown): LibraryPreferences {
  const record = settingsObject(value);
  return {
    gamesView: VIEW_VALUES.has(record.gamesView as string) ? (record.gamesView as LibraryView) : 'grid',
    gamesSize: SIZE_VALUES.has(record.gamesSize as string) ? (record.gamesSize as CardSize) : 'default',
    appsView: VIEW_VALUES.has(record.appsView as string) ? (record.appsView as LibraryView) : 'grid',
    appsSize: SIZE_VALUES.has(record.appsSize as string) ? (record.appsSize as CardSize) : 'default',
    ratingSort: parseRatingSort(record.ratingSort),
    dock: parseDock(record.dock),
    hiddenSections: cleanSections(record.hiddenSections),
    sectionOrder: cleanSections(record.sectionOrder),
    layoutLocked: record.layoutLocked === true,
  };
}

export function readLocalLibraryPreferences(): LibraryPreferences {
  return parseLibraryPreferences(readJson(LIBRARY_PREFERENCES_KEY));
}

export async function saveLibraryPreferences(
  value: LibraryPreferences,
  userId: string | null,
): Promise<OpResult<null>> {
  const prefs = parseLibraryPreferences(value);
  writeJson(LIBRARY_PREFERENCES_KEY, prefs);
  if (!userId || !isSupabaseConfigured) return { ok: true };
  return updateSettings(userId, (settings) => ({ ...settings, libraryPreferences: prefs }));
}

export async function loadLibraryPreferences(userId: string | null): Promise<OpResult<LibraryPreferences>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: readLocalLibraryPreferences() };
  const { data, error } = await supabase
    .from(T.settings)
    .select('value:settings->libraryPreferences')
    .eq('id', userId)
    .maybeSingle();
  return error
    ? { ok: false, error: error.message }
    : { ok: true, data: parseLibraryPreferences(data?.value) };
}

export function parseTabIdentity(value: unknown): TabIdentity {
  const record = settingsObject(value);
  const title = typeof record.tabTitle === 'string' && record.tabTitle.trim() ? record.tabTitle : DEFAULT_TAB_IDENTITY.title;
  const icon = typeof record.tabIcon === 'string' ? record.tabIcon : null;
  const parsed: TabIdentity = { title, icon };
  return validateTabIdentity(parsed) ? { ...DEFAULT_TAB_IDENTITY } : parsed;
}

/** Tab identity is user-owned and syncs with the rest of the account settings. */
export async function saveTabIdentity(value: TabIdentity, userId: string | null): Promise<OpResult<null>> {
  const identity = { title: value.title.trim(), icon: value.icon };
  const problem = validateTabIdentity(identity);
  if (problem) return { ok: false, error: problem };
  writeTabIdentityLocal(identity);
  if (!userId || !isSupabaseConfigured) return { ok: true };
  return updateSettings(userId, (settings) => ({ ...settings, tabTitle: identity.title, tabIcon: identity.icon }));
}

export async function loadTabIdentity(userId: string | null): Promise<OpResult<TabIdentity>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: readTabIdentityLocal() };
  const { data, error } = await supabase.from(T.settings).select('title:settings->tabTitle,icon:settings->tabIcon').eq('id', userId).maybeSingle();
  return error
    ? { ok: false, error: error.message }
    : { ok: true, data: parseTabIdentity({ tabTitle: data?.title, tabIcon: data?.icon }) };
}

export async function loadLandingAppearance(userId: string): Promise<OpResult<LandingAppearance | null>> {
  const { data, error } = await supabase.from(T.settings).select('appearance:settings->landingAppearance').eq('id', userId).maybeSingle();
  return error ? { ok: false, error: error.message } : { ok: true, data: parseAppearance(data?.appearance) };
}

export async function saveLandingAppearance(userId: string, value: LandingAppearance): Promise<OpResult<null>> {
  const appearance = parseAppearance(value);
  if (!appearance) return { ok: false, error: 'Invalid landing appearance.' };
  return updateSettings(userId, (settings) => ({ ...settings, landingAppearance: appearance }));
}

/** Configurable one-key navigation shortcut; local for guests, synced for accounts. */
export async function saveNavigationShortcut(
  value: NavigationShortcut,
  userId: string | null,
): Promise<OpResult<null>> {
  const shortcut = parseShortcut(value);
  writeShortcutLocal(shortcut);
  if (!userId || !isSupabaseConfigured) return { ok: true };
  return updateSettings(userId, (settings) => ({ ...settings, navigationShortcut: shortcut }));
}

export async function loadNavigationShortcut(userId: string | null): Promise<OpResult<NavigationShortcut>> {
  if (!userId || !isSupabaseConfigured) return { ok: true, data: readShortcutLocal() };
  const { data, error } = await supabase.from(T.settings).select('value:settings->navigationShortcut').eq('id', userId).maybeSingle();
  return error ? { ok: false, error: error.message } : { ok: true, data: parseShortcut(data?.value) };
}

// Tutorial progress and release acknowledgment ---------------------------------
// Both are owned by one identity. Local records are keyed by that identity, so
// a guest's progress never appears inside an account; signed-in progress also
// syncs through the account settings object.
const TUTORIAL_PROGRESS_KEY = 'geegle-tutorial-progress';
const RELEASE_ACK_KEY = 'geegle-release-ack';

function ownerKey(base: string, userId: string | null): string {
  return `${base}:${userId ?? 'guest'}`;
}

function parseTutorialProgress(value: unknown): TutorialProgress {
  const record = settingsObject(value);
  return Object.fromEntries(
    Object.entries(record).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' && /^[0-9]+\.[0-9]+\.[0-9]+$/.test(entry[1]),
    ),
  );
}

export function readLocalTutorialProgress(userId: string | null): TutorialProgress {
  return parseTutorialProgress(readJson(ownerKey(TUTORIAL_PROGRESS_KEY, userId)));
}

export async function loadTutorialProgress(userId: string | null): Promise<OpResult<TutorialProgress>> {
  const local = readLocalTutorialProgress(userId);
  if (!userId || !isSupabaseConfigured) return { ok: true, data: local };
  const { data, error } = await supabase
    .from(T.settings)
    .select('value:settings->tutorialProgress')
    .eq('id', userId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  const server = parseTutorialProgress(data?.value);
  // A first save from another device may not exist yet; the local record is
  // then the truthful one.
  return { ok: true, data: Object.keys(server).length > 0 ? server : local };
}

export async function saveTutorialProgress(
  progress: TutorialProgress,
  userId: string | null,
): Promise<OpResult<null>> {
  writeJson(ownerKey(TUTORIAL_PROGRESS_KEY, userId), parseTutorialProgress(progress));
  if (!userId || !isSupabaseConfigured) return { ok: true };
  return updateSettings(userId, (settings) => ({ ...settings, tutorialProgress: progress }));
}

export function readLocalReleaseAcknowledged(userId: string | null): string | null {
  const value = readJson(ownerKey(RELEASE_ACK_KEY, userId));
  return typeof value === 'string' ? value : null;
}

export async function loadReleaseAcknowledged(
  userId: string | null,
): Promise<OpResult<string | null>> {
  const local = readLocalReleaseAcknowledged(userId);
  if (!userId || !isSupabaseConfigured) return { ok: true, data: local };
  const { data, error } = await supabase
    .from(T.settings)
    .select('value:settings->releaseAcknowledged')
    .eq('id', userId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: typeof data?.value === 'string' ? data.value : local };
}

export async function saveReleaseAcknowledged(
  version: string,
  userId: string | null,
): Promise<OpResult<null>> {
  writeJson(ownerKey(RELEASE_ACK_KEY, userId), version);
  if (!userId || !isSupabaseConfigured) return { ok: true };
  return updateSettings(userId, (settings) => ({ ...settings, releaseAcknowledged: version }));
}
