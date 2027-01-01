var https = require("https");
var crypto = require("crypto");
var url = require('url');
var RoomValidation = require("../../../common/RoomValidation.js");
var InternalTls = require("../../../common/InternalTls.js");
var TIMEOUT = 140 * 1000;
var LEASE_TTL_MS = 60 * 1000;
var HEARTBEAT_INTERVAL_MS = 20 * 1000;

function createNullMap(source) {
	var result = Object.create(null);
	if (source && typeof source === "object") {
		for (var key in source) {
			if (Object.prototype.hasOwnProperty.call(source, key)) result[key] = source[key];
		}
	}
	return result;
}
// Public game matchmaking prefers rooms below this size and creates a fresh
// game room instead of rejecting when every room is at or above it. It is a
// matchmaking fill target, not a hard capacity limit; explicit game-room joins
// go through the normal room capacity rules in switch.js.
var MAX_GAME_MEMBERS = 8;

const environment = require("../environment.js");
const config = require("../" + environment.config);
var fs = require('fs');

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: InternalTls.readServerCertificate(config, fs),
	ca: fs.readFileSync(config.permfolder + '/chain.pem')
};

// Rebalance when the most loaded has this
// much more load than the least loaded
// 400 = one room of 20 people or about 8 rooms of one person
var REBALANCE_LOAD = 400;
var CHECK_REBALANCE_EVERY = 40 * 1000; //ms

function randomString(length) {
	var chars = "abcdefghijklmnopqrstuvwxyz1234567890";
	var string = "";

	for (var k = 0; k < length; k++)
		string += chars[Math.floor(Math.random() * chars.length)];

	return string;
}

function computeLoad(rooms) {
	var load = 0;
	for (var name in rooms) {
		if (Object.prototype.hasOwnProperty.call(rooms, name)) {
			load += 50;
			load += rooms[name] * rooms[name];
		}
	}
	return load;
}

function leaseLostError() {
	var err = new Error("lease_lost");
	err.code = "lease_lost";
	return err;
}

function Servers(code, store) {
	this.code = code;
	this.store = store || null;
	this.servers = [];
	this.registry = {
		registrations: 0,
		updates: 0,
		heartbeats: 0,
		leaseLost: 0,
		drains: 0,
		unregistrations: 0,
		expiredServers: 0,
		reloadedServers: 0,
		persistErrors: 0
	};
	this.observability = {
		rebalanceChecks: 0,
		rebalancesTriggered: 0,
		activeRoomsSkipped: 0,
		emptyRoomsRetargeted: 0,
		activeRoomKeeps: 0,
		closeRoomActiveSkips: 0,
		closeRoomRequests: 0,
		closeRoomSuccesses: 0,
		closeRoomErrors: 0
	};
	this.recentEvents = [];
	setInterval(this.clean.bind(this), 30 * 1000);
	setInterval(this.rebalance.bind(this), CHECK_REBALANCE_EVERY);
}

function serverLeaseExpired(server, now) {
	return !!(server && server.leaseExpiresAt && now >= server.leaseExpiresAt);
}

Servers.prototype.recordEvent = function recordEvent(type, message) {
	if (!this.recentEvents) this.recentEvents = [];
	this.recentEvents.push({
		at: Date.now(),
		type: String(type || "").slice(0, 40),
		message: String(message || "").slice(0, 240)
	});
	if (this.recentEvents.length > 50) this.recentEvents.shift();
};

Servers.prototype.getObservability = function getObservability() {
	var metrics = {};
	if (this.observability) {
		for (var key in this.observability) {
			if (Object.prototype.hasOwnProperty.call(this.observability, key)) {
				metrics[key] = this.observability[key];
			}
		}
	}
	return {
		metrics: metrics,
		recentEvents: (this.recentEvents || []).slice()
	};
};

Servers.prototype.getRegistryMetrics = function getRegistryMetrics() {
	var metrics = {};
	if (this.registry) {
		for (var key in this.registry) {
			if (Object.prototype.hasOwnProperty.call(this.registry, key)) {
				metrics[key] = this.registry[key];
			}
		}
	}
	var activeLeases = 0;
	var drainingServers = 0;
	for (var k = 0; k < this.servers.length; k++) {
		if (this.servers[k].leaseToken) activeLeases++;
		if (this.servers[k].draining) drainingServers++;
	}
	metrics.activeLeases = activeLeases;
	metrics.drainingServers = drainingServers;
	return metrics;
};

Servers.prototype.dropServer = function dropServer(server, reason) {
	var index = this.servers.indexOf(server);
	if (index !== -1) this.servers.splice(index, 1);
	if (reason) this.recordEvent("server-removed", "Removed " + server.url + " (" + reason + ")");
};

Servers.prototype.handleLeaseLost = function handleLeaseLost(server, err) {
	if (this.registry) this.registry.leaseLost++;
	this.recordEvent("lease-lost", "Lease lost for " + server.url + (err && err.message ? ": " + err.message : ""));
	this.dropServer(server, "lease lost");
};

Servers.prototype.loadFromStore = function loadFromStore(callback) {
	var self = this;
	if (!this.store || typeof this.store.loadActive !== "function") {
		if (typeof callback === "function") callback(null, 0);
		return;
	}
	this.store.loadActive(Date.now(), function (err, entries) {
		if (err) {
			if (self.registry) self.registry.persistErrors++;
			self.recordEvent("registry-error", "Could not reload registry: " + (err.message || err));
			if (typeof callback === "function") callback(err);
			return;
		}
		self.servers = (entries || []).map(function (entry) {
			entry.rooms = createNullMap(entry.rooms);
			entry.activity = createNullMap(entry.activity);
			return entry;
		});
		if (self.registry) self.registry.reloadedServers = self.servers.length;
		self.recordEvent("registry-reloaded", "Loaded " + self.servers.length + " active server lease(s)");
		if (typeof callback === "function") callback(null, self.servers.length);
	});
};

Servers.prototype.register = function register(url, callback) {
	var self = this;
	var now = Date.now();
	var existing = this.getServer("url", url);
	var entry = {
		id: existing ? existing.id : randomString(32),
		url: url,
		leaseToken: crypto.randomBytes(24).toString("hex"),
		leaseEpoch: now,
		leaseExpiresAt: now + LEASE_TTL_MS,
		lastHeartbeatAt: now,
		registeredAt: now,
		lastUpdate: now,
		rooms: Object.create(null),
		activity: Object.create(null),
		load: 0,
		overloaded: false,
		draining: false
	};
	function apply() {
		var current = self.getServer("url", url);
		if (current) {
			for (var key in entry) {
				if (Object.prototype.hasOwnProperty.call(entry, key)) current[key] = entry[key];
			}
		} else {
			self.servers.push(entry);
		}
		if (self.registry) self.registry.registrations++;
		self.recordEvent("server-registered", "Registered server " + url);
		callback(null, {
			id: entry.id,
			leaseToken: entry.leaseToken,
			leaseEpoch: entry.leaseEpoch,
			leaseTtlMs: LEASE_TTL_MS,
			heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS
		});
	}
	if (!this.store || typeof this.store.register !== "function") {
		apply();
		return;
	}
	this.store.register(entry, now, entry.leaseExpiresAt, function (err) {
		if (err) {
			if (self.registry) self.registry.persistErrors++;
			self.recordEvent("registry-error", "Register failed for " + url + ": " + (err.message || err));
			callback(err);
			return;
		}
		apply();
	});
};

Servers.prototype.updateLease = function updateLease(id, leaseToken, rooms, activity, overloaded, callback) {
	var self = this;
	var server = this.getServer("id", id);
	if (!server || !leaseToken || server.leaseToken !== leaseToken) {
		callback(leaseLostError());
		return;
	}
	var now = Date.now();
	if (server.leaseExpiresAt && now >= server.leaseExpiresAt) {
		this.handleLeaseLost(server, leaseLostError());
		callback(leaseLostError());
		return;
	}
	var cleanActivity = (activity && typeof activity === "object" && !Array.isArray(activity)) ? activity : {};
	var load = computeLoad(rooms);
	var leaseExpiresAt = now + LEASE_TTL_MS;
	function apply() {
		server.rooms = createNullMap(rooms);
		server.activity = createNullMap(cleanActivity);
		server.overloaded = overloaded === true;
		server.load = load;
		server.lastUpdate = now;
		server.lastHeartbeatAt = now;
		server.leaseExpiresAt = leaseExpiresAt;
		if (self.registry) self.registry.updates++;
		callback(null, { leaseExpiresAt: leaseExpiresAt });
	}
	if (!this.store || typeof this.store.updateLease !== "function") {
		apply();
		return;
	}
	this.store.updateLease(id, leaseToken, now, leaseExpiresAt, rooms, cleanActivity, overloaded === true, load, function (err) {
		if (err) {
			if (err.code === "lease_lost") {
				self.handleLeaseLost(server, err);
			} else {
				if (self.registry) self.registry.persistErrors++;
				self.recordEvent("registry-error", "Update failed for " + server.url + ": " + (err.message || err));
			}
			callback(err);
			return;
		}
		apply();
	});
};

Servers.prototype.heartbeatLease = function heartbeatLease(id, leaseToken, callback) {
	var self = this;
	var server = this.getServer("id", id);
	if (!server || !leaseToken || server.leaseToken !== leaseToken) {
		callback(leaseLostError());
		return;
	}
	var now = Date.now();
	if (server.leaseExpiresAt && now >= server.leaseExpiresAt) {
		this.handleLeaseLost(server, leaseLostError());
		callback(leaseLostError());
		return;
	}
	var leaseExpiresAt = now + LEASE_TTL_MS;
	function apply() {
		server.lastUpdate = now;
		server.lastHeartbeatAt = now;
		server.leaseExpiresAt = leaseExpiresAt;
		if (self.registry) self.registry.heartbeats++;
		callback(null, { leaseExpiresAt: leaseExpiresAt });
	}
	if (!this.store || typeof this.store.heartbeat !== "function") {
		apply();
		return;
	}
	this.store.heartbeat(id, leaseToken, now, leaseExpiresAt, function (err) {
		if (err) {
			if (err.code === "lease_lost") {
				self.handleLeaseLost(server, err);
			} else {
				if (self.registry) self.registry.persistErrors++;
				self.recordEvent("registry-error", "Heartbeat failed for " + server.url + ": " + (err.message || err));
			}
			callback(err);
			return;
		}
		apply();
	});
};

Servers.prototype.drain = function drain(id, leaseToken, callback) {
	var self = this;
	var server = this.getServer("id", id);
	if (!server || !leaseToken || server.leaseToken !== leaseToken) {
		callback(leaseLostError());
		return;
	}
	function apply() {
		server.draining = true;
		if (self.registry) self.registry.drains++;
		self.recordEvent("server-draining", "Draining server " + server.url);
		callback(null);
	}
	if (!this.store || typeof this.store.setDraining !== "function") {
		apply();
		return;
	}
	this.store.setDraining(id, leaseToken, true, function (err) {
		if (err) {
			if (err.code === "lease_lost") self.handleLeaseLost(server, err);
			else if (self.registry) self.registry.persistErrors++;
			callback(err);
			return;
		}
		apply();
	});
};

Servers.prototype.unregister = function unregister(id, leaseToken, callback) {
	var self = this;
	var server = this.getServer("id", id);
	if (server && leaseToken && server.leaseToken !== leaseToken) {
		callback(leaseLostError());
		return;
	}
	function apply() {
		if (server) self.dropServer(server, "unregistered");
		if (self.registry) self.registry.unregistrations++;
		self.recordEvent("server-unregistered", "Unregistered server " + (server ? server.url : id));
		callback(null);
	}
	if (!this.store || typeof this.store.remove !== "function") {
		apply();
		return;
	}
	this.store.remove(id, leaseToken, function (err) {
		if (err) {
			if (self.registry) self.registry.persistErrors++;
			callback(err);
			return;
		}
		apply();
	});
};

Servers.prototype.getRooms = function getRooms() {
	var rooms = {};
	for (var k = 0; k < this.servers.length; k++) {
		for (var name in this.servers[k].rooms) {
			// Don't return private rooms
			if (name.indexOf("private_") == 0) continue;

			rooms[name] = rooms[name] || 0;
			rooms[name] += this.servers[k].rooms[name];
		}
	}
	return rooms;
};

Servers.prototype.getActivity = function getActivity() {
	var activity = {};
	for (var k = 0; k < this.servers.length; k++) {
		var serverActivity = this.servers[k].activity;
		if (!serverActivity || typeof serverActivity !== "object") continue;

		for (var name in serverActivity) {
			// Don't return private rooms
			if (name.indexOf("private_") == 0) continue;

			var entry = serverActivity[name];
			if (!entry || typeof entry !== "object" ||
			    typeof entry.drawingSince !== "number" || !isFinite(entry.drawingSince) ||
			    typeof entry.lastDrawingAt !== "number" || !isFinite(entry.lastDrawingAt)) continue;

			if (!activity[name]) {
				activity[name] = {
					drawingSince: entry.drawingSince,
					lastDrawingAt: entry.lastDrawingAt
				};
			} else {
				activity[name].drawingSince = Math.min(activity[name].drawingSince, entry.drawingSince);
				activity[name].lastDrawingAt = Math.max(activity[name].lastDrawingAt, entry.lastDrawingAt);
			}
		}
	}
	return activity;
};

Servers.prototype.getServer = function getServer(field, value) {
	for (var k = 0; k < this.servers.length; k++) {
		if (this.servers[k][field] == value)
			return this.servers[k];
	}

	return null;
};

// Finds a free public gameroom or if none found creates one
// Returns {server: "url", room: "name"}, serverurl can also be null
Servers.prototype.getFreePublicGameRoom = function getFreePublicGameRoom() {
	var now = Date.now();
	for (var k = 0; k < this.servers.length; k++) {
		// Existing clients stay on an overloaded server, but new games should
		// be placed on a healthy non-draining server when one is available.
		if (this.servers[k].overloaded || this.servers[k].draining) continue;
		if (serverLeaseExpired(this.servers[k], now)) continue;
		for (var name in this.servers[k].rooms) {
			// Discards none game_ rooms and private_game_ rooms
			if (name.indexOf("game_") !== 0) continue;
			if (this.servers[k].rooms[name] >= MAX_GAME_MEMBERS) continue;
			return {
				room: name,
				server: this.servers[k]
			};
		}
	}

	var room = "game_" + randomString(6);
	return {
		room: room,
		server: this.getServerFromRoom(room)
	};
};

// This function returns an array of all servers that
// claim to have the given room
Servers.prototype.getServersFromRoom = function getServersFromRoom(room) {
	var servers = [];
	var now = Date.now();

	for (var k = 0; k < this.servers.length; k++) {
		if (serverLeaseExpired(this.servers[k], now)) continue;
		if (typeof this.servers[k].rooms[room] == "number") {
			servers.push(this.servers[k]);
		}
	}

	return servers;
};

Servers.prototype.reserveRoom = function reserveRoom(server, room) {
	if (!server || !server.rooms || typeof room !== "string") return;
	if (Object.prototype.hasOwnProperty.call(server.rooms, room)) {
		if (!(server.rooms[room] > 0)) server.rooms[room] = 0;
		return;
	}
	var count = 0;
	for (var name in server.rooms) {
		if (!Object.prototype.hasOwnProperty.call(server.rooms, name)) continue;
		count++;
		if (count >= 2000) return;
	}
	server.rooms[room] = 0;
};

// Get the server that should be used for this room
// Returns the server with the room or the least loaded
// If multiple servers have the room, cleans up and returns the real server
// If no servers available returns null
Servers.prototype.getServerFromRoom = function getServerFromRoom(room) {
	if (!RoomValidation.isValidRoomName(room)) return null;
	// Get all servers that have this room
	var servers = this.getServersFromRoom(room);

	// If no server has this room, just return the least loaded healthy server.
	// Existing rooms stay on their current server so active clients are not
	// disconnected while an overloaded server sheds new joins.
	if (servers.length == 0) {
		var target = this.getLeastLoad(false);
		if (!target) return null;

		// Reserve this server so if someone asks again and noone has connected yet
		// and the loads have been changed then we still give back this one
		this.reserveRoom(target, room);

		return target;
	}

	if (servers.length == 1) return servers[0];

	var healthyServers = [];
	for (var h = 0; h < servers.length; h++) {
		if (!servers[h].overloaded) healthyServers.push(servers[h]);
	}
	if (healthyServers.length > 1) {
		var activeHealthy = healthyServers.filter(function (server) { return !server.draining; });
		if (activeHealthy.length > 0) healthyServers = activeHealthy;
	}
	if (healthyServers.length == 1) return healthyServers[0];
	if (healthyServers.length == 0) {
		// No healthy server owns this room; keep the room on its least-loaded
		// existing server without disconnecting current clients.
		var leastOverloaded = servers[0];
		for (var o = 1; o < servers.length; o++) {
			if (servers[o].load < leastOverloaded.load) leastOverloaded = servers[o];
		}
		return leastOverloaded;
	}

	// Multiple servers have this room, should not happen
	// but if it does we need to take care of it
	console.log("[GETSERVER][MULITPLE ROOMS]", room, servers);
	return this.retargetRoom(room);
};

// Moves an empty room to the least loaded healthy server. Rooms with active
// clients are never moved or closed: keep them on one active server and only
// remove idle duplicate claims. Returns null if no server can own the room.
Servers.prototype.retargetRoom = function retargetRoom(room) {
	var servers = this.getServersFromRoom(room);
	var activeServers = [];
	var idleServers = [];
	for (var k = 0; k < servers.length; k++) {
		if (servers[k].rooms[room] > 0) activeServers.push(servers[k]);
		else idleServers.push(servers[k]);
	}

	if (activeServers.length > 0) {
		var keep = activeServers[0];
		for (var a = 1; a < activeServers.length; a++) {
			var candidate = activeServers[a];
			if (keep.overloaded && !candidate.overloaded) keep = candidate;
			else if (keep.overloaded === candidate.overloaded && candidate.load < keep.load) keep = candidate;
		}
		if (this.observability) this.observability.activeRoomKeeps++;
		this.recordEvent("handoff", "Kept active room " + room + " on " + keep.url);
		console.log("[RETARGET][ACTIVE ROOM KEPT]", room, keep.url);
		if (idleServers.length > 0) this.sendCloseRoom(idleServers, room);
		return keep;
	}

	var target = this.getLeastLoad(false) || this.getLeastLoad(true);
	if (!target) return null;

	var key = servers.indexOf(target);
	if (key !== -1)
		servers.splice(key, 1);

	this.sendCloseRoom(servers, room);
	this.reserveRoom(target, room);
	if (target.activity) delete target.activity[room];
	if (this.observability) this.observability.emptyRoomsRetargeted++;
	this.recordEvent("rebalance", "Moved empty room " + room + " to " + target.url);
	return target;
};

Servers.prototype.sendCloseRoom = function sendCloseRoom(servers, room) {
	for (var k = 0; k < servers.length; k++) {
		if (servers[k].rooms && servers[k].rooms[room] > 0) {
			if (this.observability) this.observability.closeRoomActiveSkips++;
			this.recordEvent("handoff", "Skipped closing active room " + room + " on " + servers[k].url);
			console.log("[CLOSEROOM][SKIP ACTIVE]", servers[k].url, room);
			continue;
		}
		this.sendCloseRoomServer(servers[k], room);
	}
};

Servers.prototype.sendCloseRoomServer = function sendCloseRoomServer(server, room) {
	if (server.rooms && server.rooms[room] > 0) {
		if (this.observability) this.observability.closeRoomActiveSkips++;
		this.recordEvent("handoff", "Skipped closing active room " + room + " on " + server.url);
		console.log("[CLOSEROOM][SKIP ACTIVE]", server.url, room);
		return;
	}
	// Do not mutate server.url: it is later returned to clients by /getserver.
	var requestUrl = server.url.indexOf("http") == -1 ? "http://" + server.url : server.url;
	var parsedUrl = url.parse(requestUrl);
	if (this.observability) this.observability.closeRoomRequests++;

	var self = this;
	var req = https.request(InternalTls.internalTlsOptions(config, null, {
		hostname: parsedUrl.hostname,
		port: parsedUrl.port,
		method: "GET",
		path: "/closeroom?room=" + encodeURIComponent(room) + "&code=" + encodeURIComponent(this.code),
		servername: parsedUrl.hostname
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
				data = {};
				data.error = "FAILED TO PARSE JSON. RESPONSE WAS: " + body;
			}

			if (data.error) {
				if (self.observability) self.observability.closeRoomErrors++;
				self.recordEvent("closeroom-error", "Close room failed on " + server.url + ": " + data.error);
				console.log("[CLOSEROOM][SERVER ERROR]", data.error);
				return;
			}

			if (self.observability) self.observability.closeRoomSuccesses++;
			self.recordEvent("closeroom", "Closed room " + room + " on " + server.url);
			console.log("[CLOSEROOM] " + server.url + " was made to close room " + room);
		});
	});
	req.on("error", function (e) {
		if (self.observability) self.observability.closeRoomErrors++;
		self.recordEvent("closeroom-error", "Close room request failed on " + server.url + ": " + e.message);
		console.log("[CLOSEROOM][REQUEST ERROR]", server.url, room, e.message);
	});
	req.end();

	server.load -= server.rooms[room] * server.rooms[room] + 50;
	delete server.rooms[room];
	if (server.activity) delete server.activity[room];
};

// Removes all servers whose lease has expired (or that timed out in legacy memory-only mode)
Servers.prototype.clean = function clean() {
	var now = Date.now();
	for (var k = 0; k < this.servers.length; k++) {
		var server = this.servers[k];
		var expired = server.leaseExpiresAt ? now >= server.leaseExpiresAt : (now - server.lastUpdate > TIMEOUT);
		if (expired) {
			if (this.registry) this.registry.expiredServers++;
			this.recordEvent("server-expired", "Removed expired server " + server.url);
			this.servers.splice(k, 1);
			k--;
		}
	}
	if (this.store && typeof this.store.cleanupExpired === "function") {
		this.store.cleanupExpired(now, function () {});
	}
};

Servers.prototype.rebalance = function rebalance() {
	if (this.observability) this.observability.rebalanceChecks++;
	var least = this.getLeastLoad();
	var most = this.getMostLoad();

	// Not enough servers
	if (!least || !most || least == most) return;

	// If the load of the most loaded server is bigger
	// than twice the least one, we should rebalance
	if (most.load > least.load + REBALANCE_LOAD) {
		if (this.observability) this.observability.rebalancesTriggered++;
		// Find the room on the most loaded with the biggest load such that
		// placing it on the least loaded does not make the least loaded
		// the most loaded
		var currentTargetRoom;
		var maxTargetLoad = Math.floor((most.load - least.load) / 2); // Give some wiggle room

		for (var name in most.rooms) {
			// Never rebalance rooms with active clients. Occupied rooms stay on
			// their current server until they drain; only empty/reserved rooms
			// may be relocated.
			if (most.rooms[name] > 0) {
				if (this.observability) this.observability.activeRoomsSkipped++;
				continue;
			}
			if (most.rooms[name] * most.rooms[name] + 50 < maxTargetLoad &&
				(!currentTargetRoom || most.rooms[name] > most.rooms[currentTargetRoom])) {
				currentTargetRoom = name;
			}
		}

		if (!currentTargetRoom) return;

		console.log("Unbalanced, retargeting room ", currentTargetRoom);
		this.retargetRoom(currentTargetRoom);
	}
};

// Set the load for the given server using the usercount in all rooms
// Load gets calculated by a fixed cost per room and a quadratic cost per players in the rooms
// Returns true if the load has been set, false if there is no server with this id
Servers.prototype.setLoad = function (id, rooms, activity, overloaded) {
	var server = this.getServer("id", id);
	if (!server) return false;

	server.rooms = createNullMap(rooms);
	server.activity = createNullMap((activity && typeof activity === "object" && !Array.isArray(activity)) ? activity : {});
	server.overloaded = overloaded === true;
	server.lastUpdate = Date.now();
	server.load = computeLoad(rooms);

	return true;
};

// Returns the server with the lowest load.
// By default overloaded servers are skipped so new rooms and games go to
// healthy instances. Pass allowOverloaded=true only as a last resort.
// Returns null if no eligible server is available.
Servers.prototype.getLeastLoad = function getLeastLoad(allowOverloaded) {
	if (this.servers.length < 1) return null;

	var lowest = null;
	var now = Date.now();
	for (var k = 0; k < this.servers.length; k++) {
		var server = this.servers[k];
		if (server.draining) continue;
		if (serverLeaseExpired(server, now)) continue;
		if (!allowOverloaded && server.overloaded) continue;
		if (!lowest || server.load < lowest.load) lowest = server;
	}

	return lowest;
};

// Returns the healthy server with the highest load.
// Overloaded servers are ignored by rebalancing so existing rooms are not
// disconnected while they recover.
// returns null if no healthy servers available
Servers.prototype.getMostLoad = function getMostLoad() {
	if (this.servers.length < 1) return null;

	var highest = null;
	var now = Date.now();
	for (var k = 0; k < this.servers.length; k++) {
		var server = this.servers[k];
		if (server.overloaded || server.draining) continue;
		if (serverLeaseExpired(server, now)) continue;
		if (!highest || server.load > highest.load) highest = server;
	}

	return highest;
};

// Adds the server to the list and returns the id
Servers.prototype.add = function add(url) {
	var server = this.getServer("url", url);

	// If the server is already in our list, reset the load and rooms
	if (server) {
		server.load = 0;
		server.rooms = Object.create(null);
		server.activity = Object.create(null);
		server.overloaded = false;
		server.lastUpdate = Date.now();
		return server.id;
	}

	var id = randomString(32);
	this.servers.push({
		id: id,
		url: url,
		lastUpdate: Date.now(),
		rooms: Object.create(null),
		activity: Object.create(null),
		load: 0,
		overloaded: false
	});
	this.recordEvent("server-registered", "Registered server " + url);

	return id;
};

Servers.LEASE_TTL_MS = LEASE_TTL_MS;
Servers.HEARTBEAT_INTERVAL_MS = HEARTBEAT_INTERVAL_MS;
module.exports = Servers;