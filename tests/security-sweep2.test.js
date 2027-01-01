"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const RoomValidation = require(path.join(root, "src", "common", "RoomValidation.js"));
const PngValidation = require(path.join(root, "src", "common", "PngValidation.js"));
const InternalTls = require(path.join(root, "src", "common", "InternalTls.js"));
const DrawTogether = require(path.join(root, "src", "server", "realTime", "scripts", "DrawTogether.js"));
const SocialCardLimiter = require(path.join(root, "src", "server", "imageServer", "scripts", "SocialCardLimiter.js"));
const pluginImages = require(path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "routes", "pluginImages.js"));
const writePolicy = require(path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "routes", "writePolicy.js"));
const UpdatePayload = require(path.join(root, "src", "server", "loadBalancer", "scripts", "UpdatePayload.js"));

function pngChunk(type, data) {
	const typeBuffer = Buffer.from(type, "ascii");
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length, 0);
	return Buffer.concat([length, typeBuffer, data, Buffer.alloc(4)]);
}

function makePng(width, height) {
	const signature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8;
	ihdr[9] = 6;
	return Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IEND", Buffer.alloc(0))]);
}

test("room validation blocks reserved object keys and enforces a 64 character limit", function () {
	assert.equal(RoomValidation.isValidRoomName("main"), true);
	assert.equal(RoomValidation.isValidRoomName("private_Game_123"), true);
	assert.equal(RoomValidation.isValidRoomName("a".repeat(64)), true);
	assert.equal(RoomValidation.isValidRoomName("a".repeat(65)), false);
	assert.equal(RoomValidation.isValidRoomName(""), false);
	assert.equal(RoomValidation.isValidRoomName("bad room"), false);
	for (const name of ["__proto__", "constructor", "prototype", "toString", "hasOwnProperty"]) {
		assert.equal(RoomValidation.isValidRoomName(name), false, name);
	}
	assert.equal(UpdatePayload.validateRooms(JSON.parse('{"__proto__": 1}')), "Rooms contained an invalid room name or player count.");
	assert.equal(UpdatePayload.validateActivity(JSON.parse('{"constructor": {"drawingSince": 1, "lastDrawingAt": 2}}')), "Activity contained an invalid room or drawing timestamps.");
});

test("realtime DrawTogether maps are safe for reserved property names", function () {
	const dt = new DrawTogether();
	for (const room of ["__proto__", "constructor", "toString"]) {
		let callbackError = null;
		dt.ensureLayers(room, function () {
			try {
				assert.ok(Array.isArray(dt.getLayers(room)));
				assert.equal(dt.resolveLayerId(room, undefined), 0);
			} catch (err) {
				callbackError = err;
			}
		});
		assert.equal(callbackError, null, room);
	}
	assert.equal(Object.getPrototypeOf(dt.layers), null);
	assert.equal(Object.getPrototypeOf(dt.layersLoaded), null);
	assert.equal(Object.getPrototypeOf(dt.drawings), null);
});

test("PNG validation rejects decompression bombs and malformed headers", function () {
	const small = makePng(640, 360);
	const bomb = makePng(8000, 8000);
	assert.deepEqual(PngValidation.parsePngDimensions(small), { width: 640, height: 360 });
	assert.deepEqual(PngValidation.validatePngBuffer(small, { maxDimension: 500000, maxPixels: 500000 }), { width: 640, height: 360 });
	assert.equal(PngValidation.validatePngBuffer(bomb, { maxDimension: 500000, maxPixels: 500000 }), null);
	const dataUrl = "data:image/png;base64," + small.toString("base64");
	assert.deepEqual(PngValidation.validatePngDataUrl(dataUrl, { maxPixels: 500000 }), { width: 640, height: 360 });
	const bombUrl = "data:image/png;base64," + bomb.toString("base64");
	assert.equal(PngValidation.validatePngDataUrl(bombUrl, { maxPixels: 500000 }), null);
	assert.equal(PngValidation.validatePngBuffer(Buffer.from("not a png"), {}), null);
});

test("Brightfox plugin images reject trailing polyglot bytes", function () {
	const valid = pluginImages.normalizeImageValue("data:image/png;base64," + makePng(64, 64).toString("base64"));
	assert.equal(valid.error, undefined);
	const trailingPng = pluginImages.normalizeImageValue("data:image/png;base64," + Buffer.concat([makePng(64, 64), Buffer.from("<script>")]).toString("base64"));
	assert.match(trailingPng.error, /Invalid image data/);
	const gif = Buffer.alloc(13);
	gif.write("GIF89a", 0, "ascii");
	gif.writeUInt16LE(10, 6);
	gif.writeUInt16LE(10, 8);
	gif[12] = 0x3B;
	assert.equal(pluginImages.normalizeImageValue("data:image/gif;base64," + gif.toString("base64")).error, undefined);
	assert.match(pluginImages.normalizeImageValue("data:image/gif;base64," + Buffer.concat([gif, Buffer.from("x")]).toString("base64")).error, /Invalid image data/);
});

test("InternalTls verifies internal certificates when insecure is false", async function () {
	const certDir = path.join(root, "src", "common", "certs");
	const server = https.createServer({
		key: fs.readFileSync(path.join(certDir, "privkey.pem")),
		cert: fs.readFileSync(path.join(certDir, "cert.pem")),
		ca: fs.readFileSync(path.join(certDir, "chain.pem"))
	}, function (req, res) {
		res.writeHead(200, { "Content-Type": "text/plain" });
		res.end("ok");
	});
	await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
	const port = server.address().port;
	function requestWithConfig(clienthost) {
		return new Promise(function (resolve, reject) {
			const config = {
				insecure: false,
				permfolder: certDir,
				service: { local: { host: "127.0.0.1", clienthost: clienthost } }
			};
			const options = InternalTls.internalTlsOptions(config, "local", {
				hostname: "127.0.0.1",
				port: port,
				path: "/",
				method: "GET"
			});
			assert.equal(options.rejectUnauthorized, true);
			assert.equal(options.servername, clienthost);
			assert.ok(Array.isArray(options.ca));
			assert.ok(options.ca.some(function (entry) { return Buffer.isBuffer(entry); }));
			const req = https.request(options, function (res) {
				res.resume();
				res.on("end", function () { resolve(res.statusCode); });
			});
			req.on("error", reject);
			req.end();
		});
	}
	try {
		assert.equal(await requestWithConfig("localhost"), 200);
		await assert.rejects(requestWithConfig("wrong.example"), /altnames|Hostname/);
	} finally {
		await new Promise(function (resolve) { server.close(resolve); });
	}
	const insecureOptions = InternalTls.internalTlsOptions({ insecure: true, permfolder: certDir }, "local", { hostname: "127.0.0.1" });
	assert.equal(insecureOptions.rejectUnauthorized, false);
	const bundle = InternalTls.trustedCaBundle({ permfolder: certDir });
	assert.ok(Array.isArray(bundle) && bundle.length > 1);
	assert.ok(bundle.some(function (entry) { return Buffer.isBuffer(entry); }));
});

test("server TLS loading prefers fullchain and falls back to cert", function () {
	const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-tls-"));
	try {
		fs.writeFileSync(path.join(tempDir, "cert.pem"), "leaf-only");
		assert.equal(InternalTls.readServerCertificate({ permfolder: tempDir }).toString(), "leaf-only");
		fs.writeFileSync(path.join(tempDir, "fullchain.pem"), "leaf-and-chain");
		assert.equal(InternalTls.readServerCertificate({ permfolder: tempDir }).toString(), "leaf-and-chain");
	} finally {
		fs.rmSync(tempDir, { recursive: true, force: true });
	}
});

test("social card limiter uses trusted proxy header only for loopback and bounds global work", function () {
	const limiters = SocialCardLimiter.createSocialCardLimiters({ windowMs: 1000, perIpMax: 2, globalMax: 5 });
	const proxied = { connection: { remoteAddress: "127.0.0.1" }, headers: { "x-real-ip": "203.0.113.7" } };
	const direct = { connection: { remoteAddress: "203.0.113.9" }, headers: { "x-real-ip": "203.0.113.7" } };
	assert.equal(limiters.check(proxied, 0).allowed, true);
	assert.equal(limiters.check(proxied, 1).allowed, true);
	assert.equal(limiters.check(proxied, 2).allowed, false);
	// A direct client cannot bypass its address limit by supplying X-Real-IP.
	assert.equal(limiters.check(direct, 3).allowed, true);
	assert.equal(limiters.check(direct, 4).allowed, true);
	const other = { connection: { remoteAddress: "203.0.113.8" }, headers: {} };
	assert.equal(limiters.check(other, 5).allowed, true);
	const excess = { connection: { remoteAddress: "203.0.113.10" }, headers: {} };
	assert.equal(limiters.check(excess, 6).allowed, false, "global cap should stop distributed abuse");
	assert.equal(SocialCardLimiter.getClientIp(proxied), "203.0.113.7");
	assert.equal(SocialCardLimiter.getClientIp(direct), "203.0.113.9");
	const reset = SocialCardLimiter.createSocialCardLimiters({ windowMs: 1000, perIpMax: 1, globalMax: 100 });
	assert.equal(reset.check({ connection: { remoteAddress: "203.0.113.10" }, headers: {} }, 0).allowed, true);
	assert.equal(reset.check({ connection: { remoteAddress: "203.0.113.11" }, headers: {} }, 1).allowed, true);
});

test("Brightfox write policy enforces per-account rates, entity limits and storage quotas", async function () {
	writePolicy.resetLimits();
	const userUuid = "11111111-1111-4111-8111-111111111111";
	for (let i = 0; i < writePolicy.LIMITS.pluginCreate.max; i++) {
		assert.equal(writePolicy.consume(userUuid, "pluginCreate", 1000).allowed, true);
	}
	const blocked = writePolicy.consume(userUuid, "pluginCreate", 1000);
	assert.equal(blocked.allowed, false);
	assert.ok(blocked.retryAfterMs > 0);
	writePolicy.resetLimits();

	function callbackResult(fn) {
		return new Promise(function (resolve) {
			fn(function (err) { resolve(err); });
		});
	}

	const pluginLimitDb = { query: function (sql, args, cb) { cb(null, [{ count: writePolicy.LIMITS.maxPluginsPerUser }]); } };
	const pluginLimitErr = await callbackResult(function (cb) { writePolicy.checkPluginCreateQuota(pluginLimitDb, userUuid, 0, cb); });
	assert.equal(pluginLimitErr.isQuota, true);

	const imageQuotaDb = {
		query: function (sql, args, cb) {
			if (sql.indexOf("SELECT COUNT(*)") === 0) return cb(null, [{ count: 0 }]);
			return cb(null, []);
		}
	};
	const imageQuotaErr = await callbackResult(function (cb) {
		writePolicy.checkPluginCreateQuota(imageQuotaDb, userUuid, writePolicy.LIMITS.maxImageBytesPerUser + 1, cb);
	});
	assert.equal(imageQuotaErr.isQuota, true);

	const versionLimitDb = { query: function (sql, args, cb) { cb(null, [{ count: writePolicy.LIMITS.maxVersionsPerPlugin }]); } };
	const versionLimitErr = await callbackResult(function (cb) {
		writePolicy.checkVersionCreateQuota(versionLimitDb, userUuid, "22222222-2222-4222-8222-222222222222", 10, cb);
	});
	assert.equal(versionLimitErr.isQuota, true);

	const sourceQuotaDb = {
		query: function (sql, args, cb) {
			if (sql.indexOf("SELECT COUNT(*) AS count FROM `versions`") === 0) return cb(null, [{ count: 0 }]);
			if (sql.indexOf("SELECT CAST(BIN_TO_UUID(uuid)") === 0) return cb(null, []);
			return cb(null, []);
		}
	};
	const sourceQuotaErr = await callbackResult(function (cb) {
		writePolicy.checkVersionCreateQuota(sourceQuotaDb, userUuid, "22222222-2222-4222-8222-222222222222", writePolicy.LIMITS.maxSourceBytesPerUser + 1, cb);
	});
	assert.equal(sourceQuotaErr.isQuota, true);
});

test("CI pins actions and sweep hardening wiring is present", function () {
	const ci = fs.readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
	assert.match(ci, /actions\/checkout@[0-9a-f]{40}/);
	assert.match(ci, /actions\/setup-node@[0-9a-f]{40}/);
	assert.doesNotMatch(ci, /actions\/checkout@v\d/);
	assert.match(ci, /npm audit --no-deprecations/);
	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	assert.match(network, /PngValidation\.validatePngDataUrl/);
	assert.match(network, /RoomValidation\.isValidRoomName/);
	const imageserver = fs.readFileSync(path.join(root, "src", "server", "imageServer", "imageserver.js"), "utf8");
	assert.match(imageserver, /SocialCardLimiter/);
	assert.match(imageserver, /sanitizeMoveImageDrawings/);
	assert.match(imageserver, /MAX_TOTAL_IMAGE_PIXELS_PER_REQUEST/);
	const brightfoxMain = fs.readFileSync(path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "main-as-module.js"), "utf8");
	assert.match(brightfoxMain, /app\.disable\('x-powered-by'\)/);
	assert.match(brightfoxMain, /X-Content-Type-Options/);
	assert.match(brightfoxMain, /isAllowedOrigin/);
	assert.match(brightfoxMain, /express\.json\(\{ limit: '6mb' \}\)/);
	const broadcast = fs.readFileSync(path.join(root, "src", "server", "simpleBroadcast", "libraries", "simpleRealtimeBroadcast", "main.js"), "utf8");
	assert.match(broadcast, /const rooms = Object\.create\(null\)/);
	assert.match(broadcast, /MAX_ROOMS/);
	const chunkFile = fs.readFileSync(path.join(root, "src", "server", "imageServer", "scripts", "ChunkFile.js"), "utf8");
	assert.doesNotMatch(chunkFile, /Access-Control-Allow-Origin/);
});
