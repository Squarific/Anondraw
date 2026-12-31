AnonMods.registerMod({
	id: "brushfx-modes",
	name: "BrushFX Modes",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint || typeof paint.addUserDrawing !== "function") return;

		var settings = Object.assign({ mode: "single", spread: 0.8 }, api.getSetting("brushfx", {}));
		var processed = new WeakSet();
		var patterns = {
			single: [],
			double: [[-0.8, 0], [0.8, 0]],
			cross: [[-0.8, 0], [0.8, 0], [0, -0.8], [0, 0.8]],
			square: [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]],
			diagonal: [[-0.75, -0.75], [0.75, 0.75]],
			sparkle: [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]
		};

		api.wrapMethod(paint, "addUserDrawing", function (next, thisArg, args) {
			var drawing = args[0];
			if (!drawing || drawing.type !== "brush" || processed.has(drawing) || !settings.mode || settings.mode === "single") return next();
			var offsets = patterns[settings.mode];
			if (!offsets || !offsets.length) return next();
			var spread = Math.max(0.1, Number(settings.spread) || 0.8);
			var radius = (Number(drawing.size) || 5) * spread;
			processed.add(drawing);
			next();
			offsets.forEach(function (offset) {
				var clone = Object.assign({}, drawing);
				clone.x = drawing.x + offset[0] * radius;
				clone.y = drawing.y + offset[1] * radius;
				clone.size = Math.max(1, drawing.size * 0.75);
				processed.add(clone);
				paint.addUserDrawing(clone);
			});
			return undefined;
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "BrushFX Modes", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store brushfx-modes-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "BrushFX Modes";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Expands single brush dots into multi-dot stamp patterns. Works with brush dots/blocks.";
			content.appendChild(subtitle);

			var grid = document.createElement("div");
			grid.style.display = "grid";
			grid.style.gridTemplateColumns = "repeat(auto-fit,minmax(9em,1fr))";
			grid.style.gap = "0.4em";
			grid.style.marginTop = "0.6em";
			content.appendChild(grid);

			var descriptions = {
				single: "Single normal dot",
				double: "Two horizontal dots",
				cross: "Four dots in a cross",
				square: "Four corners",
				diagonal: "Diagonal pair",
				sparkle: "Five-dot sparkle"
			};

			Object.keys(patterns).forEach(function (mode) {
				var button = document.createElement("button");
				button.type = "button";
				button.className = "plugin-small-button";
				button.textContent = (settings.mode === mode ? "✓ " : "") + descriptions[mode];
				button.style.textAlign = "left";
				button.addEventListener("click", function () {
					settings.mode = mode;
					api.setSetting("brushfx", settings);
					render();
				});
				grid.appendChild(button);
			});

			var spreadLabel = document.createElement("label");
			spreadLabel.className = "plugin-field-label";
			spreadLabel.style.marginTop = "0.7em";
			spreadLabel.textContent = "Pattern spread: " + Number(settings.spread).toFixed(2) + "× brush size";
			var spreadInput = document.createElement("input");
			spreadInput.type = "range";
			spreadInput.min = "0.1"; spreadInput.max = "3"; spreadInput.step = "0.1";
			spreadInput.value = String(settings.spread);
			spreadInput.addEventListener("input", function () {
				settings.spread = Number(spreadInput.value);
				spreadLabel.childNodes[0].nodeValue = "Pattern spread: " + Number(settings.spread).toFixed(2) + "× brush size";
				api.setSetting("brushfx", settings);
			});
			spreadLabel.appendChild(spreadInput);
			content.appendChild(spreadLabel);

			function render() {
				var buttons = grid.querySelectorAll("button");
				var keys = Object.keys(patterns);
				buttons.forEach(function (button, index) {
					var key = keys[index];
					button.textContent = (settings.mode === key ? "✓ " : "") + descriptions[key];
				});
			}
		}

		api.addToolbarButton({
			id: "brushfx-modes-button",
			label: "BrushFX",
			title: "BrushFX Modes",
			onClick: openWindow
		});
	}
});
