# Paint.js submodule

`src/client/vendor/paintjs` is a git submodule pinned to
[Squarific/Paint.js](https://github.com/Squarific/Paint.js). The client build
reads `Paint.js` and `depends/*` from the submodule and regenerates
`src/client/src/scripts/libraries/Paint.min.js`; do not edit the generated
bundle by hand.

## Working with it

1. Clone/update submodules: `git submodule update --init --recursive` (use the
   HTTPS rewrite from the root README if SSH keys are not configured).
2. Make engine changes upstream in `Squarific/Paint.js` first, then update the
   submodule checkout and commit the pointer bump in Anondraw.
3. Keep Anondraw-specific behavior in Anondraw code by passing settings to
   `new Paint(container, settings)` and listening to Paint events. Current
   host settings live in `DrawTogether.createDrawZone()`:
   - `storageKeys.shortcuts`, `storageKeys.palette`,
     `storageKeys.colorModel` keep Anondraw's existing localStorage keys
     (`anondraw-keybindings`, `anondraw.palette`, `anondraw-color-model`).
   - `hiddenControls`, `customControls`, grid and text settings are passed via
     the same settings object when needed.
4. Copy any changed SVG icons referenced by Paint.js into
   `src/client/dist/images/icons/`; port relevant CSS changes to
   `src/client/src/css/`. Update `Network.js`, `TiledCanvas.js` and
   `docs/protocols.md` for new drawing types or fields.
5. Run `docker compose run --rm clientbuilder` to regenerate `Paint.min.js`
   and client assets. The builder fails clearly if the submodule is missing.
