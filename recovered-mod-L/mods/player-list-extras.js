AnonMods.registerMod({
	id: "player-list-extras",
	name: "Player List Extras",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		if (!collab) return;

		var settings = Object.assign({
			showCrown: true,
			compact: false,
			highlightSelf: true
		}, api.getSetting("playerlist", {}));

		var style = document.createElement("style");
		style.setAttribute("data-anonmod", "player-list-extras");
		document.head.appendChild(style);
		function applyCss() {
			style.textContent =
				".drawtogether-info-playerlist{font-size:" + (settings.compact ? "0.78em" : "inherit") + ";}" +
				(settings.compact ? ".drawtogether-info-playerlist .drawtogether-player{padding-top:1px !important;padding-bottom:1px !important;}" : "") +
				(settings.highlightSelf ? ".drawtogether-info-playerlist .drawtogether-player.anonmod-self-player{background:rgba(69,103,137,.22);border-left:3px solid #456789;}" : "") +
				".anonmod-crown{color:#c7951b;font-weight:700;margin-right:2px;}";
		}
		applyCss();
		api.onUnload(function () { if (style.parentNode) style.parentNode.removeChild(style); });

		api.wrapMethod(collab, "updatePlayerList", function (next, thisArg, args) {
			var result = next();
			try {
				var list = document.querySelectorAll(".drawtogether-info-playerlist .drawtogether-player");
				var players = Array.isArray(collab.playerList) ? collab.playerList : [];
				for (var i = 0; i < list.length; i++) {
					var player = players[i];
					if (settings.highlightSelf && player && collab.account && player.userid === collab.account.id) {
						list[i].classList.add("anonmod-self-player");
					}
					if (settings.showCrown && i === 0 && !list[i].querySelector(".anonmod-crown")) {
						var crown = document.createElement("span");
						crown.className = "anonmod-crown";
						crown.textContent = "👑";
						crown.title = "Top player on the list";
						list[i].insertBefore(crown, list[i].firstChild);
					}
				}
			} catch (err) {}
			return result;
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Player List Extras", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = windowDom.appendChild(document.createElement("div"));
			content.className = "content plugin-store player-list-extras-window";
			var heading = document.createElement("h2");
			heading.textContent = "Player List Extras";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Decorates and compacts the player list.";
			content.appendChild(subtitle);
			[["showCrown", "Show crown next to the top player"], ["compact", "Compact player list spacing"], ["highlightSelf", "Highlight your own row"]].forEach(function (entry) {
				var label = document.createElement("label");
				label.style.display = "flex"; label.style.alignItems = "center"; label.style.gap = "0.5em"; label.style.marginTop = "0.5em";
				var input = document.createElement("input");
				input.type = "checkbox"; input.checked = !!settings[entry[0]];
				input.addEventListener("change", function () {
					settings[entry[0]] = input.checked;
					api.setSetting("playerlist", settings);
					applyCss();
					if (collab.updatePlayerList) collab.updatePlayerList();
				});
				label.appendChild(input);
				label.appendChild(document.createTextNode(entry[1]));
				content.appendChild(label);
			});
		}

		api.addToolbarButton({
			id: "player-list-extras-button",
			label: "Player List",
			title: "Player List Extras",
			onClick: openWindow
		});
	}
});
