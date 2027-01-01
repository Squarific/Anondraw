# Switch api

This is the load-balancer API used by real-time servers and clients. The
authoritative implementation is `switch.js` and `scripts/Servers.js`. All
endpoints are HTTPS under the load balancer's configured port; `/update` accepts
POST JSON (preferred) or legacy GET query parameters.

## Query to find a server

`GET /getserver?room=ROOM[&specificoverride=true][&maxoverride=true]`

Returns a server that has the room or reserves the room on the least-loaded
server.

Success: `{"server": "host:port"}`

Errors:

- `{"error": "No server available!"}` if no server is registered
- `{"error": "You did not provide the required room query"}` if `room` is absent
- `{"error": "Room names should only contain lowercase letters, numbers and _"}`
  if the room does not match `/^[a-z0-9_]+$/i`
- capacity errors when the room is full unless an override is supplied

The returned `server` is a `host:port` value; clients connect using HTTPS and
Socket.IO websocket transport.

## Register a server

`GET /register?key=JOINKEY&url=YOURHOST:YOURPORT`

Registers a real-time server and returns its id. Re-registering the same URL
resets its room map/load and returns the existing id.

Success: `{"success": "Registered", "id": "SOMEID"}`

Failure: `{"error": "..."}` (for example a wrong key or missing `url`).

Remember `id` for updates. Keep the exact registered `url`; the load balancer
returns it to clients.

## Update

Preferred:

`POST /update` with `Content-Type: application/json` and body:

```json
{
  "id": "YOURID",
  "rooms": {"main": 12, "user_42": 1},
  "activity": {
    "main": {"drawingSince": 1700000000000, "lastDrawingAt": 1700000060000}
  }
}
```

Legacy compatibility is still supported:

`GET /update?id=YOURID&rooms=<JSON>[&activity=<JSON>]`

`rooms` maps room names to current connected player counts. `activity` is an
optional object mapping room names to coarse drawing session timestamps.
`drawingSince` is when the current drawing session started and
`lastDrawingAt` is the latest accepted drawing input. Both are epoch
milliseconds and `lastDrawingAt` cannot be earlier than `drawingSince`.
The POST body is limited to 1 MiB.

Success: `{"success": "Player count updated"}`

Failure: `{"error": "No server with this id"}`, or a rooms/activity JSON
parsing or validation error.

Update every time the room counts change, while drawing activity is changing
(at most every 15 seconds) and at least once every 120 seconds; registrations
expire after 140 seconds without an update. Real-time servers coalesce updates
while one request is in flight and send the latest snapshot afterward.

## Other endpoints

- `GET /getgameroom[?maxoverride=true]` -> `{"room":"game_xxxxxx","server":"host:port"}` or an error. Reserves an open public game room or creates one.
- `GET /isourroom?room=ROOM&id=SERVERID` -> `{"isours": true|false}`. Used by real-time servers before allowing a socket into a room.
- `GET /getrooms` -> `{"rooms": {"room": count, ...}, "activity": {"room": {"drawingSince": ms, "lastDrawingAt": ms}, ...}}`. Aggregated counts and recent drawing activity with `private_` rooms omitted.
- `GET /status?pass=STATUSPASSWORD` -> `{"servers": [...]}`. Operator-only internal status.
- `GET /closeroom?room=ROOM&code=JOINKEY` -> sent by the load balancer to a real-time server to disconnect a room and clear its in-memory caches.

See [docs/protocols.md](../../../docs/protocols.md) for the full service topology
and the caller flows.
