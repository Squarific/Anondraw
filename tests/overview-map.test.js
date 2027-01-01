"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const overviewMapPath = path.join(root, "src", "client", "src", "scripts", "OverviewMap.js");

function loadOverviewMap(options) {
	options = options || {};
	const document = fakeDom.createDocument();
	const timers = [];
	let nextTimerId = 1;
	const sandbox = {
		console: console,
		document: document,
		encodeURIComponent: encodeURIComponent,
		Map: Map,
		Array: Array,
		Math: Math,
		Number: Number,
		String: String,
		parseInt: parseInt,
		isFinite: isFinite,
		setTimeout: function (callback, delay) {
			const id = nextTimerId++;
			timers.push({ id: id, callback: callback, delay: delay, cleared: false });
			return id;
		},
		clearTimeout: function (id) {
			for (const timer of timers) if (timer.id === id) timer.cleared = true;
		},
		requestAnimationFrame: options.window === false ? undefined : function (callback) {
			callback();
			return 1;
		}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(overviewMapPath, "utf8"), sandbox, { filename: overviewMapPath });
	return { OverviewMap: sandbox.OverviewMap, document: document, timers: timers, sandbox: sandbox };
}

test("OverviewMap positions overview tiles for the active view and clears them when zoomed in", function () {
	const { OverviewMap, document } = loadOverviewMap();
	const container = document.createElement("div");
	const grid = container.appendChild(document.createElement("canvas"));
	let layers = [0, 1];
	const map = new OverviewMap(container, {
		insertBefore: grid,
		imageServer: "https://images.example",
		getRoom: function () { return "main"; },
		getView: function () { return { leftTopX: 0, leftTopY: 0, zoom: 0.1, width: 800, height: 600 }; },
		getLayers: function () { return layers; },
		getLevel: function (zoom) { return zoom < 0.25 ? 1 : 0; }
	});

	map.update();
	assert.equal(map.active, true);
	assert.equal(map.root.style.display, "block");
	assert.equal(map.root.parentNode, container);
	assert.equal(container.childNodes.indexOf(map.root) + 1, container.childNodes.indexOf(grid));
	// 800x600 viewport at 0.1 zoom with 2048 world-unit tiles = 4x3 tiles per layer.
	assert.equal(map.tiles.size, 24);
	const first = map.tiles.values().next().value;
	assert.match(first.img.src, /\/chunk\?room=main&layer=0&level=1&x=0&y=0/);
	assert.equal(first.img.style.width, "204.8px");
	assert.equal(first.img.style.left, "0px");

	first.img.naturalWidth = 256;
	first.img.naturalHeight = 256;
	first.img.dispatchEvent("load", {});
	assert.equal(first.img.style.display, "block");

	layers = [0];
	map.update();
	assert.equal(map.tiles.size, 12);

	map.getView = function () { return { leftTopX: 0, leftTopY: 0, zoom: 1, width: 800, height: 600 }; };
	map.update();
	assert.equal(map.active, false);
	assert.equal(map.tiles.size, 0);
	assert.equal(map.root.style.display, "none");
});

test("OverviewMap retries pending tiles and hides genuinely empty tiles", function () {
	const { OverviewMap, document, timers } = loadOverviewMap();
	const container = document.createElement("div");
	const map = new OverviewMap(container, {
		imageServer: "https://images.example",
		getRoom: function () { return "main"; },
		getView: function () { return { leftTopX: 0, leftTopY: 0, zoom: 0.1, width: 100, height: 100 }; },
		getLayers: function () { return [0]; },
		getLevel: function () { return 1; }
	});
	map.update();
	const tile = map.tiles.values().next().value;
	tile.img.dispatchEvent("error", {});
	assert.equal(timers.length, 1);
	assert.equal(timers[0].cleared, false);
	timers[0].callback();
	assert.match(tile.img.src, /&attempt=1$/);

	tile.img.naturalWidth = 1;
	tile.img.naturalHeight = 1;
	tile.img.dispatchEvent("load", {});
	assert.equal(tile.empty, true);
	assert.equal(tile.img.style.display, "none");
});

test("OverviewMap source and CSS are wired into the editor bundle", function () {
	const bundleSource = fs.readFileSync(path.join(root, "src", "client", "script-bundles.js"), "utf8");
	assert.match(bundleSource, /"OverviewMap\.js"/);
	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "drawtogether.css"), "utf8");
	assert.match(css, /\.drawtogether-overview-map\s*\{[^}]*pointer-events:none/);
	assert.match(css, /\.drawtogether-overview-map\s*\{[^}]*z-index:0/);
	assert.match(css, /\.drawtogether-overview-map img\.drawtogether-overview-tile/);
	const protocolDoc = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocolDoc, /level=<L>/);
});
