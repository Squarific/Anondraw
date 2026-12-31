AnonMods.registerMod({
	id: "brush-blend-modes",
	name: "Brush Color Blend Modes",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint || typeof paint.addUserDrawing !== "function") return;

		var settings = Object.assign({ mode: "normal", strength: 30 }, api.getSetting("blend", {}));
		var processed = new WeakSet();

		var labels = {
			normal: "Normal (no color effect)",
			darken: "Multiply / darken",
			lighten: "Screen / lighten",
			grayscale: "Grayscale",
			complement: "Complement / spin 180°",
			sepia: "Warm sepia",
			saturate: "Boost saturation"
		};

		function transformColor(color) {
			if (!color || typeof color.toRgbString !== "function" || settings.mode === "normal") return color;
			var strength = Math.max(1, Math.min(100, Number(settings.strength) || 30));
			var base = tinycolor(color.toRgbString());
			var result = base;
			switch (settings.mode) {
				case "darken": result = base.darken(strength); break;
				case "lighten": result = base.lighten(strength); break;
				case "grayscale": result = base.greyscale(); break;
				case "complement": result = base.spin(180); break;
				case "sepia": result = base.desaturate(strength).spin(-25).lighten(5); break;
				case "saturate": result = base.saturate(strength); break;
			}
			return result.setAlpha(typeof color.getAlpha === "function" ? color.getAlpha() : 1);
		}

		api.wrapMethod(paint, "addUserDrawing", function (next, thisArg, args) {
			var drawing = args[0];
			if (drawing && typeof drawing === "object" && !processed.has(drawing) && drawing.color && settings.mode !== "normal") {
				processed.add(drawing);
				drawing.color = transformColor(drawing.color);
			}
			return next();
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Brush Color Blend Modes", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store brush-blend-modes-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Brush Color Blend Modes";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Applies a color transform to new drawings before they are sent to the server. Use Normal to disable.";
			content.appendChild(subtitle);

			var selectLabel = document.createElement("label");
			selectLabel.className = "plugin-field-label";
			selectLabel.textContent = "Blend / color mode";
			var select = document.createElement("select");
			select.className = "plugin-field-input";
			Object.keys(labels).forEach(function (key) {
				select.appendChild(new Option(labels[key], key));
			});
			select.value = settings.mode;
			select.addEventListener("change", function () {
				settings.mode = select.value;
				api.setSetting("blend", settings);
			});
			selectLabel.appendChild(select);
			content.appendChild(selectLabel);

			var strengthLabel = document.createElement("label");
			strengthLabel.className = "plugin-field-label";
			strengthLabel.style.marginTop = "0.55em";
			strengthLabel.textContent = "Strength: " + settings.strength + "%";
			var strengthInput = document.createElement("input");
			strengthInput.type = "range";
			strengthInput.min = "5"; strengthInput.max = "100"; strengthInput.step = "5";
			strengthInput.value = String(settings.strength);
			strengthInput.addEventListener("input", function () {
				settings.strength = Number(strengthInput.value);
				strengthLabel.childNodes[0].nodeValue = "Strength: " + settings.strength + "%";
				api.setSetting("blend", settings);
			});
			strengthLabel.appendChild(strengthInput);
			content.appendChild(strengthLabel);

			var reset = document.createElement("button");
			reset.type = "button";
			reset.className = "plugin-small-button";
			reset.style.marginTop = "0.6em";
			reset.textContent = "Reset to Normal";
			reset.addEventListener("click", function () {
				settings.mode = "normal";
				select.value = "normal";
				api.setSetting("blend", settings);
			});
			content.appendChild(reset);
		}

		api.addToolbarButton({
			id: "brush-blend-modes-button",
			label: "Blend FX",
			title: "Brush Color Blend Modes",
			onClick: openWindow
		});
	}
});
