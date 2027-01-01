var RecentDrawings = {
	TTL: 10 * 60 * 1000,
	MAX_PER_PLAYER: 300,
	CLUSTER_GAP: 256,

	getOwnerId: function (drawing, fallbackId) {
		if (fallbackId !== undefined && fallbackId !== null && fallbackId !== "") return String(fallbackId);
		if (!drawing) return null;
		var id = drawing.socketid;
		if (id === undefined || id === null || id === "") id = drawing.id;
		if (id === undefined || id === null || id === "") return null;
		return String(id);
	},

	getDrawingBounds: function (drawing) {
		if (!drawing || typeof drawing !== "object") return null;
		var box = null;
		var k;
		var x, y, x1, y1, size, width, height;

		if (Array.isArray(drawing.points) && drawing.points.length) {
			box = RecentDrawings.expandBoundsForPoints(null, drawing.points, 0, drawing.size);
			if (box) return box;
		}

		var type = drawing.type || (Array.isArray(drawing.points) ? "path" : "");
		if (type === "brush") {
			size = finiteNumber(drawing.size) && drawing.size > 0 ? drawing.size : 1;
			if (finiteNumber(drawing.x) && finiteNumber(drawing.y)) {
				return createBounds(drawing.x - size, drawing.y - size, drawing.x + size, drawing.y + size);
			}
			return null;
		}

		if (type === "block") {
			size = finiteNumber(drawing.size) && drawing.size > 0 ? drawing.size : 1;
			if (finiteNumber(drawing.x) && finiteNumber(drawing.y)) {
				return createBounds(drawing.x, drawing.y, drawing.x + size, drawing.y + size);
			}
			return null;
		}

		if (type === "line") {
			if (finiteNumber(drawing.x) && finiteNumber(drawing.y) &&
			    finiteNumber(drawing.x1) && finiteNumber(drawing.y1)) {
				var linePad = finiteNumber(drawing.size) ? Math.max(1, drawing.size / 2 + 1) : 1;
				return createBounds(
					Math.min(drawing.x, drawing.x1) - linePad,
					Math.min(drawing.y, drawing.y1) - linePad,
					Math.max(drawing.x, drawing.x1) + linePad,
					Math.max(drawing.y, drawing.y1) + linePad
				);
			}
			return null;
		}

		if (type === "text") {
			if (!finiteNumber(drawing.x) || !finiteNumber(drawing.y)) return null;
			size = finiteNumber(drawing.size) && drawing.size > 0 ? drawing.size : 12;
			x = drawing.x;
			y = drawing.y;
			x1 = finiteNumber(drawing.x1) ? drawing.x1 : x + size * Math.max(1, String(drawing.text || "").length * 0.6);
			var rotation = finiteNumber(drawing.rotation) ? drawing.rotation : 0;
			if (rotation) {
				var radius = Math.max(Math.abs(x1 - x), size * 2);
				return createBounds(x - radius, y - radius, x + radius, y + radius);
			}
			return createBounds(Math.min(x, x1) - 1, y - size, Math.max(x, x1) + 1, y + size * 0.4 + 1);
		}

		if (type === "fill" && Array.isArray(drawing.rects)) {
			for (k = 0; k < drawing.rects.length; k++) {
				var rect = drawing.rects[k];
				if (!Array.isArray(rect) || rect.length < 4) continue;
				x = Number(rect[0]);
				y = Number(rect[1]);
				width = Number(rect[2]);
				height = Number(rect[3]);
				if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height) || width <= 0 || height <= 0) continue;
				box = includeBox(box, x, y, x + width, y + height);
			}
			if (box) return box;
		}

		if ((type === "blend" || type === "spray") && Array.isArray(drawing.dabs)) {
			for (k = 0; k < drawing.dabs.length; k++) {
				var dab = drawing.dabs[k];
				if (!Array.isArray(dab) || dab.length < 3) continue;
				x = Number(dab[0]);
				y = Number(dab[1]);
				var dabRadius = Number(dab[2]);
				if (!isFinite(x) || !isFinite(y) || !isFinite(dabRadius) || dabRadius <= 0) continue;
				box = includeBox(box, x - dabRadius, y - dabRadius, x + dabRadius, y + dabRadius);
			}
			if (box) return box;
		}

		if (type === "stamp") {
			if (!finiteNumber(drawing.x) || !finiteNumber(drawing.y)) return null;
			size = finiteNumber(drawing.size) && drawing.size > 0 ? drawing.size : 5;
			var stampRadius = Math.max(8, size * 4) * 0.6;
			return createBounds(drawing.x - stampRadius, drawing.y - stampRadius,
				drawing.x + stampRadius, drawing.y + stampRadius);
		}

		if (type === "move" || type === "image") {
			if (finiteNumber(drawing.x) && finiteNumber(drawing.y) &&
			    finiteNumber(drawing.width) && finiteNumber(drawing.height) &&
			    drawing.width > 0 && drawing.height > 0) {
				box = includeBox(box, drawing.x, drawing.y,
					drawing.x + drawing.width - 1, drawing.y + drawing.height - 1);
			}
			if (box) return box;
		}

		if (finiteNumber(drawing.x) && finiteNumber(drawing.y)) {
			x = drawing.x;
			y = drawing.y;
			if (finiteNumber(drawing.x1) && finiteNumber(drawing.y1)) {
				var pad = finiteNumber(drawing.size) ? Math.max(1, drawing.size / 2 + 1) : 1;
				return createBounds(Math.min(x, drawing.x1) - pad, Math.min(y, drawing.y1) - pad,
					Math.max(x, drawing.x1) + pad, Math.max(y, drawing.y1) + pad);
			}
			if (finiteNumber(drawing.width) && finiteNumber(drawing.height) &&
			    drawing.width > 0 && drawing.height > 0) {
				return createBounds(x, y, x + drawing.width - 1, y + drawing.height - 1);
			}
			if (finiteNumber(drawing.size) && drawing.size > 0) {
				return createBounds(x, y, x + drawing.size, y + drawing.size);
			}
			return createBounds(x - 1, y - 1, x + 1, y + 1);
		}

		return null;
	},

	expandBoundsForPoints: function (bounds, points, startIndex, pathSize) {
		if (!Array.isArray(points)) return bounds;
		var pad = finiteNumber(pathSize) ? Math.max(1, pathSize / 2 + 1) : 1;
		for (var k = startIndex || 0; k < points.length; k++) {
			var point = points[k];
			if (!Array.isArray(point) || !finiteNumber(point[0]) || !finiteNumber(point[1])) continue;
			bounds = includeBox(bounds, point[0] - pad, point[1] - pad, point[0] + pad, point[1] + pad);
		}
		return bounds;
	},

	mergeBounds: function (a, b) {
		return includeBox(cloneBounds(a), b.minX, b.minY, b.maxX, b.maxY);
	},

	boundsTouch: function (a, b, gap) {
		if (!a || !b) return false;
		gap = finiteNumber(gap) ? Math.max(0, gap) : 0;
		return a.minX <= b.maxX + gap && a.maxX >= b.minX - gap &&
			a.minY <= b.maxY + gap && a.maxY >= b.minY - gap;
	},

	getBoundsCenter: function (bounds) {
		if (!bounds) return null;
		return [
			(bounds.minX + bounds.maxX) / 2,
			(bounds.minY + bounds.maxY) / 2
		];
	},

	clusterEntries: function (entries, gap) {
		if (!Array.isArray(entries)) return [];
		gap = finiteNumber(gap) ? Math.max(0, gap) : RecentDrawings.CLUSTER_GAP;
		var clusters = [];
		var k;
		for (k = 0; k < entries.length; k++) {
			var entry = entries[k];
			if (!entry || !entry.bounds) continue;
			var merged = {
				bounds: cloneBounds(entry.bounds),
				entries: [entry],
				lastTime: finiteNumber(entry.time) ? entry.time : 0,
				firstTime: finiteNumber(entry.time) ? entry.time : 0
			};
			for (var c = clusters.length - 1; c >= 0; c--) {
				if (!RecentDrawings.boundsTouch(merged.bounds, clusters[c].bounds, gap)) continue;
				merged.bounds = includeBox(cloneBounds(merged.bounds),
					clusters[c].bounds.minX, clusters[c].bounds.minY,
					clusters[c].bounds.maxX, clusters[c].bounds.maxY);
				merged.entries = clusters[c].entries.concat(merged.entries);
				merged.lastTime = Math.max(merged.lastTime, clusters[c].lastTime);
				merged.firstTime = Math.min(merged.firstTime, clusters[c].firstTime);
				clusters.splice(c, 1);
			}
			clusters.push(merged);
		}

		for (k = 0; k < clusters.length; k++) {
			clusters[k].entries.sort(function (a, b) {
				var aSeq = finiteNumber(a.sequence) ? a.sequence : entries.indexOf(a);
				var bSeq = finiteNumber(b.sequence) ? b.sequence : entries.indexOf(b);
				return aSeq - bSeq;
			});
			clusters[k].count = clusters[k].entries.length;
			clusters[k].center = RecentDrawings.getBoundsCenter(clusters[k].bounds);
		}
		clusters.sort(function (a, b) {
			if (b.lastTime !== a.lastTime) return b.lastTime - a.lastTime;
			return a.firstTime - b.firstTime;
		});
		return clusters;
	},

	renderDrawing: function (context, paint, drawing, view) {
		if (!context || !paint || !drawing || !view) return false;
		if (drawing.erase) return false;
		var type = drawing.type || (Array.isArray(drawing.points) ? "path" : "");
		if (type === "path" && typeof paint.drawPath === "function") {
			var pathPaint = Object.create(paint);
			Object.defineProperty(pathPaint, "public", {
				configurable: true,
				value: {
					leftTopX: view.left,
					leftTopY: view.top,
					zoom: view.zoom
				}
			});
			paint.drawPath.call(pathPaint, drawing, context, null);
			return true;
		}
		var fn = paint.drawFunctions && paint.drawFunctions[type];
		if (typeof fn !== "function") return false;
		context.save();
		context.translate(-view.left * view.zoom, -view.top * view.zoom);
		context.scale(view.zoom, view.zoom);
		fn.call(paint, context, drawing, null);
		context.restore();
		return true;
	},

	renderPreview: function (canvas, paint, entries, bounds) {
		if (!canvas || !paint || typeof canvas.getContext !== "function") return;
		var context = canvas.getContext("2d");
		if (!context) return;
		var width = Number(canvas.width) || 128;
		var height = Number(canvas.height) || 128;
		if (typeof context.clearRect === "function") context.clearRect(0, 0, width, height);
		if (!Array.isArray(entries) || !entries.length) return;

		if (!bounds) {
			for (var b = 0; b < entries.length; b++) {
				var drawingBounds = entries[b] && entries[b].bounds;
				if (!drawingBounds) continue;
				bounds = bounds ? RecentDrawings.mergeBounds(bounds, drawingBounds) : cloneBounds(drawingBounds);
			}
		}
		if (!bounds) return;

		var bw = Math.max(1, bounds.maxX - bounds.minX + 1);
		var bh = Math.max(1, bounds.maxY - bounds.minY + 1);
		var padding = 10;
		var zoom = Math.min((width - padding * 2) / bw, (height - padding * 2) / bh);
		if (!isFinite(zoom) || zoom <= 0) zoom = 1;
		var center = RecentDrawings.getBoundsCenter(bounds);
		var view = {
			left: center[0] - (width / 2) / zoom,
			top: center[1] - (height / 2) / zoom,
			zoom: zoom
		};

		var rerenderRequested = false;
		function requestRerender() {
			if (rerenderRequested) return;
			rerenderRequested = true;
			var run = function () {
				RecentDrawings.renderPreview(canvas, paint, entries, bounds);
			};
			if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
			else setTimeout(run, 0);
		}

		for (var k = 0; k < entries.length; k++) {
			var entry = entries[k];
			var drawing = entry && entry.drawing ? entry.drawing : entry;
			if (!drawing || drawing.erase) continue;
			if ((drawing.type === "move" || drawing.type === "image") &&
			    drawing.image && typeof paint.getPatchImage === "function") {
				var loadedImage = paint.getPatchImage(drawing.image);
				if (!loadedImage) paint.getPatchImage(drawing.image, requestRerender);
			}
			RecentDrawings.renderDrawing(context, paint, drawing, view);
		}
	}
};

function finiteNumber(value) {
	return typeof value === "number" && isFinite(value);
}

function cloneBounds(bounds) {
	if (!bounds) return null;
	return { minX: bounds.minX, minY: bounds.minY, maxX: bounds.maxX, maxY: bounds.maxY };
}

function createBounds(minX, minY, maxX, maxY) {
	if (!finiteNumber(minX) || !finiteNumber(minY) || !finiteNumber(maxX) || !finiteNumber(maxY)) return null;
	if (minX > maxX) {
		var tmpX = minX;
		minX = maxX;
		maxX = tmpX;
	}
	if (minY > maxY) {
		var tmpY = minY;
		minY = maxY;
		maxY = tmpY;
	}
	return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
}

function includeBox(bounds, minX, minY, maxX, maxY) {
	if (!finiteNumber(minX) || !finiteNumber(minY) || !finiteNumber(maxX) || !finiteNumber(maxY)) return bounds;
	if (!bounds) return createBounds(minX, minY, maxX, maxY);
	if (minX < bounds.minX) bounds.minX = minX;
	if (minY < bounds.minY) bounds.minY = minY;
	if (maxX > bounds.maxX) bounds.maxX = maxX;
	if (maxY > bounds.maxY) bounds.maxY = maxY;
	return bounds;
}

function RecentDrawingsStore(options) {
	options = options || {};
	this.ttl = finiteNumber(options.ttl) ? options.ttl : RecentDrawings.TTL;
	this.maxPerPlayer = finiteNumber(options.maxPerPlayer) ? options.maxPerPlayer : RecentDrawings.MAX_PER_PLAYER;
	this.players = {};
	this.sequence = 0;
}

RecentDrawingsStore.prototype.record = function (socketId, drawing, time) {
	if (socketId === undefined || socketId === null || socketId === "") return null;
	if (!drawing || drawing.erase) return null;
	time = finiteNumber(time) ? time : Date.now();
	var key = String(socketId);
	var entries = this.players[key];
	if (!entries) entries = this.players[key] = [];

	var entry = null;
	for (var k = entries.length - 1; k >= 0; k--) {
		if (entries[k].drawing === drawing) {
			entry = entries[k];
			break;
		}
	}

	if (entry) {
		entry.time = Math.max(entry.time, time);
		if (Array.isArray(drawing.points)) {
			var previousPointCount = entry.pointCount || 0;
			if (drawing.points.length < previousPointCount) {
				entry.bounds = RecentDrawings.getDrawingBounds(drawing) || entry.bounds;
			} else if (drawing.points.length > previousPointCount) {
				entry.bounds = RecentDrawings.expandBoundsForPoints(entry.bounds, drawing.points, previousPointCount, drawing.size) || entry.bounds;
			}
			entry.pointCount = drawing.points.length;
		} else {
			var newBounds = RecentDrawings.getDrawingBounds(drawing);
			if (newBounds) entry.bounds = newBounds;
		}
		return entry;
	}

	var bounds = RecentDrawings.getDrawingBounds(drawing);
	if (!bounds) return null;
	entry = {
		drawing: drawing,
		bounds: bounds,
		time: time,
		sequence: ++this.sequence,
		pointCount: Array.isArray(drawing.points) ? drawing.points.length : 0
	};
	entries.push(entry);
	if (entries.length > this.maxPerPlayer) {
		entries.splice(0, entries.length - this.maxPerPlayer);
	}
	return entry;
};

RecentDrawingsStore.prototype.getEntries = function (socketId, now) {
	if (socketId === undefined || socketId === null || socketId === "") return [];
	var key = String(socketId);
	var entries = this.players[key];
	if (!entries) return [];
	now = finiteNumber(now) ? now : Date.now();
	var valid = [];
	for (var k = 0; k < entries.length; k++) {
		if (entries[k] && entries[k].drawing && now - entries[k].time <= this.ttl) valid.push(entries[k]);
	}
	if (valid.length !== entries.length) {
		if (valid.length) this.players[key] = valid;
		else delete this.players[key];
	}
	return valid;
};

RecentDrawingsStore.prototype.has = function (socketId, now) {
	if (socketId === undefined || socketId === null || socketId === "") return false;
	var entries = this.players[String(socketId)];
	if (!entries) return false;
	now = finiteNumber(now) ? now : Date.now();
	for (var k = 0; k < entries.length; k++) {
		var entry = entries[k];
		if (entry && entry.drawing && now - entry.time <= this.ttl) return true;
	}
	if (entries.length) delete this.players[String(socketId)];
	return false;
};

RecentDrawingsStore.prototype.removeUndo = function (socketId, all) {
	var key = String(socketId);
	var entries = this.players[key];
	if (!entries) return false;
	if (all) {
		delete this.players[key];
		return true;
	}
	if (entries.length) {
		entries.pop();
		if (!entries.length) delete this.players[key];
		return true;
	}
	return false;
};

RecentDrawingsStore.prototype.removePlayer = function (socketId) {
	var key = String(socketId);
	if (!this.players[key]) return false;
	delete this.players[key];
	return true;
};

RecentDrawingsStore.prototype.prune = function (now) {
	now = finiteNumber(now) ? now : Date.now();
	var changed = false;
	for (var key in this.players) {
		if (!Object.prototype.hasOwnProperty.call(this.players, key)) continue;
		var entries = this.players[key];
		var valid = [];
		for (var k = 0; k < entries.length; k++) {
			if (entries[k] && entries[k].drawing && now - entries[k].time <= this.ttl) valid.push(entries[k]);
		}
		if (valid.length !== entries.length) changed = true;
		if (valid.length) this.players[key] = valid;
		else delete this.players[key];
	}
	return changed;
};

RecentDrawingsStore.prototype.clear = function () {
	this.players = {};
};
