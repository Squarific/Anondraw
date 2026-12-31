AnonMods.registerMod({
	id: "spawn-countdown",
	name: "Spawn Countdown",
	version: "1.0.0",
	setup: function (api) {
		var chat = api.collab && api.collab.chat;
		if (!chat) return;

		function spawnCountdownText() {
			var now = Date.now();
			var base = 1508155169891;
			var period = 2 * 7 * 24 * 60 * 60 * 1000;
			var elapsed = ((now - base) % period + period) % period;
			var remaining = period - elapsed;
			var days = Math.floor(remaining / 86400000);
			remaining -= days * 86400000;
			var hours = Math.floor(remaining / 3600000);
			remaining -= hours * 3600000;
			var minutes = Math.floor(remaining / 60000);
			remaining -= minutes * 60000;
			var seconds = Math.floor(remaining / 1000);
			return "New spawn in " + days + "d " + hours + "h " + minutes + "m " + seconds + "s";
		}

		function announceSpawn() {
			chat.addMessage("Spawn", spawnCountdownText());
		}

		if (typeof chat.sendChat === "function") {
			api.wrapMethod(chat, "sendChat", function (next, thisArg, args) {
				var input = thisArg && thisArg.input ? thisArg.input : document.querySelector(".drawtogheter-chat-input");
				var value = input && typeof input.value === "string" ? input.value.trim() : "";
				if (/^\/spawn$/i.test(value)) {
					input.value = "";
					announceSpawn();
					return;
				}
				return next();
			});
		}

		api.addToolbarButton({
			id: "spawn-countdown-button",
			label: "Spawn",
			title: "Show the next spawn countdown",
			onClick: announceSpawn
		});
	}
});
