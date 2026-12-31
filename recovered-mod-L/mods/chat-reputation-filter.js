AnonMods.registerMod({
	id: "chat-reputation-filter",
	name: "Chat Reputation Filter",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		var chat = collab && collab.chat;
		if (!chat) return;

		var settings = Object.assign({
			minRep: 0,
			hideUnlogged: false
		}, api.getSetting("filter", {}));

		function shouldHide(args) {
			if (args.length < 2) return false;
			var user = args[0];
			var userid = args[2];
			if (user === "SERVER" || user === "CLIENT" || user === "GAME") return false;
			if (collab.account && userid === collab.account.id) return false;
			var player = null;
			if (Array.isArray(collab.playerList)) {
				for (var i = 0; i < collab.playerList.length; i++) {
					if (collab.playerList[i].userid === userid || (userid === undefined && collab.playerList[i].name === user)) {
						player = collab.playerList[i];
						break;
					}
				}
			}
			if (settings.hideUnlogged && !player) return true;
			if (Number(settings.minRep) > 0) {
				var rep = player && typeof player.reputation === "number" ? player.reputation : 0;
				if (rep < Number(settings.minRep)) return true;
			}
			return false;
		}

		api.wrapMethod(chat, "addMessage", function (next, thisArg, args) {
			if (shouldHide(args)) return;
			return next();
		});

		api.addStyle(
			".chat-reputation-filter-window .filter-row{display:flex;align-items:center;gap:.5em;margin-top:.55em;font-size:.9em;}" +
			".chat-reputation-filter-window input[type=number]{width:6em;border:1px solid #b8c6d3;border-radius:.3em;padding:.3em .4em;}",
			"anonmod-chat-reputation-filter-style"
		);

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Chat Reputation Filter", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store chat-reputation-filter-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Chat Reputation Filter";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Hide incoming chat messages from low-reputation or unknown users.";
			content.appendChild(subtitle);

			var repRow = document.createElement("label");
			repRow.className = "filter-row";
			repRow.appendChild(document.createTextNode("Hide messages from users below reputation"));
			var repInput = document.createElement("input");
			repInput.type = "number";
			repInput.min = "0";
			repInput.max = "1000000";
			repInput.step = "1";
			repInput.value = String(settings.minRep || 0);
			repInput.addEventListener("input", function () {
				settings.minRep = Math.max(0, Number(repInput.value) || 0);
				api.setSetting("filter", settings);
			});
			repRow.appendChild(repInput);
			content.appendChild(repRow);

			var unloggedRow = document.createElement("label");
			unloggedRow.className = "filter-row";
			var unloggedInput = document.createElement("input");
			unloggedInput.type = "checkbox";
			unloggedInput.checked = !!settings.hideUnlogged;
			unloggedInput.addEventListener("change", function () {
				settings.hideUnlogged = unloggedInput.checked;
				api.setSetting("filter", settings);
			});
			unloggedRow.appendChild(unloggedInput);
			unloggedRow.appendChild(document.createTextNode("Hide messages from players not currently in the player list"));
			content.appendChild(unloggedRow);
		}

		api.addToolbarButton({
			id: "chat-reputation-filter-button",
			label: "Rep Filter",
			title: "Chat Reputation Filter",
			onClick: openWindow
		});
	}
});
