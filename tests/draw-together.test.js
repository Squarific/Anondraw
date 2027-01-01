"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");

function plain(value) {
	return JSON.parse(JSON.stringify(value));
}

function loadDrawTogether() {
	const animationFrames = [];
	const sandbox = {
		console: console,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		document: { addEventListener: function () {} },
		localStorage: { getItem: function () { return null; }, setItem: function () {} },
		sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
		requestAnimationFrame: function (callback) {
			animationFrames.push(callback);
			return animationFrames.length;
		},
		cancelAnimationFrame: function () {},
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: setInterval,
		clearInterval: clearInterval
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	return {
		DrawTogether: sandbox.DrawTogether,
		animationFrames: animationFrames,
		sandbox: sandbox
	};
}

test("client feature version changes no longer open the new-features window", function () {
	const { DrawTogether, sandbox } = loadDrawTogether();
	const storage = {
		"anondraw-onboarding-version": "1",
		"newfeaturewindowversion": "14",
		"wasPremium": "1"
	};
	sandbox.localStorage.getItem = function (key) {
		return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null;
	};
	sandbox.localStorage.setItem = function (key, value) {
		storage[key] = String(value);
	};
	const dt = Object.create(DrawTogether.prototype);
	dt.ONBOARDING_STORAGE_KEY = "anondraw-onboarding-version";
	dt.ONBOARDING_VERSION = 1;
	dt.PREMIUM_WINDOW_EVERY = 1000;
	dt.CLIENT_VERSION = 15;
	let welcomeCalls = 0;
	let premiumCalls = 0;
	let featureCalls = 0;
	dt.hasPriorUserState = function () { return true; };
	dt.openWelcomeWindow = function () { welcomeCalls++; };
	dt.openPremiumBuyWindow = function () { premiumCalls++; };
	dt.openNewFeatureWindow = function () { featureCalls++; };

	dt.handleRoomEntryNotices();
	assert.equal(featureCalls, 0);
	assert.equal(welcomeCalls, 0);
	assert.equal(premiumCalls, 0);
	assert.equal(storage.newfeaturewindowversion, "14");
	assert.equal(typeof DrawTogether.prototype.openNewFeatureWindow, "undefined");
});

test("client feature version and minimum-version outdated checks", function () {
	const { DrawTogether } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.settings = {
		buildInfo: {
			version: "abc123-xyz",
			commit: "abc123",
			builtAt: "2026-12-31T00:00:00.000Z"
		}
	};
	dt.CLIENT_VERSION = 15;
	const info = dt.getClientVersionInfo();
	assert.deepEqual(plain(info), {
		version: "abc123-xyz",
		commit: "abc123",
		builtAt: "2026-12-31T00:00:00.000Z",
		clientVersion: 15
	});

	dt.minimumClientVersion = 0;
	assert.equal(dt.isClientOutdated(), false);
	dt.minimumClientVersion = 15;
	assert.equal(dt.isClientOutdated(), false);
	dt.minimumClientVersion = 16;
	assert.equal(dt.isClientOutdated(), true);
	let evaluateCalls = 0;
	dt.evaluateClientVersion = function () { evaluateCalls++; };
	dt.setMinimumClientVersion("17");
	assert.equal(dt.minimumClientVersion, 17);
	assert.equal(evaluateCalls, 1);
});

test("client version normalization and formatting handles valid and missing data", function () {
	const { DrawTogether } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	assert.equal(dt.formatClientVersion(null), "Not reported");
	assert.equal(dt.formatClientVersion({}), "Not reported");
	const info = dt.normalizeClientVersion({
		version: " abc123-xyz ",
		commit: "abc123",
		builtAt: "2026-12-31T00:00:00.000Z",
		clientVersion: 14
	});
	assert.deepEqual(plain(info), {
		version: "abc123-xyz",
		commit: "abc123",
		builtAt: "2026-12-31T00:00:00.000Z",
		clientVersion: "14"
	});
	assert.equal(
		dt.formatClientVersion({ version: "abc123-xyz", clientVersion: 14 }, true),
		"Build abc123-xyz · Client feature 14"
	);
	assert.equal(dt.formatClientVersion({ version: "abc123-xyz", clientVersion: 14 }, false), "abc123-xyz · feature 14");
});

test("cursor overlay dirty rects are padded and coalesced into bounds", function () {
	const { DrawTogether } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.cursorOverlayDirtyRects = [];
	dt.addCursorOverlayDirtyRect(10.4, 20.6, 30.2, 40.9);
	assert.deepEqual(plain(dt.cursorOverlayDirtyRects), [[8, 18, 33, 43]]);
});

test("drawPlayerInteraction draws text and records dirty bounds", function () {
	const { DrawTogether } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.paint = { public: { zoom: 2 } };
	dt.cursorTextWidthCache = {};
	dt.cursorOverlayDirtyRects = [];
	const calls = [];
	dt.userCtx = {
		canvas: { leftTopX: 100, leftTopY: 50 },
		measureText: function (text) { calls.push(["measure", text]); return { width: 40 }; },
		strokeText: function (text, x, y) { calls.push(["stroke", text, x, y]); },
		fillText: function (text, x, y) { calls.push(["fill", text, x, y]); }
	};
	dt.drawPlayerInteraction("Alice", [110, 80]);
	assert.deepEqual(calls, [
		["stroke", "Alice", 20, 20],
		["fill", "Alice", 20, 20],
		["measure", "Alice"]
	]);
	assert.deepEqual(plain(dt.cursorOverlayDirtyRects), [[16, 2, 64, 28]]);
	// Second call uses cached text width.
	calls.length = 0;
	dt.drawPlayerInteraction("Alice", [110, 80]);
	assert.equal(calls.filter(function (call) { return call[0] === "measure"; }).length, 0);
	assert.equal(dt.cursorOverlayDirtyRects.length, 2);
});

test("drawPlayerCursor records the pointer, brush radius and label dirty bounds", function () {
	const { DrawTogether } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.paint = { public: { zoom: 1 } };
	dt.cursorTextWidthCache = {};
	dt.cursorOverlayDirtyRects = [];
	dt.cursorIcons = {};
	dt.getDisplayName = function () { return "Alice"; };
	dt.getCursorToolLabel = function () { return "Brush"; };
	dt.getCursorIcon = function () { return null; };
	const fillRects = [];
	dt.userCtx = {
		canvas: { leftTopX: 0, leftTopY: 0, width: 800, height: 600 },
		save: function () {},
		restore: function () {},
		beginPath: function () {},
		arc: function () {},
		fill: function () {},
		stroke: function () {},
		setLineDash: function () {},
		moveTo: function () {},
		lineTo: function () {},
		closePath: function () {},
		measureText: function () { return { width: 50 }; },
		fillRect: function (x, y, width, height) { fillRects.push([x, y, width, height]); },
		strokeRect: function () {},
		fillText: function () {}
	};
	dt.drawPlayerCursor(
		{ id: 1 },
		{ x: 100, y: 100, tool: "brush", size: 10, color: "#ff0000" }
	);
	assert.deepEqual(plain(fillRects), [[114, 118, 72, 24]]);
	assert.deepEqual(plain(dt.cursorOverlayDirtyRects), [[91, 91, 189, 145]]);
});

test("drawLoop clears only previous cursor overlay dirty rects", function () {
	const { DrawTogether, animationFrames } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.cursorOverlayDirtyRects = [[10, 20, 30, 40], [50, 60, 70, 80]];
	dt.needsClear = false;
	dt.playerList = [];
	dt.handleMoveQueue = function () {};
	dt.regionViewActive = false;
	dt.boundDrawLoop = function () {};
	const clears = [];
	dt.userCtx = {
		canvas: { width: 800, height: 600 },
		clearRect: function (x, y, width, height) { clears.push([x, y, width, height]); }
	};

	dt.drawLoop();
	assert.deepEqual(clears, [[10, 20, 20, 20], [50, 60, 20, 20]]);
	assert.equal(dt.cursorOverlayDirtyRects.length, 0);
	assert.equal(animationFrames.length, 1);

	// A forced full clear is still honored when needed.
	dt.needsClear = true;
	clears.length = 0;
	dt.drawLoop();
	assert.deepEqual(clears, [[0, 0, 800, 600]]);
	assert.equal(dt.needsClear, false);
});

test("drawLoop draws active cursors and tracks their dirty rects for the next frame", function () {
	const { DrawTogether } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.cursorOverlayDirtyRects = [];
	dt.needsClear = false;
	dt.playerList = [{
		cursor: { time: Date.now() },
		lastPosition: null
	}];
	dt.handleMoveQueue = function () {};
	dt.regionViewActive = false;
	dt.boundDrawLoop = function () {};
	const clears = [];
	dt.userCtx = {
		canvas: { width: 800, height: 600 },
		clearRect: function (x, y, width, height) { clears.push([x, y, width, height]); }
	};
	let cursorDraws = 0;
	dt.drawPlayerCursor = function () {
		cursorDraws++;
		this.addCursorOverlayDirtyRect(100, 100, 120, 130);
	};

	dt.drawLoop();
	assert.equal(cursorDraws, 1);
	assert.equal(clears.length, 0);
	assert.deepEqual(plain(dt.cursorOverlayDirtyRects), [[98, 98, 122, 132]]);
});

test("schedulePlayerListUpdate coalesces player list DOM rebuilds", function () {
	const { DrawTogether, animationFrames } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.playerListUpdateFrame = null;
	let updates = 0;
	dt.updatePlayerList = function () { updates++; };
	dt.schedulePlayerListUpdate();
	dt.schedulePlayerListUpdate();
	assert.equal(updates, 0);
	assert.equal(animationFrames.length, 1);
	animationFrames.shift()();
	assert.equal(updates, 1);
	assert.equal(dt.playerListUpdateFrame, null);
});

test("cancelled touch paths notify the realtime server without finalizing", function () {
	const { DrawTogether } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	const emitted = [];
	let historyUpdates = 0;
	dt.lastPathPoint = [10, 20];
	dt.network = {
		socket: {
			emit: function (eventName) {
				emitted.push([eventName].concat(Array.prototype.slice.call(arguments, 1)));
			}
		}
	};
	dt.updateEditHistoryUI = function () { historyUpdates++; };

	dt.handlePaintCancelUserPath();
	assert.deepEqual(plain(emitted), [["cp"]]);
	assert.equal(dt.lastPathPoint, undefined);
	assert.equal(historyUpdates, 1);
});

test("path point denials include spawn-area response objects", function () {
	const { DrawTogether } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	assert.equal(dt.isPathPointResponseDenied(true), false);
	assert.equal(dt.isPathPointResponseDenied({ isAllowed: true }), false);
	assert.equal(dt.isPathPointResponseDenied(false), true);
	assert.equal(dt.isPathPointResponseDenied(undefined), true);
	assert.equal(dt.isPathPointResponseDenied({ isAllowed: false, regionid: 1 }), true);
	assert.equal(dt.isPathPointResponseDenied({
		inSpawnArea: true,
		oldSpawn: false,
		currentSpawn: false,
		inNextSpawn: false
	}), true);
});
