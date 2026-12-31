"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const paintPath = path.join(root, "src", "client", "vendor", "paintjs", "Paint.js");

function loadPaint(options) {
	options = options || {};
	const animationFrames = [];
	let path2dInstances = [];

	class FakePath2D {
		constructor() {
			this.rects = [];
			path2dInstances.push(this);
		}
		rect(x, y, width, height) {
			this.rects.push([x, y, width, height]);
		}
	}

	const sandbox = {
		console: console,
		window: { addEventListener: function () {} },
		document: {
			createElement: function () {
				return { getContext: function () { return {}; } };
			}
		},
		requestAnimationFrame: function (callback) {
			animationFrames.push(callback);
			return animationFrames.length;
		},
		cancelAnimationFrame: function () {},
		Path2D: options.disablePath2D ? undefined : FakePath2D,
		tinycolor: function (color) {
			if (color && typeof color.getAlpha === "function" && typeof color.toRgbString === "function") return color;
			return {
				type: undefined,
				getAlpha: function () {
					return color && typeof color.__alpha === "number" ? color.__alpha : 1;
				},
				toRgbString: function () {
					return color && color.__rgb ? color.__rgb : "rgb(255, 0, 0)";
				}
			};
		},
		EventDispatcher: { prototype: { apply: function () {} } },
		TiledCanvas: function () {}
	};

	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(paintPath, "utf8"), sandbox, { filename: paintPath });

	return {
		Paint: sandbox.Paint,
		animationFrames: animationFrames,
		getPath2dInstances: function () { return path2dInstances; },
		flushAnimationFrames: function () {
			while (animationFrames.length) animationFrames.shift()();
		}
	};
}

function makePathPaint(Paint) {
	const state0 = {
		id: 0,
		public: { leftTopX: 0, leftTopY: 0, zoom: 1, redrawOnce: function () {}, clearAll: function () {} },
		background: { redrawOnce: function () {} }
	};
	const state1 = {
		id: 1,
		public: { leftTopX: 0, leftTopY: 0, zoom: 1, redrawOnce: function () {}, clearAll: function () {} },
		background: { redrawOnce: function () {} }
	};
	const paint = Object.create(Paint.prototype);
	paint.layerOrder = [0, 1];
	paint.layerStates = { 0: state0, 1: state1 };
	paint.activeLayerId = 0;
	paint.hiddenLayers = {};
	paint.rotation = 0;
	paint.scale = [1, 1];
	paint.pathCanvas = { width: 100, height: 100 };
	paint.pathContext = {
		canvas: { width: 100, height: 100 },
		clearCalls: 0,
		clearRect: function () { this.clearCalls++; }
	};
	paint.paths = {};
	paint.localUserPaths = [];
	paint.resolveLayerId = function (id) { return id; };
	paint.isLayerVisible = function () { return true; };
	paint.getActiveLayerState = function () { return paint.layerStates[paint.activeLayerId]; };
	return paint;
}

test("incremental live path rendering redraws only appended segments", function () {
	const { Paint } = loadPaint();
	const paint = makePathPaint(Paint);
	const draws = [];
	paint.drawPath = function (path) {
		draws.push(path.points.map(function (point) { return point.slice(); }));
	};
	paint.paths.a = { layer: 0, size: 4, color: "#ff0000", points: [[0, 0], [1, 1]] };

	paint._redrawPaths();
	assert.deepEqual(draws, [[[0, 0], [1, 1]]]);
	assert.equal(paint.pathContext.clearCalls, 1);

	paint.paths.a.points.push([2, 2]);
	draws.length = 0;
	paint._redrawPaths();
	assert.deepEqual(draws, [[[1, 1], [2, 2]]]);
	assert.equal(paint.pathContext.clearCalls, 1, "incremental draw must not clear the path canvas");

	draws.length = 0;
	paint._redrawPaths();
	assert.equal(draws.length, 0, "unchanged paths should not redraw");

	// Changing the view must trigger a full redraw.
	paint.layerStates[0].public.leftTopX = 25;
	draws.length = 0;
	paint._redrawPaths();
	assert.deepEqual(draws, [[[0, 0], [1, 1], [2, 2]]]);
	assert.equal(paint.pathContext.clearCalls, 2);
});

test("incremental live path rendering falls back for translucent and non-last paths", function () {
	const { Paint } = loadPaint();
	const paint = makePathPaint(Paint);
	const draws = [];
	paint.drawPath = function (path) {
		draws.push(path.points.length);
	};
	paint.paths.a = {
		layer: 0,
		size: 4,
		color: { type: "solid", __alpha: 0.5, __rgb: "rgba(255, 0, 0, 0.5)" },
		points: [[0, 0], [1, 1]]
	};
	paint._redrawPaths();
	draws.length = 0;
	paint.paths.a.points.push([2, 2]);
	paint._redrawPaths();
	assert.deepEqual(draws, [3], "translucent paths should redraw the full stroke");
	assert.equal(paint.pathContext.clearCalls, 2);

	// If an earlier path grows while a later path exists, a full redraw preserves order.
	paint.paths.a.color = "#ff0000";
	paint.paths.b = { layer: 0, size: 2, color: "#00ff00", points: [[10, 10], [11, 11]] };
	paint._redrawPaths();
	draws.length = 0;
	paint.paths.a.points.push([3, 3]);
	paint._redrawPaths();
	assert.deepEqual(draws, [4, 2]);
	assert.equal(paint.pathContext.clearCalls, 4);
});

test("incremental live path rendering falls back for square caps, gradients and pressure", function () {
	const { Paint } = loadPaint();
	const paint = makePathPaint(Paint);
	const draws = [];
	paint.drawPath = function (path) {
		draws.push(path.points.length);
	};

	function assertNextAppendFallsBack(path, label) {
		paint.paths = { a: path };
		paint._pathRenderState = null;
		paint._redrawPaths();
		draws.length = 0;
		path.points.push([2, 2]);
		paint._redrawPaths();
		assert.deepEqual(draws, [path.points.length], label);
	}

	assertNextAppendFallsBack({
		layer: 0,
		size: 4,
		color: "#ff0000",
		captype: "square",
		points: [[0, 0], [1, 1]]
	}, "square caps should trigger a full redraw");

	assertNextAppendFallsBack({
		layer: 0,
		size: 4,
		color: { type: "gradient" },
		points: [[0, 0], [1, 1]]
	}, "gradients should trigger a full redraw");

	assertNextAppendFallsBack({
		layer: 0,
		size: 4,
		color: "#ff0000",
		points: [[0, 0, 1], [1, 1, 1]]
	}, "existing pressure points should trigger a full redraw");

	const pressurePaint = makePathPaint(Paint);
	const pressureDraws = [];
	pressurePaint.drawPath = function (path) {
		pressureDraws.push(path.points.length);
	};
	pressurePaint.paths.a = {
		layer: 0,
		size: 4,
		color: "#ff0000",
		points: [[0, 0], [1, 1]]
	};
	pressurePaint._redrawPaths();
	pressureDraws.length = 0;
	pressurePaint.paths.a.points.push([2, 2, 0.5]);
	pressurePaint._redrawPaths();
	assert.deepEqual(pressureDraws, [3], "new pressure points should trigger a full redraw");
});

test("per-layer indexes and finalizeAll limit work to touched layers", function () {
	const { Paint } = loadPaint();
	const paint = makePathPaint(Paint);
	const state2 = {
		id: 2,
		public: {
			leftTopX: 0, leftTopY: 0, zoom: 1,
			clears: 0, redraws: 0,
			clearAll: function () { this.clears++; },
			redrawOnce: function () { this.redraws++; }
		},
		background: { redrawOnce: function () {} }
	};
	paint.layerOrder = [0, 1, 2];
	paint.layerStates[2] = state2;
	paint.publicdrawings = [
		{ id: 1, layer: 0, type: "brush" },
		{ id: 2, layer: 1, type: "fill", behind: true },
		{ id: 3, layer: 0, type: "brush", backgroundOp: true },
		{ id: 4, layer: 0, type: "brush" }
	];
	paint.isBackgroundOperation = function (drawing) { return !!drawing.backgroundOp || !!drawing.behind; };
	paint.rebuildPublicDrawingIndexes();
	assert.equal(paint.publicDrawingsByLayer[0].length, 3);
	assert.equal(paint.publicDrawingsByLayer[1].length, 1);
	assert.equal(paint.publicDrawingsByLayer[2], undefined);
	assert.equal(paint.publicBackgroundOpsByLayer[0].length, 1);
	assert.equal(paint.publicBackgroundOpsByLayer[1].length, 1);

	const restored = [];
	const refreshed = [];
	const backgroundBatches = [];
	const erasedPreviewFilters = [];
	let indexedFilter = null;
	let backgroundFilter = null;
	paint.clearSelection = function () {};
	paint.restoreBaseSnapshots = function (state) { restored.push(state.id); };
	paint.refreshBaseSnapshots = function (state) { refreshed.push(state.id); };
	paint.drawDrawings = function (layer, list) { backgroundBatches.push(list.length); };
	paint.drawIndexedPublicDrawings = function (filter) { indexedFilter = filter; };
	paint.reapplyIndexedBackgroundDrawings = function (filter) { backgroundFilter = filter; };
	paint.reapplyActiveEraserPreviews = function (filter) { erasedPreviewFilters.push(filter); };

	// Finalize the first 3 drawings (layers 0 and 1); layer 2 stays untouched.
	paint.finalizeAll(1);
	assert.deepEqual(backgroundBatches, [3]);
	assert.deepEqual(restored, [0, 1]);
	assert.deepEqual(refreshed, [0, 1]);
	assert.equal(state2.public.clears, 0);
	assert.ok(indexedFilter && indexedFilter[0] && indexedFilter[1] && !indexedFilter[2]);
	assert.ok(backgroundFilter && backgroundFilter[0] && backgroundFilter[1] && !backgroundFilter[2]);
	assert.equal(erasedPreviewFilters.length, 1);
	assert.equal(paint.publicdrawings.length, 1);
	assert.equal(paint.publicdrawings[0].id, 4);
	assert.equal(paint.publicDrawingsByLayer[0].length, 1);
	assert.equal(paint.publicDrawingsByLayer[0][0].id, 4);
	assert.equal(paint.publicDrawingsByLayer[1], undefined);
	assert.equal(paint.publicBackgroundOpsByLayer[0], undefined);
	assert.equal(paint.publicBackgroundOpsByLayer[1], undefined);
});

test("redrawPublicDrawings scopes clear and redraw to the requested layer", function () {
	const { Paint } = loadPaint();
	const paint = makePathPaint(Paint);
	let clears = [0, 0];
	paint.layerStates[0].public.clearAll = function () { clears[0]++; };
	paint.layerStates[1].public.clearAll = function () { clears[1]++; };
	const restored = [];
	paint.restoreBaseSnapshots = function (state) { restored.push(state.id); };
	let drawFilter;
	paint.drawIndexedPublicDrawings = function (filter) { drawFilter = filter; };
	let bgFilter;
	paint.reapplyIndexedBackgroundDrawings = function (filter) { bgFilter = filter; };
	paint.reapplyActiveEraserPreviews = function () {};
	paint.redrawFrames = function () {};

	paint.redrawPublicDrawings(1);
	assert.deepEqual(clears, [0, 1]);
	assert.deepEqual(restored, [1]);
	assert.equal(drawFilter, 1);
	assert.equal(bgFilter, 1);
});

test("scheduleRedrawPublicDrawings coalesces repeated layer redraw requests per frame", function () {
	const { Paint, animationFrames } = loadPaint();
	const paint = makePathPaint(Paint);
	const calls = [];
	paint.redrawPublicDrawings = function (filter) { calls.push(filter); };
	paint.scheduleRedrawPublicDrawings(0);
	paint.scheduleRedrawPublicDrawings(0);
	paint.scheduleRedrawPublicDrawings(1);
	assert.equal(animationFrames.length, 1);
	animationFrames.shift()();
	assert.deepEqual(calls.map(String).sort(), ["0", "1"]);
	assert.equal(paint._publicRedrawFrame, null);
});

test("fill drawing batches rectangles into a single Path2D fill", function () {
	const { Paint, getPath2dInstances } = loadPaint();
	const paint = Object.create(Paint.prototype);
	paint.FIX_CANVAS_PIXEL_SIZE = 0;
	let fillCalls = 0;
	let fillRectCalls = 0;
	let filledPath = null;
	const context = {
		fillStyle: "",
		save: function () {},
		restore: function () {},
		beginPath: function () {},
		rect: function () {},
		clip: function () {},
		fill: function (path) { fillCalls++; filledPath = path; },
		fillRect: function () { fillRectCalls++; }
	};
	const drawing = {
		type: "fill",
		color: { toRgbString: function () { return "rgb(1, 2, 3)"; } },
		rects: [[0, 0, 10, 10], [10, 0, 5, 5], [0, 10, 2, 2]]
	};
	Paint.prototype.drawFunctions.fill.call(paint, context, drawing, null);
	assert.equal(fillCalls, 1);
	assert.equal(fillRectCalls, 0);
	assert.equal(filledPath, getPath2dInstances()[0]);
	assert.deepEqual(filledPath.rects, drawing.rects);
});

test("fill drawing falls back to fillRect when Path2D is unavailable", function () {
	const { Paint } = loadPaint({ disablePath2D: true });
	const paint = Object.create(Paint.prototype);
	paint.FIX_CANVAS_PIXEL_SIZE = 0;
	let fillRectCalls = 0;
	let fillCalls = 0;
	const context = {
		fillStyle: "",
		save: function () {},
		restore: function () {},
		beginPath: function () {},
		rect: function () {},
		clip: function () {},
		fill: function () { fillCalls++; },
		fillRect: function () { fillRectCalls++; }
	};
	const drawing = {
		type: "fill",
		color: { toRgbString: function () { return "rgb(1, 2, 3)"; } },
		rects: [[0, 0, 10, 10], [10, 0, 5, 5]]
	};
	Paint.prototype.drawFunctions.fill.call(paint, context, drawing, null);
	assert.equal(fillCalls, 0);
	assert.equal(fillRectCalls, 2);
});
