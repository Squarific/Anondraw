AnonMods.registerMod({
	id: "gradient-generator",
	name: "Gradient Generator",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		var settings = Object.assign({
			width: 300,
			height: 160,
			rotation: 0,
			bands: 16,
			startColor: "#ff0000",
			endColor: "#0000ff",
			startAlpha: 1,
			endAlpha: 1
		}, api.getSetting("gradient", {}));

		function rgba(colorHex, alpha) {
			var color = tinycolor(colorHex || "#000000");
			return { color: color.setAlpha(alpha), css: "rgba(" + Math.round(color._r) + "," + Math.round(color._g) + "," + Math.round(color._b) + "," + alpha + ")" };
		}

		function bandColor(index, total) {
			var t = total <= 1 ? 0 : index / (total - 1);
			var start = tinycolor(settings.startColor || "#000000");
			var end = tinycolor(settings.endColor || "#000000");
			var mixed = tinycolor.mix(start, end, Math.round(t * 100));
			var alpha = Number(settings.startAlpha) + (Number(settings.endAlpha) - Number(settings.startAlpha)) * t;
			return mixed.setAlpha(alpha);
		}

		function rotatedPoint(cx, cy, lx, ly) {
			var angle = Number(settings.rotation) * Math.PI / 180;
			return [
				cx + lx * Math.cos(angle) - ly * Math.sin(angle),
				cy + lx * Math.sin(angle) + ly * Math.cos(angle)
			];
		}

		function bandGeometry(cx, cy) {
			var width = Math.max(1, Number(settings.width));
			var height = Math.max(1, Number(settings.height));
			var count = Math.max(2, Math.min(60, Math.round(Number(settings.bands) || 16)));
			var bandWidth = width / count;
			var bands = [];
			for (var i = 0; i < count; i++) {
				var left = -width / 2 + i * bandWidth;
				var right = left + bandWidth;
				var a = rotatedPoint(cx, cy, left, -height / 2);
				var b = rotatedPoint(cx, cy, right, -height / 2);
				var c = rotatedPoint(cx, cy, right, height / 2);
				var d = rotatedPoint(cx, cy, left, height / 2);
				bands.push({ points: [a, b, c, d], color: bandColor(i, count), thickness: Math.max(1, bandWidth) });
			}
			return bands;
		}

		function drawPreview(cx, cy, clear) {
			var ctx = paint.effectsCanvasCtx;
			var canvas = paint.effectsCanvas;
			if (!ctx || !canvas) return;
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			if (clear) return;
			var bands = bandGeometry(cx, cy);
			ctx.save();
			bands.forEach(function (band) {
				ctx.beginPath();
				band.points.forEach(function (point, index) {
					var sx = (point[0] - paint.local.leftTopX) * paint.local.zoom;
					var sy = (point[1] - paint.local.leftTopY) * paint.local.zoom;
					if (index === 0) ctx.moveTo(sx, sy);
					else ctx.lineTo(sx, sy);
				});
				ctx.closePath();
				var rgb = band.color.toRgb();
				ctx.fillStyle = "rgba(" + rgb.r + "," + rgb.g + "," + rgb.b + "," + band.color.getAlpha() + ")";
				ctx.fill();
			});
			ctx.restore();
		}

		function placeAt(cx, cy) {
			var bands = bandGeometry(cx, cy);
			bands.forEach(function (band) {
				paint.addUserDrawing({
					type: "fill",
					rects: [rectFromPoints(band.points)],
					color: band.color
				});
			});
		}

		function rectFromPoints(points) {
			var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			points.forEach(function (point) {
				minX = Math.min(minX, point[0]);
				minY = Math.min(minY, point[1]);
				maxX = Math.max(maxX, point[0]);
				maxY = Math.max(maxY, point[1]);
			});
			var x = Math.floor(minX);
			var y = Math.floor(minY);
			return [x, y, Math.max(1, Math.ceil(maxX) - x), Math.max(1, Math.ceil(maxY) - y)];
		}

		function eventWorldPoint(event) {
			var coords = paint.getCoords ? paint.getCoords(event) : [event.clientX, event.clientY];
			var scaled = paint.scaledCoords ? paint.scaledCoords(coords, event) : coords;
			return [
				paint.local.leftTopX + scaled[0] / paint.local.zoom,
				paint.local.leftTopY + scaled[1] / paint.local.zoom
			];
		}

		var placing = false;
		var existingWindow = null;

		function stopPlacing() {
			placing = false;
			drawPreview(0, 0, true);
			if (existingWindow && existingWindow.parentNode) {
				var button = existingWindow.querySelector("#gradient-place-button");
				var status = existingWindow.querySelector(".gradient-status");
				if (button) button.textContent = "Place on next click";
				if (status) status.textContent = "";
			}
		}

		api.addStyle(
			".gradient-generator-window .gradient-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(10em,1fr));gap:.5em;}" +
			".gradient-generator-window .gradient-field{display:flex;flex-direction:column;gap:.2em;font-size:.85em;font-weight:600;color:#34495e;}" +
			".gradient-generator-window input[type=number],.gradient-generator-window input[type=range],.gradient-generator-window input[type=color]{width:100%;box-sizing:border-box;}" +
			".gradient-generator-window input[type=number]{border:1px solid #b8c6d3;border-radius:.3em;padding:.35em .45em;}" +
			".gradient-generator-window .gradient-actions{display:flex;gap:.6em;align-items:center;margin-top:.7em;flex-wrap:wrap;}" +
			".gradient-generator-window .gradient-status{font-size:.85em;color:#456789;}" +
			".gradient-generator-window .gradient-active{background:#d8f0dd !important;color:#1f6b31 !important;}" +
			".gradient-generator-window .gradient-preview-strip{height:1.35em;border:1px solid #9fb1c2;border-radius:.25em;margin-top:.5em;}",
			"anonmod-gradient-generator-style"
		);

		api.on(paint.effectsCanvas, "mousemove", function (event) {
			if (!placing) return;
			var point = eventWorldPoint(event);
			drawPreview(point[0], point[1], false);
		}, true);
		api.on(paint.effectsCanvas, "mouseleave", function () {
			if (placing) drawPreview(0, 0, true);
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
			if (event.key === "Escape" && placing) stopPlacing();
		});

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Gradient Generator", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			api.onUnload(stopPlacing);
			var content = document.createElement("div");
			content.className = "content plugin-store gradient-generator-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Gradient Generator";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Generates a rotated banded gradient from two colors. Bands are sent as fill drawings; fewer bands use less ink.";
			content.appendChild(subtitle);

			var preview = document.createElement("div");
			preview.className = "gradient-preview-strip";
			content.appendChild(preview);

			var grid = document.createElement("div");
			grid.className = "gradient-grid";
			content.appendChild(grid);

			function save() { api.setSetting("gradient", settings); refreshPreview(); }
			function refreshPreview() {
				preview.style.background = "linear-gradient(90deg, " + rgba(settings.startColor, settings.startAlpha).css + ", " + rgba(settings.endColor, settings.endAlpha).css + ")";
			}

			function addNumber(labelText, key, min, max, step) {
				var label = document.createElement("label");
				label.className = "gradient-field";
				label.appendChild(document.createTextNode(labelText));
				var input = document.createElement("input");
				input.type = "number";
				input.min = String(min); input.max = String(max); input.step = String(step);
				input.value = String(settings[key]);
				input.addEventListener("input", function () {
					var value = Number(input.value);
					if (!isFinite(value)) return;
					settings[key] = Math.max(min, Math.min(max, value));
					save();
				});
				label.appendChild(input);
				grid.appendChild(label);
			}

			function addColor(labelText, key) {
				var label = document.createElement("label");
				label.className = "gradient-field";
				label.appendChild(document.createTextNode(labelText));
				var input = document.createElement("input");
				input.type = "color";
				input.value = settings[key];
				input.addEventListener("input", function () { settings[key] = input.value; save(); });
				label.appendChild(input);
				grid.appendChild(label);
			}

			function addAlpha(labelText, key) {
				var label = document.createElement("label");
				label.className = "gradient-field";
				label.textContent = labelText + " (" + Math.round(Number(settings[key]) * 100) + "%)";
				var input = document.createElement("input");
				input.type = "range";
				input.min = "0"; input.max = "1"; input.step = "0.05";
				input.value = String(settings[key]);
				input.addEventListener("input", function () {
					settings[key] = Number(input.value);
					label.childNodes[0].nodeValue = labelText + " (" + Math.round(Number(settings[key]) * 100) + "%)";
					save();
				});
				label.appendChild(input);
				grid.appendChild(label);
			}

			addColor("Start color", "startColor");
			addColor("End color", "endColor");
			addAlpha("Start alpha", "startAlpha");
			addAlpha("End alpha", "endAlpha");
			addNumber("Width", "width", 1, 100000, 1);
			addNumber("Height", "height", 1, 100000, 1);
			addNumber("Rotation°", "rotation", -360, 360, 1);
			addNumber("Bands", "bands", 2, 60, 1);
			refreshPreview();

			var actions = document.createElement("div");
			actions.className = "gradient-actions";
			var placeButton = document.createElement("button");
			placeButton.type = "button";
			placeButton.id = "gradient-place-button";
			placeButton.className = "pluginstore-button";
			placeButton.textContent = "Place on next click";
			placeButton.addEventListener("click", function () {
				if (placing) {
					stopPlacing();
					return;
				}
				placing = true;
				placeButton.textContent = "Cancel placement";
				placeButton.classList.add("gradient-active");
				var status = windowDom.querySelector(".gradient-status");
				if (status) status.textContent = "Click on the canvas to place the gradient. Esc cancels.";
			});
			actions.appendChild(placeButton);
			var status = document.createElement("span");
			status.className = "gradient-status";
			actions.appendChild(status);
			content.appendChild(actions);

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", stopPlacing);
		}

		api.addToolbarButton({
			id: "gradient-generator-button",
			label: "Gradient",
			title: "Gradient Generator",
			onClick: openWindow
		});
	}
});
