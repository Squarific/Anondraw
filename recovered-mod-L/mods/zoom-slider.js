AnonMods.registerMod({
	id: "zoom-slider",
	name: "Zoom Slider",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;
		var container = document.querySelector(".drawtogether-control-container");
		if (!container) return;

		api.addStyle(
			".zoom-slider-mod{display:inline-flex;align-items:center;gap:.25em;height:2.3rem;padding:0 .35em;vertical-align:top;box-sizing:border-box;color:#fff;font-size:.72em;}" +
			".zoom-slider-mod input[type=range]{width:82px;cursor:pointer;accent-color:#fff;}" +
			".zoom-slider-mod .zoom-slider-value{min-width:2.8em;text-align:right;font-variant-numeric:tabular-nums;}" +
			".zoom-slider-mod button{border:0;background:transparent;color:#fff;cursor:pointer;font:inherit;padding:0 .15em;}",
			"anonmod-zoom-slider-style"
		);

		var wrapper = document.createElement("div");
		wrapper.className = "zoom-slider-mod";
		wrapper.title = "Canvas zoom";
		var minus = document.createElement("button");
		minus.type = "button";
		minus.textContent = "−";
		minus.title = "Zoom out";
		wrapper.appendChild(minus);
		var slider = document.createElement("input");
		slider.type = "range";
		slider.min = "10";
		slider.max = "500";
		slider.step = "5";
		slider.value = String(Math.round((paint.public && paint.public.zoom ? paint.public.zoom : 1) * 100));
		slider.setAttribute("aria-label", "Canvas zoom");
		wrapper.appendChild(slider);
		var plus = document.createElement("button");
		plus.type = "button";
		plus.textContent = "+";
		plus.title = "Zoom in";
		wrapper.appendChild(plus);
		var label = document.createElement("span");
		label.className = "zoom-slider-value";
		label.textContent = slider.value + "%";
		wrapper.appendChild(label);
		container.appendChild(wrapper);

		var syncing = false;
		function sync() {
			if (syncing) return;
			var zoom = paint.public && paint.public.zoom ? paint.public.zoom : 1;
			var percent = Math.max(10, Math.min(500, Math.round(zoom * 100)));
			slider.value = String(percent);
			label.textContent = percent + "%";
		}

		function setZoom(percent) {
			var value = Math.max(10, Math.min(500, Number(percent))) / 100;
			syncing = true;
			try {
				if (typeof paint.zoomAbsolute === "function") paint.zoomAbsolute(value);
			} finally {
				syncing = false;
			}
			sync();
		}

		api.on(slider, "input", function () { setZoom(slider.value); });
		api.on(minus, "click", function () { setZoom(Number(slider.value) - 10); });
		api.on(plus, "click", function () { setZoom(Number(slider.value) + 10); });

		api.wrapMethod(paint, "zoomAbsolute", function (next, thisArg, args) {
			var result = next();
			sync();
			return result;
		});
		api.wrapMethod(paint, "zoom", function (next, thisArg, args) {
			var result = next();
			sync();
			return result;
		});
		api.wrapMethod(paint, "wheel", function (next, thisArg, args) {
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
