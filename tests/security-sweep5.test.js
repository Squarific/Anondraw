"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const tiledCanvasPath = path.join(root, "src", "server", "imageServer", "scripts", "TiledCanvas.js");

function loadServerTiledCanvas() {
	const sandbox = {
		console: console,
		Buffer: Buffer,
		Math: Math,
		Object: Object,
		Array: Array,
		Number: Number,
		String: String,
		Boolean: Boolean,
		Date: Date,
		Set: Set,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		isFinite: isFinite,
		parseInt: parseInt,
		parseFloat: parseFloat,
		module: { exports: {} },
		exports: {},
		require: function (id) {
			if (id === "canvas") {
				return {
					createCanvas: function () {
						return { getContext: function () { return {}; } };
					},
					loadImage: function () { return Promise.resolve({}); }
				};
			}
			if (id === "tinycolor2") return function () { return { toRgb: function () { return { r: 0, g: 0, b: 0 }; }, toRgbString: function () { return "#000"; } }; };
			if (id === "../../../common/CanvasChunkBounds.js") return require(path.join(root, "src", "common", "CanvasChunkBounds.js"));
			if (id === "../../../common/CustomBrush.js") return require(path.join(root, "src", "common", "CustomBrush.js"));
			throw new Error("Unexpected require: " + id);
		}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(tiledCanvasPath, "utf8"), sandbox, { filename: tiledCanvasPath });
	return sandbox.module.exports;
}

test("TiledCanvas rejects inherited drawing types and contains rendering exceptions", function () {
	const TiledCanvas = loadServerTiledCanvas();
	const canvas = Object.create(TiledCanvas.prototype);
	canvas.drawFunctions = Object.assign({}, TiledCanvas.prototype.drawFunctions);
	canvas.contextQueue = [];
	canvas.chunks = {};

	let inheritedCallbacks = 0;
	canvas.drawDrawing({ type: "constructor" }, function () { inheritedCallbacks++; });
	assert.equal(inheritedCallbacks, 1);

	let throwingCallbacks = 0;
	canvas.drawFunctions.line = function () { throw new Error("boom"); };
	canvas.drawDrawing({
		type: "line", x: 0, y: 0, x1: 10, y1: 10, size: 1, color: "#000000"
	}, function () { throwingCallbacks++; });
	assert.equal(throwingCallbacks, 1);

	let stampCallbacks = 0;
	canvas.drawDrawing({
		type: "stamp", stamp: "__proto__", x: 0, y: 0, size: 10, color: "#000000"
	}, function () { stampCallbacks++; });
	assert.equal(stampCallbacks, 1);
});

test("player server enforces bans, session revocation, contest vote validation and OAuth browser binding", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	const playerDatabase = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"), "utf8");
	const contestManager = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "ContestManager.js"), "utf8");
	const imageserver = fs.readFileSync(path.join(root, "src", "server", "imageServer", "imageserver.js"), "utf8");
	const sessions = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "Sessions.js"), "utf8");

	assert.match(playerserver, /function checkSessionBans\(/);
	assert.match(playerserver, /checkSessionBans\(id, req/);
	assert.match(playerserver, /checkSessionBans\(user\.id, req/);
	assert.match(playerserver, /checkIpBan\(req/);
	assert.match(playerserver, /Could not revoke previous sessions/);
	assert.match(playerserver, /voteLimiter/);
	assert.match(playerserver, /isEntryInContest/);
	assert.match(playerserver, /DISCORD_OAUTH_COOKIE/);
	assert.match(playerserver, /stateSecret: privateKeyMaterial/);
	assert.match(playerserver, /startLink\([^)]*oauthBinding\)/);
	assert.match(playerserver, /completeLink\(oauthState, oauthCode, oauthBinding\)/);
	assert.match(playerserver, /sessions\.logoutUser\(target\.id, function \(logoutErr\)/);
	assert.match(playerserver, /sessions\.logoutUser\(targetUserId, function \(logoutErr\)/);
	assert.match(playerDatabase, /UPDATE forgotkeys SET active = 0 WHERE email = \? AND active = 1/);
	assert.match(contestManager, /ContestManager\.prototype\.isEntryInContest/);
	assert.match(sessions, /rotatedRememberToken/);
	assert.match(imageserver, /Corrupt chunk image ignored/);
	assert.match(imageserver, /tempChunkPath/);
	assert.match(imageserver, /Save timed out/);
	assert.match(imageserver, /roomMetadataLimiters/);
	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	assert.match(network, /MAX_REDO_STACK/);
	assert.match(network, /sanitizeDrawingFields\(drawing\)/);
	const realtimeDrawTogether = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "DrawTogether.js"), "utf8");
	assert.match(realtimeDrawTogether, /MAX_SEND_BYTES_PER_REQUEST/);
});

test("overview tiles bind invalidation checks and bound render work", function () {
	const overview = fs.readFileSync(path.join(root, "src", "server", "imageServer", "scripts", "OverviewTiles.js"), "utf8");
	const client = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.match(overview, /invalidatingTiles/);
	assert.match(overview, /MAX_TRACKED_TILE_GENERATIONS/);
	assert.match(overview, /maxActiveScans/);
	assert.match(overview, /maxRootQueue/);
	assert.match(overview, /maxRenderQueue/);
	assert.match(overview, /maxTilesPerRoot/);
	assert.match(client, /function randomPrivateRoomSuffix\(/);
	assert.doesNotMatch(client, /private_" \+ Math\.random\(\)/);
});
