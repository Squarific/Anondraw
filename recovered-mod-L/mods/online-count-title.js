AnonMods.registerMod({
	id: "online-count-title",
	name: "Online Count In Title",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		if (!collab) return;

		function baseTitle() {
			return String(document.title || "AnonDraw").replace(/\s*\(\d+ online\)\s*$/i, "");
		}

		var lastCount = -1;
		function updateTitle() {
			var players = Array.isArray(collab.playerList) ? collab.playerList : [];
			var count = players.length;
			if (count === lastCount) return;
			lastCount = count;
			document.title = baseTitle() + " (" + count + " online)";
		}

		updateTitle();
		var timer = setInterval(updateTitle, 1500);
		api.onUnload(function () {
			clearInterval(timer);
			document.title = baseTitle();
		});
	}
});
