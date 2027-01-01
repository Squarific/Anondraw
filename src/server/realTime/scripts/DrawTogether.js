var CACHE_LENGTH = 4000; //How many drawingparts are held before being send to permanent
var CanvasChunkBounds = require("../../../common/CanvasChunkBounds.js");
var PARTS_PER_DRAWING = 10;
var CACHE_IGNORE = 200; // How many drawings we ignore in the cache count
var WAIT_BEFORE_SYNC_RETRY = 20000;
var DEFAULT_LAYER_COUNT = 3;
var MAX_LAYERS = 20;
var MAX_PENDING_PARTS_PER_ROOM = 50000;
var MAX_PENDING_BYTES_PER_ROOM = 16 * 1024 * 1024;
var MAX_SEND_BYTES_PER_REQUEST = 6 * 1024 * 1024;
var MAX_PATH_POINTS_PER_STROKE = 4096;

function drawingParts(drawing) {
	if (drawing && Array.isArray(drawing.points) && drawing.points.length > 0) return drawing.points.length;
	return PARTS_PER_DRAWING;
}

function drawingByteSize(drawing) {
	var size = 256;
	if (!drawing || typeof drawing !== "object") return size;
	if (typeof drawing.image === "string") size += drawing.image.length;
	if (typeof drawing.text === "string") size += drawing.text.length;
	if (Array.isArray(drawing.rects)) size += drawing.rects.length * 64;
	if (Array.isArray(drawing.dabs)) size += drawing.dabs.length * 48;
	if (Array.isArray(drawing.points)) size += drawing.points.length * 32;
	if (Array.isArray(drawing.stops)) size += drawing.stops.length * 64;
	return size;
}

function DrawTogether (background) {
	this.drawings = Object.create(null);
	this.paths = Object.create(null);
	this.layers = Object.create(null);
	this.layersLoaded = Object.create(null);
	this.layersLoading = Object.create(null);
	this.nextLayerId = Object.create(null);
	this.background = background;
}

// Expose the room save thresholds for read-only status reporting.
DrawTogether.prototype.CACHE_LENGTH = CACHE_LENGTH;
DrawTogether.prototype.PARTS_PER_DRAWING = PARTS_PER_DRAWING;
DrawTogether.prototype.CACHE_IGNORE = CACHE_IGNORE;
DrawTogether.prototype.WAIT_BEFORE_SYNC_RETRY = WAIT_BEFORE_SYNC_RETRY;
DrawTogether.prototype.MAX_PENDING_PARTS_PER_ROOM = MAX_PENDING_PARTS_PER_ROOM;
DrawTogether.prototype.MAX_PENDING_BYTES_PER_ROOM = MAX_PENDING_BYTES_PER_ROOM;
DrawTogether.prototype.MAX_PATH_POINTS_PER_STROKE = MAX_PATH_POINTS_PER_STROKE;

DrawTogether.prototype.defaultLayers = function defaultLayers () {
	var layers = [];
	for (var k = 0; k < DEFAULT_LAYER_COUNT; k++) {
		layers.push({ id: k, name: "Layer " + (k + 1) });
	}
	return layers;
};

DrawTogether.prototype.getLayers = function getLayers (room) {
	if (!this.layers[room]) {
		this.layers[room] = this.defaultLayers();
		this.nextLayerId[room] = DEFAULT_LAYER_COUNT;
	}
	return this.layers[room];
};

DrawTogether.prototype.setLayers = function setLayers (room, layers) {
	var cleaned = [];
	var seen = {};
	if (Array.isArray(layers)) {
		for (var k = 0; k < layers.length; k++) {
			var layer = layers[k];
			if (!layer || typeof layer !== "object") continue;
			var id = parseInt(layer.id, 10);
			if (isNaN(id) || id < 0 || seen[id]) continue;
			seen[id] = true;
			var name = typeof layer.name === "string" && layer.name.trim() ? layer.name.trim().slice(0, 64) : ("Layer " + (id + 1));
			cleaned.push({ id: id, name: name });
		}
	}

	if (cleaned.length === 0) cleaned = this.defaultLayers();
	this.layers[room] = cleaned;

	var maxId = -1;
	for (var i = 0; i < cleaned.length; i++) {
		if (cleaned[i].id > maxId) maxId = cleaned[i].id;
	}
	this.nextLayerId[room] = Math.max(DEFAULT_LAYER_COUNT, maxId + 1);
	return cleaned;
};

// Load the persisted layer stack for a room once, then cache it in memory.
DrawTogether.prototype.ensureLayers = function ensureLayers (room, callback) {
	if (this.layersLoaded[room]) {
		callback(null, this.getLayers(room));
		return;
	}
	if (this.layersLoading[room]) {
		this.layersLoading[room].push(callback);
		return;
	}

	var self = this;
	this.layersLoading[room] = [callback];

	function finish(err) {
		if (err) console.log("[LAYERS][ERROR] Could not load layers for " + room + ":", err);
		self.layersLoaded[room] = true;
		var callbacks = self.layersLoading[room] || [];
		delete self.layersLoading[room];
		for (var k = 0; k < callbacks.length; k++) {
			callbacks[k](err || null, self.getLayers(room));
		}
	}

	if (!this.background || typeof this.background.getLayers !== "function") {
		self.getLayers(room);
		finish();
		return;
	}

	this.background.getLayers(room, function (err, layers) {
		if (err) {
			self.getLayers(room);
			finish(err);
			return;
		}
		if (layers) self.setLayers(room, layers);
		else self.getLayers(room);
		finish();
	});
};

DrawTogether.prototype.saveLayers = function saveLayers (room, callback) {
	callback = (typeof callback === "function") ? callback : function () {};
	if (!this.background || typeof this.background.sendLayers !== "function") {
		callback();
		return;
	}
	this.background.sendLayers(room, this.getLayers(room), callback);
};

DrawTogether.prototype.getLayer = function getLayer (room, layerId) {
	var layers = this.getLayers(room);
	var id = parseInt(layerId, 10);
	for (var k = 0; k < layers.length; k++) {
		if (layers[k].id === id) return layers[k];
	}
	return null;
};

// Returns the numeric layer id, the bottom layer id when layer is omitted,
// or null when the given layer does not exist.
DrawTogether.prototype.resolveLayerId = function resolveLayerId (room, layerId) {
	var layers = this.getLayers(room);
	if (layerId === undefined || layerId === null || layerId === "") {
		return layers[0].id;
	}
	var id = parseInt(layerId, 10);
	if (isNaN(id)) return null;
	for (var k = 0; k < layers.length; k++) {
		if (layers[k].id === id) return id;
	}
	return null;
};

DrawTogether.prototype.addLayer = function addLayer (room, position) {
	var layers = this.getLayers(room);
	if (layers.length >= MAX_LAYERS) {
		return { error: "Maximum number of layers (" + MAX_LAYERS + ") reached." };
	}

	var id = this.nextLayerId[room] || DEFAULT_LAYER_COUNT;
	// Make sure we never collide with an existing layer id
	while (this.getLayer(room, id)) id++;
	this.nextLayerId[room] = id + 1;

	var layer = { id: id, name: "Layer " + (id + 1) };
	if (position === "bottom") layers.unshift(layer);
	else layers.push(layer);

	return { layer: layer, layers: layers };
};

DrawTogether.prototype.removeLayer = function removeLayer (room, layerId) {
	var layers = this.getLayers(room);
	if (layers.length <= 1) {
		return { error: "You cannot remove the last layer." };
	}

	var id = parseInt(layerId, 10);
	var index = -1;
	for (var k = 0; k < layers.length; k++) {
		if (layers[k].id === id) {
			index = k;
			break;
		}
	}
	if (index === -1) return { error: "That layer does not exist." };

	var removed = layers.splice(index, 1)[0];

	// Discard drawings/paths that were pending on the removed layer
	if (this.drawings[room]) {
		var removedAny = false;
		for (var d = this.drawings[room].length - 1; d >= 0; d--) {
			if (this.drawings[room][d].layer === id) {
				this.drawings[room].splice(d, 1);
				removedAny = true;
			}
		}
		if (removedAny) {
			this.drawings[room].currentBytes = this.countBytes(this.drawings[room], 0);
		}
	}
	if (this.paths[room]) {
		for (var pathId in this.paths[room]) {
			if (this.paths[room][pathId].layer === id) {
				delete this.paths[room][pathId];
			}
		}
	}

	return { layer: removed, layers: layers };
};

DrawTogether.prototype.forceSend = function forceSend (callback){
	var message = "Rooms ";
	for( var room in this.drawings ) {
		if(!this.drawings[room].sending){
			this.drawings[room].ignoreCache = true;
			message += room + " ";
		}

	}
	callback(message + "are set for sync.")
};

DrawTogether.prototype.notifySendWaiters = function notifySendWaiters (pendingDrawings, err) {
	if (!pendingDrawings || !pendingDrawings.sendWaiters || pendingDrawings.sendWaiters.length === 0) return;
	var waiters = pendingDrawings.sendWaiters;
	pendingDrawings.sendWaiters = [];
	for (var k = 0; k < waiters.length; k++) {
		try {
			waiters[k](err || null);
		} catch (e) {
			console.log("[SENDDRAWING][WAITER ERROR]", e);
		}
	}
};

DrawTogether.prototype.addDrawing = function addDrawing (room, drawing, callback) {
	// Put the given drawing in the database for the given room
	if (!drawing || typeof drawing !== "object" ||
		!CanvasChunkBounds.collectDrawingChunks(drawing, CanvasChunkBounds.MAX_CHUNKS_PER_DRAWING)) {
		if (typeof callback === "function") callback(false);
		return;
	}
	this.drawings[room] = this.drawings[room] || [];
	this.drawings[room].currentParts = this.drawings[room].currentParts || 0;
	this.drawings[room].currentBytes = this.drawings[room].currentBytes || 0;
	var incomingParts = drawingParts(drawing);
	var incomingBytes = drawingByteSize(drawing);
	if (this.drawings[room].currentParts + incomingParts > MAX_PENDING_PARTS_PER_ROOM ||
		this.drawings[room].currentBytes + incomingBytes > MAX_PENDING_BYTES_PER_ROOM) {
		if (typeof callback === "function") callback(false);
		return;
	}
	this.drawings[room].push(drawing);

	// If it is a path, add how many points there are, otherwise add the value for drawings
	this.drawings[room].currentParts += incomingParts;
	this.drawings[room].currentBytes += incomingBytes;
	var bytesHigh = this.drawings[room].currentBytes >= MAX_SEND_BYTES_PER_REQUEST;
	
	// If we have enough drawings and they are long enough
	// and if we are not yet sending anything and this is not a gameroom
	// then we will sync the drawings with the background server
	if ( ( this.drawings[room].currentParts > CACHE_LENGTH || this.drawings[room].ignoreCache || bytesHigh ) &&
	    ( this.drawings[room].length > CACHE_IGNORE || this.drawings[room].ignoreCache || bytesHigh ) &&
		( new Date() - (this.drawings[room].last_send_to_img_server || 0) > WAIT_BEFORE_SYNC_RETRY ) &&
	    !this.drawings[room].sending &&
	    room.indexOf("game_") !== 0 &&
	    room.indexOf("private_game_") !== 0) {

		// Make sure we wait till the server responded
		this.drawings[room].sending = true;

		var cacheIgnore = (this.drawings[room].ignoreCache || bytesHigh) ? 0 : CACHE_IGNORE; // ignore cache on forcesync
		var maxSendLength = this.drawings[room].length - cacheIgnore;
		var sendByteTotal = 0;
		var fitLength = 0;
		while (fitLength < maxSendLength) {
			var nextBytes = drawingByteSize(this.drawings[room][fitLength]);
			if (fitLength > 0 && sendByteTotal + nextBytes > MAX_SEND_BYTES_PER_REQUEST) break;
			sendByteTotal += nextBytes;
			fitLength++;
		}
		if (fitLength > 0) maxSendLength = fitLength;
		
		this.drawings[room].sendLength = maxSendLength;

		if (typeof this.onFinalize == "function") this.onFinalize(room, cacheIgnore);
		else console.log("No finalize handler");

		var pendingDrawings = this.drawings[room];
		var sendLength = pendingDrawings.sendLength;
		this.background.sendDrawings(room, pendingDrawings.slice(0, sendLength), function (err) {
			// The room may have been closed/cleared while the save request was in flight.
			if (this.drawings[room] !== pendingDrawings) {
				this.notifySendWaiters(pendingDrawings, err || new Error("Room state changed during save"));
				return;
			}
			pendingDrawings.last_send_to_img_server = new Date();
			if (err) {
				pendingDrawings.sending = false;
				pendingDrawings.ignoreCache = true;
				console.log("[SENDDRAWING][ERROR] ", err);
				this.notifySendWaiters(pendingDrawings, err);
				return;
			}
			
			pendingDrawings.splice(0, sendLength);

			// Reset the amount of parts, we recount instead of
			// subtracting what we send to ensure it never goes out of sync
			pendingDrawings.currentParts = this.countParts(pendingDrawings, cacheIgnore);
			pendingDrawings.currentBytes = this.countBytes(pendingDrawings, 0);
			
			if(pendingDrawings.ignoreCache)
				console.log("Room " + room + " force synced.");
			else
				console.log("Room " + room + " synced.");
			pendingDrawings.sending = false;
			pendingDrawings.ignoreCache = false;
			this.notifySendWaiters(pendingDrawings, null);
			
		}.bind(this));
	}

	if (typeof callback === "function") callback(true);
};

// Force all pending drawings for a room to be persisted. This is used when a
// room becomes idle so its cached state can be released without losing
// unsaved drawings. If a normal save is already in flight, wait for it to
// finish and then flush anything that remains.
DrawTogether.prototype.flushRoom = function flushRoom (room, callback) {
	callback = typeof callback === "function" ? callback : function () {};
	var pendingDrawings = this.drawings ? this.drawings[room] : null;
	if (!pendingDrawings || pendingDrawings.length === 0) {
		callback(null);
		return;
	}

	if (pendingDrawings.sending) {
		pendingDrawings.sendWaiters = pendingDrawings.sendWaiters || [];
		pendingDrawings.sendWaiters.push(function (err) {
			if (err) {
				callback(err);
				return;
			}
			this.flushRoom(room, callback);
		}.bind(this));
		return;
	}

	if (room.indexOf("game_") === 0 || room.indexOf("private_game_") === 0) {
		callback(null);
		return;
	}

	var self = this;
	var sendLength = pendingDrawings.length;
	pendingDrawings.sending = true;
	pendingDrawings.sendLength = sendLength;
	if (typeof this.onFinalize === "function") this.onFinalize(room, 0);
	else console.log("No finalize handler");

	this.background.sendDrawings(room, pendingDrawings.slice(0, sendLength), function (err) {
		if (self.drawings[room] !== pendingDrawings) {
			var roomGone = !self.drawings[room];
			var stateError = err || new Error("Room state changed during save");
			self.notifySendWaiters(pendingDrawings, stateError);
			callback(err || (roomGone ? null : stateError));
			return;
		}
		pendingDrawings.last_send_to_img_server = new Date();
		if (err) {
			pendingDrawings.sending = false;
			pendingDrawings.ignoreCache = true;
			console.log("[SENDDRAWING][FLUSH ERROR] ", room, err);
			self.notifySendWaiters(pendingDrawings, err);
			callback(err);
			return;
		}

		pendingDrawings.splice(0, sendLength);
		pendingDrawings.currentParts = self.countParts(pendingDrawings, 0);
		pendingDrawings.currentBytes = self.countBytes(pendingDrawings, 0);
		console.log("Room " + room + " flushed for idle cleanup.");
		pendingDrawings.sending = false;
		pendingDrawings.ignoreCache = false;
		self.notifySendWaiters(pendingDrawings, null);
		callback(null);
	});
};

DrawTogether.prototype.clearAll = function clearAll () {
	this.drawings = Object.create(null);
	this.paths = Object.create(null);
	this.layers = Object.create(null);
	this.layersLoaded = Object.create(null);
	this.layersLoading = Object.create(null);
	this.nextLayerId = Object.create(null);
};

DrawTogether.prototype.clear = function clear (room) {
	if (!room) {
		console.log("Clear called with no room");
		return false;
	} else {
		delete this.drawings[room];
		delete this.paths[room];
	}
};

DrawTogether.prototype.unloadRoom = function unloadRoom (room) {
	if (!room) return;
	this.clear(room);
	delete this.layers[room];
	delete this.layersLoaded[room];
	delete this.layersLoading[room];
	delete this.nextLayerId[room];
};

DrawTogether.prototype.undoDrawings = function undoDrawings (room, socketid, all) {
	this.removePath(room, socketid);

	if (!this.drawings || !this.drawings[room]) return null;

	var stop = 0;
	if (this.drawings[room].sending) {
		stop = this.drawings[room].sendLength;
	}

	var undone = null;
	var removedAny = false;
	for (var k = this.drawings[room].length - 1; k >= stop; k--) {
		if (this.drawings[room][k].id == socketid || this.drawings[room][k].socketid == socketid) {
			undone = this.drawings[room].splice(k, 1)[0];
			removedAny = true;

			if (!all) break;
		}
	}
	if (removedAny) {
		this.drawings[room].currentBytes = this.countBytes(this.drawings[room], 0);
	}

	return undone;
};

DrawTogether.prototype.redoDrawing = function redoDrawing (room, drawing, callback) {
	if (!drawing || typeof drawing !== "object" ||
		!CanvasChunkBounds.collectDrawingChunks(drawing, CanvasChunkBounds.MAX_CHUNKS_PER_DRAWING)) {
		callback(false);
		return;
	}

	var layerId = this.resolveLayerId(room, drawing.layer);
	if (layerId === null) {
		callback(false);
		return;
	}

	drawing.layer = layerId;
	this.addDrawing(room, drawing, function (accepted) {
		callback(accepted !== false);
	});
};

DrawTogether.prototype.countParts = function countParts (drawingList, cacheIgnore) {
	var size = 0;

	for (var k = 0; k < drawingList.length - cacheIgnore; k++) {
		var points = drawingList[k] && drawingList[k].points;
		size += Array.isArray(points) && points.length > 0 ? points.length : 1;
	}

	return size;
};

DrawTogether.prototype.countBytes = function countBytes (drawingList, cacheIgnore) {
	var size = 0;
	for (var k = 0; k < drawingList.length - (cacheIgnore || 0); k++) {
		size += drawingByteSize(drawingList[k]);
	}
	return size;
};

DrawTogether.prototype.addPath = function addPath (room, id, props) {
	this.paths[room] = this.paths[room] || {};
	this.finalizePath(room, id);
	this.paths[room][id] = props;
};

DrawTogether.prototype.addPathPoint = function addPathPoint (room, id, point) {
	var path = this.paths[room] && this.paths[room][id];
	if (!path) return false;
	path.points = path.points || [];
	if (path.points.length >= MAX_PATH_POINTS_PER_STROKE) return false;
	path.points.push(point);
	return true;
};

DrawTogether.prototype.finalizePath = function finalizePath (room, id, callback) {
	callback = callback || function () {};

	if (!this.paths[room] || !this.paths[room][id]) {
		callback(false);
		return false;
	}

	this.addDrawing(room, this.paths[room][id], callback);
	this.removePath(room, id);
};

DrawTogether.prototype.removePath = function removePath (room, id) {
	this.paths[room] && delete this.paths[room][id];
};

DrawTogether.prototype.sqDistance = function sqDistance (point1, point2) {
	var xDist = point1[0] - point2[0];
	var yDist = point1[1] - point2[1];
	return xDist * xDist + yDist * yDist;
};

DrawTogether.prototype.getDrawings = function getDrawings (room, callback) {
	// Return a list of network transmittable drawings
	callback(null, this.drawings[room] || []);
};

DrawTogether.prototype.getPaths = function getPaths (room, callback) {
	callback(null, this.paths[room] || {});
};

DrawTogether.prototype.fillPixelCount = function fillPixelCount (rects) {
	if (!Array.isArray(rects)) return 0;
	var total = 0;
	for (var k = 0; k < rects.length; k++) {
		var rect = rects[k];
		if (!Array.isArray(rect) || rect.length < 4) continue;
		if (typeof rect[2] !== "number" || typeof rect[3] !== "number") continue;
		if (rect[2] > 0 && rect[3] > 0) total += rect[2] * rect[3];
	}
	return total;
};

DrawTogether.prototype.shapeInkUsage = function shapeInkUsage (drawing) {
	if (!drawing || drawing.type !== "shape" || !Array.isArray(drawing.points) || drawing.points.length < 2) return 0;
	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (var k = 0; k < drawing.points.length; k++) {
		var point = drawing.points[k];
		if (!Array.isArray(point) || point.length < 2 || typeof point[0] !== "number" || typeof point[1] !== "number" ||
		    !isFinite(point[0]) || !isFinite(point[1])) return 0;
		minX = Math.min(minX, point[0]);
		minY = Math.min(minY, point[1]);
		maxX = Math.max(maxX, point[0]);
		maxY = Math.max(maxY, point[1]);
	}
	var width = maxX - minX;
	var height = maxY - minY;
	if (!(width > 0) || !(height > 0)) return 0;
	var perimeter = 0;
	var fillArea = width * height;
	if (drawing.shape === "rectangle") {
		perimeter = 2 * (width + height);
	} else if (drawing.shape === "ellipse") {
		var a = width / 2;
		var b = height / 2;
		perimeter = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
		fillArea = Math.PI * a * b;
	} else if (drawing.shape === "polygon") {
		var areaSum = 0;
		for (var p = 0; p < drawing.points.length; p++) {
			var current = drawing.points[p];
			var next = drawing.points[(p + 1) % drawing.points.length];
			areaSum += current[0] * next[1] - next[0] * current[1];
			perimeter += this.utils.distance(current[0], current[1], next[0], next[1]);
		}
		fillArea = Math.abs(areaSum) / 2;
	} else {
		return 0;
	}
	var mode = drawing.mode === "fill" || drawing.mode === "stroke" || drawing.mode === "both" ? drawing.mode : "both";
	var size = typeof drawing.size === "number" && isFinite(drawing.size) && drawing.size > 0 ? drawing.size : 1;
	var total = 0;
	if (mode === "fill" || mode === "both") total += Math.ceil(fillArea);
	if (mode === "stroke" || mode === "both") total += Math.ceil(size * perimeter / 25);
	return Math.max(1, total);
};

DrawTogether.prototype.inkUsageFromDrawing = function inkUsageFromDrawing (drawing) {
	if (drawing && drawing.type === "fill")
		return drawing.pixelCount || this.fillPixelCount(drawing.rects);

	if (drawing && drawing.type === "shape")
		return this.shapeInkUsage(drawing);

	if (drawing && drawing.type === "gradient") {
		var gradientBounds = drawing.bounds;
		if (gradientBounds && typeof gradientBounds.width === "number" && typeof gradientBounds.height === "number" &&
		    gradientBounds.width > 0 && gradientBounds.height > 0) {
			return Math.ceil(gradientBounds.width * gradientBounds.height / 25);
		}
		return 0;
	}

	if (drawing && drawing.type === "move") {
		if (typeof drawing.width === "number" && typeof drawing.height === "number" && drawing.width > 0 && drawing.height > 0)
			return drawing.width * drawing.height;
		return 0;
	}

	if (drawing && drawing.type === "image") {
		if (typeof drawing.width === "number" && typeof drawing.height === "number" && drawing.width > 0 && drawing.height > 0)
			return drawing.width * drawing.height;
		return 0;
	}

	if (drawing && (drawing.type === "blend" || drawing.type === "spray")) {
		var dabCount = Array.isArray(drawing.dabs) ? drawing.dabs.length : 0;
		return Math.ceil(drawing.size * drawing.size * dabCount / 25);
	}

	if (drawing && drawing.type === "stamp") {
		var stampSize = Math.max(8, drawing.size * 4);
		return Math.ceil(stampSize * stampSize / 25);
	}

	// If its a brush the ink usage is (size * size)
	// If it is a line the ink usage is (size * length)
	var length = drawing.size;

	if (typeof drawing.x1 == "number")
		length = this.utils.distance(drawing.x, drawing.y, drawing.x1, drawing.y1);

	return Math.ceil(drawing.size * length / 25);
};

// Returns the inkusage for a pathpoint
// (point1, point2, size) or (point1, undefined, size)
DrawTogether.prototype.inkUsageFromPath = function inkUsageFromPath (point1, point2, size) {
	var length = size + (point2 ? this.utils.distance(point1[0], point1[1], point2[0], point2[1]) : 0);
	return Math.ceil(size * length / 25);
};

DrawTogether.prototype.utils = {
	distance: function (x1, y1, x2, y2) {
		// Returns the distance between (x1, y1) and (x2, y2)
		var xDis = x1 - x2,
		    yDis = y1 - y2;
		return Math.sqrt(xDis * xDis + yDis * yDis);
	}
};

module.exports = DrawTogether;
