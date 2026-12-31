AnonMods.registerMod({
	id: "perspective-helper",
	name: "Perspective Helper",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		var settings = Object.assign({
			points: { A: null, B: null, C: null },
			active: "A"
		}, api.getSetting("perspective", {}));
		if (!settings.points) settings.points = { A: null, B: null, C: null };

		var mode = null; // "set-A"/"project-A" etc.
		var existingWindow = null;

		api.addStyle(
			".perspective-helper-window .perspective-point-row{display:flex;align-items:center;gap:.45em;background:#fff;border:1px solid #c7d3dd;border-radius:.3em;padding:.45em .55em;margin-top:.45em;}" +
			".perspective-helper-window .perspective-point-name{font-weight:700;min-width:2.4em;color:#233445;}" +
			".perspective-helper-window .perspective-point-coords{flex:1;font-size:.82em;color:#667585;}" +
			".perspective-helper-window .perspective-mode-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.5em;}",
			"anonmod-perspective-helper-style"
		);

		function eventWorldPoint(event) {
			var coords = paint.getCoords ? paint.getCoords(event) : [event.clientX, event.clientY];
			var scaled = paint.scaledCoords ? paint.scaledCoords(coords, event) : coords;
			return [
				paint.local.leftTopX + scaled[0] / paint.local.zoom,
				paint.local.leftTopY + scaled[1] / paint.local.zoom
			];
		}

		function setMode(nextMode) {
			mode = nextMode;
			if (existingWindow && existingWindow.parentNode) {
				var status = existingWindow.querySelector(".perspective-mode-status");
				if (status) status.textContent = mode ? "Click on the canvas to set/project using point " + mode + ". Esc cancels." : "";
			}
		}

		function updateRender() {
			if (!existingWindow || !existingWindow.parentNode) return;
			["A", "B", "C"].forEach(function (key) {
				var coord = existingWindow.querySelector(".perspective-point-coords[data-point='" + key + "']");
				if (!coord) return;
				var point = settings.points[key];
				coord.textContent = point ? Math.round(point[0]) + ", " + Math.round(point[1]) : "not set";
			});
		}

		api.on(paint.effectsCanvas, "mousedown", function (event) {
			if (!mode || event.button !== 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			var point = eventWorldPoint(event);
			var key = mode.split("-")[1];
			if (mode.indexOf("set-") === 0) {
				settings.points[key] = point;
				settings.active = key;
				api.setSetting("perspective", settings);
				updateRender();
				setMode(null);
				return;
			}
			var vp = settings.points[key];
			if (!vp) {
				setMode(null);
				return;
			}
			var dx = point[0] - vp[0];
			var dy = point[1] - vp[1];
			var len = Math.sqrt(dx * dx + dy * dy) || 1;
			var factor = 4000 / len;
			var endX = point[0] + dx * factor;
			var endY = point[1] + dy * factor;
			paint.addUserDrawing({
				type: "line",
				x: point[0],
				y: point[1],
				x1: endX,
				y1: endY,
				size: Number(paint.current_size) || 3,
				color: paint.current_color,
				captype: paint.captype || "round"
			});
			setMode(null);
		}, true);

		api.on(document, "keydown", function (event) {
			if (event.key === "Escape" && mode) setMode(null);
		});

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Perspective Helper", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			api.onUnload(function () { setMode(null); });
			var content = document.createElement("div");
			content.className = "content plugin-store perspective-helper-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Perspective Helper";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Save up to three vanishing points. Project a line from a vanishing point through any canvas click using the current brush style.";
			content.appendChild(subtitle);

			var status = document.createElement("div");
			status.className = "perspective-mode-status";

			["A", "B", "C"].forEach(function (key) {
				var row = document.createElement("div");
				row.className = "perspective-point-row";
				var name = document.createElement("span");
				name.className = "perspective-point-name";
				name.textContent = "Point " + key;
				row.appendChild(name);
				var coords = document.createElement("span");
				coords.className = "perspective-point-coords";
				coords.setAttribute("data-point", key);
				row.appendChild(coords);

				var set = document.createElement("button");
				set.type = "button";
				set.className = "plugin-small-button";
				set.textContent = "Set from click";
				set.addEventListener("click", function () { setMode("set-" + key); });
				row.appendChild(set);

				var project = document.createElement("button");
				project.type = "button";
				project.className = "plugin-small-button";
				project.textContent = "Project line";
				project.addEventListener("click", function () { setMode("project-" + key); });
				row.appendChild(project);
				content.appendChild(row);
			});

			var clear = document.createElement("button");
			clear.type = "button";
			clear.className = "plugin-small-button plugin-danger-button";
			clear.style.marginTop = "0.5em";
			clear.textContent = "Clear points";
			clear.addEventListener("click", function () {
				settings.points = { A: null, B: null, C: null };
				api.setSetting("perspective", settings);
				updateRender();
			});
			content.appendChild(clear);
			content.appendChild(status);
			updateRender();

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", function () { setMode(null); });
		}

		api.addToolbarButton({
			id: "perspective-helper-button",
			label: "Perspective",
			title: "Perspective Helper",
			onClick: openWindow
		});
	}
});
