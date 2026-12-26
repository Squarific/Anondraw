# Anondraw architecture and data documentation

This directory documents how the services fit together, which HTTP and socket
messages pass between them, and how the MySQL schema is organized.

- [Protocols between services and clients](protocols.md)
- [Database schema and audit notes](database.md)

## Service topology

Anondraw is split into several small Node.js services. They run behind a
client/browser bundle and share one MySQL database. Images and saved drawing
tiles live on the image server's filesystem instead of in MySQL.

| Service | Source | Default local address | Responsibility |
| --- | --- | --- | --- |
| Client | `src/client` | `http://localhost:4300` | Browser UI, canvas, Socket.IO client, account/feed views |
| Player/account server | `src/server/playerServer` | `https://localhost:4552` | Accounts, sessions, profiles, feed, friends, regions metadata, favorites, clickable areas, private messages |
| Real-time server | `src/server/realTime` | `https://localhost:2556` | Collaborative drawing rooms, live chat, Socket.IO protocol, room authorization |
| Image server | `src/server/imageServer` | `https://localhost:5552` | PNG tiles/chunks, saved drawings, room layers, random drawing lookups |
| Load balancer | `src/server/loadBalancer` | `https://localhost:3552` | Tracks real-time servers/rooms and routes clients to a server |
| Brightfox plugin server | `src/server/brightfoxServer` | `https://localhost:6552` | Plugin and plugin-version registry backed by MySQL |
| Simple broadcast service | `src/server/simpleBroadcast` | `https://localhost:7552` | Small reusable real-time broadcast service (separate submodule) |
| MySQL | `database` service | `localhost:3306` (Adminer on `http://localhost:4400`) | Shared relational database |

In production, the public hostnames in `src/common/configs/config.json` (or an
environment-specific `<env>.config.json`) are used instead of localhost.

### Data ownership

- **MySQL** is owned by all services for different tables. The player server is
  the main writer for account, social, feed and region metadata. Brightfox owns
  the `plugins` and `versions` tables. The real-time and image servers do not
  read MySQL directly; they talk to the player server and image server.
- **Image server filesystem** owns binary drawing data:
  - `images/<room>/<x>_<y>.png` for the historical layer (layer 0)
  - `images/<room>/layer_<id>/<x>_<y>.png` for additional layers
  - `images/<room>/layers.json` for layer metadata
  - `images/<id>.png` for profile/header/feed images served by the player server
- **Real-time memory** owns active room state (connected sockets, undo/redo
  stacks, in-memory drawings, game rooms). Active rooms are periodically saved
  through the image server; in-memory state is not durable across restarts.
- **Load balancer memory** owns the current list of registered real-time
  servers and their per-room player counts. Registration expires after 140
  seconds without an update.

## Trust boundaries and configuration

- All service-to-service HTTP calls use HTTPS with the certificate/key files
  in `config.permfolder`. `config.insecure` controls certificate verification
  for internal clients in local development.
- Shared secrets live in the config file:
  - `service.loadbalancer.password.join`: real-time registration, room
    ownership checks and `/closeroom`
  - `service.loadbalancer.password.status`: load-balancer `/status`
  - `service.player.password.kickban`: real-time -> player server moderation
  - `service.player.password.status`: player-server `/status`
  - `service.image.password.draw`: real-time -> image server layer/drawing writes
- These endpoints are internal control-plane APIs. They should not be exposed
  publicly without network filtering or a reverse proxy.
- `config.js` searches upward from `src/common` for
  `configs/<NODE_ENV>.config.json` (or `configs/config.json` when `NODE_ENV` is
  unset). Do not ship non-default production passwords in a public config.

## Schema initialization vs migrations

`data/start/database.sql` and `data/start/siteplugins.sql` are mounted into
MySQL's `/docker-entrypoint-initdb.d` directory for fresh local databases.
`data/migrations/*.sql` contains incremental changes for existing databases.
There is currently no automatic migration runner; see [database.md](database.md)
for the normal apply process and the related follow-up issue.
