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

function plain(value) {
	return JSON.parse(JSON.stringify(value));
}

function makeColor(value) {
	return {
		toRgbString: function () { return value || "#ff0000"; },
		toHex8: function () { return "ffff0000"; }
	};
}

function createContext() {
	const calls = [];
	const context = {
		calls: calls,
		fillStyle: "",
		strokeStyle: "",
		lineWidth: 1,
		lineJoin: "",
		lineCap: "",
		save: function () { calls.push(["save"]); },
		restore: function () { calls.push(["restore"]); },
		beginPath: function () { calls.push(["beginPath"]); },
		closePath: function () { calls.push(["closePath"]); },
		rect: function (x, y, width, height) { calls.push(["rect", x, y, width, height]); },
		ellipse: function (x, y, rx, ry, rotation, start, end) { calls.push(["ellipse", x, y, rx, ry, rotation, start, end]); },
		arc: function (x, y, radius, start, end) { calls.push(["arc", x, y, radius, start, end]); },
		moveTo: function (x, y) { calls.push(["moveTo", x, y]); },
		lineTo: function (x, y) { calls.push(["lineTo", x, y]); },
		scale: function (x, y) { calls.push(["scale", x, y]); },
		translate: function (x, y) { calls.push(["translate", x, y]); },
		clearRect: function (x, y, width, height) { calls.push(["clearRect", x, y, width, height]); },
		clip: function () { calls.push(["clip"]); },
		fill: function () { calls.push(["fill", this.fillStyle]); },
		stroke: function () { calls.push(["stroke", this.strokeStyle, this.lineWidth]); }
	};
	return context;
}

function loadPaint() {
	const document = {
		body: {},
		createElement: function () { return { getContext: function () { return createContext(); } }; }
	};
	const sandbox = {
		console: console,
		window: { addEventListener: function () {} },
		document: document,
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
	return { Paint: sandbox.Paint, document: document };
}

function createShapePaint(Paint) {
	const paint = Object.create(Paint.prototype);
	paint.current_tool = "shape";
	paint.shapeKind = "rectangle";
	paint.shapeMode = "both";
	paint.shapeState = null;
	paint.shapePoints = null;
	paint.current_size = 4;
	paint.current_color = makeColor("#ff0000");
	paint.captype = "round";
	paint.layerOrder = [0];
	paint.activeLayerId = 0;
	paint.layerStates = {
		0: {
			id: 0,
			local: { leftTopX: 0, leftTopY: 0, zoom: 1 },
			public: { leftTopX: 0, leftTopY: 0, zoom: 1 },
			background: { leftTopX: 0, leftTopY: 0, zoom: 1 }
		}
	};
	paint.keyMap = [];
	paint.boundsList = [];
	paint.effectsCanvas = { width: 800, height: 600 };
	paint.effectsCanvasCtx = createContext();
	paint.added = [];
	paint.events = [];
	paint.addUserDrawing = function (drawing) { paint.added.push(drawing); };
	paint.dispatchEvent = function (event) { paint.events.push(event); };
	paint.isActiveLayerVisible = function () { return true; };
	paint.getCoords = function (event) { return [event.x || 0, event.y || 0]; };
	paint.scaledCoords = function (coords) { return coords; };
	return paint;
}

function shapeEvent(type, x, y, extra) {
	var event = {
		type: type,
		x: x,
		y: y,
		preventDefault: function () { this.defaultPrevented = true; }
	};
	if (type === "mousedown") event.button = 0;
	return Object.assign(event, extra || {});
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

test("Paint shape controls expose type and fill/stroke options", function () {
	const { Paint } = loadPaint();
	const paint = Object.create(Paint.prototype);
	paint.settings = { brushSizeInput: "slider" };
	paint.shapeKind = "rectangle";
	paint.shapeMode = "both";
	paint.textRotation = 0;
	paint.textFontFamily = "sans-serif";
	paint.textBold = false;
	paint.textItalic = false;
	const controls = Paint.prototype.createControlArray.call(paint);
	const shapeButton = controls.find(function (control) { return control.name === "shape"; });
	const kindControl = controls.find(function (control) { return control.name === "shape-kind"; });
	const modeControl = controls.find(function (control) { return control.name === "shape-mode"; });
	assert.ok(shapeButton);
	assert.equal(shapeButton.value, "shape");
	assert.equal(kindControl.tool, "shape");
	assert.deepEqual(plain(kindControl.options.map(function (option) { return option.value; })), ["rectangle", "ellipse", "polygon"]);
	assert.equal(modeControl.tool, "shape");
	assert.deepEqual(plain(modeControl.options.map(function (option) { return option.value; })), ["both", "fill", "stroke"]);
});

test("Paint shape drawing renders rectangle, ellipse and polygon with fill/stroke and bounds", function () {
	const { Paint } = loadPaint();
	const paint = Object.create(Paint.prototype);
	paint.applyWorldClip = function () { return true; };

	let ctx = createContext();
	const regions = [];
	const tiledCanvas = {
		drawingRegion: function (minX, minY, maxX, maxY, border) { regions.push([minX, minY, maxX, maxY, border]); },
		executeNoRedraw: function () {}
	};
	Paint.prototype.drawFunctions.shape.call(paint, ctx, {
		type: "shape",
		shape: "rectangle",
		mode: "both",
		points: [[10, 20], [110, 70]],
		size: 4,
		color: makeColor("#ff0000")
	}, tiledCanvas);
	assert.ok(ctx.calls.some(function (call) { return call[0] === "rect" && call[1] === 10 && call[2] === 20 && call[3] === 100 && call[4] === 50; }));
	assert.equal(ctx.calls.filter(function (call) { return call[0] === "fill"; }).length, 1);
	assert.equal(ctx.calls.filter(function (call) { return call[0] === "stroke"; }).length, 1);
	assert.deepEqual(regions, [[8, 18, 112, 72, 0]]);

	ctx = createContext();
	regions.length = 0;
	Paint.prototype.drawFunctions.shape.call(paint, ctx, {
		type: "shape",
		shape: "ellipse",
		mode: "stroke",
		points: [[0, 0], [100, 60]],
		size: 5,
		color: makeColor("#00ff00")
	}, tiledCanvas);
	assert.ok(ctx.calls.some(function (call) { return call[0] === "ellipse" && call[1] === 50 && call[2] === 30 && call[3] === 50 && call[4] === 30; }));
	assert.equal(ctx.calls.filter(function (call) { return call[0] === "fill"; }).length, 0);
	assert.equal(ctx.calls.filter(function (call) { return call[0] === "stroke"; }).length, 1);
	assert.deepEqual(regions, [[-2.5, -2.5, 102.5, 62.5, 0]]);

	ctx = createContext();
	regions.length = 0;
	Paint.prototype.drawFunctions.shape.call(paint, ctx, {
		type: "shape",
		shape: "polygon",
		mode: "fill",
		points: [[0, 0], [50, 0], [25, 40]],
		size: 2,
		color: makeColor("#0000ff")
	}, tiledCanvas);
	assert.ok(ctx.calls.some(function (call) { return call[0] === "moveTo" && call[1] === 0 && call[2] === 0; }));
	assert.ok(ctx.calls.some(function (call) { return call[0] === "closePath"; }));
	assert.equal(ctx.calls.filter(function (call) { return call[0] === "fill"; }).length, 1);
	assert.equal(ctx.calls.filter(function (call) { return call[0] === "stroke"; }).length, 0);
	assert.deepEqual(regions, [[0, 0, 50, 40, 0]]);
});

test("Paint shape tool commits constrained drags and polygons while handling cancel/size limits", function () {
	const { Paint } = loadPaint();
	const paint = createShapePaint(Paint);
	const tools = Paint.prototype.tools;

	Paint.prototype.tools.shape(paint, shapeEvent("mousedown", 10, 20));
	Paint.prototype.tools.shape(paint, shapeEvent("mousemove", 110, 70, { shiftKey: true }));
	Paint.prototype.tools.shape(paint, shapeEvent("mouseup", 110, 70, { shiftKey: true }));
	assert.equal(paint.added.length, 1);
	assert.equal(paint.added[0].type, "shape");
	assert.equal(paint.added[0].shape, "rectangle");
	assert.equal(paint.added[0].mode, "both");
	assert.deepEqual(plain(paint.added[0].points), [[10, 20], [110, 120]]);

	paint.shapeKind = "ellipse";
	paint.shapeMode = "stroke";
	Paint.prototype.tools.shape(paint, shapeEvent("touchstart", 0, 0));
	Paint.prototype.tools.shape(paint, shapeEvent("touchmove", 80, 40));
	Paint.prototype.tools.shape(paint, shapeEvent("touchend", 80, 40));
	assert.equal(paint.added.length, 2);
	assert.equal(paint.added[1].shape, "ellipse");
	assert.equal(paint.added[1].mode, "stroke");
	assert.deepEqual(plain(paint.added[1].points), [[0, 0], [80, 40]]);

	paint.shapeKind = "polygon";
	paint.shapeMode = "fill";
	Paint.prototype.tools.shape(paint, shapeEvent("mousedown", 0, 0));
	Paint.prototype.tools.shape(paint, shapeEvent("mousedown", 50, 0));
	Paint.prototype.tools.shape(paint, shapeEvent("mousedown", 50, 50));
	Paint.prototype.tools.shape(paint, shapeEvent("mousedown", 0, 0));
	assert.equal(paint.added.length, 3);
	assert.equal(paint.added[2].shape, "polygon");
	assert.deepEqual(plain(paint.added[2].points), [[0, 0], [50, 0], [50, 50]]);

	paint.shapeKind = "rectangle";
	paint.shapeMode = "both";
	Paint.prototype.tools.shape(paint, shapeEvent("mousedown", 0, 0));
	Paint.prototype.tools.shape(paint, shapeEvent("mousemove", 3000, 2000));
	Paint.prototype.tools.shape(paint, shapeEvent("mouseup", 3000, 2000));
	assert.equal(paint.added.length, 3);
	assert.ok(paint.events.some(function (event) { return event.type === "shapeerror"; }));
});

test("Paint shape keyboard controls finish, undo last point and cancel polygons", function () {
	const { Paint, document } = loadPaint();
	const paint = createShapePaint(Paint);
	let finished = 0, removed = 0, cancelled = 0;
	paint.shapeKind = "polygon";
	paint.shapeState = null;
	paint.shapePoints = [[0, 0], [50, 0], [50, 50]];
	paint.finishShapeTool = function () { finished++; };
	paint.removeLastShapePoint = function () { removed++; };
	paint.cancelShapeTool = function () { cancelled++; };
	paint.brushing = false;
	paint.shortcutsDisabled = false;
	Paint.prototype.keydown.call(paint, { keyCode: 13, target: document.body, preventDefault: function () {} });
	Paint.prototype.keydown.call(paint, { keyCode: 8, target: document.body, preventDefault: function () {} });
	Paint.prototype.keydown.call(paint, { keyCode: 27, target: document.body, preventDefault: function () {} });
	assert.equal(finished, 1);
	assert.equal(removed, 1);
	assert.equal(cancelled, 1);
});

test("image-server TiledCanvas renders shape drawings and ignores invalid shapes", function () {
	const TiledCanvas = loadImageTiledCanvas();
	const ctx = createContext();
	let drawnRegion = null;
	const tiledCanvas = {
		context: ctx,
		drawingRegion: function (minX, minY, maxX, maxY, border) { drawnRegion = [minX, minY, maxX, maxY, border]; },
		executeNoRedraw: function (callback) { callback(); }
	};
	let callbacks = 0;
	TiledCanvas.prototype.drawFunctions.shape.call(tiledCanvas, ctx, {
		type: "shape",
		shape: "polygon",
		mode: "both",
		points: [[0, 0], [200, 0], [100, 100]],
		size: 6,
		color: makeColor("#ff0000")
	}, tiledCanvas, function () { callbacks++; });
	assert.equal(callbacks, 1);
	assert.deepEqual(drawnRegion, [-3, -3, 203, 103, 0]);
	assert.equal(ctx.calls.filter(function (call) { return call[0] === "fill"; }).length, 1);
	assert.equal(ctx.calls.filter(function (call) { return call[0] === "stroke"; }).length, 1);

	callbacks = 0;
	drawnRegion = null;
	TiledCanvas.prototype.drawFunctions.shape.call(tiledCanvas, createContext(), {
		type: "shape",
		shape: "rectangle",
		mode: "fill",
		points: [[0, 0]],
		size: 2,
		color: makeColor("#ff0000")
	}, tiledCanvas, function () { callbacks++; });
	assert.equal(callbacks, 1);
	assert.equal(drawnRegion, null);
});

test("client shape ink usage, centers and toolbar ordering include the shape tool and options", function () {
	const DrawTogether = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.utils = { distance: function (x1, y1, x2, y2) { return Math.sqrt((x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2)); } };
	assert.equal(dt.shapeInkUsage({
		type: "shape", shape: "rectangle", mode: "fill", points: [[0, 0], [10, 10]], size: 2
	}), 100);
	assert.equal(dt.shapeInkUsage({
		type: "shape", shape: "rectangle", mode: "stroke", points: [[0, 0], [10, 10]], size: 2
	}), 4);
	assert.equal(dt.shapeInkUsage({
		type: "shape", shape: "polygon", mode: "fill", points: [[0, 0], [10, 0], [0, 10]], size: 2
	}), 50);
	assert.equal(dt.inkUsageFromDrawing({
		type: "shape", shape: "rectangle", mode: "both", points: [[0, 0], [10, 10]], size: 2
	}), 104);
	assert.deepEqual(plain(dt.getDrawingCenter({
		type: "shape", shape: "rectangle", points: [[0, 0], [20, 40]]
	})), [10, 20]);
	assert.ok(DrawTogether.prototype.paintToolbarOrder.indexOf("shape") !== -1);
	assert.ok(DrawTogether.prototype.paintToolbarOrder.indexOf("shape-kind") !== -1);
	assert.ok(DrawTogether.prototype.paintToolbarOrder.indexOf("shape-mode") !== -1);
	assert.ok(DrawTogether.prototype.paintToolRailOrder.indexOf("shape") !== -1);
	assert.match(DrawTogether.prototype.paintToolDescriptions.shape, /rectangle/i);
});
