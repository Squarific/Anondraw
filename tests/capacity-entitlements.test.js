"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const PlayerEntitlements = require(path.join(root, "src", "server", "loadBalancer", "scripts", "PlayerEntitlements.js"));

function loadPlayerDatabase() {
	const sandbox = {
		console: console,
		Buffer: Buffer,
		module: { exports: {} },
		require: function (name) {
			if (name === "crypto-js/sha256") {
				return function () { return { toString: function () { return ""; } }; };
			}
			if (name === "crypto") {
				return {
					createHash: function () {
						return { update: function () { return this; }, digest: function () { return ""; } };
					},
					randomBytes: function () { return Buffer.alloc(16); }
				};
			}
			if (name === "./Analytics.js") return {};
			throw new Error("Unexpected require: " + name);
		}
	};
	vm.createContext(sandbox);
	const filePath = path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js");
	vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	return sandbox.module.exports;
}

function createFakeDatabase(handler) {
	return {
		calls: [],
		query: function (sql, args, callback) {
			this.calls.push({ sql: sql, args: args });
			handler(sql, args || [], callback);
		}
	};
}

test("PlayerDatabase.getCapacityEntitlements reads premium and capacityBypass from one lookup", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		assert.match(sql, /capacityBypass/);
		assert.match(sql, /premium/);
		assert.deepEqual(Array.from(args), [42]);
		callback(null, [{ capacityBypass: 1, memberlevel: "2" }]);
	});
	const pd = new PlayerDatabase(db);
	let result = null;
	let error = "unset";
	pd.getCapacityEntitlements(42, function (err, entitlements) {
		error = err;
		result = entitlements;
	});
	assert.equal(error, null);
	assert.equal(result.memberlevel, 2);
	assert.equal(result.premium, true);
	assert.equal(result.capacityBypass, true);

	const regularDb = createFakeDatabase(function (sql, args, callback) {
		callback(null, [{ capacityBypass: 0, memberlevel: 0 }]);
	});
	const regular = new PlayerDatabase(regularDb);
	let regularResult = null;
	regular.getCapacityEntitlements(7, function (err, entitlements) {
		assert.equal(err, null);
		regularResult = entitlements;
	});
	assert.equal(regularResult.memberlevel, 0);
	assert.equal(regularResult.premium, false);
	assert.equal(regularResult.capacityBypass, false);

	const missingDb = createFakeDatabase(function (sql, args, callback) {
		callback(null, []);
	});
	const missing = new PlayerDatabase(missingDb);
	let missingError = null;
	missing.getCapacityEntitlements(999, function (err) {
		missingError = err;
	});
	assert.equal(missingError, "User not found.");
});

function createFakeRequest(onRequest) {
	const requests = [];
	function request(options, callback) {
		const req = {
			options: options,
			handlers: {},
			timeoutMs: null,
			destroyed: false,
			on: function (event, handler) {
				this.handlers[event] = handler;
				return this;
			},
			setTimeout: function (timeoutMs, handler) {
				this.timeoutMs = timeoutMs;
				this.timeoutHandler = handler;
			},
			destroy: function (err) {
				this.destroyed = true;
				if (this.handlers.error) this.handlers.error(err || new Error("destroyed"));
			},
			end: function () {
				onRequest(options, req, callback);
			}
		};
		requests.push(req);
		return req;
	}
	return { request: request, requests: requests };
}

function respondJson(req, callback, body, statusCode) {
	const handlers = {};
	const res = {
		statusCode: statusCode || 200,
		on: function (event, handler) {
			handlers[event] = handler;
			return res;
		}
	};
	callback(res);
	if (handlers.data) handlers.data(Buffer.from(body));
	if (handlers.end) handlers.end();
}

test("PlayerEntitlements fetches and caches entitlements with bounded concurrency", function () {
	let now = 1000;
	const responses = [];
	const fake = createFakeRequest(function (options, req, callback) {
		assert.equal(options.method, "GET");
		assert.equal(options.hostname, "playerserver");
		assert.equal(options.port, 4552);
		assert.equal(options.rejectUnauthorized, false);
		assert.ok(options.path.indexOf("/getmemberlevel?uKey=") === 0);
		const render = responses.shift();
		render(req, callback);
	});
	const entitlements = new PlayerEntitlements({
		host: "playerserver",
		port: 4552,
		rejectUnauthorized: false,
		request: fake.request,
		now: function () { return now; },
		ttlMs: 10000,
		invalidTtlMs: 4000,
		maxEntries: 2
	});

	// Empty or malformed uKeys are guests without contacting the player server.
	let guestResult = null;
	entitlements.get("", function (err, value) {
		assert.equal(err, null);
		guestResult = value;
	});
	assert.equal(guestResult.capacityBypass, false);
	assert.equal(guestResult.premium, false);
	assert.equal(fake.requests.length, 0);

	// Concurrent lookups for the same key coalesce into one request.
	responses.push(function (req, callback) {
		respondJson(req, callback, JSON.stringify({
			memberlevel: 1,
			premium: true,
			capacityBypass: false,
			userid: 42
		}));
	});
	const callbacks = [];
	entitlements.get("session-key", function (err, value) { callbacks.push([err, value]); });
	entitlements.get("session-key", function (err, value) { callbacks.push([err, value]); });
	assert.equal(fake.requests.length, 1);
	assert.equal(fake.requests[0].options.path, "/getmemberlevel?uKey=session-key");
	assert.equal(callbacks.length, 2);
	assert.equal(callbacks[0][0], null);
	assert.equal(callbacks[0][1].premium, true);
	assert.equal(callbacks[0][1].capacityBypass, false);
	assert.equal(callbacks[1][1], callbacks[0][1]);

	// Cached for the TTL, then refreshed.
	let cached = null;
	entitlements.get("session-key", function (err, value) { cached = value; });
	assert.equal(fake.requests.length, 1);
	assert.equal(cached, callbacks[0][1]);
	now += 10001;
	responses.push(function (req, callback) {
		respondJson(req, callback, JSON.stringify({
			memberlevel: 0,
			premium: false,
			capacityBypass: true
		}));
	});
	let refreshed = null;
	entitlements.get("session-key", function (err, value) { refreshed = value; });
	assert.equal(fake.requests.length, 2);
	assert.equal(refreshed.capacityBypass, true);

	// Invalid sessions are treated as guests and cached for a short time.
	responses.push(function (req, callback) {
		respondJson(req, callback, JSON.stringify({ error: "User not logged in!" }));
	});
	let invalid = null;
	entitlements.get("expired-key", function (err, value) { invalid = value; });
	assert.equal(invalid.authenticated, false);
	assert.equal(invalid.capacityBypass, false);
	assert.equal(fake.requests.length, 3);
	let invalidCached = null;
	entitlements.get("expired-key", function (err, value) { invalidCached = value; });
	assert.equal(fake.requests.length, 3);
	assert.equal(invalidCached.authenticated, false);

	// Cache size is bounded by maxEntries (two keys above, session-key is newest).
	assert.ok(entitlements.cache.size <= 2);

	const metrics = entitlements.getMetrics();
	assert.equal(metrics.requests, 7);
	assert.equal(metrics.guestRequests, 1);
	assert.equal(metrics.cacheMisses, 3);
	assert.equal(metrics.cacheHits, 3);
	assert.equal(metrics.coalesced, 0);
	assert.equal(metrics.upstreamRequests, 3);
	assert.equal(metrics.upstreamSuccesses, 2);
	assert.equal(metrics.invalidSessions, 1);
	assert.equal(metrics.upstreamErrors, 0);
	assert.equal(metrics.cacheEntries, 2);
	assert.equal(metrics.pendingEntries, 0);
});

test("PlayerEntitlements surfaces player-server failures without caching them", function () {
	let now = 1000;
	const fake = createFakeRequest(function (options, req, callback) {
		const mode = options.path.indexOf("timeout-key") !== -1
			? "timeout"
			: options.path.indexOf("network-key") !== -1
				? "network"
				: options.path.indexOf("http-key") !== -1
					? "http"
					: "db";
		if (mode === "timeout") {
			req.timeoutHandler();
			return;
		}
		if (mode === "network") {
			req.handlers.error(new Error("connection refused"));
			return;
		}
		if (mode === "http") {
			respondJson(req, callback, "unavailable", 503);
			return;
		}
		respondJson(req, callback, JSON.stringify({ error: "Database down" }));
	});
	const entitlements = new PlayerEntitlements({
		host: "playerserver",
		port: 4552,
		request: fake.request,
		now: function () { return now; },
		ttlMs: 10000,
		timeoutMs: 3000
	});

	for (const key of ["db-key", "network-key", "http-key", "timeout-key"]) {
		let error = null;
		let value = null;
		entitlements.get(key, function (err, result) {
			error = err;
			value = result;
		});
		assert.ok(error, key + " should report an error");
		assert.equal(value, null);
	}
	assert.equal(fake.requests.length, 4);
	assert.equal(fake.requests[3].timeoutMs, 3000);
	assert.equal(fake.requests[3].destroyed, true);
	assert.equal(entitlements.cache.size, 0, "failed lookups must not be cached");

	// A failed key is retried immediately rather than waiting for a TTL.
	let retryError = "unset";
	entitlements.get("db-key", function (err) { retryError = err; });
	assert.ok(retryError);
	assert.equal(fake.requests.length, 5);

	const metrics = entitlements.getMetrics();
	assert.equal(metrics.requests, 5);
	assert.equal(metrics.cacheMisses, 5);
	assert.equal(metrics.upstreamRequests, 5);
	assert.equal(metrics.upstreamErrors, 5);
	assert.equal(metrics.upstreamSuccesses, 0);
	assert.equal(metrics.cacheEntries, 0);
});

test("capacity bypass migration, schema, player endpoint and docs are wired up", function () {
	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_capacity_bypass.sql"), "utf8");
	assert.match(migration, /ADD COLUMN capacityBypass TINYINT\(1\) NOT NULL DEFAULT 0/);
	assert.match(migration, /UPDATE users SET capacityBypass = 1 WHERE id = 1/);

	const startSchema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.match(startSchema, /ALTER TABLE users ADD COLUMN capacityBypass TINYINT\(1\) NOT NULL DEFAULT 0/);

	const playerServer = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.ok(playerServer.includes("playerDatabase.getCapacityEntitlements"));
	assert.ok(playerServer.includes("premium: entitlements.premium"));
	assert.ok(playerServer.includes("capacityBypass: entitlements.capacityBypass"));

	const playerDb = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"), "utf8");
	assert.ok(playerDb.includes("PlayerDatabase.prototype.getCapacityEntitlements ="));

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocols, /capacityBypass/);
	assert.match(protocols, /entitlement_unavailable/);
	assert.match(protocols, /soft cap of 25/);

	const switchApi = fs.readFileSync(path.join(root, "src", "server", "loadBalancer", "SwitchApi.md"), "utf8");
	assert.match(switchApi, /capacityBypass/);
	assert.match(switchApi, /entitlement_unavailable/);

	const databaseDocs = fs.readFileSync(path.join(root, "docs", "database.md"), "utf8");
	assert.match(databaseDocs, /capacityBypass/);
	assert.match(databaseDocs, /20270101_capacity_bypass\.sql/);
});
