AnonMods.registerMod({
	id: "brush-spacing-oscillation",
	name: "Brush Variation",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint || typeof paint.addUserDrawing !== "function") return;

		var settings = Object.assign({
			enabled: false,
			sizeJitter: 20,
			opacityJitter: 15,
			positionJitter: 2
		}, api.getSetting("variation", {}));

		function jitterFactor(percent) {
			var p = Math.max(0, Math.min(100, Number(percent))) / 100;
			return 1 + (Math.random() * 2 - 1) * p;
		}

		api.wrapMethod(paint, "addUserDrawing", function (next, thisArg, args) {
			var drawing = args[0];
			if (settings.enabled && drawing && typeof drawing === "object") {
				if (drawing.type === "brush" || drawing.type === "block" || drawing.type === "line") {
					if (typeof drawing.size === "number") drawing.size = Math.max(0.5, drawing.size * jitterFactor(settings.sizeJitter));
					var posJitter = Math.max(0, Number(settings.positionJitter) || 0);
					if (posJitter > 0) {
						var dx = (Math.random() * 2 - 1) * posJitter;
						var dy = (Math.random() * 2 - 1) * posJitter;
						drawing.x += dx;
						drawing.y += dy;
						if (drawing.type === "line") {
							drawing.x1 += dx;
							drawing.y1 += dy;
						}
					}
				}
				if (drawing.color && typeof drawing.color.getAlpha === "function" && Number(settings.opacityJitter) > 0) {
					var alpha = Math.max(0.01, Math.min(1, drawing.color.getAlpha() * jitterFactor(settings.opacityJitter)));
					try { drawing.color = tinycolor(drawing.color.toRgb()).setAlpha(alpha); } catch (err) {}
				}
			}
			return next();
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Brush Variation", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store brush-variation-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Brush Variation";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Adds optional random size, opacity and position variation to brush dots, blocks and lines.";
			content.appendChild(subtitle);

			var toggleLabel = document.createElement("label");
			toggleLabel.className = "plugin-field-label";
			toggleLabel.style.flexDirection = "row";
			toggleLabel.style.alignItems = "center";
			var toggle = document.createElement("input");
			toggle.type = "checkbox";
			toggle.checked = !!settings.enabled;
			toggle.addEventListener("change", function () {
				settings.enabled = toggle.checked;
				api.setSetting("variation", settings);
			});
			toggleLabel.appendChild(toggle);
			toggleLabel.appendChild(document.createTextNode("Enable brush variation"));
			content.appendChild(toggleLabel);

			function slider(labelText, key, min, max, suffix) {
				var label = document.createElement("label");
				label.className = "plugin-field-label";
				label.textContent = labelText + ": " + settings[key] + suffix;
				var input = document.createElement("input");
				input.type = "range";
				input.min = String(min); input.max = String(max); input.step = "1";
				input.value = String(settings[key]);
				input.addEventListener("input", function () {
					settings[key] = Number(input.value);
					label.childNodes[0].nodeValue = labelText + ": " + settings[key] + suffix;
					api.setSetting("variation", settings);
				});
				label.appendChild(input);
				content.appendChild(label);
			}
			slider("Size jitter", "sizeJitter", 0, 100, "%");
			slider("Opacity jitter", "opacityJitter", 0, 80, "%");
			slider("Position jitter", "positionJitter", 0, 100, "px");
		}

		api.addToolbarButton({
			id: "brush-variation-button",
			label: "Variation",
			title: "Brush Variation Settings",
			onClick: openWindow
		});
	}
});
