AnonMods.registerMod({
	id: "color-swatches",
	name: "Color Swatches",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;
		var SLOT_COUNT = 30;

		api.addStyle(
			".color-swatches-window .color-swatch-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:.4em;margin-top:.6em;}" +
			".color-swatches-window .color-swatch-slot{aspect-ratio:1/1;border:2px solid #2c4257;border-radius:.25em;cursor:pointer;background:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.5);}" +
			".color-swatches-window .color-swatch-slot:hover{outline:2px solid #456789;}" +
			".color-swatches-window .color-swatch-slot.empty{background:repeating-linear-gradient(45deg,#e7edf3,#e7edf3 5px,#d5dfe8 5px,#d5dfe8 10px);}" +
			".color-swatches-window .color-swatch-current{display:inline-block;width:3.3em;height:1.7em;vertical-align:middle;border:2px solid #2c4257;border-radius:.25em;margin-left:.35em;}" +
			".color-swatches-window .color-swatch-controls{display:flex;gap:.5em;align-items:center;flex-wrap:wrap;margin-top:.55em;font-size:.86em;}" +
			".color-swatches-window .color-swatch-status{font-size:.86em;color:#456789;min-height:1.2em;margin-top:.35em;}",
			"anonmod-color-swatches-style"
		);

		function loadSlots() {
			var stored = api.getSetting("slots", []);
			if (!Array.isArray(stored)) stored = [];
			while (stored.length < SLOT_COUNT) stored.push(null);
			return stored.slice(0, SLOT_COUNT);
		}

		function saveSlots(slots) {
			api.setSetting("slots", slots);
		}

		function currentColorEntry() {
			var color = paint.current_color;
			return {
				color: color && typeof color.toRgbString === "function" ? color.toRgbString() : "#000000",
				alpha: color && typeof color.getAlpha === "function" ? color.getAlpha() : 1,
				hex: color && typeof color.toHexString === "function" ? color.toHexString() : "#000000"
			};
		}

		function applySlot(slot) {
			if (!slot) return;
			try {
				paint.setColor(tinycolor(slot.color).setAlpha(Number(slot.alpha)));
			} catch (err) {
				if (slot.hex) paint.setColor(slot.hex);
			}
		}

		var existingWindow = null;

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Color Swatches", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store color-swatches-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Color Swatches";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Click a swatch to apply it. Hold Shift while clicking to store the current color. Right-click to clear a swatch.";
			content.appendChild(subtitle);

			var currentRow = document.createElement("div");
			currentRow.className = "color-swatch-controls";
			currentRow.appendChild(document.createTextNode("Current color"));
			var currentSwatch = document.createElement("span");
			currentSwatch.className = "color-swatch-current";
			currentRow.appendChild(currentSwatch);
			content.appendChild(currentRow);

			var controls = document.createElement("div");
			controls.className = "color-swatch-controls";
			var saveButton = document.createElement("button");
			saveButton.type = "button";
			saveButton.className = "plugin-small-button";
			saveButton.textContent = "Save current to next empty swatch";
			controls.appendChild(saveButton);
			var clearButton = document.createElement("button");
			clearButton.type = "button";
			clearButton.className = "plugin-small-button plugin-danger-button";
			clearButton.textContent = "Clear all swatches";
			controls.appendChild(clearButton);
			content.appendChild(controls);

			var grid = document.createElement("div");
			grid.className = "color-swatch-grid";
			content.appendChild(grid);
			var status = document.createElement("div");
			status.className = "color-swatch-status";
			content.appendChild(status);

			function setStatus(text) { status.textContent = text || ""; }
			function updateCurrent() {
				var entry = currentColorEntry();
				currentSwatch.style.backgroundColor = entry.color;
			}

			function render() {
				var slots = loadSlots();
				updateCurrent();
				while (grid.firstChild) grid.removeChild(grid.firstChild);
				for (var i = 0; i < SLOT_COUNT; i++) {
					(function (index) {
						var slot = slots[index];
						var button = document.createElement("button");
						button.type = "button";
						button.className = "color-swatch-slot" + (slot ? "" : " empty");
						button.title = slot ? (slot.hex + " · alpha " + Number(slot.alpha).toFixed(2)) : "Empty swatch";
						if (slot) button.style.backgroundColor = slot.color;
						button.addEventListener("click", function (event) {
							var next = loadSlots();
							if (event.shiftKey) {
								next[index] = currentColorEntry();
								saveSlots(next);
								render();
								setStatus("Saved current color to swatch #" + (index + 1) + ".");
							} else if (next[index]) {
								applySlot(next[index]);
								updateCurrent();
								setStatus("Applied swatch #" + (index + 1) + ".");
							} else {
								setStatus("Swatch #" + (index + 1) + " is empty. Hold Shift+click to save the current color.");
							}
						});
						button.addEventListener("contextmenu", function (event) {
							event.preventDefault();
							var next = loadSlots();
							if (!next[index]) return;
							next[index] = null;
							saveSlots(next);
							render();
							setStatus("Cleared swatch #" + (index + 1) + ".");
						});
						grid.appendChild(button);
					})(i);
				}
			}

			saveButton.addEventListener("click", function () {
				var slots = loadSlots();
				var index = slots.indexOf(null);
				if (index === -1) {
					setStatus("All swatches are filled. Shift+click a swatch to overwrite it.");
					return;
				}
				slots[index] = currentColorEntry();
				saveSlots(slots);
				render();
				setStatus("Saved current color to swatch #" + (index + 1) + ".");
			});
			clearButton.addEventListener("click", function () {
				if (!confirm("Clear all saved color swatches?")) return;
				saveSlots([]);
				render();
				setStatus("Cleared all swatches.");
			});

			render();
		}

		api.addToolbarButton({
			id: "color-swatches-button",
			label: "Swatches",
			title: "Color Swatches",
			onClick: openWindow
		});
	}
});
