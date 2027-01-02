require("../../common/nice_console_log.js");
const environment = require("./environment.js")
const config = require(environment.config);

var https = require("https");
var drawcode = config.service.image.password.draw;

var Canvas = require("canvas");
var TiledCanvas = require("./scripts/TiledCanvas.js");
var SocialCard = require("./scripts/SocialCard.js");
var SocialCardLimiter = require("./scripts/SocialCardLimiter.js");
var PngValidation = require("../../common/PngValidation.js");
var RoomValidation = require("../../common/RoomValidation.js");
var CanvasChunkBounds = require("../../common/CanvasChunkBounds.js");
var InternalTls = require("../../common/InternalTls.js");
var fs = require('graceful-fs');

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: InternalTls.readServerCertificate(config, fs),
	ca: fs.readFileSync(config.permfolder + '/chain.pem')
};

var currentlyDrawing = Object.create(null);
var ChunkFile = require("./scripts/ChunkFile.js");
var OverviewTiles = require("./scripts/OverviewTiles.js");
var OverviewBackfillStatus = require("./scripts/OverviewBackfillStatus.js");
var sendEmptyChunk = ChunkFile.sendEmptyChunk;
var overviewTiles = OverviewTiles.create({ Canvas: Canvas });
var overviewBackfillStatusDir = OverviewBackfillStatus.resolveDefaultStatusDir("./images");
if (typeof overviewTiles.warmOccupancy === "function") {
	overviewTiles.warmOccupancy("main", 0);
}
var socialCardLimiters = SocialCardLimiter.createSocialCardLimiters();
var randomDrawingLimiters = SocialCardLimiter.createRandomDrawingLimiters();
var roomMetadataLimiters = SocialCardLimiter.createEndpointLimiters({
	windowMs: 60 * 1000,
	perIpMax: 120,
	globalMax: 1200
});
var overviewBackfillStatusLimiters = SocialCardLimiter.createEndpointLimiters({
	windowMs: 60 * 1000,
	perIpMax: 60,
	globalMax: 240
});
var overviewTileLimiters = SocialCardLimiter.createEndpointLimiters({
	windowMs: 60 * 1000,
	// A single zoomed-out viewport can request 150-200 tiles and crossing
	// several overview levels in one gesture can request 1000+ quickly. Keep
	// abuse protection while allowing normal zoom/pan bursts.
	perIpMax: 6000,
	globalMax: 30000
});
var MAX_IMAGE_DRAWINGS_PER_REQUEST = 100;
var MAX_TOTAL_IMAGE_PIXELS_PER_REQUEST = 20 * 1000 * 1000;
var MAX_MOVE_IMAGE_PIXELS = 500000;

function isValidRoom(room) {
	return RoomValidation.isValidRoomName(room);
}

function ensureDirectory(folder, callback) {
	fs.mkdir(folder, { recursive: true }, function (err) {
		callback(err || null);
	});
}

function splitDrawingsForChunkBudget(drawings) {
	var list = Array.isArray(drawings) ? drawings : [];
	var batches = [];
	var current = [];
	var currentChunks = new Set();
	for (var k = 0; k < list.length; k++) {
		var drawing = list[k];
		var chunks = CanvasChunkBounds.collectDrawingChunks(drawing, CanvasChunkBounds.MAX_CHUNKS_PER_DRAWING);
		if (!chunks) continue;
		var merged = new Set(currentChunks);
		chunks.forEach(function (key) { merged.add(key); });
		if (merged.size > CanvasChunkBounds.MAX_CHUNKS_PER_RENDER_BATCH && current.length) {
			batches.push(current);
			current = [];
			currentChunks = new Set();
			merged = new Set(chunks);
		}
		if (merged.size > CanvasChunkBounds.MAX_CHUNKS_PER_RENDER_BATCH) continue;
		current.push(drawing);
		currentChunks = merged;
	}
	if (current.length) batches.push(current);
	return batches;
}

function sanitizeMoveImageDrawings(data) {
	var filtered = [];
	var imageCount = 0;
	var totalPixels = 0;
	for (var k = 0; k < data.length; k++) {
		var drawing = data[k];
		if (drawing && (drawing.type === "move" || drawing.type === "image")) {
			if (typeof drawing.image !== "string" || drawing.image.indexOf(PngValidation.PNG_DATA_URL_PREFIX) !== 0) continue;
			var imageBuffer = Buffer.from(drawing.image.slice(PngValidation.PNG_DATA_URL_PREFIX.length), "base64");
			var dimensions = PngValidation.validatePngBuffer(imageBuffer, {
				maxDimension: MAX_MOVE_IMAGE_PIXELS,
				maxPixels: MAX_MOVE_IMAGE_PIXELS
			});
			if (!dimensions) continue;
			if (imageCount >= MAX_IMAGE_DRAWINGS_PER_REQUEST ||
				totalPixels + dimensions.width * dimensions.height > MAX_TOTAL_IMAGE_PIXELS_PER_REQUEST) {
				continue;
			}
			imageCount++;
			totalPixels += dimensions.width * dimensions.height;
			drawing._validatedImageBuffer = imageBuffer;
		}
		filtered.push(drawing);
	}
	return filtered;
}

// Layer 0 keeps the historical tile location so existing rooms stay compatible.
function layerFolder(room, layerId) {
	if (!layerId) return "./images/" + room;
	return "./images/" + room + "/layer_" + layerId;
}

var DEFAULT_LAYER_IDS = [0, 1, 2];
var CHUNK_SIZE = 1024;
var MAX_CONCURRENT_LAYER_SAVES = 2;

function getRoomLayerIds(room, callback) {
	fs.readFile(layerFolder(room, 0) + "/layers.json", function (err, data) {
		if (err && err.code === "ENOENT") {
			callback(null, DEFAULT_LAYER_IDS);
			return;
		}
		if (err) {
			callback("Could not load layers.");
			return;
		}

		var parsed;
		try {
			parsed = JSON.parse(data);
		} catch (e) {
			callback("Invalid layers data.");
			return;
		}

		var ids = [];
		var seen = {};
		if (parsed && Array.isArray(parsed.layers)) {
			for (var k = 0; k < parsed.layers.length; k++) {
				var id = parseInt(parsed.layers[k] && parsed.layers[k].id, 10);
				if (isNaN(id) || id < 0 || seen[id]) continue;
				seen[id] = true;
				ids.push(id);
			}
		}
		callback(null, ids.length ? ids : DEFAULT_LAYER_IDS);
	});
}

function getLayerTiles(room, layerId, callback) {
	fs.readdir(layerFolder(room, layerId), function (err, items) {
		if (err && err.code === "ENOENT") {
			callback(null, []);
			return;
		}
		if (err) {
			callback(err);
			return;
		}

		var tiles = [];
		for (var k = 0; k < items.length; k++) {
			var match = /^(-?\d+)_(-?\d+)\.png$/i.exec(items[k]);
			if (!match) continue;
			tiles.push({
				layer: layerId,
				x: parseInt(match[1], 10),
				y: parseInt(match[2], 10)
			});
		}
		callback(null, tiles);
	});
}

function collectRoomTiles(room, layerIds, layerIndex, tiles, callback) {
	if (layerIndex >= layerIds.length) {
		callback(null, tiles);
		return;
	}
	getLayerTiles(room, layerIds[layerIndex], function (err, layerTiles) {
		if (err) {
			callback(err);
			return;
		}
		for (var k = 0; k < layerTiles.length; k++) tiles.push(layerTiles[k]);
		collectRoomTiles(room, layerIds, layerIndex + 1, tiles, callback);
	});
}

function findRandomDrawingPoint(room, tiles, attemptsLeft, callback) {
	if (tiles.length === 0 || attemptsLeft <= 0) {
		callback(null, null);
		return;
	}

	var tileIndex = Math.floor(Math.random() * tiles.length);
	var tile = tiles[tileIndex];
	var file = layerFolder(room, tile.layer) + "/" + tile.x + "_" + tile.y + ".png";

	fs.readFile(file, function (err, bytes) {
		var point = null;
		if (!err && bytes && bytes.length > 0) {
			try {
				var img = new Canvas.Image();
				img.src = bytes;
				if (img.width > 0 && img.height > 0) {
					var canvas = Canvas.createCanvas(img.width, img.height);
					var ctx = canvas.getContext("2d");
					ctx.drawImage(img, 0, 0);
					var pixels = ctx.getImageData(0, 0, img.width, img.height).data;
					var opaqueCount = 0;
					var chosenOffset = -1;
					for (var offset = 3; offset < pixels.length; offset += 4) {
						if (pixels[offset] === 0) continue;
						opaqueCount++;
						if (Math.floor(Math.random() * opaqueCount) === 0) chosenOffset = offset;
					}
					if (chosenOffset !== -1) {
						var pixelIndex = (chosenOffset - 3) / 4;
						point = {
							x: tile.x * CHUNK_SIZE + (pixelIndex % img.width),
							y: tile.y * CHUNK_SIZE + Math.floor(pixelIndex / img.width),
							layer: tile.layer
						};
					}
				}
			} catch (e) {
				console.log("Failed to scan random drawing tile", file, e);
			}
		}

		if (point) {
			callback(null, point);
			return;
		}

		tiles.splice(tileIndex, 1);
		findRandomDrawingPoint(room, tiles, attemptsLeft - 1, callback);
	});
}

(function () {
	function newTiledCanvas(room, layerId) {
		var tiledCanvas = new TiledCanvas();
		var folder = layerFolder(room, parseInt(layerId, 10) || 0);

		tiledCanvas.requestUserChunk = function (x, y, callback) {
			fs.readFile(folder + "/" + x + "_" + y + ".png", function (err, imgBytes) {
				if (err) {
					if (err.code !== "ENOENT") {
						console.log("Image load error:", err, folder, x, y);
					}

					callback(null);
					return;
				}

				if (imgBytes.length == 0) {
					callback(null);
					return;
				}

				var img = new Canvas.Image();
				try {
					img.src = imgBytes;
				} catch (decodeErr) {
					console.log("Corrupt chunk image ignored:", folder, x, y, decodeErr && decodeErr.message ? decodeErr.message : decodeErr);
					callback(null);
					return;
				}
				callback(img);
			});
		};

		return tiledCanvas;
	}

	function applyCors(req, res) {
		var origin = req.headers && req.headers.origin;
		if (typeof origin !== "string" || !origin) return;
		if (!/^https?:\/\/([a-z0-9-]+\.)*anondraw\.com(?::\d+)?$/i.test(origin) &&
			!/^http:\/\/(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)) return;
		res.setHeader("Access-Control-Allow-Origin", origin);
		res.setHeader("Vary", "Origin");
	}

	var server = https.createServer(options, function (req, res) {
		var url = require("url");
		var parsedUrl = url.parse(req.url, true);

		applyCors(req, res);
		res.setHeader("X-Content-Type-Options", "nosniff");
		if (req.method === "OPTIONS") {
			res.statusCode = 204;
			res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
			res.setHeader("Access-Control-Allow-Headers", "Content-Type");
			res.end();
			return;
		}

		if (parsedUrl.pathname == "/status") {
			res.writeHead(200, {
				"Content-Type": "application/json",
				"Cache-Control": "no-store"
			});
			if (req.method !== "GET" || typeof drawcode !== "string" || !drawcode ||
				parsedUrl.query.drawcode !== drawcode) {
				res.end(JSON.stringify({ error: "Wrong drawcode" }));
				return;
			}
			res.end(JSON.stringify({
				chunkCache: ChunkFile.getChunkCacheStats(),
				overviewTiles: overviewTiles.getStats(),
				uptimeMs: Math.round(process.uptime() * 1000)
			}));
			return;
		}

		if (parsedUrl.pathname == "/overview-backfill-status") {
			if (req.method !== "GET" && req.method !== "HEAD") {
				res.writeHead(405, { "Content-Type": "application/json", "Allow": "GET, HEAD" });
				res.end(JSON.stringify({ error: "Method not allowed." }));
				return;
			}
			var backfillStatusRate = overviewBackfillStatusLimiters.check(req, Date.now());
			if (!backfillStatusRate.allowed) {
				res.writeHead(429, {
					"Content-Type": "application/json",
					"Cache-Control": "no-store",
					"Retry-After": String(Math.max(1, Math.ceil(backfillStatusRate.retryAfterMs / 1000)))
				});
				res.end(JSON.stringify({ error: "Too many backfill status requests. Please wait before trying again." }));
				return;
			}
			OverviewBackfillStatus.readStatus(overviewBackfillStatusDir).then(function (status) {
				var body = JSON.stringify(status, null, 2);
				res.writeHead(200, {
					"Content-Type": "application/json; charset=utf-8",
					"Cache-Control": "no-store",
					"Content-Length": Buffer.byteLength(body)
				});
				if (req.method === "HEAD") res.end();
				else res.end(body);
			}).catch(function (err) {
				console.log("OVERVIEW BACKFILL STATUS ERROR", err && err.message ? err.message : err);
				res.writeHead(500, {
					"Content-Type": "application/json",
					"Cache-Control": "no-store"
				});
				res.end(JSON.stringify({ error: "Could not read overview backfill status." }));
			});
			return;
		}

		if (parsedUrl.pathname == "/social-card") {
			if (req.method !== "GET" && req.method !== "HEAD") {
				res.writeHead(405, { "Content-Type": "application/json", "Allow": "GET, HEAD" });
				res.end(JSON.stringify({ error: "Method not allowed." }));
				return;
			}
			var socialCardRate = socialCardLimiters.check(req, Date.now());
			if (!socialCardRate.allowed) {
				res.writeHead(429, {
					"Content-Type": "application/json",
					"Retry-After": String(Math.max(1, Math.ceil(socialCardRate.retryAfterMs / 1000))),
					"Cache-Control": "no-store"
				});
				res.end(JSON.stringify({ error: "Too many social card requests. Please wait before trying again." }));
				return;
			}
			try {
				var card = SocialCard.getCardBuffer(parsedUrl.query, Canvas);
				res.writeHead(200, {
					"Content-Type": "image/png",
					"Cache-Control": "public, max-age=86400",
					"Content-Length": card.length
				});
				if (req.method === "HEAD") res.end();
				else res.end(card);
			} catch (e) {
				console.log("SOCIAL CARD ERROR", e);
				res.writeHead(500, {
					"Content-Type": "text/plain"
				});
				res.end("Could not render social card.");
			}
			return;
		}

		if (parsedUrl.pathname == "/chunk") {
			var x = parseInt(parsedUrl.query.x);
			var y = parseInt(parsedUrl.query.y);
			var room = parsedUrl.query.room;
			var layer = parseInt(parsedUrl.query.layer, 10);
			if (isNaN(layer) || layer < 0) layer = 0;
			var level = parseInt(parsedUrl.query.level, 10);
			if (isNaN(level) || level < 0) level = 0;

			if (!isValidRoom(room) || !isFinite(x) || !isFinite(y)) {
				sendEmptyChunk(req, res);
				return;
			}

			if (level > 0) {
				if (level > overviewTiles.MAX_LEVEL) {
					sendEmptyChunk(req, res);
					return;
				}
				var overviewTileRate = overviewTileLimiters.check(req, Date.now());
				if (!overviewTileRate.allowed) {
					res.writeHead(429, {
						"Content-Type": "application/json",
						"Cache-Control": "no-store",
						"Retry-After": String(Math.max(1, Math.ceil(overviewTileRate.retryAfterMs / 1000)))
					});
					res.end(JSON.stringify({ error: "Too many overview tile requests. Please wait before trying again." }));
					return;
				}
				overviewTiles.requestTile(room, layer, level, x, y, function (err, result) {
					if (err) {
						console.log("Overview tile error:", err && err.message ? err.message : err, room, layer, level, x, y);
						res.writeHead(500, {
							"Content-Type": "application/json",
							"Cache-Control": "no-store"
						});
						res.end(JSON.stringify({ error: "Could not load overview tile." }));
						return;
					}
					if (result && result.state === "ready") {
						ChunkFile.serveChunkFile(fs, req, res, result.path, sendEmptyChunk);
						return;
					}
					if (result && result.state === "empty") {
						sendEmptyChunk(req, res);
						return;
					}
					res.writeHead(503, {
						"Content-Type": "image/png",
						"Cache-Control": "no-store",
						"Retry-After": "2"
					});
					res.end();
				});
				return;
			}

			var chunkFile = layerFolder(room, layer) + "/" + x + "_" + y + ".png";
			ChunkFile.serveChunkFile(fs, req, res, chunkFile, sendEmptyChunk);
			return;
		}

		if (parsedUrl.pathname == "/tiles") {
			var room = parsedUrl.query.room;
			var tilesRate = roomMetadataLimiters.check(req, Date.now());
			if (!tilesRate.allowed) {
				res.writeHead(429, {
					"Content-Type": "application/json",
					"Cache-Control": "no-store",
					"Retry-After": String(Math.max(1, Math.ceil(tilesRate.retryAfterMs / 1000)))
				});
				res.end(JSON.stringify({ error: "Too many room requests. Please wait before trying again." }));
				return;
			}

			res.writeHead(200, {
				"Content-Type": "application/json"
			});

			if (!isValidRoom(room)) {
				res.end(JSON.stringify({ err: "The room should only contain lowercase alphanumeric characters and _" }));
				return;
			}

			fs.readdir("./images/" + room, function (err, items) {
				if (err && err.code == "ENOENT") {
					res.end(JSON.stringify({
						err: null,
						tiles: []
					}));
					return;
				}

				if (err) {
					console.log("Readdir failed on room", room, err);
					res.end(JSON.stringify({ err: "Could not load tiles." }));
					return;
				}

				var tiles = [];
				for (var k = 0; k < items.length; k++) {
					if (!/\.png$/i.test(items[k])) continue;
					tiles.push(items[k].replace(/\.png$/i, ""));
				}

				res.end(JSON.stringify({
					err: null,
					tiles: tiles
				}));
			});

			return;
		}

		if (parsedUrl.pathname == "/randomdrawing") {
			var randomDrawingRate = randomDrawingLimiters.check(req, Date.now());
			if (!randomDrawingRate.allowed) {
				res.writeHead(429, {
					"Content-Type": "application/json",
					"Retry-After": String(Math.max(1, Math.ceil(randomDrawingRate.retryAfterMs / 1000))),
					"Cache-Control": "no-store"
				});
				res.end(JSON.stringify({ error: "Too many random drawing requests. Please wait before trying again." }));
				return;
			}
			res.writeHead(200, {
				"Content-Type": "application/json"
			});

			var room = parsedUrl.query.room;
			if (!isValidRoom(room)) {
				res.end(JSON.stringify({ error: "The room should only contain lowercase alphanumeric characters and _" }));
				return;
			}

			getRoomLayerIds(room, function (err, layerIds) {
				if (err) {
					res.end(JSON.stringify({ error: err }));
					return;
				}

				collectRoomTiles(room, layerIds, 0, [], function (err, tiles) {
					if (err) {
						console.log("Could not list tiles for random drawing", room, err);
						res.end(JSON.stringify({ error: "Could not load drawings." }));
						return;
					}

					if (tiles.length === 0) {
						res.end(JSON.stringify({ error: null, drawing: null }));
						return;
					}

					findRandomDrawingPoint(room, tiles, Math.min(tiles.length, 25), function (err, drawing) {
						if (err) {
							console.log("Could not find random drawing", room, err);
							res.end(JSON.stringify({ error: "Could not load drawings." }));
							return;
						}
						res.end(JSON.stringify({ error: null, drawing: drawing }));
					});
				});
			});
			return;
		}

		if (parsedUrl.pathname == "/layers") {
			res.writeHead(200, {
				"Content-Type": "application/json"
			});

			var room = parsedUrl.query.room;
			if (req.method === "GET") {
				var layersRate = roomMetadataLimiters.check(req, Date.now());
				if (!layersRate.allowed) {
					res.writeHead(429, {
						"Content-Type": "application/json",
						"Cache-Control": "no-store",
						"Retry-After": String(Math.max(1, Math.ceil(layersRate.retryAfterMs / 1000)))
					});
					res.end(JSON.stringify({ error: "Too many room requests. Please wait before trying again." }));
					return;
				}
			}
			if (!isValidRoom(room)) {
				res.end(JSON.stringify({ error: "The room should only contain lowercase alphanumeric characters and _" }));
				return;
			}

			if (req.method === "GET") {
				fs.readFile("./images/" + room + "/layers.json", function (err, data) {
					if (err && err.code === "ENOENT") {
						res.end(JSON.stringify({ error: null, layers: null }));
						return;
					}
					if (err) {
						console.log("Error reading layers for room", room, err);
						res.end(JSON.stringify({ error: "Could not load layers." }));
						return;
					}
					res.end(data);
				});
				return;
			}

			if (drawcode !== parsedUrl.query.drawcode) {
				res.end(JSON.stringify({ error: "Wrong drawcode" }));
				return;
			}

			if (req.method !== "POST") {
				res.end(JSON.stringify({ error: "This command is only supported using GET or POST" }));
				return;
			}

			var body = "";
			req.on("data", function (data) {
				body += data;
				if (body.length > 1e6) {
					req.connection.destroy();
					console.log("[LAYERS] Request too big!");
				}
			});

			req.on("end", function () {
				var data;
				try {
					data = JSON.parse(body);
				} catch (e) {
					res.end(JSON.stringify({ error: "Invalid json!" }));
					return;
				}

				var layers = Array.isArray(data) ? data : (data && data.layers);
				if (!Array.isArray(layers) || layers.length === 0) {
					res.end(JSON.stringify({ error: "No valid layers supplied." }));
					return;
				}

				var cleaned = [];
				var seen = {};
				for (var k = 0; k < layers.length; k++) {
					var layer = layers[k];
					if (!layer || typeof layer !== "object") continue;
					var id = parseInt(layer.id, 10);
					if (isNaN(id) || id < 0 || seen[id]) continue;
					seen[id] = true;
					var name = typeof layer.name === "string" && layer.name.trim() ? layer.name.trim().slice(0, 64) : ("Layer " + (id + 1));
					cleaned.push({ id: id, name: name });
				}
				if (cleaned.length === 0) {
					res.end(JSON.stringify({ error: "No valid layers supplied." }));
					return;
				}

				ensureDirectory("./images/" + room, function (err) {
					if (err) {
						console.log("Error creating room folder for layers", room, err);
						res.end(JSON.stringify({ error: "Faulty directory" }));
						return;
					}

					fs.writeFile("./images/" + room + "/layers.json", JSON.stringify({ layers: cleaned }), function (err) {
						if (err) {
							console.log("Error saving layers for room", room, err);
							res.end(JSON.stringify({ error: "Could not save layers." }));
							return;
						}
						res.end(JSON.stringify({ success: "done", layers: cleaned }));
					});
				});
			});
			return;
		}

		if (parsedUrl.pathname == "/drawings") {
			res.writeHead(200, {
				"Content-Type": "application/json"
			});

			if (drawcode !== parsedUrl.query.drawcode) {
				console.log("Wrong drawcode request from", req.connection && req.connection.remoteAddress);
				res.end('{"error": "Wrong drawcode"}');
				return;
			}

			if (req.method !== 'POST') {
				res.end('{"error": "This command is only supported using POST"}');
				return;
			}

			var room = parsedUrl.query.room;

			if (!isValidRoom(room)) {
				res.end('{"error": "The room should only contain lowercase alphanumeric characters and _"}');
				return;
			}

			if (currentlyDrawing[room]) {
				res.end('{"error": "This room is busy"}');
				return;
			}
			currentlyDrawing[room] = true;

			var drawFinished = false;
			var drawLockTimer = setTimeout(function () {
				if (drawFinished) return;
				console.log("[DRAWING] Save timed out for room", room);
				finishDrawRequest('{"error": "Save timed out"}');
			}, 2 * 60 * 1000);
			if (drawLockTimer.unref) drawLockTimer.unref();
			function clearDrawLockTimer() {
				if (drawLockTimer) {
					clearTimeout(drawLockTimer);
					drawLockTimer = null;
				}
			}
			function finishDrawRequest(payload) {
				if (drawFinished) return;
				drawFinished = true;
				clearDrawLockTimer();
				delete currentlyDrawing[room];
				res.end(payload);
			}
			function releaseDrawLock() {
				clearDrawLockTimer();
				delete currentlyDrawing[room];
			}

			var body = '';
			req.on('data', function (data) {
				if (drawFinished) return;
				body += data;

				// If the body length is bigger than 10MB
				// stop the connection
				if (body.length > 1e7) {
					drawFinished = true;
					releaseDrawLock();
					req.connection.destroy();
					console.log("[DRAWING] Request too big!");
				}
			});

			req.on('aborted', function () {
				drawFinished = true;
				releaseDrawLock();
			});

			req.on('error', function (err) {
				console.log("[DRAWING] Request error", room, err);
				drawFinished = true;
				releaseDrawLock();
				if (!res.writableEnded) res.end('{"error": "Request error"}');
			});

			req.on('end', function () {
				if (drawFinished) return;
				try {
					var data = JSON.parse(body);
				} catch (e) {
					console.log("Error parsing the drawings, is it valid json?", e);
					finishDrawRequest('{"error": "Invalid json!"}');
					return;
				}
				if (Array.isArray(data)) data = sanitizeMoveImageDrawings(data);

				ensureDirectory('./images/' + room, function (err) {
					if (err) {
						console.log("Error creating image folder for room", room, err);
						finishDrawRequest('{"error": "Faulty directory"}');
						return;
					}

					var groups = {};
					var layerOrder = [];
					if (Array.isArray(data)) {
						for (var k = 0; k < data.length; k++) {
							var layerId = parseInt(data[k] && data[k].layer, 10);
							if (isNaN(layerId) || layerId < 0) layerId = 0;
							if (!groups[layerId]) {
								groups[layerId] = [];
								layerOrder.push(layerId);
							}
							groups[layerId].push(data[k]);
						}
					}

					if (layerOrder.length === 0) {
						finishDrawRequest('{"success": "done"}');
						return;
					}

					function startRendering() {
						var remainingLayers = layerOrder.length;
						var nextLayerIndex = 0;
						var activeLayers = 0;

						function layerDone() {
							activeLayers--;
							remainingLayers--;
							if (remainingLayers <= 0) {
								finishDrawRequest('{"success": "done"}');
								return;
							}
							startNextLayer();
						}

						function startNextLayer() {
							while (activeLayers < MAX_CONCURRENT_LAYER_SAVES && nextLayerIndex < layerOrder.length) {
								var layerId = layerOrder[nextLayerIndex++];
								activeLayers++;
								(function (layerId) {
									var folder = layerFolder(room, layerId);
									ensureDirectory(folder, function (err) {
										if (err) {
											console.log("Error creating layer folder for room", room, "layer", layerId, err);
											layerDone();
											return;
										}

										var batches = splitDrawingsForChunkBudget(groups[layerId]);
										if (!batches.length) {
											layerDone();
											return;
										}
										var batchIndex = 0;
										var changedChunks = [];
										function processNextBatch() {
											if (batchIndex >= batches.length) {
												if (changedChunks.length) {
													overviewTiles.invalidateBaseChunks(room, layerId, changedChunks).then(function () {
														layerDone();
													}, function (err) {
														console.log("[OVERVIEW] Could not invalidate base chunks", room, layerId, err && err.message ? err.message : err);
														layerDone();
													});
													return;
												}
												layerDone();
												return;
											}
											var batch = batches[batchIndex++];
											var tiledCanvas = newTiledCanvas(room, layerId);

											tiledCanvas.drawDrawings(batch, function () {
												tiledCanvas.save(function (err, bytes, x, y, callback) {
													if (err) {
														console.log("Error saving chunk ", x, y, " of room ", room, "layer", layerId);
														callback();
														return;
													}

													var chunkPath = folder + "/" + x + "_" + y + ".png";
													var tempChunkPath = chunkPath + ".tmp-" + process.pid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2);
													var chunkX = parseInt(x, 10);
													var chunkY = parseInt(y, 10);
													fs.writeFile(tempChunkPath, bytes, function (err) {
														if (err) {
															fs.unlink(tempChunkPath, function () {});
															console.log("[DRAW][ERROR] Save image error", err);
															callback();
															return;
														}
														fs.rename(tempChunkPath, chunkPath, function (err) {
															if (err) {
																fs.unlink(tempChunkPath, function () {});
																console.log("[DRAW][ERROR] Rename image error", err);
																callback();
																return;
															}
															ChunkFile.invalidateChunk(chunkPath);
															if (isFinite(chunkX) && isFinite(chunkY)) {
																changedChunks.push({ x: chunkX, y: chunkY });
															}
															callback();
														});
													});
												}, function () {
													// In case there is a memory leak, this might help
													tiledCanvas.chunks = {};
													processNextBatch();
												});
											});
										}
										processNextBatch();
									});
								})(layerId);
							}
						}

						startNextLayer();
					}

					var moveDrawings = [];
					for (var mi = 0; mi < data.length; mi++) {
						if (data[mi] && (data[mi].type === "move" || data[mi].type === "image")) moveDrawings.push(data[mi]);
					}

					if (moveDrawings.length === 0) {
						startRendering();
						return;
					}

					var nextMoveImage = 0;
					function loadNextMoveImage() {
						if (nextMoveImage >= moveDrawings.length) {
							startRendering();
							return;
						}
						var drawing = moveDrawings[nextMoveImage++];
						var imageBytes = drawing._validatedImageBuffer;
						delete drawing._validatedImageBuffer;
						if (!imageBytes) {
							loadNextMoveImage();
							return;
						}
						Canvas.loadImage(imageBytes).then(function (image) {
							drawing._image = image;
							loadNextMoveImage();
						}).catch(function (err) {
							console.log("Could not load move drawing image", err);
							loadNextMoveImage();
						});
					}
					loadNextMoveImage();
				});
			});
			return;
		}

		res.end('{"error": "Unknown command"}');
	}.bind(this)).listen(config.service.image.port);
})();
