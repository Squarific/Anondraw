"use strict";

// Server-side overview tile pyramid.
//
// Level 0 is a normal 1024px chunk. Overview level L (1..MAX_LEVEL) is a
// 256px PNG covering a 2^L x 2^L square of level-0 chunks. Tiles are built
// lazily on request from their four children and cached under the room's
// image folder. Base chunk changes invalidate only the affected ancestor
// tiles.

var path = require("path");
var RoomValidation = require("../../../common/RoomValidation.js");
var ChunkFile = require("./ChunkFile.js");

var TILE_SIZE = 256;
var MAX_LEVEL = 11;
var MAX_OCCUPANCY_ENTRIES = 6;
var DEFAULT_MAX_ACTIVE_SCANS = 2;
var DEFAULT_MAX_ROOT_QUEUE = 128;
var DEFAULT_MAX_RENDER_QUEUE = 256;
var DEFAULT_MAX_TILES_PER_ROOT = 256;
var MAX_TRACKED_TILE_GENERATIONS = 10000;
var POWERS = [];
for (var powerIndex = 0; powerIndex <= MAX_LEVEL; powerIndex++) {
	POWERS.push(Math.pow(2, powerIndex));
}

function immediate() {
	return new Promise(function (resolve) { setImmediate(resolve); });
}

function isValidRoom(room) {
	return RoomValidation.isValidRoomName(room);
}

function createOverviewTiles(options) {
	options = options || {};
	var fs = options.fs || require("fs");
	var fsPromises = options.fsPromises || fs.promises || require("fs").promises;
	var CanvasImpl = options.Canvas || null;
	var rootDir = options.imagesDir || "./images";
	var maxLevel = typeof options.maxLevel === "number" ? options.maxLevel : MAX_LEVEL;
	var tileSize = typeof options.tileSize === "number" ? options.tileSize : TILE_SIZE;
	var maxConcurrentRenders = typeof options.maxConcurrentRenders === "number" ? options.maxConcurrentRenders : 2;
	var maxActiveScans = typeof options.maxActiveScans === "number" && options.maxActiveScans > 0 ? options.maxActiveScans : DEFAULT_MAX_ACTIVE_SCANS;
	var maxRootQueue = typeof options.maxRootQueue === "number" && options.maxRootQueue > 0 ? options.maxRootQueue : DEFAULT_MAX_ROOT_QUEUE;
	var maxRenderQueue = typeof options.maxRenderQueue === "number" && options.maxRenderQueue > 0 ? options.maxRenderQueue : DEFAULT_MAX_RENDER_QUEUE;
	var maxTilesPerRoot = typeof options.maxTilesPerRoot === "number" && options.maxTilesPerRoot > 0 ? options.maxTilesPerRoot : DEFAULT_MAX_TILES_PER_ROOT;
	var customRender = typeof options.renderTile === "function" ? options.renderTile : null;
	var log = typeof options.log === "function" ? options.log : console.log.bind(console);

	var occupancyCache = new Map();
	var occupancyOrder = [];
	var inFlight = new Map();
	var renderQueue = [];
	var renderActive = 0;
	var rootQueue = [];
	var activeRoots = 0;
	var rootQueued = new Set();
	var MAX_ACTIVE_ROOTS = 2;
	var activeScans = 0;
	var tileGenerations = new Map();
	var activeTileOutputs = new Set();
	var invalidatingTiles = new Set();

	function tileSizeForLevel(level) {
		return Math.pow(2, level);
	}

	function bumpTileGeneration(file) {
		var key = path.resolve(file);
		var next = (tileGenerations.get(key) || 0) + 1;
		tileGenerations.delete(key);
		tileGenerations.set(key, next);
		while (tileGenerations.size > MAX_TRACKED_TILE_GENERATIONS) {
			var evicted = false;
			for (var oldKey of tileGenerations.keys()) {
				if (activeTileOutputs.has(oldKey) || invalidatingTiles.has(oldKey)) continue;
				tileGenerations.delete(oldKey);
				evicted = true;
				break;
			}
			if (!evicted) break;
		}
	}

	function currentTileGeneration(file) {
		return tileGenerations.get(path.resolve(file)) || 0;
	}

	function baseFolder(room, layerId) {
		if (!layerId) return path.join(rootDir, room);
		return path.join(rootDir, room, "layer_" + layerId);
	}

	function basePath(room, layerId, x, y) {
		return path.join(baseFolder(room, layerId), x + "_" + y + ".png");
	}

	function overviewPath(room, layerId, level, x, y) {
		return path.join(rootDir, room, "overview_" + level, "layer_" + layerId, x + "_" + y + ".png");
	}

	function addBaseToSets(sets, x, y) {
		for (var level = 1; level <= maxLevel; level++) {
			var div = POWERS[level];
			sets[level].add(Math.floor(x / div) + ":" + Math.floor(y / div));
		}
	}

	function isOccupied(entry, level, x, y) {
		if (!entry || entry.status !== "ready" || !entry.sets || !entry.sets[level]) return false;
		return entry.sets[level].has(x + ":" + y);
	}

	function evictOccupancyCache() {
		while (occupancyCache.size > MAX_OCCUPANCY_ENTRIES) {
			var removed = false;
			for (var k = 0; k < occupancyOrder.length; k++) {
				var key = occupancyOrder[k];
				var entry = occupancyCache.get(key);
				if (!entry || entry.status === "building") continue;
				// Main is the public hub and is far larger than other rooms;
				// keeping its occupancy sets resident avoids repeated full scans.
				if (key === "main|0" || key === "main|2") continue;
				occupancyCache.delete(key);
				occupancyOrder.splice(k, 1);
				removed = true;
				break;
			}
			if (!removed) break;
		}
	}

	async function scanBaseFolder(room, layerId, entry) {
		var sets = [null];
		for (var level = 1; level <= maxLevel; level++) sets[level] = new Set();
		var folder = baseFolder(room, layerId);
		try {
			if (typeof fsPromises.opendir === "function") {
				var dir = await fsPromises.opendir(folder);
				var processed = 0;
				for await (var dirent of dir) {
					if (!dirent || (typeof dirent.isFile === "function" && !dirent.isFile())) continue;
					var name = typeof dirent === "string" ? dirent : dirent.name;
					var match = /^(-?\d+)_(-?\d+)\.png$/.exec(name);
					if (!match) continue;
					addBaseToSets(sets, parseInt(match[1], 10), parseInt(match[2], 10));
					processed++;
					if ((processed & 1023) === 0) await immediate();
				}
			} else {
				var names = await fsPromises.readdir(folder);
				for (var index = 0; index < names.length; index++) {
					var fileName = names[index];
					var fileMatch = /^(-?\d+)_(-?\d+)\.png$/.exec(fileName);
					if (!fileMatch) continue;
					addBaseToSets(sets, parseInt(fileMatch[1], 10), parseInt(fileMatch[2], 10));
					if ((index & 1023) === 0) await immediate();
				}
			}
		} catch (e) {
			if (!e || e.code !== "ENOENT") {
				entry.status = "error";
				entry.error = e;
				return;
			}
		}

		if (Array.isArray(entry.pending)) {
			for (var pendingIndex = 0; pendingIndex < entry.pending.length; pendingIndex++) {
				var pending = entry.pending[pendingIndex];
				addBaseToSets(sets, pending[0], pending[1]);
			}
			entry.pending = null;
		}
		entry.sets = sets;
		entry.status = "ready";
		entry.promise = null;
	}

	function getOccupancy(room, layerId) {
		var cacheKey = room + "|" + layerId;
		var entry = occupancyCache.get(cacheKey);
		if (entry) {
			entry.lastUsed = Date.now();
			return entry;
		}
		if (activeScans >= maxActiveScans) return null;
		entry = {
			status: "building",
			sets: null,
			pending: [],
			lastUsed: Date.now(),
			promise: null,
			error: null
		};
		occupancyCache.set(cacheKey, entry);
		occupancyOrder.push(cacheKey);
		evictOccupancyCache();
		activeScans++;
		entry.promise = scanBaseFolder(room, layerId, entry).catch(function (err) {
			entry.status = "error";
			entry.error = err;
			entry.promise = null;
		});
		entry.promise.then(function () {
			activeScans = Math.max(0, activeScans - 1);
		}, function () {
			activeScans = Math.max(0, activeScans - 1);
		});
		return entry;
	}

	function noteBaseChunks(room, layerId, chunks) {
		var cacheKey = room + "|" + layerId;
		var entry = occupancyCache.get(cacheKey);
		if (!entry || !Array.isArray(chunks) || !chunks.length) return;
		if (entry.status === "ready") {
			for (var k = 0; k < chunks.length; k++) addBaseToSets(entry.sets, chunks[k].x, chunks[k].y);
		} else if (entry.status === "building") {
			if (!Array.isArray(entry.pending)) entry.pending = [];
			for (var j = 0; j < chunks.length; j++) entry.pending.push([chunks[j].x, chunks[j].y]);
		}
	}

	async function fileExists(file) {
		try {
			var stat = await fsPromises.stat(file);
			return !!stat;
		} catch (e) {
			return false;
		}
	}

	async function fileExistsNonEmpty(file) {
		try {
			var stat = await fsPromises.stat(file);
			return !!stat && stat.size > 0;
		} catch (e) {
			return false;
		}
	}

	async function writeAtomic(output, bytes) {
		await fsPromises.mkdir(path.dirname(output), { recursive: true });
		var tmp = output + ".tmp-" + process.pid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2);
		await fsPromises.writeFile(tmp, bytes);
		await fsPromises.rename(tmp, output);
	}

	function pumpRender() {
		while (renderActive < maxConcurrentRenders && renderQueue.length > 0) {
			var job = renderQueue.shift();
			renderActive++;
			renderTile(job.inputs, job.output).then(function () {
				job.resolve();
			}, function (err) {
				job.reject(err);
			}).finally(function () {
				renderActive--;
				pumpRender();
			});
		}
	}

	function queueRender(inputs, output) {
		return new Promise(function (resolve, reject) {
			if (renderQueue.length >= maxRenderQueue) {
				var queueError = new Error("Overview render queue is full");
				queueError.code = "OVERVIEW_QUEUE_FULL";
				reject(queueError);
				return;
			}
			renderQueue.push({ inputs: inputs, output: output, resolve: resolve, reject: reject });
			pumpRender();
		});
	}

	async function loadRenderInput(input) {
		var bytes;
		try {
			bytes = await fsPromises.readFile(input.path);
		} catch (e) {
			return null;
		}
		if (!bytes || bytes.length === 0) return null;
		try {
			var image;
			if (typeof CanvasImpl.loadImage === "function") {
				image = await CanvasImpl.loadImage(bytes);
			} else {
				image = new CanvasImpl.Image();
				image.src = bytes;
			}
			return { input: input, image: image };
		} catch (e) {
			return null;
		}
	}

	async function renderTile(inputs, output) {
		if (customRender) return customRender(inputs, output);
		if (!CanvasImpl) throw new Error("Canvas is unavailable for overview rendering");
		var canvas = CanvasImpl.createCanvas(tileSize, tileSize);
		var ctx = canvas.getContext("2d");
		if ("imageSmoothingEnabled" in ctx) ctx.imageSmoothingEnabled = true;
		var half = tileSize / 2;
		// Kick off all child reads/decodes together so disk requests can overlap
		// with each other and with the synchronous canvas draws.
		var loaded = await Promise.all(inputs.map(loadRenderInput));
		for (var k = 0; k < loaded.length; k++) {
			var item = loaded[k];
			if (!item) continue;
			ctx.drawImage(item.image, item.input.qx * half, item.input.qy * half, half, half);
			await immediate();
		}
		var png = canvas.toBuffer("image/png");
		await writeAtomic(output, png);
	}

	async function ensureTile(room, layerId, level, x, y, state) {
		var cacheKey = room + "|" + layerId;
		var entry = occupancyCache.get(cacheKey);
		if (!entry || entry.status !== "ready" || !isOccupied(entry, level, x, y)) return;
		var output = overviewPath(room, layerId, level, x, y);
		if (await fileExists(output)) return;
		if (state) {
			if (state.remaining <= 0) {
				var budgetError = new Error("Overview tile build budget exceeded");
				budgetError.code = "OVERVIEW_BUDGET_EXCEEDED";
				throw budgetError;
			}
			state.remaining--;
		}
		var outputKey = path.resolve(output);
		activeTileOutputs.add(outputKey);
		try {
		var generation = currentTileGeneration(output);

		var inputs = [];
		if (level === 1) {
			for (var dy = 0; dy < 2; dy++) {
				for (var dx = 0; dx < 2; dx++) {
					var baseFile = basePath(room, layerId, x * 2 + dx, y * 2 + dy);
					if (await fileExistsNonEmpty(baseFile)) {
						inputs.push({ path: baseFile, qx: dx, qy: dy });
					}
				}
			}
		} else {
			var childPromises = [];
			for (var cdy = 0; cdy < 2; cdy++) {
				for (var cdx = 0; cdx < 2; cdx++) {
					var childX = x * 2 + cdx;
					var childY = y * 2 + cdy;
					if (isOccupied(entry, level - 1, childX, childY)) {
						childPromises.push(ensureTile(room, layerId, level - 1, childX, childY, state));
					}
				}
			}
			await Promise.all(childPromises);
			for (var idy = 0; idy < 2; idy++) {
				for (var idx = 0; idx < 2; idx++) {
					var tx = x * 2 + idx;
					var ty = y * 2 + idy;
					if (!isOccupied(entry, level - 1, tx, ty)) continue;
					var childFile = overviewPath(room, layerId, level - 1, tx, ty);
					if (await fileExistsNonEmpty(childFile)) {
						inputs.push({ path: childFile, qx: idx, qy: idy });
					}
				}
			}
		}

		if (currentTileGeneration(output) !== generation) return;
		var inputSnapshots = await Promise.all(inputs.map(async function (input) {
			try {
				var snapshotStat = await fsPromises.stat(input.path);
				return {
					path: input.path,
					missing: false,
					size: snapshotStat.size,
					mtimeMs: typeof snapshotStat.mtimeMs === "number" ? snapshotStat.mtimeMs : snapshotStat.mtime.getTime()
				};
			} catch (e) {
				return { path: input.path, missing: true };
			}
		}));
		var stage = output + ".render-" + process.pid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2);
		try {
			if (inputs.length === 0) {
				await writeAtomic(stage, Buffer.alloc(0));
			} else {
				await queueRender(inputs, stage);
			}
			if (currentTileGeneration(output) !== generation) {
				try {
					await fsPromises.unlink(stage);
				} catch (e) {}
				return;
			}
			var inputsStillCurrent = true;
			for (var snapshotIndex = 0; snapshotIndex < inputSnapshots.length; snapshotIndex++) {
				var inputSnapshot = inputSnapshots[snapshotIndex];
				if (inputSnapshot.missing) {
					inputsStillCurrent = false;
					break;
				}
				try {
					var currentInputStat = await fsPromises.stat(inputSnapshot.path);
					var currentMtime = typeof currentInputStat.mtimeMs === "number"
						? currentInputStat.mtimeMs
						: currentInputStat.mtime.getTime();
					if (currentInputStat.size !== inputSnapshot.size || currentMtime !== inputSnapshot.mtimeMs) {
						inputsStillCurrent = false;
						break;
					}
				} catch (e) {
					inputsStillCurrent = false;
					break;
				}
			}
			if (!inputsStillCurrent) {
				try {
					await fsPromises.unlink(stage);
				} catch (e) {}
				return;
			}
			await fsPromises.mkdir(path.dirname(output), { recursive: true });
			await fsPromises.rename(stage, output);
			ChunkFile.invalidateChunk(output);
			if (currentTileGeneration(output) !== generation) {
				try {
					await fsPromises.unlink(output);
				} catch (e) {}
				ChunkFile.invalidateChunk(output);
			}
		} catch (err) {
			try {
				await fsPromises.unlink(stage);
			} catch (e) {}
			throw err;
		}
		} finally {
			activeTileOutputs.delete(outputKey);
		}
	}

	function ensureTileDeduped(room, layerId, level, x, y) {
		var key = room + "|" + layerId + "|" + level + "|" + x + "|" + y;
		var existing = inFlight.get(key);
		if (existing) return existing;
		var promise = ensureTile(room, layerId, level, x, y, { remaining: maxTilesPerRoot }).catch(function (err) {
			if (err && (err.code === "OVERVIEW_BUDGET_EXCEEDED" || err.code === "OVERVIEW_QUEUE_FULL")) return;
			log("[OVERVIEW] Failed to build tile", room, layerId, level, x, y, err && err.message ? err.message : err);
		});
		promise = promise.finally(function () {
			inFlight.delete(key);
		});
		inFlight.set(key, promise);
		return promise;
	}

	function pumpRootQueue() {
		while (activeRoots < MAX_ACTIVE_ROOTS && rootQueue.length > 0) {
			var job = rootQueue.shift();
			rootQueued.delete(job.key);
			activeRoots++;
			ensureTileDeduped(job.room, job.layerId, job.level, job.x, job.y).finally(function () {
				activeRoots--;
				pumpRootQueue();
			});
		}
	}

	function queueRootTile(room, layerId, level, x, y) {
		var key = room + "|" + layerId + "|" + level + "|" + x + "|" + y;
		if (inFlight.has(key) || rootQueued.has(key)) return;
		if (rootQueue.length >= maxRootQueue) return;
		rootQueued.add(key);
		rootQueue.push({ key: key, room: room, layerId: layerId, level: level, x: x, y: y });
		pumpRootQueue();
	}

	function requestTile(room, layerId, level, x, y, callback) {
		callback = typeof callback === "function" ? callback : function () {};
		if (!isValidRoom(room) || !Number.isInteger(layerId) || layerId < 0 ||
			!Number.isInteger(level) || level < 1 || level > maxLevel ||
			!Number.isFinite(x) || !Number.isFinite(y) ||
			Math.floor(x) !== x || Math.floor(y) !== y ||
			Math.abs(x) > 10000000 || Math.abs(y) > 10000000) {
			callback(null, { state: "empty" });
			return;
		}

		var file = overviewPath(room, layerId, level, x, y);
		var fileKey = path.resolve(file);
		if (invalidatingTiles.has(fileKey)) {
			callback(null, { state: "pending" });
			return;
		}
		// Existing tiles are the common case for backfilled rooms. Serve them
		// without waiting for a full room occupancy scan.
		fs.stat(file, function (err, stat) {
			if (!err) {
				if (invalidatingTiles.has(fileKey)) {
					callback(null, { state: "pending" });
					return;
				}
				if (!stat || !stat.size) {
					callback(null, { state: "empty" });
					return;
				}
				callback(null, { state: "ready", path: file });
				return;
			}
			if (err.code !== "ENOENT") {
				callback(null, { state: "pending" });
				return;
			}

			var entry = getOccupancy(room, layerId);
			if (!entry || entry.status === "building") {
				callback(null, { state: "pending" });
				return;
			}
			if (entry.status === "error") {
				callback(entry.error || new Error("Could not scan room chunks"));
				return;
			}
			if (!isOccupied(entry, level, x, y)) {
				callback(null, { state: "empty" });
				return;
			}
			queueRootTile(room, layerId, level, x, y);
			callback(null, { state: "pending" });
		});
	}

	async function invalidateBaseChunks(room, layerId, chunks) {
		if (!isValidRoom(room) || !Number.isInteger(layerId) || layerId < 0 || !Array.isArray(chunks) || !chunks.length) return;
		var clean = [];
		for (var k = 0; k < chunks.length; k++) {
			var chunk = chunks[k];
			if (!chunk || !Number.isInteger(chunk.x) || !Number.isInteger(chunk.y)) continue;
			clean.push(chunk);
		}
		if (!clean.length) return;
		noteBaseChunks(room, layerId, clean);

		var staleFiles = new Set();
		for (var c = 0; c < clean.length; c++) {
			var baseX = clean[c].x;
			var baseY = clean[c].y;
			for (var level = 1; level <= maxLevel; level++) {
				var div = POWERS[level];
				staleFiles.add(overviewPath(room, layerId, level, Math.floor(baseX / div), Math.floor(baseY / div)));
			}
		}
		var files = Array.from(staleFiles);
		for (var f = 0; f < files.length; f++) {
			bumpTileGeneration(files[f]);
			invalidatingTiles.add(path.resolve(files[f]));
			ChunkFile.invalidateChunk(files[f]);
		}
		var failedUnlinks = Object.create(null);
		for (var u = 0; u < files.length; u++) {
			try {
				await fsPromises.unlink(files[u]);
			} catch (e) {
				if (!e || e.code !== "ENOENT") {
					failedUnlinks[path.resolve(files[u])] = true;
					log("[OVERVIEW] Could not invalidate tile", files[u], e && e.message ? e.message : e);
				}
			}
		}
		for (var released = 0; released < files.length; released++) {
			var releasedKey = path.resolve(files[released]);
			if (!failedUnlinks[releasedKey]) invalidatingTiles.delete(releasedKey);
		}
	}

	async function waitForOccupancy(room, layerId) {
		for (;;) {
			var entry = getOccupancy(room, layerId);
			if (entry) {
				if (entry.promise) await entry.promise;
				if (entry.status === "error") throw entry.error || new Error("Could not scan room chunks");
				if (entry.status === "ready") return entry;
			}
			await new Promise(function (resolve) { setTimeout(resolve, 25); });
		}
	}

	async function warmOccupancy(room, layerId) {
		if (!isValidRoom(room) || !Number.isInteger(layerId) || layerId < 0) return;
		try {
			await waitForOccupancy(room, layerId);
		} catch (err) {
			log("[OVERVIEW] Occupancy warmup failed", room, layerId, err && err.message ? err.message : err);
		}
	}

	async function getOccupiedTiles(room, layerId, level) {
		if (!isValidRoom(room) || !Number.isInteger(layerId) || layerId < 0 ||
			!Number.isInteger(level) || level < 1 || level > maxLevel) {
			return [];
		}
		var entry = await waitForOccupancy(room, layerId);
		var tileSet = entry.sets && entry.sets[level];
		if (!tileSet) return [];
		var tiles = [];
		for (var key of tileSet) {
			var separator = key.indexOf(":");
			if (separator === -1) continue;
			tiles.push([parseInt(key.slice(0, separator), 10), parseInt(key.slice(separator + 1), 10)]);
		}
		return tiles;
	}

	async function buildTile(room, layerId, level, x, y) {
		if (!isValidRoom(room) || !Number.isInteger(layerId) || layerId < 0 ||
			!Number.isInteger(level) || level < 1 || level > maxLevel ||
			!Number.isInteger(x) || !Number.isInteger(y)) {
			return false;
		}
		var entry = await waitForOccupancy(room, layerId);
		if (!isOccupied(entry, level, x, y)) return false;
		await ensureTile(room, layerId, level, x, y);
		return true;
	}

	function getStats() {
		return {
			occupancyEntries: occupancyCache.size,
			inFlightTiles: inFlight.size,
			queuedRoots: rootQueue.length,
			activeRoots: activeRoots,
			queuedRenders: renderQueue.length,
			activeRenders: renderActive,
			activeScans: activeScans
		};
	}

	return {
		requestTile: requestTile,
		invalidateBaseChunks: invalidateBaseChunks,
		noteBaseChunks: noteBaseChunks,
		warmOccupancy: warmOccupancy,
		getOccupiedTiles: getOccupiedTiles,
		buildTile: buildTile,
		getOverviewPath: overviewPath,
		getStats: getStats,
		MAX_LEVEL: maxLevel,
		TILE_SIZE: tileSize
	};
}

module.exports = {
	create: createOverviewTiles,
	MAX_LEVEL: MAX_LEVEL,
	TILE_SIZE: TILE_SIZE,
	BASE_CHUNK_SIZE: 1024
};
