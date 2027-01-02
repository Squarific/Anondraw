"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const paintPath = path.join(root, "src", "client", "vendor", "paintjs", "Paint.js");
const imageTiledCanvasPath = path.join(root, "src", "server", "imageServer", "scripts", "TiledCanvas.js");
const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");

function plain(value) { return JSON.parse(JSON.stringify(value)); }

function makeColor(value) {
	const color = {
		_value: value || "#ff0000",
		toRgbString: function () { return color._value; },
		toHex8: function () { return "ffff0000"; },
		setAlpha: function (alpha) {
			if (alpha <= 0) return makeColor("rgba(0,0,0,0)");
			return makeColor(color._value);
		}
	};
	return color;
}

function createPaintContext() {
	const calls = [];
	return {
		calls: calls,
		fillStyle: "",
		strokeStyle: "",
		lineWidth: 1,
		save: function () { calls.push(["save"]); },
		restore: function () { calls.push(["restore"]); },
		clip: function () { calls.push(["clip"]); },
		rect: function () { calls.push(["rect"]); },
		fillRect: function (x, y, width, height) { calls.push(["fillRect", x, y, width, height]); },
		createLinearGradient: function (x1, y1, x2, y2) {
			calls.push(["linear", x1, y1, x2, y2]);
			return { stops: [], addColorStop: function (offset, color) { this.stops.push([offset, color]); } };
		},
		createRadialGradient: function (x1, y1, r1, x2, y2, r2) {
			calls.push(["radial", x1, y1, r1, x2, y2, r2]);
			return { stops: [], addColorStop: function (offset, color) { this.stops.push([offset, color]); } };
		},
		clearRect: function () { calls.push(["clearRect"]); },
		beginPath: function () {},
		arc: function () {},
		fill: function () {},
		stroke: function () {},
		scale: function () {},
		translate: function () {},
		moveTo: function () {},
		lineTo: function () {},
		closePath: function () {}
	};
}

function loadPaint() {
	const sandbox = {
		console: console,
		window: { addEventListener: function () {} },
		document: { body: {}, createElement: function () { return { getContext: function () { return createPaintContext(); } }; } },
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		Path2D: function () {},
		tinycolor: function (value) { return makeColor(typeof value === "string" ? value : "#000000"); },
		EventDispatcher: { prototype: { apply: function () {} } },
		TiledCanvas: function () {},
		Math: Math,
		Date: Date,
		Number: Number,
		Array: Array,
		Object: Object,
		JSON: JSON,
		isFinite: isFinite,
		isNaN: isNaN
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(paintPath, "utf8"), sandbox, { filename: paintPath });
	return sandbox.Paint;
}

function loadImageTiledCanvas() {
	const sandbox = {
		console: console,
		module: { exports: {} },
		exports: {},
		require: function (id) {
			if (id === "tinycolor2") return function (value) { return makeColor(typeof value === "string" ? value : "#000000"); };
			if (id === "../../../common/CanvasChunkBounds.js") return require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
			if (id === "../../../common/CustomBrush.js" || id === "../../common/CustomBrush.js") return require(path.join(root, "src", "common", "CustomBrush.js"));
			if (id === "canvas") return {
				createCanvas: function () { return { getContext: function () { return {}; } }; },
				loadImage: function () { return Promise.resolve({}); }
			};
			if (id === "../../../common/CanvasChunkBounds.js" || id === "../../common/CanvasChunkBounds.js") return require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
			throw new Error("Unexpected require " + id);
		},
		Math: Math,
		Date: Date,
		Number: Number,
		String: String,
		Array: Array,
		Object: Object,
		JSON: JSON,
		Buffer: Buffer,
		isFinite: isFinite,
		parseInt: parseInt,
		parseFloat: parseFloat,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: setInterval,
		clearInterval: clearInterval
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(imageTiledCanvasPath, "utf8"), sandbox, { filename: imageTiledCanvasPath });
	return sandbox.module.exports;
}

function loadDrawTogether() {
	const sandbox = {
		console: console,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		document: { addEventListener: function () {} },
		localStorage: { getItem: function () { return null; }, setItem: function () {} },
		sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: setInterval,
		clearInterval: clearInterval,
		Math: Math,
		Date: Date,
		Number: Number,
		Array: Array,
		Object: Object,
		JSON: JSON,
		isFinite: isFinite
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	return sandbox.DrawTogether;
}

function createFillPaint(Paint) {
	const paint = Object.create(Paint.prototype);
	paint.FILL_MAX_PIXELS = 100;
	paint.FILL_MAX_RECTS = 1000;
	paint.fillTolerance = 0;
	paint.fillContiguous = true;
	return paint;
}

test("fill options support tolerance and non-contiguous matching within limits", function () {
	const Paint = loadPaint();
	const paint = createFillPaint(Paint);
	const base = 0x806040ff;
	const near = 0x806050ff;
	const far = 0xff0000ff;
	const rows = [
		[base, base, far, base, base],
		[base, base, far, far, base],
		[near, far, far, base, base]
	];
	paint.createLayerFillReader = function () {
		return function (x, y) {
			if (y < 0 || y >= rows.length || x < 0 || x >= rows[0].length) return 0;
			return rows[y][x];
		};
	};
	let exact = paint.computeFill({}, 0, 0, null, { tolerance: 0, contiguous: true });
	assert.equal(exact.pixelCount, 4);
	assert.equal(exact.truncated, false);

	let fuzzy = paint.computeFill({}, 0, 0, null, { tolerance: 10, contiguous: true });
	assert.equal(fuzzy.pixelCount, 5, "tolerance includes the connected nearby color");

	let nonContiguous = paint.computeFill({}, 0, 0, null, { tolerance: 0, contiguous: false });
	assert.equal(nonContiguous.pixelCount, 9, "non-contiguous fills match disconnected regions");
	assert.equal(nonContiguous.truncated, true, "unclipped non-contiguous scans mark truncation");

	const clipped = paint.computeFill({}, 0, 0, { x: 0, y: 0, width: 2, height: 2 }, { tolerance: 0, contiguous: false });
	assert.equal(clipped.pixelCount, 4);
	assert.equal(clipped.truncated, false);

	paint.FILL_MAX_PIXELS = 3;
	const clippedAgain = paint.computeFill({}, 0, 0, { x: 0, y: 0, width: 5, height: 3 }, { tolerance: 0, contiguous: false });
	assert.equal(clippedAgain.pixelCount, 3);
	assert.equal(clippedAgain.truncated, true);
});

test("Paint gradient controls and rendering support radial/linear stops and selection bounds", function () {
	const Paint = loadPaint();
	const paint = Object.create(Paint.prototype);
	paint.settings = { brushSizeInput: "slider" };
	paint.shapeKind = "rectangle";
	paint.shapeMode = "both";
	paint.gradientKind = "linear";
	paint.gradientStyle = "fade-out";
	paint.fillTolerance = 10;
	paint.fillContiguous = true;
	paint.textRotation = 0;
	paint.textFontFamily = "sans-serif";
	paint.textBold = false;
	paint.textItalic = false;
	const controls = Paint.prototype.createControlArray.call(paint);
	const names = controls.map(function (control) { return control.name; });
	for (const name of ["gradient", "gradient-kind", "gradient-style", "fill-tolerance", "fill-contiguous"]) {
		assert.ok(names.indexOf(name) !== -1, name + " control");
	}
	const tolerance = controls.find(function (c) { return c.name === "fill-tolerance"; });
	assert.equal(tolerance.tool, "fill");
	assert.equal(tolerance.max, 100);
	const kind = controls.find(function (c) { return c.name === "gradient-kind"; });
	assert.deepEqual(plain(kind.options.map(function (o) { return o.value; })), ["linear", "radial"]);

	let ctx = createPaintContext();
	const regions = [];
	const tiledCanvas = {
		drawingRegion: function (minX, minY, maxX, maxY, border) { regions.push([minX, minY, maxX, maxY, border]); },
		executeNoRedraw: function () {}
	};
	paint.applyWorldClip = function () { return true; };
	Paint.prototype.drawFunctions.gradient.call(paint, ctx, {
		type: "gradient",
		gradient: "linear",
		x1: 10, y1: 20, x2: 110, y2: 20,
		bounds: { x: 0, y: 0, width: 200, height: 100 },
		stops: [[0, "#ff0000"], [1, "rgba(0,0,0,0)"]]
	}, tiledCanvas);
	assert.ok(ctx.calls.some(function (call) { return call[0] === "linear" && call[1] === 10 && call[2] === 20 && call[3] === 110 && call[4] === 20; }));
	assert.ok(ctx.calls.some(function (call) { return call[0] === "fillRect" && call[1] === 0 && call[2] === 0 && call[3] === 200 && call[4] === 100; }));
	assert.deepEqual(regions, [[0, 0, 200, 100, 0]]);

	ctx = createPaintContext();
	Paint.prototype.drawFunctions.gradient.call(paint, ctx, {
		type: "gradient",
		gradient: "radial",
		x1: 50, y1: 50, x2: 80, y2: 50,
		bounds: { x: 0, y: 0, width: 100, height: 100 },
		stops: [[0, "#00ff00"], [1, "#0000ff"]]
	}, null);
	assert.ok(ctx.calls.some(function (call) { return call[0] === "radial" && call[1] === 50 && call[2] === 50 && call[6] === 30; }));
});

test("gradient/fill settings normalize and sync controls", function () {
	const Paint = loadPaint();
	const paint = Object.create(Paint.prototype);
	paint.FILL_TOLERANCE_MAX = 100;
	paint.settings = {};
	paint.controls = { byName: {
		"gradient-kind": { input: { value: "" } },
		"gradient-style": { input: { value: "" } },
		"fill-tolerance": { input: { value: "" } },
		"fill-contiguous": { input: { value: "" } }
	} };
	paint.cancelGradientTool = function () {};
	paint.dispatchEvent = function () {};
	paint.effectsCanvas = { width: 800, height: 600 };
	paint.layerStates = { 0: { id: 0, local: { leftTopX: 0, leftTopY: 0, zoom: 1 } } };
	paint.layerOrder = [0];
	paint.activeLayerId = 0;
	paint.MAX_GRADIENT_PIXELS = 4000000;
	paint.MAX_GRADIENT_STOPS = 8;
	paint.current_color = makeColor("rgba(255,0,0,1)");
	assert.equal(paint.setGradientKind("radial"), "radial");
	assert.equal(paint.setGradientStyle("fade-in"), "fade-in");
	assert.equal(paint.setFillTolerance(150), 100);
	assert.equal(paint.setFillContiguous("all"), false);
	assert.equal(paint.normalizeFillTolerance("bad"), 0);
	assert.equal(paint.normalizeGradientKind("bad"), "linear");
	assert.equal(paint.normalizeGradientStyle("bad"), "fade-out");
	assert.equal(paint.getFillToleranceValue(0), 0);
	assert.equal(paint.getFillToleranceValue(100), 255);
	assert.deepEqual(plain(paint.getGradientStops()), [[0, "rgba(0,0,0,0)"], [1, "rgba(255,0,0,1)"]]);
});

test("gradient tool commits viewport or selection-clipped drawings", function () {
	const Paint = loadPaint();
	const paint = Object.create(Paint.prototype);
	paint.current_tool = "gradient";
	paint.current_size = 0;
	paint.current_color = makeColor("#ff0000");
	paint.gradientKind = "linear";
	paint.gradientStyle = "fade-out";
	paint.MAX_GRADIENT_PIXELS = 4000000;
	paint.MAX_GRADIENT_STOPS = 8;
	paint.PATH_PRECISION = 1000;
	paint.layerOrder = [0];
	paint.activeLayerId = 0;
	paint.layerStates = { 0: { id: 0, local: { leftTopX: 0, leftTopY: 0, zoom: 1 }, public: { leftTopX: 0, leftTopY: 0, zoom: 1 }, background: { leftTopX: 0, leftTopY: 0, zoom: 1 } } };
	paint.effectsCanvas = { width: 200, height: 100 };
	paint.effectsCanvasCtx = createPaintContext();
	paint.selection = null;
	paint.added = [];
	paint.events = [];
	paint.addUserDrawing = function (drawing) { paint.added.push(drawing); };
	paint.dispatchEvent = function (event) { paint.events.push(event); };
	paint.isActiveLayerVisible = function () { return true; };
	paint.getCoords = function (event) { return [event.x || 0, event.y || 0]; };
	paint.scaledCoords = function (coords) { return coords; };
	const event = function (type, x, y) { return { type: type, x: x, y: y, button: 0 }; };
	Paint.prototype.tools.gradient(paint, event("mousedown", 10, 20));
	Paint.prototype.tools.gradient(paint, event("mousemove", 100, 20));
	Paint.prototype.tools.gradient(paint, event("mouseup", 100, 20));
	assert.equal(paint.added.length, 1);
	assert.equal(paint.added[0].type, "gradient");
	assert.equal(paint.added[0].gradient, "linear");
	assert.deepEqual(plain(paint.added[0].bounds), { x: 0, y: 0, width: 200, height: 100 });
	assert.deepEqual(plain(paint.added[0].stops), [[0, "#ff0000"], [1, "rgba(0,0,0,0)"]]);

	paint.getSelectionClip = function () { return { x: 5, y: 6, width: 30, height: 40 }; };
	Paint.prototype.tools.gradient(paint, event("mousedown", 10, 20));
	Paint.prototype.tools.gradient(paint, event("mouseup", 40, 20));
	assert.equal(paint.added.length, 2);
	assert.deepEqual(plain(paint.added[1].clip), { x: 5, y: 6, width: 30, height: 40 });
	assert.deepEqual(plain(paint.added[1].bounds), { x: 5, y: 6, width: 30, height: 40 });
});

test("image-server TiledCanvas renders linear/radial gradients and validates stops", function () {
	const TiledCanvas = loadImageTiledCanvas();
	const ctx = createPaintContext();
	let region = null;
	const tiledCanvas = {
		drawingRegion: function (minX, minY, maxX, maxY, border) { region = [minX, minY, maxX, maxY, border]; },
		executeNoRedraw: function (callback) { callback(); }
	};
	let callbacks = 0;
	TiledCanvas.prototype.drawFunctions.gradient.call(tiledCanvas, ctx, {
		type: "gradient",
		gradient: "linear",
		x1: 0, y1: 0, x2: 100, y2: 0,
		bounds: { x: 0, y: 0, width: 100, height: 100 },
		stops: [[0, "#ff0000"], [1, "rgba(0,0,0,0)"]]
	}, tiledCanvas, function () { callbacks++; });
	assert.equal(callbacks, 1);
	assert.deepEqual(region, [0, 0, 100, 100, 0]);
	assert.ok(ctx.calls.some(function (call) { return call[0] === "linear"; }));

	callbacks = 0;
	region = null;
	TiledCanvas.prototype.drawFunctions.gradient.call(tiledCanvas, createPaintContext(), {
		type: "gradient",
		gradient: "radial",
		x1: 0, y1: 0, x2: 0, y2: 0,
		bounds: { x: 0, y: 0, width: 100, height: 100 },
		stops: [[0, "#ff0000"]]
	}, tiledCanvas, function () { callbacks++; });
	assert.equal(callbacks, 1);
	assert.equal(region, null);
});

test("client gradient ink usage and toolbar ordering are wired", function () {
	const DrawTogether = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	assert.equal(dt.inkUsageFromDrawing({
		type: "gradient",
		bounds: { x: 0, y: 0, width: 100, height: 50 }
	}), 200);
	assert.ok(DrawTogether.prototype.paintToolbarOrder.indexOf("gradient") !== -1);
	assert.ok(DrawTogether.prototype.paintToolbarOrder.indexOf("gradient-kind") !== -1);
	assert.ok(DrawTogether.prototype.paintToolbarOrder.indexOf("fill-tolerance") !== -1);
	assert.ok(DrawTogether.prototype.paintToolRailOrder.indexOf("gradient") !== -1);
	assert.match(DrawTogether.prototype.paintToolDescriptions.gradient, /linear or radial/i);
});
