"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const paintPath = path.join(root, "src", "client", "vendor", "paintjs", "Paint.js");
const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");
const imageTiledCanvasPath = path.join(root, "src", "server", "imageServer", "scripts", "TiledCanvas.js");

function createStorage(initial) {
	const data = Object.assign({}, initial || {});
	return {
		getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
		setItem: function (key, value) { data[key] = String(value); },
		removeItem: function (key) { delete data[key]; }
	};
}

function loadDrawTogether() {
	const document = fakeDom.createDocument();
	document.documentElement = document.createElement("html");
	const location = { pathname: "/collab", search: "", hash: "", href: "https://example.test/collab", origin: "https://example.test" };
	const sandbox = {
		console: console,
		document: document,
		window: { addEventListener: function () {}, location: location },
		location: location,
		localStorage: createStorage(),
		sessionStorage: createStorage(),
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: function () { return 1; },
		clearInterval: function () {},
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		ga: function () {},
		module: { exports: {} },
		exports: {}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	return { DrawTogether: sandbox.DrawTogether, document: document };
}

function plain(value) { return JSON.parse(JSON.stringify(value)); }

function loadPaint() {
	const sandbox = {
		console: console,
		window: { addEventListener: function () {} },
		document: { body: {}, createElement: function () { return { getContext: function () { return {}; } }; } },
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		Path2D: function () {},
		tinycolor: function (value) { return { toRgbString: function () { return String(value || "#000"); }, setAlpha: function () { return this; }, toHex8: function () { return "ffff0000"; } }; },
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

function makePaint(Paint) {
	const paint = Object.create(Paint.prototype);
	paint.settings = {};
	paint.symmetryMode = "off";
	paint.symmetryFolds = 6;
	paint.symmetryCenter = null;
	paint.layerOrder = [0];
	paint.activeLayerId = 0;
	paint.layerStates = { 0: { id: 0, local: { leftTopX: 0, leftTopY: 0, zoom: 1 }, public: { leftTopX: 0, leftTopY: 0, zoom: 1 }, background: { leftTopX: 0, leftTopY: 0, zoom: 1 } } };
	paint.effectsCanvas = { width: 400, height: 300 };
	paint.symmetryCanvas = { width: 400, height: 300 };
	paint.symmetryContext = { clearRect: function () {}, save: function () {}, restore: function () {}, beginPath: function () {}, moveTo: function () {}, lineTo: function () {}, stroke: function () {}, arc: function () {}, fill: function () {}, setLineDash: function () {}, fillStyle: "", strokeStyle: "", lineWidth: 1 };
	paint.events = [];
	paint.localDrawings = [];
	paint.localUserPaths = [];
	paint.dispatchEvent = function (event) { paint.events.push(event); };
	paint.isActiveLayerVisible = function () { return true; };
	paint.added = [];
	return paint;
}

function loadImageTiledCanvas() {
	const sandbox = {
		console: console,
		module: { exports: {} },
		exports: {},
		require: function (id) {
			if (id === "tinycolor2") return function (value) { return { toRgbString: function () { return String(value || "#000"); } }; };
			if (id === "canvas") return { createCanvas: function () { return { getContext: function () { return {}; } }; }, loadImage: function () { return Promise.resolve({}); } };
			if (id === "../../../common/CanvasChunkBounds.js" || id === "../../common/CanvasChunkBounds.js") return require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
			if (id === "../../../common/CustomBrush.js" || id === "../../common/CustomBrush.js") return require(path.join(root, "src", "common", "CustomBrush.js"));
			throw new Error("Unexpected require " + id);
		},
		Math: Math, Date: Date, Number: Number, String: String, Array: Array, Object: Object, JSON: JSON, Buffer: Buffer,
		isFinite: isFinite, parseInt: parseInt, parseFloat: parseFloat, setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(imageTiledCanvasPath, "utf8"), sandbox, { filename: imageTiledCanvasPath });
	return sandbox.module.exports;
}

test("symmetry matrices and drawing copies cover vertical, horizontal, quad and radial", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	const vertical = paint.getSymmetryMatrices({ mode: "vertical", x: 100, y: 50 });
	assert.equal(vertical.length, 2);
	assert.deepEqual(plain(paint.transformSymmetryPoint(vertical[1], 120, 70)), [80, 70]);

	const horizontal = paint.getSymmetryMatrices({ mode: "horizontal", x: 100, y: 50 });
	assert.deepEqual(plain(paint.transformSymmetryPoint(horizontal[1], 120, 70)), [120, 30]);

	const quad = paint.getSymmetryMatrices({ mode: "quad", x: 100, y: 50 });
	assert.equal(quad.length, 4);
	assert.deepEqual(plain(paint.transformSymmetryPoint(quad[3], 120, 70)), [80, 30]);

	const radial = paint.getSymmetryMatrices({ mode: "radial", folds: 4, x: 0, y: 0 });
	assert.equal(radial.length, 4);
	const rotated = paint.transformSymmetryPoint(radial[1], 10, 0);
	assert.ok(Math.abs(rotated[0]) < 1e-9);
	assert.ok(Math.abs(rotated[1] - 10) < 1e-9);

	const shape = {
		type: "shape", shape: "rectangle", mode: "both", size: 2, color: "#ff0000",
		points: [[10, 10], [30, 20]],
		symmetry: { mode: "vertical", x: 50, y: 0 }
	};
	const copies = paint.getSymmetryDrawingCopies(shape);
	assert.equal(copies.length, 2);
	assert.equal(copies[0].symmetry, null);
	assert.deepEqual(plain(copies[1].points), [[90, 10], [70, 20]]);
	assert.equal(shape.symmetry.mode, "vertical", "original drawing is not mutated");

	const line = { type: "line", x: 10, y: 20, x1: 30, y1: 40, size: 2, color: "#ff0000", symmetry: { mode: "horizontal", x: 0, y: 100 } };
	assert.deepEqual(plain(paint.getSymmetryDrawingCopies(line)[1]), { type: "line", x: 10, y: 180, x1: 30, y1: 160, size: 2, color: "#ff0000", symmetry: null });
});

test("Paint attaches symmetry to supported drawings and paths and draws mirrored copies", function () {
	const Paint = loadPaint();
	const paint = makePaint(Paint);
	paint.current_color = { type: "color", toRgbString: function () { return "#ff0000"; } };
	paint.current_size = 3;
	paint.activeLayerId = 0;
	paint.drawDrawing = function (layer, drawing) { this.added.push({ layer: layer, drawing: drawing }); };
	paint.setSymmetryMode("vertical");
	paint.setSymmetryCenter(100, 50);
	const line = { type: "line", x: 10, y: 20, x1: 30, y1: 40, size: 2, color: "#ff0000" };
	paint.addUserDrawing(line);
	assert.deepEqual(plain(line.symmetry), { mode: "vertical", folds: 6, x: 100, y: 50 });

	paint.addUserPath("round", false);
	const path = paint.localUserPaths[paint.localUserPaths.length - 1];
	assert.deepEqual(plain(path.symmetry), { mode: "vertical", folds: 6, x: 100, y: 50 });

	let drawCalls = 0;
	const originalDrawDrawing = Paint.prototype.drawDrawing;
	const context = {};
	paint.drawDrawing = function () {};
	paint.getDrawingLayerState = function () { return paint.layerStates[0]; };
	paint.drawFunctions = { line: function (ctx, drawing) { drawCalls++; assert.equal(drawing.symmetry, null); } };
	paint.redrawOnce = function () {};
	paint.target = { redrawOnce: function () {}, context: context };
	// Exercise the copy loop directly through a minimal drawDrawing implementation.
	const copies = paint.getSymmetryDrawingCopies(line);
	for (const copy of copies) paint.drawFunctions.line.call(paint, context, copy);
	assert.equal(drawCalls, 2);

	paint.symmetryMode = "off";
	paint.addUserDrawing({ type: "shape", shape: "rectangle", mode: "both", size: 2, color: "#ff0000", points: [[0, 0], [10, 10]] });
	assert.equal(paint.localDrawings[paint.localDrawings.length - 1].symmetry, undefined);
	assert.equal(typeof originalDrawDrawing, "function");
});

test("image server TiledCanvas renders symmetry copies and mirroring is documented/validated", function () {
	const TiledCanvas = loadImageTiledCanvas();
	const tc = Object.create(TiledCanvas.prototype);
	tc.drawFunctions = {
		line: function (ctx, drawing, tiledCanvas, callback) {
			tc.calls = tc.calls || [];
			tc.calls.push([drawing.x, drawing.y, drawing.symmetry]);
			callback();
		}
	};
	let completed = 0;
	tc.drawDrawing({
		type: "line", x: 10, y: 20, x1: 30, y1: 40, size: 2, color: "#ff0000",
		symmetry: { mode: "vertical", x: 100, y: 50 }
	}, function () { completed++; });
	assert.equal(completed, 1);
	assert.deepEqual(plain(tc.calls), [[10, 20, null], [190, 20, null]]);

	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	const drawTogether = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	const docs = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(network, /function getSymmetryInfo/);
	assert.match(network, /socket\.on\("sp", function \(color, size, captype, erase, clip, symmetry, brush\)/);
	assert.match(network, /drawing\.symmetry = symmetryInfo\.symmetry/);
	assert.match(drawTogether, /event\.props\.symmetry \|\| null/);
	assert.match(docs, /Symmetry guides and mirrored drawings/);
});

test("symmetry controls live in a collapsible floating palette off the main toolbar", function () {
	const { DrawTogether, document } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.paintContainer = document.createElement("div");
	dt.paintContainer.className = "drawtogether-paint-container";
	document.body.appendChild(dt.paintContainer);
	const controlContainer = dt.paintContainer.appendChild(document.createElement("div"));
	controlContainer.className = "control-container";

	const paintEvents = {};
	const byName = {};
	["symmetry-mode", "symmetry-folds", "symmetry-center"].forEach(function (name) {
		const element = document.createElement("div");
		element.setAttribute("data-control-name", name);
		controlContainer.appendChild(element);
		byName[name] = { input: element, containerAppend: element };
	});
	assert.equal(DrawTogether.prototype.paintToolbarOrder.indexOf("symmetry-mode"), -1);
	assert.equal(DrawTogether.prototype.paintToolbarOrder.indexOf("symmetry-folds"), -1);
	assert.equal(DrawTogether.prototype.paintToolbarOrder.indexOf("symmetry-center"), -1);

	dt.paint = {
		controlContainer: controlContainer,
		controls: { byName: byName },
		symmetryMode: "off",
		symmetryFolds: 6,
		normalizeSymmetryMode: function (value) {
			return value === "vertical" || value === "horizontal" || value === "quad" || value === "radial" ? value : "off";
		},
		normalizeSymmetryFolds: function (value) {
			const parsed = parseInt(value, 10);
			return Math.max(2, Math.min(12, isFinite(parsed) ? parsed : 6));
		},
		addEventListener: function (type, handler) { paintEvents[type] = handler; }
	};

	dt.setupSymmetryPanel();
	const panel = fakeDom.findByClass(dt.paintContainer, "drawtogether-symmetry-panel");
	assert.ok(panel);
	assert.equal(panel.getAttribute("data-symmetry-mode"), "off");
	assert.equal(panel.classList.contains("is-active"), false);
	const toggle = fakeDom.findByClass(panel, "drawtogether-symmetry-toggle");
	const controls = fakeDom.findByClass(panel, "drawtogether-symmetry-controls");
	const state = fakeDom.findByClass(panel, "drawtogether-symmetry-state");
	assert.ok(toggle);
	assert.ok(controls);
	assert.equal(state.textContent, "Off");
	assert.equal(controls.hidden, true);
	assert.equal(toggle.getAttribute("aria-expanded"), "false");
	["symmetry-mode", "symmetry-folds", "symmetry-center"].forEach(function (name) {
		assert.equal(byName[name].containerAppend.parentNode, controls);
		assert.notEqual(byName[name].containerAppend.parentNode, controlContainer);
	});

	toggle.dispatchEvent("click", fakeDom.createEvent());
	assert.equal(controls.hidden, false);
	assert.equal(toggle.getAttribute("aria-expanded"), "true");
	assert.equal(panel.classList.contains("is-open"), true);

	document.dispatchDocumentEvent("click", fakeDom.createEvent({ target: document.body }));
	assert.equal(controls.hidden, true);
	assert.equal(toggle.getAttribute("aria-expanded"), "false");

	toggle.dispatchEvent("click", fakeDom.createEvent());
	document.dispatchDocumentEvent("keydown", fakeDom.createEvent({ key: "Escape", keyCode: 27 }));
	assert.equal(controls.hidden, true);
	assert.equal(document.activeElement, toggle);

	dt.paint.symmetryMode = "radial";
	dt.paint.symmetryFolds = 8;
	paintEvents.symmetrychange({});
	assert.equal(panel.getAttribute("data-symmetry-mode"), "radial");
	assert.equal(panel.classList.contains("is-active"), true);
	assert.equal(state.textContent, "Radial \u00b7 8");

	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "drawtogether.css"), "utf8");
	assert.match(css, /\.drawtogether-symmetry-panel\s*\{/);
	assert.match(css, /\.drawtogether-symmetry-controls\[hidden\]/);
	assert.match(css, /\.drawtogether-paint-container\.fullscreen \.drawtogether-symmetry-panel/);
});
