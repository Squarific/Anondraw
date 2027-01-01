const environment = require("../environment.js");
const config = require("../" + environment.config);
var https = require('https');
var urlParse = require("url");
var fs = require('fs');
var InternalTls = require("../../../common/InternalTls.js");

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: fs.readFileSync(config.permfolder + '/cert.pem'),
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
				if (data.error.indexOf("No server") !== -1) this.register();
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

			clearInterval(this.updateInterval);
			this.updateInterval = setInterval(this.updatePlayerCount.bind(this), 120 * 1000);
		}.bind(this));
	}.bind(this));

	req.on("error", function (e) {
		// Fail fast on purpose; see the registration error comment above.
		throw e.message;
	});

	req.end();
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
				console.log("Registering again...");
				this.register();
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
