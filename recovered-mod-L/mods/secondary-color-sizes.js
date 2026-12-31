AnonMods.registerMod({
	id: "secondary-color-sizes",
	name: "Secondary Color & Sizes",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		var settings = Object.assign({
			a: { color: "#000000", alpha: 1, size: 5 },
			b: { color: "#ffffff", alpha: 1, size: 5 }
		}, api.getSetting("slots", {}));

		api.addStyle(
			".secondary-color-window .color-slots{display:flex;gap:.8em;margin-top:.6em;}" +
			".secondary-color-window .color-slot-card{flex:1;background:#fff;border:1px solid #c7d3dd;border-radius:.4em;padding:.65em;display:flex;flex-direction:column;gap:.45em;align-items:center;}" +
			".secondary-color-window .color-slot-preview{width:100%;height:3.4em;border-radius:.3em;border:2px solid #2c4257;box-shadow:inset 0 0 0 2px rgba(255,255,255,.4);}" +
			".secondary-color-window .color-slot-title{font-weight:700;color:#233445;}" +
			".secondary-color-window .color-slot-meta{font-size:.8em;color:#667585;}" +
			".secondary-color-window .color-slot-buttons{display:flex;gap:.35em;flex-wrap:wrap;justify-content:center;}",
			"anonmod-secondary-color-style"
		);

		function currentEntry() {
			var color = paint.current_color;
			return {
				color: color && typeof color.toRgbString === "function" ? color.toRgbString() : "#000000",
				alpha: color && typeof color.getAlpha === "function" ? color.getAlpha() : 1,
				size: Number(paint.current_size) || 5
			};
		}

		function applyEntry(entry) {
			if (!entry) return;
			try {
				paint.setColor(tinycolor(entry.color).setAlpha(Number(entry.alpha)));
			} catch (err) {}
			if (typeof paint.changeToolSize === "function") paint.changeToolSize(Number(entry.size) || 5, true);
			else paint.current_size = Number(entry.size) || 5;
		}

		var ctrlHeld = false;
		api.on(document, "keydown", function (event) {
			if (event.key === "Shift" && !/INPUT|TEXTAREA/.test(event.target && event.target.tagName || "")) ctrlHeld = true;
		});
		api.on(document, "keyup", function (event) {
			if (event.key === "Shift") ctrlHeld = false;
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Secondary Color & Sizes", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store secondary-color-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Secondary Color & Sizes";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Store two complete brush setups with independent color, alpha and size. Toolbar buttons swap between them.";
			content.appendChild(subtitle);

			var row = document.createElement("div");
			row.className = "color-slots";
			content.appendChild(row);

			function render() {
				while (row.firstChild) row.removeChild(row.firstChild);
				["a", "b"].forEach(function (key) {
					var entry = settings[key];
					var card = document.createElement("div");
					card.className = "color-slot-card";
					var title = document.createElement("div");
					title.className = "color-slot-title";
					title.textContent = "Color " + key.toUpperCase();
					card.appendChild(title);
					var preview = document.createElement("div");
					preview.className = "color-slot-preview";
					preview.style.backgroundColor = entry.color;
					preview.style.opacity = String(Math.max(0.1, Number(entry.alpha)));
					card.appendChild(preview);
					var meta = document.createElement("div");
					meta.className = "color-slot-meta";
					meta.textContent = "size " + entry.size + " · alpha " + Number(entry.alpha).toFixed(2);
					card.appendChild(meta);
					var buttons = document.createElement("div");
					buttons.className = "color-slot-buttons";
					var store = document.createElement("button");
					store.type = "button";
					store.className = "plugin-small-button";
					store.textContent = "Save current";
					store.addEventListener("click", function () {
						settings[key] = currentEntry();
						api.setSetting("slots", settings);
						render();
					});
					buttons.appendChild(store);
					var apply = document.createElement("button");
					apply.type = "button";
					apply.className = "plugin-small-button";
					apply.textContent = "Apply";
					apply.addEventListener("click", function () { applyEntry(settings[key]); });
					buttons.appendChild(apply);
					card.appendChild(buttons);
					row.appendChild(card);
				});
			}

			var swap = document.createElement("button");
			swap.type = "button";
			swap.className = "pluginstore-button";
			swap.style.marginTop = "0.6em";
			swap.textContent = "Swap A ↔ B";
			swap.addEventListener("click", function () {
				var tmp = settings.a;
				settings.a = settings.b;
				settings.b = tmp;
				api.setSetting("slots", settings);
				applyEntry(settings.a);
				render();
			});
			content.appendChild(swap);
			render();
		}

		var activeSlot = "a";
		var swapButton = api.addToolbarButton({
			id: "secondary-color-swap-button",
			label: "Color A/B",
			title: "Swap active color and size slot",
			onClick: function () {
				settings[activeSlot] = currentEntry();
				activeSlot = activeSlot === "a" ? "b" : "a";
				api.setSetting("slots", settings);
				applyEntry(settings[activeSlot]);
				if (swapButton) swapButton.textContent = "Color " + activeSlot.toUpperCase();
			}
		});
		api.addToolbarButton({
			id: "secondary-color-window-button",
			label: "Slots",
			title: "Manage secondary color & size slots",
			onClick: openWindow
		});
	}
});
