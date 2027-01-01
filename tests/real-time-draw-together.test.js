"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const DrawTogether = require(path.join(root, "src", "server", "realTime", "scripts", "DrawTogether.js"));

function makeDrawing(index) {
	return { type: "brush", x: index, y: index, size: 1, color: "#000000", layer: 0 };
}

test("flushRoom persists all pending drawings below the normal save thresholds", async function () {
	const sends = [];
	const drawTogether = new DrawTogether({
		sendDrawings: function (room, drawings, callback) {
			sends.push({ room: room, drawings: drawings.slice() });
			callback(null);
		}
	});

	drawTogether.addDrawing("main", makeDrawing(1), function () {});
	drawTogether.addDrawing("main", makeDrawing(2), function () {});
	assert.equal(sends.length, 0, "below-threshold drawings must not be saved eagerly");

	await new Promise(function (resolve, reject) {
		drawTogether.flushRoom("main", function (err) {
			if (err) reject(err);
			else resolve();
		});
	});

	assert.equal(sends.length, 1);
	assert.equal(sends[0].room, "main");
	assert.equal(sends[0].drawings.length, 2);
	assert.equal(drawTogether.drawings.main.length, 0);
	assert.equal(drawTogether.drawings.main.sending, false);
});

test("flushRoom waits for an in-flight save and then persists the remainder", async function () {
	const requests = [];
	const drawTogether = new DrawTogether({
		sendDrawings: function (room, drawings, callback) {
			requests.push({ room: room, drawings: drawings.slice(), callback: callback });
		}
	});

	for (let i = 0; i < 401; i++) {
		drawTogether.addDrawing("main", makeDrawing(i), function () {});
	}
	assert.equal(requests.length, 1, "threshold save should start");
	assert.equal(requests[0].drawings.length, 201);
	assert.equal(drawTogether.drawings.main.length, 401);

	let flushResult = null;
	const flushed = new Promise(function (resolve) {
		drawTogether.flushRoom("main", function (err) {
			flushResult = err || null;
			resolve();
		});
	});

	// First save finishes and removes the drawings it persisted.
	requests[0].callback(null);
	assert.equal(requests.length, 2, "flush should immediately send the remaining drawings");
	assert.equal(requests[1].drawings.length, 200);

	// Flush save finishes and all pending drawings are gone.
	requests[1].callback(null);
	await flushed;
	assert.equal(flushResult, null);
	assert.equal(drawTogether.drawings.main.length, 0);
	assert.equal(drawTogether.drawings.main.sending, false);
});

test("flushRoom keeps pending drawings when the save fails", async function () {
	const requests = [];
	const drawTogether = new DrawTogether({
		sendDrawings: function (room, drawings, callback) {
			requests.push(callback);
		}
	});
	drawTogether.addDrawing("main", makeDrawing(1), function () {});
	drawTogether.addDrawing("main", makeDrawing(2), function () {});

	let flushResult = null;
	drawTogether.flushRoom("main", function (err) {
		flushResult = err;
	});
	assert.equal(requests.length, 1);
	const failure = new Error("image server unavailable");
	requests[0](failure);

	assert.equal(flushResult, failure);
	assert.equal(drawTogether.drawings.main.length, 2);
	assert.equal(drawTogether.drawings.main.sending, false);
	assert.equal(drawTogether.drawings.main.ignoreCache, true);
});
