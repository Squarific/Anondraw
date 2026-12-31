AnonMods.registerMod({
	id: "forcetop-layer",
	name: "ForceTop Layer",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint || !paint.container) return;
		var container = paint.container;
		var STORAGE_KEY = "anondraw.modForceTop.v1";

		function loadShapes() {
			try {
				var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
				return Array.isArray(parsed) ? parsed : [];
			} catch (err) { return []; }
		}
		var shapes = loadShapes();
		var active = false;
		var visible = true;
		var drawing = false;
		var currentShape = null;

		function save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(shapes)); } catch (err) {} }

		api.addStyle(
			".anonmod-forcetop-canvas{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:16;}" +
			".forcetop-button.activated{background:hsl(276,38%,40%) !important;color:#fff !important;}" +
			".forcetop-window .forcetop-row{display:flex;align-items:center;gap:.5em;margin-top:.5em;}" +
			".forcetop-window textarea{min-height:6em;width:100%;box-sizing:border-box;font-family:monospace;font-size:.8em;}" +
			".forcetop-window .forcetop-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-forcetop-layer-style"
		);

		var canvas = document.createElement("canvas");
		canvas.className = "anonmod-forcetop-canvas";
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

		function render() {
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			if (!visible) return;
			shapes.forEach(function (shape) {
				if (!shape.points || !shape.points.length) return;
				ctx.save();
				ctx.lineCap = shape.captype === "square" ? "square" : (shape.captype === "butt" ? "butt" : "round");
				ctx.lineJoin = "round";
				ctx.lineWidth = Math.max(1, (shape.size || 5) * paint.local.zoom);
				ctx.strokeStyle = shape.color || "#000000";
				ctx.fillStyle = shape.color || "#000000";
				if (shape.points.length === 1) {
					var sx = (shape.points[0][0] - paint.local.leftTopX) * paint.local.zoom;
					var sy = (shape.points[0][1] - paint.local.leftTopY) * paint.local.zoom;
					ctx.beginPath();
					ctx.arc(sx, sy, Math.max(0.5, ctx.lineWidth / 2), 0, Math.PI * 2);
					ctx.fill();
				} else {
					ctx.beginPath();
					shape.points.forEach(function (point, index) {
						var x = (point[0] - paint.local.leftTopX) * paint.local.zoom;
						var y = (point[1] - paint.local.leftTopY) * paint.local.zoom;
						if (index === 0) ctx.moveTo(x, y);
						else ctx.lineTo(x, y);
					});
					ctx.stroke();
				}
				ctx.restore();
			});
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
		function finish(event) {
			if (!drawing) return;
			drawing = false;
			currentShape = null;
			save();
			if (event) { event.preventDefault(); event.stopImmediatePropagation(); }
		}
		api.on(paint.effectsCanvas, "mouseup", finish, true);
		api.on(paint.effectsCanvas, "mouseleave", finish, true);

		var service = {
			getShapes: function () { return shapes; },
			setShapes: function (next) { shapes = Array.isArray(next) ? next : []; save(); render(); },
			clear: function () { shapes = []; save(); render(); },
			setVisible: function (value) { visible = !!value; render(); },
			isVisible: function () { return visible; }
		};
		window.AnonModForceTop = service;
		api.onUnload(function () {
			clearInterval(timer);
			if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
			if (window.AnonModForceTop === service) delete window.AnonModForceTop;
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "ForceTop Layer", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store forcetop-window";
			windowDom.appendChild(content);
			var heading = document.createElement("h2");
			heading.textContent = "ForceTop Layer";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Local overlay layer kept above other layers. Shift+click the toolbar button to open these settings.";
			content.appendChild(subtitle);
			var status = document.createElement("div");
			status.className = "forcetop-status";
			function updateInfo() { status.textContent = shapes.length + " local force-top stroke" + (shapes.length === 1 ? "" : "s"); }
			var row = document.createElement("label");
			row.className = "forcetop-row";
			var show = document.createElement("input");
			show.type = "checkbox"; show.checked = visible;
			show.addEventListener("change", function () { visible = show.checked; render(); });
			row.appendChild(show);
			row.appendChild(document.createTextNode("Show ForceTop layer"));
			content.appendChild(row);
			var actions = document.createElement("div");
			actions.className = "forcetop-row";
			var clear = document.createElement("button"); clear.type = "button"; clear.className = "plugin-small-button plugin-danger-button"; clear.textContent = "Clear all";
			clear.addEventListener("click", function () { if (confirm("Clear ForceTop layer?")) { shapes = []; save(); render(); updateInfo(); } });
			actions.appendChild(clear);
			content.appendChild(actions);
			var textarea = document.createElement("textarea");
			textarea.style.marginTop = "0.5em";
			content.appendChild(textarea);
			var exportBtn = document.createElement("button"); exportBtn.type = "button"; exportBtn.className = "plugin-small-button"; exportBtn.textContent = "Export JSON";
			exportBtn.addEventListener("click", function () { textarea.value = JSON.stringify(shapes); });
			var importBtn = document.createElement("button"); importBtn.type = "button"; importBtn.className = "plugin-small-button"; importBtn.textContent = "Import JSON";
			importBtn.addEventListener("click", function () {
				try {
					var parsed = JSON.parse(textarea.value);
					if (!Array.isArray(parsed)) throw new Error("Expected an array");
					shapes = parsed; save(); render(); updateInfo();
				} catch (err) { status.textContent = "Import failed: " + err.message; return; }
			});
			actions.appendChild(exportBtn); actions.appendChild(importBtn);
			content.appendChild(status);
			updateInfo();
			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", function () { existingWindow = null; });
		}

		var button = api.addToolbarButton({
			id: "forcetop-layer-button",
			className: "forcetop-button",
			label: "ForceTop",
			title: "Toggle ForceTop local layer drawing (Shift+click for settings)",
			onClick: function (event) {
				if (event && event.shiftKey) { openWindow(); return; }
				active = !active;
				button.classList.toggle("activated", active);
				button.title = active ? "ForceTop drawing active — click to turn off (Shift+click for settings)" : "Toggle ForceTop layer drawing (Shift+click for settings)";
			}
		});
		resize();
	}
});
