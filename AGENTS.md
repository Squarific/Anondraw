# Contributor and coding-agent guide

This file records practical guidance and lessons learned for people and coding
agents working on Anondraw. Keep it concise and update it when a setup or
verification pitfall changes.

## Start with the source of truth

- [README.md](README.md): Docker and manual local setup, ports, certificates,
  configuration lookup and rebuild rules.
- [docs/README.md](docs/README.md): service topology, trust boundaries and data
  ownership.
- [docs/protocols.md](docs/protocols.md): service-to-service HTTP endpoints,
  Socket.IO flows, chat moderation limits and protocol audit notes.
- [docs/database.md](docs/database.md): table reference, schema audit,
  migrations and constraints/indexes.
- [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md): audited third-party libraries,
  fonts, services and license links.
- [src/server/loadBalancer/SwitchApi.md](src/server/loadBalancer/SwitchApi.md):
  short load-balancer operator/API reference.

Product code lives under `src/client`, `src/server/*` and shared helpers in
`src/common`. Schema initialization is in `data/start/`, and incremental schema
changes are in `data/migrations/`.

## Production server operations

- Before running any state-changing action on the production server (package
  upgrades/purges, reboots, service stops/restarts, file edits/deletions,
  database changes, certificate/DNS changes, firewall/network changes), first
  carefully simulate what the action will do and trace its side effects.
- Prefer read-only checks and dry-runs first: `apt-get -s`, `--dry-run`/`-n`
  modes, config syntax tests (`nginx -t`, `sshd -t`, `sh -n`), staging/test
  copies and examination of package scripts, init/systemd units, cron jobs,
  hooks, dependency changes and data paths before executing.
- Explicitly consider whether SSH, static networking, boot/GRUB/init and
  application data could be affected. Do not assume a command behaves as
  expected when the running system is in a transitional state (for example
  `/sbin/reboot` pointing to `systemctl` while Upstart is still PID 1); verify
  the actual execution path.
- Keep recovery access and backups ready before destructive or risky actions,
  and report the preflight checks and results.

## Local development and verification

- Initialize submodules before building or running the stack:
  `git submodule update --init --recursive`. The submodule URLs use SSH; use
  the HTTPS rewrite shown in the README if SSH keys are not configured.
- The default Docker stack publishes host ports 4300, 2556, 4552, 2552, 5552,
  3552, 6552, 7552 and 4400. Do not stop, recreate or point an isolated test at
  an already-running shared stack on those ports.
- `docker compose.override.yml` is required for the local stack and is loaded
  automatically by `docker compose`. It keeps MySQL on the 8.0 line because
  MySQL 9 removed `mysql_native_password` and the
  `--default-authentication-plugin` flag, keeps the real-time service
  restarting, and defines the one-shot `clientbuilder`.
- Build the client with `docker compose run --rm clientbuilder`. It is a
  one-shot Node 26 build, not a watcher; rerun it after client source or config
  changes. Generated client HTML/JS/CSS are ignored and `src/client/dist` is
  mounted into the nginx container. The build injects a per-build version
  (timestamp plus commit when available) into asset `?v=` URLs; nginx serves
  `index.html` with `Cache-Control: no-cache` and versioned JS/CSS as
  long-lived immutable assets.
- Paint.js is the git submodule at `src/client/vendor/paintjs/`;
  `clientbuilder` regenerates `src/client/src/scripts/libraries/Paint.min.js`
  from it before minifying. Make generic engine changes upstream first, pass
  Anondraw-specific configuration through Paint settings instead of local
  patches (see `src/client/vendor/PAINTJS.md`), and update the corresponding
  server/image-server drawing validation and rendering when syncing new tools.
- All git submodules are maintained and in scope (`src/client/vendor/paintjs`,
  `src/server/brightfoxServer/libs/Brightfox-server` and
  `src/server/simpleBroadcast/libraries/simpleRealtimeBroadcast`). If you find
  problems in any submodule while working on Anondraw, do not ignore them:
  either fix them immediately upstream first and update the submodule pointer,
  or create a follow-up issue, and report the fix or issue to the user.
- The client HTML no longer loads the retired Universal Analytics/AddThis
  tags; `ga(...)` calls use a local no-op shim until analytics replacement
  (#347). Nginx config changes require rebuilding `client-nginx-only`.
- Server images copy source and `src/common/configs/config.json` at build time
  and only mount certificates. Rebuild affected services after server code or
  config changes. Docker does not automatically load `<env>.config.json`.
- For runtime tests, use a unique Compose project name and a unique host-port
  override file (for example `docker compose -p anondraw-docs-test -f
  docker-compose.yml -f docker-compose.override.yml -f
  docker-compose.test.yml ...`). Never run `docker compose down -v` against the
  shared default stack.
- There is currently no automated test suite. Verify changes with the closest
  available checks: `docker compose config`, client builds, and targeted
  runtime/API smoke tests. If a change cannot be runtime-tested, say so
  explicitly in the pull request/report.

## Local development lessons learned

- Use Docker Compose v2 (`docker compose`), not legacy `docker-compose`.
- The Anondraw client and server images use pinned Node 26
  (`node:26.15.1-bookworm`); `node-canvas` 3.2.5 supports Node 26. The
  Brightfox and `simpleRealtimeBroadcast` images use the same pinned Node base.
  Keep base image tags pinned to exact versions instead of floating majors.
- Each project uses committed Yarn 4 Berry files and PnP (`.pnp.cjs` and
  `.pnp.loader.mjs`); do not reintroduce `npm install`, commit `node_modules`,
  or downgrade to Yarn 2.4. `node-gyp` 13 and `tar` 8 rely on `node:` builtin
  imports that Yarn 2.4 PnP cannot resolve. Node 26 images do not bundle a
  global `yarn` binary, so Dockerfiles invoke the committed Yarn release
  (`node .yarn/releases/yarn-4.19.0.cjs ...`). The Brightfox server is a
  submodule with its own Yarn PnP project and wrapper (`main-as-module.js`);
  its Dockerfile runs the wrapper from inside that submodule project.
- Tracked development certificates live in `src/common/certs` and are mounted
  at `/etc/letsencrypt/live/direct.anondraw.com`. The `private.key` material is
  shared with Brightfox JWT verification; keep player-server and Brightfox key
  material consistent. Local untracked certificate artifacts can appear in
  `src/common/certs`; do not commit them or submodule pointer changes.
- `src/common/config.js` walks upward from `src/common` looking for
  `configs/config.json` (or `configs/<normalized NODE_ENV>.config.json`).
  `src/common/configs/config.json` is the tracked local example; non-default
  `*.config.json` files are gitignored and must never contain committed
  production secrets.
- MySQL is only reachable on the Compose network by default. Use Adminer
  (`http://localhost:4400`) or `docker compose exec database mysql ...`; do not
  document a published host MySQL port unless Compose actually publishes one.

## Database changes

- A fresh database runs `data/start/database.sql`,
  `data/start/schema_migrations.sql` and `data/start/siteplugins.sql` once,
  when the MySQL data directory is empty. Docker does not run
  `data/migrations/` automatically.
- Apply incremental migrations with the player-server runner before deploying
  servers that need the new schema:
  `cd src/server/playerServer && node -r ./.pnp.cjs ./scripts/runMigrations.js --dry-run`
  then run the same command without `--dry-run`. In Docker, rebuild the
  `playerserver` image after runner/migration changes and use
  `docker compose run --rm playerserver node -r ./.pnp.cjs ./scripts/runMigrations.js ...`.
  The runner takes a MySQL advisory lock, tracks files in `schema_migrations`
  and refuses checksum mismatches for applied migrations.
- Existing databases created before `schema_migrations` existed need a
  one-time `--baseline` after verifying their schema already matches the
  existing migration files. `--baseline` refuses to run if the tracking table
  already has rows. Migrations are not all idempotent; take a backup first,
  especially for data-changing migrations such as duplicate cleanup before
  adding keys. A failed migration is not recorded, and MySQL DDL is not
  transactional, so inspect the schema/restore from backup before retrying.
- For schema changes, add a migration for existing installations, keep
  `data/start/*.sql` in sync for fresh installations, and add the new filename
  plus normalized-LF SHA-256 checksum to `data/start/schema_migrations.sql`
  (`tests/migrations.test.js` enforces this). Update the table reference and
  schema notes in `docs/database.md`.
- Preserve intentional soft deletes, moderation/history rows and legacy tables
  unless the issue explicitly changes them. There are no SQL foreign keys;
  service code and natural primary/unique keys enforce relationships. Do not
  add cascades or foreign keys without auditing existing/orphan data.

## Protocols and service changes

- Internal HTTP calls use HTTPS certificates from `config.permfolder`.
  `config.insecure` is a local-development certificate-verification escape
  hatch, not a production setting.
- Internal control endpoints are authenticated with shared secrets from the
  config (load-balancer join/status, player kickban/status, image draw). Do not
  expose them publicly without network filtering or a reverse proxy, and avoid
  logging secrets even though existing endpoints pass them in query strings.
- Update `docs/protocols.md` (and `SwitchApi.md` for load-balancer changes)
  when adding or changing an endpoint, Socket.IO event, rate limit or deployment
  invariant. Update `docs/README.md` when topology, ownership or config secrets
  change.
- Deploy database migrations before server code that depends on them; there is
  no protocol version negotiation. Keep real-time fail-fast registration
  behavior and load-balancer room ownership in mind when changing server
  startup or registration.

## Git and review hygiene

- Keep changes focused on the issue and preserve existing accurate content.
- Never commit unrelated local changes, untracked files, generated build
  artifacts or local submodule state unless the task requires them.
- Check `git status` before committing; use relative links in docs and keep
  commands copy-pasteable.
- When a commit completes a GitHub issue, include a closing keyword such as
  `Fixes #N`, `Closes #N` or `Resolves #N` in the commit subject or body so
  GitHub closes the issue automatically. A bare `(#N)` reference links the
  issue but does not close it.

## Shell and PowerShell quoting

The agent shell runs Windows PowerShell. Nested quotes are the most common
source of failed commands, especially when combining PowerShell, `ssh`,
`docker`, `node -e`, `sh -c` and JSON.

- Prefer writing a temporary script file under
  `C:\Users\32494\AppData\Local\Temp\opencode\` and running/mounting that file
  instead of inline `node -e`, `sh -c` or nested `ssh` one-liners.
- For remote bash scripts, use a single-quoted PowerShell here-string, normalize
  line endings, and pipe it to `bash -s`:

  ```powershell
  $script = @'
  set -e
  echo "literal $HOME"
  '@
  $script.Replace("`r`n", "`n") | ssh host "bash -s"
  ```

- Do not embed escaped `\"` inside a PowerShell double-quoted argument to
  `ssh`/`docker`/`sh -c`; PowerShell and the remote shell each parse it again.
  Use single-quoted PowerShell strings for literal arguments and avoid `$`,
  backticks and `$()` inside double-quoted strings unless interpolation is
  intended.
- Quote Docker mount arguments as `"${hostPath}:/container/path"`; for complex
  code, mount a script and invoke `node /bench/script.js` rather than passing
  code via `-e`.
- In PowerShell, `&` is an operator outside quoted strings. Also remember that
  `curl` is an alias for `Invoke-WebRequest`; use `curl.exe` with quoted URLs
  and parameters when you need curl behavior.
- Use `[IO.File]::ReadAllText`/`Set-Content` or `ConvertFrom-Json` instead of
  hand-quoting JSON or multi-line content. For patches use a temp file with
  `git apply --check` and then `git apply`.
- After native commands, check `$LASTEXITCODE`; PowerShell can continue after a
  non-terminating native error unless the script stops explicitly.

## Private operations notes

Private server access, deployment history and recovery notes live in the
separate private repository `Squarific/anondraw-ops`, cloned outside this
repository and outside cloud file-sync folders (for example
`C:\Users\<you>\anondraw-ops`).

On a new development machine:

1. Sign in to GitHub with an account that has access to the private repository,
   clone `https://github.com/Squarific/anondraw-ops.git`, and open the clone.
2. Run the onboarding steps in that repository's `README.md`: install the
   pinned `age` binaries, set `core.hooksPath .githooks`, and decrypt
   `SERVER-ACCESS.md.age` using the passphrase stored in Google Password
   Manager under `anondraw-ops SERVER-ACCESS age passphrase`.
3. Keep `SERVER-ACCESS.md`, passphrases, private keys and other credentials out
   of this public repository and out of commits. If the private repository or
   passphrase is unavailable, ask the maintainer; do not reconstruct access
   details from local files.

On this workstation, the local `anondraw-ops` clone is at
`C:\Users\32494\anondraw-ops` and its gitignored passphrase copy is at
`C:\Users\32494\anondraw-ops\tools\age\passphrase` (ACL restricted to the local
user). From the clone, `scripts\decrypt-notes.ps1` and `scripts\encrypt-notes.ps1`
use that file automatically when `-PassphraseFile` is omitted, or use the path
in `ANONDRAW_OPS_PASSPHRASE_FILE`. Never copy the passphrase into this
repository, cloud-synced folders, scripts, commits or logs.
