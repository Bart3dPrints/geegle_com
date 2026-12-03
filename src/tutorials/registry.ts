// Central tutorial registry.
//
// Every user-facing tutorial step lives here, including steps whose feature is
// still being built by another run. Pending steps are registered so coverage is
// visible, but `selectTutorialSteps` never presents them: users never see a
// broken spotlight pointing at an element that does not exist yet.
//
// Rules for adding a step:
// - `feature` is a stable identifier, tracked for completion by version.
// - `target` is the value of a real `data-tutorial` attribute. Never a CSS
//   class, DOM path or position: those change without notice.
// - If the feature does not exist yet, set `status: 'pending'` and keep the
//   intended `target` documented. Do not mark it available.
//
// See docs/DEVELOPMENT_GUIDELINES.md.

import type {
  TutorialSection,
  TutorialSectionId,
  TutorialStep,
} from './types';
import { RELEASE_VERSION } from '../release/release';
import { RUN4_4_TUTORIAL_STEPS } from '../lib/tutorialSteps';
export const TUTORIAL_SECTIONS: TutorialSection[] = [
  {
    id: 'getting-started',
    label: 'Getting started',
    description: 'Finding the library, its search, categories and settings.',
  },
  {
    id: 'library',
    label: 'Games library',
    description: 'Cards, favorites, appearance of the grid and game options.',
  },
  {
    id: 'apps',
    label: 'Apps and servers',
    description: 'YouTube, applications and the external server services.',
  },
  {
    id: 'accounts',
    label: 'Accounts and profiles',
    description: 'Signing in, account preferences and sessions.',
  },
  {
    id: 'friends',
    label: 'Friends',
    description: 'Finding accounts, requests, blocking and reporting.',
  },
  {
    id: 'chat',
    label: 'Chat',
    description: 'Conversations, messages, groups and receipts.',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description: 'Unread badges, categories and previews.',
  },
  {
    id: 'appearance',
    label: 'Appearance and settings',
    description: 'Themes, colours, wallpaper, saved views and the changelog.',
  },
  {
    id: 'new-features',
    label: 'New in this release',
    description: 'The incremental walkthrough for the current release.',
  },
];

/** Features that must have at least one tutorial registration. */
export const USER_FACING_FEATURES: { id: string; label: string }[] = [
  { id: 'library.access', label: 'Unlocking and entering the library' },
  { id: 'entry.unlock', label: 'Unlocking Geegle with the entry password' },  { id: 'navigation.tabs', label: 'Main navigation' },
  { id: 'library.search', label: 'Search' },
  { id: 'library.categories', label: 'Categories' },
  { id: 'library.alphabet', label: 'A–Z navigation' },
  { id: 'library.cards', label: 'Game cards' },
  { id: 'library.info-menu', label: 'Three-second information menu' },
  { id: 'library.favorites', label: 'Favorites' },
  { id: 'library.grid-views', label: 'Grid, list and display sizes' },
  { id: 'library.saved-views', label: 'Saving and restoring library views' },
  { id: 'library.ratings', label: 'Ratings and sorting' },
  { id: 'library.notes', label: 'Nicknames and notes' },
  { id: 'library.collections', label: 'Collections' },
  { id: 'library.queue', label: 'Game queue and reordering' },
  { id: 'library.random', label: 'Random game selection' },
  { id: 'library.history', label: 'Gameplay history' },
  { id: 'library.continue', label: 'Continue last played' },
  { id: 'library.share', label: 'Sharing games' },
  { id: 'library.report', label: 'Reporting game issues' },
  { id: 'library.reset', label: 'Resetting supported games' },
  { id: 'library.filters', label: 'Advanced filtering' },
  { id: 'library.cloud-saves', label: 'Cloud saves' },
  { id: 'library.recent', label: 'Recently Played' },
  { id: 'apps.navigation', label: 'Apps tab' },
  { id: 'apps.launch', label: 'Application launching' },
  { id: 'apps.youtube', label: 'YouTube playback and search' },
  { id: 'proxies.servers', label: 'Server selection' },
  { id: 'proxies.notice', label: 'External service notice' },
  { id: 'proxies.report', label: 'Reporting server issues' },
  { id: 'account.signin', label: 'Creating an account and signing in' },
  { id: 'account.menu', label: 'Account menu' },
  { id: 'account.password', label: 'Password and sign out' },
  { id: 'account.switch', label: 'Switching accounts' },
  { id: 'account.profile', label: 'Profile pictures and biographies' },
  { id: 'account.alias', label: 'Usernames and display aliases' },
  { id: 'account.sessions', label: 'Active account sessions' },
  { id: 'account.login-notifications', label: 'Login notifications' },
  { id: 'friends.access', label: 'Friends tab' },
  { id: 'friends.search', label: 'Searching by username or alias' },
  { id: 'friends.manage', label: 'Adding and removing friends' },
  { id: 'friends.block', label: 'Blocking and unblocking' },
  { id: 'friends.message-prefs', label: 'Blocked-message visibility' },
  { id: 'chat.access', label: 'Chat surfaces' },
  { id: 'chat.conversations', label: 'Public, private and group conversations' },
  { id: 'chat.messages', label: 'Sending messages' },
  { id: 'chat.groups', label: 'Group invitations and acceptance' },
  { id: 'chat.sidebar-resize', label: 'Resizable conversation sidebar' },
  { id: 'chat.replies', label: 'Replies and reactions' },
  { id: 'chat.pins', label: 'Pins and saved messages' },
  { id: 'chat.copy', label: 'Copying messages' },
  { id: 'chat.edit-unsend', label: 'Editing and unsending' },
  { id: 'chat.expiry', label: 'Message expiration rules' },
  { id: 'chat.receipts', label: 'Delivered and Seen receipts' },
  { id: 'chat.mentions', label: 'Mentions and typing indicators' },
  { id: 'chat.search', label: 'Conversation searching' },
  { id: 'chat.unread', label: 'Unread controls' },
  { id: 'chat.jump', label: 'Jumping to the latest message' },
  { id: 'chat.group-icon', label: 'Group icons and member search' },
  { id: 'chat.shared-games', label: 'Playable shared game cards' },
  { id: 'chat.background', label: 'Private backgrounds and ambient lighting' },
  { id: 'notifications.badge', label: 'Notification navigation' },
  { id: 'notifications.categories', label: 'Notification categories' },
  { id: 'notifications.read-state', label: 'Read and unread states' },
  { id: 'notifications.mute', label: 'Muting and Do Not Disturb' },
  { id: 'notifications.previews', label: 'Notification previews' },
  { id: 'appearance.themes', label: 'Theme presets' },
  { id: 'appearance.startup-animation', label: 'Startup animation preference' },
  { id: 'appearance.colors', label: 'Custom colours' },
  { id: 'appearance.wallpaper', label: 'Wallpapers' },
  { id: 'appearance.ambient', label: 'Ambient lighting' },
  { id: 'appearance.typography', label: 'Transparency, spacing, font size and corners' },
  { id: 'appearance.performance', label: 'Performance settings' },
  { id: 'settings.open', label: 'Opening Settings' },
  { id: 'settings.shortcut', label: 'Quick-access shortcut' },
  { id: 'settings.time', label: 'Time and date' },
  { id: 'settings.tab-identity', label: 'Tab appearance' },
  { id: 'settings.changelog', label: 'Changelog' },
  { id: 'settings.feedback', label: 'Feedback' },
  { id: 'settings.tutorial', label: 'Tutorial settings' },
  { id: 'recovery.deleted', label: 'Deleted content recovery' },
  { id: 'release.version', label: 'Version indicator' },
  { id: 'release.announcement', label: 'Release announcement' },
];

const PENDING_NOTE = 'This step stays hidden until the feature exists.';

function pending(
  id: string,
  feature: string,
  section: TutorialSectionId,
  featureVersion: string,
  title: string,
  target: string,
  navigate?: TutorialStep['navigate'],
  requires?: TutorialStep['requires'],
): TutorialStep {
  return {
    id,
    feature,
    section,
    featureVersion,
    title,
    instruction: PENDING_NOTE,
    target,
    status: 'pending',
    navigate,
    requires,
    fallback: 'skip',
  };
}

const REGISTERED_STEPS: TutorialStep[] = [
  // Run 4.4 catalogue steps (alternative names and advanced filtering). They are
  // defined next to the player/save contract they ship with and spread in here,
  // so there is exactly one registry and one engine.
  ...RUN4_4_TUTORIAL_STEPS,
  // Getting started -------------------------------------------------------
  {
    id: 'gs-enter-library',
    feature: 'library.access',
    section: 'getting-started',
    featureVersion: '1.0.0',
    title: 'The library',
    instruction:
      'Games opens the full catalogue. Use the sections along the top to move between Games, Apps, Proxies, Friends and Chat.',
    target: 'nav-games',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'gs-navigation',
    feature: 'navigation.tabs',
    section: 'getting-started',
    featureVersion: '1.0.0',
    title: 'Main navigation',
    instruction:
      'Each section is one ordinary tab. Chat shows a small badge when there are unread messages.',
    target: 'nav-tabs',
    status: 'available',
    navigate: { view: 'library', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'gs-search',
    feature: 'library.search',
    section: 'getting-started',
    featureVersion: '1.0.0',
    title: 'Search',
    instruction:
      'Type to see ranked suggestions. Enter filters the library; clicking a suggestion opens it.',
    target: 'library-search',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'gs-categories',
    feature: 'library.categories',
    section: 'getting-started',
    featureVersion: '1.0.0',
    title: 'Categories',
    instruction:
      'Open the category row to filter the catalogue. The row collapses again from the same control.',
    target: 'categories-toggle',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, expandCategories: true },
    fallback: 'center',
  },
  {
    id: 'gs-alphabet',
    feature: 'library.alphabet',
    section: 'getting-started',
    featureVersion: '1.0.0',
    title: 'A–Z navigation',
    instruction:
      'This rail jumps to any letter. On a narrow screen it becomes a horizontal strip above the games.',
    target: 'letter-rail',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'gs-shortcut',
    feature: 'settings.shortcut',
    section: 'getting-started',
    featureVersion: '1.3.0',
    title: 'Quick-access shortcut',
    instruction:
      'One symbol key can open a destination you choose. It never fires while you are typing in a field.',
    target: 'settings-shortcut',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'preferences' },
    fallback: 'center',
  },
  {
    id: 'gs-settings',
    feature: 'settings.open',
    section: 'getting-started',
    featureVersion: '1.0.0',
    title: 'Settings',
    instruction:
      'Settings holds theme, appearance, preferences, time, tab appearance, this tutorial and the changelog.',
    target: 'settings-open',
    status: 'available',
    navigate: { view: 'library', closeSettings: true, tab: 'games' },
    fallback: 'center',
  },

  // Library ---------------------------------------------------------------
  {
    id: 'lib-card',
    feature: 'library.cards',
    section: 'library',
    featureVersion: '1.0.0',
    title: 'Game cards',
    instruction:
      'Each card is one game or app. Select the card to open it; the title and artwork identify it.',
    target: 'game-card',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-favorite',
    feature: 'library.favorites',
    section: 'library',
    featureVersion: '1.0.0',
    title: 'Favorites',
    instruction:
      'The star adds this game to Starred, which appears at the top of the library. It stays visible, never hover-only.',
    target: 'card-favorite',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-recent',
    feature: 'library.recent',
    section: 'library',
    featureVersion: '1.2.0',
    title: 'Recently Played',
    instruction:
      'Recently Played is opt-in. Turn it on here to add a row of your last games to the library.',
    target: 'setting-recent-toggle',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'preferences' },
    fallback: 'center',
  },
  {
    id: 'lib-saved-views',
    feature: 'library.saved-views',
    section: 'library',
    featureVersion: RELEASE_VERSION,
    title: 'Saved views',
    instruction:
      'Save the current grid or list choice and card size under a name, then load it again later. Deleted views stay recoverable in Settings → Deleted for 30 days.',
    target: 'saved-views-open',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  // These steps were held back while the features they describe were still
  // being built. Every feature below is now part of the library, so the steps
  // are live and point at controls that actually exist. Menu-only features
  // target the details button that opens the menu rather than an element the
  // visitor cannot see yet.
  {
    id: 'lib-info-menu',
    feature: 'library.info-menu',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Game information menu',
    instruction:
      'The ⓘ button on a card opens its details: rating, queue, collections, nickname, notes and save controls. It never launches the game.',
    target: 'card-info-menu',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-grid-views',
    feature: 'library.grid-views',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Grid and list views',
    instruction:
      'Switch between the grid and the list here, then choose a compact, default or large card size. The choice is remembered for this section.',
    target: 'library-view-toggle',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-ratings',
    feature: 'library.ratings',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Ratings and sorting',
    instruction:
      'Rate a game from its details menu, then sort the library by the community average or by what has no rating yet. Your own rating is always removable.',
    target: 'library-sort',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-notes',
    feature: 'library.notes',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Nicknames and notes',
    instruction:
      'Open a card\u2019s details menu to give a game a private nickname and a note. Search finds both names, and only your account can see either.',
    target: 'card-info-menu',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    requires: { signedIn: true },
    fallback: 'center',
  },
  {
    id: 'lib-collections',
    feature: 'library.collections',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Collections',
    instruction:
      'Collections group games you choose. Owners can rename, share with friends and add contributors; deleted collections stay recoverable for 30 days.',
    target: 'collections-open',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-queue',
    feature: 'library.queue',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Game queue',
    instruction:
      'Add games from their details menu and open the queue here. Drag a row, or use the arrow buttons, to change the order; the account keeps exactly that order.',
    target: 'queue-open',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-random',
    feature: 'library.random',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Random game',
    instruction:
      'Random opens a game from the whole library; the button beside it picks one from the category currently selected.',
    target: 'library-random',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-history',
    feature: 'library.history',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Gameplay history',
    instruction:
      'History lists the games this account actually launched, newest first. Browsing or starring a game does not add it.',
    target: 'library-history',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    requires: { signedIn: true },
    fallback: 'center',
  },
  {
    id: 'lib-continue',
    feature: 'library.continue',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Continue last played',
    instruction:
      'After your first game, Continue returns to the most recent one. It appears only when there is a genuine launch to resume.',
    target: 'continue-playing',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-share',
    feature: 'library.share',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Sharing games',
    instruction:
      'Share sends a card with the game\u2019s stable id and title to a chat. The recipient opens the exact game, not a search result.',
    target: 'card-info-menu',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-report',
    feature: 'library.report',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Reporting game issues',
    instruction:
      'Report an issue from a card\u2019s details menu. The report names the game and keeps your account out of the public record.',
    target: 'card-info-menu',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'lib-reset',
    feature: 'library.reset',
    section: 'library',
    featureVersion: '1.4.3',
    title: 'Resetting supported games',
    instruction:
      'A card\u2019s details menu offers Reset game data where the title supports it. A recovery copy is kept for 30 days.',
    target: 'card-info-menu',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    requires: { signedIn: true },
    fallback: 'center',
  },
  {
    id: 'lib-startup-animation',
    feature: 'appearance.startup-animation',
    section: 'appearance',
    featureVersion: '1.6.0',
    title: 'The startup animation',
    instruction:
      'The handwritten wordmark plays once when you enter the library. Preferences turns it off for this account, and the change takes effect the next time you enter.',
    target: 'setting-startup-animation',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'preferences' },
    fallback: 'center',
  },
  // Advanced filtering is registered by the Run 4.4 step spread in above.
  {
    id: 'lib-cloud-saves',
    feature: 'library.cloud-saves',
    section: 'library',
    featureVersion: '1.4.4',
    title: 'Cloud saves',
    instruction:
      'Signed-in accounts can save, restore, export and import progress from a card\u2019s details menu. Saves belong to one account and never follow another sign-in.',
    target: 'card-info-menu',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true, scrollTop: true },
    requires: { signedIn: true },
    fallback: 'center',
  },

  // Apps and servers ------------------------------------------------------
  {
    id: 'apps-tab',
    feature: 'apps.navigation',
    section: 'apps',
    featureVersion: '1.0.0',
    title: 'Apps',
    instruction:
      'Apps lists external applications and services. Games and apps stay distinct, so a service is never presented as a local game.',
    target: 'nav-apps',
    status: 'available',
    navigate: { view: 'library', tab: 'apps', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'apps-launch',
    feature: 'apps.launch',
    section: 'apps',
    featureVersion: '1.0.0',
    title: 'Opening an app',
    instruction:
      'Select a card to open the app. Apps that must leave Geegle show the permitted external-window controls in the player.',
    target: 'app-card',
    status: 'available',
    navigate: { view: 'library', tab: 'apps', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  {
    id: 'apps-youtube',
    feature: 'apps.youtube',
    section: 'apps',
    featureVersion: '1.0.0',
    title: 'YouTube',
    instruction:
      'Paste a YouTube link to play it here, or search for a video. Playback uses the privacy-enhanced embed.',
    target: 'youtube-card',
    status: 'available',
    navigate: { view: 'library', tab: 'apps', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'apps-servers',
    feature: 'proxies.servers',
    section: 'apps',
    featureVersion: '1.0.0',
    title: 'Server selection',
    instruction:
      'Each service offers its own servers. Pick one before opening it; the choice is remembered for your next visit.',
    target: 'proxy-server-select',
    status: 'available',
    navigate: { view: 'library', tab: 'proxies', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  pending(
    'apps-notice',
    'proxies.notice',
    'apps',
    '1.0.0',
    'External service notice',
    'proxy-notice',
  ),
  pending(
    'apps-server-report',
    'proxies.report',
    'apps',
    '1.4.3',
    'Reporting a server issue',
    'proxy-report',
  ),
  pending(
    'apps-youtube-search',
    'apps.youtube',
    'apps',
    '1.4.3',
    'Searching YouTube',
    'youtube-search',
  ),

  // Accounts --------------------------------------------------------------
  {
    id: 'acc-signin',
    feature: 'account.signin',
    section: 'accounts',
    featureVersion: '1.0.0',
    title: 'Signing in',
    instruction:
      'The account button opens the sign-in form or account menu. An account keeps favorites, preferences and progress across devices.',
    target: 'account-button',
    status: 'available',
    navigate: { view: 'library', closeSettings: true, tab: 'games' },
    fallback: 'center',
  },
  {
    id: 'acc-menu',
    feature: 'account.menu',
    section: 'accounts',
    featureVersion: '1.0.0',
    title: 'Account menu',
    instruction:
      'Open the menu for Preferences and Sign out. Signing out waits for a running game to finish its final save.',
    target: 'account-button',
    status: 'available',
    requires: { signedIn: true },
    navigate: { view: 'library', closeSettings: true, tab: 'games' },
    fallback: 'center',
  },
  {
    id: 'acc-password',
    feature: 'account.password',
    section: 'accounts',
    featureVersion: '1.0.0',
    title: 'Password and sign out',
    instruction:
      'Change your password or sign out from Preferences. Your current password is required for a change.',
    target: 'settings-account',
    status: 'available',
    requires: { signedIn: true },
    navigate: { view: 'library', settingsTab: 'preferences' },
    fallback: 'center',
  },
  pending(
    'acc-switch',
    'account.switch',
    'accounts',
    '1.4.3',
    'Switching accounts',
    'account-switch',
  ),
  pending(
    'acc-profile',
    'account.profile',
    'accounts',
    '1.4.3',
    'Profile pictures and biographies',
    'account-profile',
  ),
  pending(
    'acc-alias',
    'account.alias',
    'accounts',
    '1.4.3',
    'Usernames and display aliases',
    'account-alias',
  ),
  pending(
    'acc-sessions',
    'account.sessions',
    'accounts',
    '1.4.3',
    'Active sessions',
    'account-sessions',
  ),
  pending(
    'acc-login-notifications',
    'account.login-notifications',
    'accounts',
    '1.4.3',
    'Login notifications',
    'account-login-notifications',
  ),

  // Friends ---------------------------------------------------------------
  {
    id: 'friends-tab',
    feature: 'friends.access',
    section: 'friends',
    featureVersion: '1.2.0',
    title: 'Friends',
    instruction:
      'Friends shows your accepted friends, requests, and who is online. Guests see a single sign-in action.',
    target: 'nav-friends',
    status: 'available',
    navigate: { view: 'library', tab: 'friends', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'friends-search',
    feature: 'friends.search',
    section: 'friends',
    featureVersion: '1.2.0',
    title: 'Finding people',
    instruction:
      'Search an exact username to send a request. Nothing private is shown until you are friends.',
    target: 'friends-search',
    status: 'available',
    requires: { signedIn: true },
    navigate: { view: 'library', tab: 'friends', closeSettings: true, scrollTop: true },
    fallback: 'center',
  },
  pending(
    'friends-manage',
    'friends.manage',
    'friends',
    '1.2.0',
    'Adding and removing friends',
    'friends-list',
    { view: 'library', tab: 'friends' },
    { signedIn: true },
  ),
  pending(
    'friends-block',
    'friends.block',
    'friends',
    '1.2.0',
    'Blocking and unblocking',
    'friends-blocked',
    { view: 'library', tab: 'friends' },
    { signedIn: true },
  ),
  pending(
    'friends-message-prefs',
    'friends.message-prefs',
    'friends',
    '1.4.3',
    'Blocked-message preferences',
    'friends-message-prefs',
    { view: 'library', settingsTab: 'preferences' },
    { signedIn: true },
  ),

  // Chat ------------------------------------------------------------------
  {
    id: 'chat-tab',
    feature: 'chat.access',
    section: 'chat',
    featureVersion: '1.3.0',
    title: 'Chat',
    instruction:
      'Chat holds the public room, private conversations with friends and groups you belong to.',
    target: 'nav-chat',
    status: 'available',
    navigate: { view: 'library', tab: 'chat', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'chat-sidebar',
    feature: 'chat.conversations',
    section: 'chat',
    featureVersion: '1.3.0',
    title: 'Conversations',
    instruction:
      'The conversation list shows the public room, direct messages and groups. Select one to read it; on mobile it becomes the first screen.',
    target: 'chat-sidebar',
    status: 'available',
    requires: { signedIn: true },
    navigate: { view: 'library', tab: 'chat', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'chat-composer',
    feature: 'chat.messages',
    section: 'chat',
    featureVersion: '1.3.0',
    title: 'Sending a message',
    instruction:
      'Type in the message field and press Enter to send. Shift+Enter adds a line. Nothing is sent while this tour is running.',
    target: 'chat-composer',
    status: 'available',
    requires: { signedIn: true },
    navigate: { view: 'library', tab: 'chat', closeSettings: true },
    fallback: 'center',
  },
  pending('chat-groups', 'chat.groups', 'chat', '1.3.0', 'Groups', 'chat-groups'),
  pending('chat-sidebar-resize', 'chat.sidebar-resize', 'chat', '1.4.3', 'Resizable sidebar', 'chat-sidebar-resize'),
  pending('chat-replies', 'chat.replies', 'chat', '1.3.0', 'Replies and reactions', 'chat-replies'),
  pending('chat-pins', 'chat.pins', 'chat', '1.3.0', 'Pins and saved messages', 'chat-pins'),
  pending('chat-copy', 'chat.copy', 'chat', '1.3.0', 'Copying messages', 'chat-copy'),
  pending('chat-edit-unsend', 'chat.edit-unsend', 'chat', '1.3.0', 'Editing and unsending', 'chat-edit'),
  pending('chat-expiry', 'chat.expiry', 'chat', '1.4.3', 'Message expiration', 'chat-expiry'),
  pending('chat-receipts', 'chat.receipts', 'chat', '1.3.0', 'Delivered and Seen receipts', 'chat-receipts'),
  pending('chat-mentions', 'chat.mentions', 'chat', '1.3.0', 'Mentions and typing', 'chat-mentions'),
  pending('chat-search', 'chat.search', 'chat', '1.3.0', 'Conversation search', 'chat-search'),
  pending('chat-unread', 'chat.unread', 'chat', '1.3.0', 'Unread controls', 'chat-unread'),
  pending('chat-jump', 'chat.jump', 'chat', '1.3.0', 'Jump to latest', 'chat-jump'),
  pending('chat-group-icon', 'chat.group-icon', 'chat', '1.3.0', 'Group icons and members', 'chat-group-icon'),
  pending('chat-shared-games', 'chat.shared-games', 'chat', '1.3.0', 'Shared game cards', 'chat-shared-games'),
  pending('chat-background', 'chat.background', 'chat', '1.3.0', 'Message background', 'chat-background'),

  // Notifications ---------------------------------------------------------
  {
    id: 'notif-badge',
    feature: 'notifications.badge',
    section: 'notifications',
    featureVersion: '1.3.0',
    title: 'Unread messages',
    instruction:
      'The Chat tab shows a dot for unread public messages and a count for private ones. Opening Chat clears what you have read.',
    target: 'nav-chat',
    status: 'available',
    navigate: { view: 'library', tab: 'chat', closeSettings: true },
    fallback: 'center',
  },
  pending('notif-categories', 'notifications.categories', 'notifications', '1.4.3', 'Notification categories', 'notification-categories'),
  pending('notif-read-state', 'notifications.read-state', 'notifications', '1.3.0', 'Read and unread states', 'chat-unread'),
  pending('notif-mute', 'notifications.mute', 'notifications', '1.4.3', 'Muting and Do Not Disturb', 'notification-mute'),
  pending('notif-previews', 'notifications.previews', 'notifications', '1.4.3', 'Notification previews', 'notification-previews'),

  // Appearance and settings -----------------------------------------------
  {
    id: 'appearance-theme',
    feature: 'appearance.themes',
    section: 'appearance',
    featureVersion: '1.1.0',
    title: 'Theme presets',
    instruction:
      'A preset is a complete palette for headers, cards and chat, not just an accent. Light, Dark or System is chosen just above.',
    target: 'theme-presets',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'theme' },
    fallback: 'center',
  },
  {
    id: 'appearance-colors',
    feature: 'appearance.colors',
    section: 'appearance',
    featureVersion: '1.1.0',
    title: 'Custom colours',
    instruction:
      'Override the background and card colour, or set individual colours on top of the preset. Each one resets on its own.',
    target: 'appearance-colors',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'appearance' },
    fallback: 'center',
  },
  {
    id: 'appearance-wallpaper',
    feature: 'appearance.wallpaper',
    section: 'appearance',
    featureVersion: '1.1.0',
    title: 'Wallpaper',
    instruction:
      'An uploaded image sits behind the whole app with a readable scrim. PNG, JPEG or WebP up to 8 MB.',
    target: 'appearance-wallpaper',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'appearance' },
    fallback: 'center',
  },
  {
    id: 'appearance-ambient',
    feature: 'appearance.ambient',
    section: 'appearance',
    featureVersion: '1.1.0',
    title: 'Ambient lighting',
    instruction:
      'Ambient lighting adds a soft wash taken from the theme. Turning it off keeps every colour you chose.',
    target: 'ambient-toggle',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'theme' },
    fallback: 'center',
  },
  {
    id: 'appearance-time',
    feature: 'settings.time',
    section: 'appearance',
    featureVersion: '1.2.0',
    title: 'Time and date',
    instruction:
      'Choose a 12- or 24-hour clock, a time zone, and whether the header shows a clock, a date or both.',
    target: 'settings-time',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'time' },
    fallback: 'center',
  },
  {
    id: 'appearance-tab',
    feature: 'settings.tab-identity',
    section: 'appearance',
    featureVersion: '1.2.0',
    title: 'Tab appearance',
    instruction:
      'Optionally set your own browser-tab title and icon. The library itself still shows Geegle.',
    target: 'settings-tab-appearance',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'tab' },
    fallback: 'center',
  },
  {
    id: 'appearance-changelog',
    feature: 'settings.changelog',
    section: 'appearance',
    featureVersion: '1.0.0',
    title: 'Changelog',
    instruction:
      'The changelog lists merged releases with their real dates, newest first. It always sits last in Settings.',
    target: 'settings-tab-changelog',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'changelog' },
    fallback: 'center',
  },
  {
    id: 'appearance-tutorial',
    feature: 'settings.tutorial',
    section: 'appearance',
    featureVersion: RELEASE_VERSION,
    title: 'Tutorial settings',
    instruction:
      'Replay the whole tour or one section only. Progress is tracked feature by feature, so an update never forces a full repeat.',
    target: 'settings-tab-tutorial',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'tutorial' },
    fallback: 'center',
  },
  {
    id: 'appearance-version',
    feature: 'release.version',
    section: 'appearance',
    featureVersion: RELEASE_VERSION,
    title: 'Version indicator',
    instruction:
      'The corner indicator shows the release you are using. It never blocks games, dialogs or chat.',
    target: 'version-badge',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true },
    fallback: 'center',
  },
  pending('appearance-typography', 'appearance.typography', 'appearance', '1.4.3', 'Typography and spacing', 'appearance-typography', { view: 'library', settingsTab: 'appearance' }),
  pending('appearance-performance', 'appearance.performance', 'appearance', '1.4.3', 'Performance settings', 'appearance-performance'),
  pending('settings-feedback', 'settings.feedback', 'appearance', '1.0.0', 'Feedback', 'feedback-link'),
  pending('recovery-deleted', 'recovery.deleted', 'appearance', '1.4.1', 'Recovering deleted content', 'recovery-panel', { view: 'library', settingsTab: 'preferences' }),

  // New in this release ---------------------------------------------------
  {
    id: 'new-version-indicator',
    feature: 'release.announcement',
    section: 'new-features',
    featureVersion: RELEASE_VERSION,
    title: 'Release notes',
    instruction:
      'After a new release, Geegle shows a compact note once. This version indicator marks the release you are running.',
    target: 'version-badge',
    status: 'available',
    navigate: { view: 'library', tab: 'games', closeSettings: true },
    fallback: 'center',
  },
  {
    id: 'new-tutorial-tab',
    feature: 'settings.tutorial',
    section: 'new-features',
    featureVersion: RELEASE_VERSION,
    title: 'Replay any section',
    instruction:
      'The Tutorial tab replays everything or just one section, and shows what you have already completed.',
    target: 'settings-tab-tutorial',
    status: 'available',
    navigate: { view: 'library', settingsTab: 'tutorial' },
    fallback: 'center',
  },
  pending('run43a-entry-unlock', 'entry.unlock', 'getting-started', '1.6.0', 'Unlocking Geegle', 'entry-password'),
];

/**
 * Run 4.3B turned these registered placeholders into real steps once their
 * targets existed. Each entry replaces the pending note and points at the
 * stable `data-tutorial` attribute the implemented interface renders.
 */
const RUN_4_3B_STEPS: Record<string, { target: string; instruction: string }> = {
  'library.info-menu': {
    target: 'card-info-menu',
    instruction:
      'Rest a pointer on a card for three seconds, or press its details button, to see ratings, notes, collections and sharing. Interacting with the menu never launches the game.',
  },
  'library.grid-views': {
    target: 'library-view-toggle',
    instruction:
      'Switch between grid and list, then choose compact, default or large cards. List view keeps a small artwork thumbnail beside the name.',
  },
  'library.ratings': {
    target: 'library-sort',
    instruction:
      'Signed-in accounts can rate a game from one to five stars. Sort by highest, lowest or unrated; games nobody has rated are labelled, never shown as zero.',
  },
  'library.notes': {
    target: 'card-notes',
    instruction:
      'Give a game a personal nickname and private notes. Search finds both the canonical name and your nickname, and nobody else can see either.',
  },
  'library.collections': {
    target: 'collections-open',
    instruction:
      'Group games into collections, share them with friends and let friends contribute. Only the owner can rename, share or delete.',
  },
  'library.queue': {
    target: 'queue-open',
    instruction:
      'Add a game to your queue, then drag it into order. The queue follows your account to other devices.',
  },
  'library.random': {
    target: 'library-random',
    instruction:
      'Pick a random game from the whole library, or use the second button to pick one from the category you selected.',
  },
  'library.history': {
    target: 'library-history',
    instruction:
      'Open History to see the games you actually launched on this account, newest first, with the time of the last launch. Continue is still available in the toolbar.',
  },
  'library.continue': {
    target: 'continue-playing',
    instruction:
      'Continue opens the last game you genuinely launched, so you can pick up where you left off.',
  },
  'library.share': {
    target: 'card-share',
    instruction:
      'Share a game card to a conversation. The card keeps the real name, artwork and permanent game identifier, and clicking it opens that game.',
  },
  'library.report': {
    target: 'card-report',
    instruction:
      'Report a broken game from its details menu. The feedback summary already includes the game identifier.',
  },
  'apps.youtube': {
    target: 'youtube-search',
    instruction:
      'Search YouTube by title, keyword or channel, or paste a link. Results show a thumbnail, channel and duration, and open in the same player.',
  },
  'appearance.typography': {
    target: 'appearance-typography',
    instruction:
      'Adjust corners, spacing, text size, transparency and surface style. The preview and the whole interface update together.',
  },
  'appearance.performance': {
    target: 'appearance-performance',
    instruction:
      'Reduce animation, blur, ambient light or offscreen work, and measure actual frame timing. Simplified appearance restores your styling when turned off.',
  },
};

export const TUTORIAL_STEPS: TutorialStep[] = REGISTERED_STEPS.map((step) => {
  const implemented = RUN_4_3B_STEPS[step.feature];
  return implemented
    ? { ...step, target: implemented.target, instruction: implemented.instruction, status: 'available' as const }
    : step;
});

/** All steps registered for a feature (available and pending). */
export function stepsForFeature(feature: string): TutorialStep[] {
  return TUTORIAL_STEPS.filter((step) => step.feature === feature);
}
