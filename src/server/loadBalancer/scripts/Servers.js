var https = require("https");
var url = require('url');
var RoomValidation = require("../../../common/RoomValidation.js");
var InternalTls = require("../../../common/InternalTls.js");
var TIMEOUT = 140 * 1000;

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
	cert: fs.readFileSync(config.permfolder + '/cert.pem'),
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

function Servers(code) {
	this.code = code;
	this.servers = [];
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
	setInterval(this.clean.bind(this), TIMEOUT);
	setInterval(this.rebalance.bind(this), CHECK_REBALANCE_EVERY);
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
	for (var k = 0; k < this.servers.length; k++) {
		// Existing clients stay on an overloaded server, but new games should
		// be placed on a healthy server when one is available.
		if (this.servers[k].overloaded) continue;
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

	for (var k = 0; k < this.servers.length; k++) {
		if (typeof this.servers[k].rooms[room] == "number") {
			servers.push(this.servers[k]);
		}
	}

	return servers;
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
		target.rooms[room] = 0;

		return target;
	}

	if (servers.length == 1) return servers[0];

	var healthyServers = [];
	for (var h = 0; h < servers.length; h++) {
		if (!servers[h].overloaded) healthyServers.push(servers[h]);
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
	target.rooms[room] = 0;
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

// Removes all servers that have timed out
Servers.prototype.clean = function clean() {
	for (var k = 0; k < this.servers.length; k++) {
		if (Date.now() - this.servers[k].lastUpdate > TIMEOUT) {
			this.recordEvent("server-expired", "Removed expired server " + this.servers[k].url);
			this.servers.splice(k, 1);
			k--;
		}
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

	server.load = 0;
	for (var name in rooms) {
		server.load += 50;
		server.load += rooms[name] * rooms[name];
	}

	return true;
};

// Returns the server with the lowest load.
// By default overloaded servers are skipped so new rooms and games go to
// healthy instances. Pass allowOverloaded=true only as a last resort.
// Returns null if no eligible server is available.
Servers.prototype.getLeastLoad = function getLeastLoad(allowOverloaded) {
	if (this.servers.length < 1) return null;

	var lowest = null;
	for (var k = 0; k < this.servers.length; k++) {
		var server = this.servers[k];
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
	for (var k = 0; k < this.servers.length; k++) {
		var server = this.servers[k];
		if (server.overloaded) continue;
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

module.exports = Servers;