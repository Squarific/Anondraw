"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const tiledCanvasPath = path.join(root, "src", "client", "vendor", "paintjs", "depends", "TiledCanvas.js");

function loadTiledCanvas() {
	const sandbox = {
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		Date: Date,
		Math: Math,
		Object: Object,
		Number: Number,
		Array: Array,
		document: { createElement: function () { return { getContext: function () { return {}; } }; } }
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(tiledCanvasPath, "utf8"), sandbox, { filename: tiledCanvasPath });
	return sandbox.TiledCanvas;
}

function makeTiledCanvas(TiledCanvas, maxLoadedChunks) {
	const canvas = {
		width: 100,
		height: 100,
		ctx: { canvas: { width: 100, height: 100 }, clearRect: function () {}, save: function () {}, restore: function () {}, setTransform: function () {} },
		getContext: function () { return this.ctx; }
	};
	const tc = new TiledCanvas(canvas);
	tc.settings.maxLoadedChunks = maxLoadedChunks;
	tc.chunks = {};
	return tc;
}

test("TiledCanvas garbage collection enforces the hard chunk cap even for recent chunks", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 2);
	const now = Date.now();
	tc.chunks = {
		2: { 0: { canvas: { id: "oldest" }, lastDrawn: now - 50, hasBeenDrawnOn: false } },
		3: { 0: { canvas: { id: "middle" }, lastDrawn: now - 40, hasBeenDrawnOn: false } },
		4: { 0: { canvas: { id: "newer" }, lastDrawn: now - 30, hasBeenDrawnOn: false } },
		5: { 0: { canvas: { id: "newest" }, lastDrawn: now - 20, hasBeenDrawnOn: false } }
	};
	assert.equal(tc.chunkCount(), 4);
	tc.garbageCollect();
	assert.equal(tc.chunkCount(), 2);
	assert.equal(tc.chunks[2], undefined);
	assert.equal(tc.chunks[3], undefined);
	assert.ok(tc.chunks[4] && tc.chunks[4][0]);
	assert.ok(tc.chunks[5] && tc.chunks[5][0]);
});

test("TiledCanvas garbage collection preserves visible and locally modified chunks", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 1);
	const now = Date.now();
	tc.chunks = {
		0: { 0: { canvas: { id: "visible" }, lastDrawn: now - 20, hasBeenDrawnOn: false } },
		2: { 0: { canvas: { id: "edited" }, lastDrawn: now - 15, hasBeenDrawnOn: true } },
		3: { 0: { canvas: { id: "evictable" }, lastDrawn: now - 10, hasBeenDrawnOn: false } }
	};
	tc.garbageCollect();
	assert.ok(tc.chunks[0] && tc.chunks[0][0], "visible chunk must stay");
	assert.ok(tc.chunks[2] && tc.chunks[2][0], "locally edited chunk must stay");
	assert.equal(tc.chunks[3], undefined, "offscreen unmodified chunk can be evicted");
});

test("TiledCanvas can skip redraws while hidden", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 10);
	let redraws = 0;
	tc.redrawOnce = function () { redraws++; };
	tc.reinitializeImageSmoothing = function () {};
	tc.goto(10, 20, true);
	assert.equal(tc.leftTopX, 10);
	assert.equal(tc.leftTopY, 20);
	assert.equal(redraws, 0);
	tc.goto(15, 25);
	assert.equal(redraws, 1);
	tc.absoluteZoom(2, undefined, undefined, true);
	assert.equal(tc.zoom, 2);
	assert.equal(redraws, 1);
	tc.absoluteZoom(1.5);
	assert.equal(redraws, 2);
});

test("TiledCanvas suspends scheduled and active redraws while render is paused", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 10);
	tc._redrawTimeout = 7;
	tc.breakDrawingRequest = 8;
	tc.breakDrawing = true;
	tc.setRenderPaused(true);
	assert.equal(tc.renderPaused, true);
	assert.equal(tc._redrawTimeout, undefined);
	assert.equal(tc.breakDrawingRequest, undefined);
	assert.equal(tc.breakDrawing, false);

	// redrawOnce should not schedule while paused.
	tc.redrawOnce();
	assert.equal(tc._redrawTimeout, undefined);

	// breakDraw should ignore work while paused.
	let draws = 0;
	tc.drawChunk = function () { draws++; };
	tc.breakDraw(0, 0, 0, 1, 1);
	assert.equal(draws, 0);

	tc.setRenderPaused(false);
	tc.breakDraw(0, 0, 0, 1, 1);
	assert.equal(draws, 1);
});

test("TiledCanvas canBeUnloaded accepts an optional age override", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 10);
	tc.chunks = {
		2: { 0: { canvas: {}, lastDrawn: Date.now(), hasBeenDrawnOn: false } }
	};
	assert.equal(tc.canBeUnloaded(2, 0), false);
	assert.equal(tc.canBeUnloaded(2, 0, true), true);
});

test("TiledCanvas treats a missing image as an empty chunk without allocating a canvas", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 10);
	let allocated = 0;
	tc.newCtx = function () { allocated++; return {}; };
	tc.redrawOnce = function () {};
	tc.requestChunkCallbackList = { 0: { 0: [] } };
	tc.setUserChunk(0, 0, null);
	assert.equal(tc.chunks[0][0], "empty");
	assert.equal(allocated, 0);
	assert.equal(tc.requestChunkCallbackList[0][0], undefined);
});

test("TiledCanvas draws loaded chunks without replaying the loading placeholder or scheduling redraw loops", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 10);
	const chunkCanvas = { id: "loaded-chunk" };
	const loadingImage = { id: "loading-placeholder" };
	const calls = [];
	let redraws = 0;
	tc.ctx = {
		drawImage: function () { calls.push(Array.prototype.slice.call(arguments)); },
		fillRect: function () { calls.push(["fillRect"]); }
	};
	tc.loadingImage = loadingImage;
	tc.redrawOnce = function () { redraws++; };
	tc.chunks = { 0: { 0: { canvas: chunkCanvas, lastDrawn: 0 } } };

	tc.drawChunk(0, 0);

	assert.equal(calls.length, 1);
	assert.equal(calls[0][0], chunkCanvas);
	assert.equal(redraws, 0);
	assert.equal(typeof tc.drawFade, "undefined");
});

test("TiledCanvas draws a static loading placeholder for missing chunks in all modes", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 10);
	const loadingImage = { id: "loading-placeholder" };
	const calls = [];
	tc.ctx = {
		drawImage: function () { calls.push(Array.prototype.slice.call(arguments)); },
		fillRect: function () { calls.push(["fillRect"]); }
	};
	tc.requestUserChunk = function () {};
	tc.redrawOnce = function () {};
	tc.loadingImage = loadingImage;
	tc.chunks = {};

	tc.breakDrawing = false;
	tc.drawChunk(1, 1);
	assert.equal(calls.length, 1);
	assert.equal(calls[0][0], loadingImage);

	calls.length = 0;
	tc.breakDrawing = true;
	tc.drawChunk(2, 1);
	assert.equal(calls.length, 1);
	assert.equal(calls[0][0], loadingImage);

	calls.length = 0;
	tc.breakDrawing = false;
	tc.loadingImage = null;
	tc.drawChunk(3, 1);
	assert.equal(calls.length, 1);
	assert.equal(calls[0][0], "fillRect");
	assert.equal(tc.ctx.fillStyle, "#456789");
});

test("TiledCanvas skips missing-chunk requests and placeholders while chunk loading is paused", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 10);
	const calls = [];
	let requests = 0;
	tc.ctx = {
		drawImage: function () { calls.push(["drawImage"]); },
		fillRect: function () { calls.push(["fillRect"]); }
	};
	tc.loadingImage = { id: "loading-placeholder" };
	tc.requestUserChunk = function () { requests++; };
	tc.redrawOnce = function () {};
	tc.chunkLoadingPaused = true;
	tc.chunks = {};

	tc.drawChunk(0, 0);
	assert.equal(requests, 0);
	assert.equal(calls.length, 0);

	tc.chunks = { 0: { 0: { canvas: { id: "loaded" }, lastDrawn: 0 } } };
	tc.drawChunk(0, 0);
	assert.equal(calls.length, 1);

	calls.length = 0;
	tc.chunkLoadingPaused = false;
	tc.chunks = {};
	tc.drawChunk(0, 0);
	assert.equal(requests, 1);
	assert.equal(calls.length, 1);
});

test("TiledCanvas does not tag loaded chunks with animation timestamps", function () {
	const TiledCanvas = loadTiledCanvas();
	const tc = makeTiledCanvas(TiledCanvas, 10);
	tc.newCtx = function () { return { drawImage: function () {} }; };
	tc.redrawOnce = function () {};
	tc.requestChunkCallbackList = { 0: { 0: [] } };

	tc.setUserChunk(0, 0, { id: "chunk-image" });

	assert.equal(tc.chunks[0][0].addedTime, undefined);
});