"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const ChunkFile = require(path.join(root, "src", "server", "imageServer", "scripts", "ChunkFile.js"));

function request(port, requestPath, options) {
	options = options || {};
	return new Promise(function (resolve, reject) {
		const req = http.request({
			hostname: "127.0.0.1",
			port: port,
			path: requestPath,
			method: options.method || "GET",
			headers: options.headers || {},
			agent: false
		}, function (res) {
			const chunks = [];
			res.on("data", function (chunk) { chunks.push(chunk); });
			res.on("end", function () {
				resolve({
					status: res.statusCode,
					headers: res.headers,
					body: Buffer.concat(chunks)
				});
			});
		});
		req.on("error", reject);
		req.end();
	});
}

function withChunkServer(files, run, fsImpl) {
	ChunkFile.clearChunkCache();
	const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-chunks-"));
	for (const name of Object.keys(files)) {
		fs.writeFileSync(path.join(tempDir, name), files[name]);
	}
	const activeFs = fsImpl || fs;
	const server = http.createServer(function (req, res) {
		const origin = req.headers.origin;
		if (origin === "https://www.anondraw.com") {
			res.setHeader("Access-Control-Allow-Origin", origin);
			res.setHeader("Vary", "Origin");
		}
		const requestPath = decodeURIComponent(req.url.split("?")[0]);
		const fileName = requestPath.replace(/^\/chunk\//, "");
		ChunkFile.serveChunkFile(activeFs, req, res, path.join(tempDir, fileName), ChunkFile.sendEmptyChunk);
	});
	function cleanup() {
		ChunkFile.clearChunkCache();
		fs.rmSync(tempDir, { recursive: true, force: true });
	}
	return new Promise(function (resolve, reject) {
		server.listen(0, "127.0.0.1", function () {
			const port = server.address().port;
			Promise.resolve(run(port, tempDir)).then(function (value) {
				server.close(function () {
					cleanup();
					resolve(value);
				});
			}, function (err) {
				server.close(function () {
					cleanup();
					reject(err);
				});
			});
		});
	});
}

test("chunk responses serve existing files with ETag revalidation", async function () {
	const contents = Buffer.from("existing chunk bytes");
	await withChunkServer({ "0_0.png": contents }, async function (port) {
		const response = await request(port, "/chunk/0_0.png", {
			headers: { Origin: "https://www.anondraw.com" }
		});
		assert.equal(response.status, 200);
		assert.equal(response.headers["access-control-allow-origin"], "https://www.anondraw.com");
		assert.equal(response.headers["content-type"], "image/png");
		assert.equal(response.headers["cache-control"], "no-cache");
		assert.equal(response.headers["content-length"], String(contents.length));
		assert.match(response.headers.etag, /^"[0-9a-f]+-[0-9a-f]+"$/);
		assert.deepEqual(response.body, contents);

		const conditional = await request(port, "/chunk/0_0.png", {
			headers: { "If-None-Match": response.headers.etag }
		});
		assert.equal(conditional.status, 304);
		assert.equal(conditional.headers.etag, response.headers.etag);
		assert.equal(conditional.body.length, 0);

		const head = await request(port, "/chunk/0_0.png", { method: "HEAD" });
		assert.equal(head.status, 200);
		assert.equal(head.headers.etag, response.headers.etag);
		assert.equal(head.headers["content-length"], String(contents.length));
		assert.equal(head.body.length, 0);

		const disallowed = await request(port, "/chunk/0_0.png", {
			headers: { Origin: "https://evil.example" }
		});
		assert.equal(disallowed.status, 200);
		assert.equal(disallowed.headers["access-control-allow-origin"], undefined);
	});
});

test("missing and empty chunks return the cacheable 1x1 placeholder", async function () {
	await withChunkServer({ "empty.png": Buffer.alloc(0) }, async function (port) {
		for (const name of ["missing.png", "empty.png"]) {
			const response = await request(port, "/chunk/" + name, {
				headers: { Origin: "https://www.anondraw.com" }
			});
			assert.equal(response.status, 200);
			assert.equal(response.headers.etag, ChunkFile.EMPTY_CHUNK_ETAG);
			assert.equal(response.headers["cache-control"], "no-cache");
			assert.equal(response.headers["access-control-allow-origin"], "https://www.anondraw.com");
			assert.equal(response.headers["content-length"], String(ChunkFile.EMPTY_CHUNK_BYTES.length));
			assert.deepEqual(response.body, ChunkFile.EMPTY_CHUNK_BYTES);

			const conditional = await request(port, "/chunk/" + name, {
				headers: { "If-None-Match": ChunkFile.EMPTY_CHUNK_ETAG }
			});
			assert.equal(conditional.status, 304);
			assert.equal(conditional.body.length, 0);
		}
	});
});

test("hot chunks are served from cache until invalidated", async function () {
	let statCalls = 0;
	let readCalls = 0;
	const proxyFs = {
		stat: function () {
			statCalls++;
			return fs.stat.apply(fs, arguments);
		},
		readFile: function () {
			readCalls++;
			return fs.readFile.apply(fs, arguments);
		}
	};
	await withChunkServer({ "0_0.png": Buffer.from("version-1") }, async function (port, tempDir) {
		const first = await request(port, "/chunk/0_0.png");
		assert.equal(first.status, 200);
		assert.deepEqual(first.body, Buffer.from("version-1"));
		assert.equal(statCalls, 1);
		assert.equal(readCalls, 1);

		const second = await request(port, "/chunk/0_0.png");
		assert.equal(second.status, 200);
		assert.deepEqual(second.body, Buffer.from("version-1"));
		assert.equal(statCalls, 1, "cached chunk should not stat disk again");
		assert.equal(readCalls, 1, "cached chunk should not read disk again");

		const conditional = await request(port, "/chunk/0_0.png", {
			headers: { "If-None-Match": first.headers.etag }
		});
		assert.equal(conditional.status, 304);
		assert.equal(statCalls, 1);
		assert.equal(readCalls, 1);

		const filePath = path.join(tempDir, "0_0.png");
		fs.writeFileSync(filePath, Buffer.from("version-2"));
		ChunkFile.invalidateChunk(filePath);
		const updated = await request(port, "/chunk/0_0.png");
		assert.equal(updated.status, 200);
		assert.deepEqual(updated.body, Buffer.from("version-2"));
		assert.equal(statCalls, 2);
		assert.equal(readCalls, 2);

		const stats = ChunkFile.getChunkCacheStats();
		assert.equal(stats.entries, 1);
		assert.equal(stats.bytes, Buffer.byteLength("version-2"));
		assert.equal(stats.hits, 2);
		assert.equal(stats.misses, 2);
		assert.equal(stats.evictions, 0);
		assert.equal(stats.invalidations, 1);
	}, proxyFs);
});

test("in-flight chunk reads do not repopulate the cache after invalidation", async function () {
	let releaseRead = null;
	let readStartedResolve = null;
	const readStarted = new Promise(function (resolve) { readStartedResolve = resolve; });
	let readCount = 0;
	const proxyFs = {
		stat: function () { return fs.stat.apply(fs, arguments); },
		readFile: function (file, callback) {
			readCount++;
			if (readCount === 1) {
				readStartedResolve();
				releaseRead = function () { fs.readFile(file, callback); };
				return;
			}
			fs.readFile(file, callback);
		}
	};
	await withChunkServer({ "0_0.png": Buffer.from("old-cache-bytes") }, async function (port, tempDir) {
		const firstPromise = request(port, "/chunk/0_0.png");
		await readStarted;
		const filePath = path.join(tempDir, "0_0.png");
		fs.writeFileSync(filePath, Buffer.from("new-cache-bytes"));
		ChunkFile.invalidateChunk(filePath);
		releaseRead();
		const first = await firstPromise;
		assert.equal(first.status, 200);

		const second = await request(port, "/chunk/0_0.png");
		assert.equal(second.status, 200);
		assert.deepEqual(second.body, Buffer.from("new-cache-bytes"), "stale in-flight read must not poison the cache");
	}, proxyFs);
});

test("chunk cache evicts entries to stay within its byte cap", async function () {
	let readCalls = 0;
	const proxyFs = {
		stat: function () { return fs.stat.apply(fs, arguments); },
		readFile: function () {
			readCalls++;
			return fs.readFile.apply(fs, arguments);
		}
	};
	await withChunkServer({
		"a.png": Buffer.from("aaaaaa"),
		"b.png": Buffer.from("bbbbbb")
	}, async function (port) {
		ChunkFile.configureChunkCache(10, 10);
		await request(port, "/chunk/a.png");
		await request(port, "/chunk/b.png");
		let stats = ChunkFile.getChunkCacheStats();
		assert.equal(stats.entries, 1);
		assert.equal(stats.bytes, 6);
		assert.equal(stats.misses, 2);
		assert.equal(stats.hits, 0);
		assert.equal(stats.evictions, 1);

		await request(port, "/chunk/a.png");
		assert.equal(readCalls, 3, "evicted entry should be read from disk again");
		stats = ChunkFile.getChunkCacheStats();
		assert.equal(stats.entries, 1);
		assert.equal(stats.misses, 3);
		assert.equal(stats.evictions, 2);

		// Oversized entries are not cached and clear resets stats/counters.
		ChunkFile.configureChunkCache(100, 4);
		ChunkFile.clearChunkCache();
		const before = readCalls;
		await request(port, "/chunk/a.png");
		await request(port, "/chunk/a.png");
		assert.equal(readCalls, before + 2);
		stats = ChunkFile.getChunkCacheStats();
		assert.equal(stats.entries, 0);
		assert.equal(stats.hits, 0);
		assert.equal(stats.misses, 2);
		assert.equal(stats.evictions, 0);
		assert.equal(stats.invalidations, 0);
		ChunkFile.configureChunkCache(undefined, undefined);
	}, proxyFs);
});

test("image server exposes authenticated chunk cache status stats", function () {
	const source = fs.readFileSync(path.join(root, "src", "server", "imageServer", "imageserver.js"), "utf8");
	assert.match(source, /parsedUrl\.pathname == "\/status"/);
	assert.match(source, /parsedUrl\.query\.drawcode !== drawcode/);
	assert.match(source, /ChunkFile\.getChunkCacheStats\(\)/);
	assert.match(source, /"Cache-Control": "no-store"/);
	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("/status?drawcode="));
});
