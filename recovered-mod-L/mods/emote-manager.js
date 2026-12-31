AnonMods.registerMod({
	id: "emote-manager",
	name: "Custom Emote Manager",
	version: "1.0.0",
	setup: function (api) {
		var chat = api.collab && api.collab.chat;
		if (!chat) return;

		var settings = Object.assign({ emotes: [] }, api.getSetting("emotes", {}));
		if (!Array.isArray(settings.emotes)) settings.emotes = [];
		var serverMap = Object.assign({}, chat.customEmotesHash || {});

		function localMap() {
			var map = {};
			settings.emotes.forEach(function (entry) {
				if (entry && entry.name && entry.url) map[entry.name] = entry.url;
			});
			return map;
		}

		if (typeof chat.setCustomEmotes === "function") {
			api.wrapMethod(chat, "setCustomEmotes", function (next, thisArg, args) {
				serverMap = Object.assign({}, args[0] || {});
				args[0] = Object.assign({}, serverMap, localMap());
				return next();
			});
			chat.setCustomEmotes(serverMap);
		}

		api.addStyle(
			".emote-manager-window .emote-add-row{display:flex;gap:.4em;margin-top:.5em;}" +
			".emote-manager-window .emote-add-row input{flex:1;min-width:0;}" +
			".emote-manager-window .emote-list{display:flex;flex-direction:column;gap:.4em;margin-top:.55em;max-height:14em;overflow:auto;}" +
			".emote-manager-window .emote-row{display:flex;align-items:center;gap:.5em;background:#fff;border:1px solid #c7d3dd;border-radius:.3em;padding:.35em .5em;}" +
			".emote-manager-window .emote-row img{width:28px;height:28px;object-fit:contain;}" +
			".emote-manager-window .emote-row-name{font-weight:600;color:#233445;cursor:pointer;}" +
			".emote-manager-window .emote-row-url{flex:1;font-size:.78em;color:#667585;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
			".emote-manager-window .emote-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-emote-manager-style"
		);

		function insertEmote(name) {
			var input = document.querySelector(".drawtogheter-chat-input");
			if (!input) return;
			input.value = (input.value ? input.value + " " : "") + name + " ";
			input.focus();
		}

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Custom Emote Manager", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store emote-manager-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Custom Emote Manager";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Add local emotes visible to you. Use the emote name in chat to render the image.";
			content.appendChild(subtitle);

			var nameInput = document.createElement("input");
			nameInput.type = "text"; nameInput.className = "plugin-field-input"; nameInput.placeholder = "Emote name (e.g. catjam)";
			content.appendChild(nameInput);
			var urlRow = document.createElement("div");
			urlRow.className = "emote-add-row";
			var urlInput = document.createElement("input");
			urlInput.type = "text"; urlInput.className = "plugin-field-input"; urlInput.placeholder = "https://... image/gif URL";
			urlRow.appendChild(urlInput);
			var add = document.createElement("button");
			add.type = "button"; add.className = "plugin-small-button"; add.textContent = "Add emote";
			urlRow.appendChild(add);
			content.appendChild(urlRow);

			var list = document.createElement("div");
			list.className = "emote-list";
			content.appendChild(list);
			var status = document.createElement("div");
			status.className = "emote-status";
			content.appendChild(status);
			function setStatus(text) { status.textContent = text || ""; }

			function apply() {
				api.setSetting("emotes", settings);
				if (typeof chat.setCustomEmotes === "function") chat.setCustomEmotes(serverMap);
				render();
			}

			function render() {
				while (list.firstChild) list.removeChild(list.firstChild);
				if (!settings.emotes.length) {
					var empty = document.createElement("div");
					empty.className = "plugin-empty plugin-empty-small";
					empty.textContent = "No local emotes yet.";
					list.appendChild(empty);
					return;
				}
				settings.emotes.forEach(function (entry, index) {
					var row = document.createElement("div");
					row.className = "emote-row";
					var img = document.createElement("img");
					img.src = entry.url; img.alt = entry.name;
					row.appendChild(img);
					var name = document.createElement("span");
					name.className = "emote-row-name";
					name.textContent = entry.name;
					name.title = "Click to insert into chat";
					name.addEventListener("click", function () { insertEmote(entry.name); });
					row.appendChild(name);
					var url = document.createElement("span");
					url.className = "emote-row-url";
					url.textContent = entry.url;
					row.appendChild(url);
					var del = document.createElement("button");
					del.type = "button"; del.className = "plugin-small-button plugin-danger-button"; del.textContent = "Delete";
					del.addEventListener("click", function () {
						settings.emotes.splice(index, 1);
						apply();
						setStatus("Deleted local emote.");
					});
					row.appendChild(del);
					list.appendChild(row);
				});
			}

			add.addEventListener("click", function () {
				var name = nameInput.value.trim();
				var url = urlInput.value.trim();
				if (!name || !url) { setStatus("Enter both a name and an image URL."); return; }
				settings.emotes = settings.emotes.filter(function (entry) { return entry.name !== name; });
				settings.emotes.push({ name: name, url: url });
				nameInput.value = ""; urlInput.value = "";
				apply();
				setStatus("Added emote " + name + ".");
			});

			render();
		}

		api.addToolbarButton({
			id: "emote-manager-button",
			label: "Emotes",
			title: "Custom Emote Manager",
			onClick: openWindow
		});
	}
});
