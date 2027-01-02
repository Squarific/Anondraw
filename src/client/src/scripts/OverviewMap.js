"use strict";

// Renders server-generated low-resolution overview tiles while the canvas is
// zoomed out. Tiles are plain <img> elements positioned over the paint
// container instead of full-resolution TiledCanvas chunk canvases.

var OVERVIEW_TILE_PIXELS = 256;
var MAX_CACHED_TILES = 256;
var REBASE_DISTANCE_TILES = 64;
var HIDE_CLEAR_DELAY_MS = 30000;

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
	this.hideClearTimer = null;
	this.originTileX = null;
	this.originTileY = null;
	this.lastTransform = "";

	this.fallbackActive = false;
	this.fallbackLevel = 0;
	this.fallbackOriginX = null;
	this.fallbackOriginY = null;
	this.fallbackWorldSize = 0;

	this.root = document.createElement("div");
	this.root.className = "drawtogether-overview-map";
	this.root.setAttribute("aria-hidden", "true");
	this.root.style.display = "none";

	this.fallbackLayer = document.createElement("div");
	this.fallbackLayer.className = "drawtogether-overview-map-layer drawtogether-overview-map-fallback";
	this.fallbackLayer.style.display = "none";
	this.root.appendChild(this.fallbackLayer);

	this.layer = document.createElement("div");
	this.layer.className = "drawtogether-overview-map-layer";
	this.root.appendChild(this.layer);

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

OverviewMap.prototype.allActiveTilesResolved = function allActiveTilesResolved(level) {
	var self = this;
	var resolved = true;
	this.tiles.forEach(function (tile) {
		if (!resolved) return;
		if (!tile.active || tile.level !== level) return;
		if (!tile.loaded && !tile.empty && !tile.failedPermanent) resolved = false;
	});
	return resolved;
};

OverviewMap.prototype.clearFallback = function clearFallback() {
	if (!this.fallbackLayer) return;
	var fallback = this.fallbackLayer;
	this.tiles.forEach(function (tile) {
		if (tile.img && tile.img.parentNode === fallback) fallback.removeChild(tile.img);
	});
	this.fallbackLayer.style.transform = "";
	this.fallbackLayer.style.display = "none";
	this.fallbackActive = false;
	this.fallbackLevel = 0;
	this.fallbackOriginX = null;
	this.fallbackOriginY = null;
	this.fallbackWorldSize = 0;
	if (this.layer) this.layer.classList.remove("is-behind-fallback");
};

OverviewMap.prototype.beginLevelTransition = function beginLevelTransition(previousLevel) {
	var hasActiveTiles = false;
	this.tiles.forEach(function (tile) {
		if (tile.active && tile.level === previousLevel) hasActiveTiles = true;
	});
	if (!hasActiveTiles) {
		this.clearFallback();
		return;
	}
	// If an existing fallback still has loaded content and the intermediate
	// level has not finished loading, keep the existing fallback instead of
	// replacing it with partially loaded intermediate tiles.
	if (this.fallbackActive && !this.allActiveTilesResolved(previousLevel)) {
		return;
	}
	this.clearFallback();
	var oldActive = this.layer;
	var newActive = this.fallbackLayer;
	newActive.style.transform = "";
	newActive.style.display = "block";
	newActive.classList.remove("drawtogether-overview-map-fallback");
	oldActive.classList.add("drawtogether-overview-map-fallback");
	oldActive.style.display = "block";
	this.fallbackLayer = oldActive;
	this.layer = newActive;
	this.fallbackActive = true;
	this.fallbackLevel = previousLevel;
	this.fallbackOriginX = this.originTileX;
	this.fallbackOriginY = this.originTileY;
	this.fallbackWorldSize = OverviewMap.BASE_CHUNK_SIZE * Math.pow(2, previousLevel);
	this.layer.classList.add("is-behind-fallback");
};

OverviewMap.prototype.maybeClearFallback = function maybeClearFallback() {
	if (!this.fallbackActive) return;
	if (!this.allActiveTilesResolved(this.level)) return;
	this.clearFallback();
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
	if (this.hideClearTimer) {
		clearTimeout(this.hideClearTimer);
		this.hideClearTimer = null;
	}

	if (room !== this.room) {
		this.clear();
		this.room = room;
		this.level = level;
	} else if (level !== this.level) {
		// Keep loaded tiles from the previous level visible while the new
		// level's tiles load.
		this.beginLevelTransition(this.level);
		this.level = level;
		this.originTileX = null;
		this.originTileY = null;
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

	var viewTileX = Math.floor(view.leftTopX / tileWorldSize);
	var viewTileY = Math.floor(view.leftTopY / tileWorldSize);
	if (this.originTileX === null || this.originTileY === null ||
		Math.abs(viewTileX - this.originTileX) > REBASE_DISTANCE_TILES ||
		Math.abs(viewTileY - this.originTileY) > REBASE_DISTANCE_TILES) {
		this.originTileX = viewTileX;
		this.originTileY = viewTileY;
	}

	var self = this;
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
				tile.active = true;
				var zIndex = li + 1;
				if (tile.zIndex !== zIndex) {
					tile.img.style.zIndex = String(zIndex);
					tile.zIndex = zIndex;
				}
				if (tile.img.parentNode !== this.layer) {
					this.layer.appendChild(tile.img);
				}
				if (tile.localOriginX !== this.originTileX || tile.localOriginY !== this.originTileY) {
					tile.img.style.left = ((tx - this.originTileX) * OVERVIEW_TILE_PIXELS) + "px";
					tile.img.style.top = ((ty - this.originTileY) * OVERVIEW_TILE_PIXELS) + "px";
					tile.localOriginX = this.originTileX;
					tile.localOriginY = this.originTileY;
				}
				if (tile.failed && !tile.loaded && !tile.empty && !tile.retryTimer) {
					this.scheduleTileRetry(tile);
				}
			}
		}
	}

	var stale = [];
	this.tiles.forEach(function (tile, key) {
		if (tile.seen !== frame) {
			tile.active = false;
			if (tile.retryTimer) {
				clearTimeout(tile.retryTimer);
				tile.retryTimer = null;
			}
			if (self.fallbackActive && tile.img.parentNode === self.fallbackLayer) {
				// Keep loaded previous-level tiles on screen as a fallback
				// while the new level finishes loading.
				return;
			}
			if (tile.img.parentNode) tile.img.parentNode.removeChild(tile.img);
			stale.push(key);
		}
	});
	if (this.tiles.size > MAX_CACHED_TILES && stale.length) {
		stale.sort(function (a, b) {
			return self.tiles.get(a).seen - self.tiles.get(b).seen;
		});
		var removeCount = this.tiles.size - MAX_CACHED_TILES;
		for (var s = 0; s < stale.length && removeCount > 0; s++) {
			self.removeTile(stale[s], self.tiles.get(stale[s]));
			removeCount--;
		}
	}

	// Move the whole tile layer with one transform instead of rewriting every
	// tile's left/top/width/height on each pan or zoom frame.
	var screenOffsetX = (this.originTileX * tileWorldSize - view.leftTopX) * view.zoom;
	var screenOffsetY = (this.originTileY * tileWorldSize - view.leftTopY) * view.zoom;
	var scale = tileScreenSize / OVERVIEW_TILE_PIXELS;
	var transform = "translate(" + screenOffsetX + "px, " + screenOffsetY + "px) scale(" + scale + ")";
	if (this.lastTransform !== transform) {
		this.layer.style.transform = transform;
		this.lastTransform = transform;
	}

	if (this.fallbackActive && this.fallbackWorldSize > 0) {
		var fallbackScreenSize = this.fallbackWorldSize * view.zoom;
		var fallbackScale = fallbackScreenSize / OVERVIEW_TILE_PIXELS;
		var fallbackOffsetX = (this.fallbackOriginX * this.fallbackWorldSize - view.leftTopX) * view.zoom;
		var fallbackOffsetY = (this.fallbackOriginY * this.fallbackWorldSize - view.leftTopY) * view.zoom;
		this.fallbackLayer.style.transform = "translate(" + fallbackOffsetX + "px, " + fallbackOffsetY + "px) scale(" + fallbackScale + ")";
		this.maybeClearFallback();
	}
};

OverviewMap.prototype.hide = function hide() {
	this.active = false;
	this.root.style.display = "none";
	if (!this.hideClearTimer && this.tiles.size) {
		var self = this;
		this.hideClearTimer = setTimeout(function () {
			self.hideClearTimer = null;
			if (!self.active) self.clear();
		}, HIDE_CLEAR_DELAY_MS);
	}
};

OverviewMap.prototype.clear = function clear() {
	var self = this;
	if (this.hideClearTimer) {
		clearTimeout(this.hideClearTimer);
		this.hideClearTimer = null;
	}
	var keys = Array.from(this.tiles.keys());
	for (var k = 0; k < keys.length; k++) {
		self.removeTile(keys[k], self.tiles.get(keys[k]));
	}
	this.tiles.clear();
	this.frameId = 0;
	this.originTileX = null;
	this.originTileY = null;
	this.lastTransform = "";
	this.fallbackActive = false;
	this.fallbackLevel = 0;
	this.fallbackOriginX = null;
	this.fallbackOriginY = null;
	this.fallbackWorldSize = 0;
	this.layer.classList.remove("is-behind-fallback");
	this.layer.style.transform = "";
	this.layer.style.display = "block";
	this.fallbackLayer.style.transform = "";
	this.fallbackLayer.style.display = "none";
};

OverviewMap.prototype.createTile = function createTile(room, layerId, level, x, y) {
	var img = document.createElement("img");
	img.className = "drawtogether-overview-tile is-loading";
	img.alt = "";
	img.draggable = false;
	img.decoding = "async";
	img.style.display = "block";
	this.layer.appendChild(img);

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
		failed: false,
		failedPermanent: false,
		active: false,
		seen: 0,
		zIndex: 0,
		localOriginX: null,
		localOriginY: null
	};
	var self = this;
	img.addEventListener("load", function () {
		if (img.naturalWidth === 1 && img.naturalHeight === 1) {
			tile.empty = true;
			tile.loaded = false;
			tile.failed = false;
			img.classList.remove("is-loading");
			img.style.display = "none";
			self.maybeClearFallback();
			return;
		}
		tile.empty = false;
		tile.loaded = true;
		tile.failed = false;
		tile.failedPermanent = false;
		if (tile.retryTimer) {
			clearTimeout(tile.retryTimer);
			tile.retryTimer = null;
		}
		img.classList.remove("is-loading");
		img.style.display = "block";
		self.maybeClearFallback();
	});
	img.addEventListener("error", function () {
		tile.loaded = false;
		tile.failed = true;
		if (!tile.empty) {
			img.classList.add("is-loading");
			img.style.display = "block";
		}
		self.scheduleTileRetry(tile);
	});
	img.src = url;
	return tile;
};

OverviewMap.prototype.scheduleTileRetry = function scheduleTileRetry(tile) {
	if (!tile || tile.loaded || tile.empty || tile.retryTimer || tile.failedPermanent) return;
	if (tile.attempt >= 120) {
		tile.failedPermanent = true;
		this.maybeClearFallback();
		return;
	}
	if (!tile.active) return;
	var self = this;
	var delay = 1200 + Math.min(tile.attempt * 400, 2400);
	tile.retryTimer = setTimeout(function () {
		tile.retryTimer = null;
		if (!tile.active || tile.loaded || tile.empty) return;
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
OverviewMap.OVERVIEW_TILE_PIXELS = OVERVIEW_TILE_PIXELS;
OverviewMap.MAX_CACHE_TILES = MAX_CACHED_TILES;
OverviewMap.REBASE_DISTANCE_TILES = REBASE_DISTANCE_TILES;
OverviewMap.HIDE_CLEAR_DELAY_MS = HIDE_CLEAR_DELAY_MS;
OverviewMap.MAX_LEVEL = 11;
