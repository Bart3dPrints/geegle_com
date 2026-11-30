# Run 4.3A release notes (PR #25, unmerged)

- Instagram-style profile screens with avatars, aliases and canonical handles.
- Server-side username changes that keep the account UUID, password, friends,
  messages, ratings, collections and saves.
- Account switching with saved refresh-only sessions and full isolation between
  accounts.
- Active-session information and new-login notifications.
- Protected management tools: search, restrictions, friendship removal, account
  deletion confirmation, feedback and server-report review, audited actions.
- Blocked senders hidden in public and group chats, with independent display
  preferences and server-side request/DM refusal.
- Replies with authorised previews, reactions, pins, private saves, copy,
  mentions, typing, jump-to-latest, read/unread and unread-only filtering.
- Genuine Sending/Sent/Delivered/Seen states and retry for one-to-one messages.
- Edited indicator and disappearing unsent messages (no placeholder).
- 72-hour public retention with scheduled cleanup support and progressive
  history.
- Group icons, member search and invitation cards with explicit acceptance.
- Notifications tab left of Chat with categories, filters, mute, DND and
  optional previews.
- Feedback rename retained; server reporting with review and rate limits.
- 30-day Deleted recovery, including restorable appearance layouts.
- Personal public-chat background colours that never affect another account,
  browser-verified: saved colour, reload persistence and a different account
  with no layer of its own.
- Shared game cards using Run 4.3B's exact stable payload: real artwork and name
  in public, private and group conversations, opening the exact catalog entry.
- Final migration allocation: 0017 belongs to Run 4.3B and 0018 to Run 5 (`98154cd`); 0019 adds scheduled cleanup and hardening
  proven on an empty isolated database.
- Stable tutorial hooks for every new surface (tutorial engine is Run 4.3C).

Production deployment, manager UUID grants, Cloudflare investigation,
uploaded-background readability (no storage service locally) and a stable
Realtime host remain open. Realtime subscription, typing and presence were
observed live; authenticated message INSERT delivery still needs the ES256/JWKS
fix plus a Docker VM larger than 2 GB.
