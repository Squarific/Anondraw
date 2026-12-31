AnonMods.registerMod({
	id: "canvas-color-adjustments",
	name: "Canvas Color Adjustments",
	version: "1.0.0",
	setup: function (api) {
		var settings = Object.assign({
			brightness: 100,
			contrast: 100,
			saturate: 100,
			hue: 0
		}, api.getSetting("adjustments", {}));

		var style = document.createElement("style");
		style.setAttribute("data-anonmod", "canvas-color-adjustments");
		document.head.appendChild(style);
		api.onUnload(function () {
			if (style.parentNode) style.parentNode.removeChild(style);
		});

		function apply() {
			api.setSetting("adjustments", settings);
			style.textContent = ".drawtogether-paint-container canvas.paint-canvas{filter:brightness(" +
				Number(settings.brightness) + "%) contrast(" + Number(settings.contrast) + "%) saturate(" +
				Number(settings.saturate) + "%) hue-rotate(" + Number(settings.hue) + "deg) !important;}";
		}
		apply();

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Canvas Color Adjustments", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store canvas-adjustments-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Canvas Color Adjustments";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Local preview filters only — they do not change stored drawings or what other users see.";
			content.appendChild(subtitle);

			function slider(labelText, key, min, max, suffix) {
				var label = document.createElement("label");
				label.className = "plugin-field-label";
				label.textContent = labelText + ": " + settings[key] + suffix;
				var input = document.createElement("input");
				input.type = "range";
				input.min = String(min);
				input.max = String(max);
				input.step = "1";
				input.value = String(settings[key]);
				input.addEventListener("input", function () {
					settings[key] = Number(input.value);
					label.childNodes[0].nodeValue = labelText + ": " + settings[key] + suffix;
					apply();
				});
				label.appendChild(input);
				content.appendChild(label);
				return input;
			}

			var sliders = [
				slider("Brightness", "brightness", 10, 200, "%"),
				slider("Contrast", "contrast", 10, 200, "%"),
				slider("Saturation", "saturate", 0, 300, "%"),
				slider("Hue rotate", "hue", -180, 180, "°")
			];

			var actions = document.createElement("div");
			actions.className = "plugin-form-actions";
			actions.style.marginTop = "0.7em";
			var reset = document.createElement("button");
			reset.type = "button";
			reset.className = "plugin-small-button";
			reset.textContent = "Reset adjustments";
			reset.addEventListener("click", function () {
				settings = { brightness: 100, contrast: 100, saturate: 100, hue: 0 };
				sliders.forEach(function (input, index) {
					var keys = ["brightness", "contrast", "saturate", "hue"];
					var key = keys[index];
					var suffix = key === "hue" ? "°" : "%";
					input.value = String(settings[key]);
					if (input.parentNode && input.parentNode.childNodes[0]) {
						var names = ["Brightness", "Contrast", "Saturation", "Hue rotate"];
						input.parentNode.childNodes[0].nodeValue = names[index] + ": " + settings[key] + suffix;
					}
				});
				apply();
			});
			actions.appendChild(reset);
			content.appendChild(actions);

			windowDom.addEventListener("keydown", function (event) {
				if (event.key === "Escape") {
					settings = { brightness: 100, contrast: 100, saturate: 100, hue: 0 };
					apply();
					reset.click();
				}
			});
		}

		api.addToolbarButton({
			id: "canvas-adjustments-button",
			label: "Canvas FX",
			title: "Canvas Color Adjustments",
			onClick: openWindow
		});
	}
});
