# Anondraw architecture and data documentation

This directory documents how the services fit together, which HTTP and socket
messages pass between them, and how the MySQL schema is organized.

- [Protocols between services and clients](protocols.md)
- [Database schema and audit notes](database.md)

## Service topology

Anondraw is split into several small Node.js services. They run behind a
client/browser bundle and share one MySQL database. Images and saved drawing
tiles live on the image server's filesystem instead of in MySQL.

| Service | Compose service | Source | Default local address | Responsibility |
| --- | --- | --- | --- | --- |
| Client | `client-nginx-only` | `src/client` | `http://localhost:4300` | Browser UI, canvas, Socket.IO client, account/feed views |
| Player/account server | `playerserver` | `src/server/playerServer` | `https://localhost:4552` (API), `https://localhost:2552` (private-message Socket.IO) | Accounts, sessions, profiles, feed, friends, regions metadata, favorites, clickable areas, private messages, optional Discord activity announcements, public read-only `/mcp` endpoint |
| Real-time server | `realtime` | `src/server/realTime` | `https://localhost:2556` | Collaborative drawing rooms, live chat, Socket.IO protocol, room authorization |
| Image server | `imageserver` | `src/server/imageServer` | `https://localhost:5552` | PNG tiles/chunks, saved drawings, room layers, random drawing lookups |
| Load balancer | `loadbalancer` | `src/server/loadBalancer` | `https://localhost:3552` | Tracks real-time servers/rooms and routes clients to a server |
| Brightfox plugin server | `brightfox` | `src/server/brightfoxServer` | `https://localhost:6552` | Plugin and plugin-version registry backed by MySQL |
| Simple broadcast service | `simplerealtimebroadcast` | `src/server/simpleBroadcast` | `ws://localhost:7552` (plain WebSocket, mapped to container port 8080) | Small reusable real-time broadcast service (separate submodule) |
| MySQL | `database` | `data/start/*.sql`, `data/migrations/` | Not published on a host port by default; use Adminer at `http://localhost:4400` (server `database`) or `docker compose exec database mysql ...` | Shared relational database |

In production, the public hostnames in `src/common/configs/config.json` (or an
environment-specific `<env>.config.json`) are used instead of localhost. See
[README.md](../README.md) for Docker/manual setup, certificate trust and
client/server rebuild rules.

## Local development and verification

There is no automated test suite in this repository. Run
`docker compose config` to validate the local Compose files and
`docker compose run --rm clientbuilder` to verify client builds. For runtime
smoke tests, use a separate Compose project name and non-default host ports so
the shared default-port stack is not disturbed. [AGENTS.md](../AGENTS.md)
records contributor and coding-agent verification steps and local development
lessons learned.

### Data ownership

- **MySQL** is owned by all services for different tables. The player server is
  the main writer for account, social, feed and region metadata, shared login
  sessions (`user_sessions`, storing SHA-256 hashes of session keys with
  sliding expiry) and admin settings/audit rows. Brightfox owns the `plugins`
  and `versions` tables. The real-time and image servers do not read MySQL
  directly; they talk to the player server and image server.
- **Image server filesystem** owns binary drawing data:
  - `images/<room>/<x>_<y>.png` for the historical layer (layer 0)
  - `images/<room>/layer_<id>/<x>_<y>.png` for additional layers
  - `images/<room>/layer_<id>/layers.json` for layer metadata
  - `overview-backfill-status/worker-<i>-of-<n>.json` next to the images directory (normally `/home/anondraw/overview-backfill-status/`) for progress files written by the background overview backfill worker and aggregated by the public image-server `/overview-backfill-status` endpoint
  - `images/<room>/overview_<level>/layer_<id>/<x>_<y>.png` for lazily generated 256×256 overview tiles at zoom levels 1–11 (derived from base chunks; invalidated when base chunks change)
  - `images/<id>.png` for profile/header/feed images served by the player server
- **Real-time memory** owns active room state (connected sockets, undo/redo
  stacks, in-memory drawings, game rooms). Active rooms are periodically saved
  through the image server; room chat broadcasts are written through the player
  server to MySQL (`room_chat_messages`) and paged back on demand, so chat
  history survives restarts, while the remaining in-memory room state is not
  durable. Rooms that stay empty for a grace period have pending drawings
  flushed to the image server and are then unloaded from memory so room caches
  do not accumulate indefinitely.
- **Load balancer** owns the current list of registered real-time servers,
  their per-room player counts and coarse per-room drawing activity timestamps.
  Registrations are persisted in MySQL `realtime_servers` with 60-second
  renewing leases and are reloaded after a load-balancer restart; draining or
  expired servers are skipped for new room placement.

## Trust boundaries and configuration

- All service-to-service HTTP calls use HTTPS with the certificate/key files
  in `config.permfolder`. Services serve `fullchain.pem` when present (falling
  back to `cert.pem` for local development). Internal clients verify
  certificates by default using the system roots plus `chain.pem` and the
  service's `clienthost` as the TLS server name; `config.insecure: true` is the
  local-development escape hatch that disables verification and must not be
  used in production.
- Shared secrets live in the config file:
  - `service.loadbalancer.password.join`: real-time registration, room
    ownership checks and `/closeroom`
  - `service.loadbalancer.password.status`: load-balancer `/status`
  - `service.player.password.kickban`: real-time -> player server moderation
  - `service.player.password.status`: player-server `/status`
  - `service.image.password.draw`: real-time -> image server layer/drawing writes
  - `service.realtime.imgur`: server-side Imgur upload credentials. Legacy
    `user`/`password` account login is supported, or modern
    `clientId`/`clientSecret` and/or `accessToken`/`refreshToken` fields can be
    supplied instead.
  - `discord.activity.webhookUrl`: optional outbound Discord webhook credential
    for public activity announcements. Keep it only in non-default,
    gitignored config; the tracked example leaves it empty and disables the
    feature. The player server posts to it without logging the URL (see
    [protocols.md](protocols.md)).
  - `discord.artwork.webhookUrl`: optional outbound Discord webhook credential
    for new public artwork/post announcements. Disabled by default and never
    logged.
  - `discord.events.webhookUrl`: optional outbound Discord webhook credential
    for contest phase/voting/results announcements and the weekly community
    digest. Disabled by default and never logged.
  - `discord.bot.publicKey`: Discord application public key used to verify
    `/discord/interactions` requests.
  - `discord.oauth.clientSecret`: optional Discord OAuth client secret for
    account linking and Linked Roles. Keep it only in non-default, gitignored
    config; the tracked example disables linking and leaves credentials empty.
    `discord.oauth.linkedRolesVerificationUrl` defaults to
    `https://www.anondraw.com/discord/linked-roles` and must match the
    application's Discord Linked Roles Verification URL.
  - `discord.admin.botToken`: optional Discord bot token used for outbound
    admin alert DMs and optional slash-command synchronization (or
    `ANONDRAW_DISCORD_ADMIN_BOT_TOKEN`). Keep it only in non-default, gitignored
    config; never log it. Recipient ids live in `discord.admin.userIds` (or
    comma-separated `ANONDRAW_DISCORD_ADMIN_USER_IDS`) and are not secrets.
  - `feedback.github.token`: optional GitHub API token used by the player
    server to create a public GitHub issue for each new `/feedback` post
    (`feedback.github.repo` defaults to `Squarific/Anondraw`). The tracked
    example leaves it empty; when empty the browser only offers a prefilled
    GitHub issue link. Keep the token only in non-default, gitignored config
    (or `ANONDRAW_FEEDBACK_GITHUB_TOKEN`) and never log it. Public feedback
    content is owned by the player server and mirrored to GitHub only when
    configured.
- These endpoints are internal control-plane APIs. They should not be exposed
  publicly without network filtering or a reverse proxy.
- The player server's exact `/mcp` path and `/mcp/server-card` discovery
  endpoint are intentionally public (proxied by the production nginx site).
  They are stateless and read-only, use no secrets, cookies or account sessions,
  and only expose public rooms, SAFE/search-indexable artwork, public profiles,
  contests, guides, FAQ content and MCP server metadata. The static client also
  publishes public `/llms.txt` discovery files, Markdown twins and
  `/.well-known/ai-catalog.json`. These endpoints never expose emails, tokens,
  private rooms, private messages, moderation data or NSFW content.
  See [protocols.md](protocols.md#public-read-only-mcp-endpoint).
- `config.js` searches upward from `src/common` for
  `configs/<NODE_ENV>.config.json` (trimmed and lowercased; or
  `configs/config.json` when `NODE_ENV` is unset/empty). Do not ship non-default
  production passwords in a public config.

## Schema initialization vs migrations

`data/start/database.sql`, `data/start/schema_migrations.sql` and
`data/start/siteplugins.sql` are mounted into MySQL's
`/docker-entrypoint-initdb.d` directory for fresh local databases. Existing
databases use `src/server/playerServer/scripts/runMigrations.js` (`--dry-run`
first, one-time `--baseline` only for legacy untracked databases) to apply
`data/migrations/*.sql` in filename order with `schema_migrations` tracking and
checksum checks. See [database.md](database.md) for the commands, safety notes
and migration workflow.
