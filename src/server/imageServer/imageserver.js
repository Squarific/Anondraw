require("../../common/nice_console_log.js");
const environment = require("./environment.js")
const config = require(environment.config);

var https = require("https");
var drawcode = config.service.image.password.draw;

var Canvas = require("canvas");
var TiledCanvas = require("./scripts/TiledCanvas.js");
var SocialCard = require("./scripts/SocialCard.js");
var fs = require('graceful-fs');

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: fs.readFileSync(config.permfolder + '/cert.pem'),
	ca: fs.readFileSync(config.permfolder + '/chain.pem')
};

var room_regex = /^[a-z0-9_]+$/i;
var currentlyDrawing = Object.create(null);

function isValidRoom(room) {
	return typeof room === "string" && room.length > 0 && room_regex.test(room);
}

// 1x1 transparent PNG. Clients recognize this placeholder and mark the chunk
// empty instead of allocating a full-size canvas for empty space.
var EMPTY_CHUNK_BYTES = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAALSURBVBhXY2AAAgAABQABqtXIUQAAAABJRU5ErkJggg==",
	"base64"
);
var EMPTY_CHUNK_ETAG = '"empty-chunk"';

function sendEmptyChunk (req, res) {
	var headers = {
		"Access-Control-Allow-Origin": "*",
		"Content-Type": "image/png",
		"Cache-Control": "no-cache",
		"ETag": EMPTY_CHUNK_ETAG
	};
	if (req && req.headers && req.headers["if-none-match"] === EMPTY_CHUNK_ETAG) {
		res.writeHead(304, headers);
		res.end();
		return;
	}
	res.writeHead(200, headers);
	res.end(EMPTY_CHUNK_BYTES);
}

function ensureDirectory(folder, callback) {
	fs.mkdir(folder, { recursive: true }, function (err) {
		callback(err || null);
	});
}

// Layer 0 keeps the historical tile location so existing rooms stay compatible.
function layerFolder(room, layerId) {
	if (!layerId) return "./images/" + room;
	return "./images/" + room + "/layer_" + layerId;
}

var DEFAULT_LAYER_IDS = [0, 1, 2];
var CHUNK_SIZE = 1024;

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
				img.src = imgBytes;
				callback(img);
			});
		};

		return tiledCanvas;
	}

	var server = https.createServer(options, function (req, res) {
		var url = require("url");
		var parsedUrl = url.parse(req.url, true);

		if (parsedUrl.pathname == "/social-card") {
			try {
				var card = SocialCard.getCardBuffer(parsedUrl.query, Canvas);
				res.writeHead(200, {
					"Access-Control-Allow-Origin": "*",
					"Content-Type": "image/png",
					"Cache-Control": "public, max-age=86400",
					"Content-Length": card.length
				});
				res.end(card);
			} catch (e) {
				console.log("SOCIAL CARD ERROR", e);
				res.writeHead(500, {
					"Access-Control-Allow-Origin": "*",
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

			if (!isValidRoom(room)) {
				sendEmptyChunk(req, res);
				return;
			}

			var chunkFile = layerFolder(room, layer) + "/" + x + "_" + y + ".png";
			fs.stat(chunkFile, function (statErr, stat) {
				if (statErr && statErr.code === "ENOENT") {
					sendEmptyChunk(req, res);
					return;
				}
				if (statErr) {
					console.log("Chunk stat error:", statErr, x, y);
					res.writeHead(502);
					res.end();
					return;
				}
				if (!stat.size) {
					sendEmptyChunk(req, res);
					return;
				}

				var etag = '"' + stat.size.toString(16) + "-" + stat.mtime.getTime().toString(16) + '"';
				var headers = {
					"Access-Control-Allow-Origin": "*",
					"Content-Type": "image/png",
					"Cache-Control": "no-cache",
					"ETag": etag
				};
				if (req.headers && req.headers["if-none-match"] === etag) {
					res.writeHead(304, headers);
					res.end();
					return;
				}

				fs.readFile(chunkFile, function (err, data) {
					if (err) {
						if (err.code === "ENOENT") {
							sendEmptyChunk(req, res);
							return;
						}
						console.log("Chunk error:", err, x, y);
						res.writeHead(502);
						res.end();
						return;
					}

					if (data.length === 0) {
						sendEmptyChunk(req, res);
						return;
					}

					res.writeHead(200, headers);
					res.end(data, "binary");
				});
			});
			return;
		}

		if (parsedUrl.pathname == "/tiles") {
			var room = parsedUrl.query.room;

			res.writeHead(200, {
				"Access-Control-Allow-Origin": "*",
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
			res.writeHead(200, {
				"Access-Control-Allow-Origin": "*",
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
				"Access-Control-Allow-Origin": "*",
				"Content-Type": "application/json"
			});

			var room = parsedUrl.query.room;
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
				"Access-Control-Allow-Origin": "*",
				"Content-Type": "application/json"
			});

			if (drawcode !== parsedUrl.query.drawcode) {
				console.log("Wrong drawcode", drawcode, parsedUrl.query.drawcode);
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
			function finishDrawRequest(payload) {
				if (drawFinished) return;
				drawFinished = true;
				delete currentlyDrawing[room];
				res.end(payload);
			}
			function releaseDrawLock() {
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
						function layerDone() {
							remainingLayers--;
							if (remainingLayers > 0) return;
							finishDrawRequest('{"success": "done"}');
						}

						for (var li = 0; li < layerOrder.length; li++) {
							(function (layerId) {
								var folder = layerFolder(room, layerId);
								ensureDirectory(folder, function (err) {
									if (err) {
										console.log("Error creating layer folder for room", room, "layer", layerId, err);
										layerDone();
										return;
									}

									var tiledCanvas = newTiledCanvas(room, layerId);

									tiledCanvas.drawDrawings(groups[layerId], function () {
										tiledCanvas.save(function (err, bytes, x, y, callback) {
											if (err) {
												console.log("Error saving chunk ", x, y, " of room ", room, "layer", layerId);
												callback();
												return;
											}

											fs.writeFile(folder + "/" + x + "_" + y + ".png", bytes, function (err) {
												if (err) {
													console.log("[DRAW][ERROR] Save image error", err);
													callback();
													return;
												}

												callback();
											});
										}, function () {
											// In case there is a memory leak, this might help
											tiledCanvas.chunks = {};
											layerDone();
										});
									});
								});
							})(layerOrder[li]);
						}
					}

					var moveDrawings = [];
					for (var mi = 0; mi < data.length; mi++) {
						if (data[mi] && (data[mi].type === "move" || data[mi].type === "image")) moveDrawings.push(data[mi]);
					}

					if (moveDrawings.length === 0) {
						startRendering();
						return;
					}

					var pendingMoveImages = moveDrawings.length;
					var moveImagesDone = false;
					function moveImageDone() {
						if (moveImagesDone) return;
						pendingMoveImages--;
						if (pendingMoveImages > 0) return;
						moveImagesDone = true;
						startRendering();
					}

					moveDrawings.forEach(function (drawing) {
						var prefix = "data:image/png;base64,";
						if (typeof drawing.image !== "string" || drawing.image.indexOf(prefix) !== 0) {
							moveImageDone();
							return;
						}
						var imageBytes = Buffer.from(drawing.image.slice(prefix.length), "base64");
						Canvas.loadImage(imageBytes).then(function (image) {
							drawing._image = image;
							moveImageDone();
						}).catch(function (err) {
							console.log("Could not load move drawing image", err);
							moveImageDone();
						});
					});
				});
			});
			return;
		}

		res.end('{"error": "Unknown command"}');
	}.bind(this)).listen(config.service.image.port);
})();
