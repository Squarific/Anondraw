"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const cssRoot = path.join(root, "src", "client", "src", "css");

test("button icon font fix loads after component button resets", function () {
	const files = fs.readdirSync(cssRoot).filter(function (name) { return name.endsWith(".css"); }).sort();
	assert.ok(files.indexOf("icons.css") > files.indexOf("drawtogether.css"), "icons.css must load after drawtogether.css");
	const iconsCss = fs.readFileSync(path.join(cssRoot, "icons.css"), "utf8");
	assert.match(iconsCss, /button\.fa[\s,{]/);
	assert.match(iconsCss, /font-family:\s*FontAwesome/);
	assert.match(iconsCss, /button\.fa::before/);

	const drawTogetherCss = fs.readFileSync(path.join(cssRoot, "drawtogether.css"), "utf8");
	assert.match(drawTogetherCss, /button\.drawtogether-player-button\s*\{[^}]*font:\s*inherit/);
	const drawTogetherSource = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.match(drawTogetherSource, /createPlayerActionButton\("drawtogether-upvote-button fa fa-caret-up"/);
});
