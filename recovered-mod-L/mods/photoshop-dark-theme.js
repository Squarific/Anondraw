AnonMods.registerMod({
	id: "photoshop-dark-theme",
	name: "Photoshop Dark Theme",
	version: "1.0.0",
	setup: function (api) {
		var root = document.documentElement;
		var defaultAccent = "#2680eb";
		var accents = [
			{ name: "Photoshop Blue", value: "#2680eb" },
			{ name: "Sky", value: "#31a8ff" },
			{ name: "Violet", value: "#8b5cf6" },
			{ name: "Amber", value: "#f59e0b" },
			{ name: "Emerald", value: "#10b981" },
			{ name: "Rose", value: "#f43f5e" }
		];
		var settings = Object.assign({ accent: defaultAccent }, api.getSetting("theme", {}));

		function normalizeAccent(value) {
			if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) return defaultAccent;
			return value.toLowerCase();
		}

		function hexToRgb(hex) {
			var clean = normalizeAccent(hex).slice(1);
			return [
				parseInt(clean.slice(0, 2), 16),
				parseInt(clean.slice(2, 4), 16),
				parseInt(clean.slice(4, 6), 16)
			].join(", ");
		}

		var css = [
			"html.ps-look-theme {",
			"  --ps-accent: #2680eb;",
			"  --ps-accent-rgb: 38, 128, 235;",
			"  --ps-bg-deep: #1e1e1e;",
			"  --ps-bg-panel: #252526;",
			"  --ps-bg-panel-alt: #2b2b2b;",
			"  --ps-bg-control: #333337;",
			"  --ps-bg-hover: #45454a;",
			"  --ps-bg-active: #094771;",
			"  --ps-border: #3c3c3c;",
			"  --ps-border-strong: #111111;",
			"  --ps-text: #d4d4d4;",
			"  --ps-text-soft: #a0a0a0;",
			"}",
			"html.ps-look-theme body,",
			"html.ps-look-theme #fullscreen { background: #1e1e1e !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .collab-container { background: #1e1e1e !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-paint-container { background-color: #1e1e1e !important; box-shadow: inset 0 0 0 1px #111 !important; }",
			/* Main site navigation rail */
			"html.ps-look-theme .menu { background: linear-gradient(180deg, #2b2b2b 0%, #1e1e1e 100%) !important; box-shadow: inset -1px 0 0 #111 !important; scrollbar-color: #555555 #1e1e1e !important; }",
			"html.ps-look-theme .menu a.menuItem { color: #b8b8b8 !important; }",
			"html.ps-look-theme .menu a.menuItem:hover { background: #3a3a3e !important; color: #ffffff !important; }",
			"html.ps-look-theme .menu a.menuItem.active { background: #094771 !important; color: #ffffff !important; box-shadow: inset 3px 0 0 var(--ps-accent) !important; }",
			"html.ps-look-theme .menu a.menuItem.active i.menuIcon { color: #6fb3ff !important; }",
			"html.ps-look-theme .menu .menuOverflow { border-top-color: #333333 !important; }",
			"html.ps-look-theme .menu .menuMoreButton { background: #2a2a2d !important; color: #c4c4c4 !important; }",
			"html.ps-look-theme .menu .menuMoreButton:hover,",
			"html.ps-look-theme .menu.more-open .menuMoreButton,",
			"html.ps-look-theme .menu .menuMoreButton.active { background: #3a3a3e !important; color: #ffffff !important; border-top-color: var(--ps-accent) !important; }",
			/* Top app menu bar */
			"html.ps-look-theme .drawtogether-control-container { background: linear-gradient(180deg, #333337 0%, #2b2b2b 100%) !important; border-bottom: 1px solid #111 !important; box-shadow: 0 1px 4px rgba(0,0,0,0.55) !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-control-container .control-button { height: 1.65rem !important; min-height: 1.65rem !important; line-height: 1 !important; margin: 0 !important; padding: 0 0.48rem !important; border: 1px solid transparent !important; border-radius: 0.2rem !important; background: transparent !important; color: #d4d4d4 !important; box-shadow: none !important; font-size: 0.73rem !important; font-weight: 500 !important; letter-spacing: 0 !important; }",
			"html.ps-look-theme .drawtogether-control-container .control-button:hover { background: #45454a !important; border-color: #5a5a5a !important; color: #ffffff !important; transform: none !important; box-shadow: none !important; }",
			"html.ps-look-theme .drawtogether-control-container .control-button:active { background: #094771 !important; border-color: var(--ps-accent) !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-control-container [data-control-name='mods'] { display: inline-flex !important; }",
			/* Tool options bar */
			"html.ps-look-theme .drawtogether-paint-container .control-container { background: #2b2b2b !important; border-bottom: 1px solid #111 !important; color: #d4d4d4 !important; box-shadow: 0 1px 4px rgba(0,0,0,0.45) !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-button { background: #3c3c3c !important; border: 1px solid #4a4a4a !important; border-radius: 0.22rem !important; color: #d4d4d4 !important; box-shadow: none !important; font-weight: 500 !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-button:hover { background: #4a4a4a !important; border-color: #5f5f5f !important; color: #ffffff !important; transform: none !important; box-shadow: none !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-button:active,",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-button.paint-selected-tool { background: #094771 !important; border-color: var(--ps-accent) !important; color: #ffffff !important; box-shadow: inset 0 0 0 1px rgba(var(--ps-accent-rgb), 0.35) !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-button img { filter: brightness(0) invert(0.82); opacity: 0.95; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-button.paint-selected-tool img { filter: brightness(0) invert(1); opacity: 1; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-integer,",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-select,",
			"html.ps-look-theme .drawtogether-paint-container .control-container .sp-replacer { background: #252526 !important; border: 1px solid #474747 !important; border-radius: 0.22rem !important; box-shadow: none !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-integer .control-button { background: #3c3c3c !important; border-color: #4a4a4a !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-integer .control-button:hover { background: #4a4a4a !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-integer-output { color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-integer-input,",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-text-input,",
			"html.ps-look-theme .control-text-input { background: #1e1e1e !important; color: #d4d4d4 !important; border: 1px solid #4a4a4a !important; border-radius: 0.2rem !important; box-shadow: none !important; }",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-integer-input:focus,",
			"html.ps-look-theme .drawtogether-paint-container .control-container .control-text-input:focus,",
			"html.ps-look-theme .control-text-input:focus { border-color: var(--ps-accent) !important; box-shadow: 0 0 0 1px var(--ps-accent) !important; outline: none !important; }",
			"html.ps-look-theme .control-select select,",
			"html.ps-look-theme .control-select-input { background: #252526 !important; color: #d4d4d4 !important; border-color: #4a4a4a !important; border-radius: 0.18rem !important; }",
			"html.ps-look-theme .control-select-label { color: #c4c4c4 !important; }",
			"html.ps-look-theme .control-integer.text-rotation::before,",
			"html.ps-look-theme .control-integer.text-rotation > .control-integer-output { color: #d4d4d4 !important; }",
			"html.ps-look-theme .control-integer-input::-webkit-slider-runnable-track { height: 6px !important; background: #1e1e1e !important; border: 1px solid #4a4a4a !important; border-radius: 3px !important; }",
			"html.ps-look-theme .control-integer-input:focus::-webkit-slider-runnable-track { background: #1e1e1e !important; }",
			"html.ps-look-theme .control-integer-input::-webkit-slider-thumb { width: 10px !important; height: 14px !important; margin-top: -5px !important; border: 1px solid #0d4f96 !important; border-radius: 2px !important; background: var(--ps-accent) !important; }",
			"html.ps-look-theme .control-integer-input::-moz-range-track { height: 6px !important; background: #1e1e1e !important; border: 1px solid #4a4a4a !important; border-radius: 3px !important; }",
			"html.ps-look-theme .control-integer-input::-moz-range-thumb { width: 10px !important; height: 14px !important; border: 1px solid #0d4f96 !important; border-radius: 2px !important; background: var(--ps-accent) !important; }",
			"html.ps-look-theme .sp-preview { border: 1px solid #111 !important; }",
			"html.ps-look-theme .sp-dd { color: #d4d4d4 !important; }",
			/* Bottom coordinate and canvas-action strip */
			"html.ps-look-theme .mouse-coords { display: inline-flex !important; align-items: center; gap: 0.2rem; padding: 0.25rem 0.4rem !important; background: #2b2b2b !important; border: 1px solid #111 !important; border-radius: 0.22rem !important; color: #c4c4c4 !important; box-shadow: 0 2px 8px rgba(0,0,0,0.35) !important; }",
			"html.ps-look-theme .mouse-coords .coord-label { color: #bdbdbd !important; }",
			"html.ps-look-theme .mouse-coords input { margin: 0 0.15rem !important; padding: 0.2rem 0.3rem !important; background: #1e1e1e !important; color: #d4d4d4 !important; border: 1px solid #4a4a4a !important; border-radius: 0.18rem !important; box-shadow: none !important; }",
			"html.ps-look-theme .mouse-coords .control-button { background: #3c3c3c !important; border: 1px solid #4a4a4a !important; border-radius: 0.2rem !important; color: #d4d4d4 !important; box-shadow: none !important; }",
			"html.ps-look-theme .mouse-coords .control-button:hover { background: #4a4a4a !important; border-color: #5f5f5f !important; color: #ffffff !important; }",
			"html.ps-look-theme .mouse-coords .control-button.activated,",
			"html.ps-look-theme .mouse-coords .control-button.activated:hover { background: #094771 !important; border-color: var(--ps-accent) !important; color: #ffffff !important; }",
			"html.ps-look-theme .mouse-coords .control-button img { filter: brightness(0) invert(0.85); }",
			"html.ps-look-theme .mouse-coords .control-button.activated img { filter: brightness(0) invert(1); }",
			"html.ps-look-theme .drawtogether-canvas-menu { background: #252526 !important; border-color: #111 !important; box-shadow: 0 12px 30px rgba(0,0,0,0.6) !important; }",
			"html.ps-look-theme .drawtogether-canvas-menu-heading { color: #9a9a9a !important; }",
			"html.ps-look-theme .drawtogether-canvas-menu-heading:not(:first-child) { border-top-color: #3c3c3c !important; }",
			"html.ps-look-theme .drawtogether-paint-container .drawtogether-canvas-menu .control-button { background: transparent !important; border-color: transparent !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-paint-container .drawtogether-canvas-menu .control-button:hover { background: #3e3e42 !important; border-color: #56565c !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-paint-container .drawtogether-canvas-menu .control-button img { filter: brightness(0) invert(0.82) !important; }",
			"html.ps-look-theme .drawtogether-paint-container .drawtogether-canvas-menu .control-button i { color: #6fb3ff !important; }",
			"html.ps-look-theme .drawtogether-paint-container .drawtogether-canvas-menu .control-button.activated { background: #094771 !important; border-color: var(--ps-accent) !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-canvas-menu .drawtogether-menu-label { color: #e8e8e8 !important; }",
			"html.ps-look-theme .drawtogether-canvas-menu .drawtogether-menu-desc { color: #a0a0a0 !important; }",
			"html.ps-look-theme .drawtogether-tooltip { background: #111111 !important; border-color: #3c3c3c !important; color: #f0f0f0 !important; }",
			/* Built-in left tool rail and grouped stamp flyout */
			"html.ps-look-theme .drawtogether-tool-rail { background: linear-gradient(180deg, #2f2f33 0%, #252526 100%) !important; border-right: 1px solid #111 !important; box-shadow: 2px 0 8px rgba(0,0,0,0.3) !important; scrollbar-color: #555555 #1e1e1e !important; }",
			"html.ps-look-theme .drawtogether-tool-rail .control-button { background: transparent !important; border: 1px solid transparent !important; border-radius: 0.22rem !important; color: #d4d4d4 !important; box-shadow: none !important; }",
			"html.ps-look-theme .drawtogether-tool-rail .control-button:hover { background: #3e3e42 !important; border-color: #56565c !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-tool-rail .control-button.paint-selected-tool { background: #094771 !important; border-color: var(--ps-accent) !important; box-shadow: inset 2px 0 0 var(--ps-accent) !important; }",
			"html.ps-look-theme .drawtogether-tool-rail .control-button img { filter: brightness(0) invert(0.82); opacity: 0.95; }",
			"html.ps-look-theme .drawtogether-tool-rail .control-button.paint-selected-tool img { filter: brightness(0) invert(1); opacity: 1; }",
			"html.ps-look-theme .drawtogether-tool-rail .control-button.stamp-button,",
			"html.ps-look-theme .drawtogether-tool-rail .drawtogether-stamp-trigger { font-family: \"Segoe UI Emoji\", \"Apple Color Emoji\", \"Noto Color Emoji\", sans-serif; }",
			"html.ps-look-theme .drawtogether-stamp-picker { border-top-color: #3c3c3c !important; }",
			"html.ps-look-theme .drawtogether-stamp-menu { background: #2d2d30 !important; border: 1px solid #4a4a4a !important; box-shadow: 0 10px 28px rgba(0,0,0,0.6) !important; }",
			"html.ps-look-theme .drawtogether-stamp-menu .control-button { background: #3c3c3c !important; border: 1px solid #4a4a4a !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-stamp-menu .control-button:hover { background: #4a4a4a !important; border-color: #5f5f5f !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-stamp-menu .control-button.paint-selected-tool { background: #094771 !important; border-color: var(--ps-accent) !important; color: #ffffff !important; }",
			/* Info / player panel */
			"html.ps-look-theme .drawtogether-info-container { background: #252526 !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-info-container::before { content: \"PLAYERS\"; display: flex; align-items: center; height: 1.65rem; padding: 0 0.6rem; box-sizing: border-box; background: #333337; border-bottom: 1px solid #111; color: #bdbdbd; font-size: 0.62rem; font-weight: 700; letter-spacing: 0.09em; }",
			"html.ps-look-theme .drawtogether-info-playerlist .drawtogether-player { background: #2d2d30 !important; color: #c8c8c8 !important; border-bottom: 1px solid #252526 !important; padding: 0.35rem 0.55rem !important; margin-bottom: 0 !important; font-size: 0.78rem !important; }",
			"html.ps-look-theme .drawtogether-info-playerlist .drawtogether-player:hover { background: #3e3e42 !important; }",
			"html.ps-look-theme .drawtogether-info-playerlist .currentplayer { background: #094771 !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-player-name { padding: 0 !important; color: inherit !important; }",
			"html.ps-look-theme .drawtogether-player-button { background: #3c3c3c !important; color: #d4d4d4 !important; border-radius: 0.2rem !important; }",
			"html.ps-look-theme .drawtogether-player-button:hover { background: #4a4a4a !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-ink-container { background: #1e1e1e !important; border: 1px solid #111 !important; border-radius: 0.22rem !important; margin: 0.4rem !important; }",
			"html.ps-look-theme .drawtogether-ink { background: #2d6a4f !important; color: #e6f4ec !important; padding: 0.4rem !important; font-size: 0.75rem !important; }",
			"html.ps-look-theme .drawtogether-ink-low { background: #8a2f2f !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-ink-middle { background: #9a6a1f !important; color: #ffffff !important; }",
			/* Chat dock */
			"html.ps-look-theme .drawtogether-chat-container { padding-top: 1.65rem !important; box-sizing: border-box !important; background: #252526 !important; border-left: 1px solid #111 !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-chat-container::before { content: \"CHAT\"; position: absolute; top: 0; left: 0; right: 0; z-index: 225; display: flex; align-items: center; height: 1.65rem; padding: 0 0.6rem; box-sizing: border-box; background: #333337; border-bottom: 1px solid #111; color: #bdbdbd; font-size: 0.62rem; font-weight: 700; letter-spacing: 0.09em; }",
			"html.ps-look-theme .drawtogether-chat-container .messagecontainer { height: calc(100% - 4.25rem) !important; background: #252526 !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-message { background: #333337 !important; color: #d4d4d4 !important; border: 1px solid #3f3f42 !important; border-radius: 0.25rem !important; padding: 0.45rem 0.55rem !important; margin: 0.4rem 0.5rem !important; font-size: 1.1em !important; box-shadow: none !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-message-continuation { margin-top: -0.25rem !important; background: #2d2d30 !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-message:hover { background: #3a3a3e !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-message-user { color: #6fb3ff !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-message-system { color: #9e9e9e !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-message a { color: #4da3ff !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-message-mentioned { background: #1f3b55 !important; border-left: 2px solid var(--ps-accent) !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-message-time { color: #818181 !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-join-marker { color: #8a8a8a !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-join-marker::before,",
			"html.ps-look-theme .drawtogether-chat-container .chat-join-marker::after { background: #5a5a5a !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-history-loader button { background: #3c3c3c !important; color: #d4d4d4 !important; border: 1px solid #4a4a4a !important; }",
			"html.ps-look-theme .drawtogether-chat-container .chat-history-loader button:hover:not(:disabled) { background: #4a4a4a !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-chat-container .inputcontainer { height: 2.6rem !important; background: #1e1e1e !important; border-top: 1px solid #111 !important; }",
			"html.ps-look-theme .drawtogether-chat-container .inputcontainer .drawtogheter-chat-input { background: #252526 !important; color: #d4d4d4 !important; border: none !important; border-radius: 0 !important; font-size: 0.82rem !important; padding: 0 0.65rem !important; }",
			"html.ps-look-theme .drawtogether-chat-container .inputcontainer .drawtogheter-chat-input::placeholder { color: #8a8a8a !important; }",
			"html.ps-look-theme .drawtogether-chat-container .inputcontainer .drawtogheter-chat-input:focus { background: #1a1a1a !important; box-shadow: inset 0 0 0 1px var(--ps-accent) !important; }",
			"html.ps-look-theme .drawtogether-chat-container .inputcontainer .chat-emote-toggle,",
			"html.ps-look-theme .drawtogether-chat-container .inputcontainer .button-small { background: var(--ps-accent) !important; color: #ffffff !important; }",
			"html.ps-look-theme .drawtogether-chat-container .inputcontainer .chat-emote-toggle:hover,",
			"html.ps-look-theme .drawtogether-chat-container .inputcontainer .button-small:hover { background: #1c6fd0 !important; color: #ffffff !important; }",
			"html.ps-look-theme .chat-emote-picker { background: #252526 !important; border-top: 1px solid #111 !important; bottom: 2.6rem !important; }",
			"html.ps-look-theme .chat-emote-search { background: #1e1e1e !important; color: #d4d4d4 !important; border-color: #4a4a4a !important; }",
			"html.ps-look-theme .chat-emote-option { background: #2d2d30 !important; border-color: #3c3c3c !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .chat-emote-option:hover { background: #3e3e42 !important; border-color: var(--ps-accent) !important; }",
			"html.ps-look-theme .chat-emote-option.chat-emote-custom { background: #26352d !important; border-color: #3c6b4e !important; }",
			"html.ps-look-theme .chat-jump-latest { bottom: 3.2rem !important; background: #333337 !important; color: #d4d4d4 !important; border-color: #4a4a4a !important; }",
			"html.ps-look-theme .drawtogether-chat-toggle { background: #333337 !important; border: 1px solid #4a4a4a !important; color: #d4d4d4 !important; box-shadow: none !important; }",
			"html.ps-look-theme .drawtogether-chat-toggle:hover { background: #45454a !important; color: #ffffff !important; }",
			/* Floating panels and dialogs */
			"html.ps-look-theme .gui-window,",
			"html.ps-look-theme .drawtogether-window,",
			"html.ps-look-theme .coords-window,",
			"html.ps-look-theme .pmcontainer > div { background: #252526 !important; color: #d4d4d4 !important; border: 1px solid #111 !important; border-radius: 0.3rem !important; box-shadow: 0 12px 30px rgba(0,0,0,0.55) !important; }",
			"html.ps-look-theme .gui-window .titlecontainer,",
			"html.ps-look-theme .drawtogether-window .titlecontainer,",
			"html.ps-look-theme .coords-window .titlecontainer,",
			"html.ps-look-theme .pmcontainer .titlecontainer,",
			"html.ps-look-theme .msettings_title_bar { background: linear-gradient(180deg, #333337 0%, #2b2b2b 100%) !important; color: #d4d4d4 !important; border-bottom: 1px solid #111 !important; line-height: 2.2rem !important; min-height: 2.2rem !important; font-size: 0.82rem !important; font-weight: 600 !important; border-radius: 0.28rem 0.28rem 0 0 !important; }",
			"html.ps-look-theme .titlecontainer .title { margin: 0 0.5rem !important; line-height: 2.2rem !important; }",
			"html.ps-look-theme .titlecontainer .close { line-height: 2.2rem !important; padding: 0 0.8rem !important; background: #4a3030 !important; color: #e6d6d6 !important; }",
			"html.ps-look-theme .titlecontainer .close:hover { background: #7a3030 !important; color: #ffffff !important; }",
			"html.ps-look-theme .gui-window .content,",
			"html.ps-look-theme .drawtogether-window .content,",
			"html.ps-look-theme .coords-window,",
			"html.ps-look-theme .drawtogether-settingswindow-container,",
			"html.ps-look-theme .drawtogether-roomwindow-content,",
			"html.ps-look-theme .drawtogether-keybindings-container,",
			"html.ps-look-theme .drawtogether-status-container { background: #252526 !important; color: #d4d4d4 !important; border-color: #3c3c3c !important; }",
			"html.ps-look-theme .gui-window .content { margin: 0.6rem !important; padding: 0.75rem !important; border-radius: 0.25rem !important; }",
			"html.ps-look-theme .gui-window h1,",
			"html.ps-look-theme .gui-window h2,",
			"html.ps-look-theme .gui-window h3,",
			"html.ps-look-theme .gui-window h4,",
			"html.ps-look-theme .drawtogether-window h1,",
			"html.ps-look-theme .drawtogether-window h2,",
			"html.ps-look-theme .drawtogether-window h3,",
			"html.ps-look-theme .coords-window h1,",
			"html.ps-look-theme .coords-window h2,",
			"html.ps-look-theme .coords-window h3 { color: #f0f0f0 !important; }",
			"html.ps-look-theme .gui-window p,",
			"html.ps-look-theme .gui-window label,",
			"html.ps-look-theme .drawtogether-window p,",
			"html.ps-look-theme .drawtogether-window label,",
			"html.ps-look-theme .coords-window p,",
			"html.ps-look-theme .coords-window label { color: #c4c4c4 !important; }",
			/* Inputs and controls inside dialogs */
			"html.ps-look-theme .gui-window input:not([type=\"checkbox\"]):not([type=\"radio\"]):not([type=\"range\"]):not([type=\"file\"]),",
			"html.ps-look-theme .gui-window textarea,",
			"html.ps-look-theme .gui-window select,",
			"html.ps-look-theme .drawtogether-window input:not([type=\"checkbox\"]):not([type=\"radio\"]):not([type=\"range\"]):not([type=\"file\"]),",
			"html.ps-look-theme .drawtogether-window textarea,",
			"html.ps-look-theme .drawtogether-window select,",
			"html.ps-look-theme .coords-window input:not([type=\"checkbox\"]):not([type=\"radio\"]):not([type=\"range\"]):not([type=\"file\"]),",
			"html.ps-look-theme .coords-window textarea,",
			"html.ps-look-theme .coords-window select,",
			"html.ps-look-theme .pmcontainer input,",
			"html.ps-look-theme .pmcontainer textarea { background: #1e1e1e !important; color: #d4d4d4 !important; border: 1px solid #4a4a4a !important; border-radius: 0.22rem !important; box-shadow: none !important; }",
			"html.ps-look-theme .gui-window input:focus,",
			"html.ps-look-theme .gui-window textarea:focus,",
			"html.ps-look-theme .gui-window select:focus,",
			"html.ps-look-theme .drawtogether-window input:focus,",
			"html.ps-look-theme .drawtogether-window textarea:focus,",
			"html.ps-look-theme .coords-window input:focus,",
			"html.ps-look-theme .coords-window textarea:focus { border-color: var(--ps-accent) !important; box-shadow: 0 0 0 1px var(--ps-accent) !important; outline: none !important; }",
			"html.ps-look-theme input[type=\"range\"] { accent-color: var(--ps-accent); }",
			"html.ps-look-theme input[type=\"checkbox\"],",
			"html.ps-look-theme input[type=\"radio\"] { accent-color: var(--ps-accent); }",
			"html.ps-look-theme .gui-window button:not(.plugin-card-open):not(.plugin-menu-card):not(.plugin-kind-tab):not(.plugin-upvote-button),",
			"html.ps-look-theme .drawtogether-window button,",
			"html.ps-look-theme .coords-window button,",
			"html.ps-look-theme .pmcontainer button,",
			"html.ps-look-theme .drawtogether-button,",
			"html.ps-look-theme .pluginstore-button,",
			"html.ps-look-theme .msettings_button,",
			"html.ps-look-theme .gui-prompt-button { background: #3c3c3c !important; border: 1px solid #4f4f4f !important; border-bottom: 1px solid #333333 !important; border-radius: 0.22rem !important; color: #e0e0e0 !important; box-shadow: none !important; font-weight: 500 !important; text-shadow: none !important; }",
			"html.ps-look-theme .gui-window button:not(.plugin-card-open):not(.plugin-menu-card):not(.plugin-kind-tab):not(.plugin-upvote-button):hover,",
			"html.ps-look-theme .drawtogether-window button:hover,",
			"html.ps-look-theme .coords-window button:hover,",
			"html.ps-look-theme .pmcontainer button:hover,",
			"html.ps-look-theme .drawtogether-button:hover,",
			"html.ps-look-theme .pluginstore-button:hover,",
			"html.ps-look-theme .msettings_button:hover,",
			"html.ps-look-theme .gui-prompt-button:hover { background: #4a4a4a !important; border-color: #666666 !important; color: #ffffff !important; transform: none !important; box-shadow: none !important; }",
			"html.ps-look-theme .drawtogether-button.drawtogether-close-button { background: #3f3f42 !important; }",
			"html.ps-look-theme .drawtogether-button.drawtogether-logout-button,",
			"html.ps-look-theme .plugin-danger-button { background: #7a3030 !important; border-color: #8a4040 !important; color: #f4dddd !important; }",
			"html.ps-look-theme .plugin-danger-button:hover { background: #963b3b !important; color: #ffffff !important; }",
			/* Layers / list panels */
			"html.ps-look-theme .layers-window { background: #252526 !important; }",
			"html.ps-look-theme .layers-header { color: #e8e8e8 !important; border-bottom-color: #3c3c3c !important; }",
			"html.ps-look-theme .layers-container .layer-row { background: #2d2d30 !important; border-color: #3c3c3c !important; color: #d4d4d4 !important; border-radius: 0.18rem !important; }",
			"html.ps-look-theme .layers-container .layer-row:hover { background: #3e3e42 !important; border-color: #56565c !important; }",
			"html.ps-look-theme .layers-container .layer-row.active { background: #094771 !important; border-color: var(--ps-accent) !important; color: #ffffff !important; }",
			"html.ps-look-theme .layers-container .layer-visibility-button img { filter: brightness(0) invert(0.85) !important; opacity: 0.9 !important; }",
			"html.ps-look-theme .layers-container .layer-active-badge { background: var(--ps-accent) !important; color: #ffffff !important; }",
			"html.ps-look-theme .layers-container .layer-add-button { background: #3c3c3c !important; color: #d4d4d4 !important; border-color: #4a4a4a !important; }",
			"html.ps-look-theme .layers-container .layer-add-button:hover { background: #4a4a4a !important; color: #ffffff !important; }",
			"html.ps-look-theme .layers-warning { background: #5a2121 !important; color: #ffd6d6 !important; }",
			/* Settings and misc dark panels */
			"html.ps-look-theme .drawtogether-settingswindow-container .msettings_main { background: #252526 !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-settingswindow-container .msettings_content { background: #252526 !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-settingswindow-container .msettings_label { color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-settingswindow-container .msettings_title_bar { background: #333337 !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .drawtogether-general-message { background: #333337 !important; color: #e0e0e0 !important; border: 1px solid #4a4a4a !important; box-shadow: 0 6px 18px rgba(0,0,0,0.45) !important; }",
			/* Plugin store */
			"html.ps-look-theme .gui-window.plugin-store-window .content,",
			"html.ps-look-theme .plugin-store { background: #252526 !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .plugin-store h2,",
			"html.ps-look-theme .plugin-store h3,",
			"html.ps-look-theme .plugin-card-name,",
			"html.ps-look-theme .plugin-installed-name,",
			"html.ps-look-theme .plugin-menu-card-title { color: #f0f0f0 !important; }",
			"html.ps-look-theme .plugin-store p,",
			"html.ps-look-theme .plugin-card-description,",
			"html.ps-look-theme .plugin-card-author,",
			"html.ps-look-theme .plugin-list-subtitle,",
			"html.ps-look-theme .plugin-detail-author,",
			"html.ps-look-theme .plugin-menu-card-description,",
			"html.ps-look-theme .plugin-result-info,",
			"html.ps-look-theme .plugin-installed-meta { color: #b0b0b0 !important; }",
			"html.ps-look-theme .plugin-store-hero { background: linear-gradient(135deg, #094771 0%, #1f4f78 100%) !important; border: 1px solid #1f5d8f !important; box-shadow: none !important; }",
			"html.ps-look-theme .plugin-store-hero h2 { color: #ffffff !important; }",
			"html.ps-look-theme .plugin-store-hero p { color: #d7e7f7 !important; }",
			"html.ps-look-theme .plugin-menu-card,",
			"html.ps-look-theme .plugin-card,",
			"html.ps-look-theme .plugin-detail-header,",
			"html.ps-look-theme .plugin-detail-description,",
			"html.ps-look-theme .plugin-installed-card,",
			"html.ps-look-theme .plugin-version-row,",
			"html.ps-look-theme .plugin-dep-row,",
			"html.ps-look-theme .plugin-empty { background: #2d2d30 !important; border-color: #3c3c3c !important; color: #d4d4d4 !important; }",
			"html.ps-look-theme .plugin-card { border-top-color: var(--ps-accent) !important; }",
			"html.ps-look-theme .plugin-card-modpack { border-top-color: #a56ad4 !important; }",
			"html.ps-look-theme .plugin-menu-card:hover,",
			"html.ps-look-theme .plugin-card:hover { background: #343438 !important; }",
			"html.ps-look-theme .plugin-store-notice { background: #2d2d30 !important; border-left-color: var(--ps-accent) !important; color: #c4c4c4 !important; }",
			"html.ps-look-theme .plugin-stat-pill,",
			"html.ps-look-theme .plugin-category-badge,",
			"html.ps-look-theme .plugin-tag { background: #3a3a3e !important; color: #c8c8c8 !important; border-color: #4a4a4a !important; }",
			"html.ps-look-theme .plugin-kind-mod { background: #233b52 !important; color: #9cc9f5 !important; }",
			"html.ps-look-theme .plugin-kind-modpack { background: #3d2a4f !important; color: #d8b4f0 !important; }",
			"html.ps-look-theme .plugin-verified-badge,",
			"html.ps-look-theme .plugin-installed-badge { background: #203d2a !important; color: #93d6a8 !important; }",
			"html.ps-look-theme .plugin-search-input,",
			"html.ps-look-theme .plugin-category-select,",
			"html.ps-look-theme .plugin-field-input { background: #1e1e1e !important; color: #d4d4d4 !important; border: 1px solid #4a4a4a !important; }",
			"html.ps-look-theme .plugin-kind-tabs { border-color: #4a4a4a !important; }",
			"html.ps-look-theme .plugin-kind-tab { background: #2d2d30 !important; color: #bdbdbd !important; }",
			"html.ps-look-theme .plugin-kind-tab + .plugin-kind-tab { border-left-color: #4a4a4a !important; }",
			"html.ps-look-theme .plugin-kind-tab.active { background: var(--ps-accent) !important; color: #ffffff !important; }",
			"html.ps-look-theme .plugin-card-open { color: #6fb3ff !important; }",
			"html.ps-look-theme .plugin-upvote-button { background: #2d2d30 !important; color: #9cc9f5 !important; border-color: #4a4a4a !important; }",
			"html.ps-look-theme .plugin-upvote-button:hover:not(:disabled) { background: #3a3a3e !important; border-color: #6a6a6a !important; }",
			"html.ps-look-theme .plugin-upvote-button.active { background: var(--ps-accent) !important; border-color: var(--ps-accent) !important; color: #ffffff !important; }",
			"html.ps-look-theme .plugin-card-image,",
			"html.ps-look-theme .plugin-card-image-fallback { background: #1e1e1e !important; }",
			/* Scrollbars */
			"html.ps-look-theme ::-webkit-scrollbar { width: 10px; height: 10px; }",
			"html.ps-look-theme ::-webkit-scrollbar-track { background: #1e1e1e; }",
			"html.ps-look-theme ::-webkit-scrollbar-thumb { background: #4a4a4a; border: 2px solid #1e1e1e; border-radius: 6px; }",
			"html.ps-look-theme ::-webkit-scrollbar-thumb:hover { background: #666666; }",
			"html.ps-look-theme * { scrollbar-color: #555555 #1e1e1e; scrollbar-width: thin; }"
		].join("\n");

		var style = document.createElement("style");
		style.setAttribute("data-anonmod", "photoshop-dark-theme");
		style.textContent = css;
		document.head.appendChild(style);
		api.onUnload(function () {
			if (style.parentNode) style.parentNode.removeChild(style);
		});

		function applyTheme() {
			settings.accent = normalizeAccent(settings.accent);
			root.classList.add("ps-look-theme");
			root.style.setProperty("--ps-accent", settings.accent);
			root.style.setProperty("--ps-accent-rgb", hexToRgb(settings.accent));
			api.setSetting("theme", settings);
		}

		applyTheme();

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Photoshop Dark Theme", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;

			var content = document.createElement("div");
			content.className = "content plugin-store ps-theme-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Photoshop Dark Theme";
			content.appendChild(heading);

			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Charcoal panels, compact menus and blue selection highlights inspired by Photoshop. Pick an accent color; changes apply immediately.";
			content.appendChild(subtitle);

			var grid = document.createElement("div");
			grid.style.display = "grid";
			grid.style.gridTemplateColumns = "repeat(auto-fit, minmax(7.5em, 1fr))";
			grid.style.gap = "0.5em";
			grid.style.marginTop = "0.7em";
			content.appendChild(grid);

			var buttons = [];
			function syncButtons() {
				buttons.forEach(function (button) {
					var isActive = button.getAttribute("data-accent") === settings.accent;
					button.style.borderColor = isActive ? "#ffffff" : "#4a4a4a";
					button.style.boxShadow = isActive ? "0 0 0 2px rgba(var(--ps-accent-rgb), 0.55)" : "none";
					button.setAttribute("aria-pressed", isActive ? "true" : "false");
				});
			}

			accents.forEach(function (accent) {
				var button = document.createElement("button");
				button.type = "button";
				button.className = "plugin-small-button";
				button.setAttribute("data-accent", accent.value);
				button.style.display = "flex";
				button.style.alignItems = "center";
				button.style.gap = "0.45em";
				button.style.textAlign = "left";
				var swatch = document.createElement("span");
				swatch.style.width = "1.15em";
				swatch.style.height = "1.15em";
				swatch.style.borderRadius = "0.22em";
				swatch.style.background = accent.value;
				swatch.style.border = "1px solid rgba(255,255,255,0.35)";
				button.appendChild(swatch);
				button.appendChild(document.createTextNode(accent.name));
				button.addEventListener("click", function () {
					settings.accent = accent.value;
					applyTheme();
					syncButtons();
				});
				grid.appendChild(button);
				buttons.push(button);
			});
			syncButtons();

			var actions = document.createElement("div");
			actions.className = "plugin-form-actions";
			actions.style.marginTop = "0.7em";
			var reset = document.createElement("button");
			reset.type = "button";
			reset.className = "plugin-small-button";
			reset.textContent = "Reset to Photoshop Blue";
			reset.addEventListener("click", function () {
				settings.accent = defaultAccent;
				applyTheme();
				syncButtons();
			});
			actions.appendChild(reset);
			var close = document.createElement("button");
			close.type = "button";
			close.className = "plugin-small-button";
			close.textContent = "Close";
			close.addEventListener("click", function () {
				if (windowDom.parentNode) windowDom.parentNode.removeChild(windowDom);
				existingWindow = null;
			});
			actions.appendChild(close);
			content.appendChild(actions);

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) {
				api.on(closeButton, "click", function () {
					existingWindow = null;
				});
			}
		}

		api.addToolbarButton({
			id: "ps-theme-button",
			label: "Ps Theme",
			title: "Photoshop Dark Theme settings",
			onClick: openWindow
		});

		api.onUnload(function () {
			root.classList.remove("ps-look-theme");
			root.style.removeProperty("--ps-accent");
			root.style.removeProperty("--ps-accent-rgb");
			if (existingWindow && existingWindow.parentNode) existingWindow.parentNode.removeChild(existingWindow);
			existingWindow = null;
		});
	}
});
