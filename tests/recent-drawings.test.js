"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");

function loadRecentDrawings() {
	const document = fakeDom.createDocument();
	const sandbox = {
		console: console,
		document: document,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
		requestAnimationFrame: function (callback) { callback(); return 1; },
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: setInterval,
		clearInterval: clearInterval,
		Date: Date,
		Math: Math,
		Object: Object,
		Array: Array,
		String: String,
		Number: Number,
		isFinite: isFinite
	};
	vm.createContext(sandbox);
	const filePath = path.join(scriptsRoot, "RecentDrawings.js");
	vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	return { sandbox: sandbox, RecentDrawings: sandbox.RecentDrawings, Store: sandbox.RecentDrawingsStore };
}

function loadDrawTogetherWithRecent() {
	const document = fakeDom.createDocument();
	const sandbox = {
		console: console,
		document: document,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
		sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: setInterval,
		clearInterval: clearInterval,
		Date: Date,
		Math: Math,
		Object: Object,
		Array: Array,
		String: String,
		Number: Number,
		isFinite: isFinite,
		encodeURIComponent: encodeURIComponent
	};
	vm.createContext(sandbox);
	for (const relativePath of ["RecentDrawings.js", "ProfileLink.js", "DrawTogether.js"]) {
		const filePath = path.join(scriptsRoot, relativePath);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return { sandbox: sandbox, document: document };
}

function plain(value) {
	return JSON.parse(JSON.stringify(value));
}

function assertBounds(actual, expected, label) {
	assert.ok(actual, label + ": expected bounds");
	assert.equal(Math.round(actual.minX), expected[0], label + " minX");
	assert.equal(Math.round(actual.minY), expected[1], label + " minY");
	assert.equal(Math.round(actual.maxX), expected[2], label + " maxX");
	assert.equal(Math.round(actual.maxY), expected[3], label + " maxY");
}

test("getDrawingBounds handles all drawing types", function () {
	const { RecentDrawings } = loadRecentDrawings();
	assertBounds(RecentDrawings.getDrawingBounds({
		type: "path", size: 4, points: [[10, 20], [30, 40]]
	}), [7, 17, 33, 43], "path");
	assertBounds(RecentDrawings.getDrawingBounds({
		type: "line", size: 6, x: 0, y: 0, x1: 20, y1: 10
	}), [-4, -4, 24, 14], "line");
	assertBounds(RecentDrawings.getDrawingBounds({
		type: "brush", size: 5, x: 100, y: 50
	}), [95, 45, 105, 55], "brush");
	assertBounds(RecentDrawings.getDrawingBounds({
		type: "fill", rects: [[10, 10, 5, 5], [30, 20, 10, 4]]
	}), [10, 10, 40, 24], "fill");
	assertBounds(RecentDrawings.getDrawingBounds({
		type: "move", x: 5, y: 6, width: 20, height: 10
	}), [5, 6, 24, 15], "move");
	assertBounds(RecentDrawings.getDrawingBounds({
		type: "text", x: 10, y: 20, size: 12, x1: 50
	}), [9, 8, 51, 26], "text");
	assertBounds(RecentDrawings.getDrawingBounds({
		type: "spray", dabs: [[10, 10, 2], [20, 30, 5]]
	}), [8, 8, 25, 35], "spray");
	assert.equal(RecentDrawings.getDrawingBounds({ type: "path", points: [[NaN, 1]] }), null);
});

test("clusterEntries groups nearby drawings and keeps far locations separate", function () {
	const { RecentDrawings } = loadRecentDrawings();
	const entries = [
		{ sequence: 1, time: 1000, bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 } },
		{ sequence: 2, time: 2000, bounds: { minX: 700, minY: 0, maxX: 800, maxY: 100 } },
		{ sequence: 3, time: 3000, bounds: { minX: 300, minY: 20, maxX: 350, maxY: 70 } }
	];
	const clusters = RecentDrawings.clusterEntries(entries, 256);
	assert.equal(clusters.length, 2);
	assert.equal(clusters[0].entries.length, 2);
	assert.deepEqual(plain(clusters[0].entries.map(function (entry) { return entry.sequence; })), [1, 3]);
	assert.equal(clusters[0].count, 2);
	assert.equal(clusters[0].lastTime, 3000);
	assert.deepEqual(plain(clusters[0].center), [175, 50]);
	assert.equal(clusters[1].entries[0].sequence, 2);
});

test("RecentDrawingsStore records, updates paths, caps entries, expires and undoes", function () {
	const { Store, RecentDrawings } = loadRecentDrawings();
	const store = new Store({ ttl: 1000, maxPerPlayer: 2 });
	const path = { type: "path", size: 4, points: [[0, 0], [10, 10]] };
	store.record("s1", path, 1000);
	assert.equal(store.has("s1", 1500), true);
	assertBounds(store.getEntries("s1", 1500)[0].bounds, [-3, -3, 13, 13], "initial path");
	path.points.push([100, 100]);
	store.record("s1", path, 1600);
	assert.equal(store.getEntries("s1", 1700).length, 1, "same drawing object updates in place");
	assertBounds(store.getEntries("s1", 1700)[0].bounds, [-3, -3, 103, 103], "grown path");
	assert.equal(store.getEntries("s1", 1700)[0].pointCount, 3);

	store.record("s1", { type: "brush", x: 0, y: 0, size: 2 }, 1700);
	store.record("s1", { type: "block", x: 50, y: 50, size: 4 }, 1800);
	assert.equal(store.getEntries("s1", 1800).length, 2);
	assert.equal(store.getEntries("s1", 1800)[0].drawing.type, "brush", "oldest entry capped");
	assert.equal(RecentDrawings.MAX_PER_PLAYER > 2, true);

	store.record("s1", { type: "brush", x: 0, y: 0, size: 2 }, 2000);
	store.record("s1", { type: "block", x: 50, y: 50, size: 4 }, 2100);
	assert.equal(store.has("s1", 2805), true);
	assert.equal(store.has("s1", 3200), false, "entries expire after ttl");

	store.record("s1", { type: "brush", x: 0, y: 0, size: 2 }, 4000);
	store.record("s1", { type: "block", x: 50, y: 50, size: 4 }, 4100);
	store.removeUndo("s1", false);
	assert.equal(store.getEntries("s1", 4200).length, 1);
	store.removePlayer("s1");
	assert.equal(store.has("s1", 4200), false);
});

test("renderDrawing delegates paths through a preview view and transforms other types", function () {
	const { RecentDrawings } = loadRecentDrawings();
	const pathCalls = [];
	const blockCalls = [];
	const pathPaint = {
		public: { leftTopX: 999, leftTopY: 999, zoom: 9 },
		drawPath: function (drawing, context, tiledCanvas) {
			pathCalls.push({ view: this.public, drawing: drawing, context: context, tiledCanvas: tiledCanvas });
		}
	};
	const view = { left: 10, top: 20, zoom: 2 };
	const context = {
		save: function () {},
		restore: function () {},
		translate: function (x, y) { blockCalls.push(["translate", x, y]); },
		scale: function (x, y) { blockCalls.push(["scale", x, y]); }
	};
	assert.equal(RecentDrawings.renderDrawing(context, pathPaint, {
		type: "path", points: [[0, 0], [10, 10]]
	}, view), true);
	assert.deepEqual(plain(pathCalls[0].view), { leftTopX: 10, leftTopY: 20, zoom: 2 });
	assert.equal(pathCalls[0].tiledCanvas, null);

	const fakePaint = {
		public: { leftTopX: 999, leftTopY: 999, zoom: 9 },
		drawFunctions: {
			block: function (ctx, drawing) {
				blockCalls.push(["block", ctx, drawing]);
			}
		}
	};
	assert.equal(RecentDrawings.renderDrawing(context, fakePaint, {
		type: "block", x: 5, y: 6, size: 7
	}, view), true);
	assert.deepEqual(blockCalls, [
		["translate", -20, -40],
		["scale", 2, 2],
		["block", context, { type: "block", x: 5, y: 6, size: 7 }]
	]);
	assert.equal(RecentDrawings.renderDrawing(context, fakePaint, {
		type: "block", x: 5, y: 6, size: 7, erase: true
	}, view), false);
});

test("DrawTogether records live drawings and removes them on undo or leave", function () {
	const { sandbox } = loadDrawTogetherWithRecent();
	const dt = Object.create(sandbox.DrawTogether.prototype);
	dt.recentDrawings = new sandbox.RecentDrawingsStore();
	dt.recentDrawingsPanelPlayerId = null;
	let listUpdates = 0;
	dt.schedulePlayerListUpdate = function () { listUpdates++; };

	const base = Date.now();
	const path = { type: "path", size: 4, points: [[0, 0]] };
	dt.recordRecentDrawing("socket-1", path, base);
	assert.equal(dt.recentDrawings.has("socket-1", base), true);
	assert.equal(listUpdates, 1);
	path.points.push([20, 20]);
	dt.recordRecentDrawing("socket-1", path, base + 100);
	assert.equal(dt.recentDrawings.getEntries("socket-1", base + 100).length, 1);
	assert.equal(listUpdates, 1, "updating an existing player's marks should not rebuild the player list");
	dt.recordRecentDrawing("socket-1", { type: "brush", x: 4, y: 4, size: 2 }, base + 200);
	dt.handleRecentDrawingsUndo("socket-1", false);
	assert.equal(dt.recentDrawings.getEntries("socket-1", base + 200).length, 1);
	dt.removeRecentDrawingsForPlayer("socket-1");
	assert.equal(dt.recentDrawings.has("socket-1", base + 200), false);
});

test("DrawTogether adds a recent drawings button for players with recent marks", function () {
	const { sandbox, document } = loadDrawTogetherWithRecent();
	const dt = Object.create(sandbox.DrawTogether.prototype);
	dt.recentDrawings = new sandbox.RecentDrawingsStore();
	dt.recentDrawings.record("socket-1", { type: "brush", x: 10, y: 10, size: 4, socketid: "socket-1" }, Date.now());
	dt.playerList = [{ id: "socket-1", name: "Alice" }];
	dt.router = { navigate: function () {} };
	dt.reputation = 0;
	dt.KICKBAN_MIN_REP = 200;
	dt._forceFollow = null;
	dt.moveQueue = [];
	dt.pms = { createChatWindow: function () {} };
	dt.getDisplayName = function (player) { return player.name; };
	dt.formatClientVersion = function () { return "Not reported"; };
	dt.upvotePlayer = function () {};
	dt.moveScreenTo = function () {};
	dt.updatePlayerList = function () {};
	let openedFor = null;
	dt.toggleRecentDrawingsPanel = function (playerId) { openedFor = playerId; };

	const row = dt.createPlayerDom({ id: "socket-1", name: "Alice" });
	const recentButton = fakeDom.findByClass(row, "drawtogether-recent-drawings-button");
	assert.ok(recentButton, "recent drawings button should be rendered");
	assert.match(recentButton.title, /recent drawings \(1\)/);
	const click = fakeDom.createEvent();
	recentButton.dispatchEvent("click", click);
	assert.equal(click.propagationStopped, true);
	assert.equal(openedFor, "socket-1");

	const noRecentRow = dt.createPlayerDom({ id: "socket-2", name: "Bob" });
	assert.equal(fakeDom.findByClass(noRecentRow, "drawtogether-recent-drawings-button"), null);
});

test("jumping to a recent drawing cluster pans without changing zoom", function () {
	const { sandbox } = loadDrawTogetherWithRecent();
	const dt = Object.create(sandbox.DrawTogether.prototype);
	dt.paint = { public: { zoom: 0.75, leftTopX: 0, leftTopY: 0 } };
	dt.moveQueue = [1, 2];
	const jumps = [];
	dt.handleGotoAndCenter = function (x, y) { jumps.push([x, y]); };
	dt.recentDrawingsClusters = [{
		bounds: { minX: 1000, minY: 2000, maxX: 1100, maxY: 2100 },
		center: [1050, 2050],
		entries: [{}, {}],
		count: 2
	}];
	dt.jumpToRecentDrawingCluster(0);
	assert.deepEqual(jumps, [[1050, 2050]]);
	assert.equal(dt.paint.public.zoom, 0.75, "zoom must stay unchanged so chunks are not mass-loaded");
	assert.equal(dt.moveQueue.length, 0);
});

test("drawRecentDrawingHighlights records dirty rects and draws cluster labels", function () {
	const { sandbox } = loadDrawTogetherWithRecent();
	const dt = Object.create(sandbox.DrawTogether.prototype);
	dt.recentDrawingsWindow = {};
	dt.recentDrawingsPanelPlayerId = "socket-1";
	dt.recentDrawingsClusters = [{
		bounds: { minX: 100, minY: 100, maxX: 200, maxY: 150 },
		center: [150, 125],
		count: 1,
		entries: [{}],
		lastTime: Date.now()
	}];
	dt.recentDrawingActiveClusterIndex = 0;
	dt.playerList = [{ id: "socket-1", name: "Alice" }];
	dt.paint = { public: { zoom: 1, leftTopX: 0, leftTopY: 0, canvas: { width: 800, height: 600 } } };
	dt.cursorOverlayDirtyRects = [];
	let drawn = 0;
	const context = {
		canvas: { width: 800, height: 600, leftTopX: 0, leftTopY: 0 },
		save: function () {},
		restore: function () {},
		measureText: function () { return { width: 10 }; },
		strokeRect: function () { drawn++; },
		fillRect: function () {},
		fillText: function () {},
		setLineDash: function () {}
	};
	dt.drawRecentDrawingHighlights(context);
	assert.equal(drawn, 3);
	assert.equal(dt.cursorOverlayDirtyRects.length, 1);
	assert.ok(dt.cursorOverlayDirtyRects[0][0] <= 90);
	assert.ok(dt.cursorOverlayDirtyRects[0][2] >= 210);
});
