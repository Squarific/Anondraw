"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { Writable } = require("node:stream");

const root = path.resolve(__dirname, "..");
const backgroundPath = path.join(root, "src", "server", "realTime", "scripts", "Background.js");

function loadBackground() {
	const originalRead = fs.readFileSync;
	fs.readFileSync = function (file) {
		const value = String(file);
		if (value.includes("letsencrypt") || value.endsWith("privkey.pem") || value.endsWith("cert.pem") || value.endsWith("chain.pem")) {
			return Buffer.from("");
		}
		return originalRead.apply(fs, arguments);
	};
	try {
		delete require.cache[require.resolve(backgroundPath)];
		const previousCwd = process.cwd();
		process.chdir(root);
		try {
			return require(backgroundPath);
		} finally {
			process.chdir(previousCwd);
		}
	} finally {
		fs.readFileSync = originalRead;
	}
}

function writeAll(writeJsonArrayToStream, items, options) {
	options = options || {};
	return new Promise(function (resolve, reject) {
		const chunks = [];
		let writeCount = 0;
		let settled = false;
		const stream = new Writable({
			highWaterMark: options.highWaterMark || 16384,
			write: function (chunk, encoding, callback) {
				writeCount++;
				chunks.push(chunk.toString());
				if (options.delay) setTimeout(callback, options.delay);
				else callback();
			}
		});
		writeJsonArrayToStream(stream, items, function (err) {
			if (settled) return;
			if (err) {
				settled = true;
				reject(err);
			}
		});
		stream.on("error", function (err) {
			if (settled) return;
			settled = true;
			reject(err);
		});
		stream.on("finish", function () {
			if (settled) return;
			settled = true;
			resolve({ text: chunks.join(""), chunks: chunks.length, writeCount: writeCount });
		});
	});
}

test("writeJsonArrayToStream serializes an empty array", async function () {
	const Background = loadBackground();
	const result = await writeAll(Background.writeJsonArrayToStream, []);
	assert.equal(result.text, "[]");
	assert.deepEqual(JSON.parse(result.text), []);
});

test("writeJsonArrayToStream preserves JSON values including undefined holes", async function () {
	const Background = loadBackground();
	const items = [];
	for (let i = 0; i < 1000; i++) {
		items.push({ i: i, text: "value-" + i, nested: [i, i + 1] });
	}
	items.push(undefined);
	const result = await writeAll(Background.writeJsonArrayToStream, items);
	assert.deepEqual(JSON.parse(result.text), JSON.parse(JSON.stringify(items)));
	assert.equal(JSON.parse(result.text)[1000], null);
});

test("writeJsonArrayToStream handles backpressure and emits multiple chunks", async function () {
	const Background = loadBackground();
	const items = [];
	for (let i = 0; i < 500; i++) items.push({ i: i, text: "x".repeat(120) });
	const result = await writeAll(Background.writeJsonArrayToStream, items, { highWaterMark: 128 });
	assert.deepEqual(JSON.parse(result.text), items);
	assert.ok(result.chunks > 1, "expected backpressure to split output into multiple writes");
});

test("writeJsonArrayToStream reports serialization errors", async function () {
	const Background = loadBackground();
	const circular = {};
	circular.self = circular;
	let errors = [];
	const stream = new Writable({
		write: function (chunk, encoding, callback) { callback(); }
	});
	Background.writeJsonArrayToStream(stream, [circular], function (err) {
		errors.push(err);
	});
	await new Promise(function (resolve) { setImmediate(resolve); });
	assert.equal(errors.length, 1);
	assert.ok(errors[0] instanceof Error);
	assert.match(errors[0].message, /circular/i);
});
