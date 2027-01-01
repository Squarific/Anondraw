"use strict";

// Server-side overview tile pyramid.
//
// Level 0 is a normal 1024px chunk. Overview level L (1..MAX_LEVEL) is a
// 256px PNG covering a 2^L x 2^L square of level-0 chunks. Tiles are built
// lazily on request from their four children and cached under the room's
// image folder. Base chunk changes invalidate only the affected ancestor
// tiles.

var path = require("path");
var ChunkFile = require("./ChunkFile.js");

var TILE_SIZE = 256;
var MAX_LEVEL = 8;
var MAX_OCCUPANCY_ENTRIES = 6;
var POWERS = [];
for (var powerIndex = 0; powerIndex <= MAX_LEVEL; powerIndex++) {
	POWERS.push(Math.pow(2, powerIndex));
}

function immediate() {
	return new Promise(function (resolve) { setImmediate(resolve); });
}

function isValidRoom(room) {
	return typeof room === "string" && room.length >= 1 && room.length <= 64 && /^[a-z0-9_]+$/.test(room);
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

	function tileSizeForLevel(level) {
		return Math.pow(2, level);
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
		entry.promise = scanBaseFolder(room, layerId, entry).catch(function (err) {
			entry.status = "error";
			entry.error = err;
			entry.promise = null;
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
		ChunkFile.invalidateChunk(output);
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
			renderQueue.push({ inputs: inputs, output: output, resolve: resolve, reject: reject });
			pumpRender();
		});
	}

	async function renderTile(inputs, output) {
		if (customRender) return customRender(inputs, output);
		if (!CanvasImpl) throw new Error("Canvas is unavailable for overview rendering");
		var canvas = CanvasImpl.createCanvas(tileSize, tileSize);
		var ctx = canvas.getContext("2d");
		if ("imageSmoothingEnabled" in ctx) ctx.imageSmoothingEnabled = true;
		var half = tileSize / 2;
		for (var k = 0; k < inputs.length; k++) {
			var input = inputs[k];
			var bytes;
			try {
				bytes = await fsPromises.readFile(input.path);
			} catch (e) {
				continue;
			}
			if (!bytes || bytes.length === 0) continue;
			var image;
			if (typeof CanvasImpl.loadImage === "function") {
				image = await CanvasImpl.loadImage(bytes);
			} else {
				image = new CanvasImpl.Image();
				image.src = bytes;
			}
			ctx.drawImage(image, input.qx * half, input.qy * half, half, half);
			if ((k & 1) === 1) await immediate();
		}
		var png = canvas.toBuffer("image/png");
		await writeAtomic(output, png);
	}

	async function ensureTile(room, layerId, level, x, y) {
		var cacheKey = room + "|" + layerId;
		var entry = occupancyCache.get(cacheKey);
		if (!entry || entry.status !== "ready" || !isOccupied(entry, level, x, y)) return;
		var output = overviewPath(room, layerId, level, x, y);
		if (await fileExists(output)) return;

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
						childPromises.push(ensureTile(room, layerId, level - 1, childX, childY));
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

		if (inputs.length === 0) {
			await writeAtomic(output, Buffer.alloc(0));
			return;
		}
		await queueRender(inputs, output);
	}

	function ensureTileDeduped(room, layerId, level, x, y) {
		var key = room + "|" + layerId + "|" + level + "|" + x + "|" + y;
		var existing = inFlight.get(key);
		if (existing) return existing;
		var promise = ensureTile(room, layerId, level, x, y).catch(function (err) {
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

		var entry = getOccupancy(room, layerId);
		if (entry.status === "building") {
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

		var file = overviewPath(room, layerId, level, x, y);
		fs.stat(file, function (err) {
			if (!err) {
				callback(null, { state: "ready", path: file });
				return;
			}
			if (err.code !== "ENOENT") {
				callback(null, { state: "pending" });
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
			ChunkFile.invalidateChunk(files[f]);
			try {
				await fsPromises.unlink(files[f]);
			} catch (e) {
				if (!e || e.code !== "ENOENT") {
					log("[OVERVIEW] Could not invalidate tile", files[f], e && e.message ? e.message : e);
				}
			}
		}
	}

	function getStats() {
		return {
			occupancyEntries: occupancyCache.size,
			inFlightTiles: inFlight.size,
			queuedRoots: rootQueue.length,
			activeRoots: activeRoots,
			queuedRenders: renderQueue.length,
			activeRenders: renderActive
		};
	}

	return {
		requestTile: requestTile,
		invalidateBaseChunks: invalidateBaseChunks,
		noteBaseChunks: noteBaseChunks,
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
