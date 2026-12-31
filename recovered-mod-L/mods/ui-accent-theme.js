AnonMods.registerMod({
	id: "ui-accent-theme",
	name: "UI Accent Theme",
	version: "1.0.0",
	setup: function (api) {
		var style = document.createElement("style");
		style.setAttribute("data-anonmod", "ui-accent-theme");
		document.head.appendChild(style);
		api.onUnload(function () {
			if (style.parentNode) style.parentNode.removeChild(style);
		});

		var hues = [0, 19, 38, 57, 76, 95, 114, 133, 152, 171, 190, 209, 228, 247, 266, 285, 304, 323, 342];

		function applyHue(hue) {
			if (hue === null || hue === undefined || hue === "default") {
				style.textContent = "";
				return;
			}
			hue = Number(hue);
			api.setSetting("hue", hue);
			style.textContent =
				".drawtogether-control-container{background:hsl(" + hue + ",38%,34%) !important;}" +
				".control-container{background:hsla(" + hue + ",33%,15%,1) !important;}" +
				".gui-window .titlecontainer,.drawtogether-window .titlecontainer,.coords-window .titlecontainer,.msettings_title_bar{background-color:hsl(" + hue + ",38%,34%) !important;}" +
				".pluginstore-button,.gui-prompt-button,.drawtogether-button,.msettings_button{background-color:hsl(" + hue + ",38%,34%) !important;}" +
				".pluginstore-button:hover,.gui-prompt-button:hover,.drawtogether-button:hover,.msettings_button:hover{background-color:hsl(" + hue + ",38%,22%) !important;}" +
				".gui-window .content{background:hsl(" + hue + ",14%,93%) !important;}";
		}

		var savedHue = api.getSetting("hue", null);
		if (savedHue !== null && savedHue !== undefined) applyHue(savedHue);

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "UI Accent Theme", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store ui-accent-theme-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "UI Accent Theme";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Choose an accent hue for toolbars, window title bars and buttons.";
			content.appendChild(subtitle);

			var grid = document.createElement("div");
			grid.style.display = "grid";
			grid.style.gridTemplateColumns = "repeat(auto-fill, minmax(2.5em, 1fr))";
			grid.style.gap = "0.4em";
			grid.style.marginTop = "0.6em";
			hues.forEach(function (hue) {
				var button = document.createElement("button");
				button.type = "button";
				button.title = "Hue " + hue + "°";
				button.style.height = "2.2em";
				button.style.border = "2px solid #233445";
				button.style.borderRadius = "0.3em";
				button.style.background = "hsl(" + hue + ",65%,45%)";
				button.style.cursor = "pointer";
				button.addEventListener("click", function () { applyHue(hue); });
				grid.appendChild(button);
			});
			content.appendChild(grid);

			var reset = document.createElement("button");
			reset.type = "button";
			reset.className = "pluginstore-button";
			reset.style.marginTop = "0.7em";
			reset.textContent = "Use default theme";
			reset.addEventListener("click", function () {
				api.setSetting("hue", null);
				applyHue(null);
			});
			content.appendChild(reset);
		}

		api.addToolbarButton({
			id: "ui-accent-theme-button",
			label: "Theme",
			title: "UI Accent Theme",
			onClick: openWindow
		});
	}
});
