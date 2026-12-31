AnonMods.registerMod({
	id: "chat-keyword-highlight",
	name: "Chat Keyword Highlight",
	version: "1.0.0",
	setup: function (api) {
		var chat = api.collab && api.collab.chat;
		if (!chat) return;

		var settings = Object.assign({ keywords: [] }, api.getSetting("highlight", {}));
		if (!Array.isArray(settings.keywords)) settings.keywords = [];

		api.addStyle(
			".chat-message.anonmod-chat-keyword-highlight{background:rgba(255,215,0,.28) !important;border-left:3px solid #d4a600;padding-left:.25em !important;}",
			"anonmod-chat-keyword-highlight-style"
		);

		function parseKeywords(value) {
			if (Array.isArray(value)) return value;
			return String(value || "").split(/[\n,]+/).map(function (word) { return word.trim(); }).filter(Boolean);
		}

		function matches(text) {
			if (!settings.keywords.length) return false;
			var lower = String(text || "").toLowerCase();
			return settings.keywords.some(function (keyword) {
				return keyword && lower.indexOf(keyword.toLowerCase()) !== -1;
			});
		}

		api.wrapMethod(chat, "addMessage", function (next, thisArg, args) {
			var result = next();
			try {
				var message = args.length > 1 ? args[1] : args[0];
				if (matches(message) && thisArg.messagesDom && thisArg.messagesDom.lastChild) {
					thisArg.messagesDom.lastChild.classList.add("anonmod-chat-keyword-highlight");
				}
			} catch (err) {}
			return result;
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Chat Keyword Highlight", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store chat-keyword-highlight-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Chat Keyword Highlight";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Highlight chat messages containing any keyword. Separate words with commas or new lines.";
			content.appendChild(subtitle);

			var label = document.createElement("label");
			label.className = "plugin-field-label";
			label.textContent = "Keywords";
			var textarea = document.createElement("textarea");
			textarea.className = "plugin-field-input";
			textarea.placeholder = "example: trade, art request, my project";
			textarea.value = settings.keywords.join(", ");
			textarea.addEventListener("input", function () {
				settings.keywords = parseKeywords(textarea.value);
				api.setSetting("highlight", settings);
			});
			label.appendChild(textarea);
			content.appendChild(label);
		}

		api.addToolbarButton({
			id: "chat-keyword-highlight-button",
			label: "Keywords",
			title: "Chat Keyword Highlight",
			onClick: openWindow
		});
	}
});
