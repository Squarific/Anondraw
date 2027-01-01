AnonMods.registerMod({
	id: "photoshop-workspace",
	name: "Photoshop Workspace",
	version: "1.0.0",
	setup: function (api) {
		var root = document.documentElement;
		root.classList.add("ps-look-workspace");

		var defaults = {
			verticalRail: true,
			dockWidth: 22
		};
		var settings = Object.assign({}, defaults, api.getSetting("workspace", {}));

		function normalize() {
			settings.verticalRail = settings.verticalRail !== false;
			settings.dockWidth = Math.max(18, Math.min(28, Number(settings.dockWidth) || defaults.dockWidth));
		}
		normalize();

		var css = [
			/* Compact Photoshop-style menu / options / dock geometry */
			"html.ps-look-workspace .drawtogether-control-container { height: 2.15rem !important; padding: 0 0.4rem !important; gap: 0.15rem !important; }",
			"html.ps-look-workspace .drawtogether-control-container::before { content: \"Ps\"; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 1.42rem; height: 1.42rem; margin: 0 0.25rem 0 0.1rem; border: 1px solid #31a8ff; border-radius: 0.24rem; background: #001e36; color: #31a8ff; font-size: 0.78rem; font-weight: 800; line-height: 1; letter-spacing: -0.04em; }",
			"html.ps-look-workspace .drawtogether-control-container [data-control-name='mods'] { display: inline-flex !important; }",
			"html.ps-look-workspace .drawtogether-control-container::after { content: \"AnonDraw  ·  RGB/8\"; flex: 0 0 auto; margin-left: auto; padding-left: 1rem; color: #8f8f8f; font-size: 0.66rem; letter-spacing: 0.03em; white-space: nowrap; }",
			"html.ps-look-workspace .drawtogether-paint-container { top: 2.15rem !important; }",
			"html.ps-look-workspace .drawtogether-chat-container,",
			"html.ps-look-workspace .drawtogether-info-container { width: var(--ps-dock-width, 22rem) !important; }",
			"html.ps-look-workspace .drawtogether-info-container { top: 2.15rem !important; bottom: 60% !important; right: 0 !important; border-bottom: 1px solid #111 !important; }",
			"html.ps-look-workspace .drawtogether-chat-container { top: 40% !important; bottom: 0 !important; right: 0 !important; }",
			"html.ps-look-workspace .drawtogether-paint-container,",
			"html.ps-look-workspace .drawtogether-control-container { width: calc(100% - var(--ps-dock-width, 22rem)) !important; }",
			"html.ps-look-workspace .drawtogether-chat-hidden .drawtogether-paint-container,",
			"html.ps-look-workspace .drawtogether-chat-hidden .drawtogether-control-container { width: 100% !important; }",
			"html.ps-look-workspace .drawtogether-chat-toggle { right: var(--ps-dock-width, 22rem) !important; }",
			"html.ps-look-workspace .drawtogether-chat-hidden .drawtogether-chat-toggle { right: 0 !important; }",
			/* Desktop workspace only */
			"@media (min-width: 1025px) {",
			"  html.ps-look-workspace .drawtogether-paint-container .control-container { width: 100% !important; max-width: 100% !important; height: 2.65rem !important; min-height: 2.65rem !important; padding: 0.25rem 0.55rem !important; border-radius: 0 !important; box-sizing: border-box !important; }",
			"  html.ps-look-workspace .drawtogether-paint-container { box-shadow: inset 0 0 0 1px #111 !important; }",
			"  html.ps-look-workspace .drawtogether-paint-container .mouse-coords { bottom: 1.65rem !important; }",
			"  html.ps-look-workspace .ps-tool-rail { position: absolute; top: 2.65rem; left: 0; bottom: 0; z-index: 130; display: flex; flex-direction: column; align-items: center; gap: 0.14rem; width: 2.55rem; padding: 0.3rem 0.26rem 0.5rem; box-sizing: border-box; overflow-x: hidden; overflow-y: auto; background: linear-gradient(180deg, #2f2f33 0%, #252526 100%); border-right: 1px solid #111; box-shadow: 2px 0 8px rgba(0,0,0,0.3); scrollbar-width: none; }",
			"  html.ps-look-workspace .ps-tool-rail::-webkit-scrollbar { display: none; }",
			"  html.ps-look-workspace .ps-tool-rail-grip { flex: 0 0 auto; width: 1.15rem; height: 0.22rem; margin: 0.05rem 0 0.22rem; border-top: 2px dotted #6f6f75; border-bottom: 2px dotted #6f6f75; opacity: 0.75; }",
			"  html.ps-look-workspace .ps-tool-rail .control-button { position: relative; flex: 0 0 auto !important; display: inline-flex !important; align-items: center; justify-content: center; width: 2rem !important; height: 2rem !important; min-width: 2rem !important; min-height: 2rem !important; margin: 0 !important; padding: 0.4rem !important; border: 1px solid transparent !important; border-radius: 0.22rem !important; background: transparent !important; color: #d4d4d4 !important; box-shadow: none !important; }",
			"  html.ps-look-workspace .ps-tool-rail .control-button:hover { background: #3e3e42 !important; border-color: #56565c !important; color: #ffffff !important; }",
			"  html.ps-look-workspace .ps-tool-rail .control-button.paint-selected-tool { background: #094771 !important; border-color: var(--ps-accent, #2680eb) !important; box-shadow: inset 2px 0 0 var(--ps-accent, #2680eb) !important; }",
			"  html.ps-look-workspace .ps-tool-rail .control-button img { width: 1.2rem !important; height: 1.2rem !important; object-fit: contain; filter: brightness(0) invert(0.82); opacity: 0.95; }",
			"  html.ps-look-workspace .ps-tool-rail .control-button.paint-selected-tool img { filter: brightness(0) invert(1); opacity: 1; }",
			"  html.ps-look-workspace .ps-tool-rail .stamp-button { font-size: 0.95rem !important; line-height: 1 !important; }",
			"  html.ps-look-workspace .ps-status-bar { position: absolute; left: 0; right: 0; bottom: 0; z-index: 125; display: flex; align-items: center; justify-content: space-between; height: 1.35rem; padding: 0 0.7rem 0 calc(2.55rem + 0.7rem); box-sizing: border-box; background: #2b2b2b; border-top: 1px solid #111; color: #9b9b9b; font-size: 0.66rem; letter-spacing: 0.02em; pointer-events: none; }",
			"  html.ps-look-workspace .ps-status-bar span:last-child { color: #7f7f7f; }",
			"  html.ps-look-workspace.ps-app-tool-rail .ps-status-bar { padding-left: calc(3.05rem + 0.7rem); }",
			"  html.ps-look-workspace.ps-app-tool-rail .drawtogether-paint-container .control-container { height: 2.85rem !important; min-height: 2.85rem !important; }",
			"  html.ps-look-workspace.ps-no-rail .ps-status-bar { padding-left: 0.7rem; }",
			"  html.ps-look-workspace.ps-no-rail .drawtogether-paint-container .control-container { padding-left: 0.55rem !important; }",
			"}",
			/* Tablet / mobile: keep native control bar but dark and compact */
			"@media (max-width: 1024px) {",
			"  html.ps-look-workspace .drawtogether-control-container { height: calc(2.35rem + env(safe-area-inset-top)) !important; width: 100% !important; padding: calc(0.15rem + env(safe-area-inset-top)) 0.35rem 0.15rem !important; }",
			"  html.ps-look-workspace .drawtogether-control-container::before { width: 1.35rem; height: 1.35rem; font-size: 0.72rem; }",
			"  html.ps-look-workspace .drawtogether-control-container::after { display: none !important; }",
			"  html.ps-look-workspace .drawtogether-paint-container { top: calc(2.35rem + env(safe-area-inset-top)) !important; width: 100% !important; }",
			"  html.ps-look-workspace .drawtogether-paint-container .control-container { top: 0.3rem !important; left: 0.3rem !important; right: 3.6rem !important; width: auto !important; height: 2.9rem !important; min-height: 2.9rem !important; padding: 0.2rem !important; border: 1px solid #111 !important; border-radius: 0.35rem !important; }",
			"  html.ps-look-workspace .ps-tool-rail,",
			"  html.ps-look-workspace .ps-status-bar { display: none !important; }",
			"}"
		].join("\n");

		var style = document.createElement("style");
		style.setAttribute("data-anonmod", "photoshop-workspace");
		style.textContent = css;
		document.head.appendChild(style);
		api.onUnload(function () {
			if (style.parentNode) style.parentNode.removeChild(style);
		});

		var paintContainer = null;
		var controlContainer = null;
		var rail = null;
		var statusBar = null;
		var movedTools = [];
		var originalOrder = [];
		var existingWindow = null;
		var retryTimer = null;
		var refreshTimer = null;
		var mediaQuery = window.matchMedia ? window.matchMedia("(min-width: 1025px)") : null;

		function isDesktop() {
			return !mediaQuery || mediaQuery.matches;
		}

		function shouldUseRail() {
			return !!settings.verticalRail && isDesktop();
		}

		function isToolButton(button) {
			if (!button || !button.classList || !button.classList.contains("control-button")) return false;
			var title = button.title || "";
			return title.indexOf("Change tool to ") === 0 ||
				title.indexOf("Select a region") === 0 ||
				button.classList.contains("stamp-button");
		}

		function restoreTools() {
			if (rail && rail.parentNode) rail.parentNode.removeChild(rail);
			rail = null;
			if (controlContainer && originalOrder.length) {
				for (var i = 0; i < originalOrder.length; i++) {
					if (originalOrder[i]) controlContainer.appendChild(originalOrder[i]);
				}
			}
			movedTools = [];
			originalOrder = [];
		}

		function moveToolsToRail() {
			if (!paintContainer || !controlContainer || rail) return;
			var buttons = Array.prototype.slice.call(controlContainer.querySelectorAll(".control-button")).filter(isToolButton);
			if (!buttons.length) return;
			originalOrder = Array.prototype.slice.call(controlContainer.children);
			rail = document.createElement("div");
			rail.className = "ps-tool-rail";
			rail.setAttribute("aria-label", "Photoshop style tool rail");
			var grip = document.createElement("span");
			grip.className = "ps-tool-rail-grip";
			grip.setAttribute("aria-hidden", "true");
			rail.appendChild(grip);
			for (var i = 0; i < buttons.length; i++) {
				rail.appendChild(buttons[i]);
				movedTools.push(buttons[i]);
			}
			paintContainer.appendChild(rail);
		}

		function addStatusBar() {
			if (!paintContainer || statusBar) return;
			statusBar = document.createElement("div");
			statusBar.className = "ps-status-bar";
			statusBar.setAttribute("aria-hidden", "true");
			var left = document.createElement("span");
			left.textContent = "AnonDraw — Infinite Canvas";
			var right = document.createElement("span");
			right.textContent = "Photoshop Look";
			statusBar.appendChild(left);
			statusBar.appendChild(right);
			paintContainer.appendChild(statusBar);
		}

		function removeStatusBar() {
			if (statusBar && statusBar.parentNode) statusBar.parentNode.removeChild(statusBar);
			statusBar = null;
		}

		function syncRail() {
			var appRail = paintContainer ? paintContainer.querySelector(".drawtogether-tool-rail") : null;
			if (appRail) {
				restoreTools();
				root.classList.add("ps-has-rail", "ps-app-tool-rail");
				root.classList.remove("ps-no-rail");
			} else {
				root.classList.remove("ps-app-tool-rail");
				var useRail = shouldUseRail() && paintContainer && controlContainer;
				if (useRail) {
					if (!rail) moveToolsToRail();
					root.classList.add("ps-has-rail");
					root.classList.remove("ps-no-rail");
				} else {
					restoreTools();
					root.classList.remove("ps-has-rail");
					root.classList.add("ps-no-rail");
				}
			}
			if (statusBar) statusBar.style.display = isDesktop() ? "" : "none";
		}

		function refresh() {
			var nextPaint = document.querySelector(".drawtogether-paint-container");
			var nextControl = nextPaint ? nextPaint.querySelector(".control-container") : null;
			if (nextPaint !== paintContainer || nextControl !== controlContainer) {
				restoreTools();
				removeStatusBar();
				paintContainer = nextPaint;
				controlContainer = nextControl;
				if (paintContainer) addStatusBar();
			}
			root.style.setProperty("--ps-dock-width", settings.dockWidth + "rem");
			syncRail();
		}

		function scheduleRefresh() {
			if (refreshTimer) return;
			refreshTimer = setTimeout(function () {
				refreshTimer = null;
				refresh();
			}, 40);
		}

		function applySettings() {
			normalize();
			root.style.setProperty("--ps-dock-width", settings.dockWidth + "rem");
			api.setSetting("workspace", settings);
			syncRail();
		}

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Photoshop Workspace", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;

			var content = document.createElement("div");
			content.className = "content plugin-store ps-workspace-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Photoshop Workspace";
			content.appendChild(heading);

			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Use a compact Photoshop-style menu bar, a vertical tool rail and a resizable right-side dock for players and chat.";
			content.appendChild(subtitle);

			var railLabel = document.createElement("label");
			railLabel.style.display = "flex";
			railLabel.style.alignItems = "center";
			railLabel.style.gap = "0.5em";
			railLabel.style.marginTop = "0.65em";
			var railCheckbox = document.createElement("input");
			railCheckbox.type = "checkbox";
			railCheckbox.checked = !!settings.verticalRail;
			railCheckbox.addEventListener("change", function () {
				settings.verticalRail = railCheckbox.checked;
				applySettings();
			});
			railLabel.appendChild(railCheckbox);
			railLabel.appendChild(document.createTextNode("Vertical tool rail on desktop"));
			content.appendChild(railLabel);

			var dockLabel = document.createElement("label");
			dockLabel.className = "plugin-field-label";
			dockLabel.style.marginTop = "0.65em";
			dockLabel.textContent = "Right dock width: " + settings.dockWidth + " rem";
			var dockRange = document.createElement("input");
			dockRange.type = "range";
			dockRange.min = "18";
			dockRange.max = "28";
			dockRange.step = "1";
			dockRange.value = String(settings.dockWidth);
			dockRange.addEventListener("input", function () {
				settings.dockWidth = Number(dockRange.value);
				dockLabel.textContent = "Right dock width: " + settings.dockWidth + " rem";
				applySettings();
			});
			dockLabel.appendChild(dockRange);
			content.appendChild(dockLabel);

			var actions = document.createElement("div");
			actions.className = "plugin-form-actions";
			actions.style.marginTop = "0.7em";
			var reset = document.createElement("button");
			reset.type = "button";
			reset.className = "plugin-small-button";
			reset.textContent = "Reset defaults";
			reset.addEventListener("click", function () {
				settings = Object.assign({}, defaults);
				railCheckbox.checked = !!settings.verticalRail;
				dockRange.value = String(settings.dockWidth);
				dockLabel.textContent = "Right dock width: " + settings.dockWidth + " rem";
				applySettings();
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

		if (mediaQuery) {
			if (mediaQuery.addEventListener) api.on(mediaQuery, "change", scheduleRefresh);
			else if (mediaQuery.addListener) mediaQuery.addListener(scheduleRefresh);
		}
		api.on(window, "resize", scheduleRefresh);

		var bootAttempts = 0;
		function boot() {
			if (document.querySelector(".drawtogether-paint-container .control-container")) {
				refresh();
				return;
			}
			if (bootAttempts++ < 40) retryTimer = setTimeout(boot, 250);
		}
		boot();
		scheduleRefresh();

		api.addToolbarButton({
			id: "ps-workspace-button",
			label: "Ps Layout",
			title: "Photoshop Workspace settings",
			onClick: openWindow
		});

		api.onUnload(function () {
			if (retryTimer) clearTimeout(retryTimer);
			if (refreshTimer) clearTimeout(refreshTimer);
			if (mediaQuery) {
				if (mediaQuery.removeEventListener) mediaQuery.removeEventListener("change", scheduleRefresh);
				else if (mediaQuery.removeListener) mediaQuery.removeListener(scheduleRefresh);
			}
			restoreTools();
			removeStatusBar();
			root.classList.remove("ps-look-workspace", "ps-has-rail", "ps-no-rail", "ps-app-tool-rail");
			root.style.removeProperty("--ps-dock-width");
			if (existingWindow && existingWindow.parentNode) existingWindow.parentNode.removeChild(existingWindow);
			existingWindow = null;
		});
	}
});
