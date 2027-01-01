"use strict";

// Renders server-generated low-resolution overview tiles while the canvas is
// zoomed out. Tiles are plain <img> elements positioned over the paint
// container instead of full-resolution TiledCanvas chunk canvases.

function OverviewMap(container, options) {
	options = options || {};
	this.container = container;
	this.imageServer = options.imageServer || "";
	this.getRoom = options.getRoom || function () { return ""; };
	this.getView = options.getView || function () { return null; };
	this.getLayers = options.getLayers || function () { return []; };
	this.getLevel = options.getLevel || function () { return 0; };
	this.tiles = new Map();
	this.level = 0;
	this.room = "";
	this.active = false;
	this.frameId = 0;
	this.updateFrame = null;

	this.root = document.createElement("div");
	this.root.className = "drawtogether-overview-map";
	this.root.setAttribute("aria-hidden", "true");
	this.root.style.display = "none";
	if (options.insertBefore && options.insertBefore.parentNode === container) {
		container.insertBefore(this.root, options.insertBefore);
	} else {
		container.appendChild(this.root);
	}
}

OverviewMap.prototype.scheduleUpdate = function scheduleUpdate() {
	if (this.updateFrame) return;
	var self = this;
	var raf = typeof requestAnimationFrame === "function"
		? requestAnimationFrame
		: function (callback) { return setTimeout(callback, 16); };
	this.updateFrame = raf(function () {
		self.updateFrame = null;
		self.update();
	});
};

OverviewMap.prototype.update = function update() {
	var room = this.getRoom();
	var view = this.getView();
	var layers = this.getLayers();
	if (!room || !view || !(view.zoom > 0) || !isFinite(view.zoom) ||
		!(view.width > 0) || !(view.height > 0) ||
		!Array.isArray(layers)) {
		this.hide();
		return;
	}

	var level = parseInt(this.getLevel(view.zoom), 10);
	if (!(level > 0) || !isFinite(level) || level > OverviewMap.MAX_LEVEL) {
		this.hide();
		return;
	}

	if (level !== this.level || room !== this.room) {
		this.clear();
		this.level = level;
		this.room = room;
	}
	this.active = true;
	this.root.style.display = "block";

	var tileWorldSize = OverviewMap.BASE_CHUNK_SIZE * Math.pow(2, level);
	var tileScreenSize = tileWorldSize * view.zoom;
	if (!(tileScreenSize > 0) || !isFinite(tileScreenSize)) {
		this.hide();
		return;
	}

	var viewWidthWorld = view.width / view.zoom;
	var viewHeightWorld = view.height / view.zoom;
	var minX = Math.floor(view.leftTopX / tileWorldSize);
	var maxX = Math.floor((view.leftTopX + viewWidthWorld) / tileWorldSize);
	var minY = Math.floor(view.leftTopY / tileWorldSize);
	var maxY = Math.floor((view.leftTopY + viewHeightWorld) / tileWorldSize);

	// Safety valve for unusual view sizes. Normal levels keep this under ~200
	// tiles per visible layer.
	if ((maxX - minX + 1) * (maxY - minY + 1) * Math.max(1, layers.length) > 2000) {
		this.hide();
		return;
	}

	var frame = ++this.frameId;
	for (var li = 0; li < layers.length; li++) {
		var layerId = layers[li];
		for (var tx = minX; tx <= maxX; tx++) {
			for (var ty = minY; ty <= maxY; ty++) {
				var key = room + "|" + layerId + "|" + level + "|" + tx + "|" + ty;
				var tile = this.tiles.get(key);
				if (!tile) {
					tile = this.createTile(room, layerId, level, tx, ty);
					this.tiles.set(key, tile);
				}
				tile.seen = frame;
				var img = tile.img;
				img.style.left = Math.round((tx * tileWorldSize - view.leftTopX) * view.zoom) + "px";
				img.style.top = Math.round((ty * tileWorldSize - view.leftTopY) * view.zoom) + "px";
				img.style.width = tileScreenSize + "px";
				img.style.height = tileScreenSize + "px";
				img.style.zIndex = String(li + 1);
			}
		}
	}

	var self = this;
	var stale = [];
	this.tiles.forEach(function (tile, key) {
		if (tile.seen !== frame) stale.push(key);
	});
	for (var s = 0; s < stale.length; s++) {
		var staleKey = stale[s];
		self.removeTile(staleKey, self.tiles.get(staleKey));
	}
};

OverviewMap.prototype.hide = function hide() {
	if (this.active || this.tiles.size) {
		this.active = false;
		this.level = 0;
		this.room = "";
		this.clear();
	}
	this.root.style.display = "none";
};

OverviewMap.prototype.clear = function clear() {
	var self = this;
	var keys = Array.from(this.tiles.keys());
	for (var k = 0; k < keys.length; k++) {
		self.removeTile(keys[k], self.tiles.get(keys[k]));
	}
	this.tiles.clear();
	this.frameId = 0;
};

OverviewMap.prototype.createTile = function createTile(room, layerId, level, x, y) {
	var img = document.createElement("img");
	img.className = "drawtogether-overview-tile";
	img.alt = "";
	img.draggable = false;
	img.decoding = "async";
	img.style.display = "none";
	this.root.appendChild(img);

	var url = this.imageServer +
		"/chunk?room=" + encodeURIComponent(room) +
		"&layer=" + encodeURIComponent(layerId) +
		"&level=" + encodeURIComponent(level) +
		"&x=" + encodeURIComponent(x) +
		"&y=" + encodeURIComponent(y);
	var tile = {
		key: room + "|" + layerId + "|" + level + "|" + x + "|" + y,
		room: room,
		layerId: layerId,
		level: level,
		x: x,
		y: y,
		img: img,
		url: url,
		attempt: 0,
		retryTimer: null,
		loaded: false,
		empty: false,
		seen: 0
	};
	var self = this;
	img.addEventListener("load", function () {
		if (img.naturalWidth === 1 && img.naturalHeight === 1) {
			tile.empty = true;
			tile.loaded = false;
			img.style.display = "none";
			return;
		}
		tile.empty = false;
		tile.loaded = true;
		if (tile.retryTimer) {
			clearTimeout(tile.retryTimer);
			tile.retryTimer = null;
		}
		img.style.display = "block";
	});
	img.addEventListener("error", function () {
		tile.loaded = false;
		img.style.display = "none";
		self.scheduleTileRetry(tile);
	});
	img.src = url;
	return tile;
};

OverviewMap.prototype.scheduleTileRetry = function scheduleTileRetry(tile) {
	if (!tile || tile.loaded || tile.empty || tile.retryTimer || tile.attempt >= 120) return;
	if (!this.active || !this.tiles.has(tile.key)) return;
	var self = this;
	var delay = 1200 + Math.min(tile.attempt * 400, 2400);
	tile.retryTimer = setTimeout(function () {
		tile.retryTimer = null;
		if (!self.active || !self.tiles.has(tile.key) || tile.loaded || tile.empty) return;
		tile.attempt++;
		tile.img.src = tile.url + "&attempt=" + tile.attempt;
	}, delay);
};

OverviewMap.prototype.removeTile = function removeTile(key, tile) {
	if (!tile) return;
	if (tile.retryTimer) {
		clearTimeout(tile.retryTimer);
		tile.retryTimer = null;
	}
	if (tile.img && tile.img.parentNode) tile.img.parentNode.removeChild(tile.img);
	this.tiles.delete(key);
};

OverviewMap.prototype.destroy = function destroy() {
	this.clear();
	if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root);
};

OverviewMap.BASE_CHUNK_SIZE = 1024;
OverviewMap.MAX_LEVEL = 8;
