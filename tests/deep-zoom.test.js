"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const paintPath = path.join(root, "src", "client", "vendor", "paintjs", "Paint.js");

function loadPaint() {
	const sandbox = {
		console: console,
		window: { addEventListener: function () {} },
		document: {
			createElement: function () {
				return { getContext: function () { return {}; } };
			}
		},
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		Path2D: function () {},
		tinycolor: function () {
			return {
				getAlpha: function () { return 1; },
				toRgbString: function () { return "rgb(0, 0, 0)"; },
				setAlpha: function () { return this; }
			};
		},
		EventDispatcher: { prototype: { apply: function () {} } },
		TiledCanvas: function () {}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(paintPath, "utf8"), sandbox, { filename: paintPath });
	return sandbox.Paint;
}

function makePaint(Paint) {
	const paint = Object.create(Paint.prototype);
	function makeLayer(id, chunkSize) {
		const publicLayer = {
			leftTopX: 0,
			leftTopY: 0,
			zoom: 1,
			redrawOnce: function () {},
			clearAll: function () {},
			absoluteZoom: function () {},
			goto: function () {},
			setRenderPaused: function (paused) { this.renderPaused = paused; }
		};
		const background = {
			leftTopX: 0,
			leftTopY: 0,
			zoom: 1,
			settings: { chunkSize: chunkSize || 1024 },
			setRenderPaused: function (paused) { this.renderPaused = paused; }
		};
		const local = {
			leftTopX: 0,
			leftTopY: 0,
			zoom: 1,
			setRenderPaused: function (paused) { this.renderPaused = paused; }
		};
		const canvases = [{ style: {} }, { style: {} }, { style: {} }];
		return {
			id: id,
			public: publicLayer,
			background: background,
			local: local,
			canvases: canvases
		};
	}
	paint.layerOrder = [0, 1];
	paint.layerStates = { 0: makeLayer(0), 1: makeLayer(1) };
	paint.activeLayerId = 0;
	paint.hiddenLayers = {};
	paint.rotation = 0;
	paint.scale = [1, 1];
	paint.current_tool = "brush";
	paint.canvasArray = [{ width: 800, height: 600 }];
	paint.effectsCanvas = {
		width: 100,
		height: 100,
		offsetWidth: 100,
		offsetHeight: 100,
		getBoundingClientRect: function () { return { left: 0, top: 0 }; }
	};
	paint.effectsCanvasCtx = { clearRect: function () {} };
	paint.paths = {};
	paint.localUserPaths = [];
	paint.events = [];
	paint.dispatchEvent = function (event) { paint.events.push(event); };
	paint.absoluteZoomLayers = function (zoom) {
		for (var k = 0; k < paint.layerOrder.length; k++) {
			var state = paint.layerStates[paint.layerOrder[k]];
			if (!state) continue;
			state.public.zoom = zoom;
			state.background.zoom = zoom;
			state.local.zoom = zoom;
		}
	};
	paint.goto = function (x, y) {
		for (var k = 0; k < paint.layerOrder.length; k++) {
			var state = paint.layerStates[paint.layerOrder[k]];
			if (!state) continue;
			state.public.leftTopX = x;
			state.public.leftTopY = y;
		}
	};
	paint.redrawPaths = function () {};
	paint.redrawFrames = function () {};
	paint.dispatchSelectionChange = function () {};
	paint.refreshSelectionOverlay = function () {};
	paint.dispatchEvent = function (event) { paint.events.push(event); };
	return paint;
}

test("Paint allows deeper zoom out while keeping a new minimum floor", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	assert.equal(paint.MIN_ZOOM, 0.0001);
	assert.equal(paint.MAX_OVERVIEW_LEVEL, 11);
	const overviewStart = 0.25 / Math.SQRT2;
	assert.ok(Math.abs(paint.DEEP_ZOOM_THRESHOLD - overviewStart) < 1e-9);
	assert.ok(Math.abs(paint.MIN_DRAW_ZOOM - overviewStart) < 1e-9);
	assert.equal(paint.getOverviewLevel(overviewStart), 0);
	assert.equal(paint.getOverviewLevel(overviewStart * 0.999), 1);
	assert.equal(paint.clampZoom(0.00001), 0.0001);
	assert.equal(paint.clampZoom(0.0001), 0.0001);
	assert.equal(paint.clampZoom(0.01), 0.01);
	assert.equal(paint.clampZoom(0.05), 0.05);
	assert.equal(paint.clampZoom(1000), 10);
});

test("zooming out below the drawing threshold applies immediately without a prompt", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	const transforms = [];
	let prompts = 0;
	paint.onDeepZoomOut = function () { prompts++; };
	const originalApply = paint.applyViewTransform;
	paint.applyViewTransform = function (zoom, leftTopX, leftTopY) {
		transforms.push([zoom, leftTopX, leftTopY]);
		originalApply.call(this, zoom, leftTopX, leftTopY);
	};

	paint.zoomToPoint(0.05, 100, 100);
	assert.equal(prompts, 0);
	assert.equal(transforms.length, 1);
	assert.equal(transforms[0][0], 0.05);
	assert.equal(typeof paint.guardZoomOut, "undefined");

	paint.zoomToPoint(0.04, 200, 100);
	assert.equal(transforms.length, 2);
	assert.equal(transforms[1][0], 0.04);
	assert.equal(paint.public.zoom, 0.04);
});

test("zoom buttons and absolute zoom apply deep zoom immediately", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	const transforms = [];
	paint.applyViewTransform = function (zoom, leftTopX, leftTopY) {
		transforms.push([zoom, leftTopX, leftTopY]);
	};

	paint.zoomAbsolute(0.03);
	assert.equal(transforms.length, 1);
	assert.equal(transforms[0][0], 0.03);
});

test("touch pinch zoom out applies deep zoom immediately", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	const transforms = [];
	paint.applyViewTransform = function (zoom, leftTopX, leftTopY) {
		transforms.push([zoom, leftTopX, leftTopY]);
		paint.layerStates[0].public.zoom = zoom;
		paint.layerStates[0].public.leftTopX = leftTopX;
		paint.layerStates[0].public.leftTopY = leftTopY;
	};

	paint.touchGesture = {};
	paint.beginTouchGesture([100, 100], [200, 100]);
	paint.updateTouchGesture([100, 100], [105, 100]);
	assert.equal(transforms.length, 1);
	assert.equal(transforms[0][0], 0.05);
	assert.equal(paint.touchGesture.lastZoom, 0.05);
});

test("Paint estimates visible chunks across visible layers", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	assert.equal(paint.getVisibleChunkCount(0.1), 96);
	assert.equal(paint.getVisibleChunkCount(0.05), 384);
	assert.equal(paint.getVisibleChunkCount(0.02), 2400);
	paint.hiddenLayers[1] = true;
	assert.equal(paint.getVisibleChunkCount(0.1), 48);
});

test("Paint emits zoomchange after applying a view transform", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	paint.applyViewTransform(0.05, 12, 34);
	const zoomEvents = paint.events.filter(function (event) { return event.type === "zoomchange"; });
	assert.equal(zoomEvents.length, 1);
	assert.equal(zoomEvents[0].zoom, 0.05);
	assert.equal(zoomEvents[0].leftTopX, 12);
	assert.equal(zoomEvents[0].leftTopY, 34);
});

test("Paint pauses base chunk loading whenever overview tiles are active", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	assert.equal(paint.getOverviewLevel(1), 0);
	assert.equal(paint.getOverviewLevel(0.25), 0);
	assert.equal(paint.getOverviewLevel(0.15), 1);
	assert.equal(paint.getOverviewLevel(0.1), 1);
	assert.equal(paint.getOverviewLevel(0.05), 2);
	assert.equal(paint.getOverviewLevel(0.02), 4);
	assert.equal(paint.getOverviewLevel(0.001), 8);
	assert.equal(paint.getOverviewLevel(0.0003), 10);
	assert.equal(paint.getOverviewLevel(0.0001), 11);

	assert.equal(paint.updateChunkLoadingState(0.3, 0, 0), false);
	assert.equal(paint.overviewLevel, 0);
	assert.equal(paint.chunkLoadingPaused, false);
	assert.equal(paint.layerStates[0].background.chunkLoadingPaused, false);
	assert.equal(paint.layerStates[1].public.chunkLoadingPaused, false);

	assert.equal(paint.updateChunkLoadingState(0.1, 0, 0), true);
	assert.equal(paint.overviewLevel, 1);
	assert.equal(paint.chunkLoadingPaused, true);
	assert.equal(paint.layerStates[0].background.chunkLoadingPaused, true);
	assert.equal(paint.layerStates[0].public.chunkLoadingPaused, true);
	assert.equal(paint.layerStates[0].local.chunkLoadingPaused, true);
	assert.equal(paint.layerStates[1].background.chunkLoadingPaused, true);
	// Base canvases are hidden and their chunk redraw loops are suspended.
	assert.equal(paint.layerStates[0].background.renderPaused, true);
	assert.equal(paint.layerStates[0].public.renderPaused, true);
	assert.equal(paint.layerStates[0].local.renderPaused, true);
	for (const canvas of paint.layerStates[0].canvases) assert.equal(canvas.style.visibility, "hidden");

	assert.equal(paint.updateChunkLoadingState(0.001, 0, 0), true);
	assert.equal(paint.overviewLevel, 8);
	assert.equal(paint.updateChunkLoadingState(0.0001, 0, 0), true);
	assert.equal(paint.overviewLevel, 11);

	assert.equal(paint.updateChunkLoadingState(0.3, 0, 0), false);
	assert.equal(paint.overviewLevel, 0);
	assert.equal(paint.layerStates[0].background.chunkLoadingPaused, false);
	assert.equal(paint.layerStates[0].background.renderPaused, false);
	assert.equal(paint.layerStates[0].public.renderPaused, false);
	for (const canvas of paint.layerStates[0].canvases) assert.equal(canvas.style.visibility, "");
	paint.hiddenLayers[1] = true;
	paint.setLayerCanvasVisibility(paint.layerStates[1], true);
	for (const canvas of paint.layerStates[1].canvases) assert.equal(canvas.style.visibility, "hidden");
	delete paint.hiddenLayers[1];
	paint.setLayerCanvasVisibility(paint.layerStates[1], true);
	for (const canvas of paint.layerStates[1].canvases) assert.equal(canvas.style.visibility, "");

	// Non-overview views still keep the visible-chunk safety cap.
	paint.MAX_VISIBLE_CHUNKS_TO_LOAD = 1;
	assert.equal(paint.updateChunkLoadingState(1, 0, 0), true);
});

test("Paint blocks drawing tools below the minimum drawing zoom", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	paint.keyMap = [];
	paint.current_tool = "brush";
	paint.isActiveLayerVisible = function () { return true; };
	let brushCalls = 0;
	paint.tools = { brush: function () { brushCalls++; } };
	paint.getCoords = function () { return [10, 10]; };
	paint.scaledCoords = function (point) { return point; };
	paint.setMouseCoords = function () {};
	paint.layerStates[0].public.zoom = 0.05;

	assert.equal(paint.isDeepZoomDrawingDisabled(), true);
	paint.exectool({ type: "mousedown", button: 0, clientX: 10, clientY: 10 });
	assert.equal(brushCalls, 0);
	const disabledEvents = paint.events.filter(function (event) { return event.type === "drawingdisabled"; });
	assert.equal(disabledEvents.length, 1);
	assert.equal(disabledEvents[0].reason, "zoom");

	// Overview mode begins well above the old 10% threshold: drawing must be
	// blocked as soon as overview tiles replace the live canvases.
	paint.layerStates[0].public.zoom = 0.15;
	assert.equal(paint.isDeepZoomDrawingDisabled(), true);
	paint.exectool({ type: "mousedown", button: 0, clientX: 10, clientY: 10 });
	assert.equal(brushCalls, 0);

	paint.layerStates[0].public.zoom = paint.DEEP_ZOOM_THRESHOLD;
	assert.equal(paint.isDeepZoomDrawingDisabled(), false);
	paint.layerStates[0].public.zoom = 0.5;
	assert.equal(paint.isDeepZoomDrawingDisabled(), false);
	paint.exectool({ type: "mousedown", button: 0, clientX: 10, clientY: 10 });
	assert.equal(brushCalls, 1);
});

test("DrawTogether wires the deep zoom overview notice without a confirmation prompt", function () {
	const source = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.doesNotMatch(source, /onDeepZoomOut/);
	assert.doesNotMatch(source, /handleDeepZoomOutRequest/);
	assert.doesNotMatch(source, /Zoom out anyway/);
	assert.doesNotMatch(source, /Zoom out below /);
	assert.match(source, /addEventListener\("zoomchange", this\.updateDeepZoomNotice\.bind\(this\)\)/);
	assert.match(source, /drawtogether-deep-zoom-notice/);
	assert.match(source, /showing low-resolution overview tiles/);
	assert.match(source, /Drawing is disabled\./);
	assert.match(source, /Back to .*% zoom/);
	assert.match(source, /formatZoomPercent/);
	assert.match(source, /warnDeepZoomDrawingDisabled/);
	assert.match(source, /isDeepZoomDrawingDisabled/);
	assert.match(source, /addEventListener\("drawingdisabled"/);
	assert.match(source, /new OverviewMap\(/);
	assert.match(source, /overviewMap\.scheduleUpdate/);

	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "drawtogether.css"), "utf8");
	assert.match(css, /\.drawtogether-deep-zoom-notice\s*\{[^}]*position:fixed/);
	assert.match(css, /\.drawtogether-deep-zoom-safe-button/);
});
