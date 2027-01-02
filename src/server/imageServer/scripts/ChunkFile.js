// Serve stored room chunks with a small bounded in-memory LRU cache.
// The image server is the only writer of chunk files and invalidates cache
// entries before rewriting them, so hot chunks avoid repeated disk reads while
// memory stays capped.

var path = require("path");

var EMPTY_CHUNK_BYTES = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAALSURBVBhXY2AAAgAABQABqtXIUQAAAABJRU5ErkJggg==",
	"base64"
);
var EMPTY_CHUNK_ETAG = '"empty-chunk"';

var DEFAULT_MAX_CACHE_BYTES = 16 * 1024 * 1024;
var DEFAULT_MAX_ENTRY_BYTES = 2 * 1024 * 1024;
var maxCacheBytes = DEFAULT_MAX_CACHE_BYTES;
var maxEntryBytes = DEFAULT_MAX_ENTRY_BYTES;
var cache = new Map();
var cacheKeys = [];
var cacheBytes = 0;
var cacheVersions = new Map();
var activeReads = new Map();
var MAX_CACHE_VERSIONS = 20000;
var cacheStats = {
	hits: 0,
	misses: 0,
	evictions: 0,
	invalidations: 0
};

function cacheKey(file) {
	return path.resolve(file);
}

function sendEmptyChunk (req, res) {
	var headers = {
		"Content-Type": "image/png",
		"Cache-Control": "no-cache",
		"ETag": EMPTY_CHUNK_ETAG
	};
	if (req && req.headers && req.headers["if-none-match"] === EMPTY_CHUNK_ETAG) {
		res.writeHead(304, headers);
		res.end();
		return;
	}
	headers["Content-Length"] = EMPTY_CHUNK_BYTES.length;
	res.writeHead(200, headers);
	if (req && req.method === "HEAD") {
		res.end();
		return;
	}
	res.end(EMPTY_CHUNK_BYTES);
}

function removeCachedKey (key) {
	var entry = cache.get(key);
	if (!entry) return false;
	cache.delete(key);
	var index = entry.index;
	var lastKey = cacheKeys.pop();
	if (index < cacheKeys.length) {
		cacheKeys[index] = lastKey;
		cache.get(lastKey).index = index;
	}
	cacheBytes -= entry.buffer.length;
	if (cacheBytes < 0) cacheBytes = 0;
	return true;
}

function cacheVersion (key) {
	return cacheVersions.get(key) || 0;
}

function beginActiveRead (key) {
	activeReads.set(key, (activeReads.get(key) || 0) + 1);
}

function endActiveRead (key) {
	var count = activeReads.get(key) || 0;
	if (count <= 1) activeReads.delete(key);
	else activeReads.set(key, count - 1);
}

function pruneCacheVersions () {
	while (cacheVersions.size > MAX_CACHE_VERSIONS) {
		var removed = false;
		for (var key of cacheVersions.keys()) {
			if (activeReads.has(key)) continue;
			cacheVersions.delete(key);
			removed = true;
			break;
		}
		if (!removed) break;
	}
}

function invalidateChunk (file) {
	if (!file) return;
	var key = cacheKey(file);
	cacheVersions.set(key, cacheVersion(key) + 1);
	pruneCacheVersions();
	if (removeCachedKey(key)) cacheStats.invalidations++;
}

function clearChunkCache () {
	cache.clear();
	cacheKeys = [];
	cacheBytes = 0;
	cacheVersions.clear();
	activeReads.clear();
	cacheStats.hits = 0;
	cacheStats.misses = 0;
	cacheStats.evictions = 0;
	cacheStats.invalidations = 0;
}

function pickEvictionKey () {
	var length = cacheKeys.length;
	if (length === 0) return null;
	if (length <= 4) return cacheKeys[Math.floor(Math.random() * length)];
	// Sample a few entries and evict the coldest so a cyclic scan cannot
	// evict every hot chunk while keeping eviction O(1).
	var bestIndex = Math.floor(Math.random() * length);
	var bestHits = cache.get(cacheKeys[bestIndex]).hits;
	for (var k = 1; k < 4; k++) {
		var index = Math.floor(Math.random() * length);
		var hits = cache.get(cacheKeys[index]).hits;
		if (hits < bestHits) {
			bestHits = hits;
			bestIndex = index;
		}
	}
	return cacheKeys[bestIndex];
}

function configureChunkCache (maxBytes, maxEntrySize) {
	maxCacheBytes = (typeof maxBytes === "number" && maxBytes >= 0) ? maxBytes : DEFAULT_MAX_CACHE_BYTES;
	maxEntryBytes = (typeof maxEntrySize === "number" && maxEntrySize >= 0) ? maxEntrySize : DEFAULT_MAX_ENTRY_BYTES;
	while (cacheBytes > maxCacheBytes && cacheKeys.length > 0) {
		var victimKey = pickEvictionKey();
		if (victimKey === null) break;
		if (removeCachedKey(victimKey)) cacheStats.evictions++;
	}
}

function getChunkCacheStats () {
	return {
		bytes: cacheBytes,
		entries: cacheKeys.length,
		maxBytes: maxCacheBytes,
		maxEntryBytes: maxEntryBytes,
		hits: cacheStats.hits,
		misses: cacheStats.misses,
		evictions: cacheStats.evictions,
		invalidations: cacheStats.invalidations
	};
}

function getCachedChunk (key) {
	var entry = cache.get(key);
	if (!entry) {
		cacheStats.misses++;
		return null;
	}
	if (entry.hits < 65535) entry.hits++;
	cacheStats.hits++;
	return entry;
}

function cacheChunk (key, buffer, etag) {
	if (!buffer || buffer.length === 0) return;
	if (buffer.length > maxEntryBytes || maxCacheBytes <= 0) return;
	removeCachedKey(key);
	while (cacheKeys.length > 0 && cacheBytes + buffer.length > maxCacheBytes) {
		var victimKey = pickEvictionKey();
		if (victimKey === null) break;
		if (removeCachedKey(victimKey)) cacheStats.evictions++;
	}
	if (cacheBytes + buffer.length > maxCacheBytes) return;
	cache.set(key, {
		buffer: buffer,
		etag: etag,
		hits: 0,
		index: cacheKeys.length
	});
	cacheKeys.push(key);
	cacheBytes += buffer.length;
}

function sendCachedChunk (req, res, entry) {
	var headers = {
		"Content-Type": "image/png",
		"Cache-Control": "no-cache",
		"ETag": entry.etag
	};
	if (req && req.headers && req.headers["if-none-match"] === entry.etag) {
		res.writeHead(304, headers);
		res.end();
		return;
	}
	headers["Content-Length"] = entry.buffer.length;
	res.writeHead(200, headers);
	if (req && req.method === "HEAD") {
		res.end();
		return;
	}
	res.end(entry.buffer, "binary");
}

function serveChunkFile (fs, req, res, chunkFile, sendEmptyChunkFn) {
	var emptyResponder = sendEmptyChunkFn || sendEmptyChunk;
	var key = cacheKey(chunkFile);
	var cached = getCachedChunk(key);
	if (cached) {
		sendCachedChunk(req, res, cached);
		return;
	}
	var versionAtStart = cacheVersion(key);
	beginActiveRead(key);

	fs.stat(chunkFile, function (statErr, stat) {
		if (statErr) {
			endActiveRead(key);
			if (statErr.code === "ENOENT") {
				emptyResponder(req, res);
				return;
			}
			console.log("Chunk stat error:", statErr, chunkFile);
			res.writeHead(502);
			res.end();
			return;
		}
		if (!stat.size) {
			endActiveRead(key);
			emptyResponder(req, res);
			return;
		}

		var etag = '"' + stat.size.toString(16) + "-" + stat.mtime.getTime().toString(16) + '"';
		var headers = {
			"Content-Type": "image/png",
			"Cache-Control": "no-cache",
			"ETag": etag
		};
		if (req && req.headers && req.headers["if-none-match"] === etag) {
			endActiveRead(key);
			res.writeHead(304, headers);
			res.end();
			return;
		}

		fs.readFile(chunkFile, function (err, data) {
			endActiveRead(key);
			if (err) {
				if (err.code === "ENOENT") {
					emptyResponder(req, res);
					return;
				}
				console.log("Chunk read error:", err, chunkFile);
				res.writeHead(502);
				res.end();
				return;
			}
			if (!data || data.length === 0) {
				emptyResponder(req, res);
				return;
			}

			if (cacheVersion(key) === versionAtStart) {
				cacheChunk(key, data, etag);
			}
			headers["Content-Length"] = data.length;
			res.writeHead(200, headers);
			if (req && req.method === "HEAD") {
				res.end();
				return;
			}
			res.end(data, "binary");
		});
	});
}

module.exports = {
	EMPTY_CHUNK_BYTES: EMPTY_CHUNK_BYTES,
	EMPTY_CHUNK_ETAG: EMPTY_CHUNK_ETAG,
	sendEmptyChunk: sendEmptyChunk,
	serveChunkFile: serveChunkFile,
	invalidateChunk: invalidateChunk,
	clearChunkCache: clearChunkCache,
	configureChunkCache: configureChunkCache,
	getChunkCacheStats: getChunkCacheStats
};
