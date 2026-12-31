AnonMods.registerMod({
	id: "afk-toggle",
	name: "AFK Toggle",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		if (!collab || typeof collab.setAfk !== "function") return;

		var button = api.addToolbarButton({
			id: "afk-toggle-button",
			label: "AFK",
			title: "Toggle AFK status manually",
			onClick: toggle
		});

		function sync() {
			if (!button) return;
			var isAfk = !!collab.isAfk;
			button.textContent = isAfk ? "AFK On" : "AFK";
			button.title = isAfk ? "You are marked AFK — click to return" : "Toggle AFK status manually";
			if (button.style) {
				button.style.background = isAfk ? "hsl(8,55%,42%)" : "";
				button.style.color = isAfk ? "#fff" : "";
			}
		}

		function toggle() {
			var next = !collab.isAfk;
			collab.setAfk(next);
			sync();
			if (collab.chat && typeof collab.chat.addMessage === "function") {
				collab.chat.addMessage("Status", next ? "You are now marked AFK." : "You are no longer AFK.");
			}
		}

		if (typeof collab.sendChat === "function") {
			api.wrapMethod(collab, "sendChat", function (next, thisArg, args) {
				var input = document.querySelector(".drawtogheter-chat-input");
				var value = input && typeof input.value === "string" ? input.value.trim() : "";
				if (/^\/afk$/i.test(value)) {
					input.value = "";
					collab.setAfk(true);
					sync();
					if (collab.chat && typeof collab.chat.addMessage === "function") collab.chat.addMessage("Status", "You are now marked AFK.");
					return;
				}
				if (/^\/back$/i.test(value)) {
					input.value = "";
					collab.setAfk(false);
					sync();
					if (collab.chat && typeof collab.chat.addMessage === "function") collab.chat.addMessage("Status", "You are no longer AFK.");
					return;
				}
				return next();
			});
		}

		api.wrapMethod(collab, "setAfk", function (next, thisArg, args) {
			var result = next();
			setTimeout(sync, 0);
			return result;
		});

		sync();
	}
});
