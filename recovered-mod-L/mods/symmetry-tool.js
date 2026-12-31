AnonMods.registerMod({
	id: "symmetry-tool",
	name: "Symmetry Tool",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint || typeof paint.addUserDrawing !== "function") return;

		var settings = Object.assign({
			mode: "off",
			centerX: 0,
			centerY: 0,
			axisSet: false
		}, api.getSetting("symmetry", {}));
		var processed = new WeakSet();

		api.addStyle(
			".symmetry-tool-window .symmetry-buttons{display:flex;flex-wrap:wrap;gap:.4em;margin-top:.6em;}" +
			".symmetry-tool-window .symmetry-button{border:1px solid #b8c6d3;background:#fff;border-radius:.3em;padding:.4em .65em;cursor:pointer;}" +
			".symmetry-tool-window .symmetry-button.active{background:#456789;color:#fff;}" +
			".symmetry-tool-window .symmetry-info{font-size:.85em;color:#456789;margin-top:.5em;min-height:1.2em;}",
			"anonmod-symmetry-tool-style"
		);

		function viewCenter() {
			var view = paint.public;
			var canvas = paint.canvasArray && paint.canvasArray[0];
			return [
				Math.round(view.leftTopX + (canvas ? canvas.width : 800) / view.zoom / 2),
				Math.round(view.leftTopY + (canvas ? canvas.height : 600) / view.zoom / 2)
			];
		}

		function mirrorPoint(x, y, mirrorX, mirrorY) {
			return [
				mirrorX ? 2 * settings.centerX - x : x,
				mirrorY ? 2 * settings.centerY - y : y
			];
		}

		function cloneDrawing(drawing, mx, my) {
			var clone = Object.assign({}, drawing);
			if (drawing.type === "path" && Array.isArray(drawing.points)) {
				clone.points = drawing.points.map(function (point) {
					return [mx ? 2 * settings.centerX - point[0] : point[0], my ? 2 * settings.centerY - point[1] : point[1]];
				});
			} else if (drawing.type === "line") {
				var a = mirrorPoint(drawing.x, drawing.y, mx, my);
				var b = mirrorPoint(drawing.x1, drawing.y1, mx, my);
				clone.x = a[0]; clone.y = a[1]; clone.x1 = b[0]; clone.y1 = b[1];
			} else if (drawing.type === "text") {
				var p = mirrorPoint(drawing.x, drawing.y, mx, my);
				clone.x = p[0]; clone.y = p[1];
			} else if (drawing.type === "fill" && Array.isArray(drawing.rects)) {
				clone.rects = drawing.rects.map(function (rect) {
					var x = rect[0], y = rect[1], w = rect[2], h = rect[3];
					var nx = mx ? 2 * settings.centerX - (x + w) : x;
					var ny = my ? 2 * settings.centerY - (y + h) : y;
					return [Math.round(nx), Math.round(ny), w, h];
				});
			} else if (typeof drawing.x === "number" && typeof drawing.y === "number") {
				var q = mirrorPoint(drawing.x, drawing.y, mx, my);
				clone.x = q[0]; clone.y = q[1];
			}
			return clone;
		}

		function transforms() {
			if (!settings.axisSet) {
				var center = viewCenter();
				settings.centerX = center[0];
				settings.centerY = center[1];
				settings.axisSet = true;
				api.setSetting("symmetry", settings);
			}
			if (settings.mode === "horizontal") return [[false, true]];
			if (settings.mode === "vertical") return [[true, false]];
			if (settings.mode === "both") return [[true, false], [false, true], [true, true]];
			if (settings.mode === "quadrant") return [[true, false], [false, true], [true, true]];
			return [];
		}

		api.wrapMethod(paint, "addUserDrawing", function (next, thisArg, args) {
			var drawing = args[0];
			if (!drawing || drawing.type === "move" || drawing.type === "image" || processed.has(drawing) || settings.mode === "off") return next();
			processed.add(drawing);
			next();
			transforms().forEach(function (t) {
				var clone = cloneDrawing(drawing, t[0], t[1]);
				processed.add(clone);
				paint.addUserDrawing(clone);
			});
			return undefined;
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Symmetry Tool", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store symmetry-tool-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Symmetry Tool";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Mirrors new drawings around a saved world-space symmetry center.";
			content.appendChild(subtitle);

			var buttons = document.createElement("div");
			buttons.className = "symmetry-buttons";
			content.appendChild(buttons);
			var info = document.createElement("div");
			info.className = "symmetry-info";
			content.appendChild(info);

			var entries = [["off", "Off"], ["horizontal", "Horizontal mirror"], ["vertical", "Vertical mirror"], ["both", "Both axes"], ["quadrant", "Quadrant"]];
			function render() {
				while (buttons.firstChild) buttons.removeChild(buttons.firstChild);
				entries.forEach(function (entry) {
					var button = document.createElement("button");
					button.type = "button";
					button.className = "symmetry-button" + (settings.mode === entry[0] ? " active" : "");
					button.textContent = entry[1];
					button.addEventListener("click", function () {
						settings.mode = entry[0];
						if (settings.mode !== "off" && !settings.axisSet) {
							var c = viewCenter();
							settings.centerX = c[0]; settings.centerY = c[1]; settings.axisSet = true;
						}
						api.setSetting("symmetry", settings);
						render();
					});
					buttons.appendChild(button);
				});
				info.textContent = "Center: " + settings.centerX + ", " + settings.centerY;
			}

			var setCenter = document.createElement("button");
			setCenter.type = "button";
			setCenter.className = "plugin-small-button";
			setCenter.style.marginTop = "0.6em";
			setCenter.textContent = "Use current view center";
			setCenter.addEventListener("click", function () {
				var c = viewCenter();
				settings.centerX = c[0]; settings.centerY = c[1]; settings.axisSet = true;
				api.setSetting("symmetry", settings);
				render();
			});
			content.appendChild(setCenter);
			render();
		}

		api.addToolbarButton({
			id: "symmetry-tool-button",
			label: "Symmetry",
			title: "Symmetry Tool",
			onClick: openWindow
		});
	}
});
