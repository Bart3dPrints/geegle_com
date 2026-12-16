// Geegle application shell.
// Web search → library → game player with active cloud saves.
// A search for "pirate" (or "games") opens the library directly; there is no
// secondary password page. Logout awaits the running game's real final save.

import { flushSync } from 'react-dom';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  User as UserIcon,
  LogOut,
  Loader2,
  AlertTriangle,
  Settings as SettingsIcon,
  ChevronDown,
  SlidersHorizontal,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { Category, GameEntry, ThemePreference } from './types';
import { legacyCatalog } from './data/catalog';
import { GUST_ENTRIES, TRIVIA_CORE_ENTRIES } from './data/external';
import { TRIVIA_GUST_ENTRIES } from './data/triviaGames';
import { FEATURED_TRIVIA_ENTRIES, FEATURED_TRIVIA_ID_SET } from './data/featuredTrivia';
import { useAuth } from './hooks/useAuth';
import {
  toggleFavorite,
  loadFavorites,
  trackPlay,
  loadRecent,
  loadRecentHistory,
  loadTheme,
  saveServerDefault,
  loadServerDefaults,
  loadLandingAppearance,
  saveLandingAppearance,
  loadRecentVisible,
  saveRecentVisible,
  loadStartupAnimation,
  readStartupAnimationLocal,
  rememberStartupAnimationLocal,
  saveStartupAnimation,
  loadLibraryNoticeDismissed,
  saveLibraryNoticeDismissed,
  loadAppearanceSettings,
  saveAppearanceSettings,
  loadNavigationShortcut,
  saveNavigationShortcut,
  DEFAULT_APPEARANCE_SETTINGS,
  loadTutorialProgress,
  saveTutorialProgress,
  loadReleaseAcknowledged,
  saveReleaseAcknowledged,
  type AppearanceSettings,
} from './lib/userData';
import {
  acceptStartupValue,
  beginStartupLoad,
  markStartupTouched,
  type StartupLoadState,
} from './lib/startupPreference';
import { FOOTER_TEXT, SITE_TITLE } from './lib/brand';
/** Wraps a lazily loaded feature so its chunk loads on first use, not at boot. */
function deferred<P extends object>(Component: ComponentType<P>) {
  return function DeferredFeature(props: P) {
    return (
      <Suspense fallback={null}>
        <Component {...props} />
      </Suspense>
    );
  };
}
const Library = deferred(
  lazy(() => import('./components/Library').then((module) => ({ default: module.Library }))),
);
const AppsGrid = deferred(
  lazy(() => import('./components/AppsGrid').then((module) => ({ default: module.AppsGrid }))),
);
const GamePlayer = deferred(
  lazy(() => import('./components/GamePlayer').then((module) => ({ default: module.GamePlayer }))),
);
const ExternalAppPlayer = deferred(
  lazy(() => import('./components/ExternalAppPlayer').then((module) => ({ default: module.ExternalAppPlayer }))),
);
const YouTubeApp = deferred(
  lazy(() => import('./components/YouTubeApp').then((module) => ({ default: module.YouTubeApp }))),
);

import { LibraryToolbar } from './components/LibraryToolbar';
import type { HistoryRow } from './components/HistoryPanel';
const QueuePanel = deferred(
  lazy(() => import('./components/QueuePanel').then((module) => ({ default: module.QueuePanel }))),
);
const HistoryPanel = deferred(
  lazy(() => import('./components/HistoryPanel').then((module) => ({ default: module.HistoryPanel }))),
);
const CollectionsPanel = deferred(
  lazy(() => import('./components/CollectionsPanel').then((module) => ({ default: module.CollectionsPanel }))),
);
const SavedViews = deferred(
  lazy(() => import('./components/SavedViews').then((module) => ({ default: module.SavedViews }))),
);
const ShareDialog = deferred(
  lazy(() => import('./components/ShareDialog').then((module) => ({ default: module.ShareDialog }))),
);
const ReportIssueDialog = deferred(
  lazy(() => import('./components/ReportIssueDialog').then((module) => ({ default: module.ReportIssueDialog }))),
);
import { WallpaperLayer } from './components/WallpaperLayer';
import { InteractiveBackground } from './components/InteractiveBackground';
import { useLibraryCustomization } from './hooks/useLibraryCustomization';
import { applyAdvancedAppearance } from './theme/advanced';
import { resolveRendering } from './lib/performanceSettings';
import { DEFAULT_ADVANCED_APPEARANCE } from './lib/appearanceAdvanced';
import { daylightAt, solarEvents } from './lib/sun';
import { loadSocial } from './lib/friends';
import { LibraryNotice } from './components/LibraryNotice';
import { ProxyNotice } from './components/ProxyNotice';
import { ProxyCard } from './components/ProxyCard';
const Friends = deferred(
  lazy(() => import('./components/Friends').then((module) => ({ default: module.Friends }))),
);
const Chat = deferred(
  lazy(() => import('./components/Chat').then((module) => ({ default: module.Chat }))),
);
const Notifications = deferred(
  lazy(() => import('./components/Notifications').then((module) => ({ default: module.Notifications }))),
);
import { VisitorCounter } from './components/VisitorCounter';
import { useSocialPresence } from './hooks/useSocialPresence';
import { DevelopmentNotice } from './components/DevelopmentNotice';
import { OwnerAnnouncement } from './components/OwnerAnnouncement';
import {
  announcementDismissed,
  dismissAnnouncement,
} from './lib/developmentNotice';
import {
  DEFAULT_SHORTCUT,
  isEditableTarget,
  shortcutMatches,
  type NavigationShortcut,
} from './lib/navigationShortcut';
import type { SettingsTab } from './components/Settings';
const Settings = deferred(
  lazy(() => import('./components/Settings').then((module) => ({ default: module.Settings }))),
);
import { SearchLanding } from './components/SearchLanding';
import { PROXY_SERVICES, proxyUrl } from './data/proxies';
import { isBundledExternalApp, isRemoteExternal } from './lib/externalFrame';
import { DEFAULT_APPEARANCE, readCachedAppearance, type LandingAppearance } from './landing/appearance';
import type { CloudSaveHandle } from './lib/cloudSaves';
import { searchIndex } from './lib/search';
import { appIndex, gameIndex, triviaIndex, warmCatalogIndexes } from './lib/catalogSearchIndex';
const AdvancedFilters = deferred(
  lazy(() => import('./components/AdvancedFilters').then((module) => ({ default: module.AdvancedFilters }))),
);
import {
  EMPTY_FILTERS,
  activeFilterCount,
  applyAdvancedFilters,
  countFacets,
  type AdvancedFilters as AdvancedFilterState,
} from './lib/catalogFilters';
import { capabilitiesOf } from './lib/gameMetadata';
import { loadNicknames, type NicknameMap } from './lib/nicknames';
import { CATEGORIES } from './data/types';
import { LibrarySearchBar } from './components/LibrarySearchBar';
import { PasswordInput } from './components/PasswordInput';
import { AccountReminder } from './components/AccountReminder';
import { VersionBadge } from './components/VersionBadge';
const ReleaseAnnouncement = deferred(
  lazy(() => import('./components/ReleaseAnnouncement').then((module) => ({ default: module.ReleaseAnnouncement }))),
);
import { StartupAnimation } from './components/StartupAnimation';
const TutorialOverlay = deferred(
  lazy(() => import('./components/tutorial/TutorialOverlay').then((module) => ({ default: module.TutorialOverlay }))),
);
import { useTutorial } from './tutorials/useTutorial';
import type {
  TutorialNavigation,
  TutorialProgress,
  TutorialStep,
} from './tutorials/types';
import { consumeStartupPending, onEntryUnlock } from './lib/startup';
import {
  closeOwnerAnnouncementForSession,
  neverShowOwnerAnnouncement,
  ownerAnnouncementClosedThisSession,
  ownerAnnouncementDismissed,
} from './lib/ownerAnnouncement';
import {
  NEW_FEATURE_TUTORIAL_SECTION,
  RELEASE_VERSION,
  shouldAnnounceRelease,
} from './release/release';
import {
  dismissReminder,
  dismissReminderPermanently,
  reminderSuppressed,
  resetReminder,
  shouldShowAccountReminder,
} from './lib/accountReminder';
import {
  applyTabIdentity,
  DEFAULT_TAB_IDENTITY,
  type TabIdentity,
} from './lib/tabIdentity';
import { loadTabIdentity, saveTabIdentity } from './lib/userData';
import { forgetSavedAccount, rememberSession, refreshRememberedToken } from './lib/accounts';
import { fontStack, timeSettingsOf } from './lib/personalization';
import { applyTheme } from './theme/apply';
import { resolveTheme } from './theme/palette';
import { AmbientLayer } from './theme/Ambient';
import {
  getUnreadSummary,
  loadConversations,
  setUnreadSummary,
  summarizeUnread,
  unreadBadge,
  watchUnreadSummary,
  type ChatUnreadSummary,
} from './lib/chat';
import {
  disconnectNotifications,
  getNotificationUnread,
  loadNotificationUnread,
  setNotificationUnread,
  watchNotificationUnread,
  watchNotifications,
} from './lib/notifications';
import { formatClock, formatDate } from './lib/timeSettings';

const APPS: GameEntry[] = [
  {
    id: 'youtube',
    title: 'YouTube',
    path: '',
    categories: [],
    kind: 'stream',
    aliases: ['yt', 'videos', 'streaming', 'stream'],
    source: 'Official YouTube privacy-enhanced embed (youtube-nocookie.com)',
  },
  ...GUST_ENTRIES,
  {
    id: 'suggestions',
    title: 'Feedback',
    path: '/games/suggestions.html',
    categories: [],
    kind: 'app',
    aliases: ['request', 'feedback', 'ideas', 'suggestions'],
  },
  {
    id: 'code-editor',
    title: 'Code Editor',
    path: '/games/Code%20Editor%20(1).html',
    categories: [],
    kind: 'app',
    aliases: ['vscode', 'editor', 'programming'],
  },
];

// One card per application: Everythingle, Krillionverse, YouTube, Feedback and
// Code Editor. Featured trivia games are added to the Applications tab from the
// centralized Trivia Games catalog below, never as duplicate records.
const APPS_GRID = [...APPS];

// All trivia cards: the original ten GUST/dedicated launchers plus the
// verified GUST trivia catalog. The grid and search are alphabetical.
const TRIVIA_ENTRIES: GameEntry[] = [...TRIVIA_CORE_ENTRIES, ...TRIVIA_GUST_ENTRIES];
const TRIVIA_GRID = [...TRIVIA_ENTRIES].sort((a, b) =>
  a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }),
);
const TRIVIA_CATEGORY_KEYS: Category[] = [
  'trivia',
  'history',
  'geography',
  'movies',
  'music',
  'sports',
  'gaming',
  'anime',
  'pokemon',
  'food',
  'math',
  'word',
  'science',
  'estimation',
  'medical',
  'art',
  'literature',
  'puzzle',
  'casual',
  'party',
  'multiplayer',
];
const TRIVIA_CATEGORIES = TRIVIA_CATEGORY_KEYS
  .filter((key) => TRIVIA_GRID.some((entry) => entry.categories.includes(key)))
  .map((key) => ({ key, label: CATEGORIES.find((entry) => entry.key === key)?.label ?? key }));

// Featured Trivia entries come from data/featuredTrivia.ts, which resolves the
// stable ids to the same objects used by Trivia Games. Applications and Trivia
// therefore share artwork, launch paths, favorites keys and details without
// creating a second game record.
const APPS_TAB_ENTRIES: GameEntry[] = [...APPS_GRID, ...FEATURED_TRIVIA_ENTRIES];

// A catalogue row and its curated row share one id. The catalogue row owns the
// local artwork, launch path and stable id; the curated row supplies the
// provenance (source and description) that the player no longer displays.
const CURATED_BY_ID = new Map([...APPS_GRID, ...TRIVIA_GRID].map((entry) => [entry.id, entry]));
function withCuratedProvenance(entry: GameEntry): GameEntry {
  const curated = CURATED_BY_ID.get(entry.id);
  if (!curated) return entry;
  return {
    ...entry,
    source: entry.source ?? curated.source,
    description: entry.description ?? curated.description,
    aliases: [...new Set([...(entry.aliases ?? []), ...(curated.aliases ?? [])])],
  };
}

// The Games grid already carries both Krillion titles from the catalogue
// (clkrillion, clkrillion-backup), so they are not added a second time.
const GAME_ENTRIES = legacyCatalog.map(withCuratedProvenance);
// Curated Apps and Trivia entries win when an ID also exists in the legacy
// catalogue; this keeps thumbnails/descriptions without creating a second
// search card.
const SEARCHABLE = [...new Map([...APPS_GRID, ...TRIVIA_GRID, ...legacyCatalog].map((entry) => [entry.id, entry])).values()]
  .map(withCuratedProvenance);
// Two hot paths resolve a game by id: the recently-played list and the
// collections panel. A linear find over ~2,700 entries per row is measurable
// work on a low-end machine, so the index is built once.
const SEARCHABLE_BY_ID = new Map(SEARCHABLE.map((game) => [game.id, game]));

type Tab = 'games' | 'trivia' | 'apps' | 'proxies' | 'friends' | 'notifications' | 'chat';

// Notifications sits immediately to the left of Chat. Trivia Games follows the
// main Games catalog; actual applications stay under Apps.
const TABS: Tab[] = ['games', 'trivia', 'apps', 'proxies', 'friends', 'notifications', 'chat'];
const TAB_LABELS: Record<Tab, string> = {
  games: 'Games',
  trivia: 'Trivia Games',
  apps: 'Apps',
  proxies: 'Proxies',
  friends: 'Friends',
  notifications: 'Notifications',
  chat: 'Chat',
};

function prefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function useTheme() {
  const [theme, setTheme] = useState<ThemePreference>(() => {
    try {
      const stored = localStorage.getItem('geegle-theme');
      return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch {
      return 'system';
    }
  });
  const [dark, setDark] = useState<boolean>(() => theme === 'dark' || (theme === 'system' && prefersDark()));

  useEffect(() => {
    const apply = () => {
      const next = theme === 'dark' || (theme === 'system' && prefersDark());
      document.documentElement.classList.toggle('dark', next);
      setDark(next);
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  return { theme, setTheme, dark };
}

/** Short dialog entrance that is skipped when reduced motion is requested. */
function dialogMotion(reduce: boolean | null) {
  return {
    initial: reduce ? false : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: reduce ? { opacity: 1 } : { opacity: 0, y: 8 },
    transition: { duration: reduce ? 0 : 0.18, ease: 'easeOut' as const },
  };
}

export default function App() {
  const [showLanding, setShowLanding] = useState(
    () => !(history.state?.geegleView === 'library' || location.hash === '#games')
  );
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [category, setCategory] = useState('all');
  const [appsCategory, setAppsCategory] = useState<'all' | 'featured-trivia'>('all');
  const [triviaCategory, setTriviaCategory] = useState<Category | 'all'>('all');
  const [triviaSort, setTriviaSort] = useState<'az' | 'za'>('az');
  const [filters, setFilters] = useState<AdvancedFilterState>(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Personal nicknames belong to the signed-in account and only feed that
  // account's search index; they are never written into catalog metadata.
  const [nicknames, setNicknames] = useState<NicknameMap>({});
  const [categoriesCollapsed, setCategoriesCollapsed] = useState(() => {
    try {
      return localStorage.getItem('geegle-categories-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [headerOffset, setHeaderOffset] = useState(150);
  const [tabIdentity, setTabIdentity] = useState<TabIdentity>(DEFAULT_TAB_IDENTITY);
  const headerRef = useRef<HTMLElement>(null);

  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const [authOpen, setAuthOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('theme');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authUsername, setAuthUsername] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  // A guest's chosen destination waits here while the reminder or the account
  // form is open, so closing the form never launches it by accident.
  const [pendingLaunch, setPendingLaunch] = useState<GameEntry | null>(null);
  const [reminderOpen, setReminderOpen] = useState(false);
  // Mirrors the persistent "Don't remind me again" preference for Settings.
  const [accountReminderOff, setAccountReminderOff] = useState(() => reminderSuppressed());
  const authFromReminderRef = useRef(false);
  const reduceMotion = useReducedMotion();

  // Saved accounts keep a refresh token (never a password) so switching does
  // not ask for one again. The directory follows Supabase's token rotation.
  useEffect(() => {
    if (!auth.session) return;
    rememberSession(auth.session);
    refreshRememberedToken(auth.session);
  }, [auth.session]);

  // "Add another account" signs out locally, then reloads here with a flag so
  // the sign-in form opens while the previous account stays saved.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('addAccount') !== '1') return;
    params.delete('addAccount');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    authFromReminderRef.current = false;
    setAuthMode('login');
    setAuthOpen(true);
  }, []);

  const { theme, setTheme, dark } = useTheme();
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [showRecent, setShowRecent] = useState(false);
  // The startup wordmark is on by default. The device's mirror is read before
  // the first render, so turning it off takes effect on the next entry even
  // before an account's settings request resolves.
  const [startupAnimation, setStartupAnimation] = useState(readStartupAnimationLocal);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE_SETTINGS);
  const [solarNow, setSolarNow] = useState(() => new Date());
  const [queueOpen, setQueueOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [socialFriends, setSocialFriends] = useState<{ userId: string; username: string }[]>([]);
  const [serverDefaults, setServerDefaults] = useState<Record<string, number>>({});
  const [syncError, setSyncError] = useState<string | null>(null);
  const [landingAppearance, setLandingAppearance] = useState<{ owner: string; value: LandingAppearance | null } | null>(null);
  const [shortcut, setShortcut] = useState<NavigationShortcut>(DEFAULT_SHORTCUT);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  // The owner's message about chat, notifications and friends. It is separate
  // from the development notice above: that one is an inline card, this one is
  // a modal that waits for the library and for every other dialog to clear.
  const [ownerNoticeOpen, setOwnerNoticeOpen] = useState(false);
  const ownerNoticeShownRef = useRef(false);

  // Onboarding state: tutorial progress per feature+version, the once-per-
  // release acknowledgment, and the post-unlock startup stage.
  const [tutorialProgress, setTutorialProgress] = useState<TutorialProgress>({});
  const tutorialProgressRef = useRef(tutorialProgress);
  tutorialProgressRef.current = tutorialProgress;
  const [releaseAck, setReleaseAck] = useState<string | null>(null);
  const [releaseLoaded, setReleaseLoaded] = useState(false);
  const [releaseDismissed, setReleaseDismissed] = useState(false);
  const [startupStage, setStartupStage] = useState<'off' | 'wordmark' | 'reveal'>('off');
  const startupTimer = useRef<number | undefined>(undefined);
  // A slow account read must not overwrite a switch the visitor just used.
  // The decision state resets only when the account changes, not on retries.
  const startupLoad = useRef<StartupLoadState>({ owner: undefined, touched: false });
  // The catalog is mounted only after the startup overlay has had a painted
  // frame. Mounting 2,700 cards in the same commit as the wordmark is what used
  // to turn the unlock into a multi-second gray screen.
  const [contentReady, setContentReady] = useState(true);

  const [tab, setTab] = useState<Tab>('games');
  const [chatTarget, setChatTarget] = useState<{
    conversationId: string;
    messageId: string | null;
    nonce: number;
  } | null>(null);
  const [unread, setUnread] = useState<ChatUnreadSummary>(() => getUnreadSummary());
  const [notificationUnread, setNotificationUnreadState] = useState(() => getNotificationUnread());
  const [active, setActive] = useState<GameEntry | null>(null);
  const [youtubeOpen, setYoutubeOpen] = useState(false);
  const [activeProxy, setActiveProxy] = useState<{ url: string; title: string } | null>(null);
  const [pendingProxy, setPendingProxy] = useState<{ url: string; title: string } | null>(null);

  // The running game's save handle — logout awaits its real final save.
  const saveHandleRef = useRef<CloudSaveHandle | null>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  // One notice per library visit: signing in or loading settings must not
  // bring back a notice the visitor already dismissed for this visit.
  const noticeShownRef = useRef(false);

  const ownerRef = useRef(userId);
  const transitionRef = useRef(false);
  useEffect(() => {
    ownerRef.current = userId;
    setFavorites([]);
    setRecent([]);
    setShowRecent(false);
    setNoticeDismissed(false);
    setServerDefaults({});
    setSettingsLoaded(false);
    setAppearance(DEFAULT_APPEARANCE_SETTINGS);
    setTabIdentity(DEFAULT_TAB_IDENTITY);
    setShortcut(DEFAULT_SHORTCUT);
    setAnnouncementOpen(!announcementDismissed(userId));
    setTutorialProgress({});
    setReleaseAck(null);
    setReleaseLoaded(false);
    setReleaseDismissed(false);
    // The startup stage belongs to the entry sequence alone. Resetting it here
    // killed the wordmark whenever the auth session resolved just after the
    // visitor had already unlocked the library.
    setTheme('system');
    setSyncError(null);
    setNicknames(loadNicknames(userId));
    // Notifications belong to the account that was signed in.
    setUnreadSummary({ publicUnread: 0, privateUnread: 0 });
    const startupAccount = userId ?? null;
    startupLoad.current = beginStartupLoad(startupLoad.current, startupAccount);
    if (auth.loading) return;
    let cancelled = false;
    void Promise.all([
      loadFavorites(userId),
      loadRecent(userId),
      loadServerDefaults(userId),
      loadTheme(userId),
      loadRecentVisible(userId),
      loadLibraryNoticeDismissed(userId),
      loadAppearanceSettings(userId),
      loadNavigationShortcut(userId),
      loadStartupAnimation(userId),
    ]).then(([f, r, servers, savedTheme, recentVisible, notice, savedAppearance, savedShortcut, startup]) => {
      if (cancelled) return;
      setFavorites(f.data ?? []);
      setRecent(r.data ?? []);
      setServerDefaults(servers.data ?? {});
      setShowRecent(recentVisible.data === true);
      setNoticeDismissed(notice.data === true);
      const saved = savedAppearance.data ?? DEFAULT_APPEARANCE_SETTINGS;
      setAppearance(saved);
      if (savedShortcut.data) setShortcut(savedShortcut.data);
      // If the visitor used the switch while this read was in flight, or the
      // response belongs to a previous account, their choice wins; otherwise
      // accept the account value and mirror it locally.
      const accepted = acceptStartupValue(
        startupLoad.current,
        startupAccount,
        startup.ok,
        startup.data !== false,
      );
      if (accepted !== null) {
        setStartupAnimation(accepted);
        rememberStartupAnimationLocal(accepted);
      }
      const t = saved.mode !== 'system' ? saved.mode : savedTheme.data;
      setTheme(t === 'dark' || t === 'light' ? t : 'system');
      setSettingsLoaded(true);
      setSyncError(
        f.error ?? r.error ?? servers.error ?? savedTheme.error ?? recentVisible.error ?? notice.error ??
        savedAppearance.error ?? savedShortcut.error ?? startup.error ?? null,
      );
    });
    return () => { cancelled = true; };
  }, [auth.loading, userId, setTheme]);

  // Tab identity is per account; defaults are restored on account change.
  useEffect(() => {
    if (auth.loading) return;
    let cancelled = false;
    void loadTabIdentity(userId).then((result) => {
      if (cancelled) return;
      setTabIdentity(result.data ?? DEFAULT_TAB_IDENTITY);
      if (!result.ok && result.error) setSyncError(result.error);
    });
    return () => { cancelled = true; };
  }, [auth.loading, userId]);

  useEffect(() => {
    applyTabIdentity(tabIdentity);
  }, [tabIdentity]);

  // The sticky header grows or shrinks with the viewport and the category row;
  // letter navigation and scroll margins use its real measured height.
  useEffect(() => {
    const element = headerRef.current;
    if (!element) return;
    const update = () => setHeaderOffset(element.getBoundingClientRect().height);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [showLanding, tab]);

  // The landing's light/dark choice is its own: it reads the landing preference
  // (account value first, then this device's cache) and the system setting, not
  // the authenticated theme mode. The sign-in dialog uses a neutral palette in
  // that same mode so it cannot inherit a custom accent either.
  const landingPreference = useMemo(
    () =>
      (landingAppearance?.owner === userId ? landingAppearance.value : null)
      ?? readCachedAppearance(userId ?? undefined)
      ?? DEFAULT_APPEARANCE,
    [landingAppearance, userId],
  );
  const landingDark =
    landingPreference.mode === 'system' ? systemDark : landingPreference.mode === 'dark';

  // Automatic day/night uses the real sunrise and sunset for Manhasset. The
  // calculation is refreshed every minute so a date change or sunset takes
  // effect without a reload, and offline use keeps a local astronomical value.
  useEffect(() => {
    setSolarNow(new Date());
    const timer = window.setInterval(() => setSolarNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const solar = useMemo(() => solarEvents(solarNow), [solarNow]);
  const dayPeriod = daylightAt(solarNow, solar);
  const auto = appearance.advanced.autoTheme;
  const effectiveTheme = auto.enabled
    ? dayPeriod === 'day'
      ? auto.dayTheme
      : auto.nightTheme
    : appearance.theme;
  // Automatic day/night is one appearance system: daylight uses the light
  // ramp and night uses the dark ramp, regardless of the manual mode saved for
  // when the schedule is off. Previously only the preset changed, so a visitor
  // in light mode kept a light page after sunset.
  const effectiveDark = auto.enabled ? dayPeriod === 'night' : dark;
  // Each period can have its own wallpaper; without one the manual wallpaper
  // stays in use, so enabling automatic mode never loses an existing image.
  const effectiveWallpaper = auto.enabled
    ? dayPeriod === 'day'
      ? auto.dayWallpaper ?? appearance.wallpaper
      : auto.nightWallpaper ?? appearance.wallpaper
    : appearance.wallpaper;

  const rendering = useMemo(
    () =>
      resolveRendering({
        advanced: appearance.advanced,
        wallpaper: effectiveWallpaper,
        ambientEnabled: appearance.ambient,
        performance: appearance.performance,
        systemReducedMotion: Boolean(reduceMotion),
        defaultAdvanced: DEFAULT_ADVANCED_APPEARANCE,
      }),
    [appearance.advanced, appearance.ambient, appearance.performance, effectiveWallpaper, reduceMotion],
  );

  // One pass per change: the preset resolves the whole palette (neutral ramp,
  // surfaces, chat colours, ambient wash), then explicit component overrides
  // are layered on top. CSS variables carry it to every authored surface, and
  // the advanced pass adds shape, density, transparency and ambient controls.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.geegleSurface = showLanding ? 'landing' : 'app';
    root.dataset.geegleLandingMode = landingDark ? 'dark' : 'light';

    if (showLanding) {
      // The public page is a separate appearance system. Apply a neutral theme
      // only so the shared sign-in dialog follows the landing's mode, and clear
      // every document-level effect of the signed-in theme (wallpaper, font).
      applyTheme('neutral', landingDark);
      root.classList.toggle('dark', landingDark);
      root.style.removeProperty('--geegle-font');
      const body = document.body.style;
      body.backgroundImage = '';
      body.backgroundSize = '';
      body.backgroundPosition = '';
      body.backgroundAttachment = '';
      body.backgroundRepeat = '';
      return;
    }

    root.classList.toggle('dark', effectiveDark);
    applyTheme(effectiveTheme, effectiveDark, {
      background: appearance.background,
      card: appearance.card,
      header: appearance.header,
      accent: appearance.accent,
      text: appearance.fontColor,
      muted: appearance.muted,
      chat: appearance.chat,
      field: appearance.field,
      fieldText: appearance.fieldText,
      bubbleOut: appearance.bubbleOut,
      bubbleIn: appearance.bubbleIn,
    });
    applyAdvancedAppearance(appearance.advanced, rendering);
    if (appearance.font !== 'default') root.style.setProperty('--geegle-font', fontStack(appearance.font));
    else root.style.removeProperty('--geegle-font');
    root.dataset.geegleAutoTheme = auto.enabled ? dayPeriod : 'off';
  }, [
    appearance.theme,
    appearance.background,
    appearance.card,
    appearance.header,
    appearance.accent,
    appearance.bubbleOut,
    appearance.bubbleIn,
    appearance.muted,
    appearance.chat,
    appearance.field,
    appearance.fieldText,
    appearance.font,
    appearance.fontColor,
    appearance.advanced,
    appearance.ambient,
    appearance.performance,
    effectiveTheme,
    effectiveWallpaper,
    auto.enabled,
    dayPeriod,
    effectiveDark,
    showLanding,
    landingDark,
    rendering,
  ]);

  // The ambient wash follows the preset (and any colour override), so turning
  // the mode off leaves the chosen colours exactly as they were.
  const ambientPalette = useMemo(
    () =>
      resolveTheme(effectiveTheme, effectiveDark, {
        accent: appearance.accent,
        bubbleOut: appearance.bubbleOut,
      }).ambient,
    [effectiveTheme, appearance.accent, appearance.bubbleOut, effectiveDark],
  );

  // The Chat tab badge reads the same summary Chat derives from its list.
  useEffect(() => watchUnreadSummary(() => setUnread(getUnreadSummary())), []);
  useEffect(() => watchNotificationUnread(() => setNotificationUnreadState(getNotificationUnread())), []);

  // Notifications arrive while any tab is open: one counter, reconciled by the
  // notification store and shared with the notification centre.
  useEffect(() => {
    if (!userId) {
      disconnectNotifications();
      setNotificationUnread(0);
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      const count = await loadNotificationUnread();
      if (!cancelled) setNotificationUnread(count);
    };
    void refresh();
    // The notification store already reconciles on visibility, focus, online
    // and its 15-second timer; this badge only reads the shared counter.
    const stop = watchNotifications(userId, () => {
      void refresh();
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [userId]);

  // Unread totals have to be right even while Chat is closed, so the badge is
  // fed from here rather than only from the Chat tab being mounted. The overview
  // is read on a visible beat (and immediately on focus/online); private chat
  // rows are not published to Realtime, so there is no event to wait for.
  useEffect(() => {
    if (!userId) {
      setUnreadSummary({ publicUnread: 0, privateUnread: 0 });
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      const result = await loadConversations();
      if (!cancelled && result.ok) setUnreadSummary(summarizeUnread(result.data ?? []));
    };
    void refresh();
    const timer = window.setInterval(refresh, 15_000);
    const wake = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
    };
  }, [userId]);

  // Optional clock and date widgets; the timer only runs while one is shown.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!appearance.clock && !appearance.date) return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, [appearance.clock, appearance.date]);
  const timeSettings = timeSettingsOf(appearance);
  const clockText = formatClock(now, timeSettings);
  const dateText = formatDate(now, timeSettings);

  // One presence subscription serves both the visitor counter and Friends.
  const presence = useSocialPresence({ userId, enabled: !showLanding && startupStage === 'off' });

  // The library notice appears on entry unless the user opted out permanently.
  useEffect(() => {
    if (showLanding || !settingsLoaded || noticeDismissed || noticeShownRef.current) return;
    noticeShownRef.current = true;
    setNoticeOpen(true);
  }, [showLanding, settingsLoaded, noticeDismissed]);

  /** Closes the account form. A destination waiting behind it is kept. */
  const closeAuth = useCallback(() => {
    setAuthOpen(false);
    const fromReminder = authFromReminderRef.current;
    authFromReminderRef.current = false;
    if (fromReminder && pendingLaunch) setReminderOpen(true);
  }, [pendingLaunch]);

  // Escape closes the account form, matching every other dialog.
  useEffect(() => {
    if (!authOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAuth();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authOpen, closeAuth]);

  // Close the account menu on outside click or Escape.
  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) setAccountMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [accountMenuOpen]);

  // One ordinary navigation shortcut. It never fires while the visitor is
  // typing or when a modifier is held, and it performs a normal page load.
  useEffect(() => {
    if (!shortcut.enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || !shortcutMatches(event, shortcut)) return;
      if (isEditableTarget(event.target)) return;
      if (authOpen || settingsOpen) return;
      event.preventDefault();
      window.location.assign(shortcut.destination);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authOpen, settingsOpen, shortcut]);

  const handleSaveShortcut = async (value: NavigationShortcut) => {
    const previous = shortcut;
    setShortcut(value);
    const result = await saveNavigationShortcut(value, userId);
    if (!result.ok) {
      setShortcut(previous);
      throw new Error(result.error ?? 'Could not save the shortcut.');
    }
  };

  // Load onboarding progress and the release acknowledgment for this identity.
  useEffect(() => {
    if (auth.loading) return;
    let cancelled = false;
    void loadTutorialProgress(userId).then((result) => {
      if (!cancelled && result.ok && result.data) setTutorialProgress(result.data);
    });
    void loadReleaseAcknowledged(userId).then((result) => {
      if (cancelled) return;
      setReleaseAck(result.ok ? result.data ?? null : null);
      setReleaseLoaded(true);
    });
    return () => { cancelled = true; };
  }, [auth.loading, userId]);

  // Steps name the destination; the shell performs the real navigation.
  const tutorialNavigate = useCallback((navigation: TutorialNavigation | undefined) => {
    if (!navigation) return;
    // A tour owns the screen. Transient dialogs from the library entry (the
    // notice and the pending-launch reminder) would otherwise sit above the
    // spotlight and make the highlighted control unclickable.
    setNoticeOpen(false);
    setReminderOpen(false);
    if (navigation.view === 'library') setShowLanding(false);
    if (navigation.scrollTop) window.scrollTo({ top: 0 });
    if (navigation.expandCategories) setCategoriesCollapsed(false);
    if (navigation.tab) {
      setTab(navigation.tab);
      setSearchQuery('');
      setSearchInput('');
      setSearchOpen(false);
    }
    if (navigation.settingsTab) {
      setSettingsTab(navigation.settingsTab);
      setSettingsOpen(true);
    } else if (navigation.closeSettings) {
      setSettingsOpen(false);
    }
  }, []);

  const completeTutorialStep = useCallback(
    (step: TutorialStep) => {
      const previous = tutorialProgressRef.current;
      if (previous[step.feature] === step.featureVersion) return;
      const next = { ...previous, [step.feature]: step.featureVersion };
      tutorialProgressRef.current = next;
      setTutorialProgress(next);
      void saveTutorialProgress(next, userId).then((result) => {
        if (!result.ok && result.error) setSyncError(`Tutorial progress not synced: ${result.error}`);
      });
    },
    [userId],
  );

  const tutorial = useTutorial({
    signedIn: Boolean(userId),
    reduceMotion: Boolean(reduceMotion),
    onNavigate: tutorialNavigate,
    onStepComplete: completeTutorialStep,
  });

  const finishStartup = useCallback(() => {
    setStartupStage('reveal');
    window.clearTimeout(startupTimer.current);
    startupTimer.current = window.setTimeout(() => setStartupStage('off'), 1200);
  }, []);

  useEffect(() => () => window.clearTimeout(startupTimer.current), []);

  // The authorized library entry is the transition the startup sequence
  // belongs to: SearchLanding hands the visitor to the shell through
  // openLibrary, the only path from the landing page into the library, and no
  // reload, tab change or account switch reaches it. The stage is set in the
  // same event as the view switch, so React commits one frame and the library
  // is never painted before the wordmark.
  // One transition into the wordmark: openLibrary and the one-shot entry
  // unlock both use it, so the two entry paths cannot drift apart.
  const beginStartupStage = useCallback(() => {
    window.clearTimeout(startupTimer.current);
    setContentReady(false);
    setStartupStage('wordmark');
  }, []);

  const startStartup = useCallback(() => {
    // A password unlock queued by the entry gate is this same visit; consume it
    // so the sequence cannot play a second time.
    consumeStartupPending();
    // Fetch (never mount) the catalog chunk during entry in every mode. The
    // wordmark used to be the only path that warmed it; with the preference off
    // (or reduced motion) the Apps tab then paid the whole chunk download
    // after the click. The animation stays a preference, not a requirement for
    // a fast library.
    void import('./components/Library');
    if (reduceMotion || !startupAnimation) {
      setStartupStage('off');
      setContentReady(true);
      return;
    }
    beginStartupStage();
  }, [reduceMotion, startupAnimation, beginStartupStage]);

  // Two frames: the first commits the overlay, the second lands after it has
  // been painted. Only then may the expensive catalog work begin.
  useEffect(() => {
    if (startupStage !== 'wordmark' || contentReady) return;
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => setContentReady(true));
    });
    return () => {
      window.cancelAnimationFrame(first);
      window.cancelAnimationFrame(second);
    };
  }, [startupStage, contentReady]);

  // Popups wait for the startup screen: an entry notice, release note, tour or
  // reminder must not cover the wordmark or the reveal it is part of.
  const startupRunning = startupStage !== 'off';

  // The owner announcement belongs to the actual library, after the startup
  // animation, and never to the public landing page. It waits for the existing
  // library notice, reminder, sign-in form, settings and tour to finish so two
  // dialogs never stack. The short delay lets a closing notice finish its exit
  // animation before this modal paints. Once it has appeared in this tab it
  // does not reappear on ordinary navigation.
  useEffect(() => {
    if (ownerNoticeShownRef.current) return;
    if (showLanding || startupStage !== 'off' || tab === 'chat') return;
    if (ownerAnnouncementDismissed() || ownerAnnouncementClosedThisSession()) return;
    if (
      active || activeProxy || youtubeOpen || pendingProxy || noticeOpen ||
      reminderOpen || authOpen || settingsOpen || tutorial.active
    ) return;
    const timer = window.setTimeout(() => {
      if (ownerNoticeShownRef.current) return;
      ownerNoticeShownRef.current = true;
      setOwnerNoticeOpen(true);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [
    showLanding, startupStage, tab, active, activeProxy, youtubeOpen, pendingProxy,
    noticeOpen, reminderOpen, authOpen, settingsOpen, tutorial.active,
  ]);

  // Opening a game or the chat surface while the announcement is up closes it
  // for this session. It was shown; it must not cover a live conversation or
  // return after every game as a second interruption.
  useEffect(() => {
    if (!ownerNoticeOpen) return;
    if (!active && !activeProxy && !youtubeOpen && tab !== 'chat') return;
    setOwnerNoticeOpen(false);
    closeOwnerAnnouncementForSession();
  }, [active, activeProxy, youtubeOpen, tab, ownerNoticeOpen]);

  // One animation per successful entry-password unlock. The pending flag is set
  // by the gate and consumed exactly once; reduced motion skips it entirely.
  useEffect(() => {
    if (reduceMotion || !startupAnimation) {
      consumeStartupPending();
      return;
    }
    const landingVisible = showLanding;
    const trigger = () => {
      if (landingVisible) return;
      if (consumeStartupPending()) beginStartupStage();
    };
    trigger();
    return onEntryUnlock(trigger);
  }, [showLanding, reduceMotion, startupAnimation, beginStartupStage]);

  const handleStartupAnimation = (enabled: boolean) => {
    startupLoad.current = markStartupTouched(startupLoad.current);
    setStartupAnimation(enabled);
    void saveStartupAnimation(enabled, userId).then((res) => {
      if (ownerRef.current === userId && !res.ok && res.error) {
        setSyncError(`Setting not synced: ${res.error}`);
      }
    });
  };

  const acknowledgeRelease = useCallback(async () => {
    setReleaseDismissed(true);
    setReleaseAck(RELEASE_VERSION);
    const result = await saveReleaseAcknowledged(RELEASE_VERSION, userId);
    if (!result.ok && result.error) setSyncError(`Release note not synced: ${result.error}`);
  }, [userId]);

  const closeGame = useCallback(async () => {
    if (transitionRef.current) return false;
    transitionRef.current = true;
    try {
      const result = await saveHandleRef.current?.close();
      return !result || result.ok || window.confirm(`${result.error} Continue with progress kept on this device?`);
    } finally {
      transitionRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!showLanding || auth.loading || !userId) return;
    let current = true;
    void loadLandingAppearance(userId).then((result) => {
      if (current && result.ok) setLandingAppearance({ owner: userId, value: result.data ?? null });
    });
    return () => { current = false; };
  }, [showLanding, auth.loading, userId]);

  const openLibrary = () => {
    noticeShownRef.current = false;
    if (history.state?.geegleView !== 'library') {
      history.pushState({ geegleView: 'library' }, '', location.pathname + location.search);
    }
    startStartup();
    setTab('games');
    setShowLanding(false);
  };

  // A player gets its own history entry so Back closes the player and keeps the
  // library state (search, filters, scroll) instead of leaving the library.
  // Exit replaces that entry, so Forward never resurrects a closed player.
  const pushPlayerHistory = useCallback((id: string) => {
    const url = location.pathname + location.search;
    const state = { geegleView: 'library', geeglePlayer: id };
    if (history.state?.geeglePlayer) {
      history.replaceState(state, '', url);
      return;
    }
    // Back must land on the library, not on the landing page: if the player was
    // opened from a non-library entry, give it a library entry to return to.
    if (history.state?.geegleView !== 'library') {
      history.pushState({ geegleView: 'library' }, '', url);
    }
    history.pushState(state, '', url);
  }, []);

  const commitSearch = useCallback(() => {
    setSearchQuery(searchInput.trim());
    setSearchOpen(false);
    setActiveSuggestion(-1);
    window.scrollTo({ top: 0 });
  }, [searchInput]);

  const clearSearch = () => {
    setSearchInput('');
    setSearchQuery('');
    setSearchOpen(false);
    setActiveSuggestion(-1);
  };

  const openLanding = useCallback(async (historyTraversal = false) => {
    if (!await closeGame()) {
      if (historyTraversal && location.hash !== '#games') history.pushState(null, '', '#games');
      return;
    }
    setActive(null);
    setActiveProxy(null);
    setYoutubeOpen(false);
    if (!historyTraversal && history.state?.geegleView === 'library') {
      history.replaceState({ geegleView: 'landing' }, '', location.pathname + location.search);
    }
    noticeShownRef.current = false;
    setNoticeOpen(false);
    setReminderOpen(false);
    setPendingLaunch(null);
    setShowLanding(true);
    window.scrollTo(0, 0);
  }, [closeGame]);

  // Canonical navigation lives at the root URL: the view is history state, not
  // a fragment. Old #games bookmarks are normalized to the same clean URL.
  useEffect(() => {
    const library = location.hash === '#games' || history.state?.geegleView === 'library';
    history.replaceState(
      { geegleView: library ? 'library' : 'landing' },
      '',
      location.pathname + location.search
    );
  }, []);

  // Old #games links keep working, but the app immediately rewrites them to
  // the canonical root URL so the fragment does not persist.
  useEffect(() => {
    const onHash = () => {
      if (location.hash !== '#games') return;
      setShowLanding(false);
      history.replaceState({ geegleView: 'library' }, '', location.pathname + location.search);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const navigate = () => {
      if (history.state?.geeglePlayer) {
        // Forward into a visited player entry: leave the player closed and
        // normalize the entry so it behaves like the library it now shows.
        history.replaceState({ geegleView: 'library' }, '', location.pathname + location.search);
        setShowLanding(false);
        return;
      }
      if (active || activeProxy || youtubeOpen) {
        // Back from a player: close it and keep the mounted library exactly as
        // it was. Do not route through openLanding, which would leave the library.
        void (async () => {
          if (!await closeGame()) return;
          setActive(null);
          setActiveProxy(null);
          setYoutubeOpen(false);
          setShowLanding(false);
        })();
        return;
      }
      if (history.state?.geegleView === 'library') setShowLanding(false);
      else if (!showLanding) void openLanding(true);
    };
    window.addEventListener('popstate', navigate);
    return () => window.removeEventListener('popstate', navigate);
  }, [active, activeProxy, youtubeOpen, showLanding, openLanding, closeGame]);

  // Exit buttons, tab switches and sign-out close the player without touching
  // history. Consume the player entry with a Back traversal instead of
  // replacing it: replacing would leave a new library entry behind on every
  // launch, so repeated opening grew history until Back no longer left the
  // library. The player entry always has a library entry beneath it.
  useEffect(() => {
    if (active || activeProxy || youtubeOpen) return;
    if (!history.state?.geeglePlayer) return;
    history.back();
  }, [active, activeProxy, youtubeOpen]);

  // Search indexes are built the first time a search needs them and reused
  // until this account's nicknames change. The landing page never builds them.
  const gameSearchIndex = useCallback(
    () => gameIndex(SEARCHABLE, nicknames),
    [nicknames],
  );
  const appSearchIndex = useCallback(() => appIndex(APPS_TAB_ENTRIES, nicknames), [nicknames]);
  const triviaSearchIndex = useCallback(() => triviaIndex(TRIVIA_GRID, nicknames), [nicknames]);

  // Warm both indexes as separate idle tasks once the library is on screen.
  useEffect(() => {
    if (showLanding) return;
    let cancel: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      cancel = warmCatalogIndexes(SEARCHABLE, APPS_TAB_ENTRIES, nicknames);
    }, 900);
    return () => {
      window.clearTimeout(timer);
      cancel?.();
    };
  }, [showLanding, nicknames]);

  // The player component is a tiny lazy chunk, not the application itself.
  // Fetch it once the library has painted so the first card click does not pay
  // for a script download before the player shell can appear.
  useEffect(() => {
    if (showLanding) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) void import('./components/ExternalAppPlayer');
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showLanding]);

  const suggestions = useMemo(
    () => (searchOpen && searchInput.trim()
      ? searchIndex(gameSearchIndex(), searchInput, 6).map((result) => result.entry)
      : []),
    [searchOpen, searchInput, gameSearchIndex]
  );

  // Search and the existing category row narrow the catalog first; the advanced
  // facets then narrow that result, so their counts describe the current view.
  const searchedGames = useMemo(() => {
    const base = searchQuery
      ? searchIndex(gameSearchIndex(), searchQuery, GAME_ENTRIES.length).map((result) => result.entry)
      : GAME_ENTRIES;
    return category === 'all' ? base : base.filter((entry) => entry.categories.includes(category as never));
  }, [searchQuery, category, gameSearchIndex]);

  const facetCounts = useMemo(() => countFacets(searchedGames, capabilitiesOf), [searchedGames]);

  const filteredGames = useMemo(
    () => applyAdvancedFilters(searchedGames, filters, capabilitiesOf),
    [searchedGames, filters]
  );

  const filteredApps = useMemo(() => {
    const base = searchQuery
      ? searchIndex(appSearchIndex(), searchQuery, APPS_TAB_ENTRIES.length).map((result) => result.entry)
      : APPS_TAB_ENTRIES;
    return appsCategory === 'featured-trivia'
      ? base.filter((entry) => FEATURED_TRIVIA_ID_SET.has(entry.id))
      : base;
  }, [searchQuery, appsCategory, appSearchIndex]);

  const filteredTrivia = useMemo(() => {
    const base = searchQuery
      ? searchIndex(triviaSearchIndex(), searchQuery, TRIVIA_GRID.length).map((result) => result.entry)
      : TRIVIA_GRID;
    const byCategory = triviaCategory === 'all'
      ? base
      : base.filter((entry) => entry.categories.includes(triviaCategory));
    return [...byCategory].sort((a, b) =>
      triviaSort === 'az'
        ? a.title.localeCompare(b.title, 'en', { sensitivity: 'base' })
        : b.title.localeCompare(a.title, 'en', { sensitivity: 'base' }),
    );
  }, [searchQuery, triviaCategory, triviaSort, triviaSearchIndex]);

  const filteredProxies = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return term
      ? PROXY_SERVICES.filter((service) => service.name.toLowerCase().includes(term))
      : PROXY_SERVICES;
  }, [searchQuery]);

  const handleAuth = async (mode: 'login' | 'register') => {
    // One request at a time: pressing Enter while a submit is in flight must
    // not queue a second sign-up or sign-in.
    if (authBusy) return;
    if (!await closeGame()) return;
    setActive(null);
    setActiveProxy(null);
    setAuthBusy(true);
    setAuthError(null);
    try {
      const error =
        mode === 'login'
          ? await auth.signIn(authUsername, authPassword)
          : await auth.signUp(authUsername, authPassword);
      if (error) setAuthError(error);
      else {
        // The pending destination is launched by the effect below once the
        // signed-in user is available, never from a stale closure.
        setAuthOpen(false);
        setAuthPassword('');
        authFromReminderRef.current = false;
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (!await closeGame()) return;
    transitionRef.current = true;
    flushSync(() => {
      setActive(null);
      setActiveProxy(null);
      setSettingsOpen(false);
      setAccountMenuOpen(false);
      setPendingLaunch(null);
      setReminderOpen(false);
      authFromReminderRef.current = false;
    });
    try {
      const error = await auth.signOut();
      if (error) setSyncError(`Could not sign out: ${error}`);
      else if (userId) forgetSavedAccount(userId);
    } finally {
      transitionRef.current = false;
    }
  };

  const performLaunch = useCallback(
    async (g: GameEntry) => {
      if (active?.id === g.id || !await closeGame()) return;
      setActive(null);
      setActiveProxy(null);
      if (g.kind === 'stream' && g.id === 'youtube') {
        pushPlayerHistory(g.id);
        setYoutubeOpen(true);
        return;
      }
      pushPlayerHistory(g.id);
      setActive(g);
      const res = await trackPlay(g.id, userId);
      if (ownerRef.current !== userId) return;
      if (res.ok && res.data) setRecent(res.data);
      else if (res.error) setSyncError(res.error);
    },
    [active?.id, userId, closeGame, pushPlayerHistory]
  );

  // The guest reminder pauses the first launch of a browsing session without
  // losing the destination. Signed-in visitors go straight through.
  const launch = useCallback(
    async (g: GameEntry) => {
      if (active?.id === g.id || reminderOpen || pendingLaunch || authOpen) return;
      if (shouldShowAccountReminder({ signedIn: Boolean(userId), dismissed: reminderSuppressed() })) {
        setPendingLaunch(g);
        setReminderOpen(true);
        return;
      }
      await performLaunch(g);
    },
    [active?.id, authOpen, pendingLaunch, reminderOpen, userId, performLaunch]
  );

  // Signing in or creating an account opens the destination chosen before the
  // reminder appeared.
  useEffect(() => {
    if (!userId || !pendingLaunch) return;
    const target = pendingLaunch;
    setPendingLaunch(null);
    setReminderOpen(false);
    void performLaunch(target);
  }, [pendingLaunch, performLaunch, userId]);

  const continueAsGuest = (permanent = false) => {
    dismissReminder();
    if (permanent) {
      dismissReminderPermanently();
      setAccountReminderOff(true);
    }
    setReminderOpen(false);
    const target = pendingLaunch;
    setPendingLaunch(null);
    if (target) void performLaunch(target);
  };


  // Every proxy launch shows the safety notice first; the destination opens
  // only after the user confirms.
  const launchProxy = async (serviceId: string, index: number) => {
    if (pendingProxy || !await closeGame()) return;
    const service = PROXY_SERVICES.find((s) => s.id === serviceId);
    const endpoint = service?.endpoints[index] ?? service?.endpoints[0];
    if (!service || !endpoint || endpoint.available === false) return;
    setPendingProxy({ url: proxyUrl(service, index), title: service.name });
  };

  const toggleFav = async (gameId: string) => {
    const res = await toggleFavorite(gameId, userId);
    if (ownerRef.current !== userId) return;
    if (res.ok && res.data) {
      setFavorites(res.data);
      setSyncError(null);
    } else if (res.error) {
      setSyncError(`Could not save favorite: ${res.error}`);
    }
  };

  const custom = useLibraryCustomization({
    userId,
    authLoading: auth.loading,
    games: SEARCHABLE,
    favorites,
    recent,
    onLaunch: (game) => void launch(game),
    onToggleFavorite: (id) => void toggleFav(id),
    onSyncError: (error) => setSyncError(error),
    signedIn: Boolean(userId),
  });
  // Optional library sections are always laid out the same way: the owner
  // cancelled per-section rearrangement, so a stored hidden-section list is
  // kept for compatibility but never applied over the stable default layout.
  const activeCollectionCount = custom.collections.filter((entry) => !entry.collection.deletedAt).length;

  // The catalog is sorted once per data change; sorting 2,700 entries during
  // every render (and on every scroll frame) was pure waste.
  const { sortGames } = custom;
  // Search results are already ordered by relevance (exact title, alias, prefix,
  // fuzzy). Alphabetising them would put "BTD 5" above "Bloons TD 5" and break
  // exact-title ranking, so the visitor's sort choice applies to browsing only.
  const sortedGames = useMemo(
    () => (searchQuery ? filteredGames : sortGames(filteredGames)),
    [searchQuery, sortGames, filteredGames]
  );

  // Friends available for collection collaboration. Loaded only for accounts.
  useEffect(() => {
    if (!userId) {
      setSocialFriends([]);
      return;
    }
    let cancelled = false;
    void loadSocial().then((result) => {
      if (cancelled || !result.ok || !result.data) return;
      setSocialFriends(result.data.friends.map((friend) => ({ userId: friend.userId, username: friend.username })));
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Shared game and collection cards in Chat resolve through this shell. A card
  // carries only the permanent catalog id; it is looked up in the live catalog,
  // never trusted as a URL, and an unknown id is ignored rather than guessed.
  // This is the single listener for the event: a second one would launch the
  // same game twice for every shared card click.
  useEffect(() => {
    const openGame = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id !== 'string') return;
      const game = SEARCHABLE.find((entry) => entry.id === id);
      if (game) void launch(game);
    };
    const openCollection = () => setCollectionsOpen(true);
    window.addEventListener('geegle:open-game', openGame);
    window.addEventListener('geegle:open-collection', openCollection);
    return () => {
      window.removeEventListener('geegle:open-game', openGame);
      window.removeEventListener('geegle:open-collection', openCollection);
    };
  }, [launch]);

  const handleSaveTabIdentity = async (value: TabIdentity) => {
    const previous = tabIdentity;
    setTabIdentity(value);
    const result = await saveTabIdentity(value, userId);
    if (!result.ok) {
      setTabIdentity(previous);
      throw new Error(result.error ?? 'Could not save tab appearance.');
    }
  };

  const handleShowRecent = (visible: boolean) => {
    setShowRecent(visible);
    void saveRecentVisible(visible, userId).then((res) => {
      if (ownerRef.current === userId && !res.ok && res.error) setSyncError(`Setting not synced: ${res.error}`);
    });
  };

  const byId = useCallback((id: string) => SEARCHABLE_BY_ID.get(id), []);
  const recentEntries = useMemo(
    () => recent.map(byId).filter((g): g is GameEntry => Boolean(g)),
    [recent, byId]
  );

  // The account dialog belongs to both surfaces: the landing avatar and the
  // library header open the same form.
  const renderAuthDialog = () => (
  <AnimatePresence>
    {authOpen && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4"
        onClick={closeAuth}
        role="dialog"
        aria-modal="true"
        aria-label={authMode === 'login' ? 'Sign in' : 'Create account'}
      >
        <motion.div
          className="card w-full max-w-sm p-6"
          {...dialogMotion(reduceMotion)}
          onClick={(e) => e.stopPropagation()}
        >
          <h2 className="mb-1">{authMode === 'login' ? 'Sign in' : 'Create account'}</h2>
          <p className="mb-4 text-xs text-[var(--geegle-muted)]">
            Keep your progress and preferences across devices.
          </p>
          {!auth.enabled && (
            <div className="mb-4 flex gap-2 rounded-md bg-neutral-100 p-3 text-sm text-neutral-700">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>Accounts are not configured on this deployment.</span>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAuth(authMode);
            }}
          >
            <label className="label" htmlFor="auth-username">
              Username
            </label>
            <input
              id="auth-username"
              className="input mb-4"
              value={authUsername}
              onChange={(e) => setAuthUsername(e.target.value)}
              placeholder="3-32 characters"
              autoComplete="username"
              required
            />
            <label className="label" htmlFor="auth-password">
              Password
            </label>
            <PasswordInput
              id="auth-password"
              className="input mb-2"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
              required
            />
            {authError && (
              <p className="mb-2 text-sm text-red-600 dark:text-red-400" role="alert">
                {authError}
              </p>
            )}
            <button className="btn-primary w-full" disabled={authBusy} type="submit">
              {authBusy && <Loader2 className="animate-spin" size={16} />}
              {authMode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>
          <button
            className="mt-4 w-full text-center text-sm text-neutral-600 underline-offset-2 hover:underline"
            onClick={() => {
              setAuthMode(authMode === 'login' ? 'register' : 'login');
              setAuthError(null);
            }}
          >
            {authMode === 'login'
              ? "Don't have an account? Create one"
              : 'Already have an account? Sign in'}
          </button>
        </motion.div>
      </div>
    )}
  </AnimatePresence>
  );

  if (showLanding) {
    return (
      <>
      {/* The landing page has no wallpaper and no ambient wash: its appearance
          is its own system and must not inherit the library's. */}
      <SearchLanding
        signedIn={Boolean(userId)}
        onOpenLibrary={openLibrary}
        onAvatarClick={() => {
          if (userId) setSettingsOpen(true);
          else {
            authFromReminderRef.current = false;
            setAuthOpen(true);
            setAuthMode('login');
          }
        }}
        account={userId ? {
          id: userId,
          appearance: landingAppearance?.owner === userId ? landingAppearance.value : null,
          saveAppearance: async (value) => {
            if (ownerRef.current !== userId) throw new Error('Your account changed. Sign in again before syncing.');
            const result = await saveLandingAppearance(userId, value);
            if (!result.ok) throw new Error(result.error);
            if (ownerRef.current === userId) setLandingAppearance({ owner: userId, value });
          },
        } : undefined}
      />
      {renderAuthDialog()}
      </>
    );
  }

  // The startup wordmark owns the screen until it leaves; the shell is revealed
  // with a short fade rather than appearing underneath it mid-stroke.
  const chromeClass =
    startupStage === 'wordmark'
      ? 'invisible'
      : startupStage === 'reveal'
        ? 'geegle-reveal-chrome'
        : '';

  return (
    <div
      className={
        tab === 'chat'
          ? 'relative isolate flex h-[100dvh] flex-col overflow-hidden'
          : 'relative isolate flex min-h-screen flex-col'
      }
      data-chat-shell={tab === 'chat' ? 'locked' : 'scroll'}
      style={{ backgroundColor: effectiveWallpaper ? 'transparent' : 'var(--geegle-bg)' }}
    >
      <WallpaperLayer rendering={rendering} />
      {appearance.interactive.enabled && !rendering.wallpaper && (
        <InteractiveBackground
          settings={appearance.interactive}
          paused={Boolean(active || activeProxy || youtubeOpen || settingsOpen)}
          still={!rendering.animations || rendering.lowEnd}
        />
      )}
      {rendering.ambient && (
        <AmbientLayer
          palette={ambientPalette}
          opacity={appearance.advanced.ambientIntensity}
          spread={appearance.advanced.ambientSpread}
          speed={appearance.advanced.ambientSpeed}
        />
      )}
      <header
        ref={headerRef}
        className={`geegle-header top-0 z-40 ${chromeClass}`}
        style={{ backgroundColor: 'var(--geegle-header)' }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-1 px-3 py-1 sm:gap-1.5 sm:px-5">
          <button
            className="geegle-wordmark mr-1"
            onClick={() => void openLanding()}
            aria-label={`${SITE_TITLE} home`}
          >
            {SITE_TITLE}
          </button>

          <button
            className="rounded-md p-2 text-neutral-600 transition-colors hover:bg-neutral-100"
            onClick={() => {
              setSettingsTab('theme');
              setSettingsOpen(true);
            }}
            data-tutorial="settings-open"
            aria-label="Settings"
            title="Settings"
          >
            <SettingsIcon size={18} />
          </button>

          <div className="order-last w-full md:order-none md:w-auto md:max-w-xl md:flex-1" data-tutorial="library-search">
            <LibrarySearchBar
              input={searchInput}
              query={searchQuery}
              suggestions={suggestions}
              open={searchOpen}
              activeIndex={activeSuggestion}
              onInputChange={(value) => {
                setSearchInput(value);
                setSearchOpen(true);
                setActiveSuggestion(-1);
              }}
              onSubmit={commitSearch}
              onClear={clearSearch}
              onFocus={() => setSearchOpen(true)}
              onClose={() => setSearchOpen(false)}
              onActiveIndexChange={setActiveSuggestion}
              onPick={(entry) => {
                setSearchOpen(false);
                setSearchInput('');
                setSearchQuery('');
                launch(entry);
              }}
              placeholder="Search games, apps and proxies"
              inputId="library-search"
            />
          </div>

          <div className="flex-1 md:hidden" />

          {(appearance.clock || appearance.date) && (
            <div className="hidden items-center gap-2 text-right text-xs leading-tight text-[var(--geegle-muted)] md:flex">
              {appearance.clock && <span className="tabular-nums">{clockText}</span>}
              {appearance.clock && appearance.date && <span aria-hidden="true">·</span>}
              {appearance.date && <span>{dateText}</span>}
            </div>
          )}

          {syncError && (
            <span
              className="hidden max-w-48 truncate text-xs text-[var(--geegle-muted)] md:inline"
              title={syncError}
            >
              {syncError}
            </span>
          )}

          {auth.user ? (
            <div className="relative" ref={accountMenuRef}>
              <button
                className="flex items-center gap-1.5 rounded-full border border-neutral-300 p-1 pr-2 dark:border-[var(--geegle-border)]"
                onClick={() => setAccountMenuOpen((open) => !open)}
                data-tutorial="account-button"
                aria-label="Account"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-200 text-neutral-600">
                  <UserIcon size={14} />
                </span>
                <ChevronDown size={14} className="text-neutral-400" />
              </button>
              <AnimatePresence>
                {accountMenuOpen && (
                  <motion.div
                    role="menu"
                    aria-label="Account menu"
                    className="card absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden p-1 shadow-lg"
                    initial={reduceMotion ? false : { opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                    transition={{ duration: reduceMotion ? 0 : 0.14, ease: 'easeOut' }}
                  >
                    <button
                      role="menuitem"
                      className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-neutral-100"
                      onClick={() => {
                        setSettingsTab('preferences');
                        setSettingsOpen(true);
                        setAccountMenuOpen(false);
                      }}
                    >
                      <SettingsIcon size={15} /> Preferences
                    </button>
                    <button
                      role="menuitem"
                      className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-neutral-100"
                      onClick={() => void handleSignOut()}
                    >
                      <LogOut size={15} /> Sign out
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <button
              className="flex items-center gap-1.5 rounded-full border border-neutral-300 p-1 pr-2 dark:border-[var(--geegle-border)]"
              data-tutorial="account-button"
              aria-label="Sign in"
              onClick={() => {
                authFromReminderRef.current = false;
                setAuthOpen(true);
                setAuthMode('login');
              }}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-200 text-neutral-600">
                <UserIcon size={14} />
              </span>
              <span className="hidden pr-1 text-sm sm:inline">Sign in</span>
            </button>
          )}

          <VisitorCounter status={presence.status} visitors={presence.visitors} />
        </div>

        <nav
          className="border-t border-neutral-200/70 dark:border-[var(--geegle-border)]"
          aria-label="Primary"
          data-tutorial="nav-tabs"
          data-primary-dock
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-stretch px-2 sm:flex-nowrap sm:overflow-x-auto sm:px-4">
            {TABS.map((t) => (
              <button
                key={t}
                className={`relative flex flex-none items-center justify-center gap-1.5 px-2 py-1.5 text-[13px] font-medium capitalize transition-colors sm:px-6 sm:text-sm ${
                  tab === t
                    ? 'text-neutral-900'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
                aria-current={tab === t ? 'page' : undefined}
                data-tab={t}
                data-tutorial={`nav-${t}`}
                onClick={async () => {
                  if (!await closeGame()) return;
                  setTab(t);
                  setActive(null);
                  setActiveProxy(null);
                }}
              >
                {TAB_LABELS[t]}
                {t === 'chat' && unread.privateUnread > 0 && (
                  <span
                    className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--geegle-accent)] px-1 text-[10px] font-semibold leading-none text-[var(--geegle-accent-ink)]"
                    aria-label={`${unread.privateUnread} unread private messages`}
                    data-chat-badge="count"
                  >
                    {unreadBadge(unread.privateUnread)}
                  </span>
                )}
                {t === 'notifications' && notificationUnread > 0 && (
                  <span
                    className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--geegle-accent)] px-1 text-[10px] font-semibold leading-none text-[var(--geegle-accent-ink)]"
                    aria-label={`${notificationUnread} unread notifications`}
                    data-notification-badge="count"
                  >
                    {unreadBadge(notificationUnread)}
                  </span>
                )}
                {t === 'chat' && unread.privateUnread === 0 && unread.publicUnread > 0 && (
                  <span
                    className="h-2 w-2 rounded-full bg-[var(--geegle-accent)]"
                    aria-label="Unread public messages"
                    data-chat-badge="dot"
                  />
                )}
                {tab === t && (
                  <motion.span
                    layoutId="tab-underline"
                    className="accent-surface absolute inset-x-3 bottom-0 h-0.5"
                    transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' }}
                  />
                )}
              </button>
            ))}
            <span
              aria-hidden="true"
              className="my-2 hidden w-px shrink-0 bg-neutral-200 dark:block dark:bg-[var(--geegle-border)]"
            />
            <button
              type="button"
              className="flex flex-none items-center gap-1 px-2 py-1.5 text-[13px] font-medium text-neutral-600 transition-colors hover:text-neutral-900 sm:px-4 sm:text-sm"
              aria-haspopup="dialog"
              data-queue-open
              data-tutorial="queue-open"
              onClick={() => setQueueOpen(true)}
            >
              Queue
              {custom.queue.length > 0 && (
                <span className="text-xs text-[var(--geegle-muted)] tabular-nums">({custom.queue.length})</span>
              )}
            </button>
            <button
              type="button"
              className="flex flex-none items-center gap-1 px-2 py-1.5 text-[13px] font-medium text-neutral-600 transition-colors hover:text-neutral-900 sm:px-4 sm:text-sm"
              aria-haspopup="dialog"
              data-collections-open
              data-tutorial="collections-open"
              onClick={() => setCollectionsOpen(true)}
            >
              Collections
              {activeCollectionCount > 0 && (
                <span className="text-xs text-[var(--geegle-muted)] tabular-nums">({activeCollectionCount})</span>
              )}
            </button>
          </div>
        </nav>

        {tab === 'games' && (
          <div className="border-t border-neutral-200 dark:border-[var(--geegle-border)]">
            <div className="mx-auto max-w-7xl px-3 py-1 sm:px-5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-tutorial="categories-toggle"
                  data-category-toggle=""
                  aria-expanded={!categoriesCollapsed}
                  aria-controls="geegle-category-panel"
                  onClick={() =>
                    setCategoriesCollapsed((current) => {
                      const next = !current;
                      try {
                        localStorage.setItem('geegle-categories-collapsed', next ? '1' : '0');
                      } catch {
                        // A private-mode browser may refuse storage; the control
                        // still works for this visit.
                      }
                      return next;
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-[var(--geegle-muted)] transition-colors hover:bg-[var(--geegle-elevated)] hover:text-[var(--geegle-text)]"
                >
                  <ChevronDown
                    size={13}
                    aria-hidden="true"
                    className={`transition-transform duration-200 ${categoriesCollapsed ? '-rotate-90' : ''}`}
                  />
                  Categories
                </button>
                {categoriesCollapsed && (
                  <span className="truncate text-xs text-[var(--geegle-muted)]" data-active-category>
                    {category === 'all'
                      ? 'All'
                      : (CATEGORIES.find((entry) => entry.key === category)?.label ?? 'All')}
                  </span>
                )}
                <button
                  type="button"
                  data-filters-toggle=""
                  data-tutorial="library-filters"
                  aria-expanded={filtersOpen}
                  aria-controls="geegle-filter-panel"
                  onClick={() => setFiltersOpen((open) => !open)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-[var(--geegle-muted)] transition-colors hover:bg-[var(--geegle-elevated)] hover:text-[var(--geegle-text)]"
                >
                  <SlidersHorizontal size={13} aria-hidden="true" />
                  Filters
                  {activeFilterCount(filters) > 0 && (
                    <span className="rounded-full bg-neutral-200 px-1.5 text-[10px] font-semibold leading-4 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-100">
                      {activeFilterCount(filters)}
                    </span>
                  )}
                </button>
              </div>
              <AnimatePresence initial={false}>
                {!categoriesCollapsed && (
                  <motion.div
                    id="geegle-category-panel"
                    className="overflow-hidden"
                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={reduceMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' }}
                  >
                    <div
                      className="flex flex-wrap gap-1.5 pt-1.5"
                      role="tablist"
                      aria-label="Categories"
                    >
                      <button
                        role="tab"
                        aria-selected={category === 'all'}
                        className={category === 'all' ? 'chip-active' : 'chip'}
                        onClick={() => setCategory('all')}
                      >
                        All
                      </button>
                      {CATEGORIES.map((entry) => (
                        <button
                          key={entry.key}
                          role="tab"
                          aria-selected={category === entry.key}
                          className={category === entry.key ? 'chip-active' : 'chip'}
                          onClick={() => setCategory(entry.key)}
                        >
                          {entry.label}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              <AdvancedFilters
                filters={filters}
                counts={facetCounts}
                open={filtersOpen}
                resultCount={filteredGames.length}
                onChange={setFilters}
              />
            </div>
          </div>
        )}
      </header>

      {renderAuthDialog()}

      <AnimatePresence>
        {settingsOpen && (
          <Settings
            initialTab={settingsTab}
            tutorialProgress={tutorialProgress}
            onStartTutorial={(section) => {
              // The tour runs over the library; leaving Settings (the button
              // that started it) open would hide the very targets it points at.
              setSettingsOpen(false);
              setNoticeOpen(false);
              setReminderOpen(false);
              tutorial.start(section);
            }}
            username={auth.user ? auth.username : null}
            userId={userId}
            showRecent={showRecent}
            startupAnimation={startupAnimation}
            onStartupAnimationChange={handleStartupAnimation}
            onShowRecentChange={handleShowRecent}
            tabIdentity={tabIdentity}
            onSaveTabIdentity={handleSaveTabIdentity}
            shortcut={shortcut}
            onSaveShortcut={handleSaveShortcut}
            announcementDismissed={!announcementOpen}
            onShowAnnouncement={() => {
              setAnnouncementOpen(true);
              try { localStorage.removeItem(`geegle-announcement-dismissed:${userId ?? 'guest'}`); } catch { /* storage disabled */ }
            }}
            appearance={{ ...appearance, mode: theme }}
            onPreviewAppearance={(value) => {
              setAppearance(value);
              setTheme(value.mode);
            }}
            onSaveAppearance={async (value) => {
              setAppearance(value);
              setTheme(value.mode);
              const result = await saveAppearanceSettings({ ...value, mode: value.mode }, userId);
              if (!result.ok) throw new Error(result.error ?? 'Could not save appearance.');
            }}
            noticeDismissed={noticeDismissed}
            onShowNoticeAgain={async () => {
              setNoticeDismissed(false);
              const result = await saveLibraryNoticeDismissed(false, userId);
              if (!result.ok) setSyncError(result.error ?? null);
            }}
            accountReminderOff={accountReminderOff}
            onResetReminder={() => {
              resetReminder();
              setAccountReminderOff(false);
            }}
            onClose={() => setSettingsOpen(false)}
            onSignedOut={handleSignOut}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pendingProxy && (
          <ProxyNotice
            destination={pendingProxy.url}
            onCancel={() => setPendingProxy(null)}
            onConfirm={() => {
              pushPlayerHistory(`proxy:${pendingProxy.title}`);
              setActiveProxy(pendingProxy);
              setActive(null);
              setPendingProxy(null);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {reminderOpen && pendingLaunch && !tutorial.active && !startupRunning && !ownerNoticeOpen && (
          <AccountReminder
            onSignIn={() => {
              authFromReminderRef.current = true;
              setReminderOpen(false);
              setAuthMode('login');
              setAuthError(null);
              setAuthOpen(true);
            }}
            onCreateAccount={() => {
              authFromReminderRef.current = true;
              setReminderOpen(false);
              setAuthMode('register');
              setAuthError(null);
              setAuthOpen(true);
            }}
            onContinueAsGuest={continueAsGuest}
            onDismiss={() => {
              dismissReminder();
              setReminderOpen(false);
              setPendingLaunch(null);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {noticeOpen && !showLanding && !tutorial.active && !startupRunning && !ownerNoticeOpen && (
          <LibraryNotice
            onDismiss={() => setNoticeOpen(false)}
            onDismissForever={() => {
              setNoticeOpen(false);
              setNoticeDismissed(true);
              void saveLibraryNoticeDismissed(true, userId).then((result) => {
                if (!result.ok) setSyncError(result.error ?? null);
              });
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {ownerNoticeOpen && tab !== 'chat' && !showLanding && startupStage === 'off' && !active && !activeProxy && !youtubeOpen && !tutorial.active && !noticeOpen && !reminderOpen && !authOpen && !settingsOpen && !pendingProxy && (
          <OwnerAnnouncement
            onClose={() => {
              setOwnerNoticeOpen(false);
              closeOwnerAnnouncementForSession();
            }}
            onNeverShow={() => {
              setOwnerNoticeOpen(false);
              neverShowOwnerAnnouncement();
            }}
          />
        )}
      </AnimatePresence>

      {youtubeOpen && <YouTubeApp onExit={() => setYoutubeOpen(false)} />}

      {historyOpen && (
        <HistoryPanel
          rows={historyRows}
          onLaunch={(game) => {
            setHistoryOpen(false);
            void launch(game);
          }}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {viewsOpen && (
        <SavedViews
          layouts={custom.layouts}
          onSave={custom.saveView}
          onApply={(id) => {
            custom.applyView(id);
            setViewsOpen(false);
          }}
          onDelete={custom.deleteView}
          onRecover={custom.recoverView}
          onClose={() => setViewsOpen(false)}
        />
      )}

      {queueOpen && (
        <QueuePanel
          entries={custom.queueEntries}
          onReorder={custom.reorderQueue}
          onLaunch={(game) => {
            setQueueOpen(false);
            void launch(game);
          }}
          onRemove={custom.removeQueue}
          onClear={custom.clearQueue}
          onClose={() => setQueueOpen(false)}
        />
      )}

      {collectionsOpen && (
        <CollectionsPanel
          signedIn={Boolean(userId)}
          userId={userId}
          entries={custom.collections}
          gamesById={SEARCHABLE_BY_ID}
          friends={socialFriends}
          membersFor={(id) => custom.members[id] ?? []}
          onLoadMembers={custom.loadMembers}
          onCreate={custom.createGameCollection}
          onUpdate={custom.updateGameCollection}
          onSetGames={custom.changeCollectionGames}
          onDelete={custom.deleteGameCollection}
          onRestore={custom.restoreGameCollection}
          onAddMember={custom.addMember}
          onRemoveMember={custom.removeMember}
          onShare={custom.shareCollection}
          onClose={() => setCollectionsOpen(false)}
        />
      )}

      {custom.share && (
        <ShareDialog title={custom.share.title} body={custom.share.body} onClose={() => custom.setShare(null)} />
      )}

      {custom.reportGame && (
        <ReportIssueDialog game={custom.reportGame} onClose={() => custom.setReportGame(null)} />
      )}

      {(active || activeProxy) &&
      (activeProxy ||
        (active && (isRemoteExternal(active.path) || isBundledExternalApp(active.path))) ? (
        <ExternalAppPlayer
          key={JSON.stringify(['external', userId, active?.id, activeProxy?.url])}
          entry={activeProxy ? null : active}
          proxy={activeProxy}
          onExit={() => {
            setActive(null);
            setActiveProxy(null);
          }}
        />
      ) : (
        <GamePlayer
          key={JSON.stringify([userId, active?.id])}
          entry={active}
          proxy={activeProxy}
          userId={userId}
          isFavorite={active ? favorites.includes(active.id) : false}
          onToggleFavorite={() => {
            if (active) void toggleFav(active.id);
          }}
          onExit={() => {
            setActive(null);
            setActiveProxy(null);
          }}
          registerSaveHandle={(handle) => {
            saveHandleRef.current = handle;
          }}
        />
      ))}

      <main
        className={
          tab === 'chat'
            ? `mx-auto flex min-h-0 w-full max-w-none flex-1 flex-col overflow-hidden px-2 py-2 sm:px-3 min-w-0 ${chromeClass}`
            : `mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 min-w-0 ${chromeClass}`
        }
      >
        <AnimatePresence>
          {tab !== 'chat' && releaseLoaded && !releaseDismissed && !startupRunning && shouldAnnounceRelease(releaseAck, RELEASE_VERSION) && (
            <ReleaseAnnouncement
              onDismiss={() => void acknowledgeRelease()}
              onStartTutorial={() => {
                void acknowledgeRelease();
                setTab('games');
                tutorial.start(NEW_FEATURE_TUTORIAL_SECTION);
              }}
            />
          )}
        </AnimatePresence>
        <AnimatePresence>
          {tab !== 'chat' && announcementOpen && !showLanding && !startupRunning && (
            <DevelopmentNotice
              onDismiss={() => {
                setAnnouncementOpen(false);
                dismissAnnouncement(userId);
              }}
            />
          )}
        </AnimatePresence>
        {tab === 'games' && contentReady && (
          <>
            <LibraryToolbar
              view={custom.prefs.gamesView}
              size={custom.prefs.gamesSize}
              sort={custom.prefs.ratingSort}
              onView={custom.setView}
              onSize={custom.setSize}
              onSort={custom.setRatingSort}
              continueTitle={custom.continueGame?.title ?? null}
              onContinue={() => {
                if (custom.continueGame) void launch(custom.continueGame);
              }}
              onRandomAll={() => {
                const pick = custom.randomFrom(GAME_ENTRIES);
                if (pick) void launch(pick);
              }}
              onRandomCategory={() => {
                const pick = custom.randomFrom(filteredGames);
                if (pick) void launch(pick);
              }}
              categoryLabel={
                category === 'all'
                  ? 'this category'
                  : CATEGORIES.find((entry) => entry.key === category)?.label ?? 'category'
              }
              onOpenViews={() => setViewsOpen(true)}
              onOpenHistory={() => {
                setHistoryOpen(true);
                void loadRecentHistory(userId).then((result) => {
                  if (!result.ok || !result.data) {
                    if (result.error) setSyncError(`Could not load gameplay history: ${result.error}`);
                    return;
                  }
                  const rows = result.data.flatMap((row) => {
                    const game = SEARCHABLE.find((candidate) => candidate.id === row.id);
                    return game ? [{ game, playedAt: row.playedAt }] : [];
                  });
                  setHistoryRows(rows);
                });
              }}
            />
            <Library
              games={sortedGames}
              favorites={favorites}
              recent={recentEntries}
              showRecent={showRecent}
              query={searchQuery}
              headerOffset={headerOffset}
              onLaunch={launch}
              onToggleFavorite={toggleFav}
              animateIn={startupStage === 'reveal'}
              view={custom.prefs.gamesView}
              size={custom.prefs.gamesSize}
              nicknames={custom.nicknames}
              ratings={custom.ratings}
              infoFor={custom.infoFor}
              prioritizeArtwork={rendering.prioritizeVisibleArtwork}
              reduceAnimations={!rendering.animations}
              overscanCards={rendering.overscanCards}
            />
          </>
        )}

        {tab === 'trivia' && contentReady && (
          <>
            <div className="mb-4">
              <h2 className="text-lg font-semibold">Trivia Games</h2>
              <p className="mt-1 text-sm text-[var(--geegle-muted)]">
                Free browser trivia, guessing and daily puzzle games from the GUST catalog. Showing{' '}
                {filteredTrivia.length} of {TRIVIA_GRID.length} games.
              </p>
            </div>
            <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Trivia categories">
              <button
                role="tab"
                aria-selected={triviaCategory === 'all'}
                className={triviaCategory === 'all' ? 'chip-active' : 'chip'}
                onClick={() => setTriviaCategory('all')}
              >
                All
              </button>
              {TRIVIA_CATEGORIES.map((entry) => (
                <button
                  key={entry.key}
                  role="tab"
                  aria-selected={triviaCategory === entry.key}
                  className={triviaCategory === entry.key ? 'chip-active' : 'chip'}
                  onClick={() => setTriviaCategory(entry.key)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            {filteredTrivia.length > 0 ? (
              <AppsGrid
                apps={filteredTrivia}
                sectionLabel="Trivia Games"
                sortOrder={triviaSort}
                onToggleSort={() => setTriviaSort((current) => (current === 'az' ? 'za' : 'az'))}
                view={custom.prefs.appsView}
                size={custom.prefs.appsSize}
                favorites={favorites}
                nicknames={custom.nicknames}
                ratings={custom.ratings}
                infoFor={custom.infoFor}
                onLaunch={launch}
                onToggleFavorite={toggleFav}
                prioritizeArtwork={rendering.prioritizeVisibleArtwork}
                reduceAnimations={!rendering.animations}
                onView={custom.setAppsView}
                onSize={custom.setAppsSize}
              />
            ) : (
              <div className="card p-8 text-center">
                <h3 className="mb-1 text-base font-semibold">No trivia games found</h3>
                <p className="text-sm text-[var(--geegle-muted)]">Try a different search or category.</p>
              </div>
            )}
          </>
        )}

        {tab === 'apps' && (
          <>
            <div className="mb-4">
              <h2 className="text-lg font-semibold">Applications</h2>
              <p className="mt-1 text-sm text-[var(--geegle-muted)]">
                Standalone apps and featured trivia games. Showing{' '}
                {filteredApps.length} of {APPS_TAB_ENTRIES.length}.
              </p>
            </div>
            <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Application categories">
              <button
                role="tab"
                aria-selected={appsCategory === 'all'}
                className={appsCategory === 'all' ? 'chip-active' : 'chip'}
                onClick={() => setAppsCategory('all')}
              >
                All
              </button>
              <button
                role="tab"
                aria-selected={appsCategory === 'featured-trivia'}
                className={appsCategory === 'featured-trivia' ? 'chip-active' : 'chip'}
                onClick={() => setAppsCategory('featured-trivia')}
              >
                Featured Trivia
              </button>
            </div>
            {filteredApps.length > 0 ? (
              <AppsGrid
                apps={filteredApps}
                sectionLabel={appsCategory === 'featured-trivia' ? 'Featured Trivia' : 'Applications'}
                view={custom.prefs.appsView}
                size={custom.prefs.appsSize}
                favorites={favorites}
                nicknames={custom.nicknames}
                ratings={custom.ratings}
                infoFor={custom.infoFor}
                onLaunch={launch}
                onToggleFavorite={toggleFav}
                prioritizeArtwork={rendering.prioritizeVisibleArtwork}
                reduceAnimations={!rendering.animations}
                onView={custom.setAppsView}
                onSize={custom.setAppsSize}
              />
            ) : (
              <div className="card p-8 text-center">
                <h3 className="mb-1 text-base font-semibold">No apps found</h3>
                <p className="text-sm text-[var(--geegle-muted)]">Try a different search or category.</p>
              </div>
            )}
          </>
        )}

        {tab === 'friends' && (
          <Friends
            userId={userId}
            onRequestSignIn={() => {
              authFromReminderRef.current = false;
              setAuthOpen(true);
              setAuthMode('login');
            }}
            onlineFriendIds={presence.onlineFriendIds}
            presenceStatus={presence.status}
          />
        )}

        {tab === 'notifications' && (
          <Notifications
            userId={userId}
            onRequestSignIn={() => {
              authFromReminderRef.current = false;
              setAuthOpen(true);
              setAuthMode('login');
            }}
            onNavigate={(target) => {
              void (async () => {
                if (!await closeGame()) return;
                setActive(null);
                setActiveProxy(null);
                if (target.tab === 'chat' && target.conversationId) {
                  setChatTarget({
                    conversationId: target.conversationId,
                    messageId: target.messageId ?? null,
                    nonce: Date.now(),
                  });
                  setTab('chat');
                  return;
                }
                if (target.tab === 'settings') {
                  setSettingsTab((target.settingsTab as SettingsTab) ?? 'preferences');
                  setSettingsOpen(true);
                  return;
                }
                if (target.tab === 'friends') {
                  setTab('friends');
                  return;
                }
                setTab('notifications');
              })();
            }}
          />
        )}

        {tab === 'chat' && (
          <Chat
            key={chatTarget?.nonce ?? 'chat'}
            userId={userId}
            initialConversationId={chatTarget?.conversationId ?? null}
            initialMessageId={chatTarget?.messageId ?? null}
            onRequestSignIn={() => {
              authFromReminderRef.current = false;
              setAuthOpen(true);
              setAuthMode('login');
            }}
            ambientEnabled={appearance.ambient}
          />
        )}

        {tab === 'proxies' && (
          <section aria-label="Proxies">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredProxies.map((service) => (
                <ProxyCard
                  key={service.id}
                  service={service}
                  selected={serverDefaults[service.id] ?? 0}
                  onSelect={async (index) => {
                    setServerDefaults((prev) => ({ ...prev, [service.id]: index }));
                    const res = await saveServerDefault(service.id, index, userId);
                    if (ownerRef.current !== userId) return;
                    if (!res.ok && res.error) setSyncError(`Server default not synced: ${res.error}`);
                    else setSyncError(null);
                  }}
                  onLaunch={(index) => launchProxy(service.id, index)}
                />
              ))}
            </div>
          </section>
        )}
      </main>

      {tab !== 'chat' && !active && !activeProxy && !youtubeOpen && !settingsOpen && !authOpen && !reminderOpen && startupStage === 'off' && (
        <VersionBadge />
      )}

      {tab !== 'chat' && (
        <footer className={`border-t border-neutral-200 py-6 text-center text-sm text-[var(--geegle-muted)] dark:border-[var(--geegle-border)] ${chromeClass}`}>
          {FOOTER_TEXT}
        </footer>
      )}

      {startupStage === 'wordmark' && <StartupAnimation onDone={finishStartup} />}

      {!startupRunning && tutorial.active && tutorial.step && (
        <TutorialOverlay
          section={tutorial.run?.section ?? 'all'}
          step={tutorial.step}
          index={tutorial.index}
          total={tutorial.total}
          rect={tutorial.rect}
          centered={tutorial.centered}
          onSkip={tutorial.skip}
          onBack={tutorial.back}
          onNext={tutorial.next}
          onFinish={tutorial.finish}
        />
      )}
    </div>
  );
}
