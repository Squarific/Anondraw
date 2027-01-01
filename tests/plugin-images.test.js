"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const pluginImages = require(path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "routes", "pluginImages.js"));
const brightfoxClientPath = path.join(root, "src", "client", "src", "scripts", "libraries", "Brightfox.min.js");

function pngChunk(type, data) {
	const typeBuffer = Buffer.from(type, "ascii");
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length, 0);
	const crc = Buffer.alloc(4);
	return Buffer.concat([length, typeBuffer, data, crc]);
}

function makePng(width, height) {
	const signature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8;
	ihdr[9] = 6;
	return Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IEND", Buffer.alloc(0))]);
}

function makeJpeg(width, height) {
	const buffer = Buffer.alloc(24);
	buffer[0] = 0xFF;
	buffer[1] = 0xD8;
	buffer[2] = 0xFF;
	buffer[3] = 0xC0;
	buffer.writeUInt16BE(17, 4);
	buffer[6] = 8;
	buffer.writeUInt16BE(height, 7);
	buffer.writeUInt16BE(width, 9);
	buffer[22] = 0xFF;
	buffer[23] = 0xD9;
	return buffer;
}

function makeGif(width, height) {
	const buffer = Buffer.alloc(13);
	buffer.write("GIF89a", 0, "ascii");
	buffer.writeUInt16LE(width, 6);
	buffer.writeUInt16LE(height, 8);
	buffer[12] = 0x3B;
	return buffer;
}

test("plugin image validation accepts PNG, JPEG and GIF data URLs", function () {
	const png = pluginImages.normalizeImageValue("data:image/png;base64," + makePng(640, 360).toString("base64"));
	assert.equal(png.error, undefined);
	assert.equal(png.extension, "png");
	assert.equal(png.mediaType, "image/png");

	const jpeg = pluginImages.normalizeImageValue("data:image/jpeg;base64," + makeJpeg(800, 450).toString("base64"));
	assert.equal(jpeg.error, undefined);
	assert.equal(jpeg.extension, "jpg");

	const gif = pluginImages.normalizeImageValue("data:image/gif;base64," + makeGif(320, 180).toString("base64"));
	assert.equal(gif.error, undefined);
	assert.equal(gif.extension, "gif");

	assert.equal(pluginImages.normalizeImageValue(null).remove, true);
	assert.equal(pluginImages.normalizeImageValue("").remove, true);
	assert.match(pluginImages.normalizeImageValue("data:image/png;base64," + makeJpeg(10, 10).toString("base64")).error, /declared type/);
	assert.match(pluginImages.normalizeImageValue("data:image/png;base64," + makePng(5000, 10).toString("base64")).error, /dimensions/);
	assert.match(pluginImages.normalizeImageValue("data:image/svg+xml;base64,PHN2Zz4=").error, /Only PNG/);
	assert.equal(pluginImages.publicImageUrl("abc-123.png"), "/plugin-images/abc-123.png");
	assert.equal(pluginImages.publicImageUrl(null), null);
});

test("Brightfox client builds image URLs for cards and detail views", function () {
	const sandbox = {
		console: console,
		window: {},
		document: { createElement: function () { return {}; } },
		JSON: JSON,
		Object: Object,
		Array: Array,
		Number: Number,
		String: String,
		Date: Date,
		Math: Math,
		isFinite: isFinite,
		isNaN: isNaN,
		encodeURIComponent: encodeURIComponent,
		parseInt: parseInt,
		setTimeout: setTimeout
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(brightfoxClientPath, "utf8"), sandbox, { filename: brightfoxClientPath });
	assert.equal(
		sandbox.pluginImageUrl({ url: "https://mods.test/" }, "/plugin-images/mod.png"),
		"https://mods.test/plugin-images/mod.png"
	);
	assert.equal(
		sandbox.pluginImageUrl({ url: "https://mods.test" }, "plugin-images/other.gif"),
		"https://mods.test/plugin-images/other.gif"
	);
	assert.equal(sandbox.pluginImageUrl({ url: "https://mods.test" }, "data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
	assert.equal(sandbox.pluginImageUrl({ url: "https://mods.test" }, null), "");
});
