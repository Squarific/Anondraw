"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const switchPath = path.join(root, "src", "server", "loadBalancer", "switch.js");
const networkPath = path.join(root, "src", "client", "src", "scripts", "Network.js");
const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");
const RateLimiter = require("../src/server/loadBalancer/scripts/RateLimiter.js");
const UpdatePayload = require("../src/server/loadBalancer/scripts/UpdatePayload.js");
const PlayerEntitlements = require("../src/server/loadBalancer/scripts/PlayerEntitlements.js");
const RoomValidation = require("../src/common/RoomValidation.js");
const InternalTls = require("../src/common/InternalTls.js");
const runtimeSettingsModule = require("../src/common/runtimeSettings.js");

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
				return {
					permfolder: "/certs",
					insecure: true,
					service: { loadbalancer: { port: 3552 } }
				};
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

function loadSwitch(options) {
	options = options || {};
	const state = {
		now: typeof options.now === "number" ? options.now : 1000,
		servers: options.servers || [],
		rooms: options.rooms || {},
		activity: options.activity || {},
		setLoads: [],
		port: null,
		handler: null
	};

	function FakeServers(code) {
		this.code = code;
		this.servers = state.servers;
	}
	FakeServers.prototype.add = function (url) {
		for (const server of this.servers) {
			if (server.url === url) return server.id;
		}
		const id = "srv" + (this.servers.length + 1);
		this.servers.push({ id: id, url: url, rooms: {}, activity: {}, load: 0 });
		return id;
	};
	FakeServers.prototype.getServerFromRoom = function (room) {
		if (typeof options.getServerFromRoom === "function") return options.getServerFromRoom(room, this.servers);
		if (!this.servers.length) return null;
		for (const server of this.servers) {
			if (typeof server.rooms[room] === "number") return server;
		}
		return this.servers[0];
	};
	FakeServers.prototype.getFreePublicGameRoom = function () {
		if (typeof options.getFreePublicGameRoom === "function") return options.getFreePublicGameRoom(this.servers);
		return options.gameRoom || { server: this.servers[0] || null, room: "game_abc123" };
	};
	FakeServers.prototype.getRooms = function () {
		if (typeof options.getRooms === "function") return options.getRooms();
		return state.rooms;
	};
	FakeServers.prototype.getActivity = function () {
		if (typeof options.getActivity === "function") return options.getActivity();
		return state.activity;
	};
	FakeServers.prototype.setLoad = function (id, rooms, activity, overloaded) {
		state.setLoads.push({ id: id, rooms: rooms, activity: activity, overloaded: overloaded });
		const server = this.servers.find(function (entry) { return entry.id === id; });
		if (!server) return false;
		server.rooms = rooms;
		server.activity = activity || {};
		server.overloaded = overloaded === true;
		state.rooms = rooms;
		return true;
	};

	const defaultRuntimeSettings = runtimeSettingsModule.toRuntime(runtimeSettingsModule.normalize({}));
	function FakeRuntimeSettingsClient() {
		this.current = Object.assign({}, defaultRuntimeSettings, options.runtimeSettings || {});
	}
	FakeRuntimeSettingsClient.prototype.start = function () {};
	FakeRuntimeSettingsClient.prototype.get = function () { return Object.assign({}, this.current); };
	FakeRuntimeSettingsClient.prototype.getMetrics = function () {
		return { loaded: true, settings: Object.assign({}, this.current) };
	};

	function FakeDate() {}
	FakeDate.now = function () { return state.now; };

	const sandbox = {
		console: { log: function () {}, error: function () {} },
		Date: FakeDate,
		Math: Math,
		Object: Object,
		Array: Array,
		JSON: JSON,
		isFinite: isFinite,
		encodeURIComponent: encodeURIComponent,
		require: function (id) {
			if (id === "../../common/nice_console_log.js") return;
			if (id === "../../common/RoomValidation.js") return RoomValidation;
			if (id === "../../common/InternalTls.js") return InternalTls;
			if (id === "./environment.js") return { config: "./mockconfig.js" };
			if (id === "./mockconfig.js") {
				return {
					permfolder: "/certs",
					service: { loadbalancer: { port: 3552, password: { join: "joinsecret", status: "statussecret" } } }
				};
			}
			if (id === "fs") return { readFileSync: function () { return "cert"; } };
			if (id === "https") {
				return {
					createServer: function (serverOptions, handler) {
						state.handler = handler;
						return {
							listen: function (port) { state.port = port; }
						};
					},
					request: function (requestOptions, callback) {
						if (typeof options.playerRequest === "function" &&
							String(requestOptions.path || "").indexOf("/getmemberlevel") === 0) {
							return options.playerRequest(requestOptions, callback);
						}
						return { on: function () {}, end: function () {} };
					}
				};
			}
			if (id === "url") return require("node:url");
			if (id === "./scripts/Servers.js") return FakeServers;
			if (id === "./scripts/RateLimiter.js") return RateLimiter;
			if (id === "./scripts/UpdatePayload.js") return UpdatePayload;
			if (id === "./scripts/PlayerEntitlements.js") return PlayerEntitlements;
			if (id === "../../common/runtimeSettingsClient.js") return FakeRuntimeSettingsClient;
			if (id === "./scripts/RegistryStore.js") {
				return function FakeRegistryStore() {
					this.loadActive = function (now, callback) { callback(null, options.persistedServers || []); };
				};
			}
			throw new Error("Unexpected require: " + id);
		}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(switchPath, "utf8"), sandbox, { filename: switchPath });
	return { state: state, handler: state.handler, port: state.port };
}

function request(harness, url, ip, headers) {
	const result = { status: 0, headers: {}, body: "", json: null };
	const req = {
		method: "GET",
		url: url,
		headers: headers || {},
		connection: { remoteAddress: ip || "203.0.113.10" }
	};
	const res = {
		setHeader: function (name, value) {
			result.headers[name] = value;
		},
		writeHead: function (status, headers) {
			result.status = status;
			result.headers = Object.assign({}, result.headers, headers || {});
		},
		end: function (body) {
			result.body = body == null ? "" : String(body);
		}
	};
	harness.handler(req, res);
	try {
		result.json = result.body ? JSON.parse(result.body) : null;
	} catch (err) {
		result.json = null;
	}
	return result;
}

test("load balancer rejects reserved room names before reserving or checking ownership", function () {
	const harness = loadSwitch();
	for (const room of ["__proto__", "constructor", "prototype", "toString", "a".repeat(65)]) {
		const response = request(harness, "/getserver?room=" + encodeURIComponent(room), "203.0.113.200");
		assert.equal(response.status, 400, room);
		assert.equal(response.json.code, "invalid_room", room);
		const ownership = request(harness, "/isourroom?room=" + encodeURIComponent(room) + "&id=srv1", "203.0.113.201");
		assert.equal(ownership.status, 400, room);
		assert.equal(ownership.json.code, "invalid_room", room);
	}
});

test("overloaded servers are skipped for new rooms and games but keep existing rooms", function () {
	const Servers = loadServersModule();
	const servers = new Servers("join-code");
	const overloadedId = servers.add("rt-overloaded.test:2556");
	const healthyId = servers.add("rt-healthy.test:2556");

	// Overloaded server has zero load, healthy has room load, but placement skips it.
	servers.setLoad(overloadedId, {}, {}, true);
	servers.setLoad(healthyId, { main: 2 }, {}, false);
	assert.equal(servers.getLeastLoad().url, "rt-healthy.test:2556");
	assert.equal(servers.getLeastLoad(false).url, "rt-healthy.test:2556");
	assert.equal(servers.getLeastLoad(true).url, "rt-overloaded.test:2556");

	const newRoom = servers.getServerFromRoom("new_room");
	assert.equal(newRoom.url, "rt-healthy.test:2556");
	assert.equal(newRoom.rooms.new_room, 0);

	// Existing rooms remain on their current overloaded server so active clients
	// are not disconnected during overload shedding.
	servers.setLoad(overloadedId, { existing: 3 }, {}, true);
	servers.setLoad(healthyId, {}, {}, false);
	const existingRoom = servers.getServerFromRoom("existing");
	assert.equal(existingRoom.url, "rt-overloaded.test:2556");

	// New game rooms skip an overloaded server even if it already hosts a game room.
	servers.setLoad(overloadedId, { game_abc123: 1 }, {}, true);
	servers.setLoad(healthyId, {}, {}, false);
	const game = servers.getFreePublicGameRoom();
	assert.equal(game.server.url, "rt-healthy.test:2556");
	assert.match(game.room, /^game_/);

	// When every server is overloaded, new room placement asks clients to retry.
	servers.setLoad(healthyId, {}, {}, true);
	assert.equal(servers.getServerFromRoom("another_room"), null);
	assert.equal(servers.getFreePublicGameRoom().server, null);

	// A reset/update clears the overload flag and restores placement.
	servers.setLoad(healthyId, {}, {}, false);
	assert.equal(servers.getServerFromRoom("another_room").url, "rt-healthy.test:2556");
	assert.equal(servers.getLeastLoad().url, "rt-healthy.test:2556");
});

test("rebalancing only moves empty rooms and never closes active rooms", function () {
	const Servers = loadServersModule();
	const servers = new Servers("join-code");
	const busyId = servers.add("rt-busy.test:2556");
	const idleId = servers.add("rt-idle.test:2556");
	const closeCalls = [];
	const originalSendCloseRoom = servers.sendCloseRoom.bind(servers);
	servers.sendCloseRoom = function (list, room) {
		closeCalls.push({
			urls: Array.from(list, function (server) { return server.url; }),
			room: room
		});
		return originalSendCloseRoom(list, room);
	};

	// Empty reserved rooms may be relocated to balance load.
	servers.setLoad(busyId, { main: 20, empty: 0 }, {}, false);
	servers.setLoad(idleId, {}, {}, false);
	servers.rebalance();
	assert.equal(closeCalls.length, 1);
	assert.equal(closeCalls[0].room, "empty");
	assert.deepEqual(closeCalls[0].urls, ["rt-busy.test:2556"]);
	assert.equal(servers.getServer("id", busyId).rooms.main, 20);
	assert.equal(servers.getServer("id", busyId).rooms.empty, undefined);
	assert.equal(servers.getServer("id", idleId).rooms.empty, 0);

	// Active rooms stay on their current server even when load is unbalanced.
	closeCalls.length = 0;
	servers.setLoad(busyId, { main: 20 }, {}, false);
	servers.setLoad(idleId, {}, {}, false);
	servers.rebalance();
	assert.equal(closeCalls.length, 0);
	assert.equal(servers.getServer("id", busyId).rooms.main, 20);
	assert.equal(servers.getServer("id", idleId).rooms.main, undefined);

	// A duplicate claim with one active server keeps the active server and
	// closes only the idle duplicate.
	closeCalls.length = 0;
	servers.setLoad(busyId, { main: 20 }, {}, false);
	servers.setLoad(idleId, { main: 0 }, {}, false);
	const owner = servers.getServerFromRoom("main");
	assert.equal(owner.url, "rt-busy.test:2556");
	assert.equal(closeCalls.length, 1);
	assert.equal(closeCalls[0].room, "main");
	assert.deepEqual(closeCalls[0].urls, ["rt-idle.test:2556"]);
	assert.equal(servers.getServer("id", busyId).rooms.main, 20);
	assert.equal(servers.getServer("id", idleId).rooms.main, undefined);

	// Multiple active duplicate claims are left untouched so no clients are
	// disconnected while the reports reconcile.
	closeCalls.length = 0;
	servers.setLoad(busyId, { main: 20 }, {}, false);
	servers.setLoad(idleId, { main: 5 }, {}, false);
	assert.ok(servers.getServerFromRoom("main"));
	assert.equal(closeCalls.length, 0);
	assert.equal(servers.getServer("id", busyId).rooms.main, 20);
	assert.equal(servers.getServer("id", idleId).rooms.main, 5);

	// Defense in depth: direct close-room calls also refuse active rooms.
	let closeServerCalls = 0;
	const originalCloseServer = servers.sendCloseRoomServer.bind(servers);
	servers.sendCloseRoomServer = function (server, room) {
		closeServerCalls++;
		return originalCloseServer(server, room);
	};
	servers.sendCloseRoom([servers.getServer("id", busyId)], "main");
	assert.equal(closeServerCalls, 0);
	assert.equal(servers.getServer("id", busyId).rooms.main, 20);

	const observability = servers.getObservability();
	assert.equal(observability.metrics.rebalanceChecks, 2);
	assert.equal(observability.metrics.rebalancesTriggered, 2);
	assert.equal(observability.metrics.activeRoomsSkipped, 2);
	assert.equal(observability.metrics.emptyRoomsRetargeted, 1);
	assert.equal(observability.metrics.activeRoomKeeps, 2);
	assert.equal(observability.metrics.closeRoomActiveSkips, 1);
	assert.equal(observability.metrics.closeRoomRequests, 2);
	assert.ok(observability.recentEvents.some(function (event) { return event.type === "rebalance"; }));
	assert.ok(observability.recentEvents.some(function (event) { return event.type === "handoff"; }));
});

test("load balancer ignores client capacity overrides and returns structured errors", function () {
	const fullServer = { id: "srv1", url: "rt1.test:2556", rooms: { main: 25 }, activity: {}, load: 0 };
	const harness = loadSwitch({ servers: [fullServer] });
	assert.equal(harness.port, 3552);

	const blocked = request(harness, "/getserver?room=main&maxoverride=true&specificoverride=true");
	assert.equal(blocked.status, 200);
	assert.equal(blocked.json.error, "Too many users");
	assert.equal(blocked.json.code, "room_full");
	assert.equal(blocked.json.server, undefined);

	fullServer.rooms.main = 24;
	const ok = request(harness, "/getserver?room=main&maxoverride=true&specificoverride=true", "203.0.113.11", { origin: "https://www.anondraw.com" });
	assert.equal(ok.status, 200);
	assert.equal(ok.json.server, "rt1.test:2556");
	assert.equal(ok.headers["Access-Control-Allow-Origin"], "https://www.anondraw.com");
	const otherOrigin = request(harness, "/getserver?room=main", "203.0.113.14", { origin: "https://evil.example" });
	assert.equal(otherOrigin.headers["Access-Control-Allow-Origin"], undefined);

	const missingRoom = request(harness, "/getserver", "203.0.113.12");
	assert.equal(missingRoom.status, 400);
	assert.equal(missingRoom.json.code, "missing_room");

	const invalidRoom = request(harness, "/getserver?room=bad%20room", "203.0.113.13");
	assert.equal(invalidRoom.status, 400);
	assert.equal(invalidRoom.json.code, "invalid_room");
});

test("load balancer returns 503 server_unavailable with Retry-After and rate-limits public endpoints", function () {
	const unavailableHarness = loadSwitch({ servers: [] });
	const unavailable = request(unavailableHarness, "/getserver?room=main");
	assert.equal(unavailable.status, 503);
	assert.equal(unavailable.json.code, "server_unavailable");
	assert.equal(unavailable.json.retryAfterMs, 2000);
	assert.equal(unavailable.headers["Retry-After"], "2");

	const noGame = request(unavailableHarness, "/getgameroom?maxoverride=true", "203.0.113.20");
	assert.equal(noGame.status, 503);
	assert.equal(noGame.json.code, "server_unavailable");

	const harness = loadSwitch({
		now: 1000,
		servers: [{ id: "srv1", url: "rt1.test:2556", rooms: {}, activity: {}, load: 0 }]
	});
	for (let i = 0; i < 30; i++) {
		const response = request(harness, "/getserver?room=main", "203.0.113.30");
		assert.equal(response.status, 200);
		assert.equal(response.json.server, "rt1.test:2556");
	}
	const limited = request(harness, "/getserver?room=main", "203.0.113.30");
	assert.equal(limited.status, 429);
	assert.equal(limited.json.code, "rate_limited");
	assert.equal(limited.json.retryAfterMs, 10000);
	assert.equal(limited.headers["Retry-After"], "10");

	const otherClient = request(harness, "/getserver?room=main", "203.0.113.31");
	assert.equal(otherClient.status, 200);

	harness.state.now = 11000;
	const afterWindow = request(harness, "/getserver?room=main", "203.0.113.30");
	assert.equal(afterWindow.status, 200);
	assert.equal(afterWindow.json.server, "rt1.test:2556");
});

test("load balancer keeps overload state across updates and clears it on recovery", function () {
	const servers = [{ id: "srv1", url: "rt1.test:2556", rooms: {}, activity: {}, load: 0, overloaded: false }];
	let currentRooms = { main: 1 };
	const harness = loadSwitch({
		servers: servers,
		getServerFromRoom: function () {
			if (servers[0].overloaded) return null;
			return servers[0];
		},
		getRooms: function () { return currentRooms; }
	});

	const marked = request(
		harness,
		"/getserver?room=main",
		"203.0.113.70"
	);
	assert.equal(marked.json.server, "rt1.test:2556");

	const overloadUpdate = request(
		harness,
		"/update?key=joinsecret&id=srv1&rooms=" + encodeURIComponent(JSON.stringify({ main: 1 })) + "&overloaded=true"
	);
	assert.equal(overloadUpdate.json.success, "Player count updated");
	assert.equal(servers[0].overloaded, true);
	assert.equal(harness.state.setLoads[harness.state.setLoads.length - 1].overloaded, true);
	const busy = request(harness, "/getserver?room=main", "203.0.113.71");
	assert.equal(busy.status, 503);
	assert.equal(busy.json.code, "server_unavailable");

	const recoveryUpdate = request(
		harness,
		"/update?key=joinsecret&id=srv1&rooms=" + encodeURIComponent(JSON.stringify({ main: 1 })) + "&overloaded=false"
	);
	assert.equal(recoveryUpdate.json.success, "Player count updated");
	assert.equal(servers[0].overloaded, false);
	const recovered = request(harness, "/getserver?room=main", "203.0.113.72");
	assert.equal(recovered.status, 200);
	assert.equal(recovered.json.server, "rt1.test:2556");
});

test("load balancer caches getrooms briefly and invalidates on updates", function () {
	const harness = loadSwitch({
		now: 1000,
		servers: [{ id: "srv1", url: "rt1.test:2556", rooms: {}, activity: {}, load: 0 }],
		rooms: { main: 3 },
		activity: { main: { drawingSince: 100, lastDrawingAt: 200 } }
	});
	const first = request(harness, "/getrooms");
	assert.equal(first.status, 200);
	assert.equal(first.json.rooms.main, 3);
	assert.equal(first.headers["Cache-Control"], "public, max-age=1");
	assert.deepEqual(first.json.activity.main, { drawingSince: 100, lastDrawingAt: 200 });

	harness.state.rooms = { main: 7 };
	const cached = request(harness, "/getrooms");
	assert.equal(cached.json.rooms.main, 3);

	harness.state.now += 1000;
	const refreshed = request(harness, "/getrooms");
	assert.equal(refreshed.json.rooms.main, 7);

	const updated = request(harness, "/update?key=joinsecret&id=srv1&rooms=" + encodeURIComponent(JSON.stringify({ main: 4 })));
	assert.equal(updated.status, 200);
	assert.equal(updated.json.success, "Player count updated");
	const afterUpdate = request(harness, "/getrooms");
	assert.equal(afterUpdate.json.rooms.main, 4);
	assert.equal(harness.state.setLoads.length, 1);
});

function createPlayerLookup(playerResponses, requests) {
	return function (options, callback) {
		const requestUrl = new URL(options.path, "https://lb.test");
		const uKey = requestUrl.searchParams.get("uKey");
		requests.push({ uKey: uKey, path: options.path });
		const entry = playerResponses[uKey];
		const req = {
			handlers: {},
			on: function (event, handler) {
				this.handlers[event] = handler;
				return this;
			},
			setTimeout: function () {},
			destroy: function (err) {
				if (this.handlers.error) this.handlers.error(err || new Error("destroyed"));
			},
			end: function () {
				if (entry && entry.networkError) {
					if (req.handlers.error) req.handlers.error(new Error(entry.networkError));
					return;
				}
				const resHandlers = {};
				const res = {
					statusCode: (entry && entry.statusCode) || 200,
					on: function (event, handler) {
						resHandlers[event] = handler;
						return res;
					}
				};
				callback(res);
				const body = entry && entry.raw !== undefined
					? entry.raw
					: JSON.stringify(entry && entry.body !== undefined ? entry.body : { error: "User not logged in!" });
				if (resHandlers.data) resHandlers.data(Buffer.from(body));
				if (resHandlers.end) resHandlers.end();
			}
		};
		return req;
	};
}

test("load balancer grants capacity entitlements from the player server and enforces hard limits", function () {
	const fullServer = { id: "srv1", url: "rt1.test:2556", rooms: { main: 24 }, activity: {}, load: 0 };
	const playerRequests = [];
	const playerResponses = {
		premium: { body: { memberlevel: 1, premium: true, capacityBypass: false } },
		bypass: { body: { memberlevel: 0, premium: false, capacityBypass: true } },
		guest: { body: { error: "User not logged in!" } },
		broken: { body: { error: "Database down" } }
	};
	const harness = loadSwitch({
		now: 1000,
		servers: [fullServer],
		playerRequest: createPlayerLookup(playerResponses, playerRequests)
	});

	// Nobody needs an entitlement lookup below the 25-user soft cap.
	const belowSoft = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.40");
	assert.equal(belowSoft.json.server, "rt1.test:2556");
	assert.equal(playerRequests.length, 0);

	// Client-supplied entitlement flags are ignored.
	fullServer.rooms.main = 25;
	const spoofed = request(
		harness,
		"/getserver?room=main&capacityBypass=true&premium=true&maxoverride=true&specificoverride=true",
		"203.0.113.41"
	);
	assert.equal(spoofed.json.code, "room_full");
	assert.equal(playerRequests.length, 0);

	// Without a uKey a full soft-cap room is rejected.
	const noKey = request(harness, "/getserver?room=main", "203.0.113.42");
	assert.equal(noKey.json.error, "Too many users");
	assert.equal(noKey.json.code, "room_full");

	// Unknown/expired sessions are treated as regular accounts.
	const guest = request(harness, "/getserver?room=main&uKey=guest", "203.0.113.43");
	assert.equal(guest.json.code, "room_full");

	// Premium accounts bypass the soft cap up to the hard cap of 40.
	const premium = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.44");
	assert.equal(premium.status, 200);
	assert.equal(premium.json.server, "rt1.test:2556");

	fullServer.rooms.main = 39;
	const premiumAt39 = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.45");
	assert.equal(premiumAt39.json.server, "rt1.test:2556");

	fullServer.rooms.main = 40;
	const premiumAt40 = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.46");
	assert.equal(premiumAt40.json.code, "room_full");

	// capacityBypass accounts bypass all capacity limits.
	const bypassAt40 = request(harness, "/getserver?room=main&uKey=bypass", "203.0.113.47");
	assert.equal(bypassAt40.json.server, "rt1.test:2556");
	fullServer.rooms.main = 200;
	const bypassAt200 = request(harness, "/getserver?room=main&uKey=bypass", "203.0.113.48");
	assert.equal(bypassAt200.json.server, "rt1.test:2556");

	// Player-server failures are retryable non-capacity errors.
	fullServer.rooms.main = 25;
	const broken = request(harness, "/getserver?room=main&uKey=broken", "203.0.113.49");
	assert.equal(broken.status, 503);
	assert.equal(broken.json.code, "entitlement_unavailable");
	assert.equal(broken.json.retryAfterMs, 2000);
	assert.equal(broken.headers["Retry-After"], "2");
	assert.equal(broken.json.server, undefined);

	// The fresh premium lookup at room 25 was cached, so only one lookup occurred.
	const premiumLookups = playerRequests.filter(function (entry) { return entry.uKey === "premium"; });
	assert.equal(premiumLookups.length, 1);
});

test("load balancer applies capacity rules uniformly across all room types", function () {
	const roomNames = ["main", "member_main", "user_5", "private_abc", "game_abc123", "private_game_abc1"];
	const fullServer = { id: "srv1", url: "rt1.test:2556", rooms: {}, activity: {}, load: 0 };
	const playerRequests = [];
	const playerResponses = {
		premium: { body: { memberlevel: 1, premium: true, capacityBypass: false } },
		bypass: { body: { memberlevel: 0, premium: false, capacityBypass: true } }
	};
	const harness = loadSwitch({
		now: 1000,
		servers: [fullServer],
		playerRequest: createPlayerLookup(playerResponses, playerRequests)
	});
	let ipCounter = 0;
	function getServer(room, uKey) {
		ipCounter++;
		const path = "/getserver?room=" + room + (uKey ? "&uKey=" + uKey : "");
		return request(harness, path, "198.51.100." + ipCounter);
	}

	for (const room of roomNames) {
		fullServer.rooms[room] = 24;
		assert.equal(getServer(room, "premium").json.server, "rt1.test:2556", room + " below soft cap");

		fullServer.rooms[room] = 25;
		assert.equal(getServer(room).json.code, "room_full", room + " guest at soft cap");
		assert.equal(getServer(room, "premium").json.server, "rt1.test:2556", room + " premium at soft cap");

		fullServer.rooms[room] = 39;
		assert.equal(getServer(room, "premium").json.server, "rt1.test:2556", room + " premium at 39 users");

		fullServer.rooms[room] = 40;
		assert.equal(getServer(room, "premium").json.code, "room_full", room + " premium at hard cap");
		assert.equal(getServer(room, "bypass").json.server, "rt1.test:2556", room + " bypass at hard cap");

		fullServer.rooms[room] = 120;
		assert.equal(getServer(room, "bypass").json.server, "rt1.test:2556", room + " bypass above hard cap");
	}
});

test("load balancer applies runtime capacity and retry settings", function () {
	const server = { id: "srv1", url: "rt1.test:2556", rooms: { main: 29 }, activity: {}, load: 0 };
	const playerRequests = [];
	const playerResponses = {
		premium: { body: { memberlevel: 1, premium: true, capacityBypass: false } },
		broken: { body: { error: "Database down" } }
	};
	const harness = loadSwitch({
		now: 1000,
		servers: [server],
		runtimeSettings: {
			roomSoftCap: 30,
			roomHardCap: 50,
			entitlementUnavailableRetryAfterMs: 4500
		},
		playerRequest: createPlayerLookup(playerResponses, playerRequests)
	});

	const belowSoft = request(harness, "/getserver?room=main", "203.0.113.80");
	assert.equal(belowSoft.json.server, "rt1.test:2556", "29 users is below configured soft cap 30");
	server.rooms.main = 30;
	const guest = request(harness, "/getserver?room=main", "203.0.113.81");
	assert.equal(guest.json.code, "room_full");
	const premium = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.82");
	assert.equal(premium.json.server, "rt1.test:2556");
	server.rooms.main = 49;
	const premium49 = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.83");
	assert.equal(premium49.json.server, "rt1.test:2556");
	server.rooms.main = 50;
	const premium50 = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.84");
	assert.equal(premium50.json.code, "room_full");

	server.rooms.main = 30;
	const broken = request(harness, "/getserver?room=main&uKey=broken", "203.0.113.85");
	assert.equal(broken.status, 503);
	assert.equal(broken.json.code, "entitlement_unavailable");
	assert.equal(broken.json.retryAfterMs, 4500);
	assert.equal(broken.headers["Retry-After"], "5");
});

test("load balancer caches entitlement replies briefly and retries transient failures", function () {
	const fullServer = { id: "srv1", url: "rt1.test:2556", rooms: { main: 25 }, activity: {}, load: 0 };
	const playerRequests = [];
	const playerResponses = {
		premium: { body: { memberlevel: 1, premium: true, capacityBypass: false } },
		flaky: { body: { error: "Database down" } }
	};
	const harness = loadSwitch({
		now: 1000,
		servers: [fullServer],
		playerRequest: createPlayerLookup(playerResponses, playerRequests)
	});

	const first = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.50");
	assert.equal(first.json.server, "rt1.test:2556");
	assert.equal(playerRequests.length, 1);

	harness.state.now = 6000;
	const cached = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.51");
	assert.equal(cached.json.server, "rt1.test:2556");
	assert.equal(playerRequests.length, 1);

	harness.state.now = 17000;
	playerResponses.premium = { body: { memberlevel: 0, premium: false, capacityBypass: false } };
	const refreshed = request(harness, "/getserver?room=main&uKey=premium", "203.0.113.52");
	assert.equal(refreshed.json.code, "room_full");
	assert.equal(playerRequests.length, 2);

	// Transient failures are not cached and can recover immediately.
	const failed = request(harness, "/getserver?room=main&uKey=flaky", "203.0.113.53");
	assert.equal(failed.status, 503);
	playerResponses.flaky = { body: { memberlevel: 0, premium: false, capacityBypass: true } };
	const recovered = request(harness, "/getserver?room=main&uKey=flaky", "203.0.113.54");
	assert.equal(recovered.json.server, "rt1.test:2556");
	assert.equal(playerRequests.filter(function (entry) { return entry.uKey === "flaky"; }).length, 2);
});

test("load balancer status endpoint exposes placement and entitlement metrics", function () {
	const fullServer = { id: "srv1", url: "rt1.test:2556", rooms: { main: 25 }, activity: {}, load: 0 };
	const playerRequests = [];
	const playerResponses = {
		premium: { body: { memberlevel: 1, premium: true, capacityBypass: false } },
		guest: { body: { error: "User not logged in!" } },
		broken: { body: { error: "Database down" } }
	};
	const harness = loadSwitch({
		now: 1000,
		servers: [fullServer],
		playerRequest: createPlayerLookup(playerResponses, playerRequests)
	});

	request(harness, "/getserver?room=main", "203.0.113.60");
	request(harness, "/getserver?room=main&uKey=premium", "203.0.113.61");
	request(harness, "/getserver?room=main&uKey=premium", "203.0.113.62");
	request(harness, "/getserver?room=main&uKey=guest", "203.0.113.63");
	request(harness, "/getserver?room=main&uKey=broken", "203.0.113.64");
	fullServer.rooms.main = 24;
	request(harness, "/getserver?room=main", "203.0.113.65");

	const unauthorized = request(harness, "/status?pass=wrong", "203.0.113.66");
	assert.equal(unauthorized.json.code, "unauthorized");
	assert.equal(unauthorized.json.metrics, undefined);

	const status = request(harness, "/status?pass=statussecret", "203.0.113.66");
	assert.equal(status.status, 200);
	assert.ok(Array.isArray(status.json.servers));
	assert.equal(status.json.metrics.at, 1000);
	assert.deepEqual(JSON.parse(JSON.stringify(status.json.metrics.placement)), {
		requests: 6,
		belowSoftAllowed: 1,
		entitlementChecks: 4,
		premiumAllowed: 2,
		capacityBypassAllowed: 0,
		roomFullRejected: 2,
		entitlementUnavailable: 1
	});
	const entitlements = status.json.metrics.entitlements;
	assert.equal(entitlements.requests, 4);
	assert.equal(entitlements.guestRequests, 0);
	assert.equal(entitlements.cacheMisses, 3);
	assert.equal(entitlements.cacheHits, 1);
	assert.equal(entitlements.upstreamRequests, 3);
	assert.equal(entitlements.upstreamSuccesses, 1);
	assert.equal(entitlements.upstreamErrors, 1);
	assert.equal(entitlements.invalidSessions, 1);
	assert.equal(entitlements.cacheEntries, 2);
	assert.equal(entitlements.pendingEntries, 0);
	assert.equal(status.json.metrics.runtimeSettings.loaded, true);
});

test("RateLimiter resets windows and reports retry delays", function () {
	const limiter = new RateLimiter({ windowMs: 1000, max: 2 });
	assert.equal(limiter.check("a", 0).allowed, true);
	assert.equal(limiter.check("a", 100).allowed, true);
	const blocked = limiter.check("a", 500);
	assert.equal(blocked.allowed, false);
	assert.equal(blocked.retryAfterMs, 500);
	assert.equal(limiter.check("b", 500).allowed, true);
	assert.equal(limiter.check("a", 1000).allowed, true);
});

function loadNetwork(finalStatus, responseText, responseHeaders) {
	const requests = [];
	function FakeXHR() {
		this.listeners = {};
		this.readyState = 0;
		this.status = 0;
		this.responseText = "";
	}
	FakeXHR.prototype.open = function (method, url) {
		this.method = method;
		this.url = url;
		requests.push(this);
	};
	FakeXHR.prototype.send = function () {
		this.readyState = 4;
		this.status = finalStatus;
		this.responseText = responseText;
		const listeners = this.listeners.readystatechange || [];
		for (const listener of listeners) listener.call(this);
	};
	FakeXHR.prototype.addEventListener = function (type, listener) {
		if (!this.listeners[type]) this.listeners[type] = [];
		this.listeners[type].push(listener);
	};
	FakeXHR.prototype.getResponseHeader = function (name) {
		const headers = responseHeaders || {};
		for (const key in headers) {
			if (key.toLowerCase() === String(name).toLowerCase()) return headers[key];
		}
		return null;
	};
	const sandbox = {
		console: console,
		XMLHttpRequest: FakeXHR,
		Date: Date,
		JSON: JSON,
		Object: Object,
		Array: Array,
		Math: Math,
		Number: Number,
		String: String,
		isFinite: isFinite,
		isNaN: isNaN,
		encodeURIComponent: encodeURIComponent
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(networkPath, "utf8"), sandbox, { filename: networkPath });
	return { Network: sandbox.Network, requests: requests };
}

test("Network client drops override flags and preserves structured retry metadata", function () {
	const loaded = loadNetwork(429, JSON.stringify({
		error: "Too many requests",
		code: "rate_limited",
		retryAfterMs: 2500
	}), { "Retry-After": "3" });
	const network = new loaded.Network("https://lb.test");
	let error = null;
	network.getServerFromRoom("main", true, true, function (err) { error = err; });
	assert.equal(loaded.requests.length, 1);
	assert.equal(loaded.requests[0].url, "https://lb.test/getserver?room=main");
	assert.equal(loaded.requests[0].url.indexOf("override"), -1);
	assert.ok(error);
	assert.equal(error.code, "rate_limited");
	assert.equal(error.retryAfterMs, 2500);
	assert.equal(error.status, 429);

	const legacy = loadNetwork(200, JSON.stringify({ error: "Too many users" }), {});
	const legacyNetwork = new legacy.Network("https://lb.test");
	let legacyError = null;
	legacyNetwork.getServerFromRoom("main", false, false, function (err) { legacyError = err; });
	assert.equal(legacyError.code, "");
	assert.match(legacyError.message, /Too many users/);

	const headerOnly = loadNetwork(503, "", { "Retry-After": "4" });
	const headerNetwork = new headerOnly.Network("https://lb.test");
	let headerError = null;
	headerNetwork.getServerFromRoom("main", false, false, function (err) { headerError = err; });
	assert.equal(headerError.code, "server_unavailable");
	assert.equal(headerError.retryAfterMs, 4000);
});

test("Network sends the account uKey with getserver placement requests", function () {
	const loaded = loadNetwork(200, JSON.stringify({ server: "rt1.test:2556" }), {});
	const network = new loaded.Network("https://lb.test", { uKey: "abc def/123" });
	let server = null;
	network.getServerFromRoom("main", false, false, function (err, value) {
		assert.equal(err, null);
		server = value;
	});
	assert.equal(server, "rt1.test:2556");
	assert.equal(loaded.requests.length, 1);
	assert.equal(
		loaded.requests[0].url,
		"https://lb.test/getserver?room=main&uKey=abc%20def%2F123"
	);

	const guest = loadNetwork(200, JSON.stringify({ server: "rt1.test:2556" }), {});
	const guestNetwork = new guest.Network("https://lb.test", {});
	guestNetwork.getServerFromRoom("main", false, false, function () {});
	assert.equal(guest.requests[0].url, "https://lb.test/getserver?room=main");
});

test("Network gameroom requests omit maxoverride and expose retryable errors", function () {
	const loaded = loadNetwork(503, JSON.stringify({
		error: "No server found",
		code: "server_unavailable",
		retryAfterMs: 2000
	}), { "Retry-After": "2" });
	const network = new loaded.Network("https://lb.test");
	let error = null;
	network._joinGame(true, function (err) { error = err; });
	assert.equal(loaded.requests.length, 1);
	assert.equal(loaded.requests[0].url, "https://lb.test/getgameroom");
	assert.equal(loaded.requests[0].url.indexOf("maxoverride"), -1);
	assert.equal(error.code, "server_unavailable");
	assert.equal(error.retryAfterMs, 2000);
	assert.equal(error.status, 503);
});

function loadDrawTogether(extra) {
	const timers = [];
	const sandbox = Object.assign({
		console: console,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		document: { addEventListener: function () {} },
		localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
		sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		setTimeout: function (fn, delay) {
			const timer = { id: timers.length + 1, fn: fn, delay: delay };
			timers.push(timer);
			return timer.id;
		},
		clearTimeout: function (id) {
			const index = timers.findIndex(function (timer) { return timer.id === id; });
			if (index !== -1) timers.splice(index, 1);
		},
		setInterval: function () { return 1; },
		clearInterval: function () {},
		Date: Date,
		Math: Math,
		Object: Object,
		Array: Array,
		String: String,
		Number: Number,
		Boolean: Boolean,
		JSON: JSON,
		isFinite: isFinite,
		isNaN: isNaN,
		encodeURIComponent: encodeURIComponent
	}, extra || {});
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	return { sandbox: sandbox, timers: timers, DrawTogether: sandbox.DrawTogether };
}

test("room load errors trust structured codes and compute jittered backoff delays", function () {
	const loaded = loadDrawTogether();
	assert.equal(loaded.sandbox.getRoomLoadErrorInfo("Too many users").capacity, true);
	assert.equal(loaded.sandbox.getRoomLoadErrorInfo({ message: "Too many users", code: "server_unavailable" }).capacity, false);
	assert.equal(loaded.sandbox.getRoomLoadErrorInfo({ message: "full", code: "room_full" }).capacity, true);
	assert.equal(loaded.sandbox.getRoomLoadErrorInfo({ message: "bad room", code: "invalid_room" }).retryable, false);

	const dt = Object.create(loaded.DrawTogether.prototype);
	assert.equal(dt.computeRoomRetryDelay(0, 0, 0), 500);
	assert.equal(dt.computeRoomRetryDelay(0, 0, 1), 1000);
	assert.equal(dt.computeRoomRetryDelay(1, 0, 0), 1000);
	assert.equal(dt.computeRoomRetryDelay(10, 0, 0), 15000);
	assert.equal(dt.computeRoomRetryDelay(0, 5000, 0), 5000);
	assert.equal(dt.computeRoomRetryDelay(0, 5000, 1), 6000);
});

function createChangeRoomHarness(loadRoom, random) {
	const loaded = loadDrawTogether();
	const dt = Object.create(loaded.DrawTogether.prototype);
	const calls = [];
	const warnings = [];
	dt.network = {
		loadRoom: function (room, specific, override, callback) {
			calls.push({ room: room, specific: specific, override: override });
			loadRoom(room, callback);
		}
	};
	dt.chat = { addMessage: function () {} };
	dt.paint = { clearSelection: function () {} };
	dt.hideSpawnGuidanceNotice = function () {};
	dt.clearProtectedRegions = function () {};
	dt.setLoading = function () {};
	dt.removeLoading = function () {};
	dt.warnUser = function (message) { warnings.push(message); };
	dt.onRoomLoadSuccess = function () {};
	if (typeof random === "number") {
		dt.computeRoomRetryDelay = function (attempt, serverDelay, _random, baseMs) {
			return loaded.DrawTogether.prototype.computeRoomRetryDelay.call(this, attempt, serverDelay, random, baseMs);
		};
	}
	return { loaded: loaded, dt: dt, calls: calls, warnings: warnings, timers: loaded.timers };
}

test("changeRoom retries transient failures on the same room using server retryAfterMs", function () {
	const harness = createChangeRoomHarness(function (room, callback) {
		callback({ message: "server unavailable", code: "server_unavailable", retryAfterMs: 5000 });
	}, 0);
	harness.dt.changeRoom("main", undefined, 0, 0, true, true);
	assert.equal(harness.calls.length, 1);
	assert.deepEqual(harness.calls[0], { room: "main", specific: true, override: false });
	assert.equal(harness.timers.length, 1);
	assert.equal(harness.timers[0].delay, 5000);
	assert.match(harness.warnings[0], /Failed to load room 'main'/);

	const timer = harness.loaded.timers.shift();
	timer.fn();
	assert.equal(harness.calls.length, 2);
	assert.equal(harness.calls[1].room, "main");
});

test("capacity failures keep advancing through numbered rooms with short jittered delays", function () {
	const harness = createChangeRoomHarness(function (room, callback) {
		callback({ message: "Too many users", code: "room_full" });
	}, 0);
	harness.dt.changeRoom("main", undefined, 0, 0, true, false);

	const delays = [];
	for (let i = 0; i < 10; i++) {
		const timer = harness.loaded.timers.shift();
		assert.ok(timer, "expected another fallback timer");
		delays.push(timer.delay);
		timer.fn();
	}
	assert.equal(harness.calls.length, 11);
	assert.deepEqual(
		harness.calls.map(function (call) { return call.room; }),
		["main", "main1", "main2", "main3", "main4", "main5", "main6", "main7", "main8", "main9", "main10"]
	);
	assert.equal(delays.length, 10);
	assert.ok(delays.every(function (delay) { return delay > 0 && delay <= 2000; }));
	assert.equal(harness.timers.length, 1, "fallback continues beyond main6");
	assert.equal(harness.warnings.some(function (warning) { return /Please choose another room/.test(warning); }), false);
});

test("structured transient errors retry the same room even if message text mentions capacity", function () {
	const harness = createChangeRoomHarness(function (room, callback) {
		callback({ message: "Too many users (handoff)", code: "room_unavailable", retryAfterMs: 500 });
	}, 0);
	harness.dt.changeRoom("main", undefined, 0, 0, true, false);
	assert.equal(harness.calls.length, 1);
	assert.equal(harness.calls[0].room, "main");
	assert.equal(harness.timers.length, 1);
	assert.equal(harness.timers[0].delay, 500);
	harness.timers.shift().fn();
	assert.equal(harness.calls.length, 2);
	assert.equal(harness.calls[1].room, "main");
});
