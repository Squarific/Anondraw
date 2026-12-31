AnonMods.registerMod({
	id: "offline-layer",
	name: "Offline Layer",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		var paint = collab && collab.paint;
		if (!paint || !paint.container) return;
		var container = paint.container;
		var STORAGE_KEY = "anondraw.modOfflineLayer.v1";

		function loadShapes() {
			try {
				var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
				return Array.isArray(parsed) ? parsed : [];
			} catch (err) { return []; }
		}
		var shapes = loadShapes();
		var listeners = [];
		var active = false;
		var visible = true;
		var currentShape = null;
		var drawing = false;

		function save() {
			try { localStorage.setItem(STORAGE_KEY, JSON.stringify(shapes)); } catch (err) {}
		}
		function emit() {
			listeners.slice().forEach(function (fn) { try { fn(shapes); } catch (err) {} });
		}

		api.addStyle(
			".anonmod-offline-layer-canvas{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:11;}" +
			".offline-layer-button.activated{background:hsl(205,45%,32%) !important;color:#fff !important;}" +
			".offline-layer-window .offline-row{display:flex;align-items:center;gap:.5em;margin-top:.5em;}" +
			".offline-layer-window textarea{min-height:7em;width:100%;box-sizing:border-box;font-family:monospace;font-size:.8em;}" +
			".offline-layer-window .offline-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-offline-layer-style"
		);

		var canvas = document.createElement("canvas");
		canvas.className = "anonmod-offline-layer-canvas";
		container.appendChild(canvas);
		var ctx = canvas.getContext("2d");

		function resize() {
			canvas.width = container.clientWidth || 800;
			canvas.height = container.clientHeight || 600;
			render();
		}

		function worldFromEvent(event) {
			var coords = paint.getCoords ? paint.getCoords(event) : [event.clientX, event.clientY];
			var scaled = paint.scaledCoords ? paint.scaledCoords(coords, event) : coords;
			return [
				paint.local.leftTopX + scaled[0] / paint.local.zoom,
				paint.local.leftTopY + scaled[1] / paint.local.zoom
			];
		}

		function drawPath(shape) {
			if (!shape.points || !shape.points.length) return;
			ctx.save();
			ctx.lineCap = shape.captype === "square" ? "square" : (shape.captype === "butt" ? "butt" : "round");
			ctx.lineJoin = "round";
			ctx.lineWidth = Math.max(1, (shape.size || 5) * paint.local.zoom);
			var color = shape.color || "#000000";
			ctx.strokeStyle = color;
			ctx.fillStyle = color;
			if (shape.points.length === 1) {
				var sx = (shape.points[0][0] - paint.local.leftTopX) * paint.local.zoom;
				var sy = (shape.points[0][1] - paint.local.leftTopY) * paint.local.zoom;
				ctx.beginPath();
				ctx.arc(sx, sy, Math.max(0.5, ctx.lineWidth / 2), 0, Math.PI * 2);
				ctx.fill();
			} else {
				ctx.beginPath();
				for (var i = 0; i < shape.points.length; i++) {
					var x = (shape.points[i][0] - paint.local.leftTopX) * paint.local.zoom;
					var y = (shape.points[i][1] - paint.local.leftTopY) * paint.local.zoom;
					if (i === 0) ctx.moveTo(x, y);
					else ctx.lineTo(x, y);
				}
				ctx.stroke();
			}
			ctx.restore();
		}

		function render() {
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			if (!visible) return;
			shapes.forEach(drawPath);
		}

		var timer = setInterval(render, 70);
		api.on(window, "resize", resize);

		api.on(paint.effectsCanvas, "mousedown", function (event) {
			if (!active || event.button !== 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			drawing = true;
			var color = paint.current_color;
			currentShape = {
				id: "off-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
				points: [worldFromEvent(event)],
				color: color && typeof color.toRgbString === "function" ? color.toRgbString() : "#000000",
				size: Number(paint.current_size) || 5,
				captype: paint.captype || "round"
			};
			shapes.push(currentShape);
			render();
		}, true);
		api.on(paint.effectsCanvas, "mousemove", function (event) {
			if (!drawing || !currentShape) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			currentShape.points.push(worldFromEvent(event));
			render();
		}, true);
		function finishStroke(event) {
			if (!drawing) return;
			drawing = false;
			currentShape = null;
			save();
			emit();
			if (event) { event.preventDefault(); event.stopImmediatePropagation(); }
		}
		api.on(paint.effectsCanvas, "mouseup", finishStroke, true);
		api.on(paint.effectsCanvas, "mouseleave", finishStroke, true);

		var service = {
			getShapes: function () { return shapes; },
			setShapes: function (next) { shapes = Array.isArray(next) ? next : []; save(); render(); emit(); },
			clear: function () { shapes = []; save(); render(); emit(); },
			setVisible: function (value) { visible = !!value; render(); emit(); },
			isVisible: function () { return visible; },
			onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); return function () { var i = listeners.indexOf(fn); if (i !== -1) listeners.splice(i, 1); }; },
			worldFromEvent: worldFromEvent,
			resize: resize
		};
		window.AnonModOffline = service;
		api.onUnload(function () {
			clearInterval(timer);
			if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
			if (window.AnonModOffline === service) delete window.AnonModOffline;
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Offline Layer", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store offline-layer-window";
			windowDom.appendChild(content);
			var heading = document.createElement("h2");
			heading.textContent = "Offline Layer";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Local-only stroke layer. Nothing is sent to the room until you choose to copy/export it. Shift+click the toolbar button to reopen this window.";
			content.appendChild(subtitle);
			var status = document.createElement("div");
			status.className = "offline-status";
			function setStatus(t) { status.textContent = t || ""; }
			function updateInfo() { setStatus(shapes.length + " local stroke" + (shapes.length === 1 ? "" : "s")); }

			var row = document.createElement("label");
			row.className = "offline-row";
			var show = document.createElement("input");
			show.type = "checkbox"; show.checked = visible;
			show.addEventListener("change", function () { visible = show.checked; render(); });
			row.appendChild(show);
			row.appendChild(document.createTextNode("Show offline layer"));
			content.appendChild(row);

			var row2 = document.createElement("div");
			row2.className = "offline-row";
			var clear = document.createElement("button"); clear.type = "button"; clear.className = "plugin-small-button plugin-danger-button"; clear.textContent = "Clear all";
			clear.addEventListener("click", function () { if (confirm("Clear all offline layer strokes?")) { shapes = []; save(); render(); emit(); updateInfo(); } });
			row2.appendChild(clear);
			var exportBtn = document.createElement("button"); exportBtn.type = "button"; exportBtn.className = "plugin-small-button"; exportBtn.textContent = "Export JSON";
			row2.appendChild(exportBtn);
			var importBtn = document.createElement("button"); importBtn.type = "button"; importBtn.className = "plugin-small-button"; importBtn.textContent = "Import JSON";
			row2.appendChild(importBtn);
			content.appendChild(row2);

			var area = document.createElement("textarea");
			area.style.marginTop = "0.5em";
			content.appendChild(area);
			exportBtn.addEventListener("click", function () { area.value = JSON.stringify(shapes); setStatus("Exported JSON to text box."); });
			importBtn.addEventListener("click", function () {
				try {
					var parsed = JSON.parse(area.value);
					if (!Array.isArray(parsed)) throw new Error("Expected an array");
					shapes = parsed; save(); render(); emit(); updateInfo(); setStatus("Imported offline strokes.");
				} catch (err) { setStatus("Import failed: " + err.message); }
			});
			content.appendChild(status);
			updateInfo();
			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", function () { existingWindow = null; });
		}

		var button = api.addToolbarButton({
			id: "offline-layer-button",
			className: "offline-layer-button",
			label: "Offline",
			title: "Toggle offline layer drawing (Shift+click for settings)",
			onClick: function (event) {
				if (event && event.shiftKey) { openWindow(); return; }
				active = !active;
				button.classList.toggle("activated", active);
				button.title = active ? "Offline layer drawing active — click to turn off (Shift+click for settings)" : "Toggle offline layer drawing (Shift+click for settings)";
			}
		});
		resize();
	}
});
