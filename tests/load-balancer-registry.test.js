"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const RegistryStore = require("../src/server/loadBalancer/scripts/RegistryStore.js");
const RoomValidation = require("../src/common/RoomValidation.js");
const InternalTls = require("../src/common/InternalTls.js");

function loadServersModule() {
	const serversPath = path.join(root, "src", "server", "loadBalancer", "scripts", "Servers.js");
	const sandbox = {
		console: { log: function () {}, error: function () {} },
		Date: Date,
		Math: Math,
		Buffer: Buffer,
		Object: Object,
		Array: Array,
		JSON: JSON,
		isFinite: isFinite,
		encodeURIComponent: encodeURIComponent,
		setInterval: function () { return 0; },
		clearInterval: function () {},
		require: function (id) {
			if (id === "https") return { request: function () { return { on: function () {}, end: function () {} }; } };
			if (id === "crypto") return require("node:crypto");
			if (id === "url") return require("node:url");
			if (id === "../../../common/RoomValidation.js") return RoomValidation;
			if (id === "../../../common/InternalTls.js") return InternalTls;
			if (id === "../environment.js") return { config: "./mockconfig.js" };
			if (id === "./mockconfig.js" || id === ".././mockconfig.js") {
				return { permfolder: "/certs", insecure: true, service: { loadbalancer: { port: 3552 } } };
			}
			if (id === "fs") return { readFileSync: function () { return Buffer.from(""); } };
			throw new Error("Unexpected require: " + id);
		},
		module: { exports: {} },
		exports: {}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(serversPath, "utf8"), sandbox, { filename: serversPath });
	return sandbox.module.exports;
}

function callServers(target, method, args) {
	return new Promise(function (resolve, reject) {
		target[method].apply(target, args.concat(function (err, result) {
			if (err) reject(err);
			else resolve(result);
		}));
	});
}

function createFakeStore() {
	const rows = new Map();
	const calls = { cleanup: 0 };
	function leaseLost() {
		const err = new Error("lease_lost");
		err.code = "lease_lost";
		return err;
	}
	return {
		rows: rows,
		calls: calls,
		overrideUpdateError: null,
		register: function (entry, now, expires, callback) {
			const copy = Object.assign({}, entry, { rooms: Object.assign({}, entry.rooms), activity: Object.assign({}, entry.activity) });
			for (const existing of rows.values()) {
				if (existing.url === copy.url && existing.id !== copy.id) rows.delete(existing.id);
			}
			rows.set(copy.id, copy);
			copy.leaseExpiresAt = expires;
			callback(null);
		},
		updateLease: function (id, token, now, expires, rooms, activity, overloaded, load, callback) {
			if (this.overrideUpdateError) {
				callback(this.overrideUpdateError);
				return;
			}
			const row = rows.get(id);
			if (!row || row.leaseToken !== token || row.leaseExpiresAt <= now) {
				callback(leaseLost());
				return;
			}
			row.rooms = Object.assign({}, rooms);
			row.activity = Object.assign({}, activity);
			row.overloaded = overloaded === true;
			row.load = load;
			row.lastHeartbeatAt = now;
			row.leaseExpiresAt = expires;
			callback(null);
		},
		heartbeat: function (id, token, now, expires, callback) {
			const row = rows.get(id);
			if (!row || row.leaseToken !== token || row.leaseExpiresAt <= now) {
				callback(leaseLost());
				return;
			}
			row.lastHeartbeatAt = now;
			row.leaseExpiresAt = expires;
			callback(null);
		},
		setDraining: function (id, token, draining, callback) {
			const row = rows.get(id);
			if (!row || row.leaseToken !== token) {
				callback(leaseLost());
				return;
			}
			row.draining = !!draining;
			callback(null);
		},
		remove: function (id, token, callback) {
			const row = rows.get(id);
			if (row && (!token || row.leaseToken !== token)) {
				callback(leaseLost());
				return;
			}
			rows.delete(id);
			callback(null);
		},
		loadActive: function (now, callback) {
			const active = [];
			for (const row of rows.values()) {
				if (row.leaseExpiresAt > now) active.push(Object.assign({}, row));
			}
			callback(null, active);
		},
		cleanupExpired: function (now, callback) {
			calls.cleanup++;
			for (const [id, row] of rows) {
				if (row.leaseExpiresAt <= now) rows.delete(id);
			}
			callback(null, 0);
		}
	};
}

test("Servers lease lifecycle persists registration, updates, heartbeats, drain and unregister", async function () {
	const Servers = loadServersModule();
	const store = createFakeStore();
	const servers = new Servers("join-code", store);
	const first = await callServers(servers, "register", ["rt1.test:2556"]);
	assert.match(first.id, /^[a-z0-9]+$/);
	assert.match(first.leaseToken, /^[a-f0-9]{48}$/);
	assert.equal(first.leaseTtlMs, 60000);
	assert.equal(first.heartbeatIntervalMs, 20000);
	assert.equal(servers.servers.length, 1);
	assert.equal(servers.getServer("url", "rt1.test:2556").leaseToken, first.leaseToken);
	assert.equal(servers.getRegistryMetrics().registrations, 1);
	assert.equal(servers.getRegistryMetrics().activeLeases, 1);
	assert.equal(store.rows.get(first.id).url, "rt1.test:2556");

	// Re-registering the same URL keeps the id and invalidates the old lease token.
	const second = await callServers(servers, "register", ["rt1.test:2556"]);
	assert.equal(second.id, first.id);
	assert.notEqual(second.leaseToken, first.leaseToken);
	await assert.rejects(
		callServers(servers, "updateLease", [first.id, first.leaseToken, {}, {}, false]),
		/lease_lost/
	);
	assert.equal(servers.servers.length, 1, "stale token must not remove the current lease");

	const updated = await callServers(servers, "updateLease", [
		second.id,
		second.leaseToken,
		{ main: 2, user_5: 1 },
		{ main: { drawingSince: 100, lastDrawingAt: 200 } },
		true
	]);
	assert.ok(updated.leaseExpiresAt > Date.now());
	const server = servers.getServer("id", second.id);
	assert.deepEqual(JSON.parse(JSON.stringify(server.rooms)), { main: 2, user_5: 1 });
	assert.equal(server.load, 50 + 4 + 50 + 1);
	assert.equal(server.overloaded, true);
	assert.equal(store.rows.get(second.id).load, server.load);
	assert.equal(servers.getRegistryMetrics().updates, 1);

	await callServers(servers, "heartbeatLease", [second.id, second.leaseToken]);
	assert.equal(servers.getRegistryMetrics().heartbeats, 1);
	assert.ok(server.leaseExpiresAt > Date.now());

	await callServers(servers, "drain", [second.id, second.leaseToken]);
	assert.equal(server.draining, true);
	assert.equal(store.rows.get(second.id).draining, true);
	assert.equal(servers.getRegistryMetrics().drainingServers, 1);
	assert.equal(servers.getLeastLoad(false), null, "draining servers are not placed for new rooms");
	assert.equal(servers.getServerFromRoom("new_room"), null);

	await callServers(servers, "unregister", [second.id, second.leaseToken]);
	assert.equal(servers.servers.length, 0);
	assert.equal(store.rows.has(second.id), false);
	assert.equal(servers.getRegistryMetrics().unregistrations, 1);

	// Reloading from the store restores unexpired rooms/load/draining state.
	const third = await callServers(servers, "register", ["rt2.test:2556"]);
	await callServers(servers, "updateLease", [third.id, third.leaseToken, { main: 3 }, {}, false]);
	const reloaded = new Servers("join-code", store);
	const count = await callServers(reloaded, "loadFromStore", []);
	assert.equal(count, 1);
	assert.equal(reloaded.servers.length, 1);
	assert.equal(reloaded.servers[0].id, third.id);
	assert.equal(reloaded.servers[0].rooms.main, 3);
	assert.equal(reloaded.getRegistryMetrics().reloadedServers, 1);
	assert.equal(reloaded.getLeastLoad(false).url, "rt2.test:2556");
});

test("Servers drops a server and records lease-loss when persistence reports an expired lease", async function () {
	const Servers = loadServersModule();
	const store = createFakeStore();
	const servers = new Servers("join-code", store);
	const registered = await callServers(servers, "register", ["rt3.test:2556"]);
	const lostError = new Error("lease_lost");
	lostError.code = "lease_lost";
	store.overrideUpdateError = lostError;
	await assert.rejects(
		callServers(servers, "updateLease", [registered.id, registered.leaseToken, {}, {}, false]),
		/lease_lost/
	);
	assert.equal(servers.servers.length, 0);
	assert.equal(servers.getRegistryMetrics().leaseLost, 1);
	assert.ok(servers.getObservability().recentEvents.some(function (event) { return event.type === "lease-lost"; }));

	// Expired in-memory leases are removed by clean(), and expired rows cleaned in the store.
	const now = Date.now();
	servers.servers.push({
		id: "expired",
		url: "rt4.test:2556",
		leaseToken: "token",
		leaseExpiresAt: now - 1000,
		lastUpdate: now - 1000,
		rooms: {},
		activity: {},
		load: 0,
		overloaded: false,
		draining: false
	});
	store.rows.set("expired", servers.servers[0]);
	servers.clean();
	assert.equal(servers.servers.length, 0);
	assert.equal(servers.getRegistryMetrics().expiredServers, 1);
	assert.ok(store.calls.cleanup >= 1);
});

test("RegistryStore maps persisted rows, verifies leases and handles cleanup", async function () {
	const queries = [];
	let nextRows = [];
	let nextResult = { affectedRows: 1 };
	const pool = {
		query: function (sql, values, callback) {
			queries.push({ sql: sql.replace(/\s+/g, " ").trim(), values: values });
			callback(null, typeof nextRows === "function" ? nextRows(sql, values) : nextRows);
		}
	};
	const store = new RegistryStore({ pool: pool });
	const now = 10000;
	nextRows = [{
		server_id: "srv1",
		url: "rt.test:2556",
		lease_token: "token1",
		lease_epoch: 9000,
		lease_expires_at: 70000,
		last_heartbeat_at: 9500,
		registered_at: 9000,
		rooms_json: "{\"main\":2}",
		activity_json: "{\"main\":{\"drawingSince\":1,\"lastDrawingAt\":2}}",
		load_value: 54,
		overloaded: 1,
		draining: 0
	}];
	const loaded = await new Promise(function (resolve, reject) {
		store.loadActive(now, function (err, rows) { if (err) reject(err); else resolve(rows); });
	});
	assert.equal(loaded.length, 1);
	assert.equal(loaded[0].id, "srv1");
	assert.equal(loaded[0].leaseToken, "token1");
	assert.equal(loaded[0].leaseExpiresAt, 70000);
	assert.equal(loaded[0].lastUpdate, 9500);
	assert.deepEqual(JSON.parse(JSON.stringify(loaded[0].rooms)), { main: 2 });
	assert.equal(loaded[0].overloaded, true);
	assert.equal(loaded[0].draining, false);
	assert.match(queries[0].sql, /FROM realtime_servers WHERE lease_expires_at > \?/);

	nextRows = { affectedRows: 1 };
	await new Promise(function (resolve, reject) {
		store.register({ id: "srv1", url: "rt.test:2556", leaseToken: "token2", leaseEpoch: 9500, rooms: { main: 1 }, activity: {}, load: 51, overloaded: false }, now, 70000, function (err) {
			if (err) reject(err); else resolve();
		});
	});
	assert.match(queries[queries.length - 1].sql, /INSERT INTO realtime_servers/);
	assert.match(queries[queries.length - 1].sql, /ON DUPLICATE KEY UPDATE/);
	assert.equal(queries[queries.length - 1].values[2], "token2");

	nextResult = { affectedRows: 0 };
	nextRows = [];
	const leaseError = await new Promise(function (resolve) {
		store.updateLease("srv1", "token2", now, 70000, {}, {}, false, 0, function (err) { resolve(err); });
	});
	assert.equal(leaseError.code, "lease_lost");
	assert.match(queries[queries.length - 1].sql, /SELECT 1 FROM realtime_servers WHERE server_id = \? AND lease_token = \?/);

	nextResult = { affectedRows: 0 };
	nextRows = [{ 1: 1 }];
	await new Promise(function (resolve, reject) {
		store.heartbeat("srv1", "token2", now, 70000, function (err) { if (err) reject(err); else resolve(); });
	});
	assert.match(queries[queries.length - 2].sql, /UPDATE realtime_servers SET last_heartbeat_at/);

	nextRows = { affectedRows: 2 };
	const removed = await new Promise(function (resolve, reject) {
		store.cleanupExpired(now, function (err, count) { if (err) reject(err); else resolve(count); });
	});
	assert.equal(removed, 2);
	assert.match(queries[queries.length - 1].sql, /DELETE FROM realtime_servers WHERE lease_expires_at <= \?/);
});

test("realtime registry endpoints, lease client, persistence schema and docs are wired up", function () {
	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_realtime_registry.sql"), "utf8");
	assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS realtime_servers"));
	assert.ok(migration.includes("lease_token"));
	assert.ok(migration.includes("lease_expires_at"));
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.ok(schema.includes("CREATE TABLE IF NOT EXISTS realtime_servers"));
	const seed = fs.readFileSync(path.join(root, "data", "start", "schema_migrations.sql"), "utf8");
	assert.ok(seed.includes("'20270101_realtime_registry.sql'"));

	const switchSource = fs.readFileSync(path.join(root, "src", "server", "loadBalancer", "switch.js"), "utf8");
	assert.ok(switchSource.includes("RegistryStore"));
	assert.ok(switchSource.includes('parsedUrl.pathname == "/heartbeat"'));
	assert.ok(switchSource.includes('parsedUrl.pathname == "/drain"'));
	assert.ok(switchSource.includes('parsedUrl.pathname == "/unregister"'));
	assert.ok(switchSource.includes("getServersFromRoom(room)"));
	assert.ok(!/parsedUrl\.pathname == "\/isourroom"[\s\S]{0,300}getServerFromRoom\(room\)/.test(switchSource));

	const register = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Register.js"), "utf8");
	assert.ok(register.includes("scheduleHeartbeat"));
	assert.ok(register.includes('path: "/heartbeat?key="'));
	assert.ok(register.includes("leaseToken: this.leaseToken"));
	assert.ok(register.includes('path: "/drain?key="'));
	assert.ok(register.includes('path: "/unregister?key="'));
	assert.ok(register.includes("handleLeaseLost"));
	const anondraw = fs.readFileSync(path.join(root, "src", "server", "realTime", "anondraw.js"), "utf8");
	assert.ok(anondraw.includes("register.onLeaseLost"));
	assert.ok(anondraw.includes("register.drain()"));
	assert.ok(anondraw.includes("register.unregister"));

	const observability = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "AdminObservability.js"), "utf8");
	assert.ok(observability.includes("REGISTRY_KEYS"));
	assert.ok(observability.includes("activeLeases"));
	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("realtime_servers"));
	assert.ok(protocols.includes("/heartbeat"));
	const api = fs.readFileSync(path.join(root, "src", "server", "loadBalancer", "SwitchApi.md"), "utf8");
	assert.ok(api.includes("/heartbeat"));
	assert.ok(api.includes("leaseToken"));
});
