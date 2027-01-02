"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const ChunkBounds = require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
const tiledCanvasPath = path.join(root, "src", "server", "imageServer", "scripts", "TiledCanvas.js");

function loadServerTiledCanvas() {
	const source = fs.readFileSync(tiledCanvasPath, "utf8");
	const sandbox = {
		console: console,
		Buffer: Buffer,
		Math: Math,
		Object: Object,
		Array: Array,
		Number: Number,
		String: String,
		Boolean: Boolean,
		Date: Date,
		Set: Set,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		isFinite: isFinite,
		parseInt: parseInt,
		parseFloat: parseFloat,
		module: { exports: {} },
		exports: {},
		require: function (id) {
			if (id === "canvas") {
				return {
					createCanvas: function () {
						return { getContext: function () { return {}; } };
					}
				};
			}
			if (id === "tinycolor2") {
				return function () { return { toRgb: function () { return { r: 0, g: 0, b: 0 }; } }; };
			}
			if (id === "../../../common/CanvasChunkBounds.js") return ChunkBounds;
			if (id === "../../../common/CustomBrush.js") return require(path.join(root, "src", "common", "CustomBrush.js"));
			throw new Error("Unexpected require: " + id);
		}
	};
	vm.createContext(sandbox);
	vm.runInContext(source, sandbox, { filename: tiledCanvasPath });
	return sandbox.module.exports;
}

test("drawing chunk footprint rejects extreme-coordinate and scattered drawings", function () {
	const localLine = ChunkBounds.collectDrawingChunks({
		type: "line", x: 0, y: 0, x1: 900, y1: 700, size: 10, color: "#000000"
	});
	assert.ok(localLine && localLine.size > 0 && localLine.size <= ChunkBounds.MAX_CHUNKS_PER_DRAWING);

	const extremeLine = ChunkBounds.collectDrawingChunks({
		type: "line", x: -1000000000, y: -1000000000, x1: 1000000000, y1: 1000000000, size: 10, color: "#000000"
	});
	assert.equal(extremeLine, null);

	const longThinShape = ChunkBounds.collectDrawingChunks({
		type: "shape", shape: "rectangle", mode: "fill", size: 4, color: "#000000",
		points: [[0, 0], [4000000, 1]]
	});
	assert.equal(longThinShape, null);

	const twoFarRects = [[0, 0, 1, 1], [900000, 900000, 1, 1]];
	assert.equal(ChunkBounds.collectDrawingChunks({
		type: "fill", color: "#000000", rects: twoFarRects
	}).size, 2, "chunk footprint should track touched rects, not their bounding box");

	const scatteredFillRects = [];
	for (let i = 0; i < 70; i++) scatteredFillRects.push([i * 2048, 0, 1, 1]);
	assert.equal(ChunkBounds.collectDrawingChunks({
		type: "fill", color: "#000000", rects: scatteredFillRects
	}), null);

	const localFill = ChunkBounds.collectDrawingChunks({
		type: "fill", color: "#000000",
		rects: [[0, 0, 200, 100], [250, 120, 50, 50]]
	});
	assert.ok(localFill && localFill.size <= 4);

	const thinGradient = ChunkBounds.collectDrawingChunks({
		type: "gradient", gradient: "linear", x1: 0, y1: 0, x2: 100, y2: 10,
		bounds: { x: 0, y: 0, width: 4000000, height: 1 },
		stops: [[0, "#000000"], [1, "#ffffff"]]
	});
	assert.equal(thinGradient, null);

	const scatteredDabs = [];
	for (let i = 0; i < 70; i++) scatteredDabs.push([i * 2048, 0, 10, "#000000", 1]);
	assert.equal(ChunkBounds.collectDrawingChunks({
		type: "blend", size: 10, color: "#000000", dabs: scatteredDabs
	}), null);

	const normalText = ChunkBounds.collectDrawingChunks({
		type: "text", x: 100, y: 100, size: 20, text: "hello", rotation: 0, color: "#000000"
	});
	assert.ok(normalText && normalText.size <= 4);
});

test("drawing chunk footprint includes symmetry copies", function () {
	const reflectedLine = ChunkBounds.collectDrawingChunks({
		type: "line", x: 10, y: 10, x1: 20, y1: 20, size: 2,
		symmetry: { mode: "vertical", folds: 6, x: 10000, y: 0 }
	});
	assert.ok(reflectedLine);
	assert.ok(reflectedLine.has("0,0"));
	assert.ok(reflectedLine.has("19,0"));

	const radialLine = ChunkBounds.collectDrawingChunks({
		type: "line", x: 0, y: 0, x1: 100, y1: 0, size: 2,
		symmetry: { mode: "radial", folds: 6, x: 0, y: 0 }
	});
	assert.ok(radialLine && radialLine.size > 1 && radialLine.size <= ChunkBounds.MAX_CHUNKS_PER_DRAWING);

	const tooManySymmetryChunks = ChunkBounds.collectDrawingChunks({
		type: "line", x: 0, y: 512, x1: 34 * 1024, y1: 512, size: 1,
		symmetry: { mode: "vertical", folds: 6, x: 100000, y: 0 }
	});
	assert.equal(tooManySymmetryChunks, null);

	const localSymmetry = ChunkBounds.collectDrawingChunks({
		type: "shape", shape: "rectangle", mode: "fill", size: 2, color: "#000000",
		points: [[10, 10], [20, 20]],
		symmetry: { mode: "quad", folds: 6, x: 100, y: 100 }
	});
	assert.ok(localSymmetry && localSymmetry.size <= 4);
});

test("TiledCanvas skips huge fallback regions and unsafe drawings without allocating chunks", function () {
	const TiledCanvas = loadServerTiledCanvas();
	const canvas = Object.create(TiledCanvas.prototype);
	canvas.affecting = [[-1000000, -1000000], [1000000, 1000000]];
	canvas.contextQueue = [];
	canvas.pendingChunks = null;
	let executeCalls = 0;
	canvas.executeChunk = function () { executeCalls++; };
	let callbacks = 0;
	TiledCanvas.prototype.executeNoRedraw.call(canvas, function () { callbacks++; });
	assert.equal(executeCalls, 0);
	assert.equal(callbacks, 1);
	assert.equal(canvas.contextQueue.length, 0);

	let drawCalls = 0;
	const drawingCanvas = Object.create(TiledCanvas.prototype);
	drawingCanvas.drawFunctions = {
		line: function (ctx, drawing, tc, callback) { drawCalls++; callback(); }
	};
	let drawCallbacks = 0;
	TiledCanvas.prototype.drawDrawing.call(drawingCanvas, {
		type: "line", x: -1000000000, y: -1000000000,
		x1: 1000000000, y1: 1000000000, size: 10
	}, function () { drawCallbacks++; });
	assert.equal(drawCalls, 0);
	assert.equal(drawCallbacks, 1);
});

test("chat links and sweep 4 hardening wiring are present", function () {
	const chat = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Chat.js"), "utf8");
	assert.match(chat, /parsed\.protocol === "http:" \|\| parsed\.protocol === "https:"/);
	assert.match(chat, /a\.rel = "noopener noreferrer"/);
	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	assert.match(network, /CanvasChunkBounds\.collectDrawingChunks/);
	assert.match(network, /MAX_CHUNKS_PER_DRAWING/);
	const imageServer = fs.readFileSync(path.join(root, "src", "server", "imageServer", "imageserver.js"), "utf8");
	assert.match(imageServer, /splitDrawingsForChunkBudget/);
	assert.match(imageServer, /MAX_CHUNKS_PER_RENDER_BATCH/);
	const tiledCanvas = fs.readFileSync(tiledCanvasPath, "utf8");
	assert.match(tiledCanvas, /CanvasChunkBounds\.collectDrawingChunks/);
	assert.match(tiledCanvas, /MAX_CHUNKS_PER_DRAWING/);
	assert.ok(fs.existsSync(path.resolve(path.dirname(tiledCanvasPath), "../../../common/CanvasChunkBounds.js")),
		"TiledCanvas relative require must resolve to src/common/CanvasChunkBounds.js");
	const realtimeDockerfile = fs.readFileSync(path.join(root, "src", "server", "realTime", "Dockerfile"), "utf8");
	assert.match(realtimeDockerfile, /CanvasChunkBounds\.js/);
	const imageDockerfile = fs.readFileSync(path.join(root, "src", "server", "imageServer", "Dockerfile"), "utf8");
	assert.match(imageDockerfile, /CanvasChunkBounds\.js/);
});
