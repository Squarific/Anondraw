# AnonDraw security sweep — 2027-01-01

This report covers issue #316: a read-only security review of the AnonDraw
codebase and the production host. No production configuration, permissions,
data, services or firewall rules were changed during this sweep. Secret values
are intentionally omitted; only permissions, counts, locations and comparisons
are recorded.

## Scope and method

- Codebase: `origin/main` at `bd08abc` (`feature/moderation-ui`), plus the
  Brightfox server submodule and the client/server code paths around accounts,
  sessions, drawing, images, the load balancer, Discord and the plugin store.
  The server files audited are identical to the parent commit `7ef70ce`.
- Production: `/var/www/anondraw-next` on the shared production host, checked
  over SSH with read-only commands (process/listener inventory, nginx
  configuration, file permissions, cron/systemd, MySQL grants/accounts,
  certificate metadata, log sizes/markers and Syncthing configuration).
  Production git HEAD was `bd08abc` with expected local config/build diffs and
  a locally modified Brightfox signing key.
- Out of scope for live testing: brute-force attacks, destructive requests,
  write tests against production, dependency registry CVE checks for every
  workspace, and phone-home/third-party verification. A `yarn npm audit` run
  for the player server workspace reported only a moderate maintenance
  advisory for `crypto-js` (no known CVE advisories in that workspace at the
  time of review); automated dependency auditing should still be enforced in
  CI across every workspace.

Severity labels: **Critical** = immediate confidentiality/integrity risk or
trivial account/system takeover; **High** = serious exposure or privilege
boundary failure; **Medium** = actionable hardening with realistic abuse;
**Low/Info** = hygiene and defense-in-depth.

## Executive summary

The highest-risk issues are production-host permission and data-handling
problems rather than a single remotely exploitable bug in a route handler:

1. **The production JWT signing secret and every Let's Encrypt private key are
   exposed to local users; the live/archive directories and JWT key are also
   writable by any local user.** The shared JWT secret is the `private.key`
   file used by both the player server and Brightfox.
2. **Approximately 168 GB of full database dumps (3,016 files) are
   world-readable in `/home/anondraw/backups`**, and roughly 24 GB of old
   world-readable service logs contain room chat, private messages, emails and
   historical session tokens. Syncthing exposes that backup directory and a
   public GUI/sync listener.
3. **The `anondraw` MySQL account has `GRANT ALL PRIVILEGES ON *.*`**, not
   grants limited to the `anondraw` database.
4. **Account/session security is weak by modern standards**: unsalted
   single-round password hashing, a reusable client-side credential stored in
   `localStorage`, `Math.random()` session/reset tokens, no login/register/reset
   rate limiting, credentials in GET query strings, and a public `/status`
   endpoint that returns live session tokens behind a 6-character shared
   secret.
5. **The host has no network firewall, exposes internal control endpoints on
   public interfaces and allows SSH password authentication.** The
   unauthenticated load-balancer `/update` endpoint is a concrete example of
   an internal control endpoint that needs authentication.

The application code itself has several good controls: SQL queries are
parameterized, the new SEO/rendering paths escape user text, DOM views use
`textContent` for user content, the Discord bot verifies Ed25519 signatures
over the raw body, Discord OAuth state is random/one-time/TTL-bound, and
sensitive production config/session files are mode 600. Those positives are
listed at the end.

---

## Critical

### C1. Production TLS keys and the shared JWT signing secret are world-readable and world-writable

Evidence:

- On production, `/etc/letsencrypt/live` and `/etc/letsencrypt/archive` are
  mode `777` (`root:root`), archive subdirectories are `755`, and archived
  `privkey*.pem` files (including active `www.anondraw.com`,
  `direct.anondraw.com`, `anondraw.com` and `charlie.anondraw.com` keys) are
  `root:root 644` (world-readable). Certificates for other domains hosted on
  the same shared host are in the same tree.
- `/etc/letsencrypt/live/direct.anondraw.com/private.key` is a regular file
  `root:root 777` (world-readable and world-writable), not protected by a
  private directory.
- The player server loads `config.permfolder + '/private.key'` as its HS256
  JWT HMAC secret (`src/server/playerServer/playerserver.js:20-22`). Production
  `permfolder` is `/etc/letsencrypt/live/direct.anondraw.com`.
- Brightfox also uses a `jwtsignkey.key` file as the same HS256 signing key for
  plugin authentication (`src/server/brightfoxServer/libs/Brightfox-server/routes/plugins/list.js:10-26`,
  `.../routes/plugins/new.js:10-12,93`, `.../plugins/update.js:9-11,98`,
  `.../plugins/my-plugins.js:10-12,43`, `.../plugins/upvote.js:8-10,49`,
  `.../versions/new.js:8-10,63`). Production's Brightfox working copy has
  modified `jwtsignkey.key` to the same key material as the live
  `private.key` (`git status` showed `M jwtsignkey.key` in the submodule).
- `/var/www/anondraw-next/src/common/certs/{private.key,privkey.pem,cert.pem}`
  are also mode `664` (`anondraw:anondraw`) even though production runtime
  reads `/etc/letsencrypt/live/direct.anondraw.com`; they are leftover copies.

Impact:

- Any local account or compromised service on the shared host can read every
  hosted domain's TLS private key. That enables TLS impersonation/MITM against
  those domains and decryption where RSA key exchange or captured sessions are
  relevant.
- Any local user can overwrite the JWT HMAC secret (or replace files/symlinks
  in the `777` directories) and wait for the next player/Brightfox restart to
  have both services accept attacker-forged tokens. Even without waiting,
  reading the secret allows forging valid HS256 tokens for arbitrary user
  UUIDs. `GET /plugins/list` publicly exposes plugin owner UUIDs, and the
  plugin API trusts the JWT `uuid` claim as the authenticated account.
- World-writable `/etc/letsencrypt/live` and `/archive` also allow certificate
  and certbot state tampering.

Remediation:

1. Immediately restrict the entire certificate tree: `chmod 700
   /etc/letsencrypt/live /etc/letsencrypt/archive` (and appropriate subdirs),
   `chmod 600` on private keys, or let certbot manage `700`/`600`; use
   `nginx -t` and a reload after verifying nginx (master runs as root) can read
   the certs.
2. Stop sharing the TLS/JWT key. Create a dedicated random 32+ byte JWT secret
   in an application-owned file (`0600 anondraw:anondraw`) outside
   `/etc/letsencrypt`; update player server and Brightfox to use it. Keep
   Brightfox `jwtsignkey.key` mode `600` and removed from the git tree.
3. If the host has had other untrusted local users or this state predates the
   review, treat the JWT secret and affected TLS keys as compromised: rotate
   the JWT secret and reissue affected certificates (or at minimum the
   AnonDraw certificates) after tightening permissions.
4. Remove unused `/var/www/anondraw-next/src/common/certs` copies or restrict
   them to `0600` if any local workflow still needs them.
5. Add deployment checks that fail if any private key is group/world readable
   or writable.

### C2. World-readable full database backup archive (168 GB) and exposed Syncthing

Evidence:

- `/home/anondraw` is `755`; `/home/anondraw/backups` is `775`.
- That directory contains **3,016 `.sql` files totaling approximately 168 GB**,
  all `root:root 644` (world-readable), with names spanning `2018-04-13`
  through `2026-11-08` (for example, a 75 MB dump from 2026-11-08 and many
  earlier full dumps). These are full database dumps, not redacted exports; the
  schema documented in `docs/database.md` includes user emails and password
  hashes, private messages, password-reset records, Discord links, role/badge
  data, reports, regions and plugin/store data.
- `/home/anondraw` also contains world-traversable `backups_websites`,
  `staging` and other directories. Other shell accounts on this shared host
  (`charlie`, `discordbot`, `web17`, `anondrawops`, legacy service accounts)
  can traverse `/home/anondraw` and read the dumps.
- Syncthing runs as `anondraw` and shares:
  - `Database` (`sendonly`) pointing at `/home/anondraw/backups`
  - `Images` (`sendonly`) pointing at `/home/anondraw/images`
  - `Default Folder` (`sendreceive`) pointing at `/home/anondraw/Sync`
  Syncthing's GUI is bound to `0.0.0.0:8384` and the sync listener to `22000`,
  both publicly reachable. The GUI requires authentication (`/rest/system/status`
  returned 403 without credentials) and has a bcrypt password, but it is an
  unnecessary internet-facing admin surface for a server holding backups.
- `ufw` is inactive and iptables defaults to `ACCEPT`, so these ports are not
  filtered.
- The newer root-only backup directory `/root/anondraw-backups` (`root:root
  700`) is a better pattern; the problem is the legacy home-directory archive
  and the Syncthing exposure.

Impact:

- Any local user/service compromise yields the complete historical and
  near-current database contents: password hashes (which are unsalted and fast
  to crack), private messages/room chat, emails, Discord links, ban reports and
  account metadata.
- The 168 GB archive plus 24 GB of logs also creates disk-exhaustion and backup
  management risk.
- Syncthing sync credentials/devices and the GUI become an additional remote
  attack path; if a synced device or GUI password is compromised, the synced
  folders are exposed or writable.

Remediation:

1. Move backups out of `/home/anondraw` into a dedicated root-only directory
   (or encrypted storage) with `0700` directory and `0600` files; encrypt
   off-host backup copies and control access to the encryption key.
2. Delete obsolete world-readable dumps after verifying no retention/legal
   requirement applies; keep a documented retention schedule. Audit the whole
   `/home/anondraw` tree for other readable backups and staging copies.
3. Restrict Syncthing: remove the public GUI binding (bind to `127.0.0.1` and
   use an SSH tunnel/VPN), firewall `8384` and `22000` to trusted admin IPs or
   disable Syncthing if backup sync is replaced. Review configured remote
   device IDs and folder sharing; if the backup folder remains synced, keep it
   send-only from an already encrypted source and do not sync credentials.
4. After cleanup, rotate the MySQL application password and consider rotating
   other credentials present in old backup dumps (Discord bot tokens, webhook
   URLs, mail keys) because old dumps exposed them to local users.

---

## High

### H1. MySQL application account has global `ALL PRIVILEGES ON *.*

Evidence:

- `SHOW GRANTS FOR 'anondraw'@'localhost'` returned
  `GRANT ALL PRIVILEGES ON *.* TO 'anondraw'@'localhost' ...` (no `WITH GRANT
  OPTION`).
- `mariadb` is 10.11.14 on Ubuntu 24.04, `bind-address` is `127.0.0.1` (good),
  root uses `unix_socket` (good), but the server has many legacy accounts
  (`wordpress`, `phpmyadmin`, `roundcube`, `ispconfig`, `pluginmods`,
  `pixelgame`, `anondrawcharlie`, `scuttlers`, `jury`) alongside `anondraw`.
- Both player server and Brightfox use `multipleStatements: true` on their
  MySQL pools (`src/server/playerServer/playerserver.js:29-36` and
  `src/server/brightfoxServer/libs/Brightfox-server/main-as-module.js`), which
  increases the blast radius of any future query injection.

Impact:

- A compromise of the Node application or its config gives full control of
  every MySQL database on the shared host, including unrelated sites and
  credentials, plus global administrative privileges (including file
  operations/metadata depending on MariaDB's grant/plugin behavior). There is
  no isolation between AnonDraw and other hosted applications.

Remediation:

1. Replace the global grant with database-scoped privileges, for example
   `GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP ON
   anondraw.* TO 'anondraw'@'localhost'` as required by migrations, then
   `REVOKE ALL PRIVILEGES ON *.*`/recreate the account. Verify migrations and
   runtime work with the narrower set, then rotate the DB password and update
   the mode-600 production config.
2. Review/remove or lock unused legacy database accounts; enforce least
   privilege for each remaining site/database. Audit `mariadb.sys` (empty
   authentication string, local-only grants) and any anonymous/default
   accounts.
3. Consider setting `multipleStatements: false` and splitting the few
   multi-statement queries (editPost/editComment) so a future injection cannot
   stack statements.
4. Keep MySQL bound to localhost; no local firewall currently protects it, so
   ensure the bind address stays loopback-only.

### H2. Sensitive data is written to world-readable service logs; old logs are 24 GB

Evidence:

- `/home/anondraw/.forever-next` (directory `755`) and its logs are
  `anondraw:anondraw 664` (world-readable). Observed current logs:
  - `player.log` contained 6 `[SEND MESSAGE]` records (private message text
    logged at `src/server/playerServer/playerserver.js:2648`) and `[REGISTER]`
    email logging in `PlayerDatabase.js:1931`.
  - `realtime.log` contained 259 `[CHAT]` records; chat/emote content is logged
    at `src/server/realTime/scripts/Network.js:1424,1441`.
  - `image.log` contained a `Wrong drawcode` record; the image server logs the
    **real** drawcode secret when a request supplies a wrong one at
    `src/server/imageServer/imageserver.js:449`:
    `console.log("Wrong drawcode", drawcode, parsedUrl.query.drawcode)`.
  - `Network.js:3571` logs `socket.uKey` when a clickable area is created;
    this is a live session credential. Old `.forever` logs contain many
    historical `uKey=` and chat records.
- `/home/anondraw/.forever` is about **24 GB** of old world-readable (`664`)
  logs with no apparent rotation; old logs include thousands of chat records
  and session tokens. Current active-session scan found 0 of the 3 active
  tokens in current logs/current nginx logs, so the leak is historical/any new
  event using the logging paths, not a claim that every active token is
  currently in logs.
- `/var/log/nginx/access.log` is `www-data:adm 640` (better) but the default
  combined format includes query strings; it contained historical `uKey=`
  entries from `/discord/oauth/start`/badge calls.
- `discord-health.log` is `664`; run scripts are `755` (readable but not
  writable).

Impact:

- Any local user or compromised service can read private message content,
  room chat history, email addresses, historical session tokens and the image
  server draw secret (which controls image drawing/layer writes). The drawcode
  secret in `image.log` is especially actionable because it is logged on every
  unauthenticated wrong-drawcode attempt.
- 24 GB of unrotated logs risks disk exhaustion and makes incident response
  and data-retention compliance harder.

Remediation:

1. Change service log directories/files to `0700`/`0600` and set a restrictive
   umask in service supervisors; restrict `/home/anondraw` to `700` or at least
   protect log/backup subdirectories. Add logrotate with retention/size caps
   and purge old `.forever` logs after checking retention needs.
2. Remove or redact sensitive log statements:
   - never log private message text (`playerserver.js:2648`), room chat/emotes
     (`Network.js:1424,1441`), emails (`PlayerDatabase.js:1931`) or session
     tokens (`Network.js:3571`);
   - never log the configured drawcode; log only that authentication failed
     (`imageserver.js:449`).
3. Stop logging query strings in nginx access logs for paths that may contain
   tokens (`uKey`, OAuth `code`/`state`), or move credentials out of URLs
   (see M2). Ensure health-check scripts do not echo secrets.
4. Rotate the image drawcode and review whether any old session credentials
   need forced invalidation after log clean-up.

### H3. Public player `/status` endpoint leaks active sessions behind a 6-character shared secret

Evidence:

- `GET /status?pass=...` on the public player port (`4552`) returns
  `JSON.stringify(sessions.loggedInUsers)` (`src/server/playerServer/playerserver.js:3100-3107`).
  Each session record contains the account email and the live `uKey` session
  token (see `Sessions.addSession` in `src/server/playerServer/scripts/Sessions.js:147-165`).
- The check is a direct string comparison against `statuscode` from config
  (`playerserver.js:3101-3104`), with no rate limit or lockout and no
  requirement for POST/header/body authentication.
- Production player and load-balancer `status` secrets are both 6 characters
  long and share the same configured value. Other internal secrets are 24-25
  characters, so this one is an outlier. Common-word guesses did not match in
  this review, but 6 characters is still far below acceptable entropy for a
  secret that grants session takeover and cannot be rate-limited.
- The load-balancer `/status` and realtime `/status` endpoints likewise return
  operational metrics behind the same shared status secret.

Impact:

- Anyone who guesses/obtains the status secret can enumerate all active users'
  emails and session `uKey`s, then call authenticated endpoints (profile,
  private messages, posting, admin-visible actions if an admin is online) as
  those users. Because sessions use sliding 30-minute expiry, active tokens
  rotate, but a single successful guess yields immediate account takeovers.

Remediation:

1. Remove `uKey` and emails from `/status`; expose counts/health only. If an
   operator needs details, require authenticated admin access or a separate
   local-only endpoint.
2. Replace the 6-character shared secret with a long random secret and move
   status auth out of the query string (header or mutual TLS/local-only bind).
3. Add rate limiting and alerting on failed status auth attempts; rotate the
   current status secret and invalidate active sessions if exposure is
   suspected.
4. Apply the same restriction to the load-balancer and realtime `/status`
   endpoints (local bind / firewall).

### H4. Password, session and reset-token handling is weak and exposes reusable credentials

Evidence:

- Passwords are hashed with a single unsalted SHA-256 operation on the
  client-side hash (`SHA256(pass).toString()` in
  `src/server/playerServer/scripts/PlayerDatabase.js:1486,1514,1895,1920`).
  There is no salt, work factor, or pepper. The client itself pre-hashes the
  password and sends that value (`src/client/src/scripts/Account.js:617,661`),
  so the client hash is itself a reusable credential: the server accepts
  `/<login>?pass=<clientHash>` directly.
- `Account.js` stores `drawtogether-mail` and `drawtogether-pass` in
  `localStorage` (lines 571, 609, 653) and automatically logs in with them
  when the session expires (lines 717-718, 755-756). Any XSS, malicious
  browser extension or installed mod can read and replay that credential.
- Login, registration, reset, forgot and status calls use GET query parameters
  (`Account.js:617,661`; `playerserver.js` route handlers at 2175, 2218, 2252,
  2288). Query strings leak via browser/proxy/intermediary logs, and the
  production nginx access log already records URL queries.
- Session tokens and reset codes use `Math.random()` in non-cryptographic
  generators:
  - `Sessions.js:12-20` (`uKey`, 32 chars, `Sessions.addSession`);
  - `playerserver.js:348-356` (`randomString`, also used for image IDs and
    16-character password reset codes at `playerserver.js:2194`).
- Password-reset codes are stored raw in `forgotkeys` (`PlayerDatabase.js:1427-1430`),
  remain valid for 24 hours (`PlayerDatabase.js:1467`), and only have a
  30-second per-IP forgot throttle (`playerserver.js:2178-2194`). Reset
  invalidates existing sessions after use and marks the code inactive, which
  is good, but the code generator and storage are weak.
- No rate limiting/lockout is present for `/login`, `/register`, `/reset`, or
  `/status` (the player server only has small in-memory rate limiters for chat
  messages and feedback; see `playerserver.js:315-337, 2178`). Registration is
  open and does not verify email ownership.
- Production password hashes sit in world-readable historical backups (C2),
  making offline cracking of unsalted SHA-256 trivial once a dump is obtained.

Impact:

- Credential stuffing/brute force against `/login`; offline cracking or
  pass-the-hash reuse if a client hash or backup dump is obtained; XSS/mod
  compromise of any user's account; predictable tokens if the PRNG state is
  reconstructed; reset-code replay within 24 hours after database leak.

Remediation:

1. Move to a memory-hard salted password hash (Argon2id, bcrypt or scrypt) with
   proper parameters; rehash on next login. Do not accept a client-side hash as
   the password; send the password over HTTPS via POST/body and hash server
   side. If keeping client-side hashing for legacy reasons, still apply a
   server-side salted KDF and never treat the client hash as reusable.
2. Stop storing the password/pass-hash in `localStorage`; rely on a short-lived
   session token in an `HttpOnly`, `Secure`, `SameSite=Lax/Strict` cookie (or
   header) and re-authenticate when it expires. At minimum, never persist the
   password hash automatically.
3. Use `crypto.randomBytes`/`crypto.randomUUID` for session tokens, reset
   codes and security-sensitive IDs; store reset-code hashes with short TTL
   (e.g. 15-60 minutes), one-time-use and rate limits.
4. Move all credential-bearing endpoints to POST/JSON/body auth; add per-IP
   and per-account rate limiting/lockout with audit logging for login,
   register, reset, forgot, status, kickban, appeals and report endpoints.
5. Invalidate existing sessions after the change if password-hash or token
   handling was exposed.

### H5. No host firewall and internal control-plane endpoints exposed on public interfaces

Evidence:

- `ufw status` is inactive; iptables policies are `ACCEPT`.
- Public (`0.0.0.0`/`*`) listeners include SSH 22, nginx 80/443, player 4552
  and message Socket.IO 2552, image 5552, realtime 2556, load balancer 3552,
  Brightfox 6552, Syncthing GUI 8384 and Syncthing sync 22000. MySQL (3306)
  and several other local services are loopback-only.
- The player server, image server, load balancer, realtime server and
  Brightfox all expose internal control endpoints on those public listeners:
  - player: `/status` (H3), `/kickban`, `/savechatmessage`,
    `/getroomchathistory`, `/isbanned`, `/appealinfo`, `/appealban`,
    `/analytics/events`, admin endpoints;
  - image: `/drawings`, `/layers` POST, `/status` (shared drawcode; `/drawings`
    logs the real drawcode on mismatch — H2);
  - load balancer: `/update` (H6), `/register`, `/status`, `/getserver`,
    `/getrooms`;
  - realtime: `/closeroom`, `/status`.
- The architecture intentionally lets browsers connect directly to the
  realtime/image/player/load-balancer ports in production
  (`src/client/src/scripts/DrawTogether.js:378-380`); the issue is not that
  those client-facing ports exist, but that control paths share the same
  public sockets without network filtering, and internal-only services
  (Syncthing) are exposed too.
- SSH is publicly reachable with `passwordauthentication yes`,
  `permitrootlogin without-password`, `x11forwarding yes`, `maxauthtries 6`;
  the host has multiple shell-capable accounts (`anondraw`, `charlie`,
  `discordbot`, `web17`, `anondrawops`, and service accounts) and
  `anondrawops` has passwordless sudo. `fail2ban` protects sshd only (active
  with 4 currently banned IPs, 596 total bans at review time).

Impact:

- Every control endpoint is directly reachable from the internet, increasing
  brute-force/exploit surface and bypassing any nginx/reverse-proxy controls.
  A single leaked or weak control secret (status secret, drawcode, kickban) is
  immediately usable. Local shared-host exposure and SSH password auth raise
  the risk of lateral movement and server compromise.

Remediation:

1. Enable a default-deny host firewall (or provider security groups). Allow
   80/443 and 22 (preferably restricted to admin IPs), and only the
   ports/protocols the browser clients genuinely require. Block 8384/22000
   from the internet.
2. Bind internal control services to `127.0.0.1` where possible, or move
   internal endpoints to a loopback-only listener/port behind nginx; if they
   must stay on public listeners, require strong non-query authentication and
   rate limiting and validate request origin/method.
3. Harden SSH: `PasswordAuthentication no`, `KbdInteractiveAuthentication no`,
   `PermitRootLogin no` (key-only admin), `X11Forwarding no`, restrict
   `AllowUsers`/`AllowGroups`, and consider key-only access from a bastion/VPN.
   Review the multiple shell-capable accounts and `anondrawops` NOPASSWD ALL
   (scope sudoers to specific commands/paths if possible).
4. Keep `fail2ban` for sshd and add jails/alerting for application auth
   endpoints.

### H6. Load-balancer `/update` accepts unauthenticated GET/POST updates

Evidence:

- `src/server/loadBalancer/switch.js:282-379` handles `/update` for both GET
  and POST without checking the join secret, status secret or any signature.
  It validates JSON shape (`UpdatePayload.validateRooms/Activity/Overloaded`)
  and calls `Servers.setLoad(id, rooms, activity, overloaded)`.
- The `/register` endpoint does check `JOIN_CODE` (`switch.js:152-160`), so
  the omission is specific to `/update`.
- Server IDs are small sequential integers returned by `/register` and exposed
  through `/status`; the realtime server posts updates to `/update` with its
  `id` (`src/server/realTime/scripts/Register.js`).

Impact:

- An attacker can overwrite any realtime server's room counts/activity/
  `overloaded` flag. This affects `/getserver` placement (including capacity
  checks and capacity-bypass decisions), `/getgameroom` room choice,
  `/getrooms` room lists, and Discord/activity features that consume
  `/getrooms` or `/getserver`. It can force joins onto a chosen server,
  falsely report rooms full/empty, mark servers overloaded, and poison room
  activity data without authentication.

Remediation:

- Require the existing join secret (preferably via header or HMAC-signed
  payload, not query string) or a separate strong `update` secret on `/update`;
  validate `id` against the registered server's URL/token or issue a
  per-server update token at registration; add rate limiting and reject
  malformed/oversized requests. Rotate the join secret if any traffic/log
  exposure is suspected.

---

## Medium

### M1. Missing HTTP security headers, CSP and TLS/nginx hardening

Evidence:

- Production nginx (`/etc/nginx/sites-available/anondraw` and snippets)
  sets only `Cache-Control`; no `Strict-Transport-Security`,
  `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options` /
  `frame-ancestors`, `Referrer-Policy` or `Permissions-Policy` were found.
  `server_tokens off` is commented out and `https://www.anondraw.com/`
  returned `Server: nginx/1.24.0 (Ubuntu)`.
- `/etc/nginx/nginx.conf` still lists `ssl_protocols TLSv1 TLSv1.1 TLSv1.2
  TLSv1.3`; the server's OpenSSL currently rejects TLS 1.0/1.1 handshakes
  (`no protocols available`), so they are not actually accepted today, but the
  configuration should be cleaned to `TLSv1.2 TLSv1.3`.
- The Discord proxy locations use `proxy_ssl_verify off` for HTTPS to
  `127.0.0.1:4552`; acceptable for a local loopback service but should prefer
  verification with a pinned CA or a loopback HTTP socket.
- Player server, load balancer, image server and realtime endpoints set
  `Access-Control-Allow-Origin: *` (for example `playerserver.js:646`).
- nginx has no `limit_req`/request body limits configured for the proxied
  Discord endpoints; the Node services implement their own partial limits.
- User-uploaded `.png` content is served with `Content-Type: image/png`; the
  absence of `X-Content-Type-Options: nosniff` is especially relevant for
  browser content handling.

Remediation:

- Add global/security headers in nginx (HSTS after preload review, CSP with a
  deliberate allowlist, `X-Content-Type-Options: nosniff`, `X-Frame-Options:
  DENY`/`frame-ancestors`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy`); add equivalent headers for API responses where
  relevant. Enable `server_tokens off`; remove legacy TLS protocols; add
  request rate/body limits at nginx for proxied endpoints.
- Replace wildcard CORS with an explicit production origin allowlist (and
  avoid `*` on endpoints returning account data or accepting state changes).

### M2. Unbounded request buffering and weak image-upload validation

Evidence:

- `/sharepicture` and `/entercontest` collect all request chunks in an array
  and only check the 10 MB/15 MB limit after the entire body has been buffered
  and converted to a string (`src/server/playerServer/playerserver.js:1810-1825`
  and `1917-1925`). There is no Content-Length pre-check, streaming abort, or
  explicit request timeout in the handler.
- Both endpoints are authenticated, but registration is open and unthrottled,
  and a single large request can exhaust the player server process memory
  (Node heap) or block the event loop while concatenating/parsing.
- Contest uploads strip a `data:image/...;base64,` prefix and write the
  remaining bytes to a `.png` file (`playerserver.js:1874-1876`) without
  verifying PNG magic/dimensions; `/sharepicture` only regex-checks the base64
  data prefix (`playerserver.js:1928-1932`). Malformed images/polyglot files
  can be stored and later rendered by the image server/browser; at minimum
  validate image magic/dimensions and enforce size limits before writing.
- `readSmallBody` (`playerserver.js:430-460`) invokes its callback when the
  limit is exceeded but continues listening to the request stream; it does not
  destroy the request/connection or enforce a slow-client timeout.
- `/analytics/events` is unauthenticated but accepts 32 KB JSON batches and
  writes aggregated rows; `/forgot` keeps an in-memory map keyed by client IP
  (bounded only by connection rate); `/appeals` and `/reportpost` can be
  spammed within the account/rate limits.

Remediation:

- Reject requests early using `Content-Length` and stream-abort when over
  limit; destroy request/connection on overflow and set server timeouts
  (`headersTimeout`, `requestTimeout`, `keepAliveTimeout`). Validate/decode
  images with `canvas`/signature+dimension checks before persisting (similar
  to the emote and Brightfox plugin image validation).
- Add per-IP/per-account rate limits and quotas for analytics ingestion,
  forgot/reset, report/appeal, uploads and Socket.IO connections.

### M3. Broad missing rate limiting and abuse controls

- `/login`, `/register`, `/reset`, `/status`, `/isbanned`, `/appealban`,
  `/appealinfo`, `/createfeedback`, `/analytics/events` and realtime
  `uploadimage`/drawing events lack effective per-IP/global throttling (some
  have per-account or per-socket limits only). In particular:
  - `Network.js:1931-1978` allows any connected Socket.IO client, including
    guests, to upload arbitrary base64 images to AnonDraw's Imgur album every
    10 seconds per socket; reconnecting resets the limit. There is no login or
    reputation requirement on that handler (unlike drawing image import).
  - `/createfeedback` creates a public GitHub issue (when the GitHub token is
    configured) and pings Discord admins; SpamGuard is per account only, and
    open registration lets an attacker create accounts to flood the repo/admin
    channel.
  - `/reportpost` can be invoked by any logged-in user; see M5.
  - `/giveReputation` caps amounts at 5 and enforces one vote per pair, good,
    but the direct endpoint still relies on account/reputation checks and no
    IP/abuse monitoring.
- Socket.IO has no per-IP connection limit/rate limit for guest connections
  and no global drawing rate limit for private rooms (ink bypass for
  `private_` rooms); L7/connection floods and high-rate draw spam could stress
  realtime processes.

Remediation: add layered rate limiting (reverse proxy + application + socket),
turnstile/captcha or email verification for registration/feedback, require
authentication/reputation or disable Imgur upload for guests, add per-IP
connection limits and private-room ink/time quotas, and monitor/alert on
quota exhaustion. Review operational limits with the maintainers before
tightening to avoid impacting legitimate users.

### M4. `/isbanned` exposes ban details and appeal tokens for arbitrary IPs

Evidence:

- `GET /isbanned?ip=<any IP>` is unauthenticated and returns
  `playerDatabase.isIpBanned(ip, ...)` including `info` (reason, enddate,
  `appealToken`) (`playerserver.js:3079-3090`).
- `isBannedHandler` includes `appealToken` (`PlayerDatabase.js:51-68`), and
  `/appealinfo?token=` exposes ban/appeal details to anyone with the token
  (`playerserver.js:2991-2996`), while `/appealban` allows submitting an
  appeal with a token.

Impact: anyone can check whether a given IP is banned and obtain its appeal
token/reason (privacy leak and enables targeted appeal spam/harassment).
Remediation: restrict IP-ban lookup to internal server-to-server callers (or
return only a boolean to public), keep appeal tokens out of general responses,
require authenticated admin access for ban details, and rate-limit appeal
endpoints.

### M5. Single user report immediately unlists any post

Evidence: `PlayerDatabase.reportPost` inserts a report and immediately sets
`search_indexable = 0` on the reported post (`PlayerDatabase.js:775-812`,
specifically line 804). There is no report threshold or moderator approval
before deindexing; report uniqueness is per reporter.

Impact: one logged-in account (or a handful of alt accounts) can hide arbitrary
public posts from galleries/search/SEO, and repeated reports can fill the
moderation queue/Discord alerts.
Remediation: require a report threshold or moderation approval before
deindexing, rate-limit reports per account/IP, and audit abuse patterns.
Keep the existing admin moderation actions.

### M6. Plugin/mod supply chain and client privilege boundary

Evidence:

- The client mod runtime executes downloaded plugin sources with `new Function`
  (`src/client/src/scripts/AnonMods.js:444,574`) inside the AnonDraw page
  origin. Mods are downloaded from Brightfox `/sources` and can access
  `localStorage`, DOM and the app API. Since credentials are stored in
  `localStorage` (H4), a malicious or compromised verified plugin has full
  account-theft capability.
- Brightfox lets any valid AnonDraw JWT create plugins and versions
  (`routes/plugins/new.js`, `routes/versions/new.js`); the store filter is the
  `verified` flag set in the database. Production had 53 verified versions;
  the verified plugin list returns owner UUIDs publicly. Unverified plugin
  source files (some of which use remote `eval`/GitHub gist loading and are not
  in the verified list) are present as static sources; ensure the client never
  loads/activates unverified versions and that verification covers every
  version rather than just plugin metadata.
- Mods are intentionally powerful (arbitrary JS), so this is a trust/policy
  boundary rather than a bug; the current credential storage makes any
  mistake there account-compromising.

Remediation: keep verified-plugin code review strict; sign/verify plugin
version files and enforce version-level verification; never serve/activate
unverified source in the client; add CSP that limits plugin/mod capabilities if
feasible; move session auth out of `localStorage` (H4). Require explicit user
confirmation before enabling mods and show publisher/version/integrity details.
Also verify the `AnonProMod` and other verified plugins in the production
store against the source files; remove legacy remote-eval plugin sources or
mark them permanently unusable.

### M7. Realtime ban check race/fail-open and event throttling

Evidence: on Socket.IO connection, `protocol.players.isBanned(socket.ip, ...)`
is asynchronous (`Network.js:1720-1745`); the socket can emit drawing/chat
events before the HTTP lookup completes, and on lookup error the handler logs
and returns without disconnecting. There is no message-level rate limit on
drawing events comparable to chat SpamGuard.

Impact: a banned client can race the async check to emit events before
disconnect (limited window) and can keep trying; transient player-server
errors fail open. High-rate drawing/path spam can stress realtime/server
resources, especially in private rooms where ink checks are skipped.

Remediation: gate all room/drawing/chat events on an auth/ban state that is
checked synchronously before processing (or reject until the check resolves),
fail closed on ban lookup errors, and add per-socket/per-IP drawing event rate
limits and private-room quotas.

---

## Low / informational

- **L1. Public repository contains key material and a real-looking sample
  password.** Tracked files include `src/common/certs/*.key*`, `*.pem` (dev CA
  and localhost/self-signed keys), `src/server/playerServer/jwtsignkey.key`,
  and `src/common/configs/config.json`/`config copy.json`/`config windows.json`
  with a non-placeholder `mysql.password`. Production active secrets do not
  match the tracked cert/JWT key/config values tested (production config and
  active JWT/TLS keys differ; production copies of the example configs contain
  repo placeholders, not prod values, though they are world-readable in the
  config directory). However the tracked `playerServer/jwtsignkey.key` matches
  an unused production copy, and publishing private keys/passwords in git
  history is bad hygiene. Remove key material from the repo and git history
  where appropriate, add secret scanning/pre-commit checks, use placeholder
  values in all tracked configs, and only ship production configs outside git.
  Rotate anything that was ever used.
- **L2. Discord interaction timestamp freshness.** `DiscordBot.js:186-203`
  correctly verifies Ed25519 over `timestamp + rawBody` and handles signatures
  safely, but does not check that the timestamp is recent (replay within
  Discord's signed payload window). Add a small skew limit (e.g. ±5 min) as
  defense-in-depth; keep `allowed_mentions: {parse: []}` and state handling
  (`DiscordOAuth.js:79-91`, random 24-byte state, 10-minute TTL, one-time use)
  as-is — those parts look good.
- **L3. Protected-region override uses reputation threshold.** Realtime
  `removeProtectedRegion(..., overrideOwner=true)` permits users with
  `reputation >= 100` (via `isRegionModerator`, `PlayerDatabase.js:2456-2480`)
  to delete any region; verify this is the intended moderator policy and
  document/audit it, or restrict `overrideOwner` to admins.
- **L4. Production deployment drift/hygiene.** Production `git status` shows
  local modifications to `config.json` and the Brightfox submodule key plus
  untracked plugin sources/build files; the Brightfox key was manually copied
  and is not in the tracked submodule state. Preserve/reproduce these through
  deployment configuration rather than manual working-tree edits, and ensure
  recent `/root/anondraw-backups` snapshots include the real plugin sources and
  keys needed for recovery.
- **L5. World-readable config copies:**
  `/var/www/anondraw-next/src/common/configs` is `775` and `config copy.json` /
  `config windows.json` are `664`. They contain placeholder values (no prod
  secret match), but remove or restrict them to avoid future accidental secret
  copies in that directory.
- **L6. Legacy databases/users and host role.** The host is also running
  MariaDB/ISPConfig/WordPress/Roundcube-era accounts and certificates for many
  unrelated domains. Document the shared-host boundary, remove stale accounts
  and certificates, and keep AnonDraw credentials isolated (C1/H1/C2) so a
  compromise in another hosted application cannot reach AnonDraw data.
- **L7. Minor input/UI items.** Stored clickable-area URLs are only scheme-
  filtered on the client (`DrawTogether.js:589`) and accept arbitrary strings
  server-side (`playerserver.js:1180-1197`); restrict to `http(s)` server-side
  too. `showImgurUrl` uses `innerHTML` with the Imgur-returned URL
  (`DrawTogether.js:9989`); use DOM APIs/URL validation. The temporary
  `/status` query-secret style also applies to `uKey`/reset codes; eliminate
  query-credential patterns over time.

---

## Positive findings and controls that worked well

- **No SQL injection found.** All user-influenced queries in PlayerDatabase,
  MessageDatabase, ContestManager and Brightfox routes use parameter
  placeholders; dynamic SQL identifiers/table names are whitelisted, and
  LIMIT/OFFSET values are parsed/validated before concatenation. Keep this
  invariant and add tests if new query builders are introduced.
- **Server-rendered SEO paths are escaped.** `SeoPages.js` consistently applies
  `escapeHtml`/JSON-LD `<` escaping for profile names, bios, post captions,
  contest themes/member names and metadata; profile/post `id` values are
  constrained to numeric matches in the request handler.
- **Client DOM views use safe text APIs** for user content (`textContent`,
  `createTextNode`, element properties), and clickable-area URLs block
  `javascript:`/`data:`/`vbscript:` before `window.open(..., "noopener,
  noreferrer")`. The only `innerHTML` uses found are static/trusted strings or
  the Imgur-returned URL noted above.
- **Discord security is sound:** Ed25519 interaction signature verification
  over the raw body, safe key construction, OAuth state generated with
  `crypto.randomBytes(24)`, one-time consumption, 10-minute TTL and bounded
  pending-state map, webhook `allowed_mentions` disabled, and secrets kept in
  mode-600 config. Live Discord integration checks had already been verified
  in the preceding work; no obvious privilege/SSRF issue was found in the
  Discord modules.
- **Sensitive production files are otherwise well protected:** production
  `src/common/configs/config.json` is `0600`, `playerServer/.sessions.json` is
  `0600`, Syncthing config is `0600`, and recent `/root/anondraw-backups`
  snapshots are under a `0700 root:root` directory. Keep that pattern and
  extend it to the legacy home-directory backups and logs.
- **TLS and service posture on client-facing ports:** active certificates for
  `www.anondraw.com`, `direct.anondraw.com`, `charlie.anondraw.com` and
  `anondraw.com` are valid ZeroSSL DV certificates (expiry 2027-03-29 at
  review time), direct Node services use HTTPS, MariaDB is bound to `127.0.0.1`
  with root `unix_socket`, MySQL is not publicly exposed, application processes
  run as the unprivileged `anondraw` user, and `fail2ban` sshd jail is active
  and banning IPs.
- **Existing application controls to preserve:** admin-only routes use
  server-side role checks (`requireAdminUser` / realtime role fetched from the
  player server), internal `kickban` requires both the shared kickban code and
  an admin session, realtime `/closeroom` and `/register` require the join
  code, image `/drawings` and `/layers` writes require the drawcode, message
  and feedback SpamGuard limits exist, drawing/chat coordinate/type/text
  validation in `Network.js` is extensive, and emote/plugin image validation
  checks magic bytes/dimensions.
- **Dependency spot-check:** `yarn npm audit` in the built player server
  container reported only the `crypto-js` deprecation/maintenance advisory
  (moderate); no known CVE advisories were reported for that workspace at
  review time. Add automated audits to CI for every workspace/submodule and
  track the crypto-js replacement.

## Suggested remediation order

**Immediate (same day, before broader code changes):**

1. Fix certificate/JWT permissions and separate/rotate the shared JWT secret
   (C1). Restrict `/etc/letsencrypt` immediately; remove world-writable dirs.
2. Lock down/delete the world-readable backup archive, restrict Syncthing and
   firewall 8384/22000; purge or restrict world-readable logs and remove the
   drawcode/DM/session-token logging (C2, H2).
3. Reduce the `anondraw` MySQL account to database-scoped privileges (H1) and
   rotate DB/application credentials.
4. Rotate the image drawcode and status secret; lock `/status` down/remove
   session data; add rate limits on auth/status endpoints (H3, H4).
5. Enable firewall/SSH hardening and block internal control endpoints not
   needed publicly; add auth to LB `/update` (H5, H6).

**Short term (this sprint):**

6. Replace password hashing/client credential storage with salted KDF +
   POST/body auth + HttpOnly session cookies; switch security tokens to
   `crypto.randomBytes`; store reset-code hashes with short TTL (H4).
7. Fix `/status`, `/isbanned`, report/unlisting thresholds, Socket.IO guest
   Imgur upload authorization, and upload body/image validation (H3, M2-M4,
   M7).
8. Add security headers/CSP/HSTS/nosniff, strict CORS, TLS cleanup, and nginx
   rate/body limits (M1).
9. Remove tracked private keys/passwords from the repository/history and add
   secret scanning; clean up production config copies (L1, L5).
10. Review plugin verification/version signing and remove dangerous legacy
    plugin source paths (M6).

**Structural/ongoing:**

11. Encrypt and schedule backups with restricted storage, test restore, set
    retention and monitor log/disk usage (C2, H2).
12. Add automated dependency scanning, permission checks, auth/rate-limit
    tests and a production hardening checklist to CI/ops runbooks.
13. Separate AnonDraw from legacy shared-host applications/accounts where
    feasible (L6).

## Key evidence index

Code references (relative to repository root at `origin/main`):

- `src/server/playerServer/playerserver.js`: key loading (`:20-22`), CORS
  (`:646`), randomString (`:348-356`), readSmallBody (`:430-460`), uploads
  (`:1810-1825`, `:1917-1925`), auth/status routes (`:2175-2288`, `:3079-3108`),
  `multipleStatements` (`:29-36`), message/register logging
  (`:2648`, `PlayerDatabase.js:1931`).
- `src/server/playerServer/scripts/PlayerDatabase.js`: ban/appeal token
  (`:51-68`, `:96-101`), password/reset/login/register (`:1427-1430`,
  `:1444-1514`, `:1888-1931`), report unlisting (`:775-812`), region moderator
  (`:2456-2480`), role check (`:3108-3115`).
- `src/server/playerServer/scripts/Sessions.js`: `STAY_LOGGED_IN` (`:7`),
  `Math.random` (`:12-20`), `0600` persistence (`:91-113`), lookup (`:135-145`).
- `src/server/realTime/scripts/Network.js`: ban check race (`:1720-1745`),
  uploadimage (`:1931-1978`), chat logs (`:1424,1441`), uKey log (`:3571`),
  drawing/chat validators throughout.
- `src/server/imageServer/imageserver.js`: wrong drawcode log (`:449`),
  `/drawings`/`/layers` (`:344`, `:442`), `/social-card` (`:220`).
- `src/server/loadBalancer/switch.js`: register auth (`:152-160`), `/update`
  (`:282-379`), `/status` (`:381-...`), `/getserver` (`:171-...`).
- `src/client/src/scripts/Account.js`: localStorage credential
  (`:571,609,653`), GET login/register/reset (`:555,617,661`), auto-login
  (`:717-756`).
- `src/client/src/scripts/AnonMods.js`: arbitrary JS execution (`:444,574`);
  `src/client/src/scripts/DrawTogether.js`: direct server URLs (`:378-380`),
  clickable URL scheme check (`:589`), Imgur innerHTML (`:9989`).
- Brightfox submodule: `routes/plugins/*.js`, `routes/versions/new.js`,
  `main-as-module.js`; Discord: `DiscordBot.js:186-203,835-841`,
  `DiscordOAuth.js:79-91,153`, `DiscordWebhook.js`.

Production observations (2027-01-01, read-only):

- `ss -ltnp`: public 22, 80, 443, 4552, 2552, 5552, 2556, 3552, 6552, 8384,
  22000; loopback for 3306 and other local services.
- `/etc/letsencrypt` permissions and key modes as described in C1; file
  contents were not printed.
- `/home/anondraw/backups`: 3,016 `.sql` files, ~168 GB, `root:root 644`;
  `/home/anondraw/.forever`: ~24 GB, `664`.
- `SHOW GRANTS FOR 'anondraw'@'localhost'`: `GRANT ALL PRIVILEGES ON *.* ...`
  (value/hashes not printed).
- `ufw status`: inactive; iptables policies `ACCEPT`; `fail2ban-client status
  sshd`: active.
- Syncthing folder paths/types and GUI/sync listeners as described in C2;
  unauthenticated REST requests returned 403.
- `config.json` `0600`, `.sessions.json` `0600`, Syncthing config `0600`,
  `/root/anondraw-backups` `0700 root:root`.
