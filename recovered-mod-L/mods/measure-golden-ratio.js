AnonMods.registerMod({
	id: "measure-golden-ratio",
	name: "Measure & Golden Ratio Guides",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;
		var container = paint.container;
		if (!container) return;

		api.addStyle(
			".anonmod-measure-canvas{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:13;}" +
			".measure-button.activated,.golden-button.activated{background:hsl(205,45%,32%) !important;color:#fff !important;}",
			"anonmod-measure-golden-style"
		);

		var canvas = document.createElement("canvas");
		canvas.className = "anonmod-measure-canvas";
		container.appendChild(canvas);
		var ctx = canvas.getContext("2d");
		var measuring = false;
		var startPoint = null;
		var currentPoint = null;
		var finalized = null;
		var golden = false;

		function resize() {
			canvas.width = container.clientWidth || 800;
			canvas.height = container.clientHeight || 600;
			draw();
		}

		function eventScreenPoint(event) {
			var rect = container.getBoundingClientRect();
			return { x: event.clientX - rect.left, y: event.clientY - rect.top };
		}

		function worldPoint(screenPoint) {
			return [
				paint.local.leftTopX + screenPoint.x / paint.local.zoom,
				paint.local.leftTopY + screenPoint.y / paint.local.zoom
			];
		}

		function drawLine(a, b, color, width, dash) {
			ctx.save();
			ctx.strokeStyle = color;
			ctx.lineWidth = width || 1.5;
			ctx.setLineDash(dash || []);
			ctx.beginPath();
			ctx.moveTo(a.x, a.y);
			ctx.lineTo(b.x, b.y);
			ctx.stroke();
			ctx.restore();
		}

		function drawMeasurement(a, b) {
			if (!a || !b) return;
			drawLine(a, b, "#ffd24a", 2, [6, 4]);
			[a, b].forEach(function (point) {
				ctx.save();
				ctx.fillStyle = "#ffd24a";
				ctx.strokeStyle = "#233445";
				ctx.lineWidth = 1.5;
				ctx.beginPath();
				ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
				ctx.fill();
				ctx.stroke();
				ctx.restore();
			});
			var wa = worldPoint(a), wb = worldPoint(b);
			var dx = wb[0] - wa[0], dy = wb[1] - wa[1];
			var dist = Math.sqrt(dx * dx + dy * dy);
			var angle = Math.atan2(dy, dx) * 180 / Math.PI;
			var label = Math.round(dist) + " px · " + angle.toFixed(1) + "°";
			var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
			ctx.save();
			ctx.font = "bold 13px sans-serif";
			var textWidth = ctx.measureText(label).width;
			ctx.fillStyle = "rgba(35,52,69,.9)";
			ctx.fillRect(mx + 8, my - 20, textWidth + 12, 22);
			ctx.fillStyle = "#fff";
			ctx.fillText(label, mx + 14, my - 4);
			ctx.restore();
		}

		function drawGolden() {
			var phi = 1.61803398875;
			var w = canvas.width, h = canvas.height;
			var rect = { x: 20, y: 20, w: w - 40, h: h - 40 };
			if (rect.w <= 0 || rect.h <= 0) return;
			ctx.save();
			ctx.strokeStyle = "rgba(255,210,74,.75)";
			ctx.lineWidth = 1.5;
			for (var i = 0; i < 7; i++) {
				ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
				if (rect.w / rect.h >= phi) {
					var cut = rect.w / phi;
					ctx.beginPath();
					ctx.moveTo(rect.x + cut, rect.y);
					ctx.lineTo(rect.x + cut, rect.y + rect.h);
					ctx.stroke();
					rect.w -= cut;
					rect.x += cut;
				} else {
					var cutH = rect.h / phi;
					ctx.beginPath();
					ctx.moveTo(rect.x, rect.y + cutH);
					ctx.lineTo(rect.x + rect.w, rect.y + cutH);
					ctx.stroke();
					rect.h -= cutH;
					rect.y += cutH;
				}
			}
			ctx.restore();
		}

		function draw() {
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			if (golden) drawGolden();
			if (startPoint && currentPoint) drawMeasurement(startPoint, currentPoint);
			else if (finalized) drawMeasurement(finalized[0], finalized[1]);
		}

		api.on(paint.effectsCanvas, "mousedown", function (event) {
			if (!measuring || event.button !== 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			var point = eventScreenPoint(event);
			if (!startPoint) {
				startPoint = point;
				currentPoint = point;
			} else {
				currentPoint = point;
				finalized = [startPoint, point];
				startPoint = null;
				currentPoint = null;
				measuring = false;
				var button = document.getElementById("measure-golden-measure-button");
				if (button) button.classList.remove("activated");
			}
			draw();
		}, true);
		api.on(paint.effectsCanvas, "mousemove", function (event) {
			if (!measuring || !startPoint) return;
			currentPoint = eventScreenPoint(event);
			draw();
		}, true);
		api.on(paint.effectsCanvas, "mouseleave", function () { if (measuring && startPoint) currentPoint = startPoint; draw(); });
		api.on(window, "resize", resize);

		var measureBtn = api.addToolbarButton({
			id: "measure-golden-measure-button",
			className: "measure-button",
			label: "Measure",
			title: "Click two points to measure distance in canvas pixels",
			onClick: function () {
				measuring = !measuring;
				startPoint = null;
				currentPoint = null;
				finalized = null;
				measureBtn.classList.toggle("activated", measuring);
				draw();
			}
		});
		var goldenBtn = api.addToolbarButton({
			id: "measure-golden-ratio-button",
			className: "golden-button",
			label: "Golden",
			title: "Toggle golden ratio guide overlay",
			onClick: function () {
				golden = !golden;
				goldenBtn.classList.toggle("activated", golden);
				draw();
			}
		});

		resize();
		api.onUnload(function () {
			if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
		});
	}
});
