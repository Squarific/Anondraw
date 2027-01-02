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

function makeTouchPaint(Paint) {
	const paint = Object.create(Paint.prototype);
	const publicLayer = {
		leftTopX: 0,
		leftTopY: 0,
		zoom: 1,
		redrawOnce: function () {},
		clearAll: function () {},
		absoluteZoom: function () {},
		goto: function () {}
	};
	paint.layerOrder = [0];
	paint.layerStates = {
		0: {
			id: 0,
			public: publicLayer,
			background: Object.assign({}, publicLayer),
			local: Object.assign({}, publicLayer)
		}
	};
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
		getBoundingClientRect: function () { return { left: 10, top: 20 }; }
	};
	paint.effectsCanvasCtx = { clearRect: function () {} };
	paint.pathCanvas = { width: 100, height: 100 };
	paint.pathContext = { clearRect: function () {} };
	paint.paths = {};
	paint.localUserPaths = [];
	paint.events = [];
	paint.dispatchEvent = function (event) { paint.events.push(event); };
	return paint;
}

test("two-finger pinch zooms around the gesture midpoint and respects zoom limits", function () {
	const Paint = loadPaint();
	const paint = makeTouchPaint(Paint);
	const transforms = [];
	paint.applyViewTransform = function (zoom, leftTopX, leftTopY) {
		transforms.push([zoom, leftTopX, leftTopY]);
	};

	paint.touchGesture = {};
	paint.beginTouchGesture([100, 100], [200, 100]);
	paint.updateTouchGesture([50, 100], [300, 100]);
	assert.deepEqual(transforms, [[2.5, 80, 60]]);

	assert.equal(paint.clampZoom(0.0001), 0.0001);
	assert.equal(paint.clampZoom(0.00001), 0.0001);
	assert.equal(paint.clampZoom(1000), 10);
	assert.equal(paint.clampZoom(101), 10);
	assert.equal(paint.clampZoom(0.99), 1);
});

test("two-finger drag pans without changing zoom", function () {
	const Paint = loadPaint();
	const paint = makeTouchPaint(Paint);
	const transforms = [];
	paint.applyViewTransform = function (zoom, leftTopX, leftTopY) {
		transforms.push([zoom, leftTopX, leftTopY]);
	};

	paint.touchGesture = {};
	paint.beginTouchGesture([100, 100], [200, 100]);
	paint.updateTouchGesture([130, 120], [230, 120]);
	assert.deepEqual(transforms, [[1, -30, -20]]);

	paint.touchGesture = { startZoom: 1, startDistance: 0, anchorWorldX: 0, anchorWorldY: 0 };
	assert.equal(paint.updateTouchGesture([0, 0], [10, 0]), false, "zero-distance pinch is ignored");
});

test("a second touch cancels the active stroke and ignores the leftover finger", function () {
	const Paint = loadPaint();
	const paint = makeTouchPaint(Paint);
	const transforms = [];
	let cancelCalls = 0;
	paint.applyViewTransform = function (zoom, leftTopX, leftTopY) {
		transforms.push([zoom, leftTopX, leftTopY]);
	};
	paint.cancelActiveTouchInteraction = function () { cancelCalls++; };

	const touchA = { identifier: 1, clientX: 110, clientY: 120 };
	const touchB = { identifier: 2, clientX: 210, clientY: 120 };
	assert.equal(paint.handleTouchGestureEvent({ type: "touchstart", touches: [touchA] }), false);
	assert.equal(paint.handleTouchGestureEvent({ type: "touchstart", touches: [touchA, touchB] }), true);
	assert.equal(cancelCalls, 1);
	assert.deepEqual(Array.from(paint.touchGesture.touchIds), [1, 2]);

	const movedA = { identifier: 1, clientX: 60, clientY: 120 };
	const movedB = { identifier: 2, clientX: 310, clientY: 120 };
	assert.equal(paint.handleTouchGestureEvent({ type: "touchmove", touches: [movedA, movedB] }), true);
	assert.deepEqual(transforms, [[2.5, 80, 60]]);

	// Lifting one finger ends the gesture; the remaining finger must not draw.
	assert.equal(paint.handleTouchGestureEvent({ type: "touchend", touches: [movedA] }), true);
	assert.equal(paint.touchGesture, null);
	assert.equal(paint.suppressTouchUntilAllUp, true);
	assert.equal(paint.handleTouchGestureEvent({ type: "touchmove", touches: [movedA] }), true);
	assert.deepEqual(transforms, [[2.5, 80, 60]]);
	assert.equal(paint.handleTouchGestureEvent({ type: "touchend", touches: [] }), true);
	assert.equal(paint.suppressTouchUntilAllUp, false);

	// A fresh single touch is handled as normal drawing input again.
	assert.equal(paint.handleTouchGestureEvent({ type: "touchstart", touches: [touchA] }), false);
});

test("cancelling an in-progress touch stroke discards the local path without finalizing it", function () {
	const Paint = loadPaint();
	const paint = makeTouchPaint(Paint);
	const stroke = { type: "path", points: [[10, 10], [20, 20]] };
	const removed = [];
	paint.localUserPaths = [stroke];
	paint.brushing = true;
	paint._drawingActive = true;
	paint.blendState = { colorSnapshot: {} };
	paint.sprayState = { timer: null };
	paint.lastLinePoint = [1, 2];
	paint.lastGrabCoords = [3, 4];
	paint.removeUserPath = function (pathToRemove, finalize) {
		removed.push([pathToRemove, finalize]);
		this.localUserPaths = this.localUserPaths.filter(function (item) { return item !== pathToRemove; });
		return true;
	};

	paint.cancelActiveTouchInteraction();
	assert.deepEqual(removed, [[stroke, false]]);
	assert.equal(paint.brushing, false);
	assert.equal(paint._drawingActive, undefined);
	assert.equal(paint.blendState, undefined);
	assert.equal(paint.sprayState, undefined);
	assert.equal(paint.lastLinePoint, undefined);
	assert.equal(paint.lastGrabCoords, undefined);
	assert.deepEqual(paint.events.map(function (event) { return event.type; }), ["canceluserpath", "stopdrawing"]);
});

test("canvas touch styling and cancellation wiring are present", function () {
	const paintCss = fs.readFileSync(path.join(root, "src", "client", "src", "css", "paint.css"), "utf8");
	assert.match(paintCss, /\.paint-canvas \{[^}]*touch-action:\s*none/);

	const drawTogether = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.match(drawTogether, /addEventListener\("canceluserpath",\s*this\.handlePaintCancelUserPath\.bind\(this\)\)/);
	assert.match(drawTogether, /handlePaintCancelUserPath[\s\S]*?socket\.emit\("cp"\)/);
	assert.match(drawTogether, /network\.on\("cp"[\s\S]*?paint\.removePath\(id\)/);

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocols, /`cp` cancels the sender's active path/);
});
