AnonMods.registerMod({
	id: "color-mixer",
	name: "Color Mixer",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		var settings = Object.assign({
			a: { color: "#000000", alpha: 1 },
			e: { color: "#ffffff", alpha: 1 }
		}, api.getSetting("mixer", {}));

		api.addStyle(
			".color-mixer-window .mixer-row{display:flex;gap:.45em;margin-top:.65em;align-items:stretch;}" +
			".color-mixer-window .mixer-swatch{flex:1;min-width:3.2em;aspect-ratio:1/1;border:2px solid #2c4257;border-radius:.3em;cursor:pointer;position:relative;box-shadow:inset 0 0 0 1px rgba(255,255,255,.5);}" +
			".color-mixer-window .mixer-swatch span{position:absolute;left:.15em;bottom:.05em;font-size:.65em;font-weight:700;color:#fff;text-shadow:0 1px 2px #000;}" +
			".color-mixer-window .mixer-swatch:hover{outline:2px solid #456789;}" +
			".color-mixer-window .mixer-actions{display:flex;gap:.4em;flex-wrap:wrap;margin-top:.55em;}" +
			".color-mixer-window .mixer-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-color-mixer-style"
		);

		function currentEntry() {
			var color = paint.current_color;
			return {
				color: color && typeof color.toRgbString === "function" ? color.toRgbString() : "#000000",
				alpha: color && typeof color.getAlpha === "function" ? color.getAlpha() : 1
			};
		}

		function mixEntries(a, e, t) {
			var start = tinycolor(a.color || "#000000");
			var end = tinycolor(e.color || "#ffffff");
			var mixed = tinycolor.mix(start, end, Math.round(t * 100));
			var alpha = Number(a.alpha) + (Number(e.alpha) - Number(a.alpha)) * t;
			var result = mixed.setAlpha(alpha);
			return {
				color: result.toRgbString(),
				alpha: alpha,
				css: result.toRgbString()
			};
		}

		function getSlots() {
			return [
				{ label: "A", entry: settings.a },
				{ label: "B", entry: mixEntries(settings.a, settings.e, 0.25) },
				{ label: "C", entry: mixEntries(settings.a, settings.e, 0.5) },
				{ label: "D", entry: mixEntries(settings.a, settings.e, 0.75) },
				{ label: "E", entry: settings.e }
			];
		}

		function applyEntry(entry) {
			try {
				paint.setColor(tinycolor(entry.color).setAlpha(Number(entry.alpha)));
			} catch (err) {}
		}

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Color Mixer", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store color-mixer-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Color Mixer";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Set endpoint colors A and E, then click any of the automatic A–E mix swatches to apply it.";
			content.appendChild(subtitle);

			var row = document.createElement("div");
			row.className = "mixer-row";
			content.appendChild(row);
			var actions = document.createElement("div");
			actions.className = "mixer-actions";
			content.appendChild(actions);
			var status = document.createElement("div");
			status.className = "mixer-status";
			content.appendChild(status);

			function setStatus(text) { status.textContent = text || ""; }

			function render() {
				while (row.firstChild) row.removeChild(row.firstChild);
				getSlots().forEach(function (slot) {
					var button = document.createElement("button");
					button.type = "button";
					button.className = "mixer-swatch";
					button.title = "Apply mix " + slot.label + " · alpha " + Number(slot.entry.alpha).toFixed(2);
					button.style.backgroundColor = slot.entry.color;
					var label = document.createElement("span");
					label.textContent = slot.label;
					button.appendChild(label);
					button.addEventListener("click", function () {
						applyEntry(slot.entry);
						setStatus("Applied mix " + slot.label + ".");
					});
					row.appendChild(button);
				});
			}

			function addAction(label, handler) {
				var button = document.createElement("button");
				button.type = "button";
				button.className = "plugin-small-button";
				button.textContent = label;
				button.addEventListener("click", handler);
				actions.appendChild(button);
			}

			addAction("Set A from current", function () {
				settings.a = currentEntry();
				api.setSetting("mixer", settings);
				render();
				setStatus("Endpoint A updated from current brush color.");
			});
			addAction("Set E from current", function () {
				settings.e = currentEntry();
				api.setSetting("mixer", settings);
				render();
				setStatus("Endpoint E updated from current brush color.");
			});
			addAction("Swap A ↔ E", function () {
				var tmp = settings.a;
				settings.a = settings.e;
				settings.e = tmp;
				api.setSetting("mixer", settings);
				render();
				setStatus("Swapped endpoints.");
			});
			addAction("Reset A/B", function () {
				settings.a = { color: "#000000", alpha: 1 };
				settings.e = { color: "#ffffff", alpha: 1 };
				api.setSetting("mixer", settings);
				render();
				setStatus("Reset mixer endpoints.");
			});

			render();
		}

		api.addToolbarButton({
			id: "color-mixer-button",
			label: "Mixer",
			title: "Color Mixer",
			onClick: openWindow
		});
	}
});
