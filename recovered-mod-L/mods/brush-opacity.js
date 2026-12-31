AnonMods.registerMod({
	id: "brush-opacity",
	name: "Brush Opacity Slider",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;
		var container = document.querySelector(".drawtogether-control-container");
		if (!container) return;

		api.addStyle(
			".brush-opacity-mod{display:inline-flex;align-items:center;gap:.35em;height:2.3rem;padding:0 .4em;vertical-align:top;box-sizing:border-box;color:#fff;font-size:.72em;}" +
			".brush-opacity-mod input[type=range]{width:78px;cursor:pointer;accent-color:#fff;}" +
			".brush-opacity-mod .brush-opacity-value{min-width:2.7em;text-align:right;font-variant-numeric:tabular-nums;}",
			"anonmod-brush-opacity-style"
		);

		var wrapper = document.createElement("div");
		wrapper.className = "brush-opacity-mod";
		wrapper.title = "Brush opacity";
		var label = document.createElement("span");
		label.textContent = "α";
		wrapper.appendChild(label);
		var slider = document.createElement("input");
		slider.type = "range";
		slider.min = "1";
		slider.max = "100";
		slider.step = "1";
		slider.setAttribute("aria-label", "Brush opacity");
		wrapper.appendChild(slider);
		var valueLabel = document.createElement("span");
		valueLabel.className = "brush-opacity-value";
		wrapper.appendChild(valueLabel);
		container.appendChild(wrapper);

		function alpha() {
			var color = paint.current_color;
			return color && typeof color.getAlpha === "function" ? Math.max(0.01, Math.min(1, color.getAlpha())) : 1;
		}

		function sync() {
			var percent = Math.max(1, Math.min(100, Math.round(alpha() * 100)));
			slider.value = String(percent);
			valueLabel.textContent = percent + "%";
		}

		function applyPercent(percent) {
			var a = Math.max(0.01, Math.min(1, Number(percent) / 100));
			try {
				var rgb = paint.current_color && typeof paint.current_color.toRgb === "function"
					? paint.current_color.toRgb()
					: { r: 0, g: 0, b: 0 };
				paint.setColor(tinycolor(rgb).setAlpha(a));
			} catch (err) {
				try { paint.setColor(tinycolor(paint.current_color.toHexString()).setAlpha(a)); } catch (e) {}
			}
			sync();
		}

		api.on(slider, "input", function () { applyPercent(slider.value); });

		api.wrapMethod(paint, "setColor", function (next, thisArg, args) {
			var result = next();
			sync();
			return result;
		});

		api.onUnload(function () {
			if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
		});
		sync();
	}
});
