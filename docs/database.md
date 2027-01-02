# Database schema and audit notes

Anondraw uses MySQL with one database (`anondraw` in the default config). Most
tables use InnoDB and the server default collation. There are no SQL foreign
keys in the existing production schema; relationships are enforced by service
code and, where added by this audit, by natural primary/unique keys.

## Schema sources

| Source | Used for |
| --- | --- |
| `data/start/database.sql` | Main fresh-database initialization (accounts, social, feed, favorites, regions, messages, moderation, contest automation and seeded historical contest winners) |
| `data/start/schema_migrations.sql` | Creates `schema_migrations` and seeds every current migration filename plus normalized-LF SHA-256 checksum, because fresh databases already have the final schema |
| `data/start/siteplugins.sql` | Brightfox `plugins`, `versions` and `plugin_upvotes` tables in the same database |
| `data/migrations/*.sql` | Incremental changes for existing databases, applied in filename order by `src/server/playerServer/scripts/runMigrations.js`. The current set covers favorite visibility, region creation/modification metadata and history, feed features, contest automation and linked members, schema constraints, friend requests, user roles and premium custom emotes, plugin-store metadata, custom images and upvotes for mods/modpacks, persisted room chat history, shared private-message socket presence, Discord activity notifier state and message metadata, Discord account links, server-side `capacityBypass` account flag, privacy-friendly analytics aggregates, public feedback posts, post search/report moderation fields, ban evidence/appeals, the Discord profile badge opt-in flag, Discord event announcement state, admin settings/audit, persistent realtime server leases, shared player-server sessions with remember-me tokens and session-management metadata, and removal of the obsolete Brightfox `versions.source` column |
| `schema_migrations` table | Runner tracking table: `filename` PK, SHA-256 `checksum` of the normalized-LF migration SQL, and `applied_at` timestamp |

Docker's MySQL entrypoint runs `data/start/*.sql` only when initializing an
empty data directory. It does **not** run `data/migrations/`. The Brightfox
submodule also contains a historical `database/siteplugins.sql`; the active
fresh initialization copy is the one under this repository's `data/start/`.

## Table reference

### Accounts, sessions and moderation

| Table | Key columns | Purpose / notes |
| --- | --- | --- |
| `users` | `id` PK; `email` unique; `uuid` BINARY(16) | `pass` (`VARCHAR(255)`) stores a salted `scrypt` hash; legacy SHA-256 hex rows (historical single SHA-256 hashes and the older double-hash client-digest form) are accepted for existing accounts, and are upgraded to scrypt when the raw password is supplied on login. `uuid` is filled by the `before_insert_anondrawusers` trigger using `UUID_TO_BIN(uuid())`. Profile fields and last-online timestamps are updated in place. `role` is a persisted role string (`user` default, `admin`); the migration maps the historical hardcoded admin IDs `1`, `27`, `2659` to `admin`. `capacityBypass` (`TINYINT(1) NOT NULL DEFAULT 0`) is a server-only capacity entitlement: `20270101_capacity_bypass.sql` adds the column and seeds id `1`; accounts with `capacityBypass = 1` bypass room capacity limits in the load balancer and real-time server. Premium accounts (`premium.level > 0`) bypass only the 25-user soft cap up to the 40-user hard cap. |
| `premium` | index on `userid` | Premium/member levels; `level` is read by the player server and real-time server to gate premium features. Custom emote uploads require a premium row server-side. |
| `admin_settings` | PK `setting_key` | Runtime-editable allowlisted settings keyed by dotted setting name (for example `room.softCap`, `room.hardCap`, `overload.lagThresholdMs`, `retry.serverBusyMs`). Missing rows use validated defaults from `src/common/runtimeSettings.js`; `updated_at`/`updated_by` record the last writer. Services load these via the internal `/getsettings` feed without restarts. |
| `admin_audit_log` | `id` PK; `created_at`, `actor_id`, `action` indexes | Append-only audit trail for privileged admin actions: actor id, action (`setting.update`, `capacity_bypass.grant`/`revoke`), target type/id, old/new values and reason. Written in the same transaction as the settings or `users.capacityBypass` change and exposed newest-first through `/adminaudit`. |
| `user_sessions` | PK `key_hash`; unique `session_id`; `user_id`, `email`, `expires_at`, `remember_token_hash`, `remember_expires_at` indexes | Shared player-server login sessions. `key_hash` is the SHA-256 hash of the opaque `uKey`; raw session keys are never stored in MySQL or logged. `session_id` is an opaque per-device identifier exposed only to that account's session-management list. Stores owning `user_id`, account `email`, creation/last-seen timestamps, `user_agent`/IP metadata, sliding `expires_at` (default 30 minutes of inactivity), and optional remember-me data (`remember_me`, `remember_token_hash` SHA-256 of the opaque 30-day remember token, sliding `remember_expires_at`, `last_remember_at`). Each successful remember restore atomically rotates `key_hash` and `remember_token_hash`; remembered rows survive short-session expiry and are cleaned only after both timestamps expire. Revoking/deleting a row invalidates both its `uKey` and remember token. Every player-server instance validates, refreshes, logs out, lists/revokes sessions and enforces per-email `maxSessions` through this table. Populated from `20270101_user_sessions.sql` and `20270101_user_sessions_remember.sql`. |
| `user_sessions_meta` | PK `meta_key` | One-time session-store migration markers. The `legacy_sessions_file_imported` row records that active entries from a legacy `.sessions.json` file were imported into `user_sessions` once per database so logged-out sessions are not re-imported on restart. |
| `realtime_servers` | PK `server_id`; unique `url`; `lease_expires_at` index | Persistent load-balancer registry and room-ownership leases. Stores lease token/epoch/expiry, heartbeat/registration times, JSON room-count and drawing-activity maps, computed load, overload state and draining flag. Populated from `20270101_realtime_registry.sql`; the load balancer reloads unexpired rows on startup and removes expired leases. |
| `user_emotes` | PK `userid`; unique `name`; `(status, name)`, `reviewed_by` indexes | One custom emote per premium account: unique token name, PNG/GIF image id, media type, file size, dimensions, frame count, loop count, animation duration, review status (`pending`/`approved`/`rejected`), rejection reason and reviewer metadata. Editing replaces the row and resets it to `pending`; approved rows are only exposed publicly while the owner still has premium. Built-in emote names are reserved and enforced in server validation. |
| `reputations` | `id` PK; indexes on `(to_id, from_id)` and `(from_id, to_id)` | Reputation rows; absence of a unique key is intentional because configured moderators may give multiple reputation entries. `weight` sums into profile reputation (normally 1, or 1–5 for a Premium upvote); `source` distinguishes normal/premium/referral/bounty. The player server serializes reputation gifts by locking both user rows in a transaction so normal accounts cannot race duplicate gifts. |
| `friendlist` | PK `(from_id, to_id)` | Symmetric friendships are stored as two directed rows. The player server inserts/removes both directions. The PK plus reverse index `(to_id, from_id)` replaces unbounded duplicate rows. Existing friendship rows remain accepted friends when friend requests are introduced. |
| `friend_requests` | PK `(from_id, to_id)`; `(to_id, created)` index | Directed pending friend requests with a creation timestamp. Sending creates a request; accepting creates both `friendlist` rows and removes both request directions in one transaction; declining/canceling deletes the directed request; crossing requests auto-accept. Unfriending removes the friendship and any pending request between the two users. |
| `messages` | PK `id`; `(fromId, toId, send, id)` and `(toId, fromId, send, id)` indexes; `send` index | Private messages. `isRead` is `BIT NOT NULL DEFAULT 0`; `id` is now the real primary key instead of a non-unique index. Conversation history is paged in 20-message windows with a `(send, id)` tuple cursor. Each player-server instance polls `id > cursor` rows from this table to deliver live new-message events to its local private-message sockets, so notifications reach recipients across instances without a separate queue table. |
| `message_presence` | PK `connection_id`; `user_id`, `instance_id`, `last_seen_at` indexes | Shared private-message socket presence. One row per authenticated listening socket with `user_id`, opaque player-server `instance_id`, `connected_at` and heartbeat `last_seen_at`. Instances register on `listen`, delete on logout/replacement/disconnect, heartbeat their rows every 20 seconds and clean rows older than 60 seconds. `/getmessagelist` uses rows newer than the 60-second TTL to mark conversation partners `online` across player-server instances. Populated from `20270101_message_presence.sql`. |
| `room_chat_messages` | PK `id`; `(room, created, id)` and `created` indexes | Persisted room chat/emote broadcasts for lazy backscroll history: room, type (`chat`/`emote`), sender display name, message text, optional account id and socket id, and `created` as epoch milliseconds. Written by the player server on behalf of the real-time server; paged history reads return up to 100 chronological messages before an optional `id` cursor and survive real-time restarts. |
| `discord_activity_state` | PK `id` (singleton row `id = 1`) | Persisted state for the optional Discord activity announcement notifier: whether public drawing activity is currently active, whether an announcement is pending, `last_announced_at` as epoch milliseconds, and the active Discord `message_id`/`message_content` so room and player-count updates can edit the same announcement in place. It lets restarts keep cooldown/hysteresis state and avoid duplicate announcements. |
| `discord_account_links` | PK `id`; unique `userid`; unique `discord_user_id` | Optional OAuth account links between an AnonDraw account and a Discord user. Stores the Discord user id, public username/avatar hash, the opt-in `show_profile_badge` flag (default 0, controls the public profile badge and public Discord profile status) and link timestamps; OAuth access tokens are not persisted. Deleting an account link removes the row. |
| `discord_event_state` | PK `state_key` | Persistent state for optional Discord contest/voting/results announcements and the weekly digest (`contest:<contestId>:<phase>` markers and `weekly_digest:last` timestamp), preventing duplicate webhook posts across restarts. |
| `forgotkeys` | `code` unique | Password-reset codes with `active` flag and creation time. `code` is `VARCHAR(128)` and stores a `sha256:` hash of the emailed token; legacy 16-character plaintext codes are still accepted until they expire (1 hour TTL). A successful reset deactivates every active reset code for that email. |
| `ipbans` | `id` PK; unique `appeal_token`; index on `(ip, enddate)`; `banned_by` index | IP ban records used by `/isbanned` and `/kickban`. Multiple ban records per IP are allowed. Stores `id`, target context (`target_name`, `target_userid`, `room`), Imgur `evidence` URL, opaque `appeal_token` (backfilled for historical rows by `20270101_ban_evidence_appeals.sql`) and lift metadata (`lifted_at`, `lifted_by`). Active checks require `enddate > now` and `lifted_at IS NULL`. |
| `accountbans` | `id` PK; unique `appeal_token`; index on `(userid, enddate)` | Account ban records with the same evidence/appeal/lift fields as `ipbans`; active ban check compares `enddate > now` and `lifted_at IS NULL`. |
| `ban_appeals` | `id` PK; unique `(ban_type, ban_id)`; `(status, created)` index | One appeal row per ban: `ban_type` (`account`/`ip`), `ban_id`, user `message`, `status` (`open`/`accepted`/`rejected`), creation/resolution timestamps, resolving admin id and resolution note. Admin `/adminlistbans` joins this table to show appeals beside all historical bans. |

Ban reasons, moderator ids and start/end dates were already stored in the two
ban tables before the evidence migration, so historical reasons remain visible.
Historical evidence images were uploaded to Imgur but their URLs were never
persisted in MySQL; the server log statement that was supposed to record them
printed only `BAN ` (a JavaScript operator-precedence bug) from 2017 until it
was fixed on 2026-12-28, and no bans were created after 2023-08-06, so existing
log files contain no recoverable ban evidence URLs. New bans store the URL in
`evidence` and admins can attach or replace evidence manually from the bans
window. All historical ban rows receive an `appeal_token` in
`20270101_ban_evidence_appeals.sql`.
| `usermods` | `title` unique | Legacy mod/plugin metadata table. It is not on the active feed/account path; the current `/getallmods` query has a legacy `SELECT * mods` typo and is not relied on by the client. |

### Feed and social content

| Table | Key columns | Purpose / notes |
| --- | --- | --- |
| `imageposts` | `id` PK; indexes on `image`, `(userid, created)`, `created` | Feed posts and legacy profile/header upload rows. `posttype` separates `story` from `profile`/`header`; `deleted_at` is a soft-delete timestamp; `edited_at` marks edits. `nsfw` and `search_indexable` are moderation/search flags for public artwork pages; deleted/NSFW/non-indexable posts stay in MySQL for moderation but are excluded from search pages and sitemaps. |
| `imagepost_revisions` | `id` PK; `(postid, id)` index | Full replaced post text per edit, including editor id and archive timestamp. |
| `imagepost_likes` | PK `(postid, userid)`; `userid` index | One like per user/post and fast counts per post. |
| `imagepost_comments` | `id` PK; `(postid, created)`, `userid` and `(postid, parentid, created)` indexes | Comments and one-level reply parent links (`parentid`, nullable); soft-deleted with `deleted_at` and edited with `edited_at`. Queries exclude deleted comments/posts for all viewers. |
| `imagepost_comment_likes` | PK `(commentid, userid)`; `userid` index | One like per user/comment with fast counts and toggle support. |
| `social_notifications` | `id` PK; `(userid, isRead, created)`, `(actorid, created)`, `postid`, `commentid` indexes | In-app social notifications for post/comment likes, comments, replies, mentions, friend requests/accepts and private messages. Rows store actor, type, optional post/comment target, a short preview and read flag; message notifications are deduplicated per unread sender. |
| `user_blocks` | PK `(blockerid, blockedid)`; `(blockedid, blockerid)` index | Directional block: hides content in feeds and prevents messaging, comments, friend requests and mentions between the two users. Blocking also removes their friendship/pending requests. |
| `user_mutes` | PK `(blockerid, blockedid)`; `(blockedid, blockerid)` index | Directional mute: hides the muted user's posts/comments from the muter's feeds without notifying the muted user. |
| `user_privacy` | `userid` PK | Per-account social privacy settings: `allow_messages` and `allow_comments` (`everyone`/`friends`/`nobody`) and `show_online`. Missing rows default to everyone/allowed. |
| `user_reports` | `id` PK; unique `(userid, targetid)`; `(resolved_at, created)` and `targetid` indexes | User reports submitted from profiles for moderator review; duplicate reports per reporter/target are rejected. |
| `imagepost_comment_revisions` | `id` PK; `(commentid, id)` index | Full replaced comment text per edit. |
| `imagepost_reports` | `id` PK; unique `(postid, userid)`; indexes `(resolved_at, created)` and `(postid)` | User reports on public feed/artwork posts. Open reports (`resolved_at IS NULL`) drive the admin review queue; reporting also sets `imageposts.search_indexable = 0` pending review. `resolved_at`/`resolved_by` are set when an admin moderates the post, and resolved reports stay in the table so the admin review UI can show previous reports when a post is reported again. |
| `analytics_daily` | PK `(stat_date, metric, dimension)`; `(metric, stat_date)` index | Privacy-friendly first-party analytics aggregates written by the player server. Stores only UTC date, metric (`pageview`, `traffic_source`, `event`), normalized path/source/event name and count; no cookies, user ids, IP addresses or raw referrer URLs. Admin dashboards join these per-day aggregates with live session connection metadata from `user_sessions` and realtime `/status` snapshots; current IPs/sessions are never copied into this table. |
| `feedback_posts` | `id` PK; `(deleted_at, created)` and `userid` indexes | Native public feedback posts: title, body, category, author, timestamps and optional linked GitHub issue number/URL. Soft-deleted with `deleted_at`; public reads exclude deleted rows. |

Feed deletion is intentionally not a cascading SQL delete. Posts, comments,
likes and revision rows are retained for moderation; normal queries filter
`deleted_at IS NULL` and never expose deleted content to ordinary users,
including the author. See migration `20261226_add_feed_features.sql`.

### Drawing rooms and region metadata

| Table | Key columns | Purpose / notes |
| --- | --- | --- |
| `permissions` | PK `(roomid, userid)` | Room permission levels for `user_<ownerId>` rooms, keyed by the room owner's user id and the granted user id. The primary key prevents duplicate grants; see the `/setpermission` protocol audit note in `protocols.md`. |
| `clickableareas` | `id` PK; `room` and `(owner, room)` indexes | Clickable links embedded in rooms. Ownership is checked on delete. |
| `regions` | `id` PK; `room` and `(owner, maxX, minX, maxY, minY, room)` indexes | Protected region bounds, owner, `name`, `minRepAllowed`, `created`, `modified`, `modified_by`. Collision checks use the owner/room/bounds index; the current query uses overlapping inequalities. |
| `regions_permissions` | PK `(regionId, userId)` | Users allowed to edit a protected region. Duplicate grants are prevented by the primary key. |
| `region_history` | `id` PK; `(regionId, createdAt)`, `(room, createdAt)`, `(regionOwner, createdAt)` indexes | Append-only audit entries for region create/rename/min-rep/permission changes/delete. `regionId` is retained after the region row is deleted so history remains queryable by the owner and moderators. |
| `favorites` | PK `(room, owner, x, y)`; `(room, isPublic, name, x, y)` index | Saved coordinates per user/room. `isPublic` controls the public favorites listing. Duplicate coordinate rows for the same owner/room are prevented; names are mutable metadata on the coordinate. |

### Contest tables

| Table | Key columns | Purpose / notes |
| --- | --- | --- |
| `contest_themes` | `id` PK; `theme` unique; `(active, last_used_at, id)` index | Theme rotation list. `active = 1` themes are picked for new monthly contests, preferring never-used themes and then least-recently-used ones. Seeded with `medieval`; user theme proposals/voting will be a later follow-up. |
| `contests` | `id` PK; unique `(year, month)`; `finalized_at` index | One monthly contest row with theme snapshot and UTC windows: entries day 1 00:00:00 through day 21 23:59:59, voting day 22 00:00:00 through day 27 23:59:59, finalization from day 28 00:00:00. The player server creates the current month lazily/on its timer and finalizes expired contests. |
| `contest_results` | `id` PK; unique `(contestId, teamId)`; `(contestId, rank)` index | Full ranked results snapshot for finalized contests (`rank`, `score`, `voteCount`). Historical `votes` rows remain untouched; subsequent vote edits do not rewrite the snapshot. |
| `teams` | `id` PK; `image`, `(submittime, image)` indexes | Contest entries. Multiple entries per account are allowed. Existing rows are linked to archived monthly contests by submission timestamps. |
| `members` | `teamid` and `userId` indexes | Team member rows. `userId` links registered Anondraw accounts (nullable for legacy entries and external guests); `name`/`social` store display name and profile URL. New entries always include the submitting owner as a linked member; owners and linked members cannot vote for that entry. |
| `votes` | unique `(userid, image)`; `userid,image` and `image` indexes | Contest votes with vote-time reputation weight. Votes are retained after contest finalization. |

The former hardcoded March/April 2018 winners and the initial `medieval` theme are seeded by `data/migrations/20261226_contest_automation.sql` and mirrored in `data/start/database.sql`. Finalization ranks entries by total vote weight descending, breaking ties by earliest submission and then team id.

### Brightfox plugin tables

These are created by `data/start/siteplugins.sql` in the same database unless
an installation uses a separate Brightfox database. If a separate database is
used, run `data/start/siteplugins.sql` there and also create the
`UUID_TO_BIN`/`BIN_TO_UUID` helper functions in that database (copies are
commented out in `siteplugins.sql`; the definitions used by the main `anondraw`
database are in `data/start/database.sql`).

| Table | Key columns | Purpose / notes |
| --- | --- | --- |
| `plugins` | `uuid` PK; indexes `name`, `useruuid`, `verified`, `creation`, `updatedatetime` | User-created plugins with verification flag and store metadata: `kind` (`mod`/`modpack`), `category`, comma-separated `tags`, JSON `dependencies` (required mods for a mod, included mods for a modpack), and optional `image` filename served from Brightfox's `routes/plugin-images/` directory. UUIDs are BINARY(16) and converted with `UUID_TO_BIN`/`BIN_TO_UUID`. |
| `plugin_upvotes` | PK `(pluginuuid, useruuid)`; `useruuid`, `created` indexes | Per-account upvotes for verified plugin-store entries. The primary key allows one upvote per account and plugin and makes toggling atomic; counts are derived with a `COUNT(*)` subquery in plugin list/detail/submission queries. |
| `versions` | unique `(pluginuuid, major, minor, patch)`; `pluginuuid`, `verified`, `creation`, `updatedatetime`, `(major, minor, patch)` indexes | Plugin versions with release notes and verification metadata. Source is stored as files under `src/server/brightfoxServer/libs/Brightfox-server/routes/versions/pluginsources`, not in MySQL. |

## Schema audit and changes in migration `20261226_schema_constraints.sql`

The audit focused on invariants already assumed by the application, duplicate
risks, ambiguous keys and query access paths. The migration is safe for the
existing queries and is mirrored in `data/start/database.sql` for fresh
databases.

### Constraints and keys

| Table | Change | Reason |
| --- | --- | --- |
| `friendlist` | PK `(from_id, to_id)` | `addFriend` intended a pair to exist once, but only checked with `SELECT` before inserting; concurrent calls could create duplicate rows. Migration keeps the earliest `friendtime` for duplicates. |
| `permissions` | PK `(roomid, userid)` | One permission level is assumed per room/user pair. Migration collapses duplicates with `MAX(level)`; `PlayerDatabase.setPermission` now updates `permissions` (typo fix) and keeps its callback bound to the database instance. |
| `regions_permissions` | PK `(regionId, userId)` | One grant per region/user; prevents duplicate permission rows and simplifies history/count queries. |
| `favorites` | PK `(room, owner, x, y)` | The UI assumes one favorite per owner/room coordinate. Migration prefers a public duplicate when collapsing rows. |
| `messages` | PK `id`; `isRead NOT NULL DEFAULT 0` | Auto-increment ids should be the primary key, not a non-unique secondary index. NULL read flags are normalized to 0. |

The migration removes rows with `NULL` in key columns for these tables because
every writer supplies non-null values and those rows cannot participate in the
new keys. It is a data-changing migration: **take a database backup before
applying it** to a production database and review duplicate rows first. The
migration is not idempotent, matching the existing migration style.

### Query indexes

- `messages`: replaced separate `fromId`/`toId` indexes with
  `(fromId, toId, send, id)` and `(toId, fromId, send, id)` for conversation
  lookup, read/unread updates and pagination. Kept the `send` index.
- `favorites`: added `(room, isPublic, name, x, y)` for public per-room
  favorite listing ordered by name/coordinates.
- `members`: added `teamid` for contest joins.
- `premium`: added `userid` for member-level lookups and left joins.

### Deliberately not changed

- **No foreign keys** were added. Existing production data may contain
  orphans, and soft-deleted feed rows/history rows intentionally keep
  references after parent rows disappear. A future migration should audit and
  backfill relationships first.
- **Migration tracking** uses the `schema_migrations` table, the runner described
  below, and checksums over normalized-LF SQL so Windows/Linux checkouts match.
- **Legacy tables** (`teams`, `members`, `votes`, `usermods`) are left intact
  for compatibility and historical data.
- **Message pagination** uses a `(send, id)` tuple cursor so messages with
  identical timestamps are paged without skips. The existing
  `(fromId, toId, send, id)` and `(toId, fromId, send, id)` indexes support the
  lookup without another schema change.
- **Image file references** (`imageposts.image`, `users.profileImage`,
  `users.headerImage`, `clickableareas.url`) have no SQL foreign keys because
  files live on the image/player-server filesystems.

## Migration runner and applying migrations

`src/server/playerServer/scripts/runMigrations.js` applies pending files from
`data/migrations/` in filename order before server code depending on the schema
is started. It uses the player-server `mysql` dependency and the normal config
loader (`src/common/config.js`), takes a MySQL advisory lock
(`anondraw_schema_migrations`), records successful files in
`schema_migrations`, and refuses checksum drift for already-applied files.

For an existing database, take a backup first, inspect pending work with a
dry-run, then apply:

```sh
cd /var/www/anondraw-next/src/server/playerServer   # production checkout path example
node -r ./.pnp.cjs ./scripts/runMigrations.js --dry-run
node -r ./.pnp.cjs ./scripts/runMigrations.js
```

For the local Compose database (rebuild `playerserver` first if the runner or
provided migrations changed; the service image copies `data/migrations/`):

```sh
docker compose run --rm playerserver \
  node -r ./.pnp.cjs ./scripts/runMigrations.js --dry-run
docker compose run --rm playerserver \
  node -r ./.pnp.cjs ./scripts/runMigrations.js
```

**Legacy untracked databases:** databases created before `schema_migrations`
existed (including production at the time the runner was introduced) already
have the historical migrations applied manually. After verifying their schema
matches the files, run the one-time baseline without executing SQL:

```sh
node -r ./.pnp.cjs ./scripts/runMigrations.js --baseline --dry-run
node -r ./.pnp.cjs ./scripts/runMigrations.js --baseline
```

`--baseline` records all local migration files (or only the prefix through
`--through <filename>`) and refuses to run if `schema_migrations` already has
rows. Fresh local databases are already seeded by
`data/start/schema_migrations.sql`, so they do not need baselining.

Safety properties and limits:

- Filenames are applied in lexical order; a failed file stops the run, is not
  recorded, and later files are not attempted. The advisory lock is released.
- MySQL DDL implicitly commits and cannot be rolled back as one transaction.
  A file that fails partway may have applied earlier statements; inspect the
  schema or restore the pre-migration backup before retrying rather than
  blindly rerunning a non-idempotent file.
- Editing an already-applied migration changes its normalized-LF SHA-256
  checksum and makes the runner fail before applying anything else. Add a new
  migration instead (or repair `schema_migrations` manually if an applied file
  was accidentally changed).
- Migrations are plain MySQL statement files without `DELIMITER` directives;
  the runner uses `multipleStatements: true`.
- Historical migrations are not all idempotent. Do not run them on a fresh
  database that already has the final schema from `data/start/*.sql`.

For schema changes, add a new dated migration for existing installations, mirror
the final schema in `data/start/*.sql`, and add the new filename plus
normalized-LF SHA-256 checksum to `data/start/schema_migrations.sql`;
`tests/migrations.test.js` verifies the seed matches `data/migrations/`.

If a manual SQL fallback is ever required, use the MySQL client only after a
backup and record the file in `schema_migrations` yourself, for example for the
local Docker database:

```sh
docker compose exec -T database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" anondraw' \
  < data/migrations/20261226_schema_constraints.sql
```

Verify migration results with `SHOW CREATE TABLE` for affected tables (for
example `friendlist`, `friend_requests`, `permissions`,
`regions_permissions`, `favorites`, `messages`).

### Protected-region historical dates

Existing protected regions created before the creation-date migration have no
stored creation timestamp and stay `NULL` (`Created: Unknown` in the UI). The
2027-01-01 production backfill used retained player-server logs as follows:

1. Extract marker lines from retained `.forever` logs: `/createprotectedregion`
   request URLs, `[PROTECTED REGION ADDED] <owner> <from> <to>` responses and
   `[REGIONS] Adding protected region` lines. Request URLs contain session
   `uKey` values, so keep the extracted raw lines in a private temporary file
   and never copy those values into docs, commits or reports.
2. In each log, pair each `[PROTECTED REGION ADDED]` line with the unique
   nearest preceding `/createprotectedregion` line in the same log file that
   has the same coordinates (within 300 seconds). The request query supplies
   `room`; the added line supplies the numeric `owner` id. Realtime
   `[REGIONS]` lines have no room or owner id and were not used for matching.
3. Normalize coordinates to `minX`/`minY`/`maxX`/`maxY` and group events by
   `(owner, room, minX, minY, maxX, maxY)`. Match only current `regions` rows
   with the exact same key. Backfill rows that have exactly one current row and
   exactly one distinct event timestamp.
4. Leave rows with no matching log event or multiple distinct matching
   timestamps (for example deleted/recreated regions) `NULL`. Only `created` is
   backfilled; `modified`/`modified_by` are left unchanged.
5. Back up the `regions` table first, generate a transactional SQL plan with all
   owner/room/bounds/id predicates plus `created IS NULL`, review the counts,
   then apply it.

Production result: 3,871 paired log events, 1,889 existing rows backfilled,
and 774 rows left `NULL` (1 ambiguous, 773 unmatched) out of 2,663 total. The
pre-change table dump and matched-plan/report artifacts are retained in private
production backup storage only.
