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
