AnonMods.registerMod({
	id: "grid-snap-guides",
	name: "Grid Snap & Guides",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint || typeof paint.addUserDrawing !== "function") return;
		var container = paint.container;
		if (!container) return;

		var settings = Object.assign({ enabled: false, showGrid: true, gridSize: 50 }, api.getSetting("gridsnap", {}));

		api.addStyle(
			".anonmod-grid-snap-overlay{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:12;display:none;}" +
			".grid-snap-window .snap-row{display:flex;align-items:center;gap:.5em;margin-top:.5em;font-size:.9em;}" +
			".grid-snap-window input[type=number]{width:6em;border:1px solid #b8c6d3;border-radius:.3em;padding:.3em .4em;}",
			"anonmod-grid-snap-style"
		);

		var overlay = document.createElement("div");
		overlay.className = "anonmod-grid-snap-overlay";
		container.appendChild(overlay);

		var timer = setInterval(updateOverlay, 180);
		function updateOverlay() {
			if (!settings.enabled || !settings.showGrid) {
				overlay.style.display = "none";
				return;
			}
			var size = Math.max(2, Number(settings.gridSize) || 50);
			var zoom = paint.local && paint.local.zoom ? paint.local.zoom : 1;
			var spacing = Math.max(4, size * zoom);
			var left = paint.local ? -paint.local.leftTopX * zoom : 0;
			var top = paint.local ? -paint.local.leftTopY * zoom : 0;
			overlay.style.display = "block";
			overlay.style.backgroundImage = "linear-gradient(to right, rgba(255,255,255,.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.35) 1px, transparent 1px)";
			overlay.style.backgroundSize = spacing + "px " + spacing + "px";
			overlay.style.backgroundPosition = (left % spacing) + "px " + (top % spacing) + "px";
		}

		function snapValue(value) {
			var size = Math.max(1, Number(settings.gridSize) || 50);
			return Math.round(value / size) * size;
		}

		api.wrapMethod(paint, "addUserDrawing", function (next, thisArg, args) {
			var drawing = args[0];
			if (settings.enabled && drawing && typeof drawing === "object") {
				if (drawing.type === "path" && Array.isArray(drawing.points)) {
					drawing.points = drawing.points.map(function (point) { return [snapValue(point[0]), snapValue(point[1])]; });
				} else if (drawing.type === "line") {
					drawing.x = snapValue(drawing.x); drawing.y = snapValue(drawing.y);
					drawing.x1 = snapValue(drawing.x1); drawing.y1 = snapValue(drawing.y1);
				} else if (typeof drawing.x === "number" && typeof drawing.y === "number") {
					drawing.x = snapValue(drawing.x); drawing.y = snapValue(drawing.y);
				}
			}
			return next();
		});

		api.onUnload(function () {
			clearInterval(timer);
			if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Grid Snap & Guides", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store grid-snap-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Grid Snap & Guides";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Snap new drawing coordinates to a world-space grid and optional visual overlay.";
			content.appendChild(subtitle);

			var enableRow = document.createElement("label");
			enableRow.className = "snap-row";
			var enable = document.createElement("input");
			enable.type = "checkbox"; enable.checked = !!settings.enabled;
			enable.addEventListener("change", function () { settings.enabled = enable.checked; api.setSetting("gridsnap", settings); updateOverlay(); });
			enableRow.appendChild(enable);
			enableRow.appendChild(document.createTextNode("Enable grid snapping"));
			content.appendChild(enableRow);

			var gridRow = document.createElement("label");
			gridRow.className = "snap-row";
			var show = document.createElement("input");
			show.type = "checkbox"; show.checked = !!settings.showGrid;
			show.addEventListener("change", function () { settings.showGrid = show.checked; api.setSetting("gridsnap", settings); updateOverlay(); });
			gridRow.appendChild(show);
			gridRow.appendChild(document.createTextNode("Show grid overlay"));
			content.appendChild(gridRow);

			var sizeRow = document.createElement("label");
			sizeRow.className = "snap-row";
			sizeRow.appendChild(document.createTextNode("Grid size (world px)"));
			var sizeInput = document.createElement("input");
			sizeInput.type = "number"; sizeInput.min = "2"; sizeInput.max = "10000"; sizeInput.step = "1";
			sizeInput.value = String(settings.gridSize);
			sizeInput.addEventListener("input", function () {
				settings.gridSize = Math.max(2, Math.min(10000, Number(sizeInput.value) || 50));
				api.setSetting("gridsnap", settings);
				updateOverlay();
			});
			sizeRow.appendChild(sizeInput);
			content.appendChild(sizeRow);
		}

		api.addToolbarButton({
			id: "grid-snap-button",
			label: "Snap Grid",
			title: "Grid Snap & Guides",
			onClick: openWindow
		});
		updateOverlay();
	}
});
