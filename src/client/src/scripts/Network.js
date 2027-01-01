function Network (mainServer, account) {
	this.mainServer = mainServer;
	this.account = account;
	this.socket;

	this.callbacks = {};
}

function createNetworkLoadError (message, code, retryAfterMs, status) {
	return {
		message: message,
		code: code || "",
		retryAfterMs: retryAfterMs > 0 ? retryAfterMs : 0,
		status: status || 0
	};
}

function parseRetryAfterMs (req, data) {
	if (data && typeof data.retryAfterMs === "number" && isFinite(data.retryAfterMs) && data.retryAfterMs > 0) {
		return Math.ceil(data.retryAfterMs);
	}
	if (req && typeof req.getResponseHeader === "function") {
		var header = req.getResponseHeader("Retry-After");
		if (header) {
			var seconds = Number(header);
			if (isFinite(seconds) && seconds > 0) return Math.ceil(seconds * 1000);
			var timestamp = Date.parse(header);
			if (!isNaN(timestamp)) return Math.max(0, timestamp - Date.now());
		}
	}
	return 0;
}

function parseJsonBody (req) {
	try {
		var data = JSON.parse(req.responseText);
		if (!data || typeof data !== "object") return null;
		return data;
	} catch (e) {
		return null;
	}
}

// LoadRoom
// Params:

// room: string
// Name of the room you want to join

// specific: bool
// Kept for compatibility; the server ignores client capacity flags and
// decides limits on its own.

// override: bool
// Deprecated and ignored; clients can no longer opt out of server capacity.

// callback: function (err, drawings)
// Function that gets an error object/string and drawings: [drawingObject, ...]

Network.prototype.loadRoom = function loadRoom (room, specific, override, callback) {
	this.getServerFromRoom(room, specific, override, function (err, server) {
		if (err) {
			callback(err);
			return;
		}

		// Change to the server
		this.changeServer(server, function (err) {
			if (err) {
				callback(err);
				return
			}

			// Change our room
			this.socket.emit("changeroom", room, callback);
		}.bind(this));
	}.bind(this));
};

// Join game
// Join a random public game
// callback: function (err, room, drawings)
Network.prototype.joinGame = function joinGame (override, callback) {
	this._joinGame(override, function (err, data) {
		//data = {server: "", room: ""}
		if (err) {
			callback(err);
			return;
		}

		console.log("We got gameroom " + data.room + " on server: " + data.server);

		this.changeServer(data.server, function (err) {
			if (err) {
				callback(err);
				return;
			}

			// Change our room
			this.socket.emit("changeroom", data.room, function (err, drawings) {
				callback(err, data.room, drawings);
			});
		}.bind(this));
	}.bind(this));
};

Network.prototype._joinGame = function _joinGame (override, callback) {
	var req = new XMLHttpRequest();

	req.addEventListener("readystatechange", function (event) {
		if (req.readyState != 4) return;
		var data = parseJsonBody(req);
		var retryAfterMs = parseRetryAfterMs(req, data);

		if (req.status == 200) {
			if (!data) {
				callback(createNetworkLoadError("Invalid server response while creating gameroom.", "invalid_response", retryAfterMs, req.status));
				return;
			}
			if (data.error) {
				callback(createNetworkLoadError(data.error, data.code || "", retryAfterMs, req.status));
				return;
			}
			if (typeof data.room !== "string" || !data.room || typeof data.server !== "string" || !data.server) {
				callback(createNetworkLoadError("Invalid server response while creating gameroom.", "invalid_response", retryAfterMs, req.status));
				return;
			}
			callback(null, data);
			return;
		}

		var code = req.status === 429 ? "rate_limited" : (req.status === 0 || req.status >= 500 ? "server_unavailable" : "http_error");
		var message = "Error creating gameroom. Are you connected to the internet? Status code: " + req.status;
		if (data && data.error) message += " Server response: " + data.error;
		callback(createNetworkLoadError(message, data && data.code ? data.code : code, retryAfterMs, req.status));
	});

	req.open("GET", this.mainServer + "/getgameroom");
	req.send();
};

Network.prototype.getRooms = function getRooms (callback) {
	var req = new XMLHttpRequest();

	req.addEventListener("readystatechange", function (event) {
		if (req.readyState != 4) return;
		var data = parseJsonBody(req);
		var retryAfterMs = parseRetryAfterMs(req, data);

		if (req.status == 200) {
			if (!data) {
				callback(createNetworkLoadError("Invalid server response while getting rooms.", "invalid_response", retryAfterMs, req.status));
				return;
			}
			if (data.error) {
				callback(createNetworkLoadError(data.error, data.code || "", retryAfterMs, req.status));
				return;
			}
			callback(null, data.rooms || {});
			return;
		}

		var code = req.status === 429 ? "rate_limited" : (req.status === 0 || req.status >= 500 ? "server_unavailable" : "http_error");
		var message = "There was an error getting the room. Are you conntected to the internet? Status code: " + req.status;
		if (data && data.error) message += " Server response: " + data.error;
		callback(createNetworkLoadError(message, data && data.code ? data.code : code, retryAfterMs, req.status));
	});

	req.open("GET", this.mainServer + "/getrooms");
	req.send();
};

Network.prototype.getServerFromRoom = function getServerFromRoom (room, specific, override, callback) {
	var req = new XMLHttpRequest();

	req.addEventListener("readystatechange", function (event) {
		if (req.readyState != 4) return;
		var data = parseJsonBody(req);
		var retryAfterMs = parseRetryAfterMs(req, data);

		if (req.status == 200) {
			if (!data) {
				callback(createNetworkLoadError(
					"There was an error trying to find a server to play on. Invalid server response.",
					"invalid_response",
					retryAfterMs,
					req.status
				));
				return;
			}

			if (data.error) {
				callback(createNetworkLoadError(
					"There was an error trying to find a server to play on. Server response: " + data.error,
					data.code || "",
					retryAfterMs,
					req.status
				));
				return;
			}

			if (typeof data.server !== "string" || !data.server) {
				callback(createNetworkLoadError(
					"There was an error trying to find a server to play on. Invalid server response.",
					"invalid_response",
					retryAfterMs,
					req.status
				));
				return;
			}

			callback(null, data.server);
			return;
		}

		var code = req.status === 429 ? "rate_limited" : (req.status === 0 || req.status >= 500 ? "server_unavailable" : "http_error");
		var message = "There was an error trying to find a server to play on. Are you connected to the internet? Status code: " + req.status;
		if (data && data.error) message += " Server response: " + data.error;
		callback(createNetworkLoadError(message, data && data.code ? data.code : code, retryAfterMs, req.status));
	});

	var url = this.mainServer + "/getserver?room=" + encodeURIComponent(room);
	var uKey = this.account && typeof this.account.uKey === "string" ? this.account.uKey : "";
	if (uKey) url += "&uKey=" + encodeURIComponent(uKey);
	req.open("GET", url);
	req.send();
};

// If we are not connected to the given server, change our socket
Network.prototype.changeServer = function changeServer (server, callback) {
	if (typeof server !== "string" || !server) {
		callback("Invalid server address.");
		return;
	}
	if (server.indexOf("https://") == -1) server = "https://" + server;

	// If the current socket is to the right server, just callback
	if (this.socket && this.socket.io.uri == server) {
		callback();
		return;
	}

	// We are on another server, disconnect
	if (this.socket) {
		this.socket.disconnect();
	}

	this.socket = io(server, { transports: ['websocket'], forceNew: true });
	this.reBindHandlers();
	callback();
};

// Register an event
Network.prototype.on = function on (name, callback) {
	this.callbacks[name] = this.callbacks[name] || [];

	// The callback is already registered
	if (this.callbacks[name].indexOf(callback) !== -1) return;
	this.callbacks[name].push(callback);

	// Bind the callback on our socket if it exists
	this.socket && this.socket.on(name, callback);
};

// Bind the handlers on our socket
Network.prototype.reBindHandlers = function reBindHandlers () {
	// Only do this once per socket
	if (!this.socket || this.socket.DT_handlersBound) return;

	// Bind the handlers on our socket
	for (var name in this.callbacks)
		for (var k = 0; k < this.callbacks[name].length; k++)
			this.socket.on(name, this.callbacks[name][k]);

	this.socket.DT_handlersBound = true;
};