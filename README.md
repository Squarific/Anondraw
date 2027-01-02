# Anondraw

**AnonDraw** is a free multiplayer drawing canvas that runs in your browser. Sketch with friends in a private room, join the shared public paint pad, or play a quick draw-and-guess game — no download or account required to start.

[Live app](https://www.anondraw.com/) · [FAQ](https://www.anondraw.com/faq) · [Drawing guides](https://www.anondraw.com/guides) · [Public gallery](https://www.anondraw.com/gallery) · [Feedback](https://www.anondraw.com/feedback) · [Roadmap #450](https://github.com/Squarific/Anondraw/issues/450)

![AnonDraw home page - draw together on an infinite multiplayer canvas](docs/screenshots/home.webp)

## Features

- **Infinite multiplayer canvas** with live shared strokes for public and private rooms
- **Drawing tools**: brushes, lines, curves, shapes, text, fills, gradients, layers, animation frames and video export
- **Private rooms and invite links** for friends, teams, classrooms and online whiteboard sessions
- **Drawing game mode** for pictionary-style rounds with friends or random players
- **Community features**: profiles, portfolios, public gallery, feed, comments, likes, friends, private messages and monthly drawing contests
- **Plugin and mod support** through Brightfox and the in-browser AnonMods runtime
- **Read-only MCP server** at <https://www.anondraw.com/mcp> for discovering public rooms, artwork, profiles, contests, guides and FAQ content from MCP clients such as Claude, ChatGPT and Cursor
- **AI assistant discovery**: machine-readable index and Markdown twins at <https://www.anondraw.com/llms.txt>, MCP server card at <https://www.anondraw.com/mcp/server-card>, and AI catalog at <https://www.anondraw.com/.well-known/ai-catalog.json>
- **Open source** client and services with containerized local development

Third-party credits and license notices are in
[ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md); the project license is in
[LICENSE.md](LICENSE.md).

## Starting out with programming?

Are you just getting started and want to try to contribute? Check out the starter issues: https://github.com/Squarific/Anondraw/issues?q=is%3Aissue+is%3Aopen+label%3AStarter

They are easier problems which should be solvable by people starting out. Still too hard? Feel free to message me and I'll work on it with you.

## Questions

Have questions you need answered? Open an issue, or join this discord: https://discord.gg/MD5x8qE

## Getting started

Start by pulling all the submodules with:

```sh
git submodule update --init --recursive
```

The submodules use SSH URLs. If you do not have GitHub SSH keys configured, you can let Git rewrite them to HTTPS for this command:

```sh
git -c url."https://github.com/".insteadOf="git@github.com:" submodule update --init --recursive
```

### Option 1: Docker (recommended)

You need Docker with Docker Compose v2 (`docker compose`). The
`docker-compose.override.yml` in the repository root is loaded automatically
and contains the local development overrides (MySQL 8.0 pin, Brightfox command,
real-time restart policy and the `clientbuilder` helper).

#### First run

```sh
docker compose up --build -d
docker compose run --rm clientbuilder
```

Then open <http://localhost:4300>.

`clientbuilder` is a one-shot build, not a watcher. The generated client files
in `src/client/dist` are gitignored and host-mounted into the nginx container,
so run `docker compose run --rm clientbuilder` once after cloning and again
after changing anything under `src/client` or the client configuration. The
client build emits `anondraw.min.js` and `anondraw.min.css` for every page,
`anondraw-editor.min.js`/`anondraw-editor.min.css` loaded on demand for
`/collab`, and `anondraw-capture.min.js` loaded on demand for video export.
Noto Sans is self-hosted from `src/client/dist/fonts`.
Server images copy server code and `src/common/configs/config.json` at image
build time, so after changing server code or config rebuild the affected
services with `docker compose up --build -d` (or name a service, for example
`docker compose up --build -d realtime`).

To see build errors, run `docker compose run --rm clientbuilder` directly or
inspect its last run with `docker compose logs -t clientbuilder`. For running
services use `docker compose logs -f` or `docker compose logs -t -f realtime`.

#### Local services and ports

| Service | Local URL |
| --- | --- |
| Client | <http://localhost:4300> |
| Load balancer | <https://localhost:3552> |
| Player/account API | <https://localhost:4552> |
| Private-message Socket.IO | <https://localhost:2552> |
| Real-time drawing server | <https://localhost:2556> |
| Image server | <https://localhost:5552> |
| Brightfox plugin server | <https://localhost:6552> |
| Simple broadcast service (optional submodule) | `ws://localhost:7552` (plain WebSocket; mapped to container port 8080) |
| Adminer | <http://localhost:4400> |

MySQL is not published on a host port by default. Use Adminer at
<http://localhost:4400> with server `database`, or use
`docker compose exec database mysql ...`. The local credentials are in
`docker-compose.yml` and match `src/common/configs/config.json`; they are for
local development only. Fresh MySQL data directories are initialized from
`data/start/database.sql`, `data/start/schema_migrations.sql` and
`data/start/siteplugins.sql`; existing databases use the migration-runner steps
described below.

See [docs/README.md](docs/README.md) for the service topology, trust boundaries,
secrets and data ownership.

#### HTTPS certificates

The services use TLS from `src/common/certs`, mounted into the containers at
`/etc/letsencrypt/live/direct.anondraw.com` (`config.permfolder`). The tracked
local development certificates are for localhost.

Before using the client, open the HTTPS origins you use (for example
<https://localhost:3552>, <https://localhost:4552>,
<https://localhost:2552>, <https://localhost:5552>,
<https://localhost:6552> and <https://localhost:2556>) and accept the
certificate warning. If a WebSocket fails with an error such as
`ERR_CERT_AUTHORITY_INVALID`, change the `wss://` URL in the error to
`https://`, open that URL, accept the certificate, and reconnect.

If you are not using localhost (for example a LAN IP, remote VM or Docker
Desktop VM address), generate certificates for that hostname/IP and place
`cert.pem`, `privkey.pem` and `chain.pem` in `src/common/certs` (`generatecets.sh`
is a starting point; keep the existing `private.key` used for JWTs). Then set
each `clienthost` in `src/common/configs/config.json` to that address, rebuild
the server images and rerun `clientbuilder`. Do not edit Dockerfiles to swap
certificate paths.

### Option 2: Manual setup

You need Node.js 26 (the version used by the Anondraw Dockerfiles; the
real-time and image servers use `node-canvas` 3.2.5), Yarn, and the system
dependencies for
[node-canvas](https://github.com/Automattic/node-canvas) (see also
`src/server/imageServer/INSTALL`). You also need a local MySQL database. Java
is not required.

Each Node project uses the committed Yarn 4 Berry setup (`.yarnrc.yml`, Yarn
release and PnP files). Use Yarn rather than npm. For example, run
`node .yarn/releases/yarn-4.19.0.cjs <script>` or use a global `yarn` that
respects the project's `.yarnrc.yml`.

1. Install dependencies in `src/client` and in each server project you run:
   `src/server/loadBalancer`, `src/server/playerServer`,
   `src/server/imageServer` and `src/server/realTime`. Run `yarn install` in
   each of those directories.
2. Create a local config as described under [Configuration](#configuration).
   Outside Docker, set the MySQL host/credentials to your local database, set
   the service `host` values (which default to Compose service names such as
   `playerserver` and `database`) to hosts reachable from your machine, point
   `permfolder` at your local certificate directory (for example an absolute
   path to `src/common/certs`) and keep the `clienthost` values pointing at
   `localhost` or your local hostname. Initialize a fresh database from
   `data/start/database.sql`, `data/start/schema_migrations.sql` and
   `data/start/siteplugins.sql`.
3. Build the client:

   ```sh
   cd src/client
   yarn run build
   ```

   This builds `src/client/dist` using the configured values.
4. Start the servers from their directories with `yarn run server`. Start the
   load balancer, player server and image server before the real-time server;
   the real-time server registers with the load balancer and intentionally
   exits if registration fails. The player server listens on both port 4552
   (HTTPS API) and port 2552 (private-message Socket.IO). Brightfox is a git
   submodule with its own Yarn PnP project; the Docker image runs the wrapper
   from `src/server/brightfoxServer/libs/Brightfox-server`:

   ```sh
   cd src/server/brightfoxServer/libs/Brightfox-server
   node -r ./.pnp.cjs ../../main.js
   ```
5. After accepting the certificates for the local HTTPS ports, open
   `src/client/dist/index.html` in your browser.

## Configuration

`src/common/config.js` locates the config file by walking upward from
`src/common`. In each candidate directory it looks in `configs/` for:

- `config.json` when `NODE_ENV` is unset or empty;
- `<env>.config.json` when `NODE_ENV` is set, where `<env>` is `NODE_ENV`
  trimmed and lowercased.

Candidate directories are therefore `src/common/configs/`, `src/configs/` and
`configs/` at the repository root. The tracked local example is
`src/common/configs/config.json`; it uses Compose service names for internal
`host` values, `localhost` for browser-facing `clienthost` values, the Compose
database credentials and `permfolder` pointing at the container certificate
directory. **Do not use the tracked example config in production.** Non-default
`*.config.json` files are gitignored; never commit production passwords,
tokens or private keys.

Examples:

- `NODE_ENV` unset: uses `src/common/configs/config.json` (or another
  `configs/config.json` higher up the tree).
- `NODE_ENV=beta`: uses `configs/beta.config.json` in the first candidate
  directory that contains it, for example
  `src/common/configs/beta.config.json`.
- `NODE_ENV=production`: uses `configs/production.config.json`.

The Docker server images copy only `src/common/configs/config.json` into the
image at build time. They do not copy environment-specific config files or
switch on `NODE_ENV`, so rebuild the image (or mount/override the config file)
when changing Docker configuration. The client build reads the config from the
mounted `./src` tree, so rerun `clientbuilder` after changing config used by
the client.

See [docs/README.md](docs/README.md) for the shared secrets and trust
boundaries that the config controls.

## Architecture, protocols and database documentation

See [docs/README.md](docs/README.md) for the service topology, trust
boundaries and data ownership. Detailed references:

- [docs/protocols.md](docs/protocols.md): inter-service HTTP APIs, Socket.IO
  flow and protocol audit notes. The load-balancer quick reference is
  [src/server/loadBalancer/SwitchApi.md](src/server/loadBalancer/SwitchApi.md).
- [docs/database.md](docs/database.md): table reference, schema audit,
  migration workflow and constraints/indexes.
- [AGENTS.md](AGENTS.md): contributor and coding-agent notes, verification
  steps and local development lessons learned.

### Database schema changes

`data/start/database.sql`, `data/start/schema_migrations.sql` and
`data/start/siteplugins.sql` only run when MySQL initializes a fresh database.
For existing databases, use the migration runner in
`src/server/playerServer/scripts/runMigrations.js` before deploying servers that
depend on the schema change:

```sh
cd src/server/playerServer
node -r ./.pnp.cjs ./scripts/runMigrations.js --dry-run
node -r ./.pnp.cjs ./scripts/runMigrations.js
```

Legacy databases that predate `schema_migrations` need one verified
`--baseline` run; fresh local databases are already seeded by
`data/start/schema_migrations.sql`. Take a backup first for data-changing
migrations such as duplicate cleanup before adding keys. See
[docs/database.md](docs/database.md) for the migration-runner safety notes, table
reference, current migrations and the protected-region historical backfill
notes.
