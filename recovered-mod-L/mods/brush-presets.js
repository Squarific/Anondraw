AnonMods.registerMod({
	id: "brush-presets",
	name: "Brush Presets",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		var PRESET_COUNT = 6;
		var STYLE_ID = "anonmod-brush-presets-style";

		api.addStyle(
			".brush-presets-window .brush-preset-row{display:flex;align-items:center;gap:.5em;padding:.4em 0;border-bottom:1px solid #d9e1e8;}" +
			".brush-presets-window .brush-preset-row:last-child{border-bottom:0;}" +
			".brush-presets-window .brush-preset-slot{font-weight:700;min-width:3.2em;color:#2d4d6b;}" +
			".brush-presets-window .brush-preset-summary{flex:1;font-size:.88em;color:#566675;}" +
			".brush-presets-window button{border:1px solid #b6c5d3;background:#fff;color:#34516d;border-radius:.3em;padding:.25em .55em;cursor:pointer;font:inherit;}" +
			".brush-presets-window button:hover{background:#eaf1f7;}" +
			".brush-presets-window .brush-presets-status{min-height:1.2em;color:#456789;font-size:.85em;margin-top:.4em;}",
			STYLE_ID
		);

		function loadPresets() {
			var stored = api.getSetting("presets", []);
			if (!Array.isArray(stored)) stored = [];
			while (stored.length < PRESET_COUNT) stored.push(null);
			return stored.slice(0, PRESET_COUNT);
		}

		function savePresets(presets) {
			api.setSetting("presets", presets);
		}

		function currentBrush() {
			var color = paint.current_color;
			return {
				size: Number(typeof paint.current_size === "number" ? paint.current_size : 5),
				color: color && typeof color.toRgbString === "function" ? color.toRgbString() : "#000000",
				alpha: color && typeof color.getAlpha === "function" ? color.getAlpha() : 1,
				captype: paint.captype || "round",
				savedAt: Date.now()
			};
		}

		function describe(preset) {
			if (!preset) return "Empty slot";
			return "size " + preset.size + " · alpha " + Number(preset.alpha).toFixed(2) + " · " + preset.color + " · " + (preset.captype || "round");
		}

		function applyPreset(preset) {
			if (!preset) return;
			if (typeof paint.changeToolSize === "function") paint.changeToolSize(Number(preset.size), true);
			else paint.current_size = Number(preset.size);
			try {
				paint.setColor(tinycolor(preset.color).setAlpha(Number(preset.alpha)));
			} catch (err) {
				if (typeof paint.setColor === "function") paint.setColor(preset.color);
			}
			if (preset.captype) paint.captype = preset.captype;
		}

		function openWindow() {
			var windowDom = api.gui.createWindow({ title: "Brush Presets", close: true });
			windowDom.classList.add("plugin-store-window");
			var content = document.createElement("div");
			content.className = "content plugin-store brush-presets-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Brush Presets";
			content.appendChild(heading);
			var intro = document.createElement("p");
			intro.className = "plugin-list-subtitle";
			intro.textContent = "Save the current brush size, color, opacity and line cap into one of six slots.";
			content.appendChild(intro);

			var list = document.createElement("div");
			content.appendChild(list);
			var status = document.createElement("div");
			status.className = "brush-presets-status";
			content.appendChild(status);

			function setStatus(text) {
				status.textContent = text || "";
			}

			function render() {
				var presets = loadPresets();
				while (list.firstChild) list.removeChild(list.firstChild);
				for (var index = 0; index < PRESET_COUNT; index++) {
					(function (slotIndex) {
						var row = document.createElement("div");
						row.className = "brush-preset-row";
						var slot = document.createElement("span");
						slot.className = "brush-preset-slot";
						slot.textContent = "#" + (slotIndex + 1);
						row.appendChild(slot);
						var summary = document.createElement("span");
						summary.className = "brush-preset-summary";
						summary.textContent = describe(presets[slotIndex]);
						row.appendChild(summary);

						var save = document.createElement("button");
						save.type = "button";
						save.textContent = presets[slotIndex] ? "Overwrite" : "Save";
						save.addEventListener("click", function () {
							var next = loadPresets();
							next[slotIndex] = currentBrush();
							savePresets(next);
							render();
							setStatus("Saved current brush to preset #" + (slotIndex + 1) + ".");
						});
						row.appendChild(save);

						var load = document.createElement("button");
						load.type = "button";
						load.textContent = "Load";
						load.disabled = !presets[slotIndex];
						load.addEventListener("click", function () {
							applyPreset(loadPresets()[slotIndex]);
							setStatus("Loaded preset #" + (slotIndex + 1) + ".");
						});
						row.appendChild(load);

						var clear = document.createElement("button");
						clear.type = "button";
						clear.textContent = "Clear";
						clear.disabled = !presets[slotIndex];
						clear.addEventListener("click", function () {
							var next = loadPresets();
							next[slotIndex] = null;
							savePresets(next);
							render();
							setStatus("Cleared preset #" + (slotIndex + 1) + ".");
						});
						row.appendChild(clear);

						list.appendChild(row);
					})(index);
				}
			}
			render();
		}

		api.addToolbarButton({
			id: "brush-presets-button",
			label: "Presets",
			title: "Brush Presets (6 saveable brush slots)",
			onClick: openWindow
		});
	}
});
