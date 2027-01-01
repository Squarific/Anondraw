const environment = require("../environment.js");
const config = require("../" + environment.config);
var https = require('https');
var urlParse = require("url");
var fs = require('fs');
var InternalTls = require("../../../common/InternalTls.js");

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: InternalTls.readServerCertificate(config, fs),
	ca: fs.readFileSync(config.permfolder + '/chain.pem')
};

function Register(server, key, io, port, listenServer) {
	this.server = server;
	this.listenServer = listenServer;

	this.key = key;
	this.port = port;
	this.io = io;

	this.updateInterval;
	this.updateInFlight = false;
	this.updatePending = false;
	this.heartbeatTimer = null;
	this.heartbeatInFlight = false;
	this.leaseToken = "";
	this.leaseEpoch = 0;
	this.leaseTtlMs = 60 * 1000;
	this.heartbeatIntervalMs = 20 * 1000;
	this.leaseExpiresAt = 0;
	this.leaseLost = false;
	this.onLeaseLost = null;

	this.ip = config.service.realtime.host;
	this.register();

	this.listenServer.addListener("request", function (req, res) {
		var parsedUrl = urlParse.parse(req.url, true);
		// Socket.IO owns /socket.io requests; only handle our internal control endpoints here.
		if ((parsedUrl.pathname !== "/closeroom" && parsedUrl.pathname !== "/status") || res.headersSent || res.writableEnded) return;

		res.setHeader("X-Content-Type-Options", "nosniff");
		res.writeHead(200, {
			"Content-Type": "application/json"
		});

		if (parsedUrl.pathname === "/status") {
			if (parsedUrl.query.pass !== config.service.loadbalancer.password.status) {
				res.end('{"error": "No pass provided or wrong!"}');
				return;
			}
			var metrics = (this.protocol && typeof this.protocol.getRuntimeMetrics === "function")
				? this.protocol.getRuntimeMetrics()
				: {};
			res.end(JSON.stringify({ metrics: metrics }));
			return;
		}

		if (parsedUrl.pathname == "/closeroom") {
			var code = parsedUrl.query.code;
			var room = parsedUrl.query.room;

			if (code !== this.key) {
				res.end('{"error": "Invalid key"}');
				return;
			}
			console.log("[CLOSEROOM] Sent close room for room:", room);

			// Disconnect all clients in the room
			var sRoom = this.io.sockets.adapter.rooms.get(room);
			if (sRoom) {
				sRoom.forEach(function (id) {
					var roomSocket = this.io.sockets.sockets.get(id);
					if (roomSocket)
						roomSocket.disconnect();
				}.bind(this));
			}

			// Clear the room
			if (this.protocol) {
				if (typeof this.protocol.cancelRoomCleanup === "function") {
					this.protocol.cancelRoomCleanup(room);
				}
				if (typeof this.protocol.clearPpBatch === "function") {
					this.protocol.clearPpBatch(room);
				}
				if (typeof this.protocol.clearProtectedRegionRetry === "function") {
					this.protocol.clearProtectedRegionRetry(room);
				}
				delete this.protocol.protectedRegions[room];
				delete this.protocol.clickableAreas[room];
				delete this.protocol.gameRooms[room];
				if (typeof this.protocol.clearRoomDrawingActivity === "function") {
					this.protocol.clearRoomDrawingActivity(room);
				}
				if (this.protocol.drawTogether && typeof this.protocol.drawTogether.unloadRoom === "function") {
					this.protocol.drawTogether.unloadRoom(room);
				}
			}

			res.end(JSON.stringify({ success: "Disconnected all clients in room " + room }));
			return;
		}
	}.bind(this));
}

Register.prototype.isOurs = function isOurs(room, callback) {
	var req = https.request(InternalTls.internalTlsOptions(config, "loadbalancer", {
		hostname: this.server,
		port: config.service.loadbalancer.port,
		method: "GET",
		path: "/isourroom?room=" + encodeURIComponent(room) + "&id=" + encodeURIComponent(this.id)
	}), function (res) {
		var body = "";
		res.on("data", function (chunk) {
			body += chunk;
		});
		res.on("end", function () {
			var data;
			try {
				data = JSON.parse(body);
			} catch (e) {
				callback("Invalid response from load balancer.");
				return;
			}
			if (data.error) {
				callback(data.error);
				return;
			}

			callback(null, data.isours);
		}.bind(this));
	}.bind(this));

	req.on("error", function (e) {
		callback(e.message);
	});

	req.end();
};

Register.prototype.register = function register () {
	var req = https.request(InternalTls.internalTlsOptions(config, "loadbalancer", {
		hostname: this.server,
		port: config.service.loadbalancer.port,
		method: "GET",
		path: "/register?key=" + encodeURIComponent(this.key) + "&url=" + encodeURIComponent(this.ip + ":" + this.port)
	}), function (res) {
		var body = "";
		res.on("data", function (chunk) {
			body += chunk;
		});
		res.on("end", function () {
			var data;
			try {
				data = JSON.parse(body);
			} catch (e) {
				throw "Invalid response from load balancer while registering.";
			}
			if (data.error) {
				// Fail fast on purpose: room ownership is tracked by the load
				// balancer. Let the supervisor restart this server cleanly instead
				// of leaving clients split across servers for the same room.
				throw data.error;
			}

			console.log("[REGISTER] Our id is ", data.id);
			this.id = data.id;
			this.leaseToken = data.leaseToken || "";
			this.leaseEpoch = Number(data.leaseEpoch) || 0;
			this.leaseTtlMs = Number(data.leaseTtlMs) > 0 ? Number(data.leaseTtlMs) : 60 * 1000;
			this.heartbeatIntervalMs = Number(data.heartbeatIntervalMs) > 0 ? Number(data.heartbeatIntervalMs) : 20 * 1000;
			this.leaseExpiresAt = Date.now() + this.leaseTtlMs;
			this.leaseLost = false;

			clearInterval(this.updateInterval);
			this.updateInterval = setInterval(this.updatePlayerCount.bind(this), 120 * 1000);
			this.scheduleHeartbeat(Math.max(1000, Math.floor(this.heartbeatIntervalMs * (0.85 + Math.random() * 0.3))));
		}.bind(this));
	}.bind(this));

	req.on("error", function (e) {
		// Fail fast on purpose; see the registration error comment above.
		throw e.message;
	});

	req.end();
};

Register.prototype.handleLeaseLost = function handleLeaseLost(reason) {
	if (this.leaseLost) return;
	this.leaseLost = true;
	if (this.heartbeatTimer) {
		clearTimeout(this.heartbeatTimer);
		this.heartbeatTimer = null;
	}
	clearInterval(this.updateInterval);
	console.log("[LEASE][LOST]", reason || "Server lease is no longer valid");
	if (typeof this.onLeaseLost === "function") {
		try {
			this.onLeaseLost(reason || "lease_lost");
		} catch (e) {
			console.log("[LEASE][LOST][HANDLER ERROR]", e && e.message ? e.message : e);
			process.exit(1);
		}
	} else {
		process.exit(1);
	}
};

Register.prototype.scheduleHeartbeat = function scheduleHeartbeat(delay) {
	if (this.leaseLost) return;
	if (this.heartbeatTimer) clearTimeout(this.heartbeatTimer);
	var self = this;
	this.heartbeatTimer = setTimeout(function () {
		self.heartbeatTimer = null;
		self.sendHeartbeat();
	}, Math.max(500, delay));
};

Register.prototype.sendHeartbeat = function sendHeartbeat() {
	if (this.leaseLost) return;
	if (!this.id || !this.leaseToken) {
		this.handleLeaseLost("Missing lease credentials");
		return;
	}
	if (this.leaseExpiresAt && Date.now() >= this.leaseExpiresAt) {
		this.handleLeaseLost("Lease expired before heartbeat completed");
		return;
	}
	if (this.heartbeatInFlight) {
		this.scheduleHeartbeat(2000);
		return;
	}
	this.heartbeatInFlight = true;
	var self = this;
	var finished = false;
	function finish(ok) {
		if (finished) return;
		finished = true;
		self.heartbeatInFlight = false;
		if (self.leaseLost) return;
		if (self.leaseExpiresAt && Date.now() >= self.leaseExpiresAt) {
			self.handleLeaseLost("Lease expired before heartbeat completed");
			return;
		}
		var nextDelay = ok
			? self.heartbeatIntervalMs * (0.85 + Math.random() * 0.3)
			: Math.min(self.heartbeatIntervalMs, 3000);
		self.scheduleHeartbeat(nextDelay);
	}
	var payload = Buffer.from(JSON.stringify({
		id: this.id,
		leaseToken: this.leaseToken
	}));
	var req = https.request(InternalTls.internalTlsOptions(config, "loadbalancer", {
		hostname: this.server,
		port: config.service.loadbalancer.port,
		method: "POST",
		path: "/heartbeat?key=" + encodeURIComponent(this.key),
		headers: {
			"Content-Type": "application/json",
			"Content-Length": payload.length
		}
	}), function (res) {
		var body = "";
		res.on("data", function (chunk) {
			body += chunk;
		});
		res.on("end", function () {
			var data;
			try {
				data = JSON.parse(body);
			} catch (e) {
				console.log("[HEARTBEAT][ERROR] Invalid response from load balancer");
				finish(false);
				return;
			}
			if (data.error) {
				console.log("[HEARTBEAT][ERROR]", data.error);
				if (data.error === "lease_lost" || data.error.indexOf("No server") !== -1) {
					self.heartbeatInFlight = false;
					self.handleLeaseLost(data.error);
					return;
				}
				finish(false);
				return;
			}
			self.leaseExpiresAt = typeof data.leaseExpiresAt === "number" && isFinite(data.leaseExpiresAt)
				? data.leaseExpiresAt
				: Date.now() + self.leaseTtlMs;
			finish(true);
		});
	});
	req.on("error", function (e) {
		console.log("[HEARTBEAT][ERROR]", e && e.message ? e.message : e);
		finish(false);
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(10000, function () {
			var timeoutError = new Error("heartbeat request timed out");
			if (typeof req.destroy === "function") req.destroy(timeoutError);
			else finish(false);
		});
	}
	req.end(payload);
};

Register.prototype.drain = function drain(callback) {
	if (!this.id || !this.leaseToken || this.draining) {
		if (typeof callback === "function") callback();
		return;
	}
	this.draining = true;
	var self = this;
	var finished = false;
	function finish() {
		if (finished) return;
		finished = true;
		if (typeof callback === "function") callback();
	}
	var payload = Buffer.from(JSON.stringify({
		id: this.id,
		leaseToken: this.leaseToken
	}));
	var req = https.request(InternalTls.internalTlsOptions(config, "loadbalancer", {
		hostname: this.server,
		port: config.service.loadbalancer.port,
		method: "POST",
		path: "/drain?key=" + encodeURIComponent(this.key),
		headers: {
			"Content-Type": "application/json",
			"Content-Length": payload.length
		}
	}), function (res) {
		res.on("data", function () {});
		res.on("end", finish);
	});
	req.on("error", function (e) {
		console.log("[DRAIN][ERROR]", e && e.message ? e.message : e);
		finish();
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(2000, function () {
			if (typeof req.destroy === "function") req.destroy(new Error("drain request timed out"));
			finish();
		});
	}
	req.end(payload);
};

Register.prototype.unregister = function unregister(callback) {
	if (!this.id || !this.leaseToken) {
		if (typeof callback === "function") callback();
		return;
	}
	var self = this;
	var finished = false;
	function finish() {
		if (finished) return;
		finished = true;
		if (typeof callback === "function") callback();
	}
	var payload = Buffer.from(JSON.stringify({
		id: this.id,
		leaseToken: this.leaseToken
	}));
	var req = https.request(InternalTls.internalTlsOptions(config, "loadbalancer", {
		hostname: this.server,
		port: config.service.loadbalancer.port,
		method: "POST",
		path: "/unregister?key=" + encodeURIComponent(this.key),
		headers: {
			"Content-Type": "application/json",
			"Content-Length": payload.length
		}
	}), function (res) {
		res.on("data", function () {});
		res.on("end", finish);
	});
	req.on("error", function (e) {
		console.log("[UNREGISTER][ERROR]", e && e.message ? e.message : e);
		finish();
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(2000, function () {
			if (typeof req.destroy === "function") req.destroy(new Error("unregister request timed out"));
			finish();
		});
	}
	req.end(payload);
};

Register.prototype.getUserListCount = function getUserListCount(room) {
	// Returns [{
	//     id: socketid,
	//     name: username,
	//     reputation: accountrep //optional
	//     gamescore: score //Only in gamerooms
	// }, ...]
	var sroom = this.io.sockets.adapter.rooms.get(room);
	return sroom ? sroom.size : 0;
};

Register.prototype.updatePlayerCount = function updatePlayerCount() {
	if (!this.id) return;
	if (this.updateInFlight) {
		this.updatePending = true;
		return;
	}
	this.sendPlayerCountUpdate();
};

Register.prototype.sendPlayerCountUpdate = function sendPlayerCountUpdate() {
	if (!this.id || this.updateInFlight) return;
	this.updateInFlight = true;
	this.updatePending = false;

	var self = this;
	var finished = false;
	function finish() {
		if (finished) return;
		finished = true;
		self.updateInFlight = false;
		if (self.updatePending && self.id) {
			self.updatePending = false;
			self.updatePlayerCount();
		}
	}

	var rooms = {};
	this.io.sockets.sockets.forEach(function (socket) {
		if (!socket.room || rooms[socket.room]) return;
		rooms[socket.room] = this.getUserListCount(socket.room);
	}.bind(this));

	var activity = {};
	if (this.protocol && typeof this.protocol.getDrawingActivity === "function") {
		activity = this.protocol.getDrawingActivity();
		for (var activityRoom in activity) {
			if (!rooms[activityRoom]) delete activity[activityRoom];
		}
	}

	var overloaded = false;
	if (this.protocol && typeof this.protocol.isOverloaded === "function") {
		overloaded = this.protocol.isOverloaded() === true;
	}

	var payload = Buffer.from(JSON.stringify({
		id: this.id,
		leaseToken: this.leaseToken,
		rooms: rooms,
		activity: activity,
		overloaded: overloaded
	}));

	var req = https.request(InternalTls.internalTlsOptions(config, "loadbalancer", {
		hostname: this.server,
		port: config.service.loadbalancer.port,
		method: "POST",
		path: "/update?key=" + encodeURIComponent(this.key),
		headers: {
			"Content-Type": "application/json",
			"Content-Length": payload.length
		}
	}), function (res) {
		var body = "";
		res.on("data", function (chunk) {
			body += chunk;
		});
		res.on("end", function () {
			var data;
			try {
				data = JSON.parse(body);
			} catch (e) {
				console.log("[PLAYERUPDATECOUNT][ERROR] Invalid response from load balancer");
				finish();
				return;
			}

			if (data.error) {
				console.log("[PLAYERUPDATECOUNT][ERROR]", data.error);
				if (data.error === "lease_lost" || data.error === "No server with this id") {
					this.updateInFlight = false;
					this.updatePending = false;
					this.handleLeaseLost(data.error);
					return;
				}
			} else if (this.leaseTtlMs) {
				this.leaseExpiresAt = Date.now() + this.leaseTtlMs;
			}
			finish();
		}.bind(this));
		res.on("error", function () {
			finish();
		});
	}.bind(this));

	req.on("error", function (e) {
		console.log("Couldn't update player count " + e.message);
		finish();
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(30 * 1000, function () {
			req.destroy(new Error("update request timed out"));
		});
	}

	req.end(payload);
};

module.exports = Register;
