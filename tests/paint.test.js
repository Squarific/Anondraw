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
			var result = {
				type: undefined,
				getAlpha: function () {
					return color && typeof color.__alpha === "number" ? color.__alpha : 1;
				},
				toRgbString: function () {
					return color && color.__rgb ? color.__rgb : "rgb(255, 0, 0)";
				},
				setAlpha: function (alpha) {
					var copy = Object.assign({}, result);
					copy.getAlpha = function () { return alpha; };
					return copy;
				}
			};
			return result;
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

test("blend strokes snapshot visible layers once and sample dabs from the snapshot", function () {
	const { Paint } = loadPaint();
	const paint = Object.create(Paint.prototype);
	const draws = [];
	let clearRectArgs = null;
	let transformArgs = null;
	let imageReads = 0;
	const snapshotData = new Uint8ClampedArray([
		255, 0, 0, 255,
		0, 0, 255, 128
	]);
	const snapshotCtx = {
		globalAlpha: 1,
		globalCompositeOperation: "source-over",
		setTransform: function () { transformArgs = Array.from(arguments); },
		clearRect: function () { clearRectArgs = Array.from(arguments); },
		drawImage: function (canvas, x, y) { draws.push(canvas.id); },
		getImageData: function (x, y, width, height) {
			imageReads++;
			assert.equal(width, 2);
			assert.equal(height, 1);
			return { data: snapshotData };
		}
	};
	paint.effectsCanvas = { width: 2, height: 1 };
	paint.blendSnapshotCanvas = { width: 1, height: 1 };
	paint.blendSnapshotCtx = snapshotCtx;
	paint.layerOrder = [0, 1, 2];
	paint.hiddenLayers = { 1: true };
	paint.layerStates = {
		0: {
			background: { canvas: { id: "bg0" } },
			public: { canvas: { id: "pub0" } },
			local: { canvas: { id: "loc0" } }
		},
		1: {
			background: { canvas: { id: "bg1" } },
			public: { canvas: { id: "pub1" } },
			local: { canvas: { id: "loc1" } }
		},
		2: {
			background: { canvas: { id: "bg2" } },
			public: { canvas: { id: "pub2" } },
			local: { canvas: { id: "loc2" } }
		}
	};

	const snapshot = paint.captureBlendSnapshot();
	assert.equal(paint.blendSnapshotCanvas.width, 0, "offscreen snapshot canvas is released after readback");
	assert.equal(paint.blendSnapshotCanvas.height, 0, "offscreen snapshot canvas is released after readback");
	assert.deepEqual(transformArgs, [1, 0, 0, 1, 0, 0]);
	assert.deepEqual(clearRectArgs, [0, 0, 2, 1]);
	assert.deepEqual(draws, ["bg0", "pub0", "loc0", "bg2", "pub2", "loc2"]);
	assert.equal(imageReads, 1);
	assert.equal(snapshot.width, 2);
	assert.equal(snapshot.height, 1);
	assert.equal(snapshot.data, snapshotData);

	const drawsPreview = [];
	paint.effectsCanvasCtx = { save: function () {}, restore: function () {} };
	Object.defineProperty(paint, "local", { value: { leftTopX: 0, leftTopY: 0, zoom: 1 } });
	paint.getSelectionClip = function () { return null; };
	paint.drawBlendDab = function (context, x, y, radius, color, alpha) {
		drawsPreview.push([x, y, radius, color, alpha]);
	};
	paint.getColorAt = function () {
		throw new Error("blend should not read per-dab pixels from the GPU");
	};

	const state = { dabs: [], colorSnapshot: snapshot, lastColor: null, lastAlpha: null };
	paint.addBlendDab(state, [0.4, 0.2], [0.4, 0.2], 10);
	paint.addBlendDab(state, [1, 0], [2, 0], 10);
	paint.addBlendDab(state, [5, 5], [6, 6], 10);
	paint.addBlendDab(state, [1, 0], [2, 0], 10);

	assert.equal(state.dabs.length, 4);
	assert.deepEqual(Array.from(state.dabs[0]), [0.4, 0.2, 10, "#ff0000", 1]);
	assert.deepEqual(Array.from(state.dabs[1]), [2, 0, 10, "#0000ff", 128 / 255]);
	assert.deepEqual(Array.from(state.dabs[2]), [6, 6, 10, "#0000ff", 128 / 255]);
	assert.deepEqual(drawsPreview[0], [0.4, 0.2, 10, "#ff0000", 1]);
});

test("blend falls back to the current color when the first sample is transparent", function () {
	const { Paint } = loadPaint();
	const paint = Object.create(Paint.prototype);
	paint.effectsCanvasCtx = { save: function () {}, restore: function () {} };
	Object.defineProperty(paint, "local", { value: { leftTopX: 10, leftTopY: 20, zoom: 2 } });
	paint.getSelectionClip = function () { return null; };
	paint.drawBlendDab = function () {};
	paint.current_color = {
		toHexString: function () { return "#00ff00"; },
		getAlpha: function () { return 0.75; }
	};
	paint.getColorAt = function () {
		throw new Error("blend should use the snapshot");
	};
	const state = {
		dabs: [],
		colorSnapshot: { width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 0, 0]) },
		lastColor: null,
		lastAlpha: null
	};

	paint.addBlendDab(state, [0, 0], [2, 4], 5);
	assert.deepEqual(state.dabs.map(function (dab) { return Array.from(dab); }), [[11, 22, 5, "#00ff00", 0.75]]);
});

test("blend tool snapshots on mousedown and releases the snapshot on stroke end", function () {
	const { Paint } = loadPaint();
	const paint = Object.create(Paint.prototype);
	const added = [];
	const snapshot = { width: 2, height: 1, data: new Uint8ClampedArray(8) };
	let snapshots = 0;
	paint.current_size = 20;
	paint.current_color = {
		toHexString: function () { return "#112233"; },
		getAlpha: function () { return 1; }
	};
	paint.effectsCanvas = { width: 2, height: 1, style: {} };
	paint.effectsCanvasCtx = { save: function () {}, restore: function () {}, clearRect: function () {} };
	Object.defineProperty(paint, "local", { value: { leftTopX: 0, leftTopY: 0, zoom: 1 } });
	paint.getCoords = function () { return [10, 10]; };
	paint.scaledCoords = function () { return [10, 10]; };
	paint.getSelectionClip = function () { return null; };
	paint.drawBlendDab = function () {};
	paint.captureBlendSnapshot = function () {
		snapshots++;
		return snapshot;
	};
	paint.addUserDrawing = function (drawing) { added.push(drawing); };

	Paint.prototype.tools.blend(paint, { type: "mousedown", button: 0 });
	assert.equal(snapshots, 1);
	assert.equal(paint.blendState.colorSnapshot, snapshot);
	assert.equal(paint.blendState.dabs.length, 1);

	const state = paint.blendState;
	Paint.prototype.tools.blend(paint, { type: "mouseup" });
	assert.equal(state.colorSnapshot, null);
	assert.equal(paint.blendState, undefined);
	assert.equal(snapshots, 1);
	assert.equal(added.length, 1);
	assert.equal(added[0].type, "blend");
	assert.equal(added[0].dabs.length, 1);
});

test("drawBlendDab parses stored hex colors without tinycolor", function () {
	const { Paint } = loadPaint();
	const paints = [];
	const context = {
		fillStyle: "",
		beginPath: function () {},
		arc: function () {},
		fill: function () { paints.push(this.fillStyle); }
	};
	const paint = Object.create(Paint.prototype);
	Paint.prototype.drawBlendDab.call(paint, context, 5, 6, 10, "#336699", 0.5);
	assert.deepEqual(paints, [
		"rgba(51,102,153,0.06)",
		"rgba(51,102,153,0.11)",
		"rgba(51,102,153,0.18)"
	]);
});
test("fill reader caches chunk row bands instead of reading one row at a time", function () {
	const { Paint } = loadPaint();
	const chunkSize = 64;
	const reads = [];
	function makeChunk(name, base) {
		return {
			getImageData: function (x, y, width, height) {
				reads.push([name, x, y, width, height]);
				const data = new Uint8ClampedArray(width * height * 4);
				for (let row = 0; row < height; row++) {
					for (let col = 0; col < width; col++) {
						const offset = (row * width + col) * 4;
						data[offset] = base + (y + row) % 10;
						data[offset + 1] = col % 50;
						data[offset + 2] = 7;
						data[offset + 3] = 255;
					}
				}
				return { data: data, width: width, height: height };
			}
		};
	}
	const backgroundChunk = makeChunk("bg", 100);
	const state = {
		background: {
			settings: { chunkSize: chunkSize },
			chunks: { 0: { 0: backgroundChunk } }
		},
		public: { chunks: {} }
	};
	const getPixel = Paint.prototype.createLayerFillReader.call(Paint.prototype, state);
	for (let y = 0; y < 32; y += 7) {
		for (let x = 0; x < 64; x += 13) {
			const expected = ((((100 + (y % 10)) & 255) << 24) | ((x % 50) << 16) | (7 << 8) | 255) >>> 0;
			assert.equal(getPixel(x, y), expected, "pixel " + x + "," + y);
		}
	}
	assert.equal(reads.length, 1, "one read for the first 32-row band");
	assert.deepEqual(reads[0], ["bg", 0, 0, 64, 32]);

	assert.equal(getPixel(0, 32), ((((100 + (32 % 10)) & 255) << 24) | (7 << 8) | 255) >>> 0);
	assert.equal(reads.length, 2, "one read for the second band");
	assert.deepEqual(reads[1], ["bg", 0, 32, 64, 32]);

	getPixel(50, 20);
	getPixel(50, 60);
	assert.equal(reads.length, 2, "cached bands are reused");
	assert.equal(getPixel(0, 64), 0, "missing chunks read as transparent");
	assert.equal(reads.length, 2);
});

test("picker snapshots visible layers once and samples from the snapshot while dragging", function () {
	const { Paint } = loadPaint();
	const paint = Object.create(Paint.prototype);
	const snapshot = {
		width: 2,
		height: 1,
		data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 128])
	};
	let snapshots = 0;
	let directPicks = 0;
	let x = 0;
	const picked = [];
	paint.effectsCanvas = { style: {} };
	paint.current_color = { getAlpha: function () { return 0.8; } };
	paint.getCoords = function () { return [x, 0]; };
	paint.captureColorSnapshot = function () {
		snapshots++;
		return snapshot;
	};
	paint.getColorAt = function () {
		directPicks++;
		return {
			alpha: 1,
			setAlpha: function (alpha) { this.alpha = alpha; return this; },
			getAlpha: function () { return this.alpha; }
		};
	};
	paint.setColor = function (color) { picked.push(color); };
	paint.change_size = function () {};

	Paint.prototype.tools.picker(paint, { type: "mousedown" });
	assert.equal(snapshots, 0, "a single pick should not snapshot the whole viewport");
	assert.equal(directPicks, 1);
	assert.equal(paint.picking, true);
	assert.equal(paint.pickingSnapshot, null);
	assert.equal(picked.length, 1);
	assert.equal(picked[0].getAlpha(), 0.8);

	x = 1;
	Paint.prototype.tools.picker(paint, { type: "mousemove" });
	assert.equal(snapshots, 1, "first drag move captures the viewport once");
	assert.equal(directPicks, 1, "drag moves must not read pixels back from the GPU");
	assert.equal(paint.pickingSnapshot, snapshot);
	assert.equal(picked.length, 2);
	assert.equal(picked[1].getAlpha(), 0.8);

	x = 0;
	Paint.prototype.tools.picker(paint, { type: "mousemove" });
	assert.equal(snapshots, 1, "later moves reuse the snapshot");
	assert.equal(directPicks, 1);
	assert.equal(picked.length, 3);
	assert.equal(picked[2].getAlpha(), 0.8);

	Paint.prototype.tools.picker(paint, { type: "mouseup" });
	assert.equal(paint.picking, undefined);
	assert.equal(paint.pickingSnapshot, null);
	assert.equal(picked.length, 3);

	Paint.prototype.tools.picker(paint, { type: "mousedown" });
	x = 1;
	Paint.prototype.tools.picker(paint, "remove");
	assert.equal(paint.picking, undefined);
	assert.equal(paint.pickingSnapshot, null);
});

test("right-click color picking uses the provided snapshot", function () {
	const { Paint } = loadPaint();
	const paint = Object.create(Paint.prototype);
	const snapshot = {
		width: 1,
		height: 1,
		data: new Uint8ClampedArray([255, 0, 0, 255])
	};
	let directPicks = 0;
	let picked = null;
	paint.current_color = { getAlpha: function () { return 1; } };
	paint.getCoords = function () { return [0.4, 0.2]; };
	paint.getColorAt = function () {
		directPicks++;
		return {
			setAlpha: function () { return this; },
			getAlpha: function () { return 1; }
		};
	};
	paint.setColor = function (color) { picked = color; };

	paint.pickColorFromEvent({}, snapshot);
	assert.equal(directPicks, 0);
	assert.ok(picked);
	assert.equal(picked.getAlpha(), 1);
});
test("bounded fill reader preloads only the requested rectangle across chunks", function () {
	const { Paint } = loadPaint();
	const chunkSize = 64;
	const reads = [];
	function makeChunk(chunkX, chunkY, base) {
		return {
			getImageData: function (x, y, width, height) {
				reads.push([chunkX, chunkY, x, y, width, height]);
				const data = new Uint8ClampedArray(width * height * 4);
				for (let row = 0; row < height; row++) {
					for (let col = 0; col < width; col++) {
						const offset = (row * width + col) * 4;
						data[offset] = base + ((chunkX * chunkSize + x + col) % 20);
						data[offset + 1] = (chunkY * chunkSize + y + row) % 30;
						data[offset + 2] = 7;
						data[offset + 3] = 255;
					}
				}
				return { data: data, width: width, height: height };
			}
		};
	}
	const state = {
		background: {
			settings: { chunkSize: chunkSize },
			chunks: {
				0: { 0: makeChunk(0, 0, 100) },
				1: { 0: makeChunk(1, 0, 100) }
			}
		},
		public: { chunks: {} }
	};
	const getPixel = Paint.prototype.createLayerFillReader.call(Paint.prototype, state, {
		minX: 60,
		minY: 10,
		maxX: 70,
		maxY: 12
	});
	assert.deepEqual(reads, [
		[0, 0, 60, 10, 4, 3],
		[1, 0, 0, 10, 7, 3]
	]);
	for (let y = 10; y <= 12; y++) {
		for (let x = 60; x <= 70; x++) {
			const expected = ((((100 + (x % 20)) & 255) << 24) | ((y % 30) << 16) | (7 << 8) | 255) >>> 0;
			assert.equal(getPixel(x, y), expected, "pixel " + x + "," + y);
		}
	}
	assert.equal(getPixel(59, 10), 0);
	assert.equal(getPixel(71, 10), 0);
	assert.equal(reads.length, 2, "outside pixels do not trigger reads");
});