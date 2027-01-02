# Protocols between services and clients

This document describes the protocol boundaries that are not obvious from a
single service's source file. The exact request handlers remain the source of
truth:

- Load balancer: `src/server/loadBalancer/switch.js`,
  `src/server/loadBalancer/scripts/Servers.js`
- Real-time server: `src/server/realTime/anondraw.js`,
  `src/server/realTime/scripts/Register.js`,
  `src/server/realTime/scripts/Players.js`,
  `src/server/realTime/scripts/Background.js`,
  `src/server/realTime/scripts/Network.js`
- Player/account server: `src/server/playerServer/playerserver.js`
- Image server: `src/server/imageServer/imageserver.js`
- Brightfox: `src/server/brightfoxServer/libs/Brightfox-server/main-as-module.js`
  and `routes/`

All internal HTTP endpoints use JSON responses. Unless noted otherwise,
parameters are sent in the query string and errors are returned as
`{"error":"..."}` or `{"err":"..."}` depending on the endpoint.

## 1. Browser -> load balancer

The client obtains a real-time server URL before opening its Socket.IO
connection. Room names are validated by the load balancer, real-time server,
image server and player-server chat/SEO routes with
`/^[a-z0-9_]{1,64}$/i` and must not be reserved object-property names
(`__proto__`, `constructor`, `prototype`, `toString`, etc.). The code accepts
letters in either case; the client uses lowercase.

| Endpoint | Parameters | Response | Notes |
| --- | --- | --- | --- |
| `GET /getserver` | `room`, optional `uKey` (legacy `specificoverride`/`maxoverride` flags are ignored) | `{"server":"host:port"}` | Returns a server that has the room, or reserves the room on the least-loaded healthy server. New rooms skip servers reporting `overloaded`; existing rooms stay on their current server without disconnecting clients. Fails with coded errors if the room is full (`room_full`, HTTP 200), invalid (`invalid_room`/`missing_room`, HTTP 400), unavailable (`server_unavailable`, HTTP 503, including when every server is overloaded), account entitlement lookup failed (`entitlement_unavailable`, HTTP 503), or rate-limited (`rate_limited`, HTTP 429). |
| `GET /getgameroom` | none (legacy `maxoverride` ignored) | `{"room":"game_xxxxxx","server":"host:port"}` | Picks a public `game_` room below the 8-player matchmaking fill target on a healthy server or creates a new room name and reserves it on a healthy server. Rate-limited; returns `server_unavailable` (HTTP 503) when no healthy server is available. |
| `GET /getrooms` | none | `{"rooms":{"room":count},"activity":{"room":{"drawingSince":ms,"lastDrawingAt":ms}}}` | Aggregates room player counts and recent drawing activity; rooms beginning with `private_` are omitted. Cached for 1 second and rate-limited per IP. |
| `GET /isourroom` | `room`, `id` | `{"isours":true}` or `{"isours":false}` | Read-only room ownership lookup used by the real-time server during `changeroom`; it never reserves rooms, rebalances or closes anything, and returns `server_not_found` if no registered server owns the room. It returns `400 invalid_room` for invalid/reserved room names. |
| `GET /register` | `key=JOINKEY`, `url=host:port` | `{"success":"Registered","id":"...","leaseToken":"...","leaseEpoch":ms,"leaseTtlMs":60000,"heartbeatIntervalMs":20000}` | Internal registration persisted in `realtime_servers`; same URL re-registering resets rooms/load, keeps the id and issues a new lease token. Returns HTTP 503 `server_unavailable` if the registry store cannot be written. |
| `POST /heartbeat` | `key=JOINKEY`, JSON `{"id":"...","leaseToken":"..."}` | `{"success":"Lease refreshed","leaseExpiresAt":ms}` or `{"error":"lease_lost"}` | Refreshes the server lease and heartbeat timestamp. Real-time servers send it every ~20 seconds with jitter; lease TTL is 60 seconds and lost/expired leases fail fast. |
| `POST /drain` | `key=JOINKEY`, JSON `{"id":"...","leaseToken":"..."}` | `{"success":"Draining"}` | Marks the server draining so new room/game placement skips it while existing clients remain connected. |
| `POST /unregister` | `key=JOINKEY`, JSON `{"id":"...","leaseToken":"..."}` | `{"success":"Unregistered"}` | Removes registration and room ownership immediately after graceful shutdown room saves. |
| `POST /update` | `key=JOINKEY` plus JSON body `{"id":"...","leaseToken":"...","rooms":{"main":12},"activity":{"main":{"drawingSince":1700000000000,"lastDrawingAt":1700000060000}},"overloaded":false}` (legacy `GET /update?key=JOINKEY&id=...&leaseToken=...&rooms=<JSON>&activity=<JSON>&overloaded=true` is still accepted) | `{"success":"Player count updated"}` or `{"error":"lease_lost"}` | Requires the same join key as `/register`; unauthorized calls return `invalid_key`. Replaces the server's room map, drawing activity map, load and `overloaded` state, refreshes the lease, and persists to `realtime_servers`. Real-time servers send this every 120 seconds, after room changes, while drawing activity is changing (at most every 15 seconds) and immediately when overload activates or recovers; overlapping updates are coalesced so only the latest queued snapshot is sent. |
| `GET /status` | `pass=STATUSPASSWORD` | `{"servers":[...],"metrics":{...}}` | Operator status dump, including each server's `overloaded` flag, placement counters and entitlement cache/upstream metrics. |
| `GET /closeroom` | `room`, `code=JOINKEY` | `{"success":"..."}` | Sent by the load balancer to a real-time server to evict everyone from a room and discard its room caches. |

Notes on load-balancer behavior:

- Registrations and room ownership are lease-based and persisted in MySQL
  `realtime_servers`. A lease lasts 60 seconds; realtime refreshes it with
  `/heartbeat` every ~20 seconds (jittered) plus `/update`, and the load
  balancer reloads unexpired leases on startup so LB restarts no longer lose
  active rooms. Expired leases are removed promptly; a realtime server that
  sees `lease_lost` or expires its own lease drains/saves rooms and exits so
  the supervisor restarts it cleanly. Draining servers are skipped for new
  room/game placement, and graceful shutdown unregisters the lease.
- Server load is `sum(50 + players_in_room^2)` over its rooms. Rebalancing
  checks every 40 seconds and only moves empty rooms (reported player count 0)
  when the highest load exceeds the least load by `REBALANCE_LOAD` (400) within
  the configured margin, ignoring overloaded servers. Rooms with active clients
  stay on their current server until they drain; duplicate claims keep one
  active server and only close idle duplicates via `/closeroom`, so active rooms
  are never disconnected for handoff.
- Real-time servers report `overloaded` in `/update`; new room/game placement
  skips overloaded servers while existing rooms remain on their current server
  so active clients are not disconnected. If every server is overloaded, new
  placement returns `server_unavailable` (HTTP 503) and the client retries.
- Public errors carry a stable `code` alongside `error`. Capacity failures keep
  HTTP 200 and `"Too many users"` for backward compatibility with older clients;
  missing/invalid rooms use HTTP 400, unavailable backends use HTTP 503 with
  `Retry-After`, and per-IP rate limits use HTTP 429 with `Retry-After` and
  `retryAfterMs`. Rate limiting uses the direct connection address (not
  `X-Forwarded-For`); `/getserver` allows 30 requests/10s, `/getgameroom`
  20/10s, and `/getrooms` 60/10s per IP. Internal control endpoints
  (`/register`, `/update`, `/isourroom`, `/status`, `/closeroom`) are isolated
  from public rate limits; `/update` keeps its legacy response bodies but
  requires the join key.
- Room placement enforces a soft cap of 25 users and a hard cap of 40 users by
  default (runtime-editable through admin settings) for regular accounts
  uniformly across all room types (`main`, `member_*`,
  `user_*`, `private_*`, `game_*` and `private_game_*`), ignoring
  client-supplied `maxoverride`/`specificoverride` and other capacity flags.
  When a room is at or above 25 users and the request includes a `uKey`, the
  load balancer checks the account through the player server's
  `/getmemberlevel` endpoint using a short-TTL, bounded in-memory cache. Premium
  accounts (`premium.level > 0`) may place up to the 40-user hard cap; accounts
  with `users.capacityBypass = 1` bypass capacity limits entirely. Expired or
  missing sessions are treated as regular accounts. If the player server cannot
  be reached, `/getserver` returns HTTP 503 `entitlement_unavailable` with
  `Retry-After` and `retryAfterMs`, which clients retry like a transient error
  rather than advancing numbered rooms. These rules only change capacity, not
  room permissions, region gates or bans. `/getgameroom` is public matchmaking:
  it keeps games small with an 8-player fill target and creates a new game room
  instead of returning `room_full`; explicit `game_*`/`private_game_*` joins
  still use the same 25/40/unlimited rules above. `/status` reports placement counters
  (`requests`, `belowSoftAllowed`, `entitlementChecks`, `premiumAllowed`,
  `capacityBypassAllowed`, `roomFullRejected`, `entitlementUnavailable`),
  entitlement-cache counters (`requests`, `guestRequests`, `cacheHits`,
  `cacheMisses`, `coalesced`, `upstreamRequests`, `upstreamSuccesses`,
  `upstreamErrors`, `invalidSessions`, `queueFullErrors`, `cacheEntries`,
  `pendingEntries`), `handoff` counters (rebalance checks/triggers, active-room
  skips/keeps, empty-room retargets and close-room requests/successes/errors)
  and up to 50 recent `recentEvents`. `/getrooms` responses are cached for
  one second (`Cache-Control: public, max-age=1`) and invalidated by
  `/register` and successful `/update` calls.
- The client retries transient room-load errors on the same room using
  jittered exponential backoff (1s base, 30s cap, honoring `retryAfterMs` /
  `Retry-After`). Capacity errors keep advancing through `room1`, `room2`, and
  so on without a fixed room-number cap, using short jittered delays capped at
  about 2 seconds; non-retryable invalid-room errors stop instead of looping.
  `Network.js` no longer sends the deprecated override query flags.
- The client treats `server` as an HTTPS origin. The load balancer must return
  the registered `host:port`, not a mutated `http://` URL (the server now keeps
  the registered URL unchanged when sending `/closeroom`).

- Real-time registration is fail-fast: if `/register` fails or is rejected, the
  server crashes intentionally so a process supervisor can restart it cleanly.
  The load balancer owns room assignment; keeping an unregistered server alive
  could split clients for the same room across different servers after the
  load balancer expires its entry.
- Deploy the load balancer with POST `/update` support before updating
  real-time servers; the load balancer accepts both POST JSON and legacy GET
  during rolling deployments.
- `src/server/loadBalancer/SwitchApi.md` is the short operator-facing reference
  for this API.

## 2. Real-time server -> load balancer

The real-time server keeps a persistent registration and makes these calls:

| Call | Request | Purpose |
| --- | --- | --- |
| Register | `GET /register?key=<join>&url=<host:port>` | Obtains the server id and starts periodic room-count updates. |
| Ownership check | `GET /isourroom?room=<room>&id=<serverId>` | Performed inside `changeroom` before accepting a socket into a room. If the load balancer reports no server, the real-time server re-registers. |
| Player counts, activity and overload state | `POST /update?key=<join>` with JSON `{id, rooms, activity, overloaded}` (legacy `GET /update?key=<join>&id=...&rooms=<JSON>&activity=<JSON>&overloaded=true` remains accepted) | Reports every non-empty room, its connected socket count, coarse per-room drawing session timestamps (`drawingSince`, `lastDrawingAt`) and whether load shedding is active. Overlapping updates are coalesced while a request is in flight. |
| Close room | Inbound `GET /closeroom?room=<room>&code=<join>` from the load balancer | Disconnects room sockets and clears protected-region/clickable-area/game-room caches. The load balancer only issues this for idle duplicate claims (active rooms are never moved/rebalanced); missing rooms are a safe no-op. |

The real-time HTTPS server also exposes an internal operator endpoint
`GET /status?pass=<load-balancer status password>` on its Socket.IO port. It
returns runtime metrics under `metrics`: active sockets/rooms, connection and
disconnection totals, outdated-client counts, accepted path points, `ppb`
batch/flush/pending statistics, idle room cleanup counts, protected-region load
counters (`roomProtection`: `loads`, `successes`, `failures`, `retries`,
`pendingRetries`), entitlement lookup counters (`checks`, `successes`,
`failures`, `invalidSessions`, `stale`, `waits`, `capacityBypassGrants`,
`capacityBypassJoinAllows`, `capacityBypassCurrent`), load-shedding state,
event-loop lag, and heap/RSS memory. Do not expose this endpoint publicly
without network filtering.

### Adaptive overload protection

The real-time server protects its event loop and memory without restarting
(thresholds/limits are runtime-editable through admin settings; defaults below):
- Enter load-shedding mode when two consecutive 1-second event-loop lag samples
  are at least 150 ms, or when process RSS exceeds 1024 MB.
- While overloaded, new room joins are accepted only while the room has fewer
  than 15 connected users (down from 40). Existing clients remain connected.
- Overload state stays active for a 30-second cooldown after the last trigger
  and is extended while pressure continues.
- Rejected joins receive a structured `server_unavailable` error with
  `retryAfterMs: 5000`, which the client already handles with jittered retry
  and a user-visible warning. Normal full rooms still return `Too many users`
  so clients can try the next numbered room.
- Overload activation and recovery push an immediate `/update` with the new
  `overloaded` flag; the tick monitor also checks cooldown expiry so recovery
  is reported even during quiet periods. The load balancer skips overloaded
  servers for new room/game placement while existing clients stay connected.

## 3. Real-time server -> player/account server

The real-time server calls the player server's HTTPS port with the helper
`Players.request(method, query, callback)`:

```
GET /<method>?<querystring.stringify(query)>
```

The `uKey` values are opaque short-lived session keys issued by the player
server's `/login`, `/register` or `/reset` endpoints. Active logins are stored
in the shared MySQL `user_sessions` table as SHA-256 `key_hash` values (raw
keys are never persisted to MySQL or logged) with a sliding 30-minute expiry.
When `rememberMe` is requested, the login response also includes an opaque
`rememberToken` (stored only as SHA-256 `remember_token_hash`) with a sliding
30-day `rememberExpiresAt`; the client stores it in localStorage and exchanges
it at `POST /remember` for a fresh `uKey` after the short session expires.
Each successful restore rotates both `uKey` and `rememberToken`; the previous
remember token is rejected and the new token is returned to the client.
Sessions also store an opaque `session_id`, user agent and IP for the
account's session-management window. Every player-server instance validates
requests, logs out, lists/revokes sessions, and enforces the `maxSessions`
limit through this table, so multiple instances accept and invalidate the same
sessions and active logins survive player-server restarts. On first start
against an existing database, active entries from a legacy `.sessions.json`
file (mode `0600`, ignored by git) are imported once via the
`user_sessions_meta` `legacy_sessions_file_imported` marker and the file is
left untouched; if the shared store is temporarily unavailable, session
operations fall back to in-memory/file sessions.

### Moderation

| Method | Parameters | Response / effect |
| --- | --- | --- |
| `/kickban` | `kickbancode`, `by` (admin `uKey`), plus `target` (target `uKey`) or `ip`; `minutes`, `reason`, optional `room`, `targetname`, and for IP bans `targetuserid` | Requires `by` to resolve to `users.role = 'admin'`. Creates an `accountbans` or `ipbans` row with a generated `appeal_token` and returns `{success, bans:[{banType, banId, appealToken}]}`; account bans also log the target out. The real-time server then disconnects the target sockets. |
| `/isbanned` | `ip`; internal callers also pass `kickbancode` | Public calls return `{error, banned}` only. When called with the shared `kickbancode`, `info` contains `banId`, `enddate`, `reason` and `appealToken` for active, unlifted bans so the real-time server can show ban details on join. Rate-limited per IP. |
| `/setbanevidence` | `uKey` (admin), `bantype` (`account`/`ip`), `banid`, `evidence` (http(s) URL) | Admin-only update of the evidence URL on a ban record. Called by the client after the ban screenshot is uploaded to the Imgur ban album, or manually from the admin bans window. |
| `/appealinfo` | `token` (appeal token from a ban message) | Public token lookup returning `{error, ban}` with ban type, id, dates, reason, active/lifted state and any existing appeal. Does not expose moderator or IP details. |
| `/appealban` | `token`, `message` | Public submission of one appeal for an active, unlifted ban. Rejects missing messages, expired/lifted bans and duplicate appeals. |
| `/adminlistbans` | `uKey` (admin), optional `page` (>=1), `limit` (1-100, default 50), `filter` (`all`/`active`/`lifted`/`appeals`/`open_appeals`) | Admin-only paged list of account and IP bans across history, including moderator names, reasons, evidence URLs, room, lift metadata and linked appeal data. Returns `{error, bans, page, hasMore, openAppeals}`. |
| `/adminresolveappeal` | `uKey` (admin), `appealid`, `action` (`lift`/`reject`), optional `resolution` | Admin-only appeal resolution. `lift` lifts the associated ban and marks the open appeal accepted; `reject` marks the appeal rejected without changing the ban. |
| `/adminliftban` | `uKey` (admin), `bantype`, `banid`, optional `reason` | Admin-only manual lift of an unlifted ban; resolves any open appeal on that ban as accepted. |

The client upload of a ban screenshot still uses the Socket.IO `uploadimage`
event with album `ban`; the returned Imgur URL is then saved on each ban row
created by the request through `/setbanevidence`. Ban messages include an
`/appeal?token=...` link for active bans; existing bans received tokens in
`20270101_ban_evidence_appeals.sql`.

### Reputation and names

| Method | Parameters | Response / effect |
| --- | --- | --- |
| `/getreputation` | `userid` or `uKey` | `{rep: <sum of reputations.weight>}`. |
| `/givereputation` | `uKey` (giver), and `userid` or `uKeyTo` (receiver) | Applies the reputation rules in `PlayerDatabase.giveReputation` and may insert referral reputation. |
| `/setname` | `uKey`, `name` | Updates `users.last_username` and `last_online`. The real-time server then broadcasts the name change. |
| `/getmemberlevel` | `uKey` | Validates the session and returns `{memberlevel, premium, capacityBypass, userid, role, last_username}`. Used by the real-time server for auth/premium/capacity state and by the load balancer for placement entitlements. Missing/expired sessions return `{error: "User not logged in!"}`; database failures return an error object. |

### Room permissions and clickable areas

| Method | Parameters | Response / effect |
| --- | --- | --- |
| `/getpermission` | `roomid` (owner user id), `uKey` | Returns `{err, level}` for the logged-in user in that owner's `user_*` room. |
| `/setpermission` | `roomid` (owner user id), `userid` (target user id), `uKey` (owner), `level` 0–7 | Owner-only permission upsert; validates target user and bitmask level. |
| `/getpermissionlist` | `roomid` | Returns permission rows joined with user names. |
| `/getclickableareas` | `room` | `{error, areas}` from `clickableareas`. |
| `/createclickablearea` | `uKey`, `room`, `x`, `y`, `width`, `height`, `url` | Enforces room-name validation, the free-account area limit and a per-account change limit; only bounded canvas coordinates (`x,y`) or `http(s)` URLs are accepted, and inserts a row. |
| `/deleteClickableArea` | `uKey`, `room`, `areaId` | Deletes only an area owned by the logged-in user. |

### Room chat history

Room chat history is persisted in MySQL table `room_chat_messages`. The
real-time server writes broadcast chat/emote entries asynchronously and reads
history pages on demand when a client scrolls back. These internal endpoints
use the shared `kickbancode` (`service.player.password.kickban`) query secret.

| Method | Parameters | Response / effect |
| --- | --- | --- |
| `/savechatmessage` | `kickbancode`, `room`, `type` (`chat` or `emote`), `user`, `message`, optional `userid`, `id` (socket id), `timestamp` (ms epoch) | Validates the room/user/message fields and inserts a `room_chat_messages` row. Returns `{error:null}` on success. |
| `/getroomchathistory` | `kickbancode`, `room`, optional `before` (oldest loaded `historyId` to page before), optional `limit` (1-100, default 100) | Returns `{error, messages:[{historyId,type,user,message,userid?,id?,timestamp}], hasMore}` in chronological order (oldest first). |

### Protected regions

These endpoints are used by real-time room authorization and region editing.
Region history authorization is checked against the region owner or a
moderator (reputation >= 100, or configured moderator ids).

| Method | Parameters | Response / effect |
| --- | --- | --- |
| `/getProtectedRegionsAndPermissions` | `room` | `{regions:[...], permissions:[...]}` used to build the real-time protected-region index. Transient failures leave the previous index intact, retry with backoff for region edits, and make room joins return a retryable error instead of crashing or joining without region checks. |
| `/createprotectedregion` | `uKey`, `room`, `from=x,y`, `to=x,y` | Authoritatively validates the room name, integer coordinates/bounds, rate limit, `user_` room owner/drawing permission, non-premium reputation >= 30 and `2*x^2 + 500*x - 6666` size limit (`x = min(rep, 150)`, premium removes reputation/size limits), plus overlap/ownership/count limits, then inserts a `regions` row plus a `region_history` `created` entry. |
| `/resetprotectedregions` | `uKey`, `room` | Deletes all of the user's regions in that room and records `deleted` history entries. |
| `/removeprotectedregion` | `uKey`, `room`, `regionId`, optional `overrideOwner=true` | Deletes a region and its permission rows; owner can delete own regions, moderators can override. |
| `/setnameofprotectedregion` | `uKey`, `room`, `name`, `regionId` | Renames an owned region (`name` must be a string of at most 255 characters) and appends a `renamed` history entry. |
| `/adduserstomyprotectedregion` | `uKey`, `room`, `regionId`, `userIdArr` | Adds missing `regions_permissions` rows and records `permission_added` entries. |
| `/removeUsersFromMyProtectedRegion` | `uKey`, `room`, `regionId`, `userIdArr` | Removes selected `regions_permissions` rows and records `permission_removed` entries. |
| `/setminimumrepinprotectedregion` | `uKey`, `room`, `regionId`, `repAmount` | Updates `minRepAllowed` and records `min_rep_changed`. |

Array query parameters are serialized by `querystring.stringify` as repeated
keys (for example `userIdArr=1&userIdArr=2`).

## 4. Real-time server -> image server

The image server persists room layers, saved drawings and tile images. Its
`drawcode` is `service.image.password.draw`.

| Endpoint | Request | Response / purpose |
| --- | --- | --- |
| `GET /layers` | `?room=<room>` | Returns saved `layers.json` (or `{error:null,layers:null}` if absent). |
| `POST /layers` | `?room=<room>&drawcode=<draw>` with JSON `{layers:[...]}` or `[...]` | Validates/sanitizes layer ids/names, writes `images/<room>/layers.json`, returns `{success:"done",layers:[...]}`. |
| `POST /drawings` | `?room=<room>&drawcode=<draw>` with JSON array of drawing objects | Groups drawings by layer, renders tiles under `images/<room>/...`, returns `{success:"done"}`. Rejects concurrent saves for the same room with `{"error":"This room is busy"}`. Body limit is about 10 MB. `move`/`image` drawings are validated against the PNG header: each source image must be at most 500,000 pixels, at most 100 image drawings are accepted per request, and decoded image pixels are capped per request; invalid or over-budget images are skipped. Images are loaded sequentially and released after rendering. |
| `GET /chunk` | `?room=<room>&layer=<id>&x=<x>&y=<y>` | Returns a PNG tile, or a 1×1 transparent PNG placeholder when the tile is absent/empty/invalid. Responses include `ETag` and `Cache-Control: no-cache`; a matching `If-None-Match` returns `304` without re-reading the file. CORS uses the same origin allowlist as the rest of the image server (no wildcard `*`). |
| `GET /chunk` (overview) | `?room=<room>&layer=<id>&level=<L>&x=<x>&y=<y>` | `level=1..11` returns a 256×256 low-resolution overview tile covering a `2^L × 2^L` square of level-0 chunks. Overview tiles are rendered server-side from child/base chunks, cached under the room's overview folders, and updated when base chunks change. Renders verify input file size/mtime before commit and invalidation keeps affected tiles pending until all unlinks finish. A missing tile returns `503` with `Retry-After: 2` while it is queued/built; empty tiles return the 1×1 transparent PNG. Overview requests are rate-limited per client IP/globally (HTTP 429 with `Retry-After`). The client requests the level selected by zoom so deeply zoomed-out views render far fewer images. |
| `GET /overview-backfill-status` | none | Public read-only JSON progress for the background overview backfill worker, rate-limited per client IP/globally (HTTP 429 with `Retry-After`). Reads `worker-<i>-of-<n>.json` files from `$ANONDRAW_OVERVIEW_BACKFILL_STATUS_DIR` (default: `overview-backfill-status` beside the image server's `images` directory, e.g. `/home/anondraw/overview-backfill-status`) and returns aggregate `state`, `total`, `existing`, `generated`, `done`, `remaining`, `percent`, `ratePerMinute`, `etaSeconds`, per-level `byLevel` counts and worker details. Missing status files return `{state:"idle",...}`. |
| `GET /tiles` | `?room=<room>` | Lists legacy layer-0 (`*.png`) tile names for a room. |
| `GET /randomdrawing` | `?room=<room>` | Picks a random opaque pixel from a tile and returns `{error, drawing:{x,y,layer}}` (or `null` if none). Rate-limited per client IP and globally (HTTP 429 with `Retry-After`). |
| `GET /status` | `?drawcode=<draw>` | Internal operator status endpoint authenticated with the image-server `drawcode`. Returns `{chunkCache:{bytes,entries,maxBytes,maxEntryBytes,hits,misses,evictions,invalidations},uptimeMs}` with `Cache-Control: no-store`; wrong/missing drawcode returns `{error:"Wrong drawcode"}`. Do not expose publicly without network filtering. |

### Overview tile backfill

`src/server/imageServer/scripts/BackfillOverviewTiles.js` is a standalone
worker that pre-generates missing overview tiles using the same renderer and
cache layout as lazy requests. Run it from `src/server/imageServer` with the
project Yarn PnP loader, for example:

```sh
node -r ./.pnp.cjs ./scripts/BackfillOverviewTiles.js --room main --levels 1-11 --workers 2 --worker 0
```

Run one process per `--worker` index (`0..workers-1`). Work is partitioned by
each tile's highest requested level ancestor (default level 11) so subtrees are
independent and tiles are built bottom-up (`levelMin` through `levelMax`,
default 1 through 11). Existing tile files are counted and skipped, so
rerunning resumes missing tiles. Each worker writes its progress atomically to
`$ANONDRAW_OVERVIEW_BACKFILL_STATUS_DIR` (default
`overview-backfill-status` beside the `images` directory) every second; `GET /overview-backfill-status`
aggregates those files. Progress `total` is the count of occupied tiles found
by scanning the room's base chunks for the requested levels and layers. Edits
to base chunks can invalidate overview tiles while a backfill is running; the
lazy request path will rebuild any such gaps on demand.

### Public social cards

`GET /social-card` on the image server is a public endpoint (proxied at
`https://www.anondraw.com/social-card` in production) that renders a 1200x630
PNG social card with query parameters `title` (max 64 chars), `subtitle` (max
120 chars) and optional `avatar` (48-char lowercase alphanumeric image id).
Values are normalised and truncated server-side; unknown/invalid avatars fall
back to an initial-letter tile. Rendered buffers are cached in memory (up to
100 entries, 24 h) and served with `Cache-Control: public, max-age=86400`.
Only `GET`/`HEAD` are accepted. Requests are rate-limited per client IP
(using `X-Real-IP` only from loopback/nginx, 20 requests/minute) and globally
(120 renders/minute); excess requests receive HTTP `429` with `Retry-After`.
The player server uses card URLs such as
`/social-card?title=...&subtitle=...&avatar=...` for `/seo/profile/:id`
`og:image`/`twitter:image` metadata and falls back to the static
`images/promotional/og-card.png` elsewhere.

Layer 0 uses the historical path `images/<room>/<x>_<y>.png`. Other layers use
`images/<room>/layer_<id>/<x>_<y>.png`. The real-time server fetches layers
before joining a room so persisted layer metadata is available to clients.
Chunk URLs are stable (clients no longer append a timestamp) so browser HTTP
caches can revalidate them with `ETag`/`304`. Clients detect the 1×1
transparent placeholder and record the chunk as empty instead of allocating a
full tile canvas. The image server keeps a bounded in-memory cache of hot
chunk responses (16 MB total / 2 MB per chunk by default, sampling cold
entries for eviction) and invalidates an entry before and after rewriting that
chunk, so repeated requests and ETag revalidation avoid disk reads without
unbounded RAM growth. `GET /status?drawcode=<draw>` exposes cache stats
(`bytes`, `entries`, `maxBytes`, `maxEntryBytes`, `hits`, `misses`,
`evictions`, `invalidations`) plus server uptime for internal monitoring.
Deploy the image server before a
client build that relies on the placeholder/ETag contract.

## 5. Browser -> real-time server (Socket.IO)

Clients connect to the URL returned by `/getserver` with Socket.IO 4.x using
the `websocket` transport only. Socket.IO's default namespace `/` is used.
The server-side handler is `src/server/realTime/scripts/Network.js`.

Important connection flow:

1. Client connects; server sends initial `setink`.
2. Client sends `uKey` with its account session key and an optional
   `nameIsAutomatic` flag. The server verifies it via the player server, fetches
   reputation and member level, then emits `setreputation`, `setmemberlevel`,
   `accountname` and updated `playerlist`/`reputation` events. If
   `nameIsAutomatic` is true and the account already has a saved
   `last_username`, the server replaces the temporary guest name with the
   account username, broadcasts `playernamechange` (and a room chat notice when
   in a room), and sends `accountname` so the client updates its input and local
   username. If the player server reports that the session is missing or
   expired, the realtime server emits `invalidsession`; the client runs
   `checkLogin` (which re-logs in when stored credentials are available) and
   re-emits the refreshed `uKey`, or clears realtime authentication on logout.
   Account `change` events also re-emit `uKey` on the current realtime socket.
3. Client sends `changeroom(room, callback)`. The server validates the room
   name, capacity, permissions for `user_<ownerId>` rooms, asks the load
   balancer `/isourroom`, loads layer metadata and protected regions, and
   replies through the callback with saved drawings; it also emits room events
   such as `layers`, `paths`, `protectedregions`, `playerlist` and
   `clickableareas`. Protected-region loading failures no longer crash the
   real-time process: a join waits for the region index and returns a retryable
   `server_unavailable` (`retryAfterMs: 2000`) while keeping the socket in its
   previous room; non-join refreshes keep the last known region index and retry
   with bounded backoff. The client shows a "You joined here" marker and loads
   earlier room chat lazily through `getchathistory` when the user scrolls back
   or clicks "Load earlier messages".
4. Room-scoped events are emitted through `io.to(room)` or
   `socket.broadcast.to(room)`, so a client only receives broadcasts for its
   current room.

Clients send `clientversion({version, commit, builtAt, clientVersion})` on
connect so other players in the room can inspect their build. The realtime
server validates and truncates the fields, stores them on the socket, includes
the sanitized object as `clientversion` in `playerlist` and `join` payloads, and
broadcasts `playerlist` when it changes. Older clients that do not send it are
listed with `clientversion: null`.

The realtime server also sends a dedicated `minclientversion` event with its
minimum required numeric client feature version (`15` as of the path-batching
release) on connect and after every `clientversion` message. New clients compare
their own `CLIENT_VERSION` with that value and show a non-dismissible “Your
client is outdated” refresh warning when they are below the minimum. This lets
future server protocol changes raise the required version without relying on
the client-side manifest update check.

Event groups handled by `Network.js`:

- Room/state: `changeroom`, `uKey`, `changename`, `setafk`, `clientversion`,
  `accountname` (server->client with the authenticated username),
  `isMyOldIpBanned`, `uploadimage`, `getmyprotectedregions`,
  `invalidsession` (server->client when a socket's `uKey` is no longer valid),
  `playerfromsocketid`, `undo`, `redo`, `drawingstatus`, `cursor`, `roomstatus`
  (read-only current-room save status)
- Drawing/live collaboration: `drawing`, `sp`, `pp`, `ep`, `cp`, `layerid`,
  `addlayer`; the server emits `finalize` to the room. Live path points are
  batched into server `ppb` events (about 33 ms batches keyed by socket id);
  pending batches are flushed before `sp`/`ep`/`cp`, undo, room changes and
  disconnects. The server no longer sends legacy per-point `pp` broadcasts;
  clients older than the minimum version should refresh when warned.
- Chat/moderation: `chatmessage`, `chatanimation`, `getchathistory`, `upvote`,
  `kickban` (admin role only; options `[socketid, minutes, bantype, reason]`
  where `bantype` is `account`/`ip`/`both`; callback returns created ban
  records with `banId`/`banType`/`appealToken` for evidence upload),
  `setpermission`; the server emits `emote` and `setreputation`
- Protected regions: `createprotectedregion`, `resetprotectedregions`,
  `removeprotectedregion`, `setnameofprotectedregion`,
  `adduserstomyprotectedregion`, `removeUsersFromMyProtectedRegion`,
  `setminimumrepinprotectedregion`
- Clickable areas: `createclickablearea`, `deleteclickablearea`
- Game rooms: `word`, `endturn`, `gameword`, `gamestatus` (see `GameRoom.js`)

### Premium feature gates

The real-time server loads `premium.level` and `capacityBypass` through the
player server's `/getmemberlevel` endpoint after a socket sends `uKey`, stores
them on `socket.memberlevel` and `socket.capacityBypass`, and emits
`setmemberlevel` to the client. That endpoint also returns `last_username` so
the realtime server can apply the saved account username when the client
reports an automatic guest name.

### Room capacity and entitlement checks

- The real-time server enforces the hard 40-user room cap for guests, regular
  accounts and premium accounts across all room types, including `game_*` and
  `private_game_*`; accounts whose player-server lookup reports
  `capacityBypass: true` are exempt in every room type. The old name-based
  `uberlord` bypass is removed.
- If a socket has a `uKey` and its `/getmemberlevel` lookup is still pending,
  `changeroom` waits for that auth/entitlement result before making the capacity
  decision. Failed, expired or superseded lookups fail closed (no bypass) and
  release any queued room joins; a newer `uKey` invalidates stale in-flight
  callbacks. The `uKey` clear event also releases waiters as a guest.
- `/getserver` placement uses the same account data: the 25-user soft cap is
  bypassed for premium accounts up to the 40-user hard cap, while
  `capacityBypass` accounts are unlimited. Capacity entitlements never override
  room permissions, protected regions, regions min-reputation rules or bans.
- The real-time `Players.request` helper applies a 10-second timeout to
  player-server requests so pending entitlement checks cannot hang room joins
  indefinitely.

- Client-only convenience gates (the affected action shows a message and opens
  the Premium window): jumping to a random drawing, opening the tile map,
  selecting the pressure brush, canvas rotation/mirror shortcuts and advanced
  controls, the redo toolbar/history actions, and selection copy actions.
- Real-time server enforcement: the `redo` event requires a premium member
  level; `drawing` events with `type: "move"` and `mode: "copy"` require a
  premium member level; custom brush patterns on `sp` require a premium member
  level; `type: "image"` imports require at least
  `IMAGE_IMPORT_MIN_REP` reputation or a premium member level. Existing ink
  bypass, region/clickable-area limits and premium name styling checks remain.
- Player server: creating favorites is limited to 5 per room for non-premium
  accounts (enforced in `PlayerDatabase.addFavorite`). Unlimited protected
  regions and clickable areas keep their existing server-side checks.

Redo/copy generation and image imports are therefore authoritative on the
real-time server; the random-drawing and tile-listing image-server endpoints
themselves remain unauthenticated and are gated only in the client UI.

### Chat commands

Free-text chat messages beginning with `/` are handled by the real-time
server instead of being broadcast. Command names must match exactly
(`isChatCommand`); commands are subject to the same validation and chat rate
limits as regular messages.

| Command | Who sees it in `/help` | Effect |
| --- | --- | --- |
| `/help` | Everyone | Emits the available command list to the requesting socket. Public commands are always listed. |
| `/me [text]` | Everyone | Broadcasts an `emote` with the non-empty action text. |
| `/shortcuts` | Everyone | Emits the default keybindings list. |
| `/forcesync` | Admins only | Marks non-sending rooms for sync (`drawTogether.forceSend`) and emits the resulting room list to the requesting socket. |
| `/shutdown` | Admins only | Saves rooms and restarts the real-time server (`saveAndShutdown`). |

Admin-only commands are authorized with the existing hard-coded user ID
allowlist (`CHAT_ADMIN_USER_IDS`, currently `[1, 27, 2659]`). `/help` includes
the admin command entries only for sockets whose `userid` matches that
allowlist; other sockets see the public commands only. Unauthorized attempts
at admin commands are ignored.

### Live eraser paths

`sp(color, size, captype, erase)` starts a path for the sender's active layer;
`erase: true` marks an eraser stroke. `pp` appends world-space points and `ep`
finalizes the path into saved drawings. `cp` cancels the sender's active path
without creating a drawing and broadcasts `cp` to the room so other clients
remove the live preview; the client uses it when a second touch starts a
pinch/pan gesture before the first touch's stroke is committed. The client
previews eraser paths directly on their originating layer (public content and
persisted background chunks) with `destination-out` while points arrive,
without altering the protocol; rejected points/strokes roll back to the
layer's base snapshots and
accepted strokes flow through normal finalization and undo/redo.

### Custom brush paths

Custom brushes are a Premium feature. A custom brush tip is a 7x7 monochrome
bitmap; the client stores saved brushes and the active selection in
`localStorage` (`anondraw-custom-brushes-v1` and
`anondraw-custom-brush-active-v1`) and opens the editor from the
`custom-brushes` toolbar button.

When a custom brush is active, live path starts send an optional seventh `sp`
argument after symmetry:

```
sp(color, size, captype, erase, clip, symmetry, brush)
```

`brush` is 14 lowercase hex characters (two hex digits per 7-pixel row, bit 6
being the leftmost column; the all-zero pattern is invalid). The real-time
server validates the pattern, requires a Premium member (`socket.memberlevel`),
rejects non-Premium custom-brush paths with a notice, and stores/broadcasts the
normalized `brush` field on the live path. Finalized path drawings keep the same
`brush` field in room files, `paths` snapshots and image-server saves. Older
clients ignore the unknown field (drawing a normal round stroke); updated
clients apply it to Brush, Pressure brush, Eraser and Curve paths.

Client Paint and the image server (`TiledCanvas`) use the same deterministic
dab algorithm from `src/common/CustomBrush.js`: the tip is centered on path
positions, scaled to the stroke width, and stamped along the polyline at
`0.5 * width` spacing (maximum 20,000 dabs), with each filled pattern cell drawn
as a solid rectangle in the stroke color (or destination-out for erasers).
Selection clipping, symmetry copies, pressure widths, undo/redo, protected
regions and chunk bounds follow normal path semantics. Custom brush patterns
are embedded in the drawing itself, so collaborators and saved rooms render
them without shared brush storage. Deploy the image and real-time servers
before clients that emit custom brush patterns.

### Selection move/copy drawings

The select tool is client-side UI; it does not add Socket.IO events. Committed
selection transforms are still sent as `drawing` events whose payload has
`type: "move"`:

- `mode` is `"move"` or `"copy"`, and `x`, `y`, `width`, `height` describe the
  destination rectangle.
- `image` is a `data:image/png;base64,...` patch captured from the active
  layer. It is stretched to the destination rectangle when rendered.
- `mode: "move"` also carries the source cut rectangle (`cutX`, `cutY`,
  `cutWidth`, `cutHeight`), which is cleared from the source layer before the
  patch is drawn. `mode: "copy"` omits the cut fields.
- Source and destination dimensions may differ (for example when resizing a
  selection with handles). Each rectangle must have positive integer dimensions,
  each side at most `500000`, and an area at most `500000` pixels; coordinates
  are bounded to `±1000000000` and the PNG data URL is limited to `4000000`
  characters. The PNG signature/IHDR dimensions are also validated and the
  source image must have at most `500000` pixels; both the real-time server and
  image server reject/skip malformed or oversized images before decoding. The
  real-time server validates both rectangles and checks protected/spawn regions
  for both the source and destination; the image server renders the scaled
  patch with the same limits.
- Deleting selected pixels uses the same `mode: "move"` payload with a
  transparent patch over the cut rectangle, so no additional drawing type is
  introduced.
- Filling the whole selection uses a normal `fill` drawing whose `rects` is the
  selection rectangle. It still obeys the `500000`-pixel fill limit and existing
  fill confirmation/validation. Bucket fills started while a selection is active
  are limited to the selection.

### Selection clipping (`clip`)

The select tool is client-side UI, but a selection can persist while switching
to drawing tools on the same layer. Drawings and live paths created while a
selection is active may carry an optional world-space clipping rectangle:

```
{ "clip": { "x": 0, "y": 0, "width": 200, "height": 120 } }
```

- `clip` values must be integers, coordinates bounded to `±1000000000` and
  `width`/`height` positive and at most `1000000000`. Missing or `null` means
  no clipping.
- `drawing` events validate and normalize `clip` in the real-time server; the
  image server applies it to all drawing types when persisting tiles. The
  client applies it to live previews, public/local drawings and path
  rendering.
- `sp(color, size, captype, erase, clip)` accepts the same optional clip as its
  fifth argument; the real-time server validates it, stores it on the path and
  includes it in the broadcast and `paths` snapshots. Older clients that omit
  it remain compatible.
- Deploy the image server before deploying real-time/client changes that emit
  `clip`, since older image-server revisions ignore the field and would render
  unclipped pixels.

Persistent selection rectangles, handles, previews, clip boundaries, action-bar
state and keyboard nudging are local to the client. Selection state is cleared
by explicit Deselect, room or layer changes, layer removal, room clear and
finalize; it intentionally persists across tool switches on the same layer.

### Shape drawings

The `shape` tool emits `type: "shape"` drawings with:

- `shape`: `"rectangle"`, `"ellipse"` or `"polygon"`;
- `mode`: `"fill"`, `"stroke"` or `"both"` (the client defaults to `"both"`);
- `points`: world-space `[x, y]` pairs. Rectangle and ellipse use exactly two
  diagonal corners (the bounds are normalized by the renderer); polygon uses
  `3..2000` vertices and closes back to the first point;
- `size`: stroke width (same positive `MAX_SIZE` limit as other tools), `color`
  using the normal drawing color format, and optional `captype`
  (`round`/`square`/`butt`, default round).

The real-time server validates shape/mode/point counts/finite coordinates
(`|coord| <= 1e9`), rejects zero-width or zero-height shapes, bounds the
bounding box to `4,000,000` pixels, clones normalized points, and derives
protected-region/spawn bounds with half-stroke padding. The client and image
server render the same path semantics: rectangle via `rect`, ellipse via
`ellipse` (with an arc/scale fallback), polygon via closed line segments, fill
then stroke in the current color, and round line joins. Shift constrains
rectangle/ellipse drags to a square/circle. Polygon is click/tap-to-add,
double-click/double-tap/Enter/click-on-first-point to finish, Backspace to
remove the last point and Escape/right-click to cancel. Rectangle/ellipse drag
previews and committed drawings honor selection clips and `touchcancel`/pointer
cancellation. The toolbar exposes `shape-kind` (Rectangle/Ellipse/Polygon) and
`shape-mode` (Fill + stroke/Fill only/Stroke only) selects under the `shape`
tool/cursor name; both desktop rail and mobile options bar keep them available.

Deploy the image server and real-time server before client changes that emit
`shape` drawings: older real-time servers reject unknown drawing types, and
older image servers ignore unknown drawing types when saving tiles.

### Gradient drawings and smarter fills

The `gradient` tool emits `type: "gradient"` drawings:

- `gradient`: `"linear"` or `"radial"`;
- `x1`,`y1`,`x2`,`y2`: world-space gradient vector. Linear uses start/end
  points; radial uses `(x1,y1)` as the center and the distance to `(x2,y2)` as
  the radius. Start and end must differ;
- `bounds`: `{x,y,width,height}` world rectangle receiving the gradient. With
  an active selection, bounds equal the selection rectangle and the normal
  `clip` field is also sent. Without a selection, the client snapshots the
  current viewport rectangle in world coordinates (capped to `4,000,000`
  world pixels around the viewport center when zoomed far out), so gradients
  remain finite and deterministic on the infinite canvas;
- `stops`: `2..8` `[offset, color]` pairs with offset `0..1` and normal CSS
  color strings (including alpha/transparency). The client defaults to a fade
  from the current color to transparent, with fade-in and fade-in-out styles,
  or uses the current gradient stops when the color picker provides them.

The real-time server validates finite coordinates, positive bounds within the
4,000,000-pixel area limit, gradient kind, stop count/offsets/colors, and
clones/sorts stops before broadcast. Protected-region/spawn checks use the
bounds rectangle; ink usage is `ceil(width * height / 25)`. The client and
image server render the same linear/radial gradient into the bounds rectangle
with optional selection clipping. Older clients ignore unknown types; deploy
the image and real-time servers before client changes that emit gradients.

Bucket-fill options are client-side (`fill-tolerance` 0-100% max per-channel
RGBA distance, default 0, and `fill-contiguous` contiguous vs all matching
pixels). Tolerance `0` preserves exact-match scanline fills and transparent
anti-alias fringe handling; higher tolerance matches nearby colors/alpha.
Non-contiguous fills scan the selection clip when present, otherwise a bounded
square of at most `FILL_MAX_PIXELS` around the click and mark the result
potentially truncated. Fills still emit only the resolved `rects`/`pixelCount`
payload, so existing limits (`500,000` pixels, `20,000` rectangles), ink
accounting, protected-region checks, undo/redo and image-server rendering stay
unchanged. Tool/control names are `gradient`, `gradient-kind`,
`gradient-style`, `fill-tolerance` and `fill-contiguous`.

### Symmetry guides and mirrored drawings

Paint exposes `symmetry-mode` (`off`/`vertical`/`horizontal`/`quad`/`radial`),
`symmetry-folds` (`2..12`, default `6`), and `symmetry-center` (recenter at the
current view) controls plus an overlay canvas showing dashed guide axes/rays
and center marker. The editable center is stored in world coordinates
(initially the current view center when symmetry is enabled).

While a mode is active, Paint attaches a compact `symmetry` object to
supported `drawing` payloads (`line`, `shape`, `gradient`, `text`, `path`) and
local/path live paths:

```
{"mode":"vertical"|"horizontal"|"quad"|"radial","folds":6,"x":0,"y":0}
```

`sp` accepts the same object as an optional sixth argument after `clip` and
before the optional seventh custom-brush pattern; the
real-time server validates it (finite center coordinates, folds `2..12`),
stores it on the path and broadcasts it to peers. The final persisted drawing
keeps only the original geometry plus this compact symmetry descriptor; the
client Paint renderer and image server apply the corresponding reflection /
quad / radial rotation matrices around `(x,y)` when drawing (including live
path previews and final tiles). Selection `clip` is applied before symmetry
copies, each copy respects layer visibility/undo/redo, and size/iteration
limits apply to the original compact representation. Protected-region and
spawn-area validation applies to every generated symmetry copy, including each
live path segment during `pp`, not only the original geometry. New clients can
draw mirrored copies for all supported tools; older clients ignore unknown
`symmetry` fields (drawing the original only). Deploy realtime/image servers
before clients that emit symmetry metadata.

### Blend, spray, stamp and formatted text drawings

Vendored Paint.js adds three drawing types plus optional text rotation and
formatting fields to the existing `drawing` event:

- `type: "blend"` carries `size` and a `dabs` array of at most 500 midpoint
  smudge dabs in world space: `[x, y, radius, color, alpha]`. `color` uses the
  same CSS color string syntax as other drawings, `alpha` is `0..1`, and
  `radius` is bounded to `0..1000`.
- `type: "spray"` carries `size`, `color`, and a `dabs` array of at most 800
  world-space dots: `[x, y, radius]`. `radius` is bounded to `0..1000`.
- `type: "stamp"` carries an integer `x`/`y` position, `size`, `color`, and a
  `stamp` glyph id restricted to `ok`, `up`, `down` or `smile`. The client and
  image server render the matching colored emoji from bundled Twemoji PNG
  images (embedded in `Paint.js` and `TiledCanvas.js`) so saved tiles keep the
  same green/yellow emoji colors instead of falling back to a monochrome font
  glyph in the drawing color.
- `type: "text"` may include:
  - `rotation` in degrees (normalized to `(-180, 180]`, default `0`);
  - `fontFamily` enum `"sans-serif"`, `"serif"` or `"monospace"` (omitted
    drawings use the legacy `Verdana, Geneva, sans-serif` default, same as
    `"sans-serif"`);
  - `bold` boolean and `italic` boolean (optional; omitted/false render
    regular/upright).
  The client, real-time server and image server build the same canvas font
  string (`italic bold <size>px <stack>` when requested) for preview,
  rendering and text measurement; rotated text bounding boxes are used for
  protected-region, spawn and ink checks. Invalid enum/boolean values are
  rejected by the real-time server. Older drawings without the new fields keep
  their existing rendering.

All of these drawings accept the normal optional `clip`, `layer` and undo/redo
fields. Drawing colors are serialized by the client's legacy TinyColor v1.1
`toHex8()` as opaque/alpha-first `AARRGGBB`; the image server explicitly decodes
that legacy wire order before rendering tiles (TinyColor2 1.6 otherwise expects
`RRGGBBAA`). The real-time server derives bounds from the dabs/glyph rather than
trusting client-supplied boxes. Deploy the image server and real-time server before
client changes that emit these drawing types, text rotation or text formatting
fields: older image servers ignore unknown types and text fields when
persisting tiles, and older real-time servers measure text without the new
style fields.
The client cursor state for the new tools uses `blend`, `spray` and
`stamp_ok`/`stamp_up`/`stamp_down`/`stamp_smile` in addition to the existing
cursor tool names.

### Read-only room status

`roomstatus(callback)` returns a read-only snapshot of the calling socket's
current room save buffer (no account/session fields or secrets). It never
mutates room state, triggers a save, or changes layer/drawing data. The client
status window polls it about once per second only while that window is open and
visible; the undo history panel also polls it about every 2 seconds while open
to estimate when pending edits are likely to be finalized. Response shape:

```
{
  room, at,
  pendingDrawings, currentParts, livePaths,
  sending, sendLength, ignoreCache,
  lastSendAt, isGameRoom,
  partsOk, countOk, cooldownOk, cooldownRemainingMs,
  remainingParts, remainingDrawings, canSaveNow,
  thresholds: { cacheLength, partsPerDrawing, cacheIgnore, retryWaitMs }
}
```

`currentParts` is the accumulated in-memory counter checked by the real-time
server (`CACHE_LENGTH = 4000`, strict `>`), `pendingDrawings` must exceed
`CACHE_IGNORE = 200`, and saves are spaced by `WAIT_BEFORE_SYNC_RETRY = 20000`
ms. `ignoreCache` represents an admin forced-sync request, which bypasses the
part and drawing thresholds but still respects the in-flight/cooldown/game-room
checks. Game rooms (`game_`, `private_game_`) are excluded from room-cache
saves; ordinary public and `private_` rooms use this buffer. When the socket
is not in a room the callback receives `{error: "You are not in a room."}`. If
the server has no pending room entry it reports zero pending drawings/parts and
no mutation occurs. The undo history panel uses the newest-`cacheIgnore`
retained-drawing window to show a best-effort finalization guess for each own
undoable edit and the estimated next save eligibility; forced syncs, shutdowns
and leaving the room can still finalize or clear edits earlier.

### Chat anti-spam and validation

`chatmessage` and `chatanimation` are guarded in-memory by the shared
`src/common/spamGuard.js` helper (`Network.js` owns the real-time instance):

- Text payloads must be strings. Control characters and zero-width characters
  are removed, whitespace is collapsed and trimmed, empty messages are ignored,
  and messages longer than 1024 characters are rejected with a throttled notice.
- Chat commands (`/me`, `/help`, `/shortcuts`, privileged commands) must match
  the command name exactly and count against the same rate budget as regular
  messages. `/me` requires a non-empty action. Privileged chat commands and
  protected-region moderation now check the persisted `admin` role instead of
  hardcoded user ID lists.
- `chatanimation` must be a string under 8 KB containing a JSON object with
  bounded `fps`, `leftTop`, `squares`, `sqwidth`, `sqheight`, `gutter` and
  `bufferFrames` values. Valid animations are broadcast as canonical JSON.
- Limits are layered across sliding windows per socket (600 ms minimum,
  5 messages/10s, 18/60s) and per verified logged-in account (8/10s, 25/60s).
  Guests (and sockets still awaiting account verification) are additionally
  limited per IP (15/10s, 45/60s) to make reconnect/multi-socket flooding less
  useful; verified logged-in sessions are **not** subject to IP limits, so
  shared IPs/NAT do not penalise unrelated accounts. The same socket/account
  may not repeat identical text within 30 seconds.
- Repeated blocked attempts temporarily mute the bucket for about 30 seconds
  (IP buckets use a higher violation threshold before muting). Blocked or
  invalid attempts only receive a throttled `SERVER` notice through
  `informClient` (at most roughly once every 2 seconds).
- Limits are per real-time process and in-memory only, matching existing
  socket/IP state; cross-process aggregation would require shared storage.

### Room chat history

Room chat history is persisted in MySQL (`room_chat_messages`). Every broadcast
`chatmessage` and `emote` payload includes a server `timestamp` and is written
asynchronously through the player server's `/savechatmessage` endpoint; direct
notices, command output, game-room system messages and `chatanimation` payloads
are not stored. The client does not receive history automatically on join:
messages sent after joining appear below a clear "You joined here" divider.

History is loaded lazily in pages of 50 through the acknowledged
`getchathistory` client event:

```
socket.emit("getchathistory", { before: <oldest loaded historyId or 0>, limit: 50 },
  (error, { messages, hasMore }) => { ... })
```

The server scopes the query to the socket's current room and returns entries in
chronological order (oldest first), each shaped as
`{ historyId, type: "chat" | "emote", user, message, userid?, id?, timestamp }`.
The client prepends earlier pages above the divider with a
"Load earlier messages" button and automatic loading when the user scrolls to
the top. Historical entries keep their original timestamps and are rendered
without sounds, mention/global notifications or unread counts; already visible
entries are de-duplicated by server timestamp/user/message. History survives
real-time restarts and is shared across real-time server processes through
MySQL.

## 6. Browser -> player/account server

The client calls the account server over HTTPS with query parameters and
`uKey` authentication (for example `/checklogin`,
`/getprofiledata`, `/getfeed`, `/createpost`, `/editpost`, `/deletepost`,
`/togglepostlike`, `/togglecommentlike`, `/getpostcomments`, `/addcomment`,
`/editcomment`, `/deletecomment`, `/addfriend`, `/removefriend`,
`/acceptfriendrequest`, `/declinefriendrequest`, `/cancelfriendrequest`,
`/getfriendrequests`, `/friendlist`, `/friendsuggestions`,
`/getnotifications`, `/getnotificationcount`, `/marknotificationsread`,
`/getprofileactivity`, `/setprofilelinks`, `/getprivacysettings`,
`/setprivacysettings`, `/blockuser`, `/unblockuser`, `/muteuser`,
`/unmuteuser`, `/reportuser`, `/teammatesuggestions`, `/getfavorites`,
`/createfavorite`, `/getregionhistory`,
`/getdiscordlink`, `/setdiscordprofilebadge`, `/unlinkdiscord`,
`/discord/oauth/start`, `/discord/oauth/callback`, `/discord/linked-roles`,
`/getfeedback`, `/createfeedback`,
`/deletefeedback`, plus the custom emote endpoints below). `/login`,
`/register`, `/forgot` and `/reset` are `POST` JSON endpoints
(`{"email","pass"}` or `{"email"}` / `{"code","pass"}`; login/register/reset
also accept optional boolean `rememberMe`); the raw password is sent only in
the HTTPS request body and hashed server-side with scrypt (legacy unsalted
SHA-256 rows, including historical single-hash and old client-digest forms,
are verified and upgraded when the raw password is supplied; pre-hashed
old-client digest logins are accepted without rewriting the stored password).
These endpoints are rate-limited per IP. `/login`, `/register`, `/reset` and
`/remember` include the account `role` (`user` or `admin`), and successful
remember-me logins include `rememberToken` and `rememberExpiresAt`.
`/checklogin` includes the account `role`, and `/getmemberlevel` includes role,
premium level, `premium`/`capacityBypass` capacity entitlements and
`last_username` for the real-time server and load balancer. Feed post/comment
bodies are sent as the request body for create/edit operations; the server
enforces the length limits in `playerserver.js`. The player
`/status?pass=<status password>` endpoint is rate-limited and returns only
online counts, never session keys or emails.

| Method | Parameters | Response / effect |
| --- | --- | --- |
| `POST /remember` | JSON `{rememberToken}` | Exchanges a valid opaque 30-day remember token for a fresh short-lived `uKey` and a newly rotated remember token on the same `session_id`, returning `{success, uKey, id, role, rememberToken, rememberExpiresAt}`. The presented token is invalidated on success; account/IP bans reject restoration and revoke sessions. Invalid/expired tokens return `{error:"Remember me token is invalid or expired."}`; database failures return a retryable error without revealing token data. Rate-limited per IP; tokens are sent only in the POST body and never logged. |
| `GET /getsessions` | `uKey` | Returns `{sessions:[{id, createdAt, lastSeenAt, expiresAt, rememberMe, rememberExpiresAt, lastRememberAt, userAgent, ip, current}]}` for the logged-in account, including remembered devices whose short session expired. Never returns `uKey`, `key_hash` or remember-token hashes. |
| `POST /revokesession` | `uKey`, JSON `{sessionId}` | Revokes one session owned by the logged-in account (deleting its `uKey` and remember token). Returns `{success, revoked, currentRevoked}`; other users' sessions cannot be revoked. |
| `POST /revokeothersessions` | `uKey`, JSON `{}` | Revokes every session for the account except the caller's current `session_id` and returns `{success, revoked}`. |

### Social notifications, mentions, suggestions and safety

- **Notifications:** `GET /getnotifications?uKey=...&limit=&offset=` returns
  recent notifications (`post_like`, `comment_like`, `post_comment`,
  `comment_reply`, `comment_mention`, `post_mention`, `friend_request`,
  `friend_accept`, `message`) with actor names, optional post/comment targets,
  previews, timestamps and read flags, plus `unreadCount` and `hasMore`.
  `/getnotificationcount` returns just `unreadCount` for the top-bar badge;
  `/marknotificationsread?uKey=...[&id=]` marks one or all as read. Message
  notifications are deduplicated per unread sender and marked read when the
  conversation is opened or `/markallmessagesread` is called.
- **Comment upgrades:** `/addcomment` accepts optional `parentid` (validated
  against the same post) and creates reply/mention notifications. Mention
  syntax is `@username` for usernames matching the mention token pattern;
  `/createpost` and `/addcomment` resolve mentions and insert
  `post_mention`/`comment_mention` notifications for non-blocked users.
  `/togglecommentlike?commentid=...` toggles a comment like and returns
  `{liked, likeCount}`; `/getpostcomments` includes `parentid`,
  `parent_username`, `likeCount` and viewer `liked` state.
- **Discovery/presence:** `/friendsuggestions` returns friend-of-friend and
  recently active suggestions excluding existing friends, pending requests,
  blocks and mutes; profile and friend-list responses include online presence
  when allowed by `show_online`. `/getprofileactivity?userid=...` returns recent
  public comment activity for the profile “Recent activity” section. Profile
  links (`website`, `github`, `x`, `discord`) are stored through
  `/setprofilelinks` only when they are valid `http(s)` URLs (max 255 chars)
  and returned by `/getprofiledata`.
- **Safety/privacy:** `/getprivacysettings` and `/setprivacysettings` manage
  `allowMessages`, `allowComments` (`everyone`/`friends`/`nobody`) and
  `showOnline`. `/sendmessage` checks `canMessage` (blocks both directions,
  privacy and friends-only rules) and `/addcomment` enforces blocks and
  comment privacy. `/blockuser`, `/unblockuser`, `/muteuser`, `/unmuteuser`
  manage directional blocks/mutes; blocking removes friendships/pending
  requests and hides the blocked user's feed content; mutes only filter the
  muting viewer's feeds. `/reportuser` stores one report per reporter/target
  for moderator review; existing post report flow remains `/reportpost`.

### Artwork posts and moderation

`GET /getpost?id=<id>` publicly returns a non-deleted feed post
(`imageposts` with `posttype='story'`) joined with the author's username and
like/comment counts. `imageposts.nsfw` and `imageposts.search_indexable`
(default 0/1) flag artwork pages for search/safe-search handling; admins can
update them with `GET /setpostvisibility?uKey=...&postid=...&nsfw=0|1&search_indexable=0|1`.
Deleted posts (`deleted_at`) and flagged posts remain visible only through the
normal feed rules, while public `/post/:id` and sitemap pages exclude deleted
posts and respect the search/moderation flags.

`GET /reportpost?uKey=...&postid=...&reason=...` requires a logged-in account
and records one report per user/post in `imagepost_reports` (reason is capped
at 255 characters); once a post has received three reports, reporting also sets `imageposts.search_indexable = 0`
pending review. Duplicate reports, own posts and missing posts return
`{"error":"..."}`. Admins use `GET /adminlistreports?uKey=...` to fetch open
reports grouped by post; each post also includes `resolvedReports` (previously
resolved reports with `resolvedAt`, `resolvedBy` and `resolvedByName`) so
admins have context when a post is reported again. `GET /adminmoderatepost?uKey=...&postid=...&action=approve|nsfw|hide|delete`
updates flags or soft-deletes a post and resolves its open reports.

### First-party analytics

The browser client batches privacy-friendly pageview and event records to
`POST /analytics/events` on the player server. The request body is a JSON object
`{"events":[...]}` (body capped at 32 KB; at most 50 events are processed per
request) with `{ "type": "pageview", "path": "/gallery", "referrerHost": "www.google.com" }`
or `{ "type": "event", "name": "conversion:register" }`. The handler normalizes
paths to known routes (`/post/:id`, `/profile/:id`, `/allentries/:month/:year`,
`/invite/:room`, `/messages/:id/:name`, or `other`), buckets referrer hostnames
into coarse search/social/referral labels without storing raw URLs, folds
event names to an allowlist of known share/github/conversion names (`other`
otherwise), and upserts daily aggregate counters into `analytics_daily` (no
cookies, user ids, IP addresses or per-user history). The client `Analytics.js`
provides the compatibility `ga()` shim, respects Do Not Track / Global Privacy
Control, and sends batches with `sendBeacon` (fetch fallback).

Admins can read the analytics dashboard feed with
`GET /adminanalytics?uKey=...&days=30` (`days=1..365`; admin session and
rate-limited). The response keeps `{days, totals, rows}` for historical
aggregates and adds `{generatedAt, daily, site, live}`: `daily` is a zero-filled
per-day series of pageviews/events/conversions for charts, `site` contains
account/session/drawing/contest totals and 30-day counts, and `live` combines
sanitized realtime `/status` connection summaries (active sockets/rooms per
server, accounts and rooms, current IP rows with connection/account/room counts)
with the active row metadata from `user_sessions` (IP, account id/name, user
agent, created/last-seen timestamps) and player-server online session/account
counts. Live IP/session details are shown only to admins, are read from current
in-memory/`user_sessions` state and are not added to `analytics_daily` history.
The client **View analytics** window shows live socket/IP/session/room tables,
site and drawing counts, a daily activity chart, range selection and the
historical path/source/event tables.

### Admin observability

Admins can read a sanitized service snapshot with
`GET /adminobservability?uKey=...`. It requires an admin session and aggregates
the load balancer `/status`, each registered realtime server `/status`, image
server `/status` and local player-server health/online-session counts into one
read-only response. Only selected numeric metrics, bounded active-connection
summaries (unique IP/account counts plus capped per-IP socket/account/room rows)
and bounded recent events are returned; status passwords, draw codes, session
keys, emails and other secrets are never included. Individual unreachable
services are reported as degraded
inside the snapshot instead of failing the whole response. The client exposes
this through the admin account window's **Server status** button.

### Admin runtime settings and audit

Allowlisted runtime settings are stored in `admin_settings` (overrides of the
validated defaults in `src/common/runtimeSettings.js`) and every privileged
change is appended to `admin_audit_log` with actor, action, target, old/new
values, reason and timestamp. Initial tunables are room soft/hard caps, the
overloaded room limit, overload lag/memory/cooldown thresholds, and the
server-busy, room-unavailable and entitlement-unavailable retry delays.
Updates are validated server-side (integer ranges plus soft cap <= hard cap and
overload limit <= hard cap).

| Endpoint | Parameters | Response / effect |
| --- | --- | --- |
| `GET /getsettings` | `key=<kickbancode>` | Internal read-only settings feed for the load balancer and realtime servers. Returns `{error, settings, generatedAt}` with only allowlisted settings; wrong/missing key returns HTTP 403. |
| `GET /adminsettings` | `uKey` (admin) | Returns `{error, settings:[{key,label,description,defaultValue,min,max,value,source,updatedAt,updatedBy,updatedByName}], audit}`. |
| `POST /adminsettings` | `uKey` (admin), JSON body `{changes:{key:value,...},reason}` | Validates and saves setting overrides in a transaction, writes `setting.update` audit rows, and returns `{error,changed,settings,audit}`. |
| `GET /adminaccount` | `uKey` (admin), `query` (account id or exact username) | Returns `{error, accounts:[{id,username,role,premium,capacityBypass}]}` without exposing email, session keys or credentials. |
| `POST /admincapacitybypass` | `uKey` (admin), JSON body `{userid,enabled,reason}` | Grants/revokes `users.capacityBypass` in a transaction, writes `capacity_bypass.grant`/`capacity_bypass.revoke` audit rows, and returns `{error,result:{changed,account}}`. |
| `GET /adminaudit` | `uKey` (admin), optional `limit` (1-100, default 30) | Returns `{error,audit}` newest-first with actor names, target, old/new values and reasons. |

Admin settings endpoints are admin-role authenticated and rate-limited per IP
(120 requests/minute). The load balancer and realtime servers poll
`/getsettings` every 15 seconds (retrying every 3 seconds on failure), apply
values without restarting, and keep their last known values or validated
defaults if the player server is unavailable. Capacity-bypass entitlement
changes obey the existing short load-balancer entitlement cache (up to 15
seconds for valid sessions). The client **Admin settings** window exposes the
settings form, account lookup, bypass grant/revoke controls and recent audit.

### Public feedback

Native public feedback is stored in `feedback_posts` and exposed through the
`/feedback` page:

- `GET /getfeedback?limit=20&offset=0[&uKey=<session>]` publicly returns
  non-deleted feedback joined with the author's current username, ordered
  newest first: `{ error, feedback: [...], hasMore, githubIssuesEnabled }`.
  Each entry includes `id`, `userid`, `username`, `title`, `body`, `category`
  (`general`, `bug`, `feature`, `design`, `community`, `other`), `created`,
  optional `githubIssueNumber`/`githubIssueUrl`, a prefilled
  `githubIssueDraftUrl` when no issue is linked, `isOwner` and `canDelete`.
  Limit is capped at 50; `uKey` is optional and only adds viewer ownership /
  admin moderation flags.
- `POST /createfeedback?uKey=<session>` requires a logged-in account and a JSON
  body `{ "title": "...", "body": "...", "category": "general" }`. Title is
  required and capped at 120 characters, body at 2000 characters. In-memory
  spam protection applies per account. The post is saved and returned as
  `{ error, feedback, githubIssueError }`; when
  `feedback.github.token` (or `ANONDRAW_FEEDBACK_GITHUB_TOKEN`) is configured,
  the player server also creates a public GitHub issue in `feedback.github.repo`
  (default `Squarific/Anondraw`) and stores its number/URL. User feedback text
  is rendered inside a fenced code block (link labels are escaped) so
  untrusted Markdown mentions/links/HTML are not interpreted by GitHub. If
  GitHub fails or is not configured, the post still succeeds and the
  response/entry includes a prefilled GitHub issue draft link. GitHub tokens
  are secrets and must never be logged or committed.
- `GET /deletefeedback?uKey=<session>&feedbackid=<id>` requires login and
  soft-deletes the feedback (`deleted_at`) when the caller is the author or an
  admin. Deleted feedback is excluded from public reads and retained for
  moderation; an already-created GitHub issue is not deleted automatically.

### Public SEO pages and sitemaps

The public nginx site proxies `/profile/:id`, `/post/:id`,
`/allentries/:month/:year`, `/invite/:room`, `/sitemap.xml`,
`/sitemap-pages.xml`, `/sitemap-profiles-N.xml` and `/sitemap-posts-N.xml`
to the player server's `/seo/*` handlers. These are public, unauthenticated
GET endpoints:

- `GET /seo/post/:id` returns the public artwork page HTML with post-specific
  title, description, canonical, Open Graph/Twitter metadata, `VisualArtwork`
  or `SocialMediaPosting` JSON-LD, image/caption fallback content and share
  links. Deleted/unknown posts return `404`; `nsfw` or `search_indexable=0`
  posts return `200` with `noindex, nofollow` and a generic OG image.
- `GET /seo/profile/:id` returns an HTML shell with profile-specific title,
  description, canonical, Open Graph/Twitter metadata, `ProfilePage` JSON-LD
  and fallback profile content. It reads the built client `index.html` template
  from `src/client/dist/index.html` (cached by mtime, with a minimal fallback
  shell) so asset versions stay in sync with the latest client build.
  Unknown profiles return `404` with `noindex` metadata.
- `GET /seo/allentries/:month/:year` returns the dynamic contest archive page
  with a month/year heading, contest theme/finalization metadata, ranked entries
  (top three labelled as winners), artist profile links, share links and
  `CollectionPage`/`ItemList` JSON-LD. Pages with entries are indexable and use
  the top entry image as the Open Graph/Twitter preview; valid contests with no
  entries return `200` with `noindex, follow` and the generic OG card; unknown
  contest months/years return a `404` noindex page.
- `GET /seo/invite/:room` returns a `noindex, nofollow` room invite page for
  valid room names (`[A-Za-z0-9_]{1,64}`), with a room-specific heading,
  "Join room" link to `/collab#<room>`, share links and a dynamic 1200x630
  `/social-card?kind=room...` Open Graph/Twitter preview. Room invites use
  `/invite/:room` share URLs; legacy `/#<room>` links still enter `/collab`
  through the client fallback route. Invalid invites return a `404` noindex page.
- `GET /seo/sitemap.xml` returns a sitemap index for the static pages plus
  profile sitemap chunks of 5000 profiles (`sitemap-profiles-1.xml`, ...).
- `GET /seo/sitemap-pages.xml` lists the public static routes plus finalized
  contests that have results (`/allentries/:month/:year`).
- `GET /seo/sitemap-profiles-N.xml` lists public profiles with usernames.
- `GET /seo/sitemap-posts-N.xml` lists indexable, non-NSFW public posts with
  image-sitemap entries for their artwork.

Profile lookups use `PlayerDatabase.getProfileData(id, null, ...)`; sitemap
queries use `countPublicProfiles` and `getPublicProfilesForSitemap`. The
handlers set `Cache-Control: public, max-age=300` for profile HTML and `3600`
for sitemaps. Errors are logged server-side and return `500` without leaking
database details.

### Public read-only MCP endpoint

The production nginx site proxies exact `/mcp` to the player server on
`https://127.0.0.1:4552` (POST and CORS preflight OPTIONS only). It is a
public, unauthenticated, stateless Streamable HTTP JSON-RPC endpoint intended
for MCP clients such as Claude, ChatGPT, Cursor and other assistants. It does
not support OAuth, login, sessions, writes or private data. The implementation
is in `src/server/playerServer/scripts/McpServer.js` and is mounted from
`playerserver.js` before the normal browser routes.

For MCP server discovery the same player server exposes `GET /mcp/server-card`
(proxied by production nginx from `/mcp/server-card`). It serves an MCP Server
Card (`application/mcp-server-card+json`) with the reverse-DNS name
`com.anondraw/mcp`, version `1.0.0`, repository metadata, icon, website URL and
a `streamable-http` remote for `https://www.anondraw.com/mcp` listing every
supported protocol version. The endpoint supports `GET`, `HEAD` and CORS
preflight, returns `Cache-Control: public, max-age=3600`, an `ETag`, `304` for
matching `If-None-Match`, and `405` for other methods. The static client build
publishes `/.well-known/ai-catalog.json` (served as
`application/ai-catalog+json`) pointing at that server card. The client build
also publishes `/llms.txt`, `/llms-full.txt`, `/llms-facts.txt` and clean
Markdown twins (`/index.md`, `/faq.md`, guide and policy `.md` routes) for AI
assistants, generated from the same `SeoContent` data as the public pages.
Public HTML pages link to `/llms.txt` with `rel="describedby"` and to their
Markdown twin with `rel="alternate" type="text/markdown"`. The assistant
discovery endpoints are public and read-only; the player server applies its MCP
per-IP rate limit to the server card as well.

Supported protocol versions are both MCP eras:

- Legacy handshake versions `2025-11-25`, `2025-06-18`, `2025-03-26` and
  `2024-11-05` via `initialize`, `notifications/initialized`, `ping`,
  `tools/list` and `tools/call`.
- Modern `2026-07-28` per-request metadata via `server/discover` and requests
  carrying `params._meta["io.modelcontextprotocol/protocolVersion"]`,
  `clientCapabilities` and the mirrored `MCP-Protocol-Version`, `Mcp-Method`
  and (for `tools/call`) `Mcp-Name` headers. Header/body mismatches return HTTP
  400 with JSON-RPC error `-32020`; unsupported versions return HTTP 400 with
  `-32022` listing supported versions; modern unknown RPC methods return HTTP
  404 with `-32601`. Responses include `resultType: "complete"` and
  `_meta["io.modelcontextprotocol/serverInfo"]`; `server/discover` and
  `tools/list` include public cache hints.
- Notifications return HTTP `202` with an empty body. GET/DELETE return HTTP
  `405` with `Allow: POST, OPTIONS`. Request bodies are capped at 64 KB and
  batches are rejected.

The tools are all read-only (`readOnlyHint: true`, `destructiveHint: false`,
`idempotentHint: true`):

| Tool | Data source and limits |
| --- | --- |
| `get_public_rooms` | Load balancer `/getrooms` via internal TLS (2 second in-memory cache); excludes `private_*`, reports player counts, room kind and recent drawing activity; optional `include_empty` and `limit` (1-50). |
| `get_public_gallery` | `PlayerDatabase.getLatestPublicDrawings` (deleted, NSFW and non-indexable posts excluded); `limit` 1-10. |
| `search_public_artwork` | `PlayerDatabase.searchPublicDrawings` filtered to non-deleted, non-NSFW, search-indexable public posts; query 1-64 characters, `limit` 1-10. |
| `search_players` | `PlayerDatabase.searchUsersPage`; empty query lists top players by reputation, `limit` 1-20; returns public id, username, reputation and profile URL. |
| `get_player_profile` | Numeric id or username (`searchUsers` then `getProfileData(id, null, ...)`); returns only public profile fields (username, bio, reputation, friend count, Discord badge flag, registration date, public images and profile URL). Never returns emails, passwords, sessions, tokens or friend lists. |
| `get_contest_info` | `ContestManager.getContestOverview`; current contest theme/phase/schedule plus up to three recent finalized winner contests with top teams and public member names. |
| `get_faq` | Read-only FAQ content from `src/client/src/scripts/SeoContent.js` (copied into the player-server image at build time); keyword filter and `limit` 1-25; includes `/faq.md` and `/llms.txt` links. |
| `get_guides` | Public guide pages from `SeoContent.PAGES` with summaries, highlights, section paragraphs and bullets, Markdown twin links and links. |
| `get_canvas_links` | Static links to the shared canvas, private friend rooms, drawing game, gallery, feed, contest, guides, FAQ, `/llms.txt`, `/llms-full.txt`, MCP server card and AI catalog. |

The endpoint enforces two in-memory rate limits: 120 requests/minute per client
IP and 600 requests/minute globally, both returning HTTP `429` with
`Retry-After`. Because production nginx connects over loopback, the player
server trusts `X-Real-IP` (or the first `X-Forwarded-For` entry) only when the
direct socket peer is loopback. Nginx should also set `X-Real-IP` and can add
its own `limit_req` defense in depth. CORS preflight is answered for any
non-`null` origin scheme/host (no credentials or cookies are used), and invalid
`Origin` values return HTTP `403`.

Internal requests still use `InternalTls.internalTlsOptions`; tool failures are
reported as MCP tool results with `isError: true` and generic client-facing
messages while details stay server-side. No MCP SDK dependency is added.

### Premium custom emotes

Custom emote tokens are plain space-delimited `[A-Za-z0-9_]{2,24}` names,
unique case-insensitively and excluding all built-in emote names (the server
uses the reserved list in `src/common/builtinEmotes.js`). One emote is allowed
per premium account; premium and role checks are enforced server-side.

- `GET /saveemote?uKey=...&name=...` with a `data:image/png|gif;base64,...`
  POST body validates PNG or animated GIF images (dimensions, size, frame count
  and per-loop animation duration), writes the image under the player server's
  `images/` directory, and upserts the user's emote as `pending`. Hard caps are
  256×256, 2 MB, 300 frames and 15s per loop. Editing an approved emote resets
  it to `pending`.
- `GET /getmyemote?uKey=...` returns the logged-in user's emote including
  status, rejection reason, metadata and review warnings.
- `GET /getcustomemotes` publicly returns approved emotes whose owner still has
  premium; the client merges them into its chat emoji map.
- `GET /emoteimage?id=<48-char-id>&type=png|gif` serves custom emote image
  bytes with the correct image content type.
- `GET /adminlistemotes?uKey=...` requires an admin role and returns all custom
  emotes with owner name, metadata, status and warnings. GIF metadata and
  warnings include dimensions, size, frame count, loop count (0 means infinite)
  and duration per loop so admins can spot oversized or long/hidden animations.
- `GET /adminreviewemote?uKey=...&ownerid=...&action=approve|reject|rename&name=...&reason=...`
  requires an admin role. Admins can approve, reject with an optional reason,
  or rename custom emotes; they cannot replace images (owners re-submit).

Client-side chat also shows visible timestamps, groups consecutive messages from
the same user, highlights/notifies `@name` mentions, and provides an
emote picker plus prefix autocomplete. These are local rendering features and
do not change the real-time chat protocol.

Reputation gifts are handled by `/givereputation` using `uKey` (giver),
`uKeyTo` (target) or `userid`, and an optional `amount` (1–5). The player
server checks Premium status server-side: non-premium accounts must have at
least `UPVOTE_MIN_REP` reputation, may only give to accounts with lower
reputation, and may only give amount 1; Premium accounts skip those
threshold/comparison checks and may give any amount from 1 to 5. The database
transaction locks both user rows before checking duplicates and inserting the
weighted reputation row, preventing concurrent duplicate gifts while preserving
the existing special multi-gift accounts.

Friend requests are directed pending rows in `friend_requests`; `/addfriend`
sends a request unless the other user already has a pending request to the
caller, in which case it auto-accepts and creates the symmetric `friendlist`
rows. `/acceptfriendrequest` creates the friendship only for an incoming
request (or cleans up if already friends), `/declinefriendrequest` removes an
incoming request, `/cancelfriendrequest` removes an outgoing request, and
`/removefriend` removes both the friendship rows and any pending requests
between the pair. `/getfriendrequests` returns the logged-in user's pending
incoming and outgoing requests, and `/friendlist` returns their accepted
friends (id, username and last-online time) for the profile Friends panel;
friend requests are
in-app only and do not send real-time or email notifications.
`/getprofiledata` includes `isFriend`, `friendRequestOutgoing` and
`friendRequestIncoming` for the viewer so the profile action button can show
the current state. All mutations run in transactions where needed to handle
duplicate and simultaneous/crossing requests safely.

Private messages sent to `/sendmessage` are trimmed, must contain non-whitespace
text, and are limited to 1024 characters. Sends are rate-limited in-memory per
account (750 ms minimum, 5/10s burst, 25/60s, duplicate suppression for 15s)
with a temporary cooldown after repeated violations; because the endpoint
requires a logged-in account, no IP bucket is applied. Blocked sends return an
`{error}` response explaining how long to wait.

Private-message notifications use a separate Socket.IO server on the same
player server container's `service.messages.port` (2552), with the client using
the websocket transport. The client emits `listen` with its `uKey`; the server
records the socket locally and in MySQL `message_presence` for that account (an
invalid/expired `uKey` is removed/ignored). Each player-server instance polls
new rows from `messages` (`id > cursor`, ordered by id, ~500 ms cadence) and
emits `message(fromId, toId, send, message)` only to that recipient's listening
sockets connected to the same instance. Messages sent through `/sendmessage` on
one player server are therefore delivered to recipients connected to any
player-server instance, while no separate queue table is needed; relay cursors
skip messages that existed before startup and retry safely after database
errors. Listening sockets register a per-instance opaque `connection_id` in
`message_presence`; instances heartbeat their rows every 20 seconds and delete
rows on logout/listen-replacement/disconnect, with rows older than 60 seconds
cleaned up automatically.

`/getmessagelist` returns one entry per conversation ordered by the most recent
message (`send DESC, id DESC`), including `{partner, last_username, isRead,
lastMessage, lastSend, lastFromSelf, online}`. `online` is derived from shared
`message_presence` rows newer than the 60-second TTL (presence lookup failures
degrade to `online: false` without failing the list). The message page uses the
one-line `lastMessage` preview in the conversation list, shows the last-message
time, unread marker and an **Online** indicator for present partners, and moves
a conversation to the top when sending a new message from it.

`/getmessages` returns the latest 20 messages for a conversation in
chronological order as `{err, messages, hasMore}`. Passing `before=<message id>`
returns the 20 messages immediately older than that message; the cursor must
belong to the conversation. Pagination compares the `(send, id)` tuple so
messages with identical timestamps are not skipped. Reading a conversation
marks its inbound messages as read. The message page loads older pages both by
scrolling near the top and through a **Load earlier messages** button,
de-duplicates message ids, preserves the scroll position, and keeps the
existing messages visible with a retry action if an older page fails to load.

`/markallmessagesread` requires the same logged-in `uKey` and marks all inbound
unread messages for the account as read, returning `{err, marked}`. The message
page exposes a **Mark all read** action while any conversation is unread.

The collaboration client checks `/getmessagelist` for unread conversations when
opening the collab view, after account changes, and when the private-message
socket receives a new message. If any conversation is unread it shows a
dismissible warning banner with an **Open messages** action linking to
`/messages`.

Important behavior documented in the schema audit:

- Feed posts/comments are soft-deleted with a timestamp, kept for moderation,
  and hidden from all normal queries including their author.
- Edit revisions are retained in `imagepost_revisions` and
  `imagepost_comment_revisions`.
- Uploaded PNGs are saved under the player server's `images/` directory and
  the generated id is stored in the relevant row.
- Contest endpoints (`/getContest`, `/getContestEntries`, `/entercontest`,
  `/vote`, `/getFullEntries`) use the UTC monthly contest schedule in the
  database: entries days 1-21, voting days 22-27, and finalized ranked results
  from day 28. `/getContest` returns the current theme/phase/deadlines and
  recent finalized winner podiums; `/getFullEntries` returns stored ranked
  results for finalized contests (or live standings before finalization).
  `/getContestEntries` hides the voter's own entries and `/vote` verifies that
  the submitted image belongs to an entry in the current contest window,
  rejects entries owned by or linked to the voter and is rate-limited per
  account.
- Contest teams use a server-side account picker:
  - `/searchusers?query=...&limit=...&offset=...` is public, rate-limited per IP
    and returns `{error, users, hasMore}` with users as
    `{id, last_username, reputation}`. `limit` defaults to 10 (max 50) and
    `offset` is bounded to 1000; an extra row is fetched to compute `hasMore`.
    A numeric query (`123` or `#123`) resolves that account ID directly. An empty
    or under-2-character text query returns highest-reputation users first;
    longer text queries match substrings ordered by exact username, prefix match,
    reputation, recent account activity, username length and username. Public
    fields only; no emails or private profile data are returned.
  - `/teammatesuggestions?uKey=...&limit=...` requires a logged-in session,
    is rate-limited with search, and returns `{error, friends,
    previousTeammates, recentlyActive}` where each group contains up to `limit`
    (default 8, max 12) users as `{id, last_username}` from accepted friends,
    linked contest teammates, and recently active accounts. The client adds an
    in-room group from the current player list, excludes the current account and
    already-selected teammates, and de-duplicates groups in priority order
    (room, friends, previous teammates, recently active).
  - The contest picker supports contextual quick groups, debounced username/ID
    search, stale-response cancellation, keyboard navigation (Arrow keys/Enter/
    Escape), loading/error/empty states and "Load more" pagination. Selected
    teammate names/IDs are re-validated against `users` when `/entercontest`
    runs; deleted accounts are rejected and renamed accounts use the current
    stored username.
  - `/entercontest` accepts `ownerSocial`, registered teammate arrays
    `memberUserIds`/`memberUserSocials`, and optional external guest arrays
    `names`/`socials`. Missing profile URLs default to
    `https://www.anondraw.com/profile/<userId>` for the owner/registered users.
  - The submitting owner is always written as a linked member; linked accounts
    are validated against `users`. External guests keep `members.userId = NULL`.
  - The old `names`/`socials` array payload remains accepted as external guests;
    a solo entry (owner only) is allowed.

## 7. Browser/real-time -> Brightfox

Brightfox exposes an Express HTTPS API under `/plugins` and `/versions` plus
static plugin sources under `/sources`. It uses the same `plugins` and
`versions` MySQL tables initialized by `data/start/siteplugins.sql`.

Plugin rows carry store-browsing metadata in addition to name/description:
`kind` (`mod` or `modpack`), `category`, comma-separated `tags`, and
`dependencies` (a JSON array of `{uuid, version?}` entries; required mods for a
mod, included mods for a modpack). `/plugins/list`, `/plugins/retrieve/:uuid`
and `/plugins/my-plugins` return these fields (legacy rows fall back to
`mod`/`general`/empty metadata). `/plugins/new` and `PUT /plugins/update/:uuid`
accept the metadata fields optionally. The browser mod runtime installs
verified sources through `/sources/<uuid>v<version>.js`, resolves required
dependencies, and stores installed mod enable/disable state locally.

`/plugins/list`, `/plugins/retrieve/:uuid` and `/plugins/my-plugins` include
`upvotes` (total count) and `upvoted` (whether the requesting account upvoted
it), plus an optional `image` URL (`/plugin-images/<filename>`) for the mod or
modpack cover image. The public list/retrieve routes accept an optional
`Authorization: Bearer <JWT>` header for `upvoted`; anonymous requests receive
`upvoted: false`. `POST /plugins/upvote/:uuid` with JSON `{ "bearer": "<JWT>" }`
toggles the caller's upvote on a verified plugin (one row per account/plugin in
`plugin_upvotes`) and returns `{ upvoted, upvotes }`. Owners cannot upvote their
own mods; unauthenticated requests receive 401 and unknown/unverified plugins
receive 404.

`POST /plugins/new` and `PUT /plugins/update/:uuid` accept an optional `image`
data URL (`data:image/png|jpeg|gif;base64,...`, max 4 MB and 4096×4096). Brightfox
validates the signature, dimensions and file ending/trailing bytes, stores the
file under `routes/plugin-images/` with a generated filename, ignores the field
when omitted, and removes the old file when replaced or when `image` is
`null`/empty. Images are served statically under `/plugin-images/<filename>` and
rendered on store cards and detail dialogs.

Write endpoints are rate-limited per account (plugin creation 10/hour, image
updates 30/hour, plugin metadata updates 120/hour, versions 30/hour), with
per-account storage quotas (50 plugins, 50 versions per plugin, 25 MB images
and 25 MB source files) and a 2 MB source limit per version. JSON request
limits are 6 MB for `/plugins` and 3 MB for `/versions`. Responses include
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, a restrictive Content-Security-Policy and no
`X-Powered-By`; CORS allows only AnonDraw/localhost origins and rejects other
browser origins with 403.

Authentication uses a JWT issued by the player server:

- Player server `GET /getJWT?uKey=...` signs `{uuid: <user uuid>}` as HS256
  with `service.player`'s configured `private.key` material.
- Brightfox verifies the JWT with
  `libs/Brightfox-server/jwtsignkey.key`.
- **Deployment invariant:** those two key files must contain the same secret
  in production. Rotating one without the other breaks plugin writes.

## 8. Discord integration

The player server supports optional Discord webhooks, bot slash commands,
OAuth account linking and admin DM alerts. All Discord features are disabled by
default in the tracked example config. Webhook URLs, bot tokens and OAuth
secrets must never be committed or logged.

### 8.1 Discord activity webhook

The player server can optionally announce when public drawing activity goes
from empty to active. When `discord.activity.enabled` is true it posts only to
`discord.activity.webhookUrl`; that URL is a secret credential and must never
be committed or logged.

Every `discord.activity.pollIntervalMs` (default `60000` ms) it reads the load
balancer's `GET /getrooms` response, which includes public room player counts
and coarse per-room drawing activity. Rooms starting with `private_` and game
rooms starting with `game_` (including `private_game_`) are excluded.

Activity qualifies when either:
- a single public drawing room has at least `minPlayersInRoom` (default `2`)
  connected players; or
- a public drawing room with at least one connected player has an ongoing
  drawing session whose `drawingSince` -> `lastDrawingAt` span is at least
  `minDrawingDurationMs` (default `60000` ms) and whose `lastDrawingAt` is no
  older than `drawingActiveTimeoutMs` (default `45000` ms).

The real-time server records accepted drawing input (`drawing`, `sp` and `pp`
socket events) per room. A drawing session ends after 30 seconds without such
input, and the real-time server pushes updated activity to the load balancer at
most every 15 seconds while someone is drawing. Simply sitting idle in a room
therefore never qualifies a one-person room.

State transitions use hysteresis:
- inactive -> active after `confirmPolls` (default `2`) consecutive polls with
  qualifying activity;
- active -> inactive after `confirmPolls` consecutive polls without it.

A confirmed inactive -> active transition sets a pending announcement. The
player server sends one Discord webhook message after `minCooldownMs` (default
`21600000`, 6 hours) has elapsed since the previous announcement. If activity
ends before the cooldown expires, the pending announcement is dropped. If a new
wave is still active when cooldown expires, the pending message is sent then.
There are no new repeat announcements while activity stays continuously active.

The message names each qualifying public room with its current player count and
whether it has sustained drawing activity, sorted by player count (up to five
rooms, then `+N more`), for example:
`Drawing is active on AnonDraw right now: room main (3 people), room user_5 (1 person drawing). Open the shared canvas, pick a brush and add a stroke (no account needed): https://www.anondraw.com/collab`
The link is `/collab` resolved relative to `siteUrl`. The webhook payload
includes a rich embed with up to five room fields linking to
`<siteUrl>/collab#<room>`, a dynamic room social-card preview image for the
busiest qualifying room (`<siteUrl>/social-card?kind=room&title=...&subtitle=...`,
showing room name, player count and drawing state), and the same content text.
It sets `allowed_mentions: { parse: [] }` so user config cannot trigger
mentions.

The initial webhook `POST` appends `wait=true` so Discord returns the created
message id. While the announcement remains active, later polls compare the
rendered room/count message with the last sent content and edit the same Discord
message with `PATCH /webhooks/<id>/<token>/messages/<messageId>` when it changes
(for example more people join a room or a room becomes active/inactive). The
message id and last content are persisted in `discord_activity_state` so edits
survive restarts. When a wave becomes inactive, the stored message is edited to
an "activity ended" message by default (or deleted with
`DELETE /webhooks/<id>/<token>/messages/<messageId>` when
`discord.activity.deleteWhenInactive` is true), then the message reference is
cleared; the next active wave posts a new message.

On first start, before a state row exists, the current activity level is stored
as a baseline without sending a message. State (active, pending,
`last_announced_at`, `message_id` and `message_content`) is persisted in the
singleton `discord_activity_state` row (`id = 1`) so restarts respect
hysteresis, cooldown, pending announcements and message edits. Webhook failures
leave the announcement pending and are retried on the next poll. Load-balancer
and webhook HTTP requests time out after 10 seconds; failures are logged without
the webhook URL and do not crash the player server.

### 8.2 Discord artwork webhook

When `discord.artwork.enabled` is true and `discord.artwork.webhookUrl` is set,
successful `GET /createpost` posts and `GET /sharepicture` story posts (not
`profile`/`header` images) are announced with one embed containing the author
name, caption, `/post/<id>` link and the `/userimages/<imageId>.png` preview when
an image exists. Posts marked deleted, NSFW, non-indexable or non-story are
skipped. Webhook failures are logged without the URL and never fail the post
request.

### 8.3 Discord event announcements

When `discord.events.enabled` is true and `discord.events.webhookUrl` is set,
the player server polls for optional contest and community announcements every
`discord.events.pollIntervalMs` (default `60000` ms) and posts mention-safe
embeds to that webhook:

- contest phases for the current contest (`ContestManager.getContestOverview`):
  **entry open** (with theme and entry deadline), **voting open** (with voting
  deadline), and **finalized** results, each linking to `<siteUrl>/contest`;
  each `contest:<contestId>:<phase>` marker is persisted in
  `discord_event_state` so restarts do not duplicate posts;
- a weekly community digest when `discord.events.weeklyDigest` is true and
  `weeklyDigestIntervalMs` (default 7 days) has elapsed since the last digest:
  it reads up to five recent public artworks created since the previous digest
  (via `PlayerDatabase.getTopPublicDrawingsSince`), features the top artwork
  with its image when present, lists like/comment counts and updates a
  `weekly_digest:last` timestamp in `discord_event_state`. On first run the
  weekly timestamp is baselined without sending an immediate digest; weeks with
  no new public artwork advance the timestamp without posting.

`discord.events.contestAnnouncements` and `discord.events.weeklyDigest`
default to `true`. The webhook URL is a secret credential and is never logged.
Failed state loads/sends are logged and retried on the next poll without
crashing the player server.

### 8.4 Discord bot interactions

`POST /discord/interactions` is the Discord slash-command/interaction endpoint;
it is enabled when `discord.bot.enabled` is true and `discord.bot.publicKey`
contains the application's Ed25519 public key (64 hex characters). The handler
verifies `x-signature-ed25519` over `x-signature-timestamp` + the raw request
body, returning `401` for bad signatures. Discord `PING` (`type: 1`) returns
`{"type":1}`; application commands (`type: 2`) return type-4 responses; message
component interactions (`type: 3`) update a message (`type: 7`) or return an
ephemeral response; autocomplete interactions (`type: 4`) return type-8 choices.
Ephemeral responses use `flags: 64`, link/custom buttons are returned through
`components` action rows, and all response payloads set
`allowed_mentions: { parse: [] }`.

Supported commands (registered on the Discord application by the operator):
- `/anondraw status` (or `/status`) and `/anondraw rooms` (or `/rooms`): live
  public room counts from the load balancer, with room links
  `<siteUrl>/collab#<room>`;
- `/anondraw room [room]`: stats for a public drawing room (defaults to the
  busiest public room, or `main` when quiet). The optional `room` option has
  autocomplete suggestions from active public rooms; private and game rooms are
  rejected. Shows the live player count, sustained drawing status and an
  **Open room** link button;
- `/anondraw latest` (or `/latest`): the latest indexable public artworks/posts
  with `/post/<id>` links (via `PlayerDatabase.getLatestPublicDrawings`);
- `/anondraw random`: one random indexable public artwork/post via
  `PlayerDatabase.getRandomPublicDrawing`, with an **Open artwork** link button
  and an **Another random** button (`custom_id: anondraw:random`) that edits the
  message in place with a new random post;
- `/anondraw top`: the five most-liked public artworks/posts via
  `PlayerDatabase.getTopPublicDrawings` (tie-broken by comments and recency),
  with like/comment counts and post links;
- `/anondraw profile <user>`: resolves a username or numeric user id using
  `PlayerDatabase.searchUsers`/`getProfileData` and shows public bio, reputation,
  friend count, join date and the opt-in Discord badge status (no linked Discord
  username), with an **Open profile** link button. The `user` option supports
  autocomplete choices (`<username> (#<id>)` with the numeric id as the value);
- `/anondraw search <query>`: searches public artwork captions and artist names
  via `PlayerDatabase.searchPublicDrawings` (minimum 2 characters, literal `%`
  and `_` escaped) and returns up to five matching post links in an ephemeral
  response;
- `/anondraw contest`: the current contest from
  `ContestManager.getContestOverview`, including theme, phase and entry/voting
  dates, with a **View contest** link button;
- `/anondraw invite` (or `/invite`): the public canvas and configured Discord
  invite URL (`discord.bot.inviteUrl`);
- `/anondraw help`: an ephemeral list of available commands.

Command definitions are exported by `DiscordBot.buildCommandDefinitions()`.
Operators can synchronize them to the global application command list and
optional guild-specific lists with
`cd src/server/playerServer && node -r ./.pnp.cjs ./scripts/syncDiscordCommands.js --guild <guildId>`
(no `--guild` updates global commands only; multiple `--guild` flags or
`ANONDRAW_DISCORD_GUILD_IDS` are supported). The script uses
`discord.oauth.clientId` and `discord.admin.botToken` (or
`ANONDRAW_DISCORD_ADMIN_BOT_TOKEN`) from config without logging the token.

### 8.5 Discord account linking (OAuth)

When `discord.oauth.enabled` is true and `clientId`/`clientSecret` are set, the
player server exposes optional OAuth2 `identify` linking:

- `GET /discord/oauth/start?uKey=<session>` requires a logged-in session,
  creates a 10-minute opaque state token (encrypted with the server key in
  production, in-memory one-time fallback otherwise), sets an `HttpOnly`,
  `Secure`, `SameSite=Lax` browser-binding cookie and redirects to Discord's
  `/oauth2/authorize` URL with the configured `redirectUri`.
- `GET /discord/oauth/callback?code=<code>&state=<state>` validates the state
  token and matching browser-binding cookie, exchanges the code for a token
  (`POST /oauth2/token`), fetches `GET /users/@me`, and upserts the link in
  `discord_account_links` for the session user. The state does not expose the
  `uKey` to Discord and a callback URL generated for another browser is
  rejected. The browser is then redirected to `<siteUrl>/collab?discord=linked`
  (or `?discord=error`). OAuth tokens are not stored.
- `GET /getdiscordlink?uKey=<session>` returns
  `{error, oauthEnabled, linked, link:{discordUserId, username, avatar,
  showProfileBadge, linkedAt}}`.
- `GET /setdiscordprofilebadge?uKey=<session>&show=0|1` opts the linked account
  in or out of the public “Discord linked” profile badge and public Discord
  status in `/anondraw profile`.
- `GET /unlinkdiscord?uKey=<session>` deletes the caller's link.

The account window shows a "Connect Discord" link when linking is enabled,
displays the linked username with a "Disconnect Discord" button once linked,
and shows an opt-in **Show Discord badge on my profile** checkbox for linked
accounts. Public profile data (`/getprofiledata`, `/seo/profile/:id`) includes
`discordBadge: true` only when the link has `show_profile_badge = 1`; the client
renders a “Discord linked” badge in the profile hero and the Discord
`/anondraw profile` command includes a `Discord: Linked` field only in that
case. The badge is off by default for new links.

### 8.6 Discord Linked Roles

When OAuth is configured, the player server also supports Discord Linked Roles
metadata via `GET /discord/linked-roles?code=<code>&state=<state>` (the
application's Linked Roles Verification URL, configured as
`discord.oauth.linkedRolesVerificationUrl`, default
`https://www.anondraw.com/discord/linked-roles`). Discord redirects users here
with an OAuth2 authorization code; the server:

1. exchanges the code using the verification URL as `redirect_uri`;
2. fetches the Discord user with `GET /users/@me`;
3. looks up an AnonDraw account linked to that Discord id in
   `discord_account_links` and reads role-connection stats (Premium status and
   public artwork count);
4. calls `PUT /users/@me/applications/<clientId>/role-connection` with the
   user's OAuth access token, setting `platform_name: "AnonDraw"`,
   `platform_username` to the linked AnonDraw username (or `"Not linked"`) and
   metadata keys `linked` (`"1"`/`"0"`), `premium` (`"1"`/`"0"`) and `artworks`
   (decimal string);
5. renders a small HTML result page (200 on success, 400/500/502 on errors).
   Access tokens are used only for that request and are not stored.

Application Role Connection Metadata registered for the Discord app:
- `linked` — boolean equal (`type: 7`), “AnonDraw linked”;
- `premium` — boolean equal (`type: 7`), “AnonDraw Premium”;
- `artworks` — integer greater than or equal (`type: 2`), “Public artworks”.

The route is proxied publicly from `https://www.anondraw.com/discord/linked-roles`
to the player server; the verification URL configured in the Discord Developer
Portal must match it exactly.

### 8.7 Discord admin DM alerts

When `discord.admin.enabled` is true, `discord.admin.botToken` is set (or
`ANONDRAW_DISCORD_ADMIN_BOT_TOKEN` is provided) and `discord.admin.userIds`
contains at least one numeric Discord user id (or
`ANONDRAW_DISCORD_ADMIN_USER_IDS` is a comma-separated list), the player server
sends best-effort admin alert DMs through the Discord bot REST API. It does not
open a gateway connection. The bot token is a secret credential and is never
logged or committed; admin user ids are not secret.

Alerts are sent for:

- successful `GET /reportpost` reports, with the post link, report reason and
  reporter profile link;
- new feedback created by `POST /createfeedback`, with the feedback title,
  category, body preview, author and public feedback link;
- custom emote saves through `/saveemote` that return to `pending` review, with
  the owner profile link, emote name and dimensions;
- successful ban appeals submitted through `/appealban`, with the ban type/id,
  ban reason, ban end time and appeal message (never the appeal token);
- health-monitor up/down transitions sent by `scripts/discordHealthCheck.js`
  (run from cron), including the failed check names, URLs and errors.

The notifier creates a DM channel with
`POST /users/@me/channels` (`{"recipient_id":"<userId>"}`) using the bot token,
caches the resulting channel id in memory, and sends an embed with
`POST /channels/<channelId>/messages`. If a cached channel returns `404`, it is
cleared and recreated once. The bot must share a server with the recipient and
the recipient must accept DMs from server members.

Notification delivery is serialized across events, delayed by at least
`discord.admin.minIntervalMs` (default `1500` ms) between sends, and
de-duplicated by event key for `discord.admin.duplicateWindowMs` (default
`60000` ms). Individual event categories can be disabled with
`discord.admin.events.reports`, `.feedback`, `.emotes`, `.appeals` and `.health`
booleans (all default `true`). Payloads set `allowed_mentions: { parse: [] }` and truncate embed
title/description/field values to Discord limits. Failures are logged without the
token and never fail or delay the underlying report, feedback or emote request;
failed sends are not retried automatically.

## 9. Protocol audit notes and follow-ups

The following were observed while documenting the protocols. They are kept
here so future changes have context; only the safe fixes noted below are in
this change.

- `SwitchApi.md` previously documented obsolete parameter names (`ip`/`port`
  and `players`); it is updated to match the actual `/register?url=...` and
  `/update?rooms=<JSON>` protocol.
- Real-time `Register.js` keeps its intentional fail-fast behavior when
  registration fails or is rejected (the supervisor restarts the server cleanly
  so room ownership cannot split), no longer crashes when `/closeroom` arrives
  for a room that is no longer in Socket.IO's adapter, and its `/closeroom`
  handler is wired to the protocol room caches. The load balancer handles
  `/closeroom` request errors and keeps a server's registered URL unchanged
  while sending `/closeroom`.
- `setPermission` had an `UPDATE premissions` table-name typo and an unbound
  query callback; both are fixed in `PlayerDatabase.js`. The `/setpermission`
  HTTP path now allows the room owner or a holder of the `CHANGE_PERMISSIONS`
  (`4`) bit for that room, rejects self/owner targets, and requires a valid
  `userid` target and level 0–7, and upserts atomically. The real-time
  `setpermission` handler no longer references the undefined `socketId`
  variable and checks room ownership/permission before forwarding.
- The login query no longer relies on non-aggregated columns under
  `GROUP BY` (fixes login under MySQL 8 `ONLY_FULL_GROUP_BY`), and the
  message-list/message-pagination queries are compatible with strict grouping
  and same-timestamp cursor ties. Client JSON/localStorage parse helpers were
  also guarded against malformed data.
- Mutating operations use GET query parameters in several internal endpoints,
  and shared secrets are sent in query strings. This matches the existing
  deployment and HTTPS setup, but future protocol versions should move writes
  to authenticated request bodies and avoid logging query secrets.
- Concurrency audit (#283): reputation gifts lock both user rows in a
  transaction; friend request mutations lock both user rows; non-premium
  clickable-area limits and favorite creation lock the owner user row before
  count/duplicate checks and insert; protected-region creation uses a
  per-room MySQL advisory lock plus transaction so owner-count, overlap and
  history checks are serialized; password reset codes are redeemed with a
  row-locking transaction that disables the code and updates the password
  atomically. Unique keys already protect votes, post likes and friend pairs.
  Remaining lower-risk read-then-write paths such as feed post/comment edits
  and concurrent region permission edits were reviewed but not converted to
  full transactions in this pass; revisit them if moderation/edit contention
  becomes relevant.
- Follow-up bug audit fixes:
  - Load balancer rebalancing now compares numeric room populations (the old
    `rooms[name].load` check always compared `undefined`) and skips retargeting
    when no room fits the margin; `/update` rejects malformed room maps and the
    room-capacity checks enforce the configured maximums inclusively.
  - Image-server room validation requires an actual string room name, the
    `drawings` lock no longer inherits `Object` keys such as `constructor`, and
    the lock is released on aborted/errored/oversized requests so a room cannot
    stay permanently busy.
  - Real-time path drawing no longer rejects every `pp` point in user rooms due
    to an undefined `permission` variable; `sp` now enforces member/user-room
    permission and turn checks, `pp` requires an active path, and invalid
    `changeroom`/`changename` arguments and missing acknowledgements are
    handled without crashing. Guest ink checks and shared-IP ink limits now
    treat missing reputation as zero, region creation checks guest reputation
    correctly, clickable-area creation validates targets and uses the top-left
    corner, and expired left-socket snapshots are actually cleaned up.
  - Player-server auth/moderation paths validate parameter types and lengths
    (preventing crashes on missing reset passwords or duplicate query params),
    redact secrets from request logs, JSON-encode error messages containing
    user-supplied ban reasons, revoke all of a user's sessions on password
    reset and account kickban, only send reset mail after a matching account
    key is stored, and validate `/setname`, `/sendmessage` targets and
    clickable-area inputs. Real-time-to-player and image-server background
    HTTP clients parse complete responses with guarded JSON handling.
  - Game-room turn timers are cleared on every transition so an old word-pick
    timeout cannot skip a new player's turn.
- Second follow-up bug audit fixes:
  - Real-time `drawing` validation now checks finite coordinates/sizes and
    color strings for brush/block/line/path/text/fill shapes (and `sp` checks
    its color), preventing malformed payloads from reaching clients or the
    image renderer.
  - `TiledCanvas` now discovers context methods on the node-canvas prototype
    (newer node-canvas exposes them as non-enumerable, which made the
    context queue proxy miss `save`/`fillRect`/etc. and crashed drawing saves),
    normalizes/falls back on malformed colors, safely ignores null/unknown
    drawings and malformed path points, and fixes the empty-chunk typo while
    still invoking pending callbacks. Image-server `drawings` requests with
    malformed entries now complete without crashing the process.
  - `/closeroom` also unloads the real-time room's in-memory drawings, paths,
    layers and layer-loading state (`DrawTogether.unloadRoom`), so a room that
    later moves back to the same server cannot serve stale drawings.
  - Contest votes now record the voter's total reputation weight
    (`SUM(reputations.weight)`) rather than counting reputation rows, matching
    the weighted-vote behavior and Premium reputation gifts.
  - Load-balancer close-room responses are parsed after collecting the full
    response body.
  - Client Chat safely handles corrupted localStorage filters, invalid filter
    regexes, prototype-named words/emotes, sound-volume bounds, rejected audio
    play promises, and malformed shared animation links. Animation manager
    data is validated, the onion-loop preview no longer references an
    undefined `frames` variable, chat word-filter rows reindex correctly after
    deletion (and keep visibility 0), player-filter matching handles guests,
    room tile maps guard malformed `/tiles` responses, draggable windows
    release drags outside the title bar, feed scope switches discard stale
    in-flight responses, and empty login/register/reset passwords are rejected
    in both client UI and server auth endpoints.
- Third follow-up bug audit fixes:
  - Real-time room save callbacks now ignore results when the room was
    closed/cleared or replaced while the image-server save was in flight,
    preventing crashes and stale-array mutations.
  - Contest team/member inserts are transactional, and failed DB submissions
    remove the already written contest image file.
  - Private-chat windows correctly detect an already-open window with
    `parentNode` and safely ignore malformed/empty player filter entries.
  - Upvote handling requires the sender to be in a room and treats missing
    reputation as 0; clickable-area navigation guards missing URLs and blocks
    dangerous URL schemes; grid generation clamps gutter calculations for
    single-square/tiny selections; guest join/leave chat entries no longer show
    a dead private-message button.
- Fourth follow-up bug audit fixes:
  - Real-time upvotes now require the target to be in the sender's room and
    capture the original room for asynchronous reputation updates.
  - `/setpermission` now honors the delegated `CHANGE_PERMISSIONS` bit used by
    the real-time handler instead of rejecting every non-owner. `/getmessages`
    validates the partner id and pagination cursor, and the messages client no
    longer dereferences null JSON payloads.
  - DrawTogether client fixes: normal selection video exports no longer crash
    on a missing animation entry; the inspect tool skips drawings without
    points (fills/moves/images); favorite rename uses current coordinates after
    a move; region permission removal refreshes the selector correctly; region
    min-rep changes capture the opened region id; contest search discards stale
    results; removed region rows guard detached DOM nodes; keyframe FPS input
    is clamped to the supported 1-240 range.
  - Submodule fixes: Paint.js `removePathPoint` uses the requested path and
    iterates backwards; simple-realtime-broadcast returns after invalid room
    termination, fixes the `Room.leave` precedence loop, and cleans up closed
    sockets/empty rooms; Brightfox validates the real `Authorization` header,
    validates plugin/version inputs and `changetype`, rolls back version rows
    on source write failure, and returns a single plugin object from retrieve.
- Fifth follow-up bug audit fixes:
  - Client null-response guards: Account reputation-list callbacks and the
    messages page error branches no longer dereference `null` JSON payloads.
  - DrawTogether ignores empty location hashes and missing coordinates instead
    of requesting an invalid room or moving to `NaN`; image share success
    handling tolerates a dialog closed while the request was in flight.
  - `/sharepicture` removes the written PNG if the database insert/update
    fails; `/createprotectedregion` rejects non-string/duplicate query params
    before calling `.split` so malformed requests cannot crash the process.
  - Image-server `TiledCanvas` guarantees draw/execute/save callbacks fire
    once even when operations complete synchronously, and `save` skips
    `"empty"` chunk markers instead of dereferencing them.
  - Paint.js `removeLocalDrawing` returns early when the drawing is absent
    rather than splicing the last unrelated drawing with `splice(-1, 1)`.
- Brightfox issue #6 fixes:
  - `PUT /plugins/update/:uuid` identifies the plugin from the route param and
    Bearer JWT, validates `name`/`description` like `/plugins/new`, and returns
    the generic `Plugin not found or not plugin owner` error when no owned row
    matches.
  - Versions are immutable: `/versions/update` returns `405 Method Not
    Allowed`; changes require creating a new version through `/versions/new`.
  - Removed the obsolete `versions.source` column/reference. Version source
    remains stored in `routes/versions/pluginsources` files.
- Security sweep 2 hardening:
  - Room names are limited to 1–64 characters and reserved Object.prototype
    keys are rejected; real-time and load-balancer room maps use null-prototype
    maps.
  - `move`/`image` PNG payloads are validated for IHDR dimensions and pixel
    limits on both real-time and image servers; image-server saves cap count
    and total decoded pixels.
  - `/social-card` is rate-limited per client IP and globally; image chunk
    responses use the image server CORS allowlist rather than wildcard `*`.
  - Internal HTTPS clients verify certificates using `chain.pem` and the
    configured service `clienthost` unless `config.insecure` is explicitly
    `true`.
- Security sweep 3 hardening:
  - Real-time drawing input is bounded: paths stop at 4096 points, each room
    caps pending unsaved parts at 50000, client-sent `drawing` payloads cannot
    use the internal path type, and each socket has a rolling drawing-event
    budget. Path accumulation and closed/private game rooms can no longer grow
    memory without bound. Socket.IO handshakes are limited to 120 per minute
    per client IP.
  - Clickable canvas targets only allow bounded coordinate pairs or `http(s)`
    URLs on both the real-time and player servers and in the client; the Imgur
    share result is rendered with DOM APIs instead of `innerHTML`.
  - `/randomdrawing` on the image server has per-IP/global rate limits, player
    image uploads and social writes have per-account/IP limits, list offsets
    are capped, and sitemap chunk indexes are bounded.
  - Discord OAuth/linked-role endpoints are rate-limited, Discord interaction
    timestamps must be fresh within five minutes, and Brightfox upvotes use
    the shared per-account write policy.
  - `isMyOldIpBanned` validates IP-like input and is throttled per socket;
    internal kickban/chat-history comparisons use constant-time comparison.
  - Shared-session rollout hardening: `/checklogin` and `/getJWT` are rate
    limited, `/logout` reports shared-store failures instead of claiming
    success, MCP tool lookup uses an own-property/null-prototype map, and
    shape drawings consume the realtime drawing budget according to their
    point count.
- Security sweep 4 hardening:
  - Drawings are bounded by canvas chunk footprint as well as pixel area.
    The real-time server rejects drawings whose rendered footprint touches
    more than 64 1024×1024 chunks (checking line/path segments, shape and
    gradient bounds, individual fill rects, move/image rects, blend/spray
    dabs and text bounds, plus mirrored symmetry copies), and gradient/blend/
    spray drawings consume the realtime drawing budget according to
    complexity. The image server groups
    each layer's drawings into render batches by chunk footprint, skips
    invalid or oversized drawings before rendering, and caps chunks per
    `TiledCanvas`. This prevents extreme coordinates or sparse fill rects
    from allocating thousands of chunk canvases in one render.
  - Chat auto-links only accept `http`/`https` targets and open with
    `noopener noreferrer`.
- Security sweep 5 hardening:
  - Realtime drawing payloads are sanitized to explicit per-type field
    allowlists before storage/broadcast, pending room queues have a 16 MB byte
    budget, malformed/empty `points` cannot reduce drawing parts accounting,
    save batches stay below 6 MB to fit the image-server request cap, and
    oversized paths/redos are rejected before enqueueing. Path finalization
    only broadcasts `ep` when accepted and the redo stack is bounded.
  - Remember-me restores rotate both `uKey` and `rememberToken` (old tokens are
    rejected), shared-store unavailability is retryable instead of clearing
    the client token, and account/IP bans plus awaited session revocation are
    enforced on login, reset, remember restore and admin bans. Password resets
    deactivate every active reset code for the account.
  - Discord OAuth link state is encrypted/opaque and bound to the initiating
    browser with an `HttpOnly` `Secure` `SameSite=Lax` cookie; callbacks from
    another browser or tampered state are rejected.
  - `/vote` validates the image belongs to the current contest and is rate
    limited per account. New private room names use 16 cryptographically random
    characters; image-server `/tiles` and `/layers` metadata reads are
    rate-limited.
  - Image-server chunk writes are atomic (temp file + rename), corrupt chunk
    images are ignored instead of crashing the process, `TiledCanvas` uses
    own-property type/stamp lookups with exception containment, and room save
    locks time out. Overview tiles bound concurrent occupancy scans, root/render
    queues and per-root build work, avoid serving tiles while invalidating, and
    guard in-flight renders with generation checks and atomic commits.
  - Chunk cache reads capture an invalidation version so an in-flight read
    cannot repopulate stale bytes after a rewrite. Realtime `changeroom`
    callbacks verify the socket's auth key and room-change token and recheck
    capacity before joining; load-balancer room reservations are capped.
- Security sweep 6 hardening:
  - `/createprotectedregion` is authoritative on the player server: it
    validates room names/bounds, enforces the `user_` room owner/drawing
    permission, rate limit, reputation >= 30 and size formula (premium
    exempt), closing the direct-HTTP route that bypassed realtime checks;
    region names are length/type checked and clickable-area writes use the same
    `user_` room permission check. Shared rules live in
    `src/common/RegionRules.js` (copied into realtime/player images).
  - Custom-brush rendering hoists the pressure-point scan out of the point
    loop and caps `dabs * pattern cells` at 60000 across `CustomBrush.js`,
    `TiledCanvas.js` and Paint.js so dense strokes cannot flood the canvas
    command queue.
  - Overview invalidation keeps all affected tiles pending until every unlink
    completes and retains flags on failed unlinks; renders verify input
    size/mtime before commit so cross-process backfill cannot resurrect a stale
    tile; overview `/chunk` and `/overview-backfill-status` have per-IP/global
    rate limits; backfill status reports failed runs and ignores unsafe level
    keys. Chunk-cache invalidation versions are bounded and cleared on reset.
  - Private-message listeners store their session identity and are dropped
    when the session becomes invalid/revoked; presence heartbeats touch only
    currently active connection ids and cleanup deletes only rows still at or
    below the stale cutoff.
  - Hidden/non-indexable posts never use their custom image as OG/Twitter or
    JSON-LD preview; analytics event names fold to an allowlist; GitHub issue
    feedback is fenced/escaped; MCP/Discord username lookups require an exact
    case-insensitive match; Brightfox write routes require canonical UUIDs and
    image quota scans actual owned-plugin files so alias/orphan names count.
- There is no protocol version negotiation between services. Deploy schema
  migrations and server changes in compatible order; see
  [database.md](database.md).
