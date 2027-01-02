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
		window: { addEventListener: function () {}, location: { href: "https://example.test/", hash: "" } },
		location: { href: "https://example.test/", hash: "" },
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

test("view URLs encode precise center, zoom and accept legacy hashes", function () {
	const { DrawTogether, sandbox } = loadDrawTogether();
	const proto = DrawTogether.prototype;
	assert.equal(
		proto.buildLocationHash("main", 123.45678, -98.76543, 0.176776695),
		"main,123.457,-98.765,0.176777"
	);
	assert.deepEqual(plain(proto.parseLocationHash("#main,123.457,-98.765,0.176777")), {
		room: "main", x: 123.457, y: -98.765, zoom: 0.176777
	});
	assert.deepEqual(plain(proto.parseLocationHash("#main,100,200")), {
		room: "main", x: 100, y: 200, zoom: null
	});
	assert.deepEqual(plain(proto.parseLocationHash("#main")), {
		room: "main", x: null, y: null, zoom: null
	});
	assert.equal(proto.parseLocationHash("#main,1,2,0").zoom, null);

	const dt = Object.create(DrawTogether.prototype);
	dt.current_room = "main";
	dt.paint = {
		public: { leftTopX: 10, leftTopY: 20, zoom: 0.5, canvas: { width: 800, height: 600 } }
	};
	sandbox.location.hash = "";
	dt.setLocationHash();
	assert.equal(sandbox.location.hash, "main,810,620,0.5");
});

test("gotoHash restores zoom and ignores its own hash updates", function () {
	const { DrawTogether, sandbox } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.current_room = "main";
	dt.paint = {
		public: { leftTopX: 10, leftTopY: 20, zoom: 0.5, canvas: { width: 800, height: 600 } }
	};
	const gotoArgs = [];
	const changeArgs = [];
	dt.handleGotoAndCenter = function (x, y, skip, zoom) { gotoArgs.push([x, y, skip, zoom]); };
	dt.changeRoom = function () { changeArgs.push(Array.from(arguments)); };

	sandbox.location.hash = "#main,810,620,0.5";
	dt.gotoHash();
	assert.equal(gotoArgs.length, 0);
	assert.equal(changeArgs.length, 0);

	sandbox.location.hash = "#main,100.25,-20.5,0.002";
	dt.gotoHash();
	assert.deepEqual(plain(gotoArgs), [[100.25, -20.5, null, 0.002]]);

	sandbox.location.hash = "#other,1.5,2.5,0.01";
	dt.gotoHash();
	assert.equal(changeArgs.length, 1);
	assert.equal(changeArgs[0][0], "other");
	assert.equal(changeArgs[0][2], 1.5);
	assert.equal(changeArgs[0][3], 2.5);
	assert.equal(changeArgs[0][7], 0.01);
});

test("back to drawable zoom preserves the exact center and updates the URL", function () {
	const { DrawTogether, sandbox } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.current_room = "main";
	const view = { leftTopX: 100, leftTopY: 50, zoom: 0.05, canvas: { width: 800, height: 600 } };
	let transform = null;
	dt.paint = {
		public: view,
		clampZoom: function (zoom) { return zoom; },
		applyViewTransform: function (zoom, x, y) {
			transform = [zoom, x, y];
			view.zoom = zoom;
			view.leftTopX = x;
			view.leftTopY = y;
		}
	};
	const targetZoom = 0.25 / Math.SQRT2;
	dt.getDeepZoomThreshold = function () { return targetZoom; };
	sandbox.location.hash = "";
	const beforeCenterX = view.leftTopX + view.canvas.width / view.zoom / 2;
	const beforeCenterY = view.leftTopY + view.canvas.height / view.zoom / 2;
	dt.returnToDrawableZoom();
	assert.ok(transform);
	assert.ok(Math.abs(transform[0] - targetZoom) < 1e-9);
	const afterCenterX = transform[1] + view.canvas.width / transform[0] / 2;
	const afterCenterY = transform[2] + view.canvas.height / transform[0] / 2;
	assert.ok(Math.abs(afterCenterX - beforeCenterX) < 1e-6);
	assert.ok(Math.abs(afterCenterY - beforeCenterY) < 1e-6);
	assert.equal(sandbox.location.hash, dt.buildLocationHash("main", afterCenterX, afterCenterY, targetZoom));
});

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
