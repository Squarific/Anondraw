AnonMods.registerMod({
	id: "chat-command-extras",
	name: "Chat Command Extras",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		var chat = collab && collab.chat;
		if (!chat || typeof chat.sendChat !== "function") return;

		function currentCenter() {
			var paint = collab.paint;
			var view = paint.public;
			var canvas = paint.canvasArray && paint.canvasArray[0];
			return [
				Math.round(view.leftTopX + (canvas ? canvas.width : 800) / view.zoom / 2),
				Math.round(view.leftTopY + (canvas ? canvas.height : 600) / view.zoom / 2)
			];
		}

		api.wrapMethod(chat, "sendChat", function (next, thisArg, args) {
			var input = thisArg && thisArg.input ? thisArg.input : document.querySelector(".drawtogheter-chat-input");
			var value = input && typeof input.value === "string" ? input.value.trim() : "";
			if (!value || value.charAt(0) !== "/") return next();
			var match = /^\/([a-zA-Z]+)\s*(.*)$/.exec(value);
			if (!match) return next();
			var command = match[1].toLowerCase();
			var rest = match[2] || "";

			if (command === "nick") {
				if (!rest) { chat.addMessage("Command", "Usage: /nick <name>"); return; }
				input.value = "";
				collab.changeName(rest.slice(0, 32));
				return;
			}
			if (command === "id") {
				input.value = "";
				var id = collab.account && collab.account.id;
				chat.addMessage("ID", id ? "Your account id is " + id : "You are not logged in (guest).");
				return;
			}
			if (command === "timezone") {
				input.value = "";
				var offset = -new Date().getTimezoneOffset() / 60;
				chat.addMessage("Timezone", "UTC" + (offset >= 0 ? "+" : "") + offset);
				return;
			}
			if (command === "share") {
				input.value = "";
				var center = currentCenter();
				var url = "https://www.anondraw.com/collab#" + (collab.current_room || "main") + "," + center[0] + "," + center[1];
				chat.addMessage("Share", url);
				if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).catch(function () {});
				return;
			}
			if (command === "emo") {
				input.value = "";
				window.open("https://www.frankerfacez.com/emoticons/wall", "_blank");
				return;
			}
			if (command === "customsize") {
				var size = Number(rest);
				input.value = "";
				if (!isFinite(size) || size <= 0) { chat.addMessage("Command", "Usage: /customsize <number>"); return; }
				if (collab.paint && typeof collab.paint.changeToolSize === "function") collab.paint.changeToolSize(size, true);
				else if (collab.paint) collab.paint.current_size = size;
				chat.addMessage("Size", "Brush size set to " + size + ".");
				return;
			}
			if (command === "rooms") {
				input.value = "";
				if (typeof collab.openRoomWindow === "function") collab.openRoomWindow();
				return;
			}
			if (command === "who") {
				input.value = "";
				var names = (collab.playerList || []).map(function (player) {
					return collab.getDisplayName ? collab.getDisplayName(player) : player.name;
				});
				chat.addMessage("Players (" + names.length + ")", names.join(", ") || "No players.");
				return;
			}
			if (command === "roll") {
				var sides = Math.max(2, Math.min(100000, parseInt(rest, 10) || 100));
				input.value = "";
				chat.addMessage("Roll", "d" + sides + " → " + (1 + Math.floor(Math.random() * sides)));
				return;
			}
			if (command === "showerrors") {
				input.value = "";
				var nextValue = window.notifyerrors == 1 ? 0 : 1;
				window.notifyerrors = nextValue;
				try { localStorage.setItem("notifyerrors", nextValue); } catch (err) {}
				chat.addMessage("Info", "Display errors " + (nextValue ? "on" : "off") + ".");
				return;
			}
			return next();
		});

		api.addToolbarButton({
			id: "chat-command-extras-button",
			label: "Commands",
			title: "Chat commands: /nick /id /timezone /share /emo /customsize /rooms /who /roll /showerrors",
			onClick: function () {
				chat.addMessage("Commands", "/nick <name>, /id, /timezone, /share, /emo, /customsize <n>, /rooms, /who, /roll [sides], /showerrors");
			}
		});
	}
});
