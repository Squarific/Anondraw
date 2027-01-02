"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const OverviewTiles = require("../src/server/imageServer/scripts/OverviewTiles.js");

function makeTempImages() {
	return fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-overview-"));
}

function writeBase(imagesDir, room, layerId, x, y, contents) {
	const folder = layerId ? path.join(imagesDir, room, "layer_" + layerId) : path.join(imagesDir, room);
	fs.mkdirSync(folder, { recursive: true });
	fs.writeFileSync(path.join(folder, x + "_" + y + ".png"), contents || ("chunk-" + x + "-" + y));
}

function requestTile(manager, params) {
	return new Promise(function (resolve, reject) {
		manager.requestTile(params.room, params.layer, params.level, params.x, params.y, function (err, result) {
			if (err) reject(err);
			else resolve(result);
		});
	});
}

async function waitForTile(manager, params, timeoutMs) {
	const started = Date.now();
	const limit = timeoutMs || 3000;
	for (;;) {
		const result = await requestTile(manager, params);
		if (result && result.state !== "pending") return result;
		if (Date.now() - started > limit) throw new Error("Timed out waiting for overview tile");
		await new Promise(function (resolve) { setTimeout(resolve, 5); });
	}
}

function makeRenderer() {
	return async function renderTile(inputs, output) {
		await fs.promises.mkdir(path.dirname(output), { recursive: true });
		const parts = inputs.map(function (input) {
			return input.qx + "," + input.qy + ":" + path.basename(input.path);
		}).sort();
		await fs.promises.writeFile(output, parts.join("|"));
	};
}

test("OverviewTiles builds and caches level 1 and level 2 tiles from base chunks", async function () {
	const imagesDir = makeTempImages();
	try {
		writeBase(imagesDir, "main", 0, 0, 0, "a");
		writeBase(imagesDir, "main", 0, 1, 0, "b");
		writeBase(imagesDir, "main", 0, 0, 1, "c");
		const manager = OverviewTiles.create({
			imagesDir: imagesDir,
			renderTile: makeRenderer()
		});

		const first = await requestTile(manager, { room: "main", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(first.state, "pending");
		const ready = await waitForTile(manager, { room: "main", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(ready.state, "ready");
		assert.ok(fs.existsSync(ready.path));
		const level1Body = fs.readFileSync(ready.path, "utf8");
		assert.match(level1Body, /0,0:0_0\.png/);
		assert.match(level1Body, /1,0:1_0\.png/);
		assert.match(level1Body, /0,1:0_1\.png/);

		const empty = await requestTile(manager, { room: "main", layer: 0, level: 1, x: 9, y: 9 });
		assert.equal(empty.state, "empty");

		const level2 = await waitForTile(manager, { room: "main", layer: 0, level: 2, x: 0, y: 0 });
		assert.equal(level2.state, "ready");
		const level2Body = fs.readFileSync(level2.path, "utf8");
		assert.match(level2Body, /0,0:0_0\.png/);

		assert.equal(OverviewTiles.MAX_LEVEL, 11);
		const level11 = await waitForTile(manager, { room: "main", layer: 0, level: 11, x: 0, y: 0 });
		assert.equal(level11.state, "ready");
		assert.match(fs.readFileSync(level11.path, "utf8"), /0,0:0_0\.png/);

		const stats = manager.getStats();
		assert.ok(stats.occupancyEntries >= 1);
		assert.ok(stats.activeRenders >= 0);
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});

test("OverviewTiles invalidates ancestor tiles when base chunks change", async function () {
	const imagesDir = makeTempImages();
	try {
		writeBase(imagesDir, "main", 0, 0, 0, "a");
		const manager = OverviewTiles.create({
			imagesDir: imagesDir,
			renderTile: makeRenderer()
		});

		const ready = await waitForTile(manager, { room: "main", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(ready.state, "ready");
		assert.ok(fs.existsSync(ready.path));

		writeBase(imagesDir, "main", 0, 0, 0, "updated");
		await manager.invalidateBaseChunks("main", 0, [{ x: 0, y: 0 }]);
		assert.equal(fs.existsSync(ready.path), false);

		const rebuilt = await waitForTile(manager, { room: "main", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(rebuilt.state, "ready");
		assert.match(fs.readFileSync(rebuilt.path, "utf8"), /0,0:0_0\.png/);

		writeBase(imagesDir, "main", 0, 2, 0, "new");
		await manager.invalidateBaseChunks("main", 0, [{ x: 2, y: 0 }]);
		const newTile = await waitForTile(manager, { room: "main", layer: 0, level: 1, x: 1, y: 0 });
		assert.equal(newTile.state, "ready");
		assert.match(fs.readFileSync(newTile.path, "utf8"), /0,0:2_0\.png/);
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});

test("OverviewTiles drops stale in-flight renders invalidated by a base chunk save", async function () {
	const imagesDir = makeTempImages();
	try {
		writeBase(imagesDir, "main", 0, 0, 0, "old");
		const renderer = makeRenderer();
		let releaseFirst;
		let firstStartedResolve;
		const firstStarted = new Promise(function (resolve) { firstStartedResolve = resolve; });
		const release = new Promise(function (resolve) { releaseFirst = resolve; });
		let renderCalls = 0;
		const manager = OverviewTiles.create({
			imagesDir: imagesDir,
			renderTile: async function (inputs, output) {
				renderCalls++;
				if (renderCalls === 1) {
					firstStartedResolve();
					await release;
				}
				await renderer(inputs, output);
			}
		});

		const params = { room: "main", layer: 0, level: 1, x: 0, y: 0 };
		const start = Date.now();
		while (renderCalls < 1) {
			if (Date.now() - start > 2000) throw new Error("Timed out waiting for render start");
			await requestTile(manager, params);
			await new Promise(function (resolve) { setTimeout(resolve, 5); });
		}
		await firstStarted;
		writeBase(imagesDir, "main", 0, 0, 0, "updated");
		await manager.invalidateBaseChunks("main", 0, [{ x: 0, y: 0 }]);
		releaseFirst();
		while (manager.getStats().inFlightTiles > 0) {
			await new Promise(function (resolve) { setTimeout(resolve, 5); });
		}
		const stalePath = path.join(imagesDir, "main", "overview_1", "layer_0", "0_0.png");
		assert.equal(fs.existsSync(stalePath), false, "stale in-flight tile must not persist after invalidation");

		const ready = await waitForTile(manager, params);
		assert.equal(ready.state, "ready");
		assert.match(fs.readFileSync(ready.path, "utf8"), /0,0:0_0\.png/);
		assert.ok(renderCalls >= 2);
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});

test("OverviewTiles limits concurrent occupancy scans and queues excess tile requests as pending", async function () {
	const imagesDir = makeTempImages();
	try {
		writeBase(imagesDir, "first", 0, 0, 0, "a");
		writeBase(imagesDir, "second", 0, 0, 0, "b");
		let releaseScan;
		const scanGate = new Promise(function (resolve) { releaseScan = resolve; });
		const realPromises = fs.promises;
		const fsPromises = {
			opendir: async function (dir) {
				await scanGate;
				return realPromises.opendir(dir);
			},
			stat: realPromises.stat.bind(realPromises),
			readFile: realPromises.readFile.bind(realPromises),
			writeFile: realPromises.writeFile.bind(realPromises),
			rename: realPromises.rename.bind(realPromises),
			mkdir: realPromises.mkdir.bind(realPromises),
			unlink: realPromises.unlink.bind(realPromises)
		};
		const manager = OverviewTiles.create({
			imagesDir: imagesDir,
			fsPromises: fsPromises,
			renderTile: makeRenderer(),
			maxActiveScans: 1
		});

		const first = await requestTile(manager, { room: "first", layer: 0, level: 1, x: 0, y: 0 });
		const second = await requestTile(manager, { room: "second", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(first.state, "pending");
		assert.equal(second.state, "pending");
		assert.equal(manager.getStats().activeScans, 1);
		assert.equal(manager.getStats().occupancyEntries, 1);

		releaseScan();
		const readyFirst = await waitForTile(manager, { room: "first", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(readyFirst.state, "ready");
		assert.equal(manager.getStats().activeScans, 0);
		const readySecond = await waitForTile(manager, { room: "second", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(readySecond.state, "ready");
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});

test("OverviewTiles bounds work per root tile and eventually builds larger pyramids", async function () {
	const imagesDir = makeTempImages();
	try {
		writeBase(imagesDir, "main", 0, 0, 0, "a");
		writeBase(imagesDir, "main", 0, 2, 0, "b");
		writeBase(imagesDir, "main", 0, 0, 2, "c");
		writeBase(imagesDir, "main", 0, 2, 2, "d");
		const manager = OverviewTiles.create({
			imagesDir: imagesDir,
			renderTile: makeRenderer(),
			maxTilesPerRoot: 2
		});
		const ready = await waitForTile(manager, { room: "main", layer: 0, level: 2, x: 0, y: 0 }, 5000);
		assert.equal(ready.state, "ready");
		const body = fs.readFileSync(ready.path, "utf8");
		assert.match(body, /0,0:0_0\.png|1,0:1_0\.png/);
		assert.ok(manager.getStats().queuedRenders <= 256);
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});

test("OverviewTiles loads render inputs concurrently", async function () {
	const imagesDir = makeTempImages();
	try {
		for (let y = 0; y < 2; y++) {
			for (let x = 0; x < 2; x++) writeBase(imagesDir, "main", 0, x, y, "chunk-" + x + "-" + y);
		}
		let active = 0;
		let maxActive = 0;
		const fakeCanvas = {
			createCanvas: function () {
				return {
					getContext: function () {
						return { imageSmoothingEnabled: false, drawImage: function () {} };
					},
					toBuffer: function () { return Buffer.from("fake-png"); }
				};
			},
			loadImage: async function () {
				active++;
				maxActive = Math.max(maxActive, active);
				await new Promise(function (resolve) { setTimeout(resolve, 20); });
				active--;
				return { width: 1024, height: 1024 };
			}
		};
		const manager = OverviewTiles.create({ imagesDir: imagesDir, Canvas: fakeCanvas });
		const ready = await waitForTile(manager, { room: "main", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(ready.state, "ready");
		assert.equal(fs.readFileSync(ready.path, "utf8"), "fake-png");
		assert.ok(maxActive >= 2, "expected parallel loadImage calls, got " + maxActive);
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});

test("OverviewTiles serves existing tiles without scanning room occupancy", async function () {
	const imagesDir = makeTempImages();
	try {
		const folder = path.join(imagesDir, "main", "overview_1", "layer_0");
		fs.mkdirSync(folder, { recursive: true });
		const tilePath = path.join(folder, "5_5.png");
		fs.writeFileSync(tilePath, "preexisting-tile");
		const manager = OverviewTiles.create({ imagesDir: imagesDir, renderTile: makeRenderer() });
		const result = await requestTile(manager, { room: "main", layer: 0, level: 1, x: 5, y: 5 });
		assert.equal(result.state, "ready");
		assert.equal(result.path, tilePath);
		assert.equal(manager.getStats().occupancyEntries, 0);
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});

test("OverviewTiles validates requests and handles missing rooms as empty", async function () {
	const imagesDir = makeTempImages();
	try {
		const manager = OverviewTiles.create({
			imagesDir: imagesDir,
			renderTile: makeRenderer()
		});
		assert.equal((await requestTile(manager, { room: "bad room", layer: 0, level: 1, x: 0, y: 0 })).state, "empty");
		assert.equal((await requestTile(manager, { room: "main", layer: 0, level: 0, x: 0, y: 0 })).state, "empty");
		assert.equal((await requestTile(manager, { room: "main", layer: 0, level: 99, x: 0, y: 0 })).state, "empty");
		assert.equal((await requestTile(manager, { room: "main", layer: 0, level: 1, x: 0.5, y: 0 })).state, "empty");
		const empty = await waitForTile(manager, { room: "main", layer: 0, level: 1, x: 0, y: 0 });
		assert.equal(empty.state, "empty");
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});
