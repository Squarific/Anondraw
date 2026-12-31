AnonMods.registerMod({
	id: "image-printer-trace",
	name: "Image Printer & Tracer",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		var settings = Object.assign({
			url: "",
			columns: 48,
			threshold: 128,
			invert: false,
			cellSize: 4
		}, api.getSetting("imageprinter", {}));
		var loadedImage = null;
		var placing = false;
		var existingWindow = null;

		api.addStyle(
			".image-printer-window .printer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(9em,1fr));gap:.5em;margin-top:.5em;}" +
			".image-printer-window .printer-field{display:flex;flex-direction:column;gap:.2em;font-size:.85em;font-weight:600;color:#34495e;}" +
			".image-printer-window input[type=number],.image-printer-window input[type=text]{width:100%;box-sizing:border-box;border:1px solid #b8c6d3;border-radius:.3em;padding:.35em .45em;}" +
			".image-printer-window .printer-preview{max-width:100%;max-height:12em;border:1px solid #b8c6d3;border-radius:.3em;margin-top:.5em;background:#fff;image-rendering:pixelated;}" +
			".image-printer-window .printer-actions{display:flex;gap:.5em;flex-wrap:wrap;align-items:center;margin-top:.6em;}" +
			".image-printer-window .printer-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-image-printer-style"
		);

		function eventWorldPoint(event) {
			var coords = paint.getCoords ? paint.getCoords(event) : [event.clientX, event.clientY];
			var scaled = paint.scaledCoords ? paint.scaledCoords(coords, event) : coords;
			return [
				paint.local.leftTopX + scaled[0] / paint.local.zoom,
				paint.local.leftTopY + scaled[1] / paint.local.zoom
			];
		}

		function sampleGrid() {
			if (!loadedImage) return null;
			var columns = Math.max(4, Math.min(240, Math.round(Number(settings.columns) || 48)));
			var aspect = loadedImage.naturalHeight / loadedImage.naturalWidth;
			var rows = Math.max(1, Math.min(240, Math.round(columns * aspect)));
			var canvas = document.createElement("canvas");
			canvas.width = columns; canvas.height = rows;
			var ctx = canvas.getContext("2d");
			ctx.drawImage(loadedImage, 0, 0, columns, rows);
			var data = ctx.getImageData(0, 0, columns, rows).data;
			var cells = [];
			var threshold = Math.max(0, Math.min(255, Number(settings.threshold) || 128));
			for (var y = 0; y < rows; y++) {
				for (var x = 0; x < columns; x++) {
					var i = (y * columns + x) * 4;
					var alpha = data[i + 3] / 255;
					if (alpha < 0.25) continue;
					var luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
					var selected = settings.invert ? luminance > threshold : luminance < threshold;
					if (selected) cells.push([x, y]);
				}
			}
			return { columns: columns, rows: rows, cells: cells };
		}

		function placeAt(worldX, worldY) {
			var grid = sampleGrid();
			if (!grid) return 0;
			var cell = Math.max(1, Number(settings.cellSize) || 4);
			var maxCells = 8000;
			var cells = grid.cells.slice(0, maxCells);
			cells.forEach(function (cellPos) {
				paint.addUserDrawing({
					type: "brush",
					x: worldX + cellPos[0] * cell,
					y: worldY + cellPos[1] * cell,
					size: cell,
					color: paint.current_color
				});
			});
			return cells.length;
		}

		function stopPlacing() {
			placing = false;
			if (existingWindow && existingWindow.parentNode) {
				var button = existingWindow.querySelector("#image-printer-place-button");
				var status = existingWindow.querySelector(".printer-status");
				if (button) button.textContent = "Print on next click";
				if (status) status.textContent = "";
			}
		}

		api.on(paint.effectsCanvas, "mousedown", function (event) {
			if (!placing || event.button !== 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			if (!loadedImage) return;
			var point = eventWorldPoint(event);
			var count = placeAt(point[0], point[1]);
			stopPlacing();
			if (existingWindow && existingWindow.parentNode) {
				var status = existingWindow.querySelector(".printer-status");
				if (status) status.textContent = "Placed " + count + " dots.";
			}
		}, true);
		api.on(document, "keydown", function (event) {
			if (event.key === "Escape" && placing) stopPlacing();
		});

		function loadImageSource(src, status, preview) {
			if (!src) return;
			var img = new Image();
			img.crossOrigin = "anonymous";
			img.onload = function () {
				loadedImage = img;
				if (preview) { preview.src = img.src; preview.style.display = "block"; }
				if (status) status.textContent = "Image loaded (" + img.naturalWidth + "×" + img.naturalHeight + ").";
			};
			img.onerror = function () {
				if (status) status.textContent = "Could not load image.";
			};
			img.src = src;
		}

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Image Printer & Tracer", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			api.onUnload(stopPlacing);
			var content = document.createElement("div");
			content.className = "content plugin-store image-printer-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Image Printer & Tracer";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Convert an image into a grid of brush dots using the current color and alpha. Preview and adjust threshold before printing.";
			content.appendChild(subtitle);

			var status = document.createElement("div");
			status.className = "printer-status";
			function setStatus(text) { status.textContent = text || ""; }

			var urlLabel = document.createElement("label");
			urlLabel.className = "plugin-field-label";
			urlLabel.textContent = "Image URL";
			var urlRow = document.createElement("div");
			urlRow.style.display = "flex"; urlRow.style.gap = "0.4em";
			var urlInput = document.createElement("input");
			urlInput.type = "text";
			urlInput.className = "plugin-field-input";
			urlInput.value = settings.url || "";
			urlRow.appendChild(urlInput);
			var loadUrl = document.createElement("button");
			loadUrl.type = "button"; loadUrl.className = "plugin-small-button"; loadUrl.textContent = "Load URL";
			loadUrl.addEventListener("click", function () {
				settings.url = urlInput.value.trim();
				api.setSetting("imageprinter", settings);
				loadImageSource(settings.url, status, preview);
			});
			urlRow.appendChild(loadUrl);
			urlLabel.appendChild(urlRow);
			content.appendChild(urlLabel);

			var fileLabel = document.createElement("label");
			fileLabel.className = "plugin-field-label";
			fileLabel.style.marginTop = "0.45em";
			fileLabel.textContent = "Or load local image";
			var fileInput = document.createElement("input");
			fileInput.type = "file"; fileInput.accept = "image/*";
			fileInput.addEventListener("change", function () {
				var file = fileInput.files && fileInput.files[0];
				if (!file) return;
				var reader = new FileReader();
				reader.onload = function () { loadImageSource(String(reader.result || ""), status, preview); };
				reader.readAsDataURL(file);
			});
			fileLabel.appendChild(fileInput);
			content.appendChild(fileLabel);

			var preview = document.createElement("img");
			preview.className = "printer-preview";
			preview.style.display = "none";
			content.appendChild(preview);

			var grid = document.createElement("div");
			grid.className = "printer-grid";
			content.appendChild(grid);

			function numberField(labelText, key, min, max) {
				var label = document.createElement("label");
				label.className = "printer-field";
				label.textContent = labelText;
				var input = document.createElement("input");
				input.type = "number"; input.min = String(min); input.max = String(max); input.step = "1";
				input.value = String(settings[key]);
				input.addEventListener("input", function () {
					settings[key] = Math.max(min, Math.min(max, Number(input.value) || min));
					api.setSetting("imageprinter", settings);
				});
				label.appendChild(input);
				grid.appendChild(label);
			}
			numberField("Columns", "columns", 4, 240);
			numberField("Threshold (0-255)", "threshold", 0, 255);
			numberField("Cell size (world px)", "cellSize", 1, 200);

			var invertLabel = document.createElement("label");
			invertLabel.className = "printer-field";
			var invert = document.createElement("input");
			invert.type = "checkbox"; invert.checked = !!settings.invert;
			invert.addEventListener("change", function () { settings.invert = invert.checked; api.setSetting("imageprinter", settings); });
			invertLabel.appendChild(invert);
			invertLabel.appendChild(document.createTextNode("Invert threshold"));
			grid.appendChild(invertLabel);

			var actions = document.createElement("div");
			actions.className = "printer-actions";
			var placeButton = document.createElement("button");
			placeButton.type = "button"; placeButton.id = "image-printer-place-button"; placeButton.className = "pluginstore-button";
			placeButton.textContent = "Print on next click";
			placeButton.addEventListener("click", function () {
				if (!loadedImage) { setStatus("Load an image first."); return; }
				if (placing) { stopPlacing(); return; }
				placing = true;
				placeButton.textContent = "Cancel placement";
				setStatus("Click canvas where the image should start.");
			});
			actions.appendChild(placeButton);
			actions.appendChild(status);
			content.appendChild(actions);

			if (settings.url) loadImageSource(settings.url, status, preview);
			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", stopPlacing);
		}

		api.addToolbarButton({
			id: "image-printer-button",
			label: "Image Print",
			title: "Image Printer & Tracer",
			onClick: openWindow
		});
	}
});
