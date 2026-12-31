AnonMods.registerMod({
	id: "text-art-print",
	name: "Text Art Printer",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		var settings = Object.assign({ text: "Hello\nAnonDraw!", lineHeight: 1.25 }, api.getSetting("textart", {}));
		var placing = false;
		var existingWindow = null;

		api.addStyle(
			".text-art-printer-window textarea{min-height:8em;font-family:monospace;width:100%;box-sizing:border-box;border:1px solid #b8c6d3;border-radius:.3em;padding:.45em;}" +
			".text-art-printer-window .text-art-actions{display:flex;gap:.5em;align-items:center;flex-wrap:wrap;margin-top:.6em;}" +
			".text-art-printer-window .text-art-status{font-size:.85em;color:#456789;min-height:1.2em;}",
			"anonmod-text-art-printer-style"
		);

		function eventWorldPoint(event) {
			var coords = paint.getCoords ? paint.getCoords(event) : [event.clientX, event.clientY];
			var scaled = paint.scaledCoords ? paint.scaledCoords(coords, event) : coords;
			return [
				paint.local.leftTopX + scaled[0] / paint.local.zoom,
				paint.local.leftTopY + scaled[1] / paint.local.zoom
			];
		}

		function placeAt(x, y) {
			var lines = String(settings.text || "").split(/\r?\n/);
			var size = Number(paint.current_size) || 12;
			var lineHeight = Math.max(0.8, Number(settings.lineHeight) || 1.25) * size;
			lines.forEach(function (line, index) {
				if (!line) return;
				paint.addUserDrawing({
					type: "text",
					text: line.slice(0, 256),
					x: x,
					y: y + index * lineHeight,
					size: size,
					color: paint.current_color,
					rotation: paint.textRotation || 0,
					fontFamily: paint.textFontFamily || "sans-serif",
					bold: !!paint.textBold,
					italic: !!paint.textItalic
				});
			});
		}

		function stopPlacing() {
			placing = false;
			if (existingWindow && existingWindow.parentNode) {
				var btn = existingWindow.querySelector("#text-art-place-button");
				var status = existingWindow.querySelector(".text-art-status");
				if (btn) btn.textContent = "Place text on next click";
				if (status) status.textContent = "";
			}
		}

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
			var windowDom = api.gui.createWindow({ title: "Text Art Printer", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			api.onUnload(stopPlacing);
			var content = document.createElement("div");
			content.className = "content plugin-store text-art-printer-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Text Art Printer";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Places multiline text using the current text size, color, font, bold/italic, rotation and alpha settings.";
			content.appendChild(subtitle);

			var label = document.createElement("label");
			label.className = "plugin-field-label";
			label.textContent = "Text to place (one line per drawing)";
			var textarea = document.createElement("textarea");
			textarea.value = settings.text || "";
			textarea.addEventListener("input", function () {
				settings.text = textarea.value;
				api.setSetting("textart", settings);
			});
			label.appendChild(textarea);
			content.appendChild(label);

			var lineHeightLabel = document.createElement("label");
			lineHeightLabel.className = "plugin-field-label";
			lineHeightLabel.style.marginTop = "0.5em";
			lineHeightLabel.textContent = "Line height multiplier: " + settings.lineHeight;
			var lineHeightInput = document.createElement("input");
			lineHeightInput.type = "number";
			lineHeightInput.min = "0.8"; lineHeightInput.max = "3"; lineHeightInput.step = "0.05";
			lineHeightInput.value = String(settings.lineHeight);
			lineHeightInput.addEventListener("input", function () {
				settings.lineHeight = Math.max(0.8, Math.min(3, Number(lineHeightInput.value) || 1.25));
				lineHeightLabel.childNodes[0].nodeValue = "Line height multiplier: " + settings.lineHeight;
				api.setSetting("textart", settings);
			});
			lineHeightLabel.appendChild(lineHeightInput);
			content.appendChild(lineHeightLabel);

			var actions = document.createElement("div");
			actions.className = "text-art-actions";
			var placeButton = document.createElement("button");
			placeButton.type = "button";
			placeButton.id = "text-art-place-button";
			placeButton.className = "pluginstore-button";
			placeButton.textContent = "Place text on next click";
			placeButton.addEventListener("click", function () {
				if (placing) {
					stopPlacing();
					return;
				}
				placing = true;
				placeButton.textContent = "Cancel placement";
				var status = windowDom.querySelector(".text-art-status");
				if (status) status.textContent = "Click on the canvas where the first line should start.";
			});
			actions.appendChild(placeButton);
			var status = document.createElement("span");
			status.className = "text-art-status";
			actions.appendChild(status);
			content.appendChild(actions);

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", stopPlacing);
		}

		api.addToolbarButton({
			id: "text-art-printer-button",
			label: "Text Art",
			title: "Text Art Printer",
			onClick: openWindow
		});
	}
});
