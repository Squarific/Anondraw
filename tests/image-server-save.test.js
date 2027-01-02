"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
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
						return {
							getContext: function () { return {}; }
						};
					}
				};
			}
			if (id === "tinycolor2") {
				return function () {
					return {
						toRgb: function () { return { r: 0, g: 0, b: 0 }; }
					};
				};
			}
			if (id === "../../../common/CanvasChunkBounds.js") {
				return require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
			}
			if (id === "../../../common/CustomBrush.js" || id === "../../common/CustomBrush.js") {
				return require(path.join(root, "src", "common", "CustomBrush.js"));
			}
			if (id === "../../../common/CanvasChunkBounds.js" || id === "../../common/CanvasChunkBounds.js") return require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
		throw new Error("Unexpected require: " + id);
		}
	};
	vm.createContext(sandbox);
	vm.runInContext(source, sandbox, { filename: tiledCanvasPath });
	return sandbox.module.exports;
}

test("TiledCanvas.save limits concurrent chunk encoding and writes", async function () {
	const TiledCanvas = loadServerTiledCanvas();
	assert.equal(TiledCanvas.MAX_CONCURRENT_CHUNK_SAVES, 4);

	const tiledCanvas = Object.create(TiledCanvas.prototype);
	tiledCanvas.chunks = {};
	let live = 0;
	let maxLive = 0;
	let saved = 0;
	let callbackCount = 0;

	for (let i = 0; i < 10; i++) {
		const chunkX = String(Math.floor(i / 2));
		const chunkY = String(i % 2);
		tiledCanvas.chunks[chunkX] = tiledCanvas.chunks[chunkX] || {};
		tiledCanvas.chunks[chunkX][chunkY] = {
			canvas: {
				toBuffer: function (callback) {
					live++;
					if (live > maxLive) maxLive = live;
					setTimeout(function () {
						callback(null, Buffer.from("chunk-" + chunkX + "-" + chunkY));
					}, 5);
				}
			}
		};
	}

	await new Promise(function (resolve, reject) {
		TiledCanvas.prototype.save.call(tiledCanvas, function (err, data, x, y, done) {
			if (err) {
				reject(err);
				return;
			}
			assert.ok(data.length > 0);
			setTimeout(function () {
				saved++;
				live--;
				done();
			}, 5);
		}, function () {
			callbackCount++;
			resolve();
		});
	});

	assert.equal(saved, 10);
	assert.equal(callbackCount, 1);
	assert.ok(maxLive <= TiledCanvas.MAX_CONCURRENT_CHUNK_SAVES, "must respect the concurrency cap");
	assert.ok(maxLive > 1, "should still process chunks in parallel");
});

test("TiledCanvas.save calls back immediately when there are no chunks", function () {
	const TiledCanvas = loadServerTiledCanvas();
	const tiledCanvas = Object.create(TiledCanvas.prototype);
	tiledCanvas.chunks = { 0: { 0: "empty" } };
	let calls = 0;
	TiledCanvas.prototype.save.call(tiledCanvas, function () {
		throw new Error("saveFunction must not run for empty chunks");
	}, function () {
		calls++;
	});
	assert.equal(calls, 1);
});
