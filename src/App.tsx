// Geegle application shell.
// Web search → library → game player with active cloud saves.
// A search for "pirate" (or "games") opens the library directly; there is no
// secondary password page. Logout awaits the running game's real final save.

import { flushSync } from 'react-dom';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  User as UserIcon,
  LogOut,
  Loader2,
  AlertTriangle,
  Settings as SettingsIcon,
  ChevronDown,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { GameEntry, ThemePreference } from './types';
import { legacyCatalog } from './data/catalog';
import { DUAL_SECTION_ENTRIES, EVERYTHINGLE, KRILLION } from './data/external';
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
  loadLibraryNoticeDismissed,
  saveLibraryNoticeDismissed,
  loadAppearanceSettings,
  loadTutorialProgress,
  saveTutorialProgress,
  loadReleaseAcknowledged,
  saveReleaseAcknowledged,
  saveAppearanceSettings,
  loadNavigationShortcut,
  saveNavigationShortcut,
  DEFAULT_APPEARANCE_SETTINGS,
  type AppearanceSettings,
} from './lib/userData';
import { FOOTER_TEXT, SITE_TITLE } from './lib/brand';
import { Library } from './components/Library';
import { GameCard } from './components/GameCard';
import { LibraryToolbar } from './components/LibraryToolbar';
import { QueuePanel } from './components/QueuePanel';
import { HistoryPanel, type HistoryRow } from './components/HistoryPanel';
import { CollectionsPanel } from './components/CollectionsPanel';
import { DockEditor, LayoutEditor } from './components/LayoutEditor';
import { QuickDock } from './components/QuickDock';
import { ShareDialog } from './components/ShareDialog';
import { ReportIssueDialog } from './components/ReportIssueDialog';
import { WallpaperLayer } from './components/WallpaperLayer';
import { useLibraryCustomization } from './hooks/useLibraryCustomization';
import { applyAdvancedAppearance } from './theme/advanced';
import { resolveRendering } from './lib/performanceSettings';
import { DEFAULT_ADVANCED_APPEARANCE } from './lib/appearanceAdvanced';
import { daylightAt, solarEvents } from './lib/sun';
import { loadSocial } from './lib/friends';
import { GamePlayer } from './components/GamePlayer';
import { LibraryNotice } from './components/LibraryNotice';
import { ProxyNotice } from './components/ProxyNotice';
import { ProxyCard } from './components/ProxyCard';
import { YouTubeApp } from './components/YouTubeApp';
import { Friends } from './components/Friends';
import { Chat } from './components/Chat';
import { VisitorCounter } from './components/VisitorCounter';
import { useSocialPresence } from './hooks/useSocialPresence';
import { DevelopmentNotice } from './components/DevelopmentNotice';
import { VersionBadge } from './components/VersionBadge';
import { ReleaseAnnouncement } from './components/ReleaseAnnouncement';
import { StartupAnimation } from './components/StartupAnimation';
import { TutorialOverlay } from './components/tutorial/TutorialOverlay';
import { useTutorial } from './tutorials/useTutorial';
import type { TutorialNavigation, TutorialProgress, TutorialStep } from './tutorials/types';
import { NEW_FEATURE_TUTORIAL_SECTION, RELEASE_VERSION, shouldAnnounceRelease } from './release/release';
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
import { Settings, type SettingsTab } from './components/Settings';
import { SearchLanding } from './components/SearchLanding';
import { PROXY_SERVICES, proxyUrl } from './data/proxies';
import type { LandingAppearance } from './landing/appearance';
import type { CloudSaveHandle } from './lib/cloudSaves';
import { buildSearchIndex, searchIndex } from './lib/search';
import { CATEGORIES } from './data/types';
import { LibrarySearchBar } from './components/LibrarySearchBar';
import { PasswordInput } from './components/PasswordInput';
import { AccountReminder } from './components/AccountReminder';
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
import { fontStack, timeSettingsOf } from './lib/personalization';
import { applyTheme } from './theme/apply';
import type { CardSize, CardView } from './components/GameCard';
import { resolveTheme } from './theme/palette';
import { AmbientLayer } from './theme/Ambient';
import {
  getUnreadSummary,
  loadConversations,
  setUnreadSummary,
  summarizeUnread,
  unreadBadge,
  watchChat,
  watchUnreadSummary,
  type ChatUnreadSummary,
} from './lib/chat';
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
  KRILLION,
  EVERYTHINGLE,
  {
    id: 'suggestions',
    title: 'Suggestions',
    path: '/games/suggestions.html',
    categories: [],
    kind: 'app',
    aliases: ['request', 'feedback', 'ideas'],
  },
  {
    id: 'code-editor',
    title: 'Code Editor',
    path: '/games/Code%20Editor%20(1).html',
    categories: [],
    kind: 'app',
    aliases: ['vscode', 'editor', 'programming'],
  },
  {
    id: 'soundboard',
    title: 'Soundboard',
    path: '/games/Soundboard.html',
    categories: [],
    kind: 'app',
    aliases: ['sounds', 'sfx'],
  },
];

// Apps grid shows APPS plus dual-section entries (Krillion backup appears in
// BOTH Games and Apps from one stable ID, so favorites/history stay unified).
const APPS_GRID = [...APPS, ...DUAL_SECTION_ENTRIES];
// The Games grid already carries both Krillion titles from the catalogue
// (clkrillion, clkrillion-backup), so they are not added a second time.
const GAME_ENTRIES = legacyCatalog;
const SEARCHABLE = [...new Map([...legacyCatalog, ...APPS_GRID].map((entry) => [entry.id, entry])).values()];
const SEARCH_INDEX = buildSearchIndex(SEARCHABLE);
const APP_SEARCH_INDEX = buildSearchIndex(APPS_GRID);

type Tab = 'games' | 'apps' | 'proxies' | 'friends' | 'chat';

const TABS: Tab[] = ['games', 'apps', 'proxies', 'friends', 'chat'];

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

  const { theme, setTheme, dark } = useTheme();
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [showRecent, setShowRecent] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE_SETTINGS);
  const [solarNow, setSolarNow] = useState(() => new Date());
  const [queueOpen, setQueueOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [dockEditorOpen, setDockEditorOpen] = useState(false);
  const [socialFriends, setSocialFriends] = useState<{ userId: string; username: string }[]>([]);
  const [serverDefaults, setServerDefaults] = useState<Record<string, number>>({});
  const [syncError, setSyncError] = useState<string | null>(null);
  const [landingAppearance, setLandingAppearance] = useState<{ owner: string; value: LandingAppearance | null } | null>(null);
  const [shortcut, setShortcut] = useState<NavigationShortcut>(DEFAULT_SHORTCUT);
  const [announcementOpen, setAnnouncementOpen] = useState(false);

  const [tutorialProgress, setTutorialProgress] = useState<TutorialProgress>({});
  const tutorialProgressRef = useRef(tutorialProgress);
  tutorialProgressRef.current = tutorialProgress;
  const [releaseAck, setReleaseAck] = useState<string | null>(null);
  const [releaseLoaded, setReleaseLoaded] = useState(false);
  const [releaseDismissed, setReleaseDismissed] = useState(false);
  const [startupStage, setStartupStage] = useState<'off' | 'wordmark' | 'reveal'>('off');
  const startupTimer = useRef<number | undefined>(undefined);
  const [tab, setTab] = useState<Tab>('games');
  const [unread, setUnread] = useState<ChatUnreadSummary>(() => getUnreadSummary());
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
    setTheme('system');
    setSyncError(null);
    // Notifications belong to the account that was signed in.
    setUnreadSummary({ publicUnread: 0, privateUnread: 0 });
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
    ]).then(([f, r, servers, savedTheme, recentVisible, notice, savedAppearance, savedShortcut]) => {
      if (cancelled) return;
      setFavorites(f.data ?? []);
      setRecent(r.data ?? []);
      setServerDefaults(servers.data ?? {});
      setShowRecent(recentVisible.data === true);
      setNoticeDismissed(notice.data === true);
      const saved = savedAppearance.data ?? DEFAULT_APPEARANCE_SETTINGS;
      setAppearance(saved);
      if (savedShortcut.data) setShortcut(savedShortcut.data);
      const t = saved.mode !== 'system' ? saved.mode : savedTheme.data;
      setTheme(t === 'dark' || t === 'light' ? t : 'system');
      setSettingsLoaded(true);
      setSyncError(f.error ?? r.error ?? servers.error ?? savedTheme.error ?? recentVisible.error ?? notice.error ?? savedAppearance.error ?? savedShortcut.error ?? null);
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
    applyTheme(effectiveTheme, dark, {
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
    const root = document.documentElement;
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
    dark,
    rendering,
  ]);

  // The ambient wash follows the preset (and any colour override), so turning
  // the mode off leaves the chosen colours exactly as they were.
  const ambientPalette = useMemo(
    () =>
      resolveTheme(effectiveTheme, dark, {
        accent: appearance.accent,
        bubbleOut: appearance.bubbleOut,
      }).ambient,
    [effectiveTheme, appearance.accent, appearance.bubbleOut, dark],
  );

  // The Chat tab badge reads the same summary Chat derives from its list.
  useEffect(() => watchUnreadSummary(() => setUnread(getUnreadSummary())), []);

  // Unread totals have to be right even while Chat is closed, so the badge is
  // fed from here rather than only from the Chat tab being mounted.
  useEffect(() => {
    if (!userId) {
      setUnreadSummary({ publicUnread: 0, privateUnread: 0 });
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      const result = await loadConversations();
      if (!cancelled && result.ok) setUnreadSummary(summarizeUnread(result.data ?? []));
    };
    void refresh();
    const stop = watchChat(userId, () => {
      void refresh();
    });
    return () => {
      cancelled = true;
      stop();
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
  const presence = useSocialPresence({ userId, enabled: !showLanding });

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

  // Run 4.3C onboarding: per-feature tutorial progress, the once-per-release
  // acknowledgement, and the post-unlock startup stage.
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

  const tutorialNavigate = useCallback((navigation: TutorialNavigation | undefined) => {
    if (!navigation) return;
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

  const completeTutorialStep = useCallback((step: TutorialStep) => {
    const previous = tutorialProgressRef.current;
    if (previous[step.feature] === step.featureVersion) return;
    const next = { ...previous, [step.feature]: step.featureVersion };
    tutorialProgressRef.current = next;
    setTutorialProgress(next);
    void saveTutorialProgress(next, userId).then((result) => {
      if (!result.ok && result.error) setSyncError(`Tutorial progress not synced: ${result.error}`);
    });
  }, [userId]);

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

  const acknowledgeRelease = useCallback(async () => {
    setReleaseDismissed(true);
    setReleaseAck(RELEASE_VERSION);
    const result = await saveReleaseAcknowledged(RELEASE_VERSION, userId);
    if (!result.ok && result.error) setSyncError(`Release note not synced: ${result.error}`);
  }, [userId]);

  const startupRunning = startupStage !== 'off';

  const openLibrary = () => {
    noticeShownRef.current = false;
    if (!reduceMotion && startupStage === 'off') setStartupStage('wordmark');
    if (history.state?.geegleView !== 'library') {
      history.pushState({ geegleView: 'library' }, '', location.pathname + location.search);
    }
    setTab('games');
    setShowLanding(false);
  };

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
      if (history.state?.geegleView === 'library') setShowLanding(false);
      else if (!showLanding) void openLanding(true);
    };
    window.addEventListener('popstate', navigate);
    return () => window.removeEventListener('popstate', navigate);
  }, [showLanding, openLanding]);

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
        setYoutubeOpen(true);
        return;
      }
      setActive(g);
      const res = await trackPlay(g.id, userId);
      if (ownerRef.current !== userId) return;
      if (res.ok && res.data) setRecent(res.data);
      else if (res.error) setSyncError(res.error);
    },
    [active?.id, userId, closeGame]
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
    if (!await closeGame()) return;
    const service = PROXY_SERVICES.find((s) => s.id === serviceId);
    if (!service) return;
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
  const layoutHidden = custom.prefs.hiddenSections;

  // Personal nicknames are searchable alongside the canonical name. A nickname
  // belongs to one account and never changes the catalog entry itself.
  const nicknameMatches = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return new Map<string, GameEntry>();
    const matches = new Map<string, GameEntry>();
    for (const [id, nickname] of Object.entries(custom.nicknames)) {
      if (!nickname || !nickname.toLowerCase().includes(term)) continue;
      const entry = SEARCHABLE.find((candidate) => candidate.id === id);
      if (entry) matches.set(id, entry);
    }
    return matches;
  }, [custom.nicknames, searchQuery]);

  const suggestions = useMemo(() => {
    if (!searchOpen || !searchInput.trim()) return [];
    const found = searchIndex(SEARCH_INDEX, searchInput, 6).map((result) => result.entry);
    const term = searchInput.trim().toLowerCase();
    for (const [id, nickname] of Object.entries(custom.nicknames)) {
      if (found.length >= 6) break;
      if (!nickname || !nickname.toLowerCase().includes(term)) continue;
      if (found.some((entry) => entry.id === id)) continue;
      const entry = SEARCHABLE.find((candidate) => candidate.id === id);
      if (entry) found.push(entry);
    }
    return found;
  }, [searchOpen, searchInput, custom.nicknames]);

  const filteredGames = useMemo(() => {
    const base = searchQuery
      ? searchIndex(SEARCH_INDEX, searchQuery, GAME_ENTRIES.length).map((result) => result.entry)
      : GAME_ENTRIES;
    const gameIds = new Set(GAME_ENTRIES.map((entry) => entry.id));
    const merged = [...base];
    for (const entry of nicknameMatches.values()) {
      if (gameIds.has(entry.id) && !merged.some((candidate) => candidate.id === entry.id)) merged.unshift(entry);
    }
    return category === 'all' ? merged : merged.filter((entry) => entry.categories.includes(category as never));
  }, [searchQuery, category, nicknameMatches]);

  const filteredApps = useMemo(() => {
    const base = searchQuery
      ? searchIndex(APP_SEARCH_INDEX, searchQuery, APPS_GRID.length).map((result) => result.entry)
      : APPS_GRID;
    const appIds = new Set(APPS_GRID.map((entry) => entry.id));
    const merged = [...base];
    for (const entry of nicknameMatches.values()) {
      if (appIds.has(entry.id) && !merged.some((candidate) => candidate.id === entry.id)) merged.unshift(entry);
    }
    return merged;
  }, [searchQuery, nicknameMatches]);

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

  // Shared game and collection cards in Chat resolve through this shell. The
  // stable identifier is looked up in the live catalog, never trusted as a URL.
  useEffect(() => {
    const openGame = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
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

  const byId = useCallback((id: string) => SEARCHABLE.find((g) => g.id === id), []);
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
      <WallpaperLayer rendering={rendering} />
      {rendering.ambient && (
        <AmbientLayer
          palette={ambientPalette}
          opacity={appearance.advanced.ambientIntensity}
          spread={appearance.advanced.ambientSpread}
          speed={appearance.advanced.ambientSpeed}
        />
      )}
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

  return (
    <div
      className="relative isolate min-h-screen"
      style={{ backgroundColor: effectiveWallpaper ? 'transparent' : 'var(--geegle-bg)' }}
    >
      <WallpaperLayer rendering={rendering} />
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
        className="geegle-header top-0 z-40"
        style={{ backgroundColor: 'var(--geegle-header)' }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 py-2 sm:px-6">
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
            aria-label="Settings"
            title="Settings"
            data-tutorial="settings-open"
          >
            <SettingsIcon size={18} />
          </button>

          <div className="order-last w-full md:order-none md:w-auto md:max-w-xl md:flex-1">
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
                aria-label="Account"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                data-tutorial="account-button"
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
          aria-label="Sections"
          data-tutorial="nav-tabs"
        >
          <div className="mx-auto flex max-w-7xl px-2 sm:px-4">
            {TABS.map((t) => (
              <button
                key={t}
                className={`relative flex flex-1 items-center justify-center gap-1.5 px-3 py-3 text-[15px] font-medium capitalize transition-colors sm:flex-none sm:px-8 ${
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
                {t}
                {t === 'chat' && unread.privateUnread > 0 && (
                  <span
                    className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--geegle-accent)] px-1 text-[10px] font-semibold leading-none text-[var(--geegle-accent-ink)]"
                    aria-label={`${unread.privateUnread} unread private messages`}
                    data-chat-badge="count"
                  >
                    {unreadBadge(unread.privateUnread)}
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
          </div>
        </nav>

        {!layoutHidden.includes('dock') && (
          <div className="border-t border-neutral-200 dark:border-[var(--geegle-border)]">
            <QuickDock
              shortcuts={custom.dock}
              onOpen={(shortcut) => {
                if (shortcut.kind === 'section') {
                  const section = shortcut.id.replace('section:', '');
                  if (section === 'settings') {
                    setSettingsTab('preferences');
                    setSettingsOpen(true);
                  } else if (section === 'queue') setQueueOpen(true);
                  else if (section === 'collections') setCollectionsOpen(true);
                  else if (TABS.includes(section as Tab)) setTab(section as Tab);
                  return;
                }
                const entry = SEARCHABLE.find((game) => game.id === shortcut.id);
                if (entry) void launch(entry);
              }}
              onRemove={custom.removeDock}
              onMove={custom.moveDock}
              onEdit={() => setDockEditorOpen(true)}
            />
          </div>
        )}

        {tab === 'games' && !layoutHidden.includes('categories') && (
          <div className="border-t border-neutral-200 dark:border-[var(--geegle-border)]">
            <div className="mx-auto max-w-7xl px-4 py-1.5 sm:px-6">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-category-toggle=""
                  data-tutorial="categories-toggle"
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
            </div>
          </div>
        )}
      </header>

      {renderAuthDialog()}

      <AnimatePresence>
        {settingsOpen && (
          <Settings
            initialTab={settingsTab}
            username={auth.user ? auth.username : null}
            showRecent={showRecent}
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
            onCancel={() => setPendingProxy(null)}
            onConfirm={() => {
              setActiveProxy(pendingProxy);
              setActive(null);
              setPendingProxy(null);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {reminderOpen && pendingLaunch && !tutorial.active && !startupRunning && (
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
        {noticeOpen && !showLanding && !tutorial.active && !startupRunning && (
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
          entries={custom.collections}
          gamesById={new Map(SEARCHABLE.map((game) => [game.id, game]))}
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

      {layoutOpen && (
        <LayoutEditor
          target={custom.layoutTarget}
          doc={custom.currentLayoutDoc}
          saved={custom.layouts}
          signedIn={Boolean(userId)}
          onTarget={custom.setLayoutTarget}
          onApply={custom.applyLayoutDoc}
          onSaveNew={custom.saveNewLayout}
          onUpdate={custom.updateLayout}
          onDuplicate={custom.duplicateSavedLayout}
          onRename={custom.renameSavedLayout}
          onDelete={custom.removeSavedLayout}
          onRestore={custom.recoverSavedLayout}
          onClose={() => setLayoutOpen(false)}
        />
      )}

      {dockEditorOpen && (
        <DockEditor
          current={custom.dock}
          onAdd={custom.addDock}
          onRemove={custom.removeDock}
          onMove={custom.moveDock}
          onClose={() => setDockEditorOpen(false)}
        />
      )}

      {custom.share && (
        <ShareDialog title={custom.share.title} body={custom.share.body} onClose={() => custom.setShare(null)} />
      )}

      {custom.reportGame && (
        <ReportIssueDialog game={custom.reportGame} onClose={() => custom.setReportGame(null)} />
      )}

      {(active || activeProxy) && (
        <GamePlayer
          key={JSON.stringify([userId, active?.id, activeProxy?.url])}
          entry={active}
          proxy={activeProxy}
          userId={userId}
          onExit={() => {
            setActive(null);
            setActiveProxy(null);
          }}
          onToggleFavorite={() => active && toggleFav(active.id)}
          isFavorite={active ? favorites.includes(active.id) : false}
          registerSaveHandle={(handle) => {
            saveHandleRef.current = handle;
          }}
        />
      )}

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <AnimatePresence>
          {releaseLoaded && !releaseDismissed && !startupRunning && shouldAnnounceRelease(releaseAck, RELEASE_VERSION) && (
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
          {announcementOpen && !showLanding && !startupRunning && (
            <DevelopmentNotice
              onDismiss={() => {
                setAnnouncementOpen(false);
                dismissAnnouncement(userId);
              }}
            />
          )}
        </AnimatePresence>
        {tab === 'games' && (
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
              onOpenQueue={() => setQueueOpen(true)}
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
              queueCount={custom.queue.length}
              onOpenCollections={() => setCollectionsOpen(true)}
              collectionCount={custom.collections.filter((entry) => !entry.collection.deletedAt).length}
              onOpenLayouts={() => setLayoutOpen(true)}
              layoutLocked={custom.prefs.layoutLocked}
            />
            <Library
              games={custom.sortGames(filteredGames)}
              favorites={favorites}
              recent={recentEntries}
              showRecent={showRecent}
              query={searchQuery}
              headerOffset={headerOffset}
              onLaunch={launch}
              onToggleFavorite={toggleFav}
              view={custom.prefs.gamesView}
              size={custom.prefs.gamesSize}
              nicknames={custom.nicknames}
              ratings={custom.ratings}
              infoFor={custom.infoFor}
              prioritizeArtwork={rendering.prioritizeVisibleArtwork}
              reduceAnimations={!rendering.animations}
              hiddenSections={layoutHidden}
            />
          </>
        )}

        {tab === 'apps' && (
          <section aria-label="Apps">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-0.5 rounded-md border border-[var(--geegle-border)] p-0.5" role="group" aria-label="Applications view">
                {(['grid', 'list'] as CardView[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={custom.prefs.appsView === value}
                    className={`rounded px-2 py-1 text-xs capitalize ${custom.prefs.appsView === value ? 'accent-surface' : 'hover:bg-[var(--geegle-elevated)]'}`}
                    onClick={() => custom.setAppsView(value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5 rounded-md border border-[var(--geegle-border)] p-0.5" role="group" aria-label="Applications card size">
                {(['compact', 'default', 'large'] as CardSize[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={custom.prefs.appsSize === value}
                    className={`rounded px-2 py-1 text-xs capitalize ${custom.prefs.appsSize === value ? 'accent-surface' : 'hover:bg-[var(--geegle-elevated)]'}`}
                    onClick={() => custom.setAppsSize(value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>
            <div
              className={
                custom.prefs.appsView === 'list'
                  ? 'flex flex-col gap-2'
                  : custom.prefs.appsSize === 'compact'
                    ? 'grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8'
                    : custom.prefs.appsSize === 'large'
                      ? 'grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
                      : 'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
              }
            >
              {filteredApps.map((g) => (
                <GameCard
                  key={g.id}
                  game={g}
                  onLaunch={() => launch(g)}
                  isFavorite={favorites.includes(g.id)}
                  onToggleFavorite={() => toggleFav(g.id)}
                  dataTutorial={g.id === 'youtube' ? 'youtube-card' : filteredApps[0]?.id === g.id ? 'app-card' : undefined}
                  view={custom.prefs.appsView}
                  size={custom.prefs.appsSize}
                  nickname={custom.nicknames[g.id] ?? null}
                  aggregate={custom.ratings.get(g.id)}
                  info={custom.infoFor(g)}
                  prioritizeArtwork={rendering.prioritizeVisibleArtwork}
                  reduceAnimations={!rendering.animations}
                />
              ))}
            </div>
          </section>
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

        {tab === 'chat' && (
          <Chat
            userId={userId}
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

      <footer className="border-t border-neutral-200 py-6 text-center text-sm text-[var(--geegle-muted)] dark:border-[var(--geegle-border)]">
        {FOOTER_TEXT}
      </footer>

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

      {tab !== 'chat' && !active && !activeProxy && !youtubeOpen && !settingsOpen && !authOpen && !reminderOpen && !startupRunning && (
        <VersionBadge />
      )}
    </div>
  );
}
