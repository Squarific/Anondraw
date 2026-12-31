AnonMods.registerMod({
	id: "layout-modes",
	name: "Layout Modes",
	version: "1.0.0",
	setup: function (api) {
		if (!document.querySelector(".drawtogether-control-container")) return;
		var root = document.documentElement;

		var defaults = {
			chatSide: "right",
			chatWidth: 20,
			chatTop: 40,
			transparentChat: false,
			clickThroughChat: false,
			verticalToolbar: false
		};
		var settings = Object.assign({}, defaults, api.getSetting("layout", {}));
		function normalize() {
			settings.chatSide = settings.chatSide === "left" ? "left" : "right";
			settings.chatWidth = Math.max(14, Math.min(42, Number(settings.chatWidth) || defaults.chatWidth));
			settings.chatTop = Math.max(0, Math.min(85, Number(settings.chatTop)));
			settings.transparentChat = !!settings.transparentChat;
			settings.clickThroughChat = !!settings.clickThroughChat;
			settings.verticalToolbar = !!settings.verticalToolbar;
		}
		normalize();

		api.addStyle("", "anonmod-layout-modes-style");
		var styleEl = document.getElementById("anonmod-layout-modes-style");
		var existingWindow = null;
		var ui = null;

		function buildCss() {
			return [
				"html.anonmod-layout-modes .drawtogether-chat-container{width:var(--anonmod-chat-width,20rem) !important;top:var(--anonmod-chat-top,40%) !important;bottom:0 !important;left:auto;right:0;}",
				"html.anonmod-layout-modes .drawtogether-chat-toggle{right:var(--anonmod-chat-width,20rem) !important;left:auto !important;}",
				"html.anonmod-layout-modes.anonmod-layout-chat-left .drawtogether-chat-container{left:0 !important;right:auto !important;}",
				"html.anonmod-layout-modes.anonmod-layout-chat-left .drawtogether-chat-toggle{left:var(--anonmod-chat-width,20rem) !important;right:auto !important;border-radius:0 .3em .3em 0;}",
				"html.anonmod-layout-modes.drawtogether-chat-hidden .drawtogether-chat-toggle{right:0 !important;left:auto !important;}",
				"html.anonmod-layout-modes.anonmod-layout-chat-left.drawtogether-chat-hidden .drawtogether-chat-toggle{left:0 !important;right:auto !important;}",
				"html.anonmod-layout-modes.anonmod-layout-transparent-chat .drawtogether-chat-container{background:rgba(224,229,231,.24) !important;backdrop-filter:blur(2px);}",
				"html.anonmod-layout-modes.anonmod-layout-transparent-chat .drawtogether-chat-container .chat-message{background:rgba(255,255,255,.26) !important;}",
				"html.anonmod-layout-modes.anonmod-layout-transparent-chat .drawtogether-chat-container .messagecontainer{background:rgba(255,255,255,.06);}",
				"html.anonmod-layout-modes.anonmod-layout-through-chat .drawtogether-chat-container{pointer-events:none !important;}",
				"html.anonmod-layout-modes.anonmod-layout-through-chat .drawtogether-chat-container .inputcontainer,",
				"html.anonmod-layout-modes.anonmod-layout-through-chat .drawtogether-chat-container .inputcontainer *,",
				"html.anonmod-layout-modes.anonmod-layout-through-chat .drawtogether-chat-container .chat-emote-toggle,",
				"html.anonmod-layout-modes.anonmod-layout-through-chat .drawtogether-chat-container .chat-emote-picker,",
				"html.anonmod-layout-modes.anonmod-layout-through-chat .drawtogether-chat-container .emote-picker,",
				"html.anonmod-layout-modes.anonmod-layout-through-chat .drawtogether-chat-container button,",
				"html.anonmod-layout-modes.anonmod-layout-through-chat .drawtogether-chat-toggle{pointer-events:auto !important;}",
				"html.anonmod-layout-modes.anonmod-layout-vertical-toolbar .drawtogether-control-container{position:absolute !important;top:0 !important;left:0 !important;right:auto !important;bottom:0 !important;width:2.9rem !important;height:100% !important;min-height:0 !important;flex-direction:column !important;align-items:stretch !important;justify-content:flex-start !important;overflow-x:hidden !important;overflow-y:auto !important;white-space:normal !important;padding:.35em .2em !important;gap:.25em !important;box-shadow:2px 0 8px rgba(20,35,50,.22) !important;}",
				"html.anonmod-layout-modes.anonmod-layout-vertical-toolbar .drawtogether-control-container > *{flex:0 0 auto !important;width:100% !important;box-sizing:border-box !important;}",
				"html.anonmod-layout-modes.anonmod-layout-vertical-toolbar .drawtogether-control-container .control-button,",
				"html.anonmod-layout-modes.anonmod-layout-vertical-toolbar .drawtogether-control-container .control-text-input{width:100% !important;min-width:0 !important;margin:0 !important;padding:0 .2em !important;font-size:.62rem !important;height:2.05rem !important;min-height:2.05rem !important;overflow:hidden;text-overflow:ellipsis;}",
				"html.anonmod-layout-modes.anonmod-layout-vertical-toolbar .drawtogether-paint-container{left:2.9rem !important;right:0 !important;width:auto !important;top:0 !important;}",
				"html.anonmod-layout-modes.anonmod-layout-vertical-toolbar.drawtogether-chat-hidden .drawtogether-control-container{width:2.9rem !important;height:100% !important;}",
				"html.anonmod-layout-modes .drawtogether-chat-container{transition:width .15s ease,top .15s ease,left .15s ease,right .15s ease;}"
			].join("\n");
		}

		function apply() {
			normalize();
			root.classList.add("anonmod-layout-modes");
			root.classList.toggle("anonmod-layout-chat-left", settings.chatSide === "left");
			root.classList.toggle("anonmod-layout-transparent-chat", settings.transparentChat);
			root.classList.toggle("anonmod-layout-through-chat", settings.clickThroughChat);
			root.classList.toggle("anonmod-layout-vertical-toolbar", settings.verticalToolbar);
			root.style.setProperty("--anonmod-chat-width", settings.chatWidth + "rem");
			root.style.setProperty("--anonmod-chat-top", settings.chatTop + "%");
			if (styleEl) styleEl.textContent = buildCss();
			api.setSetting("layout", settings);
		}

		function cleanupRoot() {
			root.classList.remove(
				"anonmod-layout-modes",
				"anonmod-layout-chat-left",
				"anonmod-layout-transparent-chat",
				"anonmod-layout-through-chat",
				"anonmod-layout-vertical-toolbar"
			);
			root.style.removeProperty("--anonmod-chat-width");
			root.style.removeProperty("--anonmod-chat-top");
		}

		function reset() {
			settings = Object.assign({}, defaults);
			apply();
			if (ui && ui.sync) ui.sync();
		}

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Layout Modes", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = windowDom.appendChild(document.createElement("div"));
			content.className = "content plugin-store layout-modes-window";

			var heading = document.createElement("h2");
			heading.textContent = "Layout Modes";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Move and resize chat, use transparent or click-through chat, or switch the main toolbar to a vertical sidebar. Changes apply immediately.";
			content.appendChild(subtitle);

			var sideRow = document.createElement("label");
			sideRow.className = "plugin-field-label";
			sideRow.style.marginTop = "0.55em";
			sideRow.textContent = "Chat side";
			var sideSelect = document.createElement("select");
			sideSelect.className = "plugin-field-input";
			["right", "left"].forEach(function (value) {
				var opt = document.createElement("option");
				opt.value = value;
				opt.textContent = value === "left" ? "Left side" : "Right side";
				sideSelect.appendChild(opt);
			});
			sideRow.appendChild(sideSelect);
			content.appendChild(sideRow);

			function slider(labelText, key, min, max, step, suffix) {
				var label = document.createElement("label");
				label.className = "plugin-field-label";
				label.style.marginTop = "0.55em";
				label.textContent = labelText + ": " + settings[key] + suffix;
				var input = document.createElement("input");
				input.type = "range";
				input.min = String(min); input.max = String(max); input.step = String(step);
				input.value = String(settings[key]);
				input.addEventListener("input", function () {
					settings[key] = Number(input.value);
					label.childNodes[0].nodeValue = labelText + ": " + settings[key] + suffix;
					apply();
				});
				label.appendChild(input);
				content.appendChild(label);
				return { label: label, input: input, text: labelText, suffix: suffix };
			}
			var widthControl = slider("Chat width", "chatWidth", 14, 42, 1, " rem");
			var topControl = slider("Chat top", "chatTop", 0, 85, 1, "%");

			function checkbox(labelText, key) {
				var label = document.createElement("label");
				label.style.display = "flex";
				label.style.alignItems = "center";
				label.style.gap = "0.5em";
				label.style.marginTop = "0.55em";
				var input = document.createElement("input");
				input.type = "checkbox";
				input.checked = !!settings[key];
				input.addEventListener("change", function () {
					settings[key] = input.checked;
					apply();
				});
				label.appendChild(input);
				label.appendChild(document.createTextNode(labelText));
				content.appendChild(label);
				return { label: label, input: input };
			}
			var transparentControl = checkbox("Transparent chat background", "transparentChat");
			var throughControl = checkbox("Click-through (across) chat — draw behind messages", "clickThroughChat");
			var verticalControl = checkbox("Vertical left tool sidebar", "verticalToolbar");

			var actions = document.createElement("div");
			actions.className = "plugin-form-actions";
			actions.style.marginTop = "0.65em";
			var resetBtn = document.createElement("button");
			resetBtn.type = "button";
			resetBtn.className = "plugin-small-button";
			resetBtn.textContent = "Reset defaults";
			resetBtn.addEventListener("click", reset);
			actions.appendChild(resetBtn);
			var closeBtn = document.createElement("button");
			closeBtn.type = "button";
			closeBtn.className = "plugin-small-button";
			closeBtn.textContent = "Close";
			closeBtn.addEventListener("click", function () {
				if (windowDom.parentNode) windowDom.parentNode.removeChild(windowDom);
				existingWindow = null;
				ui = null;
			});
			actions.appendChild(closeBtn);
			content.appendChild(actions);

			function sync() {
				sideSelect.value = settings.chatSide;
				widthControl.input.value = String(settings.chatWidth);
				widthControl.label.childNodes[0].nodeValue = widthControl.text + ": " + settings.chatWidth + widthControl.suffix;
				topControl.input.value = String(settings.chatTop);
				topControl.label.childNodes[0].nodeValue = topControl.text + ": " + settings.chatTop + topControl.suffix;
				transparentControl.input.checked = !!settings.transparentChat;
				throughControl.input.checked = !!settings.clickThroughChat;
				verticalControl.input.checked = !!settings.verticalToolbar;
			}

			sideSelect.addEventListener("change", function () {
				settings.chatSide = sideSelect.value;
				apply();
			});

			ui = { sync: sync };
			sync();

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			api.on(closeButton, "click", function () {
				existingWindow = null;
				ui = null;
			});
		}

		apply();
		api.onUnload(cleanupRoot);
		api.onUnload(function () {
			if (existingWindow && existingWindow.parentNode) existingWindow.parentNode.removeChild(existingWindow);
			existingWindow = null;
			ui = null;
		});

		api.addToolbarButton({
			id: "layout-modes-button",
			label: "Layout",
			title: "Layout Modes",
			onClick: openWindow
		});

		var service = {
			getSettings: function () { return Object.assign({}, settings); },
			apply: apply,
			reset: reset
		};
		window.AnonModLayoutModes = service;
		api.onUnload(function () {
			if (window.AnonModLayoutModes === service) delete window.AnonModLayoutModes;
		});
	}
});
