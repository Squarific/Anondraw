AnonMods.registerMod({
	id: "laser-temp-pen",
	name: "Laser Temp Pen",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;
		var container = paint.container;
		if (!container) return;

		api.addStyle(
			".anonmod-laser-canvas{position:absolute;left:0;top:0;pointer-events:none;z-index:14;width:100%;height:100%;}" +
			".laser-pen-button.activated{background:hsl(4,70%,42%) !important;color:#fff !important;}",
			"anonmod-laser-temp-pen-style"
		);

		var canvas = document.createElement("canvas");
		canvas.className = "anonmod-laser-canvas";
		container.appendChild(canvas);
		var ctx = canvas.getContext("2d");

		var active = false;
		var drawing = false;
		var strokes = [];
		var lastPoint = null;
		var timer = null;

		function resize() {
			canvas.width = container.clientWidth || 800;
			canvas.height = container.clientHeight || 600;
		}

		function pointFromEvent(event) {
			var rect = container.getBoundingClientRect();
			return { x: event.clientX - rect.left, y: event.clientY - rect.top };
		}

		function render() {
			var now = Date.now();
			strokes = strokes.filter(function (stroke) { return stroke.expires > now; });
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			ctx.save();
			ctx.lineCap = "round";
			ctx.lineJoin = "round";
			ctx.shadowBlur = 8;
			ctx.shadowColor = "rgba(255,60,40,.8)";
			strokes.forEach(function (stroke) {
				var remaining = Math.max(0, Math.min(1, (stroke.expires - now) / 1400));
				ctx.strokeStyle = "rgba(255,70,50," + remaining + ")";
				ctx.lineWidth = Math.max(1, (stroke.width || 4) * remaining);
				ctx.beginPath();
				ctx.moveTo(stroke.x1, stroke.y1);
				ctx.lineTo(stroke.x2, stroke.y2);
				ctx.stroke();
			});
			ctx.restore();
			if (active && strokes.length === 0 && timer) {
				clearInterval(timer);
				timer = null;
			}
		}

		function startTimer() {
			if (timer) return;
			timer = setInterval(render, 40);
		}

		function onDown(event) {
			if (!active || event.button !== 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			drawing = true;
			lastPoint = pointFromEvent(event);
			startTimer();
		}

		function onMove(event) {
			if (!active || !drawing) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			var point = pointFromEvent(event);
			if (lastPoint) {
				strokes.push({
					x1: lastPoint.x,
					y1: lastPoint.y,
					x2: point.x,
					y2: point.y,
					width: Math.max(2, Number(paint.current_size) || 4),
					expires: Date.now() + 1400
				});
			}
			lastPoint = point;
			render();
		}

		function onUp(event) {
			if (!active) return;
			drawing = false;
			lastPoint = null;
			if (event) {
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		}

		var effectsCanvas = paint.effectsCanvas || paint.effectCanvas;
		if (effectsCanvas) {
			api.on(effectsCanvas, "mousedown", onDown, true);
			api.on(effectsCanvas, "mousemove", onMove, true);
			api.on(effectsCanvas, "mouseup", onUp, true);
			api.on(effectsCanvas, "mouseleave", onUp, true);
		}
		api.on(window, "resize", resize);

		var button = api.addToolbarButton({
			id: "laser-temp-pen-button",
			className: "laser-pen-button",
			label: "Laser",
			title: "Laser Temp Pen: draw temporary local-only glowing strokes",
			onClick: function () {
				active = !active;
				button.classList.toggle("activated", active);
				button.title = active ? "Laser pen active — draw temporary strokes; click to turn off" : "Laser Temp Pen: draw temporary local-only glowing strokes";
				if (!active) {
					drawing = false;
					lastPoint = null;
				}
			}
		});

		resize();
		render();

		api.onUnload(function () {
			if (timer) clearInterval(timer);
			if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
			if (button && button.parentNode) button.parentNode.removeChild(button);
		});
	}
});
