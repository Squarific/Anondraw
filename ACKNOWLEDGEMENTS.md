# Acknowledgements and third-party notices

Anondraw is created and maintained by Avery Smets (Squarific) and contributors.
This file lists the third-party software, fonts and services that are actually
used by the repository today. Third-party components remain under their own
licenses; the repository-level license is in [LICENSE.md](LICENSE.md)
(CC BY-NC-SA 4.0, unless a file or package states otherwise).

## Bundled client libraries

These libraries are embedded or bundled into the browser client under
`src/client/src`.

| Component | Used for | License | Upstream / license link |
| --- | --- | --- | --- |
| Paint canvas, controls, gradient creator and related client engine code | Drawing canvas, layers, tools and UI controls | MIT | Git submodule at `src/client/vendor/paintjs`: <https://github.com/Squarific/Paint.js>; file headers credit Avery Smets (MIT) |
| EventDispatcher | Event dispatcher used by Paint | MIT | <https://github.com/mrdoob/eventdispatcher.js> |
| Intro.js v2.0 | Guided feature introduction | MIT (as stated in the bundled v2.0 header) | <https://github.com/usablica/intro.js> |
| QuickSettings | Settings and options panels | MIT | <https://www.npmjs.com/package/quicksettings> |
| Spectrum Colorpicker v1.6.0 | Color picker UI | MIT | <https://github.com/bgrins/spectrum> |
| TinyColor v1.1.1 | Color parsing/manipulation | MIT | <https://github.com/bgrins/TinyColor> |
| Socket.IO client 4.x (including engine.io-client, socket.io-parser, component-emitter, debug, base64-arraybuffer and bundled helpers) | Realtime collaboration connection | MIT | <https://github.com/socketio/socket.io-client> |
| Navigo | Client-side routing | MIT | <https://github.com/krasimir/navigo> |
| CryptoJS v3.1.2 | Password hashing for account requests | MIT | <https://github.com/brix/crypto-js> |
| CCapture.js (including bundled Whammy, gif.js, Tar and related save helpers) | Animation/video capture and export | MIT (main library; bundled helpers are MIT upstream) | <https://github.com/spite/ccapture.js>, <https://github.com/antimatter15/whammy>, <https://github.com/jnordberg/gif.js> |
| node-timeout-callback wrapper | Socket callback timeout handling | MIT | <https://github.com/jakubknejzlik/node-timeout-callback> |
| Brightfox plugin client/store | Plugin store and plugin execution UI | Part of this repository (see `src/server/brightfoxServer/package.json`, ISC for the server project) | <https://github.com/Squarific/Anondraw> |
| Twemoji 14.0.2 stamp PNGs (✅ 👍 👎 🙂, embedded in Paint.js and image-server TiledCanvas) | Consistent color emoji stamp rendering in client and saved room tiles | CC-BY 4.0 | <https://github.com/twitter/twemoji>, <https://creativecommons.org/licenses/by/4.0/> |

The project also includes small local polyfills and helper scripts written for
Anondraw; they are covered by the repository license.

## Fonts and stylesheets

| Asset | Used for | License | Upstream / license link |
| --- | --- | --- | --- |
| Noto Sans (loaded from Google Fonts) | Primary UI font | SIL Open Font License 1.1 | <https://fonts.google.com/noto/specimen/Noto+Sans> |
| Font Awesome 4.7.0 | Icons | CSS: MIT; font: SIL OFL 1.1 | <https://fontawesome.com/v4.7.0/> |
| Intro.js v2.0 styles and Spectrum / QuickSettings styles | Dialog and control styling | MIT (matching bundled libraries) | See library links above |

## jQuery

| Component | Used for | License | Upstream / license link |
| --- | --- | --- | --- |
| jQuery 3.7.1 (self-hosted client asset, `vendor/jquery-3.7.1.min.js`) / jQuery 4.1.0 (Paint.js npm dependency) | DOM/plugin support for the color picker and client UI | MIT | <https://jquery.com/> |

## Server and build dependencies

These packages are declared in the service `package.json`/`yarn.lock` files and
are not vendored into the browser bundle. Versions and transitive dependencies
are pinned by each project's Yarn lockfile; their own licenses continue to
apply.

| Package | Declared in | License |
| --- | --- | --- |
| `socket.io` | `src/server/realTime`, `src/server/playerServer` | MIT |
| `canvas` (node-canvas) | `src/server/realTime`, `src/server/imageServer` | MIT |
| `imgur` | `src/server/realTime` | AGPL-3.0-or-later |
| `rbush` | `src/server/realTime` | MIT |
| `sat` | `src/server/realTime` | MIT |
| `crypto-js` | `src/server/playerServer` | MIT |
| `jsonwebtoken` | `src/server/playerServer`, `src/server/brightfoxServer/libs/Brightfox-server` | MIT |
| `mysql` | `src/server/playerServer`, `src/server/brightfoxServer/libs/Brightfox-server` | MIT |
| `graceful-fs` | `src/server/imageServer` | BlueOak-1.0.0 |
| `tinycolor2` | `src/server/imageServer` | MIT |
| `cors` | `src/server/brightfoxServer/libs/Brightfox-server` | MIT |
| `express` | `src/server/brightfoxServer/libs/Brightfox-server` | MIT |
| `express-validator` | `src/server/brightfoxServer/libs/Brightfox-server` | MIT |
| `lodash` | `src/client` build scripts | MIT |
| `mustache` | `src/client` build scripts | MIT |
| `@node-minify/core`, `@node-minify/terser`, `@node-minify/clean-css` | `src/client` build scripts | MIT |
| `chokidar` | `src/client` build scripts | MIT |
| `nodemon` | `src/client` development tooling | MIT |

Runtime/tooling: Node.js (MIT) and Yarn Berry (BSD-2-Clause).

## External scripts/services loaded by the page

`src/client/src/index.html` loads or links to the following third-party
services at runtime. They are not vendored into this repository and are
governed by their providers' terms and privacy policies:

- Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`)
- Discord widget iframe / OAuth linking (when opened or linked)
- PayPal checkout forms and button assets (when opening Premium checkout)
- GitHub links and the optional server-side GitHub Issues API integration for
  public feedback posts (when configured)

jQuery 3.7.1 is self-hosted as `jquery-3.7.1.min.js` from this repository
instead of loading from Google's CDN. Public feedback is a native AnonDraw
feature (`/feedback`) and no longer loads the Idea Informer / Reformal widget.
The retired Universal Analytics tag (`UA-30802449-5`), Google Ads conversion
tracking, the obsolete jQuery 1.8.3 fallback and the AddThis widget were
removed from the page. Replacement analytics is tracked in issue #347; the
remaining third-party embed inventory and decisions are documented in
[docs/third-party-embeds.md](docs/third-party-embeds.md) (#349).

## License texts and full notices

- Repository license: [LICENSE.md](LICENSE.md)
- Third-party license texts are available from the upstream links above and
  from the installed package metadata for each lockfile.
