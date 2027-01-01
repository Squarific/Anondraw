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
	FakeServers.prototype.setLoad = function (id, rooms, activity) {
		state.setLoads.push({ id: id, rooms: rooms, activity: activity });
		const server = this.servers.find(function (entry) { return entry.id === id; });
		if (!server) return false;
		server.rooms = rooms;
		server.activity = activity || {};
		state.rooms = rooms;
		return true;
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
					request: function () {
						return { on: function () {}, end: function () {} };
					}
				};
			}
			if (id === "url") return require("node:url");
			if (id === "./scripts/Servers.js") return FakeServers;
			if (id === "./scripts/RateLimiter.js") return RateLimiter;
			if (id === "./scripts/UpdatePayload.js") return UpdatePayload;
			throw new Error("Unexpected require: " + id);
		}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(switchPath, "utf8"), sandbox, { filename: switchPath });
	return { state: state, handler: state.handler, port: state.port };
}

function request(harness, url, ip) {
	const result = { status: 0, headers: {}, body: "", json: null };
	const req = {
		method: "GET",
		url: url,
		connection: { remoteAddress: ip || "203.0.113.10" }
	};
	const res = {
		writeHead: function (status, headers) {
			result.status = status;
			result.headers = headers || {};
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
	const ok = request(harness, "/getserver?room=main&maxoverride=true&specificoverride=true", "203.0.113.11");
	assert.equal(ok.status, 200);
	assert.equal(ok.json.server, "rt1.test:2556");
	assert.equal(ok.headers["Access-Control-Allow-Origin"], "*");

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

	const updated = request(harness, "/update?id=srv1&rooms=" + encodeURIComponent(JSON.stringify({ main: 4 })));
	assert.equal(updated.status, 200);
	assert.equal(updated.json.success, "Player count updated");
	const afterUpdate = request(harness, "/getrooms");
	assert.equal(afterUpdate.json.rooms.main, 4);
	assert.equal(harness.state.setLoads.length, 1);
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
