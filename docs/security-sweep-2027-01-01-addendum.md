# AnonDraw security sweep 2 — 2027-01-01 addendum (issue #316)

Follow-up read-only review after the first sweep and its remediation. No
production files, permissions, services, database rows or firewall rules were
changed during this sweep. Secret values are deliberately omitted; the report
records paths, permissions, counts, hashes and non-reversible comparisons only.

## Scope and method

- Code reviewed: `origin/main` at `f34e359` (which contains the first-sweep
  fixes `04bb0d5`/`d2766e9`, the admin observability panel `4bd7b56` and the
  client pinch-zoom commit `8f49f22`), plus the Brightfox and
  simpleRealtimeBroadcast submodules. During the sweep local `main` advanced
  to `57830e0` ("Add admin runtime settings, capacity bypass controls and
  audit log"); that commit is not in production and was not part of this
  review.
- Production checked read-only over SSH: process/listener inventory, git HEAD
  (`8f49f22`), nginx config/headers, file permissions, cron/systemd, MySQL
  grants, logs/backup directory modes, Syncthing summary and public smoke
  checks. The production `config.json` is still mode `600`, 4,452 bytes, SHA-256
  `ddff32f4fcc1153d23ef5537d7e318d830fe1919fe56387c8cf4568d007df512`
  (unchanged from the post-remediation baseline).
- All service-to-service and workspace dependency audits were run in
  disposable containers (`yarn npm audit --no-deprecations --json`) for the
  client, image server, load balancer, player server, realtime server and
  Brightfox. No known vulnerability advisories were reported; the player
  workspace still reports a moderate deprecation notice for
  `crypto-js@4.2.0` (it remains required by `PlayerDatabase.js` for legacy
  SHA-256 handling).
- Local reproductions: a small disposable Node/canvas container was used for
  the PNG decode test and the actual `DrawTogether` class was used for the
  reserved-room-name test. No destructive requests were sent to production.

## Findings

### H1. Unauthenticated realtime crash via reserved room names (`__proto__`, `constructor`, …)

Evidence:

- Room names are accepted with only `^[a-z0-9_]+$` in both the load balancer
  (`src/server/loadBalancer/switch.js:16`) and realtime server
  (`src/server/realTime/scripts/Network.js:12,2940`). There is no maximum
  length and no reserved-property-name check. Names such as `__proto__`,
  `constructor`, `prototype`, `toString` and `hasOwnProperty` match.
- Realtime room caches are plain objects (`src/server/realTime/scripts/DrawTogether.js:11-13`
  for `layers`, `layersLoaded`, `layersLoading`, `nextLayerId`; also `drawings`,
  `paths`, `protectedRegions`, `clickableAreas`, `gameRooms`,
  `roomCleanupTimers`). For `room = "__proto__"` or `"constructor"`,
  `this.layers[room]` / `this.layersLoaded[room]` resolves an inherited
  `Object.prototype`/`Object` value instead of an own entry.
- The join flow calls `resolveLayerId(room, undefined)` at
  `Network.js:3065`; `getLayers()` then returns the inherited value and
  `resolveLayerId` executes `layers[0].id`, throwing
  `TypeError: Cannot read properties of undefined (reading 'id')`
  (`DrawTogether.js:128`). This happens inside the asynchronous load-balancer
  response callback without a try/catch. Only a `SIGTERM` handler exists in
  `src/server/realTime/anondraw.js`; there is no `uncaughtException` handler,
  so the realtime process exits.
- The load balancer does not block this path: `getServersFromRoom` only counts
  numeric values, so `__proto__` is not found as a real room; `getServerFromRoom`
  chooses the least-loaded server and `target.rooms["__proto__"] = 0` is a
  no-op on a plain object (`src/server/loadBalancer/scripts/Servers.js:159-189`).
  On the single production realtime server, `/isourroom` therefore returns
  `isours: true` for the same server.
- Local reproduction against the actual `DrawTogether` module printed
  `getLayers(__proto__) isArray: false`, and both `resolveLayerId("__proto__")`
  and `resolveLayerId("constructor")` threw
  `Cannot read properties of undefined (reading 'id')`.
- Any unauthenticated Socket.IO client can connect to public port `2556`,
  emit `changeroom` with one of these names, and kill the process; the
  supervisor restarts it, losing unsaved in-memory room drawings. It can be
  repeated.

Remediation:

1. Use null-prototype maps (`Object.create(null)`) or `Map` for every
   room-keyed cache in the realtime server, load balancer and helper modules.
2. Tighten room validation in both places to an explicit bounded grammar
   (for example `^[a-z0-9_]{1,64}$`) and reject reserved names or at minimum
   object-prototype keys (`__proto__`, `constructor`, `prototype`, `toString`,
   `hasOwnProperty`, `valueOf`). Do not rely on a denylist alone; the
   null-prototype storage is the primary fix.
3. Add regression tests that call `changeroom`/room helpers with these names
   and verify no throw and a clean validation error.
4. The load balancer's room reservation map should also use null-prototype
   objects so a requested room name cannot silently fail to reserve.

### H2. Unauthenticated PNG decompression bomb reaches the image server

Evidence:

- Any guest socket can send a `drawing` event of type `move` in mode `move`.
  `getMoveInfo` (`src/server/realTime/scripts/Network.js:241-261`) checks
  only coordinate bounds, the `data:image/png;base64,` prefix and a maximum
  string length (`MAX_MOVE_IMAGE_CHARS = 4000000`). It never parses the PNG
  header or checks the source image dimensions. Only mode `copy` requires
  Premium; mode `move` has no reputation/Premium gate.
- The drawing is cached in the room; when the room becomes idle (60 second
  cleanup) or reaches the save threshold, `Background.sendDrawings` sends the
  drawing list to `/drawings` on the image server
  (`Network.js:893-922`, `src/server/realTime/scripts/Background.js`).
- The image server decodes every `move`/`image` drawing's base64 PNG with
  `Canvas.loadImage(imageBytes)` before `TiledCanvas` applies its declared
  `width`/`height` checks (`src/server/imageServer/imageserver.js:644-659`;
  `TiledCanvas.js:620-682`). There is no intrinsic-dimension or decoded-pixel
  cap.
- Socket.IO's default maximum message size is 1 MB (realtime creates the
  server without overriding `maxHttpBufferSize` in `anondraw.js:21-23`). That
  still leaves ample room for a compression bomb.
- Local isolated verification in the image server container: a valid
  249 KB PNG declaring an 8000×8000 image (base64 ≈ 332 KB, well under the
  1 MB socket limit) was decoded by `canvas@3.2.5` into 256 MB of raw RGBA in
  approximately 312 ms. Larger headers or repeated images can exhaust the
  image-server process; the same room cache also retains the base64 blobs in
  realtime memory.

Remediation:

1. Validate source PNG structure and IHDR dimensions before accepting
   `image`/`move` drawings in realtime and again before `Canvas.loadImage` in
   the image server. Enforce a small intrinsic pixel/dimension cap (for
   example at most 4096 on either side and a documented pixel budget tied to
   `MAX_MOVE_PIXELS`).
2. Prefer re-encoding/normalizing accepted PNGs server-side or reject data
   that is not a canonical PNG; do not trust declared `drawing.width`/`height`
   for resource usage.
3. Add per-room/per-user image memory and count limits and tests covering
   oversized/decompression-bomb PNG headers.

### M1. Public `/social-card` endpoint is cheap to abuse for CPU exhaustion

Evidence:

- `GET /social-card` is proxied publicly from nginx to the image server
  (`/etc/nginx/snippets/anondraw-seo.conf:56-62`) and renders a 1200×630 PNG
  on demand (`src/server/imageServer/imageserver.js:239-255`). `title` and
  `subtitle` are caller-controlled up to 64/120 characters and are part of the
  cache key (`SocialCard.js:39,241-262`); the in-memory cache is capped at 100
  entries, so unique values force a fresh render and evict existing entries.
- Production smoke measurements (read-only) returned 200 with about 139 KB
  PNG responses; after the initial request (about 6.5 s, likely cold start),
  successive unique cards took about 0.15–0.22 s each. The nginx configuration
  contains no `limit_req`/`limit_conn` rules anywhere, and the image server has
  no application-level rate limit on this route.
- The image server is single-threaded and also serves `/chunk`, `/drawings`
  saves and `/status`; sustained unique card requests can starve real drawing
  traffic and consume CPU.

Remediation:

- Add nginx `limit_req`/`limit_conn` rules for `/social-card` (and other
  expensive public endpoints) and a server-side concurrency/queue cap.
- Restrict card rendering to canonical values derived from validated profile
  or room records, or at least avoid arbitrary title/subtitle cache churn;
  consider caching at the edge/CDN and bounding total render time.

### M2. Brightfox has unbounded authenticated uploads and incomplete response hardening

Evidence:

- Brightfox listens publicly on port `6552`. Any account with a valid AnonDraw
  JWT (open registration) can call `POST /plugins/new` and
  `POST /versions/new`. `main-as-module.js:27-28` applies a blanket
  `express.json({limit: "10mb"})` and `cors()` with no rate limiting or
  per-account quota.
- Plugin images are accepted up to 4 MB decoded (`pluginImages.js:67-101`)
  and versions accept `source` up to the 10 MB JSON limit
  (`routes/versions/new.js:100`). Plugins and versions can be created
  repeatedly, and the only cleanup is the small per-request rollback on write
  failure. This permits disk and database growth by any registered account;
  `plugins/update` can also replace images repeatedly.
- Live production headers observed: `/plugins/list` returns
  `Access-Control-Allow-Origin: *` and `X-Powered-By: Express`; successful
  `/plugin-images/<file>` responses (200, `Content-Type: image/png`) omit
  `X-Content-Type-Options: nosniff` (the 404 handler gets Express defaults).
  Image validation checks magic/header dimensions but does not fully decode or
  strip trailing/polyglot bytes, so uploaded files can contain extra content
  served from the Brightfox origin.
- The client plugin store uses `textContent` for plugin metadata (positive),
  but the server-side disk/quota and response-header gaps remain.

Remediation:

- Add per-account/IP rate limits and storage quotas for plugin creation,
  versions and image replacement; enforce a total storage budget with
  documented cleanup for unverified/orphaned files.
- Use route-specific body limits (not a blanket 10 MB JSON parser), validate
  and fully re-encode uploaded images or strip trailing bytes, and set
  `X-Content-Type-Options: nosniff`, CSP/frame headers and
  `X-Powered-By: disabled` (or remove the header).
- Restrict CORS on authenticated/mutating routes to allowed AnonDraw origins
  instead of `*`.

### M3. Legacy world-writable AnonDraw checkout and shared-host writable web roots

Evidence:

- The legacy checkout `/var/www/clients/client1/web13/anondraw` is 217 MB and
  contains 4,211 world-writable files and 644 world-writable directories,
  owned by `anondraw`/`charlie` (including mode `777` `.git` metadata and
  `.git/config`, and `src/config.json` mode `775`). Its `src/config.json` and
  `src/new_config.json` contain old mail/MySQL credentials; none matched the
  current production config values tested, but the files remain readable to
  other local accounts. `/var/www/clients/client1/web13/web` is a symlink to
  the old client dist.
- Enabled nginx sites only reference `/var/www/anondraw-next`; current node
  process working directories are all under `/var/www/anondraw-next`, so this
  legacy tree is not used by running services today.
- Across `/var/www/clients` there are 708 world-writable directories and 4,232
  world-writable files (other tenants' webroots/statistics and the legacy
  tree). Any local account or compromised co-hosted site can modify those
  files; the world-writable legacy `.git` hooks are a persistence risk if the
  tree is ever operated on again.
- In the current checkout, `src/server/playerServer/jwtsignkey.key` remains
  mode `664` (world-readable old key material; current services instead load
  the active key from `/etc/letsencrypt/live/direct.anondraw.com/private.key`
  and Brightfox's mode-640 `jwtsignkey.key`).

Remediation:

- Remove or archive the legacy `web13/anondraw` checkout after confirming no
  rollback needs it, rotate any legacy credentials that may still be active,
  and audit/fix world-writable modes and ownership in `/var/www/clients`
  together with the site owners (or isolate AnonDraw on its own host).
- Remove stale tracked key copies from the deployment and add a deployment
  check that rejects world-writable application trees and readable private
  keys.

### M4. Internal TLS certificate verification is effectively disabled

Evidence:

- Every internal HTTPS client passes `rejectUnauthorized: config.insecure`:
  `src/server/loadBalancer/switch.js:34`,
  `src/server/loadBalancer/scripts/Servers.js:287`,
  `src/server/playerServer/playerserver.js:123,194`,
  `src/server/playerServer/scripts/AdminObservability.js:224`,
  `src/server/realTime/scripts/Register.js:104,141,251`,
  `src/server/realTime/scripts/Background.js:44,146`,
  `src/server/realTime/scripts/Players.js:130`.
  Production config has `insecure: false`, so Node receives
  `rejectUnauthorized: false`, meaning certificates are not verified. This is
  the opposite of the documented meaning of `insecure` and the flag name.
- Nginx also uses `proxy_ssl_verify off` for all proxied player/image
  endpoints, and `discordHealthCheck.js:13-14` explicitly sets
  `rejectUnauthorized: false` for local checks. The active certificate SAN is
  only `direct.anondraw.com`, while internal hosts use `127.0.0.1`/service
  names, so simply flipping the flag would fail hostname verification until an
  internal certificate/CA or SNI setup is provided.
- Internal calls carry the drawcode, status/join passwords and control
  requests. Disabling verification removes protection against a local or
  on-path process/host spoofing an internal endpoint or intercepting those
  secrets; the shared host and absent firewall increase the realistic risk.

Remediation:

- Replace `config.insecure` with an explicit verification setting that defaults
  to verifying certificates and invert the existing call sites; provision a
  dedicated internal CA/certificate with the correct SANs (or connect through
  loopback HTTP/Unix sockets if acceptable for the threat model).
- Enable nginx `proxy_ssl_verify` with the internal CA where applicable and
  remove the explicit `false` health-check exceptions.
- Note: do not flip the current flag in production without updating the
  certificate/hostname setup first.

### L1. simpleBroadcast submodule crashes on reserved room names; unauthenticated if enabled

Evidence:

- `src/server/simpleBroadcast/libraries/simpleRealtimeBroadcast/main.js:3`
  uses `const rooms = {}`; `joinRoom` (`:11-19`) validates only string length
  5–20 and then does `if (!rooms[room]) rooms[room] = new Room(room); rooms[room].join(socket)`.
  A client whose first message is `constructor`, `__proto__`, `toString` etc.
  resolves an inherited property and throws `rooms[room].join is not a
  function` inside the WebSocket `message` handler, terminating the process.
  There is no authentication, room/connection cap or periodic empty-room
  cleanup (cleanup is only on socket close), and default `docker-compose.yml`
  publishes `0.0.0.0:7552:8080`.
- Production does not currently run this optional service: no process/listener
  or container on `7552`/`8080` was present during the sweep, so it is not a
  current production exposure. It is an upstream submodule defect and a risk
  whenever the optional compose service/local deployment is used.

Remediation: fix upstream (`Object.create(null)` or `Map`, reject reserved
names, bind to loopback or add auth, cap rooms/connections/clients, add
periodic cleanup and rate limits) and update the submodule pointer.

### L2. CI/action pinning and dependency coverage

Evidence:

- `.github/workflows/ci.yml:24,35,49,60` uses mutable major tags
  `actions/checkout@v4` and `actions/setup-node@v4` rather than commit SHAs.
  It has safe `permissions: contents: read`, no `pull_request_target`, and does
  not run a dependency audit.
- `.github/dependabot.yml` covers npm directories for client, imageServer,
  loadBalancer, playerServer and realTime, but not the `github-actions`
  ecosystem, the Brightfox submodule project, or simpleBroadcast (which also
  has no lockfile).
- Dependency audit results from this sweep were otherwise clean (see scope);
  plan removal/replacement of the deprecated `crypto-js` dependency once
  legacy SHA-256 verification is retired.

Remediation: pin actions to full commit SHAs, add Dependabot coverage for
actions and submodule projects, add a non-blocking/network-tolerant dependency
audit job, and add a lockfile for simpleBroadcast.

### L3. Wildcard CORS remains in image chunk responses

Evidence:

- `src/server/imageServer/scripts/ChunkFile.js:34,158,204` hard-codes
  `Access-Control-Allow-Origin: *` for empty, cached and disk chunk responses,
  overriding the allowlist set by `imageserver.js:199-210`. Chunk bytes are
  public drawing data, but the wildcard permits any website to read them and
  leaves the CORS hardening incomplete. Pass the request's allowlist result
  into the chunk responder and remove the wildcard.

### L4. Residual hygiene

- Tracked development keys/configs remain in git history and in the checkout;
  restrict/remove stale copies and consider secret scanning/pre-commit checks.
- Existing first-sweep items remain open as previously reported: Syncthing GUI
  `0.0.0.0:8384` and sync `22000` exposed, UFW/iptables permissive, SSH password
  auth/X11 forwarding enabled, the 165 GB backup archive and 24 GB old logs
  left in place, session `uKey` still persisted in `localStorage`, and
  mods/plugins still execute arbitrary JS in the page origin. These were not
  reclassified as new findings.

## Positive observations from this sweep

- Admin observability requires an admin session/role checked against MySQL,
  returns `Cache-Control: no-store`, sanitizes service status fields and omits
  credentials from errors.
- Brightfox plugin metadata rendering uses DOM text APIs; plugin route writes
  use UUID validation plus database ownership checks, and plugin image
  validation enforces magic types and maximum dimensions (aside from the
  quota/header issues above).
- The first-sweep production hardening is still present: config mode `600`
  with unchanged hash, private key/directory permissions, nginx headers/TLS
  settings, app-only MySQL grant, rotated control secrets, and no new public
  listeners beyond the pre-existing services (plus Syncthing/SSH).
- Workspace dependency audits found no known vulnerability advisories at the
  time of this review.

## Remediation update (2027-01-01)

Remediation for this addendum was implemented and deployed in `1ffcfce` (merged with `5bc5b46`), `ff30e32`, and `a240d0b`; Brightfox submodule `571e48d` and simpleRealtimeBroadcast submodule `4c63742` were updated and pushed.

- **H1/H2:** reserved room names are rejected (`RoomValidation.js`, 1-64 chars, prototype keys blocked) and realtime/load-balancer room maps use null-prototype maps. `move`/`image` PNG payloads are validated for IHDR dimensions/pixels in realtime and image server with sequential decode and per-request image/pixel caps.
- **M1:** `/social-card` accepts GET/HEAD only, has per-IP (20/min) and global (120/min) limiters plus nginx `limit_req` (`social_card_ip`, burst 10, status 429); production burst test showed 10×200 then 429.
- **M2:** Brightfox now enforces per-account write rate limits and storage/entity quotas (plugin/image/source/version limits), route-specific JSON limits, trailing-byte image validation, security headers, and an origin allowlist that returns 403 for disallowed browser origins.
- **M3:** legacy `/var/www/clients/client1/web13/anondraw` and a newly discovered legacy 12 GB `/var/www/clients/client1/web4/Anondraw` checkout were moved to the root-only pre-deployment backup; live `userimages` content (17,314 files) was restored to `/home/anondraw/userimages` and verified public 200. The remaining world-writable paths under `/var/www/clients` were corrected: 0 world-writable directories/files remain. The unused `playerServer/jwtsignkey.key` was removed and private home configs historically left readable were set to 600.
- **M4:** services now serve `fullchain.pem` when present; internal clients verify certificates using system roots plus `chain.pem` and each service's `clienthost` as TLS server name; nginx proxies use `proxy_ssl_verify on` with the system trust store and `proxy_ssl_name direct.anondraw.com`. Production internal/client checks verified 200 across all services and `/discord/linked-roles` no longer returns 502.
- **L1-L4:** simpleRealtimeBroadcast null-prototype map/cap pushed; CI actions pinned to commit SHAs with dependency audit and Dependabot actions/submodule coverage; image chunk CORS wildcard removed; `crypto-js` removed from player server dependencies. Workspace tests: 347 passed.
- **Additional remediation discovery:** the legacy web4 config contained live production MySQL, Mailgun, legacy Imgur, load-balancer join and player kickban secrets and was readable across local accounts. The tree was moved to root-only storage; production MySQL app password, LB join key and player kickban key were rotated and verified; old MySQL password is rejected. The Mailgun API key and legacy Imgur account password still require rotation at their providers (they cannot be rotated from the host).
- **Production verification:** production checkout `a240d0b`; config `600 anondraw:anondraw`, 4,485 bytes; public home/collab/social-card/profile/sitemap/userimages 200; Discord health check healthy; LB/realtime registry healthy; legacy trees absent. First-sweep residual items (Syncthing binding, firewall/SSH auth, old backup/log retention, session/mod trust model) remain unchanged.
## Security sweep 3 addendum (2027-01-01)

A third sweep covered the realtime drawing protocol, player upload/social endpoints, public image compute endpoints, the newly merged MCP/shared-session/shape code, clickable canvas targets and client share rendering. Findings were fixed and deployed in `71a6e29` (merged with concurrent `da9e5d1`/`43c91c0`/`164c875`/`98c62f7` in `614b66c`) and `55670ff`; Brightfox submodule updated to `9949a41`.

- **Realtime resource exhaustion and input throttling:** path strokes are capped at 4,096 points; each room caps pending unsaved parts at 50,000; each socket has a rolling drawing-event budget weighted by fill rects/move/image/shape point count; client-sent `drawing.type="path"` is rejected (server paths are produced only via `sp`/`pp`/`ep`); Socket.IO handshakes are limited to 120/min per client IP; `isMyOldIpBanned` validates IP-like input and is throttled per socket; `addDrawing` rejection is returned to clients instead of broadcasting unpersisted drawings.
- **Unsafe clickable targets and share HTML:** shared `SafeUrl.normalizeClickableTarget` only permits bounded `x,y` coordinates or `http(s)` URLs and is enforced on the player and realtime servers; the client rejects non-http(s) targets before `window.open` and renders Imgur share URLs with DOM APIs and URL validation instead of `innerHTML`.
- **Public image and player abuse limits:** `/randomdrawing` is limited to 30/min per IP and 180/min globally (HTTP 429 + `Retry-After`); `sharepicture`/`entercontest`/`saveemote` have per-account and per-IP upload limits; posts/comments/likes/friends/clickable changes have per-account limits; `/checklogin` and `/getJWT` are rate-limited; sitemap chunk indexes are capped at 1,000 and list offsets at 10,000; internal `/isbanned` calls with the shared kickban key bypass the public IP limiter; kickban/chat-history secret checks use constant-time comparison; `/logout` reports shared-session store failures instead of claiming success.
- **Merged-feature hardening:** Discord interaction signatures now require timestamps within ±5 minutes; Brightfox plugin upvotes use the shared write policy (120/hour/account); MCP tool lookup uses a null-prototype map and own-property checks; shape drawings consume the realtime drawing budget by point count.
- **Verification:** production deployed at `55670ff` with backup `/root/anondraw-backups/pre-security-sweep3-20270101-181450`; Brightfox `9949a41`; client rebuilt `55670ff-myd97jl4`; public home/collab/social-card/profile/1/sitemap/userimages 200; MCP initialize 200/GET 405; Brightfox headers/CORS verified; internal TLS calls player/LB/image/realtime 200; Discord health check healthy; full test suite **387 passed**.
- **Residual:** first-sweep infrastructure items remain unchanged (Syncthing GUI/sync publicly reachable, UFW inactive, SSH/firewall hardening, old backups/logs, localStorage session and mod trust model). Manual rotation of the Mailgun API key and legacy Imgur password is still pending.

## Security sweep 4 addendum (2027-01-01)

A fourth sweep reviewed the merged gradient/bucket-fill and symmetry-guide changes, image-server rendering, canvas chunk allocation, chat auto-links and remaining drawing edge cases. Findings were fixed and deployed in `aae8fa0`, `555ec27` and `7cfddbe` on top of concurrent `0a47631`.

- **Canvas chunk explosion / render DoS:** drawing validators bounded pixel area but not bounding-box span, while the image server's `TiledCanvas` allocated one 1024×1024 canvas (~4 MB) per chunk in a drawing's bounding rectangle. Extreme coordinates, far-apart fill rectangles, thin shapes/gradients, scattered blend/spray dabs and symmetry copies could allocate thousands of chunk canvases from one drawing or save. Added shared `src/common/CanvasChunkBounds.js`: the realtime server rejects drawings whose rendered footprint (including mirrored symmetry copies) touches more than 64 chunks, and gradient/blend/spray drawings consume the realtime drawing budget by complexity. The image server groups each layer's drawings into chunk-bounded render batches, skips invalid/oversized drawings before rendering, and `TiledCanvas` executes only claimed chunks with a per-canvas cap and a 64-chunk fallback-region guard. Image/realtime Dockerfiles copy the shared helper.
- **Chat auto-link scheme hardening:** chat URL auto-links now parse with `URL()` and only allow `http`/`https` targets (falling back to `#` for other schemes), with `rel="noopener noreferrer"` on external links.
- **Deployment incident/lesson:** the initial image-server require path for the new helper was wrong (`../../common` instead of `../../../common`); because unit tests mocked the module id, this only appeared in production. Fixed in `555ec27`, added a real path-resolution assertion to tests, recovered the image service and replaced a stale crash-looping forever image monitor. Concurrent symmetry deployment `0a47631` then landed; `7cfddbe` added symmetry-copy accounting to the chunk footprint across realtime and image rendering.
- **Verification:** local full suite **402 passed**; production HEAD `7cfddbe` (client manifest `0a47631-mydbm7ey`, server-only follow-ups), backup `/root/anondraw-backups/pre-security-sweep4-20270101-181609`, public `/` and `/collab` 200, `/mcp` GET 405, internal image `/status` healthy, all service listeners up, config and Brightfox key hashes/permissions unchanged. Residual first-sweep infrastructure items and manual Mailgun/Imgur credential rotation remain pending.

## Security sweep 5 addendum (2027-01-01)

A fifth sweep reviewed the merged overview-tile, remember-me session, private-message presence and symmetry changes plus realtime drawing queues, session management and image-server persistence. Findings were fixed and deployed in `db6a8a5` on top of concurrent `3751743`.

- **Realtime drawing queue/save hardening:** drawing payloads are restricted to explicit per-type field allowlists before broadcast/persistence (stops extra properties such as fake `points` or untrusted image data), pending room queues have a 16 MB byte budget, malformed/empty points cannot reduce parts accounting, save batches are capped to 6 MB to fit the image-server request limit, path finalization is chunk-bounded and only broadcasts `ep` when accepted, redo results propagate failure and redo stacks are capped, and changeroom permission callbacks reject results from replaced sessions while capacity is rechecked before joining.
- **Session and account hardening:** remember-me restores rotate both `uKey` and `rememberToken` (old tokens are rejected), store-unavailability returns retryable errors instead of deleting client tokens, account/IP bans are enforced on login/reset/remember, revocation failures are handled/awaited during reset and kickban (including IP-ban target user ids), and password resets deactivate every active reset code for the email. Discord OAuth link state is encrypted/opaque with a browser-binding `HttpOnly`/`Secure`/`SameSite=Lax` cookie and rejects cross-browser or tampered callbacks. `/vote` verifies current-contest entry membership and is rate-limited per account.
- **Image/persistence reliability and overview DoS bounds:** chunk writes are atomic (temp + rename), corrupt chunk decode errors are contained, `TiledCanvas` uses own-property type/stamp lookups with exception containment, and save locks time out. Overview tile generation limits active occupancy scans, root/render queues and per-root build work; invalidations are awaited before save completion, mark files as invalidating so requests do not serve stale tiles, bound generation tracking and commit staged renders atomically. `ChunkFile` cache reads capture invalidation versions so stale reads cannot repopulate the cache. New private room names use 16 cryptographic random characters; image `/tiles`/`/layers` metadata reads are rate-limited; load-balancer synthetic room reservations are capped.
- **Verification:** local full suite **435 passed** after rebasing onto current main and updating Paint.js to `153e719`; production HEAD `db6a8a5`, client build `db6a8a5-mydhbb5z`, backup `/root/anondraw-backups/pre-security-sweep5-20270101-210115`, public routes 200, image `/status` overview stats healthy, all service listeners up, config/Brightfox key hashes unchanged. Residual first-sweep infrastructure items, Mailgun/Imgur rotation, old short private-room names and unthrottled base `/chunk` reads remain documented residual tradeoffs.