# AnonProMod fine-grained mods

These files are standalone mods for the `AnonMods` client runtime. Each file calls `AnonMods.registerMod(...)` and uses the runtime API for settings, UI, styles, events and cleanup.

## Current batch

| Mod | File | Category | Tags | Summary |
| --- | --- | --- | --- | --- |
| Brush Presets | `brush-presets.js` | drawing | brushes, presets | Save/load six brush slots (size, color, alpha, linecap). |
| Quick Color Picker | `quick-color-picker.js` | drawing | color, palette | Hue/lightness canvas picker preserving current alpha. |
| Chat Message Recall | `chat-message-recall.js` | chat | chat, history | Up/down arrow recall for recent chat input. |
| UI Accent Theme | `ui-accent-theme.js` | ui | theme, colors | Toolbar/window/button accent hue picker. |
| Chat Appearance | `chat-appearance.js` | chat | chat, font, theme | Chat font size, bold, monochrome and dark panel options. |
| Ellipse Generator | `ellipse-generator.js` | generators | ellipse, shapes | Click-to-place ellipse path generator with radius, rotation and arc controls. |
| Zoom Slider | `zoom-slider.js` | ui | zoom, slider | Compact toolbar zoom slider with live percentage and step buttons. |
| Color Swatches | `color-swatches.js` | drawing | color, swatches | 30-slot persistent color swatch grid with apply/save/clear. |
| Chat Clear Tools | `chat-clear-tools.js` | chat | chat, clear | Clear-chat toolbar button and `/clear` command. |
| Location Bookmarks | `location-bookmarks.js` | navigation | bookmarks, teleport | Save/name/update/delete and jump to canvas view bookmarks. |
| Text Snippets | `text-snippets.js` | drawing | text, symbols | Saved text/symbol/text-art snippets for the Text tool. |
| Brush Opacity Slider | `brush-opacity.js` | drawing | brush, alpha | Compact toolbar opacity slider preserving current color. |
| Spawn Countdown | `spawn-countdown.js` | utility | spawn, timer | Toolbar button and `/spawn` command showing next spawn countdown. |
| Gradient Generator | `gradient-generator.js` | generators | gradient, colors | Click-to-place two-color banded linear gradient generator. |
| AFK Toggle | `afk-toggle.js` | chat | afk, status | Manual AFK toolbar toggle plus `/afk` and `/back` commands. |
| Canvas Color Adjustments | `canvas-color-adjustments.js` | ui | canvas, filter | Local brightness/contrast/saturation/hue preview filters for canvas. |
| Reference Image Overlay | `reference-image-overlay.js` | drawing | reference, overlay | Load URL/local reference image overlay with opacity, size and offset controls. |
| Chat Reputation Filter | `chat-reputation-filter.js` | chat | chat, filter | Hide chat from users below a reputation threshold or not in the player list. |
| Color Mixer | `color-mixer.js` | drawing | color, mixer | Five-swatch A–E color mixer with automatic midpoint blends. |
| Chat Keyword Highlight | `chat-keyword-highlight.js` | chat | chat, highlight | Highlight chat messages containing configured keywords. |
| Online Count In Title | `online-count-title.js` | ui | title, online | Shows current player count in the browser tab title. |
| Redo History Shortcuts | `redo-history.js` | drawing | undo, redo | Toolbar Undo/Redo buttons and Ctrl+Shift+Z / Ctrl+Y shortcuts. |
| Bucket Fill Tool | `bucket-fill-tools.js` | drawing | bucket, fill | Toolbar button for the Bucket Fill tool with active state. |
| Laser Temp Pen | `laser-temp-pen.js` | drawing | laser, preview | Local-only temporary glowing laser pen overlay. |
| Secondary Color & Sizes | `secondary-color-sizes.js` | drawing | color, size | Two A/B color+alpha+size slots with quick swap. |
| Brush Variation | `brush-spacing-oscillation.js` | drawing | brush, jitter | Random size/opacity/position variation for brush/block/line drawings. |
| BrushFX Modes | `brushfx-modes.js` | drawing | brush, patterns | Multi-dot brush stamp patterns (double/cross/square/diagonal/sparkle). |
| Brush Color Blend Modes | `brush-blend-modes.js` | drawing | brush, color | Color transforms for new drawings (darken/lighten/grayscale/invert/sepia). |
| Text Font & Character Tools | `text-font-tools.js` | drawing | text, font | Text font/rotation/bold/italic controls and favorite character buttons. |
| Text Art Printer | `text-art-print.js` | generators | text, print | Click-to-place multiline text using current text style. |
| Perspective Helper | `perspective-helper.js` | generators | perspective, guide | Three saved vanishing points and click-to-project guide lines. |
| Symmetry Tool | `symmetry-tool.js` | generators | symmetry, mirror | Mirror horizontal/vertical/both/quadrant drawing duplication around saved center. |
| Grid Snap & Guides | `grid-snap-guides.js` | generators | grid, snap | World-space grid snapping and optional live grid overlay. |
| Measure & Golden Ratio Guides | `measure-golden-ratio.js` | generators | measure, golden | Two-click distance/angle measurement and golden-ratio guide overlay. |
| Image Printer & Tracer | `image-printer-trace.js` | generators | image, printer | Load URL/local image and print thresholded dot grid using current brush color. |
| Custom Emote Manager | `emote-manager.js` | chat | emotes, custom | Local custom emote name/image map integrated with chat emote picker. |
| Offline Layer | `offline-layer.js` | layers | layers, offline | Local-only persistent stroke overlay layer with visibility/export/import. |
| Offline Layer Tools | `offline-layer-tools.js` | layers | layers, offline | Select/drag, duplicate, delete, flip and rotate offline layer strokes (requires Offline Layer). |
| Offline Animation Timeline | `offline-animation-timeline.js` | layers | layers, timeline | Capture/replay offline layer frames as a simple animation (requires Offline Layer). |
| ForceTop Layer | `forcetop-layer.js` | layers | layers, forcetop | Local overlay layer drawn above the canvas with export/import. |
| Layer Dock Extras | `layer-dock-extras.js` | layers | layers, visibility | Quick layer visibility/active layer controls and Alt+number shortcuts. |
| Chat Command Extras | `chat-command-extras.js` | chat | chat, commands | Adds /nick /id /timezone /share /emo /customsize /rooms /who /roll /showerrors. |
| Chat Links & Embeds | `chat-links-embeds.js` | chat | chat, embed | Opens YouTube/Spotify links from chat in embedded player windows. |
| Chat Notification Sounds | `chat-notifications-sounds.js` | chat | chat, sounds | WebAudio mention/system notification tones with volume controls. |
| Profile Tools | `profile-tools.js` | social | profile, actions | Player profile buttons/popup cards with bio links, coordinates and quick actions. |
| Player List Extras | `player-list-extras.js` | social | player-list, crown | Crown, self-highlight and compact player list options. |
| SkyMap Activity Map | `skymap.js` | navigation | skymap, map | Full-canvas map of online players, stored last-seen activity, favorites and protected regions; click to jump. |
| Player PiP Viewport | `player-pip.js` | navigation | pip, viewport | Floating preview around another player's position with auto-follow/pin, chunk rendering and jump-to-player. |
| Private Canvas Buttons | `private-buttons.js` | canvas | buttons, clickable | Local-only clickable canvas regions with capture/selection form, link or coordinate targets, label and manager. |
| Story Builder | `story-builder.js` | canvas | story, frames | Multi-frame story grid with automatic prev/next story buttons, playback, frame management and JSON export/import (requires Private Canvas Buttons). |
| Layout Modes | `layout-modes.js` | ui | layout, chat | Moves/resizes chat, transparent and click-through chat modes, and vertical toolbar layout with live preview. |
| Backup Center | `backup-center.js` | utility | backup, export | JSON export/import/clear for swatches, emotes, offline/overlay/story data, mod settings and installed mod list. |
| Photoshop Dark Theme | `photoshop-dark-theme.js` | ui | photoshop, theme, dark | Photoshop-inspired charcoal panels, compact controls, blue selection highlights and dark dialogs/mod store, with selectable accent colors. |
| Photoshop Workspace | `photoshop-workspace.js` | ui | photoshop, workspace, layout | Compact Photoshop-style menu/options bars, left vertical tool rail, right-side player/chat dock and bottom status strip with dock width settings. |

## Runtime API used

Each mod can use the API object passed to `setup(api)`:

- `api.collab`, `api.anondraw`, `api.gui`
- `api.addToolbarButton(...)`
- `api.addStyle(css, id)`
- `api.on(target, event, handler, options)`
- `api.wrapMethod(target, name, handler)`
- `api.before(...)` / `api.after(...)`
- `api.getSetting(key, fallback)` / `api.setSetting(key, value)`
- `api.onUnload(cleanup)`
- `api.log(...)`

Mods should keep all global side effects inside `setup` and register cleanup through the API so enabling/disabling or reloading them is safe.
