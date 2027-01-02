"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const paintPath = path.join(root, "src", "client", "vendor", "paintjs", "Paint.js");
const tiledCanvasPath = path.join(root, "src", "server", "imageServer", "scripts", "TiledCanvas.js");
const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");
const CustomBrush = require(path.join(root, "src", "common", "CustomBrush.js"));

// A simple plus-shaped tip: 9 filled cells.
function rowsToPattern(rows) {
	var out = "";
	for (var r = 0; r < 7; r++) {
		var value = 0;
		for (var c = 0; c < 7; c++) {
			value <<= 1;
			if (rows[r].charAt(c) === "1") value |= 1;
		}
		out += (value < 16 ? "0" : "") + value.toString(16);
	}
	return out;
}
const PLUS = rowsToPattern([
	"0000000",
	"0001000",
	"0001000",
	"1111111",
	"0001000",
	"0001000",
	"0000000"
]);

function makeColor(value) {
	return {
		toRgbString: function () { return value || "#ff0000"; },
		toHex8: function () { return "ffff0000"; }
	};
}

function createContext() {
	const calls = [];
	const reference = {
		type: undefined,
		getAlpha: function () { return 1; },
		toRgbString: function () { return this.__color || "rgb(255, 0, 0)"; },
		setAlpha: function () { return reference; }
	};
	reference.__color = "rgb(255, 0, 0)";
	const context = {
		calls: calls,
		fillStyle: "",
		strokeStyle: "",
		lineWidth: 1,
		lineJoin: "",
		lineCap: "",
		globalCompositeOperation: "source-over",
		save: function () { calls.push(["save"]); },
		restore: function () { calls.push(["restore"]); },
		beginPath: function () { calls.push(["beginPath"]); },
		closePath: function () { calls.push(["closePath"]); },
		moveTo: function (x, y) { calls.push(["moveTo", x, y]); },
		lineTo: function (x, y) { calls.push(["lineTo", x, y]); },
		arc: function () { calls.push(["arc"]); },
		fill: function () { calls.push(["fill", this.fillStyle]); },
		stroke: function () { calls.push(["stroke", this.strokeStyle, this.lineWidth]); },
		fillRect: function (x, y, width, height) { calls.push(["fillRect", x, y, width, height, this.fillStyle, this.globalCompositeOperation]); },
		clearRect: function () { calls.push(["clearRect"]); }
	};
	return context;
}

function loadPaint() {
	const sandbox = {
		console: console,
		window: { addEventListener: function () {} },
		document: { createElement: function () { return { getContext: function () { return createContext(); } }; } },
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
		isNaN: isNaN,
		parseInt: parseInt
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(paintPath, "utf8"), sandbox, { filename: paintPath });
	return { Paint: sandbox.Paint };
}

function loadImageTiledCanvas() {
	const sandbox = {
		console: console,
		module: { exports: {} },
		exports: {},
		require: function (id) {
			if (id === "tinycolor2") return function (value) { return makeColor(typeof value === "string" ? value : "#000000"); };
			if (id === "../../../common/CanvasChunkBounds.js") return require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
			if (id === "../../../common/CustomBrush.js") return CustomBrush;
			if (id === "canvas") return {
				createCanvas: function () { return { getContext: function () { return {}; } }; },
				loadImage: function () { return Promise.resolve({}); }
			};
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
	vm.runInContext(fs.readFileSync(tiledCanvasPath, "utf8"), sandbox, { filename: tiledCanvasPath });
	return sandbox.module.exports;
}

function createStorage(initial) {
	const data = Object.assign({}, initial || {});
	return {
		getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
		setItem: function (key, value) { data[key] = String(value); },
		removeItem: function (key) { delete data[key]; },
		_data: data
	};
}

function loadDrawTogether(storage) {
	const localStorage = storage || createStorage();
	const sandbox = {
		console: console,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		document: { addEventListener: function () {} },
		localStorage: localStorage,
		sessionStorage: createStorage(),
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
		isFinite: isFinite,
		parseInt: parseInt,
		String: String
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	return { DrawTogether: sandbox.DrawTogether, localStorage: localStorage, sandbox: sandbox };
}

test("custom brush patterns validate, decode and generate deterministic dabs", function () {
	assert.equal(CustomBrush.normalizePattern(PLUS), PLUS);
	assert.equal(CustomBrush.normalizePattern(PLUS.toUpperCase()), PLUS);
	assert.equal(CustomBrush.normalizePattern("00000000000000"), null);
	assert.equal(CustomBrush.normalizePattern("not-a-brush"), null);
	assert.equal(CustomBrush.normalizePattern(null), null);

	const cells = CustomBrush.decodePattern(PLUS);
	assert.equal(cells.length, 11);
	assert.deepEqual(cells[0], [3, 1]);

	const dabs = CustomBrush.getDabs([
		{ x: 0, y: 0, width: 10 },
		{ x: 25, y: 0, width: 10 }
	]);
	assert.ok(dabs.length >= 5);
	assert.deepEqual(dabs[0], { x: 0, y: 0, width: 10 });
	const last = dabs[dabs.length - 1];
	assert.equal(last.x, 25);
	assert.equal(last.y, 0);

	const capped = CustomBrush.getDabs([
		{ x: 0, y: 0, width: 1 },
		{ x: 1000000000, y: 0, width: 1 }
	]);
	assert.equal(capped.length, CustomBrush.MAX_DABS);
});

test("Paint custom brush paths attach the pattern, render tip cells and disable incremental redraws", function () {
	const { Paint } = loadPaint();
	const paint = Object.create(Paint.prototype);
	paint.customBrush = null;
	paint.current_color = makeColor("#ff0000");
	paint.current_size = 7;
	paint.activeLayerId = 0;
	paint.symmetryMode = "off";
	paint.localUserPaths = [];
	paint.events = [];
	paint.isActiveLayerVisible = function () { return true; };
	paint.getSelectionClip = function () { return null; };
	paint.dispatchEvent = function (event) { paint.events.push(event); };
	paint.resolveLayerId = function (id) { return id === undefined ? 0 : id; };

	assert.equal(paint.setCustomBrush(PLUS), PLUS);
	assert.equal(paint.customBrush, PLUS);
	paint.addUserPath("round", false);
	assert.equal(paint.localUserPaths.length, 1);
	assert.equal(paint.localUserPaths[0].brush, PLUS);
	assert.equal(paint.canAppendPathIncrementally(paint.localUserPaths[0]), false);

	const path = { type: "path", color: makeColor("#ff0000"), size: 7, points: [[10, 10]], brush: PLUS };
	const ctx = createContext();
	assert.equal(paint.drawCustomBrushPath(ctx, path, function (point) { return point; }, 1), true);
	const rects = ctx.calls.filter(function (call) { return call[0] === "fillRect"; });
	assert.equal(rects.length, 11);
	const cellSize = rects[0][3];
	assert.equal(cellSize, 1);
	assert.equal(rects[0][5], "#ff0000");

	const renderPoints = [
		{ x: 0, y: 0, width: 10 },
		{ x: 25, y: 0, width: 10 }
	];
	const paintDabs = paint.getCustomBrushDabs(renderPoints);
	const sharedDabs = CustomBrush.getDabs(renderPoints);
	assert.deepEqual(JSON.parse(JSON.stringify(paintDabs)), JSON.parse(JSON.stringify(sharedDabs)));

	const stylePath = { layer: 0, size: 7, captype: "round", erase: false, color: makeColor("#ff0000"), brush: PLUS };
	assert.ok(paint.getPathRenderStyleKey(stylePath).endsWith(PLUS));

	paint.setCustomBrush(null);
	paint.addUserPath("round", false);
	assert.equal(paint.localUserPaths[1].brush, undefined);
});

test("image-server TiledCanvas renders custom brush paths with matching dab count and eraser support", function () {
	const TiledCanvas = loadImageTiledCanvas();
	const ctx = createContext();
	let drawnRegion = null;
	let callbacks = 0;
	const tiledCanvas = {
		drawingRegion: function (minX, minY, maxX, maxY, border) { drawnRegion = [minX, minY, maxX, maxY, border]; },
		executeNoRedraw: function (callback) { callback(); }
	};
	const path = {
		type: "path",
		color: makeColor("#00ff00"),
		size: 7,
		points: [[10, 10], [24, 10]],
		brush: PLUS
	};
	TiledCanvas.prototype.drawFunctions.path.call(tiledCanvas, ctx, path, tiledCanvas, function () { callbacks++; });
	assert.equal(callbacks, 1);
	assert.deepEqual(drawnRegion, [10, 10, 24, 10, 7]);
	const rects = ctx.calls.filter(function (call) { return call[0] === "fillRect"; });
	const dabs = CustomBrush.getDabs([
		{ x: 10, y: 10, width: 7 },
		{ x: 24, y: 10, width: 7 }
	]);
	assert.equal(rects.length, dabs.length * 11);
	assert.equal(rects[0][5], "#00ff00");

	const eraseCtx = createContext();
	TiledCanvas.prototype.drawFunctions.path.call(tiledCanvas, eraseCtx, Object.assign({}, path, { erase: true }), tiledCanvas, function () {});
	const eraseRect = eraseCtx.calls.filter(function (call) { return call[0] === "fillRect"; })[0];
	assert.equal(eraseRect[6], "destination-out");
});

test("DrawTogether stores, applies and deletes custom brushes with Premium gating", function () {
	const { DrawTogether, localStorage } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.memberlevel = 0;
	let paintBrush = "unset";
	dt.paint = {
		controls: { byName: {} },
		setCustomBrush: function (pattern) { paintBrush = pattern; }
	};
	let premiumPrompts = [];
	dt.requirePremium = function (feature) {
		premiumPrompts.push(feature);
		return false;
	};

	assert.equal(dt.getCustomBrushPresets().length >= 4, true);
	for (const preset of dt.getCustomBrushPresets()) {
		assert.ok(CustomBrush.normalizePattern(preset.pattern), preset.name + " preset must be valid");
	}

	assert.equal(dt.applyCustomBrush(PLUS, "Plus"), false);
	assert.deepEqual(premiumPrompts, ["Custom brushes"]);
	assert.equal(paintBrush, "unset");

	dt.memberlevel = 1;
	const saved = dt.saveCustomBrush("Plus", PLUS);
	assert.equal(saved.error, null);
	assert.equal(saved.brush.name, "Plus");
	assert.equal(saved.brush.pattern, PLUS);
	assert.equal(JSON.parse(localStorage.getItem(dt.CUSTOM_BRUSH_STORAGE_KEY)).length, 1);
	assert.ok(dt.saveCustomBrush("", PLUS).error);
	assert.ok(dt.saveCustomBrush("Bad", "00000000000000").error);

	assert.equal(dt.applyCustomBrush(PLUS, "Plus"), true);
	assert.equal(paintBrush, PLUS);
	assert.deepEqual(JSON.parse(localStorage.getItem(dt.CUSTOM_BRUSH_ACTIVE_STORAGE_KEY)), { pattern: PLUS, name: "Plus" });
	assert.equal(dt.updateCustomBrushesControl(), undefined);

	const updated = dt.saveCustomBrush("Plus 2", PLUS, saved.brush.id);
	assert.equal(updated.error, null);
	assert.equal(dt.loadCustomBrushes().length, 1);
	assert.equal(dt.customBrushes[0].name, "Plus 2");

	assert.equal(dt.deleteCustomBrush(saved.brush.id), true);
	assert.equal(dt.loadCustomBrushes().length, 0);
	assert.equal(paintBrush, null);
	assert.equal(localStorage.getItem(dt.CUSTOM_BRUSH_ACTIVE_STORAGE_KEY), null);

	dt.memberlevel = 1;
	assert.equal(dt.applyCustomBrush("d7d7d7d7d7d7d7", "Stored"), true);
	const restored = Object.create(DrawTogether.prototype);
	restored.memberlevel = 1;
	restored.paint = { controls: { byName: {} }, setCustomBrush: function (pattern) { paintBrush = pattern; } };
	restored.setupCustomBrushState();
	assert.equal(restored.activeCustomBrush.pattern, "d7d7d7d7d7d7d7");
	assert.equal(paintBrush, "d7d7d7d7d7d7d7");
	restored.clearActiveCustomBrush();
	assert.equal(paintBrush, null);
});
