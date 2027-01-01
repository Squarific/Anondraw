# Switch api

This is the load-balancer API used by real-time servers and clients. The
authoritative implementation is `switch.js` and `scripts/Servers.js`. All
endpoints are HTTPS under the load balancer's configured port; `/update` accepts
POST JSON (preferred) or legacy GET query parameters.

Public client responses echo an allowlisted `anondraw.com` (or localhost dev)
`Origin` in `Access-Control-Allow-Origin` with `Vary: Origin`, and JSON error
objects with a stable `code` plus a human-readable `error`. Public placement
endpoints are rate-limited per direct client IP (the load balancer does not
trust `X-Forwarded-For`); throttled requests receive HTTP `429` with a
`Retry-After` header and `{error, code: "rate_limited", retryAfterMs}`. When no
real-time server is available, placement endpoints return HTTP `503` with
`Retry-After` and `{error, code: "server_unavailable", retryAfterMs}`.

## Query to find a server

`GET /getserver?room=ROOM[&uKey=SESSION]`

Returns a server that has the room or reserves the room on the least-loaded
healthy server. Servers that last reported `overloaded: true` are skipped for
new rooms/games; rooms already open on an overloaded server stay there so
active clients are not disconnected. If every server is overloaded, placement
returns `server_unavailable` (HTTP 503) for retry. `uKey` is optional and is the
browser's authenticated session key. Legacy `specificoverride`, `maxoverride`
and any client-supplied `premium`/`capacityBypass` flags are ignored: only the
player server's account lookup can lift capacity limits, and existing clients
remain compatible because capacity errors keep HTTP 200 and the `"Too many
users"` error text.

Capacity rules (apply uniformly to all room types, including `game_*` and
`private_game_*`):

- Rooms with fewer than 25 users are open to everyone.
- At 25 or more users, the load balancer checks the player server's
  `/getmemberlevel?uKey=SESSION` endpoint (bounded short-TTL cache) when a
  `uKey` is supplied.
- Regular/guest accounts are rejected at the 25-user soft cap.
- Premium accounts (`memberlevel > 0` / `premium: true`) may enter up to the
  hard cap of 40 users and are rejected at 40+.
- Accounts with `capacityBypass: true` bypass all capacity limits.
- Missing/expired sessions are treated as regular accounts. If the player server
  is unavailable or returns an unexpected error, placement fails with a
  retryable `entitlement_unavailable` error rather than reporting a full room.

Success: `{"server": "host:port"}`

Errors:

- HTTP `400` `{"error": "You did not provide the required room query", "code": "missing_room"}`
  if `room` is absent
- HTTP `400` `{"error": "Room names should only contain lowercase letters, numbers and _", "code": "invalid_room"}`
  if the room does not match `/^[a-z0-9_]{1,64}$/i` or is a reserved
  object-property name (`__proto__`, `constructor`, `prototype`, `toString`,
  etc.)
- HTTP `503` `{"error": "No server available!", "code": "server_unavailable", "retryAfterMs": 2000}`
  if no server is registered
- HTTP `503` `{"error": "Could not verify account capacity. Please try again.", "code": "entitlement_unavailable", "retryAfterMs": 2000}`
  with `Retry-After: 2` if the player-server entitlement check failed
- HTTP `200` `{"error": "Too many users", "code": "room_full"}` when the room
  has reached the caller's capacity limit (25 for regular accounts, 40 for
  premium accounts, none for `capacityBypass` accounts)
- HTTP `429` `{"error": "Too many requests. Please wait before trying again.", "code": "rate_limited", "retryAfterMs": ...}`
  when the per-IP rate limit (30 requests per 10 seconds) is exceeded

The returned `server` is a `host:port` value; clients connect using HTTPS and
Socket.IO websocket transport and send the logged-in account's `uKey` with
`/getserver`. Clients retry transient (`server_unavailable`, `rate_limited`,
`entitlement_unavailable`, network, handoff/auth verification) errors on the
same room with jittered exponential backoff honoring
`retryAfterMs`/`Retry-After`, while `room_full` advances through numbered-room
fallbacks with short jittered delays capped at about 2 seconds.

## Register a server

`GET /register?key=JOINKEY&url=YOURHOST:YOURPORT`

Registers a real-time server, persists its lease in `realtime_servers`, and
returns its id plus lease credentials. Re-registering the same URL resets its
room map/load, keeps the existing id, and issues a new lease token (invalidating
the old token).

Success: `{"success": "Registered", "id": "SOMEID", "leaseToken": "...", "leaseEpoch": ms, "leaseTtlMs": 60000, "heartbeatIntervalMs": 20000}`

Failure: `{"error": "...", "code": "..."}` (for example `invalid_key`, `missing_url`, or HTTP 503 `server_unavailable` if the registry store cannot be written).

Remember `id` and `leaseToken` for updates/heartbeats. Keep the exact registered
`url`; the load balancer returns it to clients. The load balancer reloads
unexpired leases from `realtime_servers` on startup, so LB restarts preserve
active room ownership.

## Update

Preferred:

`POST /update?key=JOINKEY` with `Content-Type: application/json` and body:

```json
{
  "id": "YOURID",
  "leaseToken": "YOURLEASE",
  "rooms": {"main": 12, "user_42": 1},
  "activity": {
    "main": {"drawingSince": 1700000000000, "lastDrawingAt": 1700000060000}
  },
  "overloaded": false
}
```

Legacy compatibility is still supported for the query shape:

`GET /update?key=JOINKEY&id=YOURID&leaseToken=YOURLEASE&rooms=<JSON>[&activity=<JSON>][&overloaded=true]`

Updates refresh lease expiry and persist room state. A missing/expired/mismatched
lease returns `{"error": "lease_lost"}` and removes the stale server from
placement.

### Heartbeat, drain and unregister

- `POST /heartbeat?key=JOINKEY` JSON `{"id":"...","leaseToken":"..."}` ->
  `{"success":"Lease refreshed","leaseExpiresAt":ms}` or `{"error":"lease_lost"}`.
  Real-time servers refresh every ~20 seconds with jitter; lease TTL is 60
  seconds.
- `POST /drain?key=JOINKEY` JSON `{"id":"...","leaseToken":"..."}` ->
  `{"success":"Draining"}`. Draining servers keep existing rooms but are
  skipped for new room/game placement.
- `POST /unregister?key=JOINKEY` JSON `{"id":"...","leaseToken":"..."}` ->
  `{"success":"Unregistered"}`. Removes the server and its room ownership.

Both update forms require the same join key as `/register`; a missing or wrong
key returns `{"error": "Wrong update 'key'", "code": "invalid_key"}` and does
not change server state.

`rooms` maps valid room names (1–64 characters, not reserved property names) to
current connected player counts. `activity` is an optional object mapping room
names to coarse drawing session timestamps.
`drawingSince` is when the current drawing session started and
`lastDrawingAt` is the latest accepted drawing input. Both are epoch
milliseconds and `lastDrawingAt` cannot be earlier than `drawingSince`.
`overloaded` is optional and must be a boolean (`true`/`false` or `1`/`0` in
legacy query form); real-time servers report it when load shedding toggles so
new placement can avoid saturated servers.
The POST body is limited to 1 MiB.

Success: `{"success": "Player count updated"}`

Failure: `{"error": "..."}` (legacy body shape preserved for real-time server
compatibility, e.g. `"No server with this id"` or a rooms/activity validation
message). Successful updates invalidate the short `/getrooms` cache.

Update every time the room counts change, while drawing activity is changing
(at most every 15 seconds) and at least once every 120 seconds. Leases last 60
seconds and are refreshed by `/heartbeat` every ~20 seconds as well as by
`/update`; expired leases are removed promptly and the load balancer reloads
unexpired rows from `realtime_servers` on startup. Real-time servers coalesce
updates while one request is in flight and send the latest snapshot afterward.

## Other endpoints

- `GET /getgameroom` -> `{"room":"game_xxxxxx","server":"host:port"}` or an
  error (`503` `server_unavailable` if no server is available). It prefers
  public `game_` rooms below 8 players and creates a new room otherwise, so it
  does not return `room_full`; explicit game-room joins use `/getserver` and its
  normal capacity rules. Rate-limited to 20 requests per 10 seconds per IP; the
  legacy `maxoverride` flag is ignored.
- `GET /isourroom?room=ROOM&id=SERVERID` -> `{"isours": true|false}` or
  `server_not_found`. Read-only ownership lookup used by real-time servers
  before allowing a socket into a room; it never reserves rooms, rebalances or
  sends close-room requests. Internal control endpoint, not rate-limited as a
  public client route.
- `GET /getrooms` -> `{"rooms": {"room": count, ...}, "activity": {"room": {"drawingSince": ms, "lastDrawingAt": ms}, ...}}`.
  Aggregated counts and recent drawing activity with `private_` rooms omitted.
  Responses are cached for 1 second (`Cache-Control: public, max-age=1`) and
  rate-limited to 60 requests per 10 seconds per IP.
- `GET /status?pass=STATUSPASSWORD` -> `{"servers": [... with overloaded flags],
  "metrics": {"at": ms, "placement": {"requests", "belowSoftAllowed",
  "entitlementChecks", "premiumAllowed", "capacityBypassAllowed",
  "roomFullRejected", "entitlementUnavailable"}, "entitlements": {"requests",
  "guestRequests",
  "cacheHits", "cacheMisses", "coalesced", "upstreamRequests",
  "upstreamSuccesses", "upstreamErrors", "invalidSessions", "queueFullErrors",
  "cacheEntries", "pendingEntries", "maxEntries", "ttlMs", "invalidTtlMs",
  "timeoutMs"}, "handoff": {"rebalanceChecks", "rebalancesTriggered",
  "activeRoomsSkipped", "emptyRoomsRetargeted", "activeRoomKeeps",
  "closeRoomActiveSkips", "closeRoomRequests", "closeRoomSuccesses",
  "closeRoomErrors"}, "registry": {"registrations", "updates", "heartbeats",
  "leaseLost", "drains", "unregistrations", "expiredServers",
  "reloadedServers", "persistErrors", "activeLeases", "drainingServers"},
  "runtimeSettings": {"loaded", "lastSuccessAt",
  "lastError", "fetchCount", "successCount", "failureCount",
  "refreshIntervalMs", "retryIntervalMs", "settings": {"roomSoftCap",
  "roomHardCap", "overloadRoomLimit", "overloadLagThresholdMs",
  "overloadMemoryLimitMb", "overloadCooldownMs", "serverBusyRetryAfterMs",
  "roomUnavailableRetryAfterMs", "entitlementUnavailableRetryAfterMs"}},
  "recentEvents": [{"at", "type", "message"}]}}`.
  Operator-only internal status; the placement counters track `/getserver`
  outcomes, the entitlement counters track the bounded player-server cache, and
  the handoff counters/events track rebalancing and close-room outcomes. The
  load balancer polls the player server's internal `GET /getsettings` feed
  (same `kickbancode` shared secret as other internal calls) every 15 seconds
  and falls back to last-known/default values if it is unavailable; capacity
  caps and retry delays therefore take effect without restarting. The player
  server's admin-only `GET /adminobservability?uKey=...` aggregates this with
  realtime, image-server and player health into a sanitized read-only snapshot.
- `GET /closeroom?room=ROOM&code=JOINKEY` -> sent by the load balancer to a
  real-time server to disconnect an idle duplicate room claim and clear its
  in-memory caches. Active rooms (reported player count > 0) are never moved,
  rebalanced or closed; rebalancing only relocates empty rooms.

See [docs/protocols.md](../../../docs/protocols.md) for the full service topology
and the caller flows.
