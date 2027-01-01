"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");
const test = require("node:test");
const url = require("node:url");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const UpdatePayload = require(path.join(root, "src", "server", "loadBalancer", "scripts", "UpdatePayload.js"));
const RateLimiter = require(path.join(root, "src", "server", "loadBalancer", "scripts", "RateLimiter.js"));
const PlayerEntitlements = require(path.join(root, "src", "server", "loadBalancer", "scripts", "PlayerEntitlements.js"));
const RoomValidation = require(path.join(root, "src", "common", "RoomValidation.js"));
const InternalTls = require(path.join(root, "src", "common", "InternalTls.js"));
const registerPath = path.join(root, "src", "server", "realTime", "scripts", "Register.js");

function loadRegister() {
	const originalRead = fs.readFileSync;
	fs.readFileSync = function (file) {
		const value = String(file);
		if (value.endsWith("privkey.pem") || value.endsWith("cert.pem") || value.endsWith("chain.pem")) {
			return Buffer.from("");
		}
		return originalRead.apply(fs, arguments);
	};
	try {
		delete require.cache[require.resolve(registerPath)];
		return require(registerPath);
	} finally {
		fs.readFileSync = originalRead;
	}
}

function makeFakeRequest(onResponse) {
	const req = new EventEmitter();
	req.options = null;
	req.payload = null;
	req.timeoutMs = null;
	req.onResponse = onResponse;
	req.end = function (payload) {
		req.payload = Buffer.isBuffer(payload) ? payload.toString("utf8") : String(payload || "");
	};
	req.setTimeout = function (timeoutMs) {
		req.timeoutMs = timeoutMs;
	};
	req.destroy = function (err) {
		req.emit("error", err || new Error("destroyed"));
	};
	req.respond = function (body) {
		const res = new EventEmitter();
		req.onResponse(res);
		res.emit("data", Buffer.from(body));
		res.emit("end");
	};
	return req;
}

function loadSwitch() {
	const calls = [];
	let handler = null;
	let listenedPort = null;
	const fakeConfig = {
		service: {
			loadbalancer: {
				password: { join: "join-code", status: "status-code" },
				port: 3552
			}
		},
		permfolder: "/certs",
		insecure: true
	};
	function FakeServers(code) {
		this.code = code;
		this.servers = [];
		this.setLoad = function (id, rooms, activity, overloaded) {
			calls.push({ id: id, rooms: rooms, activity: activity, overloaded: overloaded });
			return id === "server-1";
		};
	}
	const fakeHttps = {
		createServer: function (options, requestHandler) {
			handler = requestHandler;
			return {
				listen: function (port) { listenedPort = port; }
			};
		}
	};
	const fakeFs = {
		readFileSync: function () { return Buffer.from(""); }
	};
	const source = fs.readFileSync(path.join(root, "src", "server", "loadBalancer", "switch.js"), "utf8");
	const sandbox = {
		console: { log: function () {}, error: console.error },
		require: function (id) {
			if (id === "../../common/nice_console_log.js") return {};
			if (id === "../../common/RoomValidation.js") return RoomValidation;
			if (id === "../../common/InternalTls.js") return InternalTls;
			if (id === "./environment.js") return { config: "config" };
			if (id === "./scripts/Servers.js") return FakeServers;
			if (id === "./scripts/UpdatePayload.js") return UpdatePayload;
			if (id === "./scripts/RateLimiter.js") return RateLimiter;
			if (id === "./scripts/PlayerEntitlements.js") return PlayerEntitlements;
			if (id === "./scripts/RegistryStore.js") {
				return function FakeRegistryStore() {
					this.loadActive = function (now, callback) { callback(null, []); };
				};
			}
			if (id === "../../common/runtimeSettingsClient.js") {
				return function FakeRuntimeSettingsClient() {
					this.get = function () {
						return {
							roomSoftCap: 25,
							roomHardCap: 40,
							overloadRoomLimit: 15,
							overloadLagThresholdMs: 150,
							overloadMemoryLimitMb: 1024,
							overloadCooldownMs: 30000,
							serverBusyRetryAfterMs: 5000,
							roomUnavailableRetryAfterMs: 2000,
							entitlementUnavailableRetryAfterMs: 2000
						};
					};
					this.getMetrics = function () { return { loaded: false, settings: this.get() }; };
					this.start = function () {};
				};
			}
			if (id === "config") return fakeConfig;
			if (id === "fs") return fakeFs;
			if (id === "https") return fakeHttps;
			if (id === "url") return url;
			throw new Error("Unexpected require: " + id);
		},
		module: { exports: {} },
		exports: {}
	};
	vm.createContext(sandbox);
	vm.runInContext(source, sandbox, { filename: "switch.js" });

	function invoke(method, requestUrl, body) {
		return new Promise(function (resolve) {
			const req = new EventEmitter();
			req.method = method;
			req.url = requestUrl;
			req.headers = {};
			req.connection = { remoteAddress: "8.8.8.8" };
			const res = {
				statusCode: 200,
				headers: {},
				body: "",
				writeHead: function (code, headers) {
					this.statusCode = code;
					this.headers = headers || {};
				},
				end: function (data) {
					if (data !== undefined) this.body += Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
					resolve(this);
				}
			};
			handler(req, res);
			if (body !== undefined) {
				setImmediate(function () {
					req.emit("data", Buffer.from(body));
					req.emit("end");
				});
			}
		});
	}

	return {
		invoke: invoke,
		calls: calls,
		getPort: function () { return listenedPort; }
	};
}

test("switch /update accepts POST JSON and keeps legacy GET compatibility", async function () {
	const lb = loadSwitch();
	const postResponse = await lb.invoke(
		"POST",
		"/update?key=join-code",
		JSON.stringify({
			id: "server-1",
			rooms: { main: 2 },
			activity: { main: { drawingSince: 100, lastDrawingAt: 200 } },
			overloaded: true
		})
	);
	assert.equal(postResponse.statusCode, 200);
	assert.equal(postResponse.body, '{"success": "Player count updated"}');
	assert.deepEqual(JSON.parse(JSON.stringify(lb.calls[0])), {
		id: "server-1",
		rooms: { main: 2 },
		activity: { main: { drawingSince: 100, lastDrawingAt: 200 } },
		overloaded: true
	});

	const getResponse = await lb.invoke(
		"GET",
		"/update?key=join-code&id=server-1&rooms=" + encodeURIComponent('{"main":1}') +
			"&activity=" + encodeURIComponent('{"main":{"drawingSince":1,"lastDrawingAt":2}}') +
			"&overloaded=1"
	);
	assert.equal(getResponse.body, '{"success": "Player count updated"}');
	assert.deepEqual(JSON.parse(JSON.stringify(lb.calls[1])), {
		id: "server-1",
		rooms: { main: 1 },
		activity: { main: { drawingSince: 1, lastDrawingAt: 2 } },
		overloaded: true
	});

	const badJson = await lb.invoke("POST", "/update?key=join-code", "{oops");
	assert.equal(badJson.body, '{"error": "Update body was not valid JSON!"}');

	const badRooms = await lb.invoke("POST", "/update?key=join-code", JSON.stringify({
		id: "server-1",
		rooms: { "bad room": 1 }
	}));
	assert.match(badRooms.body, /invalid room name or player count/);

	const badOverloaded = await lb.invoke("POST", "/update?key=join-code", JSON.stringify({
		id: "server-1",
		rooms: {},
		overloaded: "yes"
	}));
	assert.match(badOverloaded.body, /Overloaded must be a boolean/);

	const unknown = await lb.invoke("POST", "/update?key=join-code", JSON.stringify({
		id: "missing",
		rooms: {}
	}));
	assert.equal(unknown.body, '{"error": "No server with this id"}');

	const unauthorized = await lb.invoke("POST", "/update", JSON.stringify({ id: "server-1", rooms: {} }));
	assert.match(unauthorized.body, /Wrong update 'key'/);
});

test("Register.sendHeartbeat refreshes lease expiry and fails fast on lease_lost", function () {
	const Register = loadRegister();
	const originalRequest = https.request;
	const requests = [];
	https.request = function (options, callback) {
		const req = makeFakeRequest(callback);
		req.options = options;
		requests.push(req);
		return req;
	};
	try {
		const register = Object.create(Register.prototype);
		register.id = "server-id";
		register.key = "join-code";
		register.server = "lb.test";
		register.leaseToken = "lease-token";
		register.leaseTtlMs = 60000;
		register.heartbeatIntervalMs = 20000;
		register.leaseExpiresAt = Date.now() + 60000;
		register.leaseLost = false;
		register.heartbeatInFlight = false;
		let scheduledDelay = null;
		let lostReason = null;
		register.scheduleHeartbeat = function (delay) { scheduledDelay = delay; };
		register.handleLeaseLost = function (reason) { lostReason = reason; };

		register.sendHeartbeat();
		assert.equal(requests.length, 1);
		assert.equal(requests[0].options.method, "POST");
		assert.equal(requests[0].options.path, "/heartbeat?key=join-code");
		assert.deepEqual(JSON.parse(requests[0].payload), { id: "server-id", leaseToken: "lease-token" });
		const refreshedExpiry = Date.now() + 60000;
		requests[0].respond('{"success":"Lease refreshed","leaseExpiresAt":' + refreshedExpiry + '}');
		assert.equal(register.leaseExpiresAt, refreshedExpiry);
		assert.equal(register.heartbeatInFlight, false);
		assert.ok(scheduledDelay >= 15000 && scheduledDelay <= 23000);

		register.leaseExpiresAt = Date.now() + 60000;
		register.sendHeartbeat();
		assert.equal(requests.length, 2);
		requests[1].respond('{"error":"lease_lost"}');
		assert.equal(lostReason, "lease_lost");
		assert.equal(register.heartbeatInFlight, false);
	} finally {
		https.request = originalRequest;
		delete require.cache[require.resolve(registerPath)];
	}
});

test("UpdatePayload validates room counts, drawing activity and overload flag", function () {
	assert.equal(UpdatePayload.validateRooms({ main: 3, user_42: 0 }), null);
	assert.match(UpdatePayload.validateRooms([]), /must be an object/);
	assert.match(UpdatePayload.validateRooms({ "bad room": 1 }), /invalid room name/);
	assert.match(UpdatePayload.validateRooms({ main: -1 }), /invalid room name or player count/);
	assert.match(UpdatePayload.validateRooms({ main: "2" }), /invalid room name or player count/);

	assert.equal(UpdatePayload.validateActivity({}), null);
	assert.equal(UpdatePayload.validateActivity({
		main: { drawingSince: 100, lastDrawingAt: 150 }
	}), null);
	assert.match(UpdatePayload.validateActivity([]), /must be an object/);
	assert.match(UpdatePayload.validateActivity({
		main: { drawingSince: 200, lastDrawingAt: 100 }
	}), /invalid room or drawing timestamps/);
	assert.match(UpdatePayload.validateActivity({
		"bad room": { drawingSince: 1, lastDrawingAt: 2 }
	}), /invalid room or drawing timestamps/);

	assert.equal(UpdatePayload.validateOverloaded(undefined), null);
	assert.equal(UpdatePayload.validateOverloaded(null), null);
	assert.equal(UpdatePayload.validateOverloaded(true), null);
	assert.equal(UpdatePayload.validateOverloaded(false), null);
	assert.match(UpdatePayload.validateOverloaded("true"), /must be a boolean/);
});

test("Register.updatePlayerCount posts JSON and coalesces overlapping updates", function () {
	const Register = loadRegister();
	const originalRequest = https.request;
	const requests = [];
	https.request = function (options, callback) {
		const req = makeFakeRequest(callback);
		req.options = options;
		requests.push(req);
		return req;
	};

	try {
		const register = Object.create(Register.prototype);
		register.id = "server-id";
		register.key = "join-code";
		register.server = "lb.test";
		register.leaseToken = "lease-token-1";
		register.leaseTtlMs = 60000;
		register.updateInFlight = false;
		register.updatePending = false;
		register.register = function () {};
		register.scheduleHeartbeat = function () {};
		const sockets = new Map([
			["s1", { room: "main" }],
			["s2", { room: "main" }]
		]);
		register.io = {
			sockets: {
				sockets: sockets,
				adapter: { rooms: new Map([["main", new Set(["s1", "s2"])]]) }
			}
		};
		let overloaded = true;
		register.protocol = {
			getDrawingActivity: function () {
				return { main: { drawingSince: 100, lastDrawingAt: 200 } };
			},
			isOverloaded: function () {
				return overloaded;
			}
		};

		register.updatePlayerCount();
		assert.equal(requests.length, 1);
		assert.equal(requests[0].options.method, "POST");
		assert.equal(requests[0].options.path, "/update?key=join-code");
		assert.equal(requests[0].options.headers["Content-Type"], "application/json");
		assert.equal(requests[0].timeoutMs, 30000);
		const payload = JSON.parse(requests[0].payload);
		assert.deepEqual(payload, {
			id: "server-id",
			leaseToken: "lease-token-1",
			rooms: { main: 2 },
			activity: { main: { drawingSince: 100, lastDrawingAt: 200 } },
			overloaded: true
		});
		assert.equal(Number(requests[0].options.headers["Content-Length"]), Buffer.byteLength(requests[0].payload));

		// Several updates while one request is in flight coalesce into one follow-up.
		sockets.set("s3", { room: "user_42" });
		register.io.sockets.adapter.rooms.set("user_42", new Set(["s3"]));
		overloaded = false;
		register.updatePlayerCount();
		register.updatePlayerCount();
		assert.equal(requests.length, 1);
		assert.equal(register.updatePending, true);

		requests[0].respond('{"success": "Player count updated"}');
		assert.equal(register.updateInFlight, true);
		assert.equal(requests.length, 2);
		const followUp = JSON.parse(requests[1].payload);
		assert.deepEqual(followUp.rooms, { main: 2, user_42: 1 });
		assert.equal(followUp.overloaded, false);

		requests[1].respond('{"success": "Player count updated"}');
		assert.equal(register.updateInFlight, false);
		assert.equal(register.updatePending, false);
		assert.equal(requests.length, 2);
	} finally {
		https.request = originalRequest;
		delete require.cache[require.resolve(registerPath)];
	}
});

test("Register.updatePlayerCount fails fast on lost lease and clears in-flight state", function () {
	const Register = loadRegister();
	const originalRequest = https.request;
	const requests = [];
	https.request = function (options, callback) {
		const req = makeFakeRequest(callback);
		req.options = options;
		requests.push(req);
		return req;
	};
	try {
		const register = Object.create(Register.prototype);
		register.id = "old-id";
		register.server = "lb.test";
		register.leaseToken = "old-lease";
		register.updateInFlight = false;
		register.updatePending = false;
		let registrations = 0;
		let lostReason = null;
		register.register = function () { registrations++; };
		register.handleLeaseLost = function (reason) { lostReason = reason; };
		register.io = {
			sockets: {
				sockets: new Map(),
				adapter: { rooms: new Map() }
			}
		};
		register.protocol = null;
		register.updatePlayerCount();
		assert.equal(JSON.parse(requests[0].payload).overloaded, false);
		requests[0].respond('{"error": "lease_lost"}');
		assert.equal(registrations, 0);
		assert.equal(lostReason, "lease_lost");
		assert.equal(register.updateInFlight, false);
	} finally {
		https.request = originalRequest;
		delete require.cache[require.resolve(registerPath)];
	}
});
