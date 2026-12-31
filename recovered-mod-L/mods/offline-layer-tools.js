AnonMods.registerMod({
	id: "offline-layer-tools",
	name: "Offline Layer Tools",
	version: "1.0.0",
	dependsOn: ["offline-layer"],
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		var service = window.AnonModOffline;
		if (!paint || !service) return;

		var selectedId = null;
		var toolMode = false;
		var dragging = false;
		var dragStart = null;
		var originalPoints = null;
		var overlay = document.createElement("div");
		overlay.className = "anonmod-offline-tools-overlay";
		overlay.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:12;";
		paint.container.appendChild(overlay);

		api.addStyle(
			".anonmod-offline-selection-box{position:absolute;border:2px dashed #ffd24a;background:rgba(255,210,74,.12);pointer-events:none;box-sizing:border-box;}" +
			".offline-layer-tools-window .offline-tool-row{display:flex;gap:.4em;flex-wrap:wrap;margin-top:.5em;align-items:center;}" +
			".offline-layer-tools-window .offline-tool-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-offline-layer-tools-style"
		);

		var selectionBox = document.createElement("div");
		selectionBox.className = "anonmod-offline-selection-box";
		selectionBox.style.display = "none";
		overlay.appendChild(selectionBox);

		function getShape() {
			if (!selectedId) return null;
			return service.getShapes().find(function (shape) { return shape.id === selectedId; }) || null;
		}

		function bounds(shape) {
			var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			(shape.points || []).forEach(function (point) {
				minX = Math.min(minX, point[0]); minY = Math.min(minY, point[1]);
				maxX = Math.max(maxX, point[0]); maxY = Math.max(maxY, point[1]);
			});
			return { minX: minX, minY: minY, maxX: maxX, maxY: maxY, w: maxX - minX, h: maxY - minY };
		}

		function updateSelectionOverlay() {
			var shape = getShape();
			if (!shape) {
				selectionBox.style.display = "none";
				return;
			}
			var b = bounds(shape);
			var pad = Math.max(4, (shape.size || 5) * paint.local.zoom / 2);
			var left = (b.minX - paint.local.leftTopX) * paint.local.zoom - pad;
			var top = (b.minY - paint.local.leftTopY) * paint.local.zoom - pad;
			var width = (b.w * paint.local.zoom) + pad * 2;
			var height = (b.h * paint.local.zoom) + pad * 2;
			selectionBox.style.display = "block";
			selectionBox.style.left = left + "px";
			selectionBox.style.top = top + "px";
			selectionBox.style.width = Math.max(4, width) + "px";
			selectionBox.style.height = Math.max(4, height) + "px";
		}
		var timer = setInterval(updateSelectionOverlay, 80);

		function findShapeAt(point) {
			var shapes = service.getShapes();
			var threshold = 14 / Math.max(0.05, paint.local.zoom);
			var best = null, bestDist = Infinity;
			shapes.forEach(function (shape) {
				(shape.points || []).forEach(function (p) {
					var dx = p[0] - point[0], dy = p[1] - point[1];
					var d = Math.sqrt(dx * dx + dy * dy);
					if (d < bestDist && d <= threshold + (shape.size || 5) / 2) { bestDist = d; best = shape; }
				});
			});
			return best;
		}

		function stopTool() { toolMode = false; dragging = false; }

		api.on(paint.effectsCanvas, "mousedown", function (event) {
			if (!toolMode || event.button !== 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			var point = service.worldFromEvent ? service.worldFromEvent(event) : null;
			if (!point) return;
			var hit = findShapeAt(point);
			if (hit) {
				selectedId = hit.id;
				dragging = true;
				dragStart = point;
				originalPoints = hit.points.map(function (p) { return [p[0], p[1]]; });
				updateSelectionOverlay();
			} else {
				selectedId = null;
				updateSelectionOverlay();
			}
		}, true);

		api.on(paint.effectsCanvas, "mousemove", function (event) {
			if (!toolMode || !dragging) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			var point = service.worldFromEvent ? service.worldFromEvent(event) : null;
			var shape = getShape();
			if (!point || !shape || !originalPoints) return;
			var dx = point[0] - dragStart[0], dy = point[1] - dragStart[1];
			shape.points = originalPoints.map(function (p) { return [p[0] + dx, p[1] + dy]; });
			service.setShapes(service.getShapes());
			updateSelectionOverlay();
		}, true);

		api.on(paint.effectsCanvas, "mouseup", function (event) {
			if (!dragging) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			dragging = false;
			originalPoints = null;
			service.setShapes(service.getShapes());
		}, true);

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Offline Layer Tools", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			api.onUnload(stopTool);
			var content = document.createElement("div");
			content.className = "content plugin-store offline-layer-tools-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Offline Layer Tools";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Select, drag, duplicate, delete, flip and rotate strokes on the Offline Layer.";
			content.appendChild(subtitle);

			var status = document.createElement("div");
			status.className = "offline-tool-status";
			content.appendChild(status);
			function setStatus(t) { status.textContent = t || ""; }

			var row = document.createElement("div");
			row.className = "offline-tool-row";
			var selectBtn = document.createElement("button");
			selectBtn.type = "button"; selectBtn.className = "pluginstore-button"; selectBtn.textContent = "Enable select/drag mode";
			selectBtn.addEventListener("click", function () {
				toolMode = !toolMode;
				selectBtn.textContent = toolMode ? "Disable select/drag mode" : "Enable select/drag mode";
				setStatus(toolMode ? "Click a stroke to select it; drag to move. Esc cancels." : "");
			});
			row.appendChild(selectBtn);
			content.appendChild(row);

			function addAction(label, fn, danger) {
				var button = document.createElement("button");
				button.type = "button";
				button.className = "plugin-small-button" + (danger ? " plugin-danger-button" : "");
				button.textContent = label;
				button.addEventListener("click", fn);
				row.appendChild(button);
			}
			addAction("Duplicate", function () {
				var shape = getShape(); if (!shape) return;
				var clone = Object.assign({}, shape, { id: "off-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7), points: shape.points.map(function (p) { return [p[0] + 12, p[1] + 12]; }) });
				var shapes = service.getShapes(); shapes.push(clone); service.setShapes(shapes);
				selectedId = clone.id; setStatus("Duplicated stroke.");
			});
			addAction("Delete", function () {
				if (!selectedId) return;
				service.setShapes(service.getShapes().filter(function (s) { return s.id !== selectedId; }));
				selectedId = null; setStatus("Deleted stroke.");
			}, true);
			addAction("Flip H", function () {
				var shape = getShape(); if (!shape) return;
				var b = bounds(shape);
				shape.points = shape.points.map(function (p) { return [2 * (b.minX + b.w / 2) - p[0], p[1]]; });
				service.setShapes(service.getShapes()); setStatus("Flipped horizontally.");
			});
			addAction("Flip V", function () {
				var shape = getShape(); if (!shape) return;
				var b = bounds(shape);
				shape.points = shape.points.map(function (p) { return [p[0], 2 * (b.minY + b.h / 2) - p[1]]; });
				service.setShapes(service.getShapes()); setStatus("Flipped vertically.");
			});
			addAction("Rotate 90°", function () {
				var shape = getShape(); if (!shape) return;
				var b = bounds(shape);
				var cx = b.minX + b.w / 2, cy = b.minY + b.h / 2;
				shape.points = shape.points.map(function (p) {
					var dx = p[0] - cx, dy = p[1] - cy;
					return [cx - dy, cy + dx];
				});
				service.setShapes(service.getShapes()); setStatus("Rotated 90°.");
			});
			addAction("Clear layer", function () {
				if (!confirm("Clear all offline strokes?")) return;
				service.clear(); selectedId = null; setStatus("Cleared offline layer.");
			}, true);

			api.on(document, "keydown", function (event) {
				if (event.key === "Escape") stopTool();
				if ((event.key === "Delete" || event.key === "Backspace") && selectedId && toolMode) {
					service.setShapes(service.getShapes().filter(function (s) { return s.id !== selectedId; }));
					selectedId = null; setStatus("Deleted stroke.");
				}
			});
		}

		api.addToolbarButton({
			id: "offline-layer-tools-button",
			label: "Offline Tools",
			title: "Offline Layer Tools",
			onClick: openWindow
		});
		api.onUnload(function () {
			clearInterval(timer);
			if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
		});
	}
});
