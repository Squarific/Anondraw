# Tests

Run the Node test suite from the repository root:

```sh
node --test tests/
```

The tests use Node's built-in test runner and have no extra dependencies. They
cover the high-risk client/server logic that previously relied only on ad hoc
checks:

- `paint.test.js`: incremental live-path rendering and fallbacks, per-layer
  drawing indexes, per-frame redraw coalescing, and `Path2D` fill batching with
  fallback.
- `paint-bundle.test.js`: verifies `src/client/src/scripts/libraries/Paint.min.js`
  is regenerated from `src/client/vendor/paintjs/Paint.js` and its depends.
- `custom-brushes.test.js`: custom 7x7 brush pattern validation/decoding and
  deterministic dab placement, Paint live path brush attachment/rendering and
  image-server tile rendering parity, plus DrawTogether local brush storage,
  Premium gating and real-time `sp` validation/broadcast.
- `symmetry-guides.test.js`: vertical/horizontal/quad/radial symmetry matrices,
  drawing/path copy generation, live path symmetry attachment, image-server
  mirrored rendering, protocol/validation wiring and the floating symmetry
  palette placement/interactions.
- `gradient-fill.test.js`: bucket-fill tolerance/non-contiguous behavior, fill
  and gradient controls, linear/radial gradient rendering with stops and
  clipping, gradient tool commits, image-server gradient rendering and ink.
- `shape-tools.test.js`: shape tool controls, rectangle/ellipse/polygon path and
  fill/stroke rendering, Shift-constrained drags, polygon keyboard/cancel flow,
  size limits, client ink/center calculations, and image-server shape rendering.
- `contest-teammate-search.test.js`: paged/ranked user search with numeric ID
  lookup, authenticated teammate suggestion groups, contest picker contextual
  suggestions, debounce/stale responses, keyboard selection, load more and
  error/empty states.
- `touch-gestures.test.js`: two-finger pinch/pan math, zoom limits, cancelling an
  active touch stroke without finalizing it, leftover-finger suppression,
  canvas `touch-action` and path-cancellation wiring.
- `deep-zoom.test.js`: deeper zoom floor applied immediately across wheel/buttons/
  pinch zoom paths, visible-chunk estimation, overview-level activation,
  drawing disabled at deep zoom, `zoomchange` events and the DrawTogether
  overview notice wiring.
- `overview-tiles.test.js`: server-side overview tile pyramid building,
  caching, empty tiles, invalid request validation and ancestor invalidation.
- `overview-map.test.js`: client overview tile positioning/layer/zoom
  visibility with transform layer panning, detached-tile cache reuse, loading
  background/retry states, empty tiles and bundle/CSS/docs wiring.
- `overview-backfill.test.js`: background overview pyramid backfill worker
  option parsing, shard partitioning, resume/retry behavior and aggregated
  `/overview-backfill-status` progress/ETA/stale-worker reporting.
- `draw-together.test.js`: client version formatting, cursor text/dirty-rect
  tracking, cursor overlay clearing, and player-list update coalescing.
- `recent-drawings.test.js`: recent-drawing bounds/clustering/store tracking,
  preview rendering, user-list action, canvas highlights and zoom-safe jumps.
- `seo.test.js`: route metadata, canonical/robots handling, structured data and
  social tags in `index.html`, `robots.txt`/`sitemap.xml`, and router/profile
  metadata integration.
- `seo-pages.test.js`: landing page content and metadata, expanded home/FAQ
  content and FAQ schema, prerender route wiring, and server-side profile
  meta/OG rendering plus dynamic sitemap generation.
- `seo-batch2.test.js`: remaining public/auth route shells, 404/nginx route
  handling, social share URL/copy controls, share rows and branded OG card
  metadata.
- `profile-links.test.js`: profile links in the user list, private chat windows
  and message conversation headers.
- `social-features.test.js`: social notification, comment mention/like/reply,
  friend suggestion, profile link/privacy, block/mute/report and profile
  activity database/client behavior plus schema/migration and route wiring.
- `assistant-discovery.test.js`: `llms.txt` index/facts/full text, generated
  Markdown twins, AI catalog, `rel="describedby"`/`rel="alternate"` links,
  WebApplication/Organization schema, HowTo/CollectionPage schema, AI crawler
  rules, MCP server card caching/CORS/conditional requests and discovery docs.
- `undo-history.test.js`: undo-history finalization guesses from the room save
  keep window and `roomstatus` snapshots.
- `plugin-upvotes.test.js`: Brightfox mod upvote button/network requests and
  the toggle route's one-vote-per-account/owner validation behavior.
- `plugin-images.test.js`: mod/modpack image validation for PNG/JPEG/GIF and
  public image URL construction.
- `new-user-experience.test.js`: first-run workspace options (advanced tools
  and pro layout), onboarding completion timing, quick-start mode selector and
  the top-bar All tools / Simple tools toggle.
- `ui-polish.test.js`: top-bar auth state, search URL/avatar behavior, contest
  and voting states, all-entries/feed/profile states and keyboard controls,
  friendly messages/profile errors, dialog focus/escape, chat/private-message
  accessibility controls, player-list/layer buttons, plugin card fallbacks and
  in-app destructive confirmations.
- `network.test.js`: protected-region fast paths, cached spawn SAT checks,
  symmetry-copy region/spawn enforcement for drawings and live paths,
  bounding-box brush rejection before SAT allocation, `ppb` batching, runtime
  metrics, adaptive overload load-shedding (including join rejection retry
  metadata, existing-client preservation, load-balancer notifications and
  cooldown recovery) and minimum-client-version signalling, room
  drawing-activity session tracking, shared-IP ink calculation,
  idle room cleanup, realtime pending-auth capacity waiting, entitlement
  grant/wait/failure metrics, hard 40-user room cap for regular/premium
  accounts, removal of name-based bypass, `capacityBypass` rooms, fail-closed
  auth errors and stale-uKey races.
- `load-balancer.test.js`: load-balancer override and client-flag rejection,
  overload-aware placement (skipping overloaded servers for new rooms/games
  while keeping existing rooms), empty-room-only rebalancing that never closes
  active rooms or active duplicate claims, server-side premium/capacityBypass
  placement limits and entitlement caching, placement/entitlement `/status` metrics,
  structured error codes/statuses, public rate limiting and `getrooms` caching,
  client `uKey` forwarding,
  `Retry-After` parsing, room fallback bounds and jittered retry backoff.
- `migrations.test.js`: migration runner flag parsing, filename ordering,
  normalized-LF checksums, advisory locking, pending application, checksum-drift
  refusal, failure stop/release behavior, read-only dry-run, legacy baseline and
  fresh `data/start/schema_migrations.sql` seed parity.
- `capacity-entitlements.test.js`: `users.capacityBypass` migration/schema and
  docs wiring, player-server `/getmemberlevel` entitlement lookup, bounded
  short-TTL caching, invalid-session handling, coalesced requests, and
  retryable player-server failures.
- `shared-sessions.test.js`: MySQL-backed shared player-server sessions,
  hashed-at-rest keys, cross-instance login validation/logout, sliding expiry
  and cleanup, shared per-email session limits, one-time legacy
  `.sessions.json` import/restart behavior, store-failure fallbacks, 30-day
  opaque remember-me tokens, remember-token rotation/expiry and session
  listing/revocation.
- `remember-sessions.test.js`: login/register/reset remember-me checkboxes,
  opaque remember-token client storage and restore wiring, session-management
  window UI, `/remember` and session-management endpoints, schema/docs wiring.
- `message-sync.test.js`: cross-instance private-message relay polling and
  local socket delivery without duplicates, shared `message_presence`
  register/heartbeat/cleanup/online lookups, message polling indexes and
  server/client/schema/docs wiring for shared notifications and presence.
- `background.test.js`: chunked/backpressured streaming JSON serialization.
- `load-balancer-update.test.js`: POST/GET `/update` payload validation
  (including the overload flag), legacy GET compatibility, lease tokens and
  coalesced real-time registration updates.
- `load-balancer-registry.test.js`: MySQL-backed realtime registry/lease
  lifecycle, persistence and reload, heartbeat/drain/unregister, lease-loss
  fail-fast, expired-lease cleanup, read-only ownership lookup and migration/
  route/docs wiring.
- `real-time-draw-together.test.js`: forced room flushes, in-flight save
  waiting and failed-save retry state.
- `image-server-chunks.test.js`: cached chunk responses, ETag/304 handling,
  cache invalidation/bounds, hit/miss/eviction counters, authenticated
  `/status` cache stats and empty/missing chunk placeholders.
- `image-server-save.test.js`: bounded concurrent chunk encoding/writes during
  server-side room saves.
- `discord-activity.test.js`: Discord activity announcement filtering (two
  players in one public room or sustained solo drawing), room/count message
  details, rich embeds/room links, active/inactive message edits and deletion,
  hysteresis, cooldown deferral, retry/persistence, and webhook payload/error
  handling.
- `discord-integration.test.js`: Discord artwork announcement embeds, bot
  interaction signature verification, room/random/profile/contest/help commands,
  autocomplete and button-component replies, random-artwork query, OAuth
  authorize/state/callback exchange, command definitions and player-server
  wiring.
- `discord-admin.test.js`: Discord admin alert DM payloads, recipient
  validation, bot REST DM channel caching/retries, dedupe/rate limits, safe
  failure logging, configuration example and player-server event wiring.
- `discord-linked-roles.test.js`: Discord Linked Roles code exchange/metadata
  updates, opt-in profile badge persistence, role-connection stats queries,
  migration/schema seed wiring and profile/account/route UI hooks.
- `discord-command-sync.test.js`: Discord command sync CLI/API helper,
  global/guild command registration payloads, and top/searched public artwork
  database query filters.
- `discord-events.test.js`: contest phase and weekly digest payloads,
  persistent event-state dedupe/retry behavior, and migration/wiring checks.
- `discord-healthcheck.test.js`: health-monitor up/down/recovery notification
  state transitions, retry behavior, default probes and config/docs wiring.
- `social-card.test.js`: dynamic social-card query normalization, truncation,
  caching and rendering with a mocked canvas, plus profile card URL wiring.
- `seo-guides.test.js`: guide and About page metadata/copy, internal/external
  links, guide routes, prerender outputs and sitemap entries.
- `artwork-pages.test.js`: public post/artwork page metadata, schema, image
  and caption fallback, NSFW/non-indexable noindex + generic card behavior,
  artwork sitemap/image entries, and API/route/feed/migration wiring.
- `ban-appeals.test.js`: admin-only ban handler checks, ban record ids/tokens,
  evidence URL persistence, public appeal lookup/submission validation,
  admin ban listing/lifting/appeal resolution, migration/schema backfill and
  client appeal/admin window wiring.
- `moderation.test.js`: user report API/UI, duplicate/own/missing post handling,
  admin report grouping and resolved-report history, moderate actions, schema
  migration and admin review window wiring.
- `contest-pages.test.js`: dynamic contest archive SEO pages (winners/entries,
  artist links, share previews, JSON-LD), empty/missing contest behavior,
  ContestManager page/sitemap queries, client all-entries metadata/share wiring
  and sitemap contest URLs.
- `room-invites.test.js`: dynamic room invite pages, room-kind social cards,
  noindex/404 behavior, `/invite/:room` client redirect and legacy hash entry,
  share URL generation and nginx/docs/API wiring.
- `analytics.test.js`: first-party analytics path/referrer/event normalization,
  batch aggregation, player database upserts/summary reads, client queueing,
  DNT/GPC opt-out and conversion deduplication, share/first-drawing tracking,
  admin analytics API/window wiring and migration/schema documentation.
- `admin-observability.test.js`: admin-only observability aggregation across
  load balancer, realtime, image and player status endpoints, secret/session
  redaction, degraded/partial-failure handling, service metrics, recent event
  sanitization and client/admin dashboard wiring.
- `admin-settings.test.js`: runtime setting defaults/ranges/cross-field
  validation, admin settings persistence and audit rows, capacity-bypass
  account lookup/grant/revoke with audit, settings-client fetch/last-known
  fallback/metrics, plus migration/schema/route/service/client/docs wiring.
- `trust-pages.test.js`: privacy policy, terms of use and community rules
  metadata/copy, required disclosures, prerender outputs, footer links, routes
  and sitemap entries.
- `client-assets.test.js`: self-hosted jQuery asset/build wiring, removal of
  CDN, Idea Informer and Google Ads references, third-party embed audit
  inventory and documentation/privacy policy consistency.
- `home-image-optimization.test.js`: responsive AVIF/WebP hero and feature
  image markup, generated asset existence, LCP preload matching, client/prerender
  parity and stripping the home-only preload from server-rendered pages.
- `css-font-optimization.test.js`: public/editor stylesheet bundle split,
  lazy editor CSS template/loader wiring, self-hosted Noto Sans assets/preload
  and removal of render-blocking Google Fonts requests.
- `feedback.test.js`: native public feedback validation, GitHub issue
  title/body/draft-link generation, optional API issue creation, player
  database create/list/update/soft-delete behavior, `/feedback` route,
  prerender/sitemap wiring, account API methods and docs/schema consistency.
- `security-sweep5.test.js`: TiledCanvas own-property/exception containment,
  player-server ban/revocation/vote/OAuth binding wiring, overview concurrency
  bounds and private-room entropy checks.
- `security-sweep6.test.js`: protected-region creation authority and room
  permissions, custom-brush pressure/cell caps, overview invalidation/input
  freshness, backfill-status prototype/failed handling, private-message
  session revocation and presence races, hidden-post OG metadata, analytics
  event allowlist, feedback Markdown fencing, exact profile lookup, Brightfox
  canonical UUID/image quota and overview fallback retry exhaustion.
- `security-sweep2.test.js`: reserved room-name validation and null-prototype
  realtime caches, PNG decompression-bomb rejection, Brightfox image-ending
  and write quota/rate-limit policy, internal TLS verification options, social
  card limiter behavior and CI/security wiring checks.
- `mcp-server.test.js`: read-only MCP tools, legacy `initialize` and modern
  `2026-07-28` discovery/header validation, Streamable HTTP request handling,
  CORS and JSON-RPC error behavior, public data mapping/privacy filters, room
  caching, player-server `/mcp` wiring and Docker image FAQ asset copy.

These unit tests complement, rather than replace, the local verification steps
in `AGENTS.md` (`docker compose config`, client builds, and targeted runtime/API
smoke tests).

## CI and browser smoke

`.github/workflows/ci.yml` runs the unit suite, builds the client, serves the
built files with the repository nginx config, and runs a dependency-free
Chrome/Chromium smoke test across the public SEO routes at desktop and mobile
widths.

You can run the browser smoke locally after serving `src/client/dist` on
`http://localhost:4300`:

```sh
node tests/browser-smoke.mjs
```

Environment variables:

- `ANONDRAW_BASE_URL` overrides the target URL (default `http://127.0.0.1:4300`).
- `ANONDRAW_SMOKE_FULL=1` also checks `/search` and `/collab#main` (requires the
  full local stack).
- `CHROME_BIN` overrides Chrome/Chromium auto-detection.
