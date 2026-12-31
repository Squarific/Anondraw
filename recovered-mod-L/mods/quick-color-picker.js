AnonMods.registerMod({
	id: "quick-color-picker",
	name: "Quick Color Picker",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		api.addStyle(
			".quick-color-window .quick-color-layout{display:flex;gap:.8em;align-items:flex-start;flex-wrap:wrap;}" +
			".quick-color-window canvas{border:1px solid #9fb1c2;border-radius:.25em;cursor:crosshair;touch-action:none;max-width:100%;}" +
			".quick-color-window .quick-color-preview{width:4.2em;height:4.2em;border-radius:.3em;border:2px solid #2c4257;box-shadow:inset 0 0 0 2px #fff;}" +
			".quick-color-window .quick-color-info{font-size:.86em;color:#526272;margin-top:.35em;line-height:1.35;}" +
			".quick-color-window .quick-color-caption{font-size:.82em;color:#637486;margin-top:.4em;}",
			"anonmod-quick-color-style"
		);

		var existingWindow = null;

		function hslToCss(h, s, l, a) {
			return "hsla(" + Math.round(h) + "," + Math.round(s) + "%," + Math.round(l) + "%," + a + ")";
		}

		function drawPalette(canvas) {
			var width = canvas.width;
			var height = canvas.height;
			var ctx = canvas.getContext("2d");
			var image = ctx.createImageData(width, height);
			var data = image.data;
			for (var y = 0; y < height; y++) {
				var lightness = 100 - (y / Math.max(1, height - 1)) * 100;
				for (var x = 0; x < width; x++) {
					var hue = (x / Math.max(1, width - 1)) * 360;
					var color = hslToRgb(hue, 100, lightness);
					var offset = (y * width + x) * 4;
					data[offset] = color[0];
					data[offset + 1] = color[1];
					data[offset + 2] = color[2];
					data[offset + 3] = 255;
				}
			}
			ctx.putImageData(image, 0, 0);
		}

		function hslToRgb(h, s, l) {
			h = ((h % 360) + 360) % 360;
			s /= 100;
			l /= 100;
			var c = (1 - Math.abs(2 * l - 1)) * s;
			var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
			var m = l - c / 2;
			var r = 0, g = 0, b = 0;
			if (h < 60) { r = c; g = x; }
			else if (h < 120) { r = x; g = c; }
			else if (h < 180) { g = c; b = x; }
			else if (h < 240) { g = x; b = c; }
			else if (h < 300) { r = x; b = c; }
			else { r = c; b = x; }
			return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
		}

		function pickColor(canvas, event) {
			var rect = canvas.getBoundingClientRect();
			var x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
			var y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
			var hue = x * 360;
			var lightness = 100 - y * 100;
			var alpha = paint.current_color && typeof paint.current_color.getAlpha === "function" ? paint.current_color.getAlpha() : 1;
			var css = hslToCss(hue, 100, lightness, alpha);
			paint.setColor(tinycolor(css));
			return css;
		}

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Quick Color", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store quick-color-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Quick Color Picker";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Click or drag on the palette to set the active brush color. Alpha is preserved.";
			content.appendChild(subtitle);

			var layout = document.createElement("div");
			layout.className = "quick-color-layout";
			content.appendChild(layout);

			var canvas = document.createElement("canvas");
			canvas.width = 240;
			canvas.height = 130;
			layout.appendChild(canvas);
			drawPalette(canvas);

			var side = document.createElement("div");
			var preview = document.createElement("div");
			preview.className = "quick-color-preview";
			side.appendChild(preview);
			var info = document.createElement("div");
			info.className = "quick-color-info";
			side.appendChild(info);
			layout.appendChild(side);

			var caption = document.createElement("div");
			caption.className = "quick-color-caption";
			caption.textContent = "Horizontal: hue · Vertical: lightness";
			content.appendChild(caption);

			function refresh() {
				var color = paint.current_color;
				var css = color && typeof color.toRgbString === "function" ? color.toRgbString() : "transparent";
				preview.style.backgroundColor = css;
				info.textContent = (color && typeof color.toHexString === "function" ? color.toHexString() : css) +
					" · alpha " + (color && typeof color.getAlpha === "function" ? Number(color.getAlpha()).toFixed(2) : "1.00");
			}
			refresh();

			var dragging = false;
			canvas.addEventListener("pointerdown", function (event) {
				dragging = true;
				try { canvas.setPointerCapture(event.pointerId); } catch (err) {}
				pickColor(canvas, event);
				refresh();
			});
			canvas.addEventListener("pointermove", function (event) {
				if (!dragging) return;
				pickColor(canvas, event);
				refresh();
			});
			canvas.addEventListener("pointerup", function () { dragging = false; refresh(); });
			canvas.addEventListener("pointercancel", function () { dragging = false; });
		}

		api.addToolbarButton({
			id: "quick-color-picker-button",
			label: "Quick Color",
			title: "Quick Hue / Lightness Color Picker",
			onClick: openWindow
		});
	}
});
