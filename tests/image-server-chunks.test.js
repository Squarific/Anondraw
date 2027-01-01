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

function withChunkServer(files, run) {
	const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-chunks-"));
	for (const name of Object.keys(files)) {
		fs.writeFileSync(path.join(tempDir, name), files[name]);
	}
	const server = http.createServer(function (req, res) {
		const requestPath = decodeURIComponent(req.url.split("?")[0]);
		const fileName = requestPath.replace(/^\/chunk\//, "");
		ChunkFile.serveChunkFile(fs, req, res, path.join(tempDir, fileName), ChunkFile.sendEmptyChunk);
	});
	return new Promise(function (resolve, reject) {
		server.listen(0, "127.0.0.1", function () {
			const port = server.address().port;
			Promise.resolve(run(port)).then(function (value) {
				server.close(function () {
					fs.rmSync(tempDir, { recursive: true, force: true });
					resolve(value);
				});
			}, function (err) {
				server.close(function () {
					fs.rmSync(tempDir, { recursive: true, force: true });
					reject(err);
				});
			});
		});
	});
}

test("chunk responses stream existing files with ETag revalidation", async function () {
	const contents = Buffer.from("existing chunk bytes");
	await withChunkServer({ "0_0.png": contents }, async function (port) {
		const response = await request(port, "/chunk/0_0.png");
		assert.equal(response.status, 200);
		assert.equal(response.headers["access-control-allow-origin"], "*");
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
	});
});

test("missing and empty chunks return the cacheable 1x1 placeholder", async function () {
	await withChunkServer({ "empty.png": Buffer.alloc(0) }, async function (port) {
		for (const name of ["missing.png", "empty.png"]) {
			const response = await request(port, "/chunk/" + name);
			assert.equal(response.status, 200);
			assert.equal(response.headers.etag, ChunkFile.EMPTY_CHUNK_ETAG);
			assert.equal(response.headers["cache-control"], "no-cache");
			assert.equal(response.headers["access-control-allow-origin"], "*");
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
