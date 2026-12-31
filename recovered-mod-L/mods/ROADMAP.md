# Fine-grained mod roadmap

Status: **Complete — 52/52 standalone mods implemented and browser-tested** against the local `AnonMods` runtime.

Every mod is a standalone file in this directory and is listed in `manifest.json` and `README.md`. Mods with prerequisites declare them in `manifest.json` and through the runtime dependency installation flow.

## Drawing & brush tools

- [x] `brush-presets` — six persistent brush slots (size, color, alpha, linecap).
- [x] `quick-color-picker` — hue/lightness canvas picker preserving alpha.
- [x] `brush-opacity` — compact toolbar opacity slider.
- [x] `brush-spacing-oscillation` — random size/opacity/position brush variation.
- [x] `brushfx-modes` — multi-dot/stamp/pattern brush effect modes.
- [x] `brush-blend-modes` — color transform blend modes for new drawings.
- [x] `bucket-fill-tools` — Bucket Fill toolbar shortcut and active state.
- [x] `laser-temp-pen` — local-only temporary glowing laser pen overlay.
- [x] `redo-history` — Undo/Redo toolbar buttons and redo shortcuts.
- [x] `secondary-color-sizes` — two saved color+alpha+size slots with swap.
- [x] `text-font-tools` — favorite characters plus text font/rotation/style helpers.
- [x] `text-snippets` — saved text/symbol snippets for the Text tool.
- [x] `text-art-print` — multiline text-art printer with current text style.
- [x] `color-swatches` — persistent 30-slot swatch palette.
- [x] `color-mixer` — five-swatch mixer with automatic midpoint blends.

## Generators & helpers

- [x] `ellipse-generator` — click-to-place ellipse generator.
- [x] `gradient-generator` — two-color banded linear gradient generator.
- [x] `perspective-helper` — saved vanishing points and projected guide lines.
- [x] `symmetry-tool` — horizontal/vertical/both/quadrant mirroring.
- [x] `grid-snap-guides` — world-space grid snapping and live overlay.
- [x] `measure-golden-ratio` — two-click distance/angle measure and golden-ratio guides.
- [x] `image-printer-trace` — image thresholding and dot-grid printing.
- [x] `reference-image-overlay` — local reference image overlay with opacity/size/offset controls.

## Layers & animation

- [x] `offline-layer` — local-only persistent stroke overlay layer.
- [x] `offline-layer-tools` — select/drag, duplicate, delete, flip and rotate offline strokes (requires `offline-layer`).
- [x] `offline-animation-timeline` — capture/replay offline layer frame animation (requires `offline-layer`).
- [x] `forcetop-layer` — local ForceTop overlay layer above the canvas.
- [x] `layer-dock-extras` — quick layer visibility/active layer controls and shortcuts.

## Chat & social

- [x] `chat-message-recall` — up/down arrow chat input recall.
- [x] `chat-clear-tools` — clear chat button and `/clear` command.
- [x] `chat-appearance` — chat font size, weight, monochrome and dark panel modes.
- [x] `chat-reputation-filter` — hide chat from low-rep or non-player users.
- [x] `chat-keyword-highlight` — highlight chat messages by configured keywords.
- [x] `emote-manager` — local custom emote name/image map.
- [x] `chat-command-extras` — `/nick`, `/id`, `/timezone`, `/share`, `/emo`, `/customsize`, `/rooms`, `/who`, `/roll`, `/showerrors`.
- [x] `chat-links-embeds` — YouTube/Spotify link player windows.
- [x] `chat-notifications-sounds` — synthesized mention/system sounds with volume controls.
- [x] `player-list-extras` — crown, self-highlight and compact player list options.
- [x] `profile-tools` — profile card popup with bio links, coordinates and quick actions.
- [x] `afk-toggle` — manual AFK toggle and `/afk`/`/back` commands.

## Player views, canvas overlays & regions

- [x] `skymap` — full-canvas map of online players, stored last-seen activity, favorites and protected regions.
- [x] `player-pip` — floating picture-in-picture viewport around another player with pin/auto-follow and jump.
- [x] `private-buttons` — local-only clickable canvas regions with selection capture, labels and links/coordinate targets.
- [x] `story-builder` — multi-frame story grids with navigation buttons, playback, frame management and JSON export/import (requires `private-buttons`).
- [x] `layout-modes` — chat side/width/top placement, transparent/click-through chat and vertical toolbar mode.
- [x] `backup-center` — JSON export/import/clear for swatches, emotes, offline/overlay/story data, mod settings and installed mods.

## Navigation, UI & utility

- [x] `location-bookmarks` — saved canvas view bookmarks with jump/update/delete.
- [x] `zoom-slider` — compact toolbar zoom slider with live percentage.
- [x] `online-count-title` — online player count in the browser tab title.
- [x] `ui-accent-theme` — accent hue picker for toolbar/windows/buttons.
- [x] `canvas-color-adjustments` — local canvas brightness/contrast/saturation/hue filters.
- [x] `spawn-countdown` — toolbar and `/spawn` countdown to the next spawn.
