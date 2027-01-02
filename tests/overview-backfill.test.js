"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const OverviewBackfill = require("../src/server/imageServer/scripts/OverviewBackfill.js");
const OverviewBackfillStatus = require("../src/server/imageServer/scripts/OverviewBackfillStatus.js");

function makeTempDir(prefix) {
	return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeBase(imagesDir, room, layerId, x, y, contents) {
	const folder = layerId ? path.join(imagesDir, room, "layer_" + layerId) : path.join(imagesDir, room);
	fs.mkdirSync(folder, { recursive: true });
	fs.writeFileSync(path.join(folder, x + "_" + y + ".png"), contents || ("chunk-" + x + "-" + y));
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

function shardArgs(imagesDir, statusDir, workerIndex) {
	return {
		room: "main",
		imagesDir: imagesDir,
		statusDir: statusDir,
		levelMin: 1,
		levelMax: 3,
		workerIndex: workerIndex,
		workerCount: 2,
		batchSize: 2,
		statusIntervalMs: 60000,
		renderTile: makeRenderer(),
		log: function () {}
	};
}

function writtenTile(imagesDir, layerId, level, x, y) {
	return path.join(imagesDir, "main", "overview_" + level, "layer_" + layerId, x + "_" + y + ".png");
}

test("overview backfill parses CLI options and partitions tiles deterministically", function () {
	const options = OverviewBackfill.parseArgs([
		"--room", "main",
		"--levels", "1-8",
		"--workers", "2",
		"--worker", "1",
		"--images-dir", "./images",
		"--status-dir", "./status",
		"--batch-size", "2"
	]);
	assert.equal(options.room, "main");
	assert.equal(options.levelMin, 1);
	assert.equal(options.levelMax, 8);
	assert.equal(options.workerCount, 2);
	assert.equal(options.workerIndex, 1);
	assert.equal(options.batchSize, 2);
	assert.equal(OverviewBackfill.parseArgs(["--levels", "1-11"]).levelMax, 11);
	assert.throws(function () { OverviewBackfill.parseArgs(["--levels", "0-2"]); });
	assert.throws(function () { OverviewBackfill.parseArgs(["--levels", "1-12"]); });
	assert.throws(function () { OverviewBackfill.parseArgs(["--worker", "2", "--workers", "2"]); });

	// All descendants of the same level-max ancestor stay on one worker.
	const ancestorForTile = function (level, x, y) {
		const scale = Math.pow(2, 8 - level);
		return OverviewBackfill.shardForTile(0, 8, Math.floor(x / scale), Math.floor(y / scale), 8, 3);
	};
	assert.equal(ancestorForTile(1, 3, 5), OverviewBackfill.shardForTile(0, 1, 3, 5, 8, 3));
	assert.equal(ancestorForTile(1, 3, 5), OverviewBackfill.shardForTile(0, 4, 1, 1, 8, 3));
	const seen = new Set();
	for (let x = -12; x <= 12; x++) {
		for (let y = -12; y <= 12; y++) {
			const shard = OverviewBackfill.shardForTile(0, 1, x, y, 8, 3);
			assert.ok(shard >= 0 && shard < 3);
			seen.add(shard);
		}
	}
	assert.equal(seen.size, 3);
});

test("overview backfill generates all pyramid levels across workers and records completed status", async function () {
	const imagesDir = makeTempDir("anondraw-backfill-images-");
	const statusDir = makeTempDir("anondraw-backfill-status-");
	try {
		writeBase(imagesDir, "main", 0, 0, 0);
		writeBase(imagesDir, "main", 0, 1, 0);
		writeBase(imagesDir, "main", 0, 0, 1);
		writeBase(imagesDir, "main", 0, 2, 0);
		writeBase(imagesDir, "main", 2, 0, 0);

		const results = await Promise.all([
			OverviewBackfill.run(shardArgs(imagesDir, statusDir, 0)),
			OverviewBackfill.run(shardArgs(imagesDir, statusDir, 1))
		]);
		assert.equal(results.length, 2);
		assert.equal(fs.existsSync(writtenTile(imagesDir, 0, 1, 0, 0)), true);
		assert.equal(fs.existsSync(writtenTile(imagesDir, 0, 1, 1, 0)), true);
		assert.equal(fs.existsSync(writtenTile(imagesDir, 0, 2, 0, 0)), true);
		assert.equal(fs.existsSync(writtenTile(imagesDir, 0, 3, 0, 0)), true);
		assert.equal(fs.existsSync(writtenTile(imagesDir, 2, 1, 0, 0)), true);
		assert.equal(fs.existsSync(writtenTile(imagesDir, 2, 3, 0, 0)), true);

		const status = await OverviewBackfillStatus.readStatus(statusDir, {
			isProcessAlive: function () { return false; }
		});
		assert.equal(status.state, "completed");
		assert.equal(status.room, "main");
		assert.equal(status.workerCount, 2);
		assert.equal(status.reportedWorkers, 2);
		assert.equal(status.total, status.done);
		assert.equal(status.percent, 100);
		assert.equal(status.remaining, 0);
		assert.equal(status.failed, 0);
		assert.equal(status.total, 7);
		let levelTotal = 0;
		for (const key of Object.keys(status.byLevel)) levelTotal += status.byLevel[key].total;
		assert.equal(levelTotal, status.total);

		// Rerunning resumes: one deleted tile is regenerated, everything else is skipped.
		fs.unlinkSync(writtenTile(imagesDir, 0, 2, 0, 0));
		await Promise.all([
			OverviewBackfill.run(shardArgs(imagesDir, statusDir, 0)),
			OverviewBackfill.run(shardArgs(imagesDir, statusDir, 1))
		]);
		assert.equal(fs.existsSync(writtenTile(imagesDir, 0, 2, 0, 0)), true);
		const resumed = await OverviewBackfillStatus.readStatus(statusDir, {
			isProcessAlive: function () { return false; }
		});
		assert.equal(resumed.state, "completed");
		assert.equal(resumed.total, status.total);
		assert.equal(resumed.existing, status.total - 1);
		assert.equal(resumed.generated, 1);
		assert.equal(resumed.done, status.total);
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
		fs.rmSync(statusDir, { recursive: true, force: true });
	}
});

test("overview tile rate limits allow normal zoom and pan bursts", function () {
	const source = fs.readFileSync(path.join(__dirname, "..", "src", "server", "imageServer", "imageserver.js"), "utf8");
	const match = /overviewTileLimiters[\s\S]*?perIpMax:\s*(\d+)[\s\S]*?globalMax:\s*(\d+)/.exec(source);
	assert.ok(match, "overview tile limiter config should exist");
	assert.ok(Number(match[1]) >= 5000, "per-IP overview tile burst limit is too low: " + match[1]);
	assert.ok(Number(match[2]) >= 25000, "global overview tile burst limit is too low: " + match[2]);
});

test("overview backfill status aggregate reports running progress, ETA and stale workers", async function () {
	const statusDir = makeTempDir("anondraw-backfill-status-");
	try {
		const now = Date.parse("2027-01-01T12:01:00.000Z");
		const status = OverviewBackfillStatus.aggregateStatuses([
			{
				state: "running",
				room: "main",
				levelMin: 1,
				levelMax: 8,
				workerIndex: 0,
				workerCount: 2,
				pid: 111,
				startedAt: "2027-01-01T12:00:00.000Z",
				workStartedAt: "2027-01-01T12:00:05.000Z",
				updatedAt: "2027-01-01T12:00:55.000Z",
				currentLevel: 1,
				assignedTotal: 100,
				existing: 5,
				generated: 15,
				done: 0,
				failed: 0,
				byLevel: { "1": { total: 100, existing: 5, generated: 15, done: 0, failed: 0 } }
			},
			{
				state: "completed",
				room: "main",
				levelMin: 1,
				levelMax: 8,
				workerIndex: 1,
				workerCount: 2,
				pid: 222,
				startedAt: "2027-01-01T12:00:01.000Z",
				workStartedAt: "2027-01-01T12:00:06.000Z",
				updatedAt: "2027-01-01T12:00:30.000Z",
				currentLevel: null,
				assignedTotal: 50,
				existing: 0,
				generated: 50,
				done: 50,
				failed: 0,
				byLevel: { "1": { total: 50, existing: 0, generated: 50, done: 50, failed: 0 } }
			}
		], {
			nowMs: now,
			isProcessAlive: function (pid) { return pid === 111; }
		});
		assert.equal(status.state, "running");
		assert.equal(status.aliveWorkers, 1);
		assert.equal(status.total, 150);
		assert.equal(status.done, 70);
		assert.equal(status.remaining, 80);
		assert.equal(status.percent, 46.67);
		assert.equal(status.byLevel["1"].done, 70);
		assert.ok(status.ratePerMinute > 0);
		assert.ok(status.etaSeconds > 0);
		assert.equal(status.workers[0].processAlive, true);

		const stale = OverviewBackfillStatus.aggregateStatuses([
			{
				state: "running",
				room: "main",
				workerIndex: 0,
				workerCount: 1,
				pid: 333,
				startedAt: "2027-01-01T12:00:00.000Z",
				updatedAt: "2027-01-01T12:00:10.000Z",
				assignedTotal: 10,
				existing: 0,
				generated: 2,
				done: 2,
				failed: 0
			}
		], {
			nowMs: now,
			isProcessAlive: function () { return false; }
		});
		assert.equal(stale.state, "stale");
		assert.equal(stale.aliveWorkers, 0);
		assert.equal(stale.staleWorkers, 1);
		assert.equal(stale.workers[0].state, "stale");

		const idle = await OverviewBackfillStatus.readStatus(path.join(statusDir, "missing"));
		assert.equal(idle.state, "idle");

		fs.writeFileSync(path.join(statusDir, "worker-0-of-1.json"), "{bad json");
		const ignored = await OverviewBackfillStatus.readStatus(statusDir);
		assert.equal(ignored.state, "idle");

		const protocols = fs.readFileSync(path.join(__dirname, "..", "docs", "protocols.md"), "utf8");
		assert.match(protocols, /\/overview-backfill-status/);
		assert.match(protocols, /BackfillOverviewTiles\.js/);
	} finally {
		fs.rmSync(statusDir, { recursive: true, force: true });
	}
});
