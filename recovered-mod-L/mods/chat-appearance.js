AnonMods.registerMod({
	id: "chat-appearance",
	name: "Chat Appearance",
	version: "1.0.0",
	setup: function (api) {
		var style = document.createElement("style");
		style.setAttribute("data-anonmod", "chat-appearance");
		document.head.appendChild(style);
		api.onUnload(function () {
			if (style.parentNode) style.parentNode.removeChild(style);
		});

		var settings = api.getSetting("appearance", {
			fontSize: 14,
			bold: false,
			monochrome: false,
			dark: false
		});
		settings = Object.assign({ fontSize: 14, bold: false, monochrome: false, dark: false }, settings || {});

		function apply() {
			api.setSetting("appearance", settings);
			var rules = [];
			rules.push(".drawtogether-chat-container .messagecontainer .chat-message{font-size:" + Number(settings.fontSize) + "px !important;}");
			if (settings.bold) rules.push(".drawtogether-chat-container .messagecontainer .chat-message{font-weight:700 !important;}");
			if (settings.monochrome) {
				rules.push(".drawtogether-chat-container .messagecontainer .chat-message,.drawtogether-chat-container .messagecontainer .chat-message *{color:#111 !important;}");
			}
			if (settings.dark) {
				rules.push(".drawtogether-chat-container .messagecontainer{background:#191d21 !important;color:#e9eef2 !important;}");
				rules.push(".drawtogether-chat-container .messagecontainer .chat-message,.drawtogether-chat-container .messagecontainer .chat-message *{color:#e9eef2 !important;}");
				rules.push(".drawtogether-chat-container .inputcontainer{background:#23292f !important;}");
				rules.push(".drawtogether-chat-container .drawtogheter-chat-input{background:#2b333a !important;color:#f2f5f8 !important;}");
				rules.push(".drawtogether-chat-container .drawtogheter-chat-input::placeholder{color:#aab7c2 !important;}");
			}
			if (settings.monochrome && settings.dark) {
				rules.push(".drawtogether-chat-container .messagecontainer .chat-message,.drawtogether-chat-container .messagecontainer .chat-message *{color:#e9eef2 !important;}");
			}
			style.textContent = rules.join("\n");
		}
		apply();

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Chat Appearance", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store chat-appearance-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Chat Appearance";
			content.appendChild(heading);

			var row = document.createElement("label");
			row.className = "plugin-field-label";
			row.textContent = "Chat font size: " + settings.fontSize + "px";
			var range = document.createElement("input");
			range.type = "range";
			range.min = "10";
			range.max = "24";
			range.step = "1";
			range.value = settings.fontSize;
			range.addEventListener("input", function () {
				settings.fontSize = Number(range.value);
				row.textContent = "Chat font size: " + settings.fontSize + "px";
				apply();
			});
			row.appendChild(range);
			content.appendChild(row);

			function checkbox(labelText, key, description) {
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
				var text = document.createElement("span");
				text.textContent = labelText;
				if (description) text.title = description;
				label.appendChild(text);
				content.appendChild(label);
			}

			checkbox("Bold chat text", "bold");
			checkbox("Black & white chat text", "monochrome");
			checkbox("Dark chat panel", "dark");
		}

		api.addToolbarButton({
			id: "chat-appearance-button",
			label: "Chat Style",
			title: "Chat Appearance",
			onClick: openWindow
		});
	}
});
