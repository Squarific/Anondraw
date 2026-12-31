"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const undoHistoryPath = path.join(root, "src", "client", "src", "scripts", "UndoHistory.js");

function loadUndoHistory() {
	function DrawTogether() {}
	const sandbox = {
		DrawTogether: DrawTogether,
		console: console,
		Date: Date,
		Math: Math,
		isFinite: isFinite,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: setInterval,
		clearInterval: clearInterval,
		document: { hidden: false }
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(undoHistoryPath, "utf8"), sandbox, { filename: undoHistoryPath });
	return DrawTogether;
}

function makeInstance(DrawTogether, drawingCount) {
	const dt = Object.create(DrawTogether.prototype);
	dt.network = { socket: { connected: true } };
	dt.current_room = "main";
	dt.paint = { publicdrawings: [] };
	for (let k = 0; k < drawingCount; k++) {
		dt.paint.publicdrawings.push({ id: k, type: "brush" });
	}
	return dt;
}

test("undo history guesses next-save and per-drawing finalization from the keep window", function () {
	const DrawTogether = loadUndoHistory();
	const dt = makeInstance(DrawTogether, 201);
	dt.editHistoryRoomStatus = {
		isGameRoom: false,
		sending: false,
		ignoreCache: false,
		partsOk: false,
		countOk: true,
		remainingParts: 3870,
		cooldownRemainingMs: 0,
		canSaveNow: false,
		thresholds: { cacheLength: 4000, partsPerDrawing: 10, cacheIgnore: 200, retryWaitMs: 20000 }
	};
	dt.editHistoryRoomStatusAt = Date.now();

	const drawings = dt.paint.publicdrawings;
	const guess = dt.getEditHistoryFinalizationGuess([drawings[0], drawings[1], drawings[200]]);
	assert.equal(guess.rows[0].text, "Likely finalized on the next room save");
	assert.equal(guess.rows[0].likelyNextSave, true);
	assert.equal(guess.rows[1].text, "Likely undoable for about 1 more room drawing");
	assert.equal(guess.rows[1].likelyNextSave, false);
	assert.equal(guess.rows[2].text, "Likely undoable for about 200 more room drawings");
	assert.match(guess.summary[0], /3,870 more parts/);
	assert.match(guess.summary[1], /1 of your 3 undoable edits/);
});

test("undo history forecast handles save readiness, cooldown, game rooms and missing status", function () {
	const DrawTogether = loadUndoHistory();
	const dt = makeInstance(DrawTogether, 201);
	dt.editHistoryRoomStatus = {
		isGameRoom: false,
		sending: false,
		ignoreCache: false,
		partsOk: true,
		remainingParts: 0,
		cooldownRemainingMs: 0,
		thresholds: { cacheLength: 4000, partsPerDrawing: 10, cacheIgnore: 200, retryWaitMs: 20000 }
	};
	dt.editHistoryRoomStatusAt = Date.now();
	assert.equal(
		dt.getEditHistoryFinalizationGuess([]).summary[0],
		"The room can save on the next added drawing."
	);

	dt.editHistoryRoomStatus.cooldownRemainingMs = 5000;
	dt.editHistoryRoomStatusAt = Date.now();
	assert.match(dt.getEditHistoryFinalizationGuess([]).summary[0], /5s cooldown/);

	dt.current_room = "private_game_abc";
	const gameGuess = dt.getEditHistoryFinalizationGuess([dt.paint.publicdrawings[0]]);
	assert.match(gameGuess.summary[0], /^Game rooms are not saved/);
	assert.equal(gameGuess.rows[0].text, "Game rooms are not auto-finalized");

	dt.current_room = "main";
	dt.editHistoryRoomStatus = null;
	dt.editHistoryRoomStatusError = null;
	const fallbackGuess = dt.getEditHistoryFinalizationGuess([dt.paint.publicdrawings[200]]);
	assert.equal(fallbackGuess.rows[0].text, "Likely undoable for about 200 more room drawings");
	assert.match(fallbackGuess.summary[0], /^Checking the room save queue/);

	dt.network.socket.connected = false;
	const disconnectedGuess = dt.getEditHistoryFinalizationGuess([dt.paint.publicdrawings[200]]);
	assert.match(disconnectedGuess.summary[0], /^Connect to a room/);
	assert.equal(disconnectedGuess.rows[0].text, "");
	dt.editHistoryRoomStatusError = "Not connected to the realtime server.";
	const errorGuess = dt.getEditHistoryFinalizationGuess([]);
	assert.match(errorGuess.summary[0], /^Finalization guess unavailable: Not connected/);
});

test("undo history room status request stores the server snapshot and renders once", function () {
	const DrawTogether = loadUndoHistory();
	const dt = makeInstance(DrawTogether, 5);
	let isShown = true;
	dt.editHistoryWindow = {
		classList: { contains: function (name) { return name === "show" && isShown; } }
	};
	let renderCount = 0;
	dt.updateEditHistoryUI = function () { renderCount++; };
	let emittedEvent = null;
	let callback = null;
	dt.network.socket.emit = function (event, cb) {
		emittedEvent = event;
		callback = cb;
	};
	dt.requestEditHistoryRoomStatus(true);
	assert.equal(emittedEvent, "roomstatus");
	assert.equal(dt.editHistoryRoomStatusPending, true);
	callback({
		room: "main",
		pendingDrawings: 5,
		remainingParts: 4000,
		thresholds: { cacheLength: 4000, cacheIgnore: 200 }
	});
	assert.equal(dt.editHistoryRoomStatusPending, false);
	assert.equal(dt.editHistoryRoomStatus.room, "main");
	assert.equal(dt.editHistoryRoomStatusAt > 0, true);
	assert.equal(renderCount, 1);
	dt.clearEditHistoryRoomStatus();
	assert.equal(dt.editHistoryRoomStatus, null);
});
