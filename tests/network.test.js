"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const networkPath = path.join(root, "src", "server", "realTime", "scripts", "Network.js");

function loadNetwork() {
	const stats = { polygons: 0 };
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
			stats.polygons++;
		}
	}
	class Circle {
		constructor(pos, radius) {
			this.pos = pos;
			this.r = radius;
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
		module: { exports: {} },
		exports: {},
		require: function (id) {
			if (id === "./names.js") return ["Alice", "Bob"];
			if (id === "./GameRoom.js") return function GameRoom() {};
			if (id === "canvas") {
				return {
					createCanvas: function () {
						return { getContext: function () { return { measureText: function () { return { width: 0 }; } }; } };
					}
				};
			}
			if (id === "../../../common/spamGuard.js") return function SpamGuard() {};
			if (id === "rbush") return function RBush() {};
			if (id === "sat") return SAT;
			throw new Error("Unexpected require: " + id);
		}
	};
	sandbox.global = sandbox;
	vm.createContext(sandbox);
	vm.runInContext(source, sandbox, { filename: networkPath });
	return { Protocol: sandbox.module.exports, SAT: SAT, stats: stats, sandbox: sandbox };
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

test("normalizeChatMessage accepts longer chat messages up to 1024 characters", function () {
	const { sandbox } = loadNetwork();
	const max = 1024;
	const atLimit = sandbox.normalizeChatMessage("a".repeat(max), max);
	assert.equal(atLimit.error, undefined);
	assert.equal(atLimit.text.length, max);
	assert.equal(sandbox.normalizeChatMessage("a".repeat(max + 1), max).error, "too_long");
	assert.equal(sandbox.normalizeChatMessage("a".repeat(max * 4 + 1), max).error, "too_long");
});
