"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const clientRoot = path.join(root, "src", "client");
const vendorRoot = path.join(clientRoot, "vendor", "paintjs");
const bundlePath = path.join(clientRoot, "src", "scripts", "libraries", "Paint.min.js");

test("Paint.min.js bundle matches the vendored Paint.js and its depends", function () {
	const parts = [
		"Controls.js",
		"GradientCreator.js",
		"intro.js",
		"quicksettings.js",
		"spectrum.js",
		"TiledCanvas.js"
	];
	let expected = "";
	for (const fileName of parts) {
		expected += fs.readFileSync(path.join(vendorRoot, "depends", fileName), "utf8");
	}
	expected += fs.readFileSync(path.join(vendorRoot, "Paint.js"), "utf8");
	expected = expected.replace(/\s+$/, "") + "\n";
	const actual = fs.readFileSync(bundlePath, "utf8");
	const normalize = function (value) { return value.replace(/\r\n/g, "\n"); };
	assert.equal(normalize(actual), normalize(expected));
});
