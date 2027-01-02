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
	const { OverviewMap, document, timers } = loadOverviewMap();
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

	assert.equal(OverviewMap.MAX_LEVEL, 11);
	map.update();
	assert.equal(map.active, true);
	assert.equal(map.root.style.display, "block");
	assert.equal(map.root.parentNode, container);
	assert.equal(container.childNodes.indexOf(map.root) + 1, container.childNodes.indexOf(grid));
	// 800x600 viewport at 0.1 zoom with 2048 world-unit tiles = 4x3 tiles per layer.
	assert.equal(map.tiles.size, 24);
	assert.equal(map.layer.childNodes.length, 24);
	const first = map.tiles.values().next().value;
	assert.match(first.img.src, /\/chunk\?room=main&layer=0&level=1&x=0&y=0/);
	assert.equal(first.img.style.left, "0px");
	assert.equal(first.img.style.top, "0px");
	assert.equal(first.img.style.display, "block");
	assert.equal(first.img.classList.contains("is-loading"), true);
	assert.equal(map.layer.style.transform, "translate(0px, 0px) scale(0.8)");
	assert.equal(map.statusIndicator.style.display, "flex");
	assert.equal(map.statusIndicator.parentNode, container);
	assert.equal(map.statusIndicator.classList.contains("is-loading"), true);
	assert.match(map.statusText.textContent, /Loading level 1 overview .* 0\/24 tiles ready/);
	assert.match(map.statusDetail.textContent, /Layer 0: 0\/12/);
	assert.match(map.statusDetail.textContent, /Layer 1: 0\/12/);

	first.img.naturalWidth = 256;
	first.img.naturalHeight = 256;
	first.img.dispatchEvent("load", {});
	assert.equal(first.img.style.display, "block");
	assert.equal(first.img.classList.contains("is-loading"), false);
	assert.match(map.statusText.textContent, /1\/24 tiles ready/);

	// Panning moves the tile layer with one transform instead of rewriting tiles.
	map.getView = function () { return { leftTopX: 100, leftTopY: 50, zoom: 0.1, width: 800, height: 600 }; };
	map.update();
	assert.equal(map.layer.style.transform, "translate(-10px, -5px) scale(0.8)");
	assert.equal(first.img.style.left, "0px");

	layers = [0];
	map.update();
	assert.equal(map.layer.childNodes.length, 12);
	assert.ok(map.tiles.size >= 12);

	map.getView = function () { return { leftTopX: 0, leftTopY: 0, zoom: 1, width: 800, height: 600 }; };
	map.update();
	assert.equal(map.active, false);
	assert.equal(map.root.style.display, "none");
	assert.equal(map.statusIndicator.style.display, "none");
	// Cached tiles are kept briefly so zooming back out is seamless.
	assert.ok(map.tiles.size > 0);
	const clearTimer = timers.find(function (timer) { return timer.delay === OverviewMap.HIDE_CLEAR_DELAY_MS; });
	assert.ok(clearTimer);
	clearTimer.callback();
	assert.equal(map.tiles.size, 0);
	assert.equal(map.layer.childNodes.length, 0);
});

test("OverviewMap keeps the previous level visible until the new level tiles load", function () {
	const { OverviewMap, document } = loadOverviewMap();
	const container = document.createElement("div");
	let level = 1;
	let view = { leftTopX: 0, leftTopY: 0, zoom: 0.1, width: 200, height: 200 };
	const map = new OverviewMap(container, {
		imageServer: "https://images.example",
		getRoom: function () { return "main"; },
		getView: function () { return view; },
		getLayers: function () { return [0]; },
		getLevel: function () { return level; }
	});
	map.update();
	const oldTiles = Array.from(map.tiles.values());
	assert.equal(oldTiles.length, 1);
	for (const tile of oldTiles) {
		tile.img.naturalWidth = 256;
		tile.img.naturalHeight = 256;
		tile.img.dispatchEvent("load", {});
	}
	assert.equal(map.fallbackActive, false);
	assert.equal(map.statusIndicator.classList.contains("is-ready"), true);
	assert.match(map.statusText.textContent, /Level 1 overview loaded .* 1 tile/);

	level = 2;
	view = { leftTopX: 0, leftTopY: 0, zoom: 0.05, width: 200, height: 200 };
	map.update();
	assert.equal(map.fallbackActive, true);
	assert.equal(map.layer.classList.contains("is-behind-fallback"), true);
	assert.equal(oldTiles[0].img.parentNode, map.fallbackLayer);
	assert.equal(map.fallbackLayer.style.display, "block");
	assert.match(map.fallbackLayer.style.transform, /scale\(0\.4\)/);
	const newTiles = Array.from(map.tiles.values()).filter(function (tile) { return tile.level === 2; });
	assert.equal(newTiles.length, 1);
	assert.equal(newTiles[0].img.parentNode, map.layer);
	assert.equal(newTiles[0].img.classList.contains("is-loading"), true);
	assert.equal(map.statusIndicator.classList.contains("is-loading"), true);
	assert.match(map.statusText.textContent, /Loading level 2 overview .* 0\/1 tiles ready/);
	assert.match(map.statusDetail.textContent, /Showing level 1 until ready/);

	newTiles[0].img.naturalWidth = 256;
	newTiles[0].img.naturalHeight = 256;
	newTiles[0].img.dispatchEvent("load", {});
	assert.equal(map.fallbackActive, false);
	assert.equal(map.layer.classList.contains("is-behind-fallback"), false);
	assert.equal(map.fallbackLayer.style.display, "none");
	assert.equal(oldTiles[0].img.parentNode, null);
	assert.equal(map.statusIndicator.classList.contains("is-ready"), true);
	assert.match(map.statusText.textContent, /Level 2 overview loaded .* 1 tile/);
});

test("OverviewMap caches detached tiles across pans and reuses the same image", function () {
	const { OverviewMap, document } = loadOverviewMap();
	const container = document.createElement("div");
	let view = { leftTopX: 0, leftTopY: 0, zoom: 0.1, width: 100, height: 100 };
	const map = new OverviewMap(container, {
		imageServer: "https://images.example",
		getRoom: function () { return "main"; },
		getView: function () { return view; },
		getLayers: function () { return [0]; },
		getLevel: function () { return 1; }
	});
	map.update();
	const key = "main|0|1|0|0";
	const original = map.tiles.get(key);
	assert.ok(original);
	original.img.naturalWidth = 256;
	original.img.naturalHeight = 256;
	original.img.dispatchEvent("load", {});

	// Move far enough to a different tile; the old tile stays in the cache detached.
	view = { leftTopX: 2048 * 10, leftTopY: 0, zoom: 0.1, width: 100, height: 100 };
	map.update();
	assert.equal(original.img.parentNode, null);
	assert.equal(map.tiles.size, 2);
	assert.equal(map.layer.childNodes.length, 1);

	// Panning back reattaches the same detached image node.
	view = { leftTopX: 0, leftTopY: 0, zoom: 0.1, width: 100, height: 100 };
	map.update();
	assert.equal(map.tiles.get(key), original);
	assert.equal(original.img.parentNode, map.layer);
	assert.equal(original.loaded, true);
	assert.equal(original.img.classList.contains("is-loading"), false);
});

test("OverviewMap keeps the loading background until tiles load and retries failures", function () {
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
	assert.equal(tile.img.style.display, "block");
	assert.equal(tile.img.classList.contains("is-loading"), true);

	tile.img.dispatchEvent("error", {});
	assert.equal(timers.length, 1);
	assert.equal(timers[0].cleared, false);
	assert.equal(tile.img.style.display, "block");
	assert.equal(tile.img.classList.contains("is-loading"), true);
	assert.equal(tile.img.classList.contains("has-error"), false);
	assert.equal(tile.failed, false);
	assert.equal(map.statusIndicator.classList.contains("has-failures"), false);
	assert.equal(map.retryButton.style.display, "none");

	timers[0].callback();
	assert.match(tile.img.src, /&attempt=1$/);
	assert.equal(tile.img.classList.contains("is-loading"), true);
	tile.img.dispatchEvent("error", {});
	assert.equal(timers.length, 2);
	assert.equal(tile.img.classList.contains("is-loading"), false);
	assert.equal(tile.img.classList.contains("has-error"), true);
	assert.equal(tile.failed, true);
	assert.equal(map.statusIndicator.classList.contains("has-failures"), true);
	assert.match(map.statusText.textContent, /1 tile failed to load/);
	assert.match(map.statusDetail.textContent, /Retrying automatically/);
	assert.notEqual(map.retryButton.style.display, "none");

	tile.img.naturalWidth = 1;
	tile.img.naturalHeight = 1;
	tile.img.dispatchEvent("load", {});
	assert.equal(tile.empty, true);
	assert.equal(tile.img.style.display, "none");
	assert.equal(tile.img.classList.contains("is-loading"), false);
	assert.equal(tile.img.classList.contains("has-error"), false);
	assert.equal(tile.failed, false);
});

test("OverviewMap retry button immediately retries failed tiles", function () {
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
	const firstRetry = timers[timers.length - 1];
	firstRetry.callback();
	tile.img.dispatchEvent("error", {});
	const secondRetry = timers[timers.length - 1];
	assert.equal(tile.failed, true);
	assert.equal(map.statusIndicator.classList.contains("has-failures"), true);
	assert.equal(secondRetry.cleared, false);
	map.retryButton.dispatchEvent("click", { preventDefault: function () {}, stopPropagation: function () {} });
	assert.equal(secondRetry.cleared, true);
	assert.equal(tile.failed, false);
	assert.match(tile.img.src, /&attempt=2$/);
	assert.equal(tile.img.classList.contains("is-loading"), true);
	assert.equal(tile.img.classList.contains("has-error"), false);
	assert.equal(map.statusIndicator.classList.contains("has-failures"), false);
});

test("OverviewMap source and CSS are wired into the editor bundle", function () {
	const bundleSource = fs.readFileSync(path.join(root, "src", "client", "script-bundles.js"), "utf8");
	assert.match(bundleSource, /"OverviewMap\.js"/);
	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "drawtogether.css"), "utf8");
	assert.match(css, /\.drawtogether-overview-map\s*\{[^}]*pointer-events:none/);
	assert.match(css, /\.drawtogether-overview-map\s*\{[^}]*z-index:0/);
	assert.match(css, /\.drawtogether-overview-map-layer\s*\{[^}]*transform-origin:0 0/);
	assert.match(css, /\.drawtogether-overview-map-fallback\s*\{[^}]*z-index:1/);
	assert.match(css, /\.drawtogether-overview-map img\.drawtogether-overview-tile/);
	assert.match(css, /\.drawtogether-overview-tile\.is-loading\s*\{[^}]*loadingChunk\.png/);
	assert.match(css, /\.is-behind-fallback img\.drawtogether-overview-tile\.is-loading\s*\{[^}]*background:transparent/);
	assert.match(css, /\.drawtogether-overview-status\s*\{[^}]*z-index:130/);
	assert.match(css, /\.drawtogether-has-tool-rail \.drawtogether-overview-status\s*\{[^}]*left:calc\(3\.05rem \+ \.6em\)/);
	assert.match(css, /\.drawtogether-overview-status\.is-loading::before\s*\{[^}]*animation:drawtogether-overview-spin/);
	assert.match(css, /\.drawtogether-overview-status\.is-ready::before\s*\{[^}]*content:"✓"/);
	assert.match(css, /\.drawtogether-overview-status\.has-failures::before\s*\{[^}]*content:"!"/);
	assert.match(css, /\.drawtogether-overview-status-retry\s*\{[^}]*pointer-events:auto/);
	assert.match(css, /\.drawtogether-overview-tile\.has-error\s*\{/);
	const protocolDoc = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocolDoc, /level=<L>/);
	assert.match(protocolDoc, /level=1\.\.11/);
});
