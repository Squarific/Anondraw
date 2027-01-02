"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const networkPath = path.join(root, "src", "server", "realTime", "scripts", "Network.js");
const PngValidation = require(path.join(root, "src", "common", "PngValidation.js"));
const RoomValidation = require(path.join(root, "src", "common", "RoomValidation.js"));
const runtimeSettingsModule = require("../src/common/runtimeSettings.js");

function loadNetwork() {
	const stats = { polygons: 0, circles: 0 };
	class Vector {
		constructor(x, y) {
			this.x = x || 0;
			this.y = y || 0;
		}
		rotate() { return this; }
		add() { return this; }
	}
	class Polygon {
		constructor(pos, points) {
			this.pos = pos;
			this.points = points;
			this.calcPoints = (points || []).map(function (point) {
				return { x: point.x || 0, y: point.y || 0 };
			});
			stats.polygons++;
		}
	}
	class Circle {
		constructor(pos, radius) {
			this.pos = pos;
			this.r = radius;
			stats.circles++;
		}
	}
	const SAT = {
		Vector: Vector,
		Polygon: Polygon,
		Circle: Circle,
		testPolygonCircle: function () { return true; },
		testPolygonPolygon: function () { return true; }
	};

	let source = fs.readFileSync(networkPath, "utf8");
	source = source.replace(/import\("rbush"\)/g, 'Promise.resolve(require("rbush"))');

	const sandbox = {
		console: console,
		Date: Date,
		Math: Math,
		isFinite: isFinite,
		parseInt: parseInt,
		parseFloat: parseFloat,
		JSON: JSON,
		Object: Object,
		Array: Array,
		Error: Error,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		module: { exports: {} },
		exports: {},
		require: function (id) {
			if (id === "./names.js") return ["Alice", "Bob"];
			if (id === "./GameRoom.js") {
				return class GameRoom {
					constructor() {
						this.players = [];
						this.currentPlayer = null;
					}
					addEventListener() {}
					join(socket) { this.players.push(socket); }
					leave(socket) {
						const index = this.players.indexOf(socket);
						if (index !== -1) this.players.splice(index, 1);
					}
					chatmessage() { return false; }
				};
			}
			if (id === "canvas") {
				return {
					createCanvas: function () {
						return { getContext: function () { return { measureText: function () { return { width: 0 }; } }; } };
					}
				};
			}
			if (id === "../../../common/spamGuard.js") return function SpamGuard() {};
			if (id === "../../../common/PngValidation.js") return PngValidation;
			if (id === "../../../common/RoomValidation.js") return RoomValidation;
			if (id === "../../../common/SafeUrl.js") return require(path.join(root, "src", "common", "SafeUrl.js"));
			if (id === "../../../common/CanvasChunkBounds.js") return require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
			if (id === "../../../common/CustomBrush.js") return require(path.join(root, "src", "common", "CustomBrush.js"));
			if (id === "../../../common/RegionRules.js") return require(path.join(root, "src", "common", "RegionRules.js"));
			if (id === "../../../common/runtimeSettings.js") return runtimeSettingsModule;
			if (id === "rbush") {
				const RBush = class RBush {
					constructor() {
						this.items = [];
					}
					insert(item) {
						this.items.push(item);
					}
					all() {
						return this.items.slice();
					}
					search() {
						return [];
					}
				};
				return { default: RBush };
			}
			if (id === "sat") return SAT;
			throw new Error("Unexpected require: " + id);
		}
	};
	sandbox.global = sandbox;
	vm.createContext(sandbox);
	vm.runInContext(source, sandbox, { filename: networkPath });
	return { Protocol: sandbox.module.exports, SAT: SAT, stats: stats, sandbox: sandbox };
}

function createRegionTree(regions) {
	return {
		isEmpty: regions.length === 0,
		all: function () { return regions.slice(); },
		search: function (bounds) {
			return regions.filter(function (region) {
				return !(bounds.maxX < region.minX || bounds.minX > region.maxX ||
					bounds.maxY < region.minY || bounds.minY > region.maxY);
			});
		}
	};
}

test("roomNeedsRegionCheck skips unrestricted non-main rooms", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.protectedRegions = {
		main: { isEmpty: false },
		empty: { isEmpty: true },
		guarded: { isEmpty: false }
	};
	assert.equal(protocol.roomNeedsRegionCheck("main"), true);
	assert.equal(protocol.roomNeedsRegionCheck("main2"), true);
	assert.equal(protocol.roomNeedsRegionCheck("empty"), false);
	assert.equal(protocol.roomNeedsRegionCheck("guarded"), true);
	assert.equal(protocol.roomNeedsRegionCheck("unknown"), false);
	assert.equal(protocol.roomNeedsRegionCheck(""), false);
});

test("isInSpawnRegion fast-rejects distant objects without creating SAT boxes", function () {
	const { Protocol, SAT, stats } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	const outside = new SAT.Circle(new SAT.Vector(0, 0), 5);
	const info = protocol.isInSpawnRegion([outside]);
	assert.equal(info.inSpawnArea, false);
	assert.equal(stats.polygons, 0);
});

test("isInSpawnRegion caches spawn boxes for objects inside spawn areas", function () {
	const { Protocol, SAT, stats } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	const insideFirstSpawn = new SAT.Circle(new SAT.Vector(311111, 338360), 5);
	const info = protocol.isInSpawnRegion([insideFirstSpawn]);
	assert.equal(info.inSpawnArea, true);
	const polygonsAfterFirst = stats.polygons;
	assert.ok(polygonsAfterFirst > 0);

	protocol.isInSpawnRegion([insideFirstSpawn]);
	assert.equal(stats.polygons, polygonsAfterFirst, "spawn boxes should be reused");
});

test("server advertises its minimum required client version", function () {
	const { Protocol } = loadNetwork();
	assert.equal(Protocol.MIN_CLIENT_VERSION, 15);
});

test("queuePpBroadcast batches multiple senders and flushes one ppb event", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	const emitted = [];
	protocol.io = {
		to: function (room) {
			return {
				emit: function (event, payload) {
					emitted.push([room, event, payload]);
				}
			};
		}
	};
	protocol.ppBatches = {};
	protocol.ppBatchTimers = {};
	protocol.metrics = {
		ppBatchFlushes: 0,
		ppBatchPoints: 0,
		ppBatchLastPoints: 0,
		ppBatchMaxPoints: 0,
		ppBatchLastEntries: 0,
		ppBatchMaxEntries: 0
	};

	protocol.queuePpBroadcast("main", "a", [1, 2]);
	protocol.queuePpBroadcast("main", "a", [2, 3]);
	protocol.queuePpBroadcast("main", "b", [4, 5]);
	assert.ok(protocol.ppBatchTimers.main, "queue should schedule a flush timer");
	protocol.flushPpBatch("main");

	assert.equal(protocol.ppBatchTimers.main, undefined);
	assert.deepEqual(JSON.parse(JSON.stringify(emitted)), [
		["main", "ppb", [["a", [[1, 2], [2, 3]]], ["b", [[4, 5]]]]]
	]);
	assert.equal(protocol.metrics.ppBatchFlushes, 1);
	assert.equal(protocol.metrics.ppBatchPoints, 3);
	assert.equal(protocol.metrics.ppBatchLastPoints, 3);
	assert.equal(protocol.metrics.ppBatchMaxPoints, 3);
	assert.equal(protocol.metrics.ppBatchLastEntries, 2);
	assert.equal(protocol.metrics.ppBatchMaxEntries, 2);
});

test("overload mode lowers room limits and recovers after cooldown", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.metrics = { overloadActivations: 0, overloadRejectedJoins: 0 };
	protocol.overload = { active: false, until: 0, reason: "", activations: 0, rejectedJoins: 0 };
	let lbUpdates = 0;
	protocol.register = { updatePlayerCount: function () { lbUpdates++; } };

	const now = Date.now();
	assert.equal(protocol.isOverloaded(now), false);
	assert.equal(protocol.getEffectiveMaxUsersInRoom(now), 40);

	protocol.activateOverload("event_loop_lag", now);
	assert.equal(protocol.isOverloaded(now), true);
	assert.equal(protocol.getEffectiveMaxUsersInRoom(now), 15);
	assert.equal(protocol.overload.reason, "event_loop_lag");
	assert.equal(protocol.metrics.overloadActivations, 1);
	assert.equal(lbUpdates, 1, "overload activation should notify the load balancer");

	protocol.activateOverload("event_loop_lag", now + 1000);
	assert.equal(protocol.metrics.overloadActivations, 1, "sustained overload should extend, not recount");
	assert.equal(lbUpdates, 1, "extending overload should not churn the load balancer");

	const runtime = protocol.getRuntimeMetrics();
	assert.equal(runtime.overload.active, true);
	assert.equal(runtime.overload.roomLimit, 15);

	assert.equal(protocol.isOverloaded(now + 31000), false);
	assert.equal(protocol.getEffectiveMaxUsersInRoom(now + 31000), 40);
	assert.equal(lbUpdates, 2, "overload recovery should notify the load balancer");
});

test("event-loop monitor measures each interval and recovers after delayed startup samples", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.metrics = {
		eventLoopLagLastMs: 0,
		eventLoopLagMaxMs: 0,
		eventLoopLagTotalMs: 0,
		eventLoopLagSamples: 0,
		eventLoopLagHighSamples: 0,
		overloadActivations: 0,
		overloadRejectedJoins: 0
	};
	protocol.overload = {
		active: false,
		until: 0,
		reason: "",
		activations: 0,
		rejectedJoins: 0
	};

	assert.equal(protocol.recordEventLoopSample(0), 0);
	assert.equal(protocol.recordEventLoopSample(1600), 600);
	assert.equal(protocol.metrics.eventLoopLagHighSamples, 1);
	assert.equal(protocol.isOverloaded(1600), false);
	// The next normal interval reports zero lag and clears the high sample count.
	assert.equal(protocol.recordEventLoopSample(2600), 0);
	assert.equal(protocol.metrics.eventLoopLagLastMs, 0);
	assert.equal(protocol.metrics.eventLoopLagHighSamples, 0);
	assert.equal(protocol.recordEventLoopSample(4200), 600);
	assert.equal(protocol.recordEventLoopSample(5200), 0);
	assert.equal(protocol.isOverloaded(5200), false);

	// Two genuinely consecutive slow samples still activate load shedding.
	assert.equal(protocol.recordEventLoopSample(6600), 400);
	assert.equal(protocol.recordEventLoopSample(7800), 200);
	assert.equal(protocol.metrics.eventLoopLagHighSamples, 2);
	assert.equal(protocol.overload.activations, 1);
	assert.equal(protocol.isOverloaded(7800), true);
	assert.equal(protocol.isOverloaded(7800 + 30 * 1000), false);
	let now = 8800;
	for (let i = 0; i < 30; i++) {
		assert.equal(protocol.recordEventLoopSample(now), 0);
		now += 1000;
	}
	assert.equal(protocol.metrics.eventLoopLagHighSamples, 0);
	assert.equal(protocol.overload.activations, 1);
	assert.equal(protocol.isOverloaded(now), false);
});

test("getRuntimeMetrics reports connections, ppb queue and event-loop data", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.metrics = {
		startedAt: Date.now() - 1000,
		connectionsTotal: 3,
		disconnectionsTotal: 1,
		outdatedClientsCurrent: 1,
		outdatedClientReports: 2,
		pathPointsAccepted: 5,
		ppBatchFlushes: 2,
		ppBatchPoints: 9,
		ppBatchLastPoints: 4,
		ppBatchMaxPoints: 4,
		ppBatchLastEntries: 2,
		ppBatchMaxEntries: 2,
		roomCleanups: 1,
		roomCleanupErrors: 0,
		entitlementChecks: 4,
		entitlementSuccesses: 3,
		entitlementFailures: 1,
		entitlementInvalidSessions: 1,
		entitlementStale: 2,
		entitlementWaits: 5,
		capacityBypassGrants: 2,
		capacityBypassJoinAllows: 3,
		eventLoopLagLastMs: 3,
		eventLoopLagMaxMs: 8,
		eventLoopLagTotalMs: 12,
		eventLoopLagSamples: 4
	};
	protocol.ppBatches = {
		main: {
			a: [[1, 2], [2, 3]],
			b: [[3, 4]]
		}
	};
	protocol.io = {
		sockets: {
			sockets: new Map([
				["s1", { room: "main" }],
				["s2", { room: "main" }],
				["s3", { capacityBypass: true }]
			])
		}
	};
	const metrics = protocol.getRuntimeMetrics();
	assert.equal(metrics.minClientVersion, 15);
	assert.equal(metrics.activeSockets, 3);
	assert.equal(metrics.activeRooms, 1);
	assert.equal(metrics.connectionsTotal, 3);
	assert.equal(metrics.disconnectionsTotal, 1);
	assert.deepEqual(JSON.parse(JSON.stringify(metrics.outdatedClients)), { current: 1, reports: 2 });
	assert.equal(metrics.pathPointsAccepted, 5);
	assert.equal(metrics.ppb.flushes, 2);
	assert.equal(metrics.ppb.pointsBatched, 9);
	assert.equal(metrics.ppb.pendingRooms, 1);
	assert.equal(metrics.ppb.pendingPoints, 3);
	assert.equal(metrics.roomCleanup.unloaded, 1);
	assert.deepEqual(JSON.parse(JSON.stringify(metrics.entitlements)), {
		checks: 4,
		successes: 3,
		failures: 1,
		invalidSessions: 1,
		stale: 2,
		waits: 5,
		capacityBypassGrants: 2,
		capacityBypassJoinAllows: 3,
		capacityBypassCurrent: 1
	});
	assert.deepEqual(JSON.parse(JSON.stringify(metrics.eventLoopLagMs)), { last: 3, avg: 3, max: 8 });
	assert.equal(typeof metrics.memoryMB.rss, "number");
	assert.equal(metrics.activeConnections.activeSockets, 3);
	assert.equal(metrics.activeConnections.uniqueIps, 1);
	assert.equal(metrics.activeConnections.guestSockets, 3);
	assert.equal(metrics.activeConnections.ips.length, 1);
});

test("getConnectionSnapshot groups sockets by IP, room and account", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.metrics = {};
	protocol.io = {
		sockets: {
			sockets: new Map([
				["s1", { ip: "1.2.3.4", userid: 7, name: "alice", room: "main", connectedAt: 100 }],
				["s2", { ip: "1.2.3.4", room: "main", connectedAt: 200 }],
				["s3", { ip: "5.6.7.8", userid: 8, name: "bob", room: "private_x", connectedAt: 150 }]
			])
		}
	};
	const snapshot = protocol.getConnectionSnapshot();
	assert.equal(snapshot.activeSockets, 3);
	assert.equal(snapshot.activeRooms, 2);
	assert.equal(snapshot.uniqueIps, 2);
	assert.equal(snapshot.uniqueAccounts, 2);
	assert.equal(snapshot.guestSockets, 1);
	assert.equal(snapshot.authenticatedSockets, 2);
	assert.equal(snapshot.ips.length, 2);
	assert.equal(snapshot.ips[0].ip, "1.2.3.4");
	assert.equal(snapshot.ips[0].connections, 2);
	assert.equal(snapshot.ips[0].authenticated, 1);
	assert.equal(snapshot.ips[0].guests, 1);
	assert.equal(snapshot.ips[0].accounts[0].name, "alice");
	assert.equal(snapshot.ips[0].rooms[0].room, "main");
	assert.equal(snapshot.ips[0].earliestConnectedAt, 100);
	assert.equal(snapshot.rooms[0].room, "main");
	assert.equal(snapshot.rooms[0].sockets, 2);
	assert.equal(snapshot.rooms[0].accounts, 1);
});

test("isBrushInsideProtectedRegion fast-rejects far brushes without SAT allocations", function () {
	const { Protocol, stats } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	let searches = 0;
	protocol.protectedRegions = {
		main: {
			isEmpty: false,
			search: function (bounds) {
				searches++;
				assert.ok(bounds.minX <= 995 && bounds.maxX >= 1015);
				return [];
			}
		}
	};
	const result = protocol.isBrushInsideProtectedRegion(0, 1, [1000, 1000], [1010, 1005], 5, "main");
	assert.equal(result.isAllowed, true);
	assert.equal(stats.polygons, 0);
	assert.equal(stats.circles, 0);
	assert.equal(searches, 1);
});

test("isBrushInsideProtectedRegion falls back to exact SAT checks near spawn", function () {
	const { Protocol, stats } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.protectedRegions = {
		main: {
			isEmpty: false,
			search: function () { return []; }
		}
	};
	const result = protocol.isBrushInsideProtectedRegion(0, 1, [311111, 338360], [311120, 338365], 5, "main");
	assert.equal(typeof result.inSpawnArea, "boolean");
	assert.ok(stats.circles >= 2, "near-spawn brush should use SAT circles");
	assert.ok(stats.polygons >= 1, "near-spawn brush should use SAT polygons");
});

test("isBrushInsideProtectedRegion falls back when a region overlaps the brush bounds", function () {
	const { Protocol, stats } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.protectedRegions = {
		room1: {
			isEmpty: false,
			search: function () {
				return [{
					id: 7,
					owner: 2,
					minRepAllowed: 100,
					last_username: "Owner",
					minX: 900,
					minY: 900,
					maxX: 1100,
					maxY: 1100,
					satBox: {}
				}];
			}
		}
	};
	const result = protocol.isBrushInsideProtectedRegion(0, 1, [1000, 1000], [1010, 1005], 5, "room1");
	assert.equal(result.isAllowed, false);
	assert.equal(result.regionid, 7);
	assert.ok(stats.circles >= 2);
	assert.ok(stats.polygons >= 1);
});

test("isBrushInsideProtectedRegion checks symmetry copies for spawn and protected regions", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.protectedRegions = {
		main: createRegionTree([]),
		room1: createRegionTree([{
			id: 7,
			owner: 2,
			minRepAllowed: 100,
			last_username: "Owner",
			minX: 900,
			minY: 900,
			maxX: 1100,
			maxY: 1100,
			satBox: {}
		}])
	};

	const originalOnly = protocol.isBrushInsideProtectedRegion(0, 1, [0, 338360], [10, 338360], 5, "main");
	assert.equal(originalOnly.isAllowed, true);

	const spawnCopy = protocol.isBrushInsideProtectedRegion(
		0, 1, [0, 338360], [10, 338360], 5, "main",
		{ mode: "vertical", folds: 6, x: 155555.5, y: 338360 }
	);
	assert.equal(spawnCopy.inSpawnArea, true);

	const regionCopy = protocol.isBrushInsideProtectedRegion(
		0, 1, [0, 1000], [10, 1000], 5, "room1",
		{ mode: "vertical", folds: 6, x: 500, y: 1000 }
	);
	assert.equal(regionCopy.isAllowed, false);
	assert.equal(regionCopy.regionid, 7);

	const allowedCopy = protocol.isBrushInsideProtectedRegion(
		0, 1, [0, 1000], [10, 1000], 5, "room1",
		{ mode: "vertical", folds: 6, x: 2000, y: 1000 }
	);
	assert.equal(allowedCopy.isAllowed, true);
});

test("realtime drawings check protected regions and spawn areas for symmetry copies", function () {
	const harness = createRealtimeJoinHarness();
	const added = [];
	const messages = [];
	const sent = [];
	harness.protocol.protectedRegions.room1 = createRegionTree([{
		id: 7,
		owner: 2,
		minRepAllowed: 100,
		last_username: "Owner",
		minX: 900,
		minY: 900,
		maxX: 1100,
		maxY: 1100,
		satBox: {}
	}]);
	harness.protocol.protectedRegions.main = createRegionTree([]);
	harness.protocol.noteRoomDrawingActivity = function () {};
	harness.protocol.informClient = function (socket, message) { messages.push(message); };
	harness.protocol.sendDrawing = function (room, id, drawing) { sent.push([room, id, drawing]); };
	harness.protocol.drawTogether.addDrawing = function (room, drawing, callback) {
		added.push(drawing);
		callback();
	};
	harness.protocol.drawTogether.inkUsageFromDrawing = function () { return 0; };
	const socket = harness.connectSocket();
	socket.permissions = {};
	socket.reputation = 0;
	socket.ink = 1000;
	socket.userid = 1;

	let result = "pending";
	socket.room = "room1";
	socket.handlers.drawing({
		type: "line",
		x: 0, y: 1000, x1: 10, y1: 1000,
		size: 5,
		color: "#ff0000",
		symmetry: { mode: "vertical", folds: 6, x: 500, y: 1000 }
	}, function (value) { result = value; });
	assert.equal(added.length, 0);
	assert.equal(result && result.isAllowed, false);
	assert.ok(messages.some(function (message) { return /protected/i.test(message); }));

	messages.length = 0;
	result = "pending";
	socket.room = "main";
	socket.handlers.drawing({
		type: "line",
		x: 0, y: 338360, x1: 10, y1: 338360,
		size: 5,
		color: "#ff0000",
		symmetry: { mode: "vertical", folds: 6, x: 155555.5, y: 338360 }
	}, function (value) { result = value; });
	assert.equal(added.length, 0);
	assert.ok(messages.some(function (message) { return /spawn/i.test(message); }));

	result = "pending";
	socket.handlers.drawing({
		type: "line",
		x: 0, y: 338360, x1: 10, y1: 338360,
		size: 5,
		color: "#ff0000"
	}, function (value) { result = value; });
	assert.equal(added.length, 1);
	assert.equal(sent.length, 1);
});

test("realtime symmetry region checks cover shape, gradient and text copies", function () {
	const cases = [
		{
			name: "shape",
			drawing: {
				type: "shape", shape: "rectangle", mode: "both",
				points: [[0, 1000], [10, 1010]], size: 4, color: "#ff0000"
			}
		},
		{
			name: "gradient",
			drawing: {
				type: "gradient", gradient: "linear",
				x1: 0, y1: 1000, x2: 10, y2: 1000,
				bounds: { x: 0, y: 1000, width: 10, height: 10 },
				stops: [[0, "#ff0000"], [1, "#0000ff"]]
			}
		},
		{
			name: "text",
			drawing: {
				type: "text", text: "hello", x: 0, y: 1000, size: 5, color: "#ff0000"
			}
		}
	];

	for (const testCase of cases) {
		const harness = createRealtimeJoinHarness();
		const added = [];
		const messages = [];
		harness.protocol.protectedRegions.room1 = createRegionTree([{
			id: 7,
			owner: 2,
			minRepAllowed: 100,
			last_username: "Owner",
			minX: 900,
			minY: 900,
			maxX: 1100,
			maxY: 1200,
			satBox: {}
		}]);
		harness.protocol.noteRoomDrawingActivity = function () {};
		harness.protocol.informClient = function (socket, message) { messages.push(message); };
		harness.protocol.sendDrawing = function () {};
		harness.protocol.drawTogether.addDrawing = function (room, drawing, callback) {
			added.push(drawing);
			callback();
		};
		const socket = harness.connectSocket();
		socket.room = "room1";
		socket.permissions = {};
		socket.reputation = 0;
		socket.ink = 1000;
		socket.userid = 1;
		socket.handlers.drawing(Object.assign({}, testCase.drawing, {
			symmetry: { mode: "vertical", folds: 6, x: 500, y: 1000 }
		}), function () {});
		assert.equal(added.length, 0, testCase.name + " symmetry copy should be blocked");
		assert.ok(messages.some(function (message) { return /protected/i.test(message); }),
			testCase.name + " symmetry copy should report the protected region");
	}
});

test("realtime path points apply stored symmetry to protected-region checks", function () {
	const harness = createRealtimeJoinHarness();
	const addedPoints = [];
	const messages = [];
	harness.protocol.protectedRegions.room1 = createRegionTree([{
		id: 7,
		owner: 2,
		minRepAllowed: 100,
		last_username: "Owner",
		minX: 900,
		minY: 900,
		maxX: 1100,
		maxY: 1100,
		satBox: {}
	}]);
	harness.protocol.noteRoomDrawingActivity = function () {};
	harness.protocol.queuePpBroadcast = function () {};
	harness.protocol.informClient = function (socket, message) { messages.push(message); };
	harness.protocol.drawTogether.paths = {
		room1: {
			"socket-1": {
				symmetry: { mode: "vertical", folds: 6, x: 500, y: 1000 },
				color: "#ff0000",
				size: 5,
				layer: 0,
				points: []
			}
		}
	};
	harness.protocol.drawTogether.addPathPoint = function (room, id, point) {
		addedPoints.push(point);
		return true;
	};
	harness.protocol.drawTogether.inkUsageFromPath = function () { return 0; };
	const socket = harness.connectSocket();
	socket.room = "room1";
	socket.permissions = {};
	socket.reputation = 0;
	socket.ink = 1000;
	socket.lastPathSize = 5;

	let result = "pending";
	socket.handlers.pp([10, 1000], function (value) { result = value; });
	assert.equal(addedPoints.length, 0);
	assert.equal(result && result.isAllowed, false);
	assert.ok(messages.some(function (message) { return /protected/i.test(message); }));
	assert.equal(socket.lastPathPoint, undefined);

	harness.protocol.drawTogether.paths.room1["socket-1"].symmetry = null;
	result = "pending";
	socket.handlers.pp([10, 1000], function (value) { result = value; });
	assert.equal(result, true);
	assert.equal(addedPoints.length, 1);
});

test("room drawing activity tracks sessions, resets after gaps and expires stale entries", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.drawingActivity = {};
	protocol.register = null;

	function snapshot(now) {
		return JSON.parse(JSON.stringify(protocol.getDrawingActivity(now)));
	}

	protocol.noteRoomDrawingActivity("main", 1000);
	protocol.noteRoomDrawingActivity("main", 10000);
	assert.deepEqual(snapshot(15000), {
		main: { drawingSince: 1000, lastDrawingAt: 10000 }
	});

	// A gap longer than the session window starts a new drawing session.
	protocol.noteRoomDrawingActivity("main", 50000);
	assert.deepEqual(snapshot(50000), {
		main: { drawingSince: 50000, lastDrawingAt: 50000 }
	});

	// Stale activity is not reported to the load balancer.
	assert.deepEqual(snapshot(81000), {});

	protocol.noteRoomDrawingActivity("user_5", 82000);
	protocol.clearRoomDrawingActivity("user_5");
	assert.deepEqual(snapshot(82000), {});
});

test("normalizeChatMessage accepts longer chat messages up to 1024 characters", function () {
	const { sandbox } = loadNetwork();
	const max = 1024;
	const atLimit = sandbox.normalizeChatMessage("a".repeat(max), max);
	assert.equal(atLimit.error, undefined);
	assert.equal(atLimit.text.length, max);
	assert.equal(sandbox.normalizeChatMessage("a".repeat(max + 1), max).error, "too_long");
	assert.equal(sandbox.normalizeChatMessage("a".repeat(max * 4 + 1), max).error, "too_long");
});

test("inkTick divides shared low-reputation IP ink without quadratic scanning", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.informClient = function () {};
	const emitted = [];
	function makeSocket(ip, reputation, ink, uKey) {
		return {
			ip: ip,
			reputation: reputation,
			uKey: uKey,
			ink: ink || 0,
			lastIpInkMessage: Date.now(),
			emit: function (event, value) { emitted.push([this, event, value]); }
		};
	}
	const first = makeSocket("1.2.3.4", 0, 0);
	const second = makeSocket("1.2.3.4", 0, 0);
	const highRep = makeSocket("1.2.3.4", 100, 0, "session-key");
	const other = makeSocket("5.6.7.8", 0, 0);
	protocol.io = {
		sockets: {
			sockets: new Map([
				["first", first],
				["second", second],
				["high", highRep],
				["other", other]
			])
		}
	};
	protocol.inkTick();
	assert.equal(first.ink, 300);
	assert.equal(second.ink, 150);
	assert.equal(highRep.ink, 300 + 1500 * 100);
	assert.equal(other.ink, 300);
	assert.equal(emitted.length, 4);
});

test("inkTick skips redundant setink emits once a socket reaches its cap", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.informClient = function () {};
	const emitted = [];
	const guest = {
		ip: "1.2.3.4",
		reputation: 0,
		uKey: undefined,
		ink: 5000,
		lastIpInkMessage: Date.now(),
		emit: function (event, value) { emitted.push([event, value]); }
	};
	const member = {
		ip: "1.2.3.5",
		reputation: 0,
		uKey: "session-key",
		ink: 200000,
		lastIpInkMessage: Date.now(),
		emit: function (event, value) { emitted.push([event, value]); }
	};
	const broken = {
		ip: "1.2.3.6",
		reputation: 0,
		uKey: undefined,
		ink: NaN,
		lastIpInkMessage: Date.now(),
		emit: function (event, value) { emitted.push([event, value]); }
	};
	protocol.io = {
		sockets: {
			sockets: new Map([["guest", guest], ["member", member], ["broken", broken]])
		}
	};
	protocol.inkTick();
	assert.equal(guest.ink, 5000);
	assert.equal(member.ink, 200000);
	assert.equal(broken.ink, 300);
	assert.deepEqual(emitted, [["setink", 300]]);
});

test("idle room cleanup flushes and releases room caches when empty", function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.protectedRegions = { main: {} };
	protocol.clickableAreas = { main: [] };
	protocol.gameRooms = {};
	protocol.drawingActivity = { main: { drawingSince: 1, lastDrawingAt: 2 } };
	protocol.roomCleanupTimers = {};
	protocol.roomCleanupInProgress = {};
	protocol.io = {
		sockets: { adapter: { rooms: new Map([["main", new Set()]]) } }
	};
	const calls = [];
	protocol.drawTogether = {
		flushRoom: function (room, callback) {
			calls.push(["flush", room]);
			callback(null);
		},
		unloadRoom: function (room) {
			calls.push(["unload", room]);
		}
	};
	protocol.cleanupIdleRoom("main");
	assert.deepEqual(calls, [["flush", "main"], ["unload", "main"]]);
	assert.equal(protocol.protectedRegions.main, undefined);
	assert.equal(protocol.clickableAreas.main, undefined);
	assert.equal(protocol.drawingActivity.main, undefined);
	assert.equal(protocol.roomCleanupInProgress.main, undefined);

	// An occupied room must not be cleaned up.
	delete protocol.protectedRegions.main;
	protocol.protectedRegions.main = { keep: true };
	protocol.io.sockets.adapter.rooms.set("main", new Set(["socket-1"]));
	protocol.cleanupIdleRoom("main");
	assert.ok(protocol.protectedRegions.main, "occupied room cache must stay");
});

function createRealtimeJoinHarness(options) {
	options = options || {};
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	if (options.runtimeSettings) {
		const defaults = runtimeSettingsModule.toRuntime(runtimeSettingsModule.normalize({}));
		const current = Object.assign({}, defaults, options.runtimeSettings);
		protocol.runtimeSettingsClient = {
			get: function () { return Object.assign({}, current); },
			getMetrics: function () { return { loaded: true, settings: Object.assign({}, current) }; }
		};
	}
	protocol.protectedRegions = {};
	protocol.clickableAreas = {};
	protocol.gameRooms = {};
	protocol.leftSocketIpAndId = {};
	protocol.ppBatches = {};
	protocol.ppBatchTimers = {};
	protocol.drawingActivity = {};
	protocol.roomCleanupTimers = {};
	protocol.roomCleanupInProgress = {};
	protocol.metrics = {
		startedAt: Date.now(),
		connectionsTotal: 0,
		disconnectionsTotal: 0,
		outdatedClientsCurrent: 0,
		outdatedClientReports: 0,
		pathPointsAccepted: 0,
		ppBatchFlushes: 0,
		ppBatchPoints: 0,
		ppBatchLastPoints: 0,
		ppBatchMaxPoints: 0,
		ppBatchLastEntries: 0,
		ppBatchMaxEntries: 0,
		roomCleanups: 0,
		roomCleanupErrors: 0,
		protectedRegionLoads: 0,
		protectedRegionSuccesses: 0,
		protectedRegionFailures: 0,
		protectedRegionRetries: 0,
		entitlementChecks: 0,
		entitlementSuccesses: 0,
		entitlementFailures: 0,
		entitlementInvalidSessions: 0,
		entitlementStale: 0,
		entitlementWaits: 0,
		capacityBypassGrants: 0,
		capacityBypassJoinAllows: 0,
		overloadActivations: 0,
		overloadRejectedJoins: 0,
		eventLoopLagLastMs: 0,
		eventLoopLagMaxMs: 0,
		eventLoopLagTotalMs: 0,
		eventLoopLagSamples: 0,
		eventLoopLagHighSamples: 0
	};
	const rooms = new Map();
	const roomCounts = options.roomCounts || {};
	for (const roomName in roomCounts) {
		const ids = new Set();
		for (let i = 0; i < roomCounts[roomName]; i++) ids.add("existing-" + i);
		rooms.set(roomName, ids);
		protocol.protectedRegions[roomName] = { all: function () { return []; } };
		protocol.clickableAreas[roomName] = [];
	}
	const playerRequests = [];
	let connectionHandler = null;
	const protocolEmits = [];
	protocol.io = {
		on: function (event, handler) {
			if (event === "connection") connectionHandler = handler;
		},
		to: function (room) {
			return {
				emit: function (event, payload) {
					protocolEmits.push({ room: room, event: event, payload: payload });
				}
			};
		},
		sockets: {
			sockets: new Map(),
			adapter: { rooms: rooms }
		}
	};
	protocol.players = {
		isBanned: function (ip, callback) { callback(null, { banned: false }); },
		getReputationFromUKey: function (uKey, callback) { callback(null, { rep: 0 }); },
		request: function (method, args, callback) {
			playerRequests.push({ method: method, args: args });
			if (method === "getmemberlevel") {
				if (options.onMemberLevel) options.onMemberLevel(args, callback);
				else callback(null, { memberlevel: 0, premium: false, capacityBypass: false });
				return;
			}
			if (method === "getpermission") {
				callback(null, { level: 7 });
				return;
			}
			if (method === "getclickableareas") {
				callback(null, { areas: [] });
				return;
			}
			if (method === "getProtectedRegionsAndPermissions") {
				if (options.onProtectedRegions) options.onProtectedRegions(args, callback);
				else callback(null, { permissions: [], regions: [] });
				return;
			}
			callback(null, {});
		},
		setName: function () {}
	};
	protocol.register = {
		isOurs: function (room, callback) { callback(null, true); },
		updatePlayerCount: function () {}
	};
	protocol.drawTogether = {
		ensureLayers: function (room, callback) { callback(); },
		getLayers: function () { return []; },
		getDrawings: function (room, callback) { callback(null, []); },
		getPaths: function (room, callback) { callback(null, []); },
		finalizePath: function () {},
		resolveLayerId: function () { return 0; }
	};
	Protocol.prototype.bindIO.call(protocol);

	function connectSocket() {
		const handlers = {};
		const emitted = [];
		const socket = {
			id: "socket-1",
			handshake: { address: "203.0.113.9" },
			name: "Guest",
			handlers: handlers,
			emitted: emitted,
			on: function (event, handler) {
				handlers[event] = handler;
			},
			emit: function (event, payload) {
				emitted.push({ event: event, payload: payload });
			},
			join: function (room) {
				let set = rooms.get(room);
				if (!set) {
					set = new Set();
					rooms.set(room, set);
				}
				set.add(socket.id);
			},
			leave: function (room) {
				const set = rooms.get(room);
				if (set) set.delete(socket.id);
			},
			disconnect: function () {},
			broadcast: {
				to: function () {
					return { emit: function () {} };
				}
			}
		};
		protocol.io.sockets.sockets.set(socket.id, socket);
		connectionHandler(socket);
		return socket;
	}

	return {
		Protocol: Protocol,
		protocol: protocol,
		connectSocket: connectSocket,
		playerRequests: playerRequests,
		protocolEmits: protocolEmits,
		rooms: rooms
	};
}

test("overload shedding rejects excess joins with retry metadata and preserves existing clients", function () {
	const harness = createRealtimeJoinHarness({ roomCounts: { busy: 15, open: 1 } });
	const now = Date.now();
	harness.protocol.activateOverload("event_loop_lag", now);

	const existingClients = harness.rooms.get("busy");
	assert.equal(existingClients.size, 15);
	const socket = harness.connectSocket();

	let rejected = "pending";
	socket.handlers.changeroom("busy", function (err) {
		rejected = err;
	});
	assert.equal(typeof rejected, "object");
	assert.equal(rejected.code, "server_unavailable");
	assert.equal(rejected.retryAfterMs, 5000);
	assert.match(rejected.message, /busy right now/i);
	assert.equal(socket.room, undefined);
	assert.equal(harness.protocol.metrics.overloadRejectedJoins, 1);
	assert.equal(harness.protocol.overload.rejectedJoins, 1);
	assert.equal(harness.rooms.get("busy"), existingClients);
	assert.equal(existingClients.size, 15, "existing clients must stay connected during overload");

	// Joins below the reduced limit are still accepted while overloaded.
	let openResult = "pending";
	socket.handlers.changeroom("open", function (err) {
		openResult = err === null ? "joined" : err;
	});
	assert.equal(openResult, "joined");
	assert.equal(socket.room, "open");

	// After the cooldown expires the normal 40-user room limit returns.
	assert.equal(harness.protocol.isOverloaded(now + 31 * 1000), false);
	let recovered = "pending";
	socket.handlers.changeroom("busy", function (err) {
		recovered = err === null ? "joined" : err;
	});
	assert.equal(recovered, "joined");
	assert.equal(socket.room, "busy");
});

test("realtime waits for pending entitlements, enforces hard cap and honors capacityBypass", function () {
	const pendingMemberLevels = [];
	const harness = createRealtimeJoinHarness({
		roomCounts: { full: 40, open: 1 },
		onMemberLevel: function (args, callback) {
			pendingMemberLevels.push({ args: args, callback: callback });
		}
	});
	const socket = harness.connectSocket();
	assert.equal(socket.capacityBypass, false);
	assert.equal(socket.authPending, false);

	// Authentication/entitlement lookup starts but has not completed yet.
	socket.handlers.uKey("session-bypass", false);
	assert.equal(socket.authPending, true);
	assert.equal(pendingMemberLevels.length, 1);
	assert.equal(pendingMemberLevels[0].args.uKey, "session-bypass");

	let joinResult = "pending";
	socket.handlers.changeroom("full", function (err) {
		joinResult = err === null ? "joined" : err;
	});
	assert.equal(joinResult, "pending", "join must wait for pending entitlement decision");
	assert.equal(socket.room, undefined);

	// Complete the lookup with capacityBypass and the queued join proceeds.
	pendingMemberLevels[0].callback(null, {
		memberlevel: 0,
		premium: false,
		capacityBypass: true,
		userid: 7,
		role: "user"
	});
	assert.equal(socket.authPending, false);
	assert.equal(socket.capacityBypass, true);
	assert.equal(joinResult, "joined");
	assert.equal(socket.room, "full");
	assert.equal(harness.protocol.metrics.entitlementChecks, 1);
	assert.equal(harness.protocol.metrics.entitlementSuccesses, 1);
	assert.equal(harness.protocol.metrics.entitlementWaits, 1);
	assert.equal(harness.protocol.metrics.capacityBypassGrants, 1);
	assert.equal(harness.protocol.metrics.capacityBypassJoinAllows, 1);

	// Regular and premium accounts still hit the hard 40-user room cap in realtime.
	const regularHarness = createRealtimeJoinHarness({ roomCounts: { full: 40 } });
	const regularSocket = regularHarness.connectSocket();
	regularSocket.name = "uberlord";
	let regularResult = "pending";
	regularSocket.handlers.changeroom("full", function (err) {
		regularResult = err === null ? "joined" : err;
	});
	assert.equal(regularResult, "Too many users", "name-based uberlord bypass must be gone");

	const premiumPending = [];
	const premiumHarness = createRealtimeJoinHarness({
		roomCounts: { full: 40 },
		onMemberLevel: function (args, callback) { premiumPending.push(callback); }
	});
	const premiumSocket = premiumHarness.connectSocket();
	premiumSocket.handlers.uKey("session-premium", false);
	let premiumResult = "pending";
	premiumSocket.handlers.changeroom("full", function (err) {
		premiumResult = err === null ? "joined" : err;
	});
	assert.equal(premiumResult, "pending");
	premiumPending[0](null, {
		memberlevel: 2,
		premium: true,
		capacityBypass: false,
		userid: 8,
		role: "user"
	});
	assert.equal(premiumResult, "Too many users");
	assert.equal(premiumSocket.room, undefined);
	assert.equal(premiumHarness.protocol.metrics.entitlementChecks, 1);
	assert.equal(premiumHarness.protocol.metrics.entitlementSuccesses, 1);
	assert.equal(premiumHarness.protocol.metrics.capacityBypassGrants, 0);
	assert.equal(premiumHarness.protocol.metrics.capacityBypassJoinAllows, 0);
});

test("realtime enforces capacity and capacityBypass consistently across all room types", function () {
	const roomNames = ["main", "member_main", "user_5", "private_abc", "game_abc123", "private_game_abc12"];
	for (const room of roomNames) {
		const harness = createRealtimeJoinHarness({
			roomCounts: { [room]: 40 },
			onMemberLevel: function (args, callback) {
				callback(null, args.uKey === "bypass-key"
					? { memberlevel: 0, premium: false, capacityBypass: true, userid: 9, role: "user" }
					: { memberlevel: 2, premium: true, capacityBypass: false, userid: 8, role: "user" });
			}
		});

		const guest = harness.connectSocket();
		let guestResult = "pending";
		guest.handlers.changeroom(room, function (err) {
			guestResult = err === null ? "joined" : err;
		});
		assert.equal(guestResult, "Too many users", room + " guest hard cap");
		assert.equal(guest.room, undefined);

		const premium = harness.connectSocket();
		premium.handlers.uKey("premium-key", false);
		let premiumResult = "pending";
		premium.handlers.changeroom(room, function (err) {
			premiumResult = err === null ? "joined" : err;
		});
		assert.equal(premiumResult, "Too many users", room + " premium hard cap");
		assert.equal(premium.room, undefined);

		const bypass = harness.connectSocket();
		bypass.handlers.uKey("bypass-key", false);
		let bypassResult = "pending";
		bypass.handlers.changeroom(room, function (err) {
			bypassResult = err === null ? "joined" : err;
		});
		assert.equal(bypassResult, "joined", room + " capacityBypass join");
		assert.equal(bypass.room, room);
		assert.equal(harness.protocol.metrics.capacityBypassJoinAllows, 1, room + " bypass counter");
		assert.equal(harness.rooms.get(room).size, 41, room + " bypass placed over hard cap");
	}
});

test("realtime joins wait for protected regions and fail retryably without crashing", async function () {
	const regionRequests = [];
	const harness = createRealtimeJoinHarness({
		runtimeSettings: { roomUnavailableRetryAfterMs: 1700 },
		onProtectedRegions: function (args, callback) {
			regionRequests.push({ room: args.room, callback: callback });
		}
	});
	const socket = harness.connectSocket();
	let joinResult = "pending";
	socket.handlers.changeroom("fresh", function (err, drawings) {
		joinResult = err || { joined: true, drawings: drawings };
	});
	for (let i = 0; i < 5 && !regionRequests.length; i++) await Promise.resolve();
	assert.equal(regionRequests.length, 1);
	assert.equal(regionRequests[0].room, "fresh");
	assert.equal(joinResult, "pending", "join must wait for protected regions");
	assert.equal(socket.room, undefined);
	assert.equal(harness.rooms.has("fresh"), false);

	// A transient player-server failure returns a retryable error and does not
	// cache a room without protected-region checks.
	regionRequests[0].callback("connect ECONNREFUSED 127.0.0.1:4552");
	assert.equal(joinResult.code, "server_unavailable");
	assert.equal(joinResult.retryAfterMs, 1700);
	assert.equal(socket.room, undefined);
	assert.equal(harness.rooms.has("fresh"), false);
	assert.equal(harness.protocol.metrics.protectedRegionLoads, 1);
	assert.equal(harness.protocol.metrics.protectedRegionFailures, 1);
	assert.equal(harness.protocol.metrics.protectedRegionSuccesses, 0);

	// Retrying after the player server returns succeeds and builds the index.
	let retryResult = "pending";
	socket.handlers.changeroom("fresh", function (err) {
		retryResult = err === null ? "joined" : err;
	});
	for (let i = 0; i < 5 && regionRequests.length < 2; i++) await Promise.resolve();
	assert.equal(regionRequests.length, 2);
	regionRequests[1].callback(null, {
		permissions: [{ regionId: 7, userId: 5, last_username: "Friend" }],
		regions: [{ id: 7, owner: 1, minRepAllowed: 10, minX: 1, minY: 2, maxX: 3, maxY: 4 }]
	});
	assert.equal(retryResult, "joined");
	assert.equal(socket.room, "fresh");
	assert.equal(harness.protocol.protectedRegions.fresh.isEmpty, false);
	assert.equal(harness.protocol.protectedRegions.fresh.all().length, 1);
	const regionPermissions = harness.protocol.protectedRegions.fresh.all()[0].permissions;
	assert.equal(regionPermissions.length, 1);
	assert.equal(regionPermissions[0].id, 5);
	assert.equal(regionPermissions[0].oldName, "Friend");
	assert.equal(harness.protocol.metrics.protectedRegionLoads, 2);
	assert.equal(harness.protocol.metrics.protectedRegionSuccesses, 1);
	assert.equal(harness.protocol.metrics.protectedRegionFailures, 1);

	// Malformed data is rejected safely instead of throwing.
	const malformedRequests = [];
	const malformedHarness = createRealtimeJoinHarness({
		onProtectedRegions: function (args, callback) { malformedRequests.push(callback); }
	});
	const malformedSocket = malformedHarness.connectSocket();
	let malformedResult = "pending";
	malformedSocket.handlers.changeroom("guarded", function (err) {
		malformedResult = err === null ? "joined" : err;
	});
	for (let i = 0; i < 5 && !malformedRequests.length; i++) await Promise.resolve();
	malformedRequests[0](null, { permissions: null, regions: [] });
	assert.equal(malformedResult.code, "server_unavailable");
	assert.equal(malformedSocket.room, undefined);
	assert.equal(malformedHarness.protocol.metrics.protectedRegionFailures, 1);
});

test("realtime applies runtime capacity, overload and retry settings", function () {
	const harness = createRealtimeJoinHarness({
		roomCounts: { near: 49, full: 50 },
		runtimeSettings: {
			roomHardCap: 50,
			overloadRoomLimit: 18,
			overloadLagThresholdMs: 100,
			overloadCooldownMs: 5000,
			serverBusyRetryAfterMs: 3500
		}
	});
	const protocol = harness.protocol;
	assert.equal(protocol.getEffectiveMaxUsersInRoom(1000), 50);
	const near = harness.connectSocket();
	let nearResult = "pending";
	near.handlers.changeroom("near", function (err) { nearResult = err === null ? "joined" : err; });
	assert.equal(nearResult, "joined", "configured hard cap 50 allows 49 users");
	const full = harness.connectSocket();
	let fullResult = "pending";
	full.handlers.changeroom("full", function (err) { fullResult = err === null ? "joined" : err; });
	assert.equal(fullResult, "Too many users", "configured hard cap 50 rejects 50 users");

	protocol.activateOverload("event_loop_lag", 1000);
	assert.equal(protocol.getEffectiveMaxUsersInRoom(1500), 18);
	const overloadMetrics = protocol.getRuntimeMetrics();
	assert.equal(overloadMetrics.overload.normalRoomLimit, 50);
	assert.equal(overloadMetrics.overload.lagThresholdMs, 100);
	assert.equal(overloadMetrics.overload.cooldownMs, 5000);
	assert.equal(overloadMetrics.runtimeSettings.loaded, true);

	const overloadHarness = createRealtimeJoinHarness({
		roomCounts: { crowded: 18 },
		runtimeSettings: { overloadRoomLimit: 18, serverBusyRetryAfterMs: 3500 }
	});
	overloadHarness.protocol.activateOverload("event_loop_lag", Date.now());
	const rejected = overloadHarness.connectSocket();
	let rejectedResult = "pending";
	rejected.handlers.changeroom("crowded", function (err) {
		rejectedResult = err === null ? "joined" : err;
	});
	assert.equal(rejectedResult.code, "server_unavailable");
	assert.equal(rejectedResult.retryAfterMs, 3500);
});

test("protected-region refresh failures keep old data and schedule bounded retries", async function () {
	const regionRequests = [];
	const harness = createRealtimeJoinHarness({
		onProtectedRegions: function (args, callback) { regionRequests.push(callback); }
	});
	const protocol = harness.protocol;
	protocol.protectedRegions.main = { existing: true };

	protocol.updateProtectedRegions("main");
	for (let i = 0; i < 5 && !regionRequests.length; i++) await Promise.resolve();
	regionRequests[0]("socket hang up");
	assert.equal(protocol.protectedRegions.main.existing, true, "existing region cache must survive refresh failure");
	assert.equal(protocol.metrics.protectedRegionFailures, 1);
	assert.equal(protocol.metrics.protectedRegionRetries, 1);
	assert.ok(protocol.protectedRegionRetryTimers.main);
	assert.equal(protocol.getRuntimeMetrics().roomProtection.pendingRetries, 1);
	protocol.clearProtectedRegionRetry("main");
	assert.equal(protocol.protectedRegionRetryTimers.main, undefined);
	assert.equal(protocol.getRuntimeMetrics().roomProtection.pendingRetries, 0);
});

test("realtime auth failures fail closed for capacity and settle queued joins", function () {
	const pendingMemberLevels = [];
	const harness = createRealtimeJoinHarness({
		roomCounts: { full: 40, open: 1 },
		onMemberLevel: function (args, callback) { pendingMemberLevels.push(callback); }
	});
	const socket = harness.connectSocket();
	socket.handlers.uKey("expired-session", false);
	let fullResult = "pending";
	socket.handlers.changeroom("full", function (err) {
		fullResult = err === null ? "joined" : err;
	});
	assert.equal(fullResult, "pending");
	pendingMemberLevels[0]("User not logged in!", { error: "User not logged in!" });
	assert.equal(socket.authPending, false);
	assert.equal(socket.capacityBypass, false);
	assert.equal(fullResult, "Too many users");
	assert.ok(socket.emitted.some(function (entry) { return entry.event === "invalidsession"; }));
	assert.equal(harness.protocol.metrics.entitlementChecks, 1);
	assert.equal(harness.protocol.metrics.entitlementFailures, 1);
	assert.equal(harness.protocol.metrics.entitlementInvalidSessions, 1);
	assert.equal(harness.protocol.metrics.entitlementSuccesses, 0);

	// Invalid sessions can still join rooms below the hard cap as regular users.
	let openResult = "pending";
	socket.handlers.changeroom("open", function (err) {
		openResult = err === null ? "joined" : err;
	});
	assert.equal(openResult, "joined");
	assert.equal(socket.room, "open");
});

test("realtime clearing or replacing uKey cancels stale entitlement bypass", function () {
	const pending = [];
	const harness = createRealtimeJoinHarness({
		roomCounts: { full: 40 },
		onMemberLevel: function (args, callback) { pending.push({ uKey: args.uKey, callback: callback }); }
	});
	const socket = harness.connectSocket();
	socket.handlers.uKey("first-key", false);
	socket.handlers.uKey("second-key", false);
	assert.equal(pending.length, 2);
	// Stale lookup response must not grant or settle the new auth state.
	pending[0].callback(null, {
		memberlevel: 0,
		premium: false,
		capacityBypass: true,
		userid: 1,
		role: "user"
	});
	assert.equal(socket.authPending, true);
	assert.equal(socket.capacityBypass, false);
	assert.equal(harness.protocol.metrics.entitlementChecks, 2);
	assert.equal(harness.protocol.metrics.entitlementStale, 1);
	assert.equal(harness.protocol.metrics.capacityBypassGrants, 0);
	let result = "pending";
	socket.handlers.changeroom("full", function (err) {
		result = err === null ? "joined" : err;
	});
	assert.equal(result, "pending");
	pending[1].callback(null, {
		memberlevel: 0,
		premium: false,
		capacityBypass: false,
		userid: 2,
		role: "user"
	});
	assert.equal(result, "Too many users");
	assert.equal(harness.protocol.metrics.entitlementSuccesses, 1);

	// Clearing uKey while auth is pending releases waiters as a guest.
	socket.handlers.uKey("third-key", false);
	let guestResult = "pending";
	socket.handlers.changeroom("full", function (err) {
		guestResult = err === null ? "joined" : err;
	});
	assert.equal(guestResult, "pending");
	socket.handlers.uKey("", false);
	assert.equal(guestResult, "Too many users");
	assert.equal(socket.capacityBypass, false);
});

test("realtime strips unknown drawing fields before storing and broadcasting", function () {
	const harness = createRealtimeJoinHarness();
	const added = [];
	const sent = [];
	harness.protocol.roomNeedsRegionCheck = function () { return false; };
	harness.protocol.noteRoomDrawingActivity = function () {};
	harness.protocol.sendDrawing = function (room, id, drawing) { sent.push(drawing); };
	harness.protocol.drawTogether.addDrawing = function (room, drawing, callback) {
		added.push(drawing);
		callback(true);
	};
	const socket = harness.connectSocket();
	socket.room = "main";
	socket.permissions = {};
	socket.reputation = 100;
	socket.ink = 1000;

	let done = false;
	socket.handlers.drawing({
		type: "brush",
		x: 10,
		y: 20,
		size: 4,
		color: "#ff0000",
		layer: 0,
		points: [],
		image: "data:image/png;base64,AAAA",
		extra: "dropped"
	}, function () { done = true; });
	assert.equal(done, true);
	assert.equal(added.length, 1);
	assert.equal(added[0].type, "brush");
	assert.equal(added[0].points, undefined);
	assert.equal(added[0].image, undefined);
	assert.equal(added[0].extra, undefined);
	assert.equal(sent.length, 1);
	assert.equal(sent[0].points, undefined);
	assert.equal(sent[0].extra, undefined);
});

test("realtime changeroom discards permission results from a replaced account", function () {
	const pendingPermission = [];
	const harness = createRealtimeJoinHarness();
	harness.protocol.players.request = function (method, args, callback) {
		if (method === "getpermission") {
			pendingPermission.push(callback);
			return;
		}
		callback(null, { level: 0 });
	};
	const socket = harness.connectSocket();
	socket.uKey = "old-key";
	socket.userid = 6;
	socket.permissions = Object.create(null);
	let result = "pending";
	socket.handlers.changeroom("user_5", function (err) {
		result = err === null ? "joined" : err;
	});
	assert.equal(result, "pending");
	assert.equal(pendingPermission.length, 1);
	socket.uKey = "new-key";
	socket.userid = 7;
	socket.permissions = Object.create(null);
	pendingPermission[0](null, { level: 7 });
	assert.equal(result, "Room change was cancelled.");
	assert.equal(socket.room, undefined);
	assert.equal(socket.permissions[5], undefined);
});

test("realtime cancels an active path without finalizing it", function () {
	const harness = createRealtimeJoinHarness();
	const removed = [];
	const broadcasts = [];
	let finalized = 0;
	harness.protocol.drawTogether.removePath = function (room, id) {
		removed.push([room, id]);
	};
	harness.protocol.drawTogether.finalizePath = function () { finalized++; };
	const socket = harness.connectSocket();
	socket.room = "main";
	socket.id = "socket-1";
	socket.lastPathPoint = [10, 20];
	socket.firstPathPoint = [5, 6];
	socket.broadcast = {
		to: function (room) {
			return {
				emit: function (event, id) {
					broadcasts.push([room, event, id]);
				}
			};
		}
	};

	assert.equal(typeof socket.handlers.cp, "function");
	socket.handlers.cp();
	assert.deepEqual(removed, [["main", "socket-1"]]);
	assert.equal(finalized, 0);
	assert.deepEqual(broadcasts, [["main", "cp", "socket-1"]]);
	assert.equal(socket.lastPathPoint, undefined);
	assert.equal(socket.firstPathPoint, undefined);

	// Sockets outside a room are safely ignored.
	removed.length = 0;
	socket.room = undefined;
	socket.handlers.cp();
	assert.deepEqual(removed, []);
});

test("realtime validates and normalizes shape drawings", function () {
	const harness = createRealtimeJoinHarness();
	const added = [];
	const sent = [];
	const messages = [];
	harness.protocol.roomNeedsRegionCheck = function () { return false; };
	harness.protocol.noteRoomDrawingActivity = function () {};
	harness.protocol.sendDrawing = function (room, id, drawing) { sent.push([room, id, drawing]); };
	harness.protocol.informClient = function (socket, message) { messages.push(message); };
	harness.protocol.drawTogether.addDrawing = function (room, drawing, callback) {
		added.push(drawing);
		callback();
	};
	const socket = harness.connectSocket();
	socket.room = "main";
	socket.permissions = {};
	socket.reputation = 100;
	socket.ink = 1000;

	let result = "pending";
	socket.handlers.drawing({
		type: "shape",
		shape: "rectangle",
		mode: "both",
		points: [[10, 20], [110, 70]],
		size: 4,
		color: "#ff0000",
		layer: 0
	}, function () { result = "done"; });
	assert.equal(result, "done");
	assert.equal(added.length, 1);
	assert.equal(added[0].type, "shape");
	assert.equal(added[0].shape, "rectangle");
	assert.equal(added[0].mode, "both");
	assert.deepEqual(JSON.parse(JSON.stringify(added[0].points)), [[10, 20], [110, 70]]);
	assert.equal(sent.length, 1);
	assert.equal(sent[0][0], "main");

	added.length = 0;
	sent.length = 0;
	result = "pending";
	socket.handlers.drawing({
		type: "shape",
		shape: "ellipse",
		mode: "stroke",
		points: [[0, 0]],
		size: 2,
		color: "#ff0000"
	}, function () { result = "done"; });
	assert.equal(result, "done");
	assert.equal(added.length, 0);

	messages.length = 0;
	socket.handlers.drawing({
		type: "shape",
		shape: "polygon",
		mode: "fill",
		points: [[0, 0], [5000, 0], [0, 5000]],
		size: 2,
		color: "#ff0000"
	}, function () {});
	assert.equal(added.length, 0);
	assert.ok(messages.some(function (message) { return /too large/i.test(message); }));

	messages.length = 0;
	const tooManyPoints = [];
	for (let i = 0; i < 2001; i++) tooManyPoints.push([i, i % 2]);
	socket.handlers.drawing({
		type: "shape",
		shape: "polygon",
		mode: "fill",
		points: tooManyPoints,
		size: 2,
		color: "#ff0000"
	}, function () {});
	assert.equal(added.length, 0);
	assert.ok(messages.some(function (message) { return /too many points/i.test(message); }));
});

test("realtime validates gradient bounds and stops", function () {
	const harness = createRealtimeJoinHarness();
	const added = [];
	const messages = [];
	harness.protocol.roomNeedsRegionCheck = function () { return false; };
	harness.protocol.noteRoomDrawingActivity = function () {};
	harness.protocol.sendDrawing = function () {};
	harness.protocol.informClient = function (socket, message) { messages.push(message); };
	harness.protocol.drawTogether.addDrawing = function (room, drawing, callback) {
		added.push(drawing);
		callback();
	};
	const socket = harness.connectSocket();
	socket.room = "main";
	socket.permissions = {};
	socket.reputation = 100;
	socket.ink = 1000;

	let result = "pending";
	socket.handlers.drawing({
		type: "gradient",
		gradient: "linear",
		x1: 0, y1: 0, x2: 100, y2: 0,
		bounds: { x: 0, y: 0, width: 200, height: 100 },
		stops: [[1, "#0000ff"], [0, "#ff0000"]]
	}, function () { result = "done"; });
	assert.equal(result, "done");
	assert.equal(added.length, 1);
	assert.equal(added[0].type, "gradient");
	assert.equal(added[0].stops[0][0], 0, "stops are sorted server-side");
	assert.deepEqual(JSON.parse(JSON.stringify(added[0].bounds)), { x: 0, y: 0, width: 200, height: 100 });

	added.length = 0;
	socket.handlers.drawing({
		type: "gradient",
		gradient: "radial",
		x1: 0, y1: 0, x2: 0, y2: 0,
		bounds: { x: 0, y: 0, width: 100, height: 100 },
		stops: [[0, "#ff0000"], [1, "#0000ff"]]
	}, function () {});
	assert.equal(added.length, 0);

	messages.length = 0;
	socket.handlers.drawing({
		type: "gradient",
		gradient: "linear",
		x1: 0, y1: 0, x2: 10, y2: 0,
		bounds: { x: 0, y: 0, width: 3000, height: 3000 },
		stops: [[0, "#ff0000"], [1, "#0000ff"]]
	}, function () {});
	assert.equal(added.length, 0);
	assert.ok(messages.some(function (message) { return /too large/i.test(message); }));
});

test("realtime sp validates custom brush patterns and requires Premium", function () {
	const harness = createRealtimeJoinHarness();
	const paths = [];
	const messages = [];
	const broadcasts = [];
	harness.protocol.drawTogether.paths = {};
	harness.protocol.drawTogether.addPath = function (room, id, props) {
		paths.push(props);
		this.paths[room] = this.paths[room] || {};
		this.paths[room][id] = props;
	};
	harness.protocol.noteRoomDrawingActivity = function () {};
	harness.protocol.informClient = function (socket, message) { messages.push(message); };
	const socket = harness.connectSocket();
	socket.room = "main";
	socket.permissions = {};
	socket.reputation = 100;
	socket.memberlevel = 0;
	socket.broadcast = {
		to: function () {
			return {
				emit: function (event, payload) { broadcasts.push({ event: event, payload: payload }); }
			};
		}
	};
	const pattern = "0008087f080800";

	socket.handlers.sp("#ff0000", 7, "round", false, null, null, pattern);
	assert.equal(paths.length, 0);
	assert.ok(messages.some(function (message) { return /premium/i.test(message); }));

	socket.memberlevel = 1;
	socket.handlers.sp("#ff0000", 7, "round", false, null, null, pattern);
	assert.equal(paths.length, 1);
	assert.equal(paths[0].brush, pattern);
	assert.equal(broadcasts.length, 1);
	assert.equal(broadcasts[0].event, "sp");
	assert.equal(broadcasts[0].payload.brush, pattern);

	socket.handlers.sp("#ff0000", 7, "round", false, null, null, "not-a-pattern");
	assert.equal(paths.length, 1);

	socket.handlers.sp("#ff0000", 7, "round", false, null, null, null);
	assert.equal(paths.length, 2);
	assert.equal(paths[1].brush, undefined);
});

test("scheduleRoomCleanup can be cancelled when a socket joins", async function () {
	const { Protocol } = loadNetwork();
	const protocol = Object.create(Protocol.prototype);
	protocol.protectedRegions = { main: {} };
	protocol.clickableAreas = {};
	protocol.gameRooms = {};
	protocol.drawingActivity = {};
	protocol.roomCleanupTimers = {};
	protocol.roomCleanupInProgress = {};
	protocol.io = {
		sockets: { adapter: { rooms: new Map([["main", new Set()]]) } }
	};
	let unloaded = 0;
	protocol.drawTogether = {
		flushRoom: function (room, callback) { callback(null); },
		unloadRoom: function () { unloaded++; }
	};
	protocol.scheduleRoomCleanup("main", 5);
	protocol.cancelRoomCleanup("main");
	await new Promise(function (resolve) { setTimeout(resolve, 20); });
	assert.equal(unloaded, 0);

	protocol.scheduleRoomCleanup("main", 5);
	await new Promise(function (resolve) { setTimeout(resolve, 30); });
	assert.equal(unloaded, 1);
});
