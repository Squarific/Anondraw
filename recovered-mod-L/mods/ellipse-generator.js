AnonMods.registerMod({
	id: "ellipse-generator",
	name: "Ellipse Generator",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		var paint = collab && collab.paint;
		if (!paint) return;

		var settings = Object.assign({
			width: 120,
			height: 80,
			rotation: 0,
			startAngle: 0,
			endAngle: 360
		}, api.getSetting("ellipse", {}));

		var placing = false;
		var existingWindow = null;

		api.addStyle(
			".ellipse-generator-window .ellipse-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(10em,1fr));gap:.5em;}" +
			".ellipse-generator-window .ellipse-field{display:flex;flex-direction:column;gap:.2em;font-size:.85em;font-weight:600;color:#34495e;}" +
			".ellipse-generator-window input[type=number]{width:100%;box-sizing:border-box;border:1px solid #b8c6d3;border-radius:.3em;padding:.35em .45em;}" +
			".ellipse-generator-window .ellipse-actions{display:flex;align-items:center;gap:.6em;margin-top:.7em;flex-wrap:wrap;}" +
			".ellipse-generator-window .ellipse-status{font-size:.85em;color:#456789;}" +
			".ellipse-generator-window .ellipse-active{background:#d8f0dd !important;color:#1f6b31 !important;}",
			"anonmod-ellipse-generator-style"
		);

		function ellipsePoints(cx, cy, rx, ry, rotationDeg, startDeg, endDeg) {
			var rotation = rotationDeg * Math.PI / 180;
			var start = startDeg * Math.PI / 180;
			var end = endDeg * Math.PI / 180;
			var full = Math.abs(endDeg - startDeg) >= 359.999;
			var perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
			var arcFraction = full ? 1 : Math.abs(endDeg - startDeg) / 360;
			var size = Math.max(1, Number(paint.current_size) || 5);
			var steps = Math.max(24, Math.min(720, Math.ceil(perimeter * arcFraction / Math.max(1, size / 3))));
			if (full && steps > 1) steps -= 1;
			var points = [];
			for (var i = 0; i <= steps; i++) {
				var t = steps === 0 ? 0 : i / steps;
				var angle = start + (end - start) * t;
				var ex = Math.cos(angle) * rx;
				var ey = Math.sin(angle) * ry;
				var x = cx + ex * Math.cos(rotation) - ey * Math.sin(rotation);
				var y = cy + ex * Math.sin(rotation) + ey * Math.cos(rotation);
				points.push([x, y]);
			}
			return points;
		}

		function drawPreview(cx, cy) {
			var ctx = paint.effectsCanvasCtx;
			var canvas = paint.effectsCanvas;
			if (!ctx || !canvas) return;
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			var points = ellipsePoints(
				cx,
				cy,
				Math.max(1, Number(settings.width)),
				Math.max(1, Number(settings.height)),
				Number(settings.rotation),
				Number(settings.startAngle),
				Number(settings.endAngle)
			);
			ctx.save();
			ctx.beginPath();
			for (var i = 0; i < points.length; i++) {
				var sx = (points[i][0] - paint.local.leftTopX) * paint.local.zoom;
				var sy = (points[i][1] - paint.local.leftTopY) * paint.local.zoom;
				if (i === 0) ctx.moveTo(sx, sy);
				else ctx.lineTo(sx, sy);
			}
			ctx.strokeStyle = paint.current_color && typeof paint.current_color.toRgbString === "function" ? paint.current_color.toRgbString() : "#000";
			ctx.lineWidth = Math.max(1, (Number(paint.current_size) || 5) * paint.local.zoom);
			ctx.lineCap = "round";
			ctx.stroke();
			ctx.restore();
		}

		function eventWorldPoint(event) {
			var coords = paint.getCoords ? paint.getCoords(event) : [event.clientX, event.clientY];
			var scaled = paint.scaledCoords ? paint.scaledCoords(coords, event) : coords;
			return [
				paint.local.leftTopX + scaled[0] / paint.local.zoom,
				paint.local.leftTopY + scaled[1] / paint.local.zoom
			];
		}

		function clearPreview() {
			try {
				paint.effectsCanvasCtx.clearRect(0, 0, paint.effectsCanvas.width, paint.effectsCanvas.height);
			} catch (err) {}
		}

		function placeAt(x, y) {
			var points = ellipsePoints(
				x,
				y,
				Math.max(1, Number(settings.width)),
				Math.max(1, Number(settings.height)),
				Number(settings.rotation),
				Number(settings.startAngle),
				Number(settings.endAngle)
			);
			var drawing = {
				type: "path",
				points: points,
				color: paint.current_color,
				size: Number(paint.current_size) || 5,
				captype: paint.captype || "round"
			};
			if (paint.addUserDrawing) paint.addUserDrawing(drawing);
			else if (collab.sendDrawing) collab.sendDrawing(drawing);
		}

		function stopPlacing() {
			placing = false;
			clearPreview();
			if (existingWindow && existingWindow.parentNode) {
				var btn = existingWindow.querySelector("#ellipse-place-button");
				var status = existingWindow.querySelector(".ellipse-status");
				if (btn) {
					btn.textContent = "Place on next click";
					btn.classList.remove("ellipse-active");
				}
				if (status) status.textContent = "";
			}
		}

		function startPlacing() {
			placing = true;
			if (existingWindow && existingWindow.parentNode) {
				var btn = existingWindow.querySelector("#ellipse-place-button");
				var status = existingWindow.querySelector(".ellipse-status");
				if (btn) {
					btn.textContent = "Cancel placement";
					btn.classList.add("ellipse-active");
				}
				if (status) status.textContent = "Click on the canvas to place the ellipse.";
			}
		}

		api.on(paint.effectsCanvas, "mousemove", function (event) {
			if (!placing) return;
			var point = eventWorldPoint(event);
			drawPreview(point[0], point[1]);
		}, true);

		api.on(paint.effectsCanvas, "mouseleave", function () {
			if (placing) clearPreview();
		}, true);

		api.on(paint.effectsCanvas, "mousedown", function (event) {
			if (!placing || event.button !== 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			var point = eventWorldPoint(event);
			placeAt(point[0], point[1]);
			stopPlacing();
		}, true);

		api.on(document, "keydown", function (event) {
			if (event.key === "Escape" && placing) {
				stopPlacing();
			}
		});

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Ellipse Generator", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			api.onUnload(function () { stopPlacing(); });
			var content = document.createElement("div");
			content.className = "content plugin-store ellipse-generator-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Ellipse Generator";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Uses the current brush color, alpha, size and line cap. Rotate and draw partial arcs as needed.";
			content.appendChild(subtitle);

			var grid = document.createElement("div");
			grid.className = "ellipse-grid";
			content.appendChild(grid);

			function addField(labelText, key, min, max, step) {
				var label = document.createElement("label");
				label.className = "ellipse-field";
				label.appendChild(document.createTextNode(labelText));
				var input = document.createElement("input");
				input.type = "number";
				input.min = String(min);
				input.max = String(max);
				input.step = String(step);
				input.value = String(settings[key]);
				input.addEventListener("input", function () {
					var value = Number(input.value);
					if (!isFinite(value)) return;
					if (value < min) value = min;
					if (value > max) value = max;
					settings[key] = value;
					api.setSetting("ellipse", settings);
				});
				label.appendChild(input);
				grid.appendChild(label);
			}
			addField("Width radius", "width", 1, 100000, 1);
			addField("Height radius", "height", 1, 100000, 1);
			addField("Rotation°", "rotation", -360, 360, 1);
			addField("Start angle°", "startAngle", -720, 720, 1);
			addField("End angle°", "endAngle", -720, 720, 1);

			var actions = document.createElement("div");
			actions.className = "ellipse-actions";
			var placeButton = document.createElement("button");
			placeButton.type = "button";
			placeButton.id = "ellipse-place-button";
			placeButton.className = "pluginstore-button";
			placeButton.textContent = "Place on next click";
			placeButton.addEventListener("click", function () {
				if (placing) stopPlacing();
				else startPlacing();
			});
			actions.appendChild(placeButton);
			var status = document.createElement("span");
			status.className = "ellipse-status";
			status.textContent = placing ? "Click on the canvas to place the ellipse." : "";
			actions.appendChild(status);
			content.appendChild(actions);

			// Stop placement if window is closed by its titlebar button.
			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", stopPlacing);
		}

		api.addToolbarButton({
			id: "ellipse-generator-button",
			label: "Ellipse",
			title: "Ellipse Generator",
			onClick: openWindow
		});
	}
});
