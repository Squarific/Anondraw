"use strict";

var fs = require("fs");
var path = require("path");
var OverviewTiles = require("./OverviewTiles.js");
var OverviewBackfillStatus = require("./OverviewBackfillStatus.js");

var DEFAULT_STATUS_DIR = OverviewBackfillStatus.resolveDefaultStatusDir("./images");

function parseInteger(value, name) {
	var parsed = parseInt(value, 10);
	if (!isFinite(parsed) || String(parsed) !== String(value).trim()) {
		throw new Error("Invalid value for " + name + ": " + value);
	}
	return parsed;
}

function parseLevelRange(value) {
	if (value === undefined || value === null || value === "") {
		return { levelMin: 1, levelMax: OverviewTiles.MAX_LEVEL };
	}
	var match = /^(\d+)(?:-(\d+))?$/.exec(String(value).trim());
	if (!match) throw new Error("Invalid level range: " + value);
	var levelMin = parseInt(match[1], 10);
	var levelMax = match[2] === undefined ? levelMin : parseInt(match[2], 10);
	if (levelMin < 1 || levelMax > OverviewTiles.MAX_LEVEL || levelMin > levelMax) {
		throw new Error("Level range must be within 1-" + OverviewTiles.MAX_LEVEL + ": " + value);
	}
	return { levelMin: levelMin, levelMax: levelMax };
}

function parseArgs(argv) {
	var options = {
		room: "main",
		levelMin: 1,
		levelMax: OverviewTiles.MAX_LEVEL,
		workerIndex: 0,
		workerCount: 1,
		imagesDir: "./images",
		statusDir: DEFAULT_STATUS_DIR,
		batchSize: 2,
		maxConcurrentRenders: 2,
		statusIntervalMs: 1000
	};
	var args = Array.isArray(argv) ? argv.slice() : [];
	for (var i = 0; i < args.length; i++) {
		var arg = args[i];
		if (!arg || arg.indexOf("--") !== 0) throw new Error("Unexpected argument: " + arg);
		var key = arg.slice(2);
		var value;
		var equals = key.indexOf("=");
		if (equals !== -1) {
			value = key.slice(equals + 1);
			key = key.slice(0, equals);
		} else {
			value = args[++i];
			if (value === undefined) throw new Error("Missing value for --" + key);
		}
		if (key === "room") options.room = value;
		else if (key === "levels") {
			var range = parseLevelRange(value);
			options.levelMin = range.levelMin;
			options.levelMax = range.levelMax;
		}
		else if (key === "workers") options.workerCount = parseInteger(value, "--workers");
		else if (key === "worker" || key === "worker-index") options.workerIndex = parseInteger(value, "--" + key);
		else if (key === "images-dir") options.imagesDir = value;
		else if (key === "status-dir") options.statusDir = value;
		else if (key === "batch-size") options.batchSize = parseInteger(value, "--batch-size");
		else if (key === "max-renders") options.maxConcurrentRenders = parseInteger(value, "--max-renders");
		else if (key === "status-interval-ms") options.statusIntervalMs = parseInteger(value, "--status-interval-ms");
		else throw new Error("Unknown option: --" + key);
	}
	if (!options.room) throw new Error("Room is required");
	if (options.workerCount < 1) throw new Error("--workers must be at least 1");
	if (options.workerIndex < 0 || options.workerIndex >= options.workerCount) {
		throw new Error("--worker-index must be between 0 and workers - 1");
	}
	if (options.batchSize < 1) throw new Error("--batch-size must be at least 1");
	if (options.maxConcurrentRenders < 1) throw new Error("--max-renders must be at least 1");
	if (options.statusIntervalMs < 1) throw new Error("--status-interval-ms must be at least 1");
	return options;
}

function shardForTile(layerId, level, x, y, levelMax, workerCount) {
	if (workerCount <= 1) return 0;
	var scale = Math.pow(2, levelMax - level);
	var ancestorX = Math.floor(x / scale);
	var ancestorY = Math.floor(y / scale);
	var hash = (Math.imul(ancestorX | 0, 73856093) ^ Math.imul(ancestorY | 0, 19349663)) >>> 0;
	hash = (hash ^ Math.imul((layerId + 1) | 0, 83492791)) >>> 0;
	return hash % workerCount;
}

async function discoverLayers(fsPromises, imagesDir, room) {
	var layers = [0];
	var entries = await fsPromises.readdir(path.join(imagesDir, room), { withFileTypes: true });
	for (var i = 0; i < entries.length; i++) {
		var entry = entries[i];
		if (!entry.isDirectory()) continue;
		var match = /^layer_(\d+)$/.exec(entry.name);
		if (!match) continue;
		var layerId = parseInt(match[1], 10);
		if (layers.indexOf(layerId) === -1) layers.push(layerId);
	}
	layers.sort(function (a, b) { return a - b; });
	return layers;
}

async function readExistingTileNames(fsPromises, imagesDir, room, layerId, level) {
	var folder = path.join(imagesDir, room, "overview_" + level, "layer_" + layerId);
	var names;
	try {
		names = await fsPromises.readdir(folder);
	} catch (e) {
		if (e && e.code === "ENOENT") return new Set();
		throw e;
	}
	var existing = new Set();
	for (var i = 0; i < names.length; i++) {
		if (/^-?\d+_-?\d+\.png$/.test(names[i])) existing.add(names[i]);
	}
	return existing;
}

function makeStatus(options, now) {
	return {
		state: "scanning",
		room: options.room,
		levelMin: options.levelMin,
		levelMax: options.levelMax,
		workerIndex: options.workerIndex,
		workerCount: options.workerCount,
		pid: process.pid,
		startedAt: new Date(now).toISOString(),
		workStartedAt: null,
		updatedAt: new Date(now).toISOString(),
		currentLevel: null,
		assignedTotal: 0,
		existing: 0,
		generated: 0,
		done: 0,
		failed: 0,
		remaining: 0,
		byLevel: {}
	};
}

async function run(options) {
	options = options || {};
	var fsPromises = options.fsPromises || fs.promises;
	var imagesDir = options.imagesDir || "./images";
	var statusDir = options.statusDir || DEFAULT_STATUS_DIR;
	var room = options.room || "main";
	var levelMin = Number.isInteger(options.levelMin) ? options.levelMin : 1;
	var levelMax = Number.isInteger(options.levelMax) ? options.levelMax : OverviewTiles.MAX_LEVEL;
	var workerIndex = Number.isInteger(options.workerIndex) ? options.workerIndex : 0;
	var workerCount = Number.isInteger(options.workerCount) ? options.workerCount : 1;
	var batchSize = Number.isInteger(options.batchSize) && options.batchSize > 0 ? options.batchSize : 2;
	var statusIntervalMs = Number.isInteger(options.statusIntervalMs) && options.statusIntervalMs > 0 ? options.statusIntervalMs : 1000;
	var log = typeof options.log === "function" ? options.log : console.log.bind(console);
	var statusPath = path.join(statusDir, "worker-" + workerIndex + "-of-" + workerCount + ".json");
	var status = makeStatus({ room: room, levelMin: levelMin, levelMax: levelMax, workerIndex: workerIndex, workerCount: workerCount }, Date.now());
	var lastStatusWrite = 0;
	var lastProgressLog = 0;

	async function writeStatus() {
		status.updatedAt = new Date().toISOString();
		status.done = status.existing + status.generated;
		status.remaining = Math.max(0, status.assignedTotal - status.done);
		await fsPromises.mkdir(statusDir, { recursive: true });
		var temp = statusPath + ".tmp-" + process.pid + "-" + Math.random().toString(36).slice(2);
		await fsPromises.writeFile(temp, JSON.stringify(status));
		await fsPromises.rename(temp, statusPath);
		lastStatusWrite = Date.now();
	}

	var manager = OverviewTiles.create({
		imagesDir: imagesDir,
		fsPromises: fsPromises,
		Canvas: options.Canvas || null,
		renderTile: options.renderTile,
		maxLevel: levelMax,
		maxConcurrentRenders: Number.isInteger(options.maxConcurrentRenders) ? options.maxConcurrentRenders : 2,
		log: log
	});

	try {
		await writeStatus();
		log("[overview-backfill " + workerIndex + "/" + workerCount + "] scanning " + room + " levels " + levelMin + "-" + levelMax);

		var layers = Array.isArray(options.layers) ? options.layers.slice() : await discoverLayers(fsPromises, imagesDir, room);
		var tasksByKey = new Map();
		for (var li = 0; li < layers.length; li++) {
			var layerId = layers[li];
			for (var level = levelMin; level <= levelMax; level++) {
				var key = level + ":" + layerId;
				var levelInfo = status.byLevel[String(level)] || (status.byLevel[String(level)] = { total: 0, existing: 0, generated: 0, done: 0, failed: 0 });
				var occupied = await manager.getOccupiedTiles(room, layerId, level);
				var existingNames = await readExistingTileNames(fsPromises, imagesDir, room, layerId, level);
				var missing = [];
				for (var ti = 0; ti < occupied.length; ti++) {
					var tile = occupied[ti];
					var x = tile[0];
					var y = tile[1];
					if (shardForTile(layerId, level, x, y, levelMax, workerCount) !== workerIndex) continue;
					status.assignedTotal++;
					levelInfo.total++;
					if (existingNames.has(x + "_" + y + ".png")) {
						status.existing++;
						levelInfo.existing++;
					} else {
						missing.push([x, y]);
					}
				}
				if (missing.length) tasksByKey.set(key, missing);
				levelInfo.done = levelInfo.existing + levelInfo.generated;
				if (occupied.length || existingNames.size) {
					log("[overview-backfill " + workerIndex + "/" + workerCount + "] scanned " + room + " layer " + layerId + " level " + level + ": " + levelInfo.total + " assigned (" + levelInfo.existing + " existing)");
				}
			}
		}
		status.done = status.existing;
		status.remaining = Math.max(0, status.assignedTotal - status.done);
		status.state = "running";
		status.workStartedAt = new Date().toISOString();
		await writeStatus();
		log("[overview-backfill " + workerIndex + "/" + workerCount + "] starting: " + status.existing + "/" + status.assignedTotal + " tiles already exist, " + status.remaining + " to generate");

		for (var workLevel = levelMin; workLevel <= levelMax; workLevel++) {
			for (var workLayerIndex = 0; workLayerIndex < layers.length; workLayerIndex++) {
				var workLayer = layers[workLayerIndex];
				var workKey = workLevel + ":" + workLayer;
				var list = tasksByKey.get(workKey);
				if (!list || !list.length) continue;
				status.currentLevel = workLevel;
				await writeStatus();
				var levelStats = status.byLevel[String(workLevel)];
				for (var start = 0; start < list.length; start += batchSize) {
					var batch = list.slice(start, start + batchSize);
					await Promise.all(batch.map(async function (coords) {
						try {
							await manager.buildTile(room, workLayer, workLevel, coords[0], coords[1]);
							status.generated++;
							levelStats.generated++;
						} catch (err) {
							status.failed++;
							levelStats.failed++;
							log("[overview-backfill " + workerIndex + "/" + workerCount + "] tile failed " + room + " layer " + workLayer + " level " + workLevel + " " + coords[0] + "_" + coords[1] + ": " + (err && err.message ? err.message : err));
						}
					}));
					levelStats.done = levelStats.existing + levelStats.generated;
					status.done = status.existing + status.generated;
					status.remaining = Math.max(0, status.assignedTotal - status.done);
					var now = Date.now();
					if (now - lastStatusWrite >= statusIntervalMs) await writeStatus();
					if (now - lastProgressLog >= 60000) {
						lastProgressLog = now;
						log("[overview-backfill " + workerIndex + "/" + workerCount + "] " + status.done + "/" + status.assignedTotal + " tiles (" + (status.assignedTotal ? Math.round(status.done / status.assignedTotal * 1000) / 10 : 0) + "%), level " + workLevel + ", failed " + status.failed);
					}
				}
				await writeStatus();
			}
		}

		status.currentLevel = null;
		status.state = status.failed > 0 ? "completed_with_errors" : "completed";
		status.done = status.existing + status.generated;
		status.remaining = Math.max(0, status.assignedTotal - status.done);
		await writeStatus();
		log("[overview-backfill " + workerIndex + "/" + workerCount + "] finished: " + status.done + "/" + status.assignedTotal + " tiles, generated " + status.generated + ", failed " + status.failed);
		return status;
	} catch (err) {
		status.state = "failed";
		status.error = err && err.message ? err.message : String(err);
		try {
			await writeStatus();
		} catch (writeErr) {}
		throw err;
	}
}

module.exports = {
	DEFAULT_STATUS_DIR: DEFAULT_STATUS_DIR,
	parseArgs: parseArgs,
	parseLevelRange: parseLevelRange,
	shardForTile: shardForTile,
	readExistingTileNames: readExistingTileNames,
	run: run
};
