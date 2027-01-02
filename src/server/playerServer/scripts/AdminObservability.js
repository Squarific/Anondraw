"use strict";

var https = require("https");
var InternalTls = require("../../../common/InternalTls.js");

var STATUS_TIMEOUT_MS = 3000;
var MAX_RESPONSE_BYTES = 512 * 1024;
var MAX_RECENT_EVENTS = 20;
var STALE_SERVER_MS = 140 * 1000;

var PLACEMENT_KEYS = [
	"requests", "belowSoftAllowed", "entitlementChecks", "premiumAllowed",
	"capacityBypassAllowed", "roomFullRejected", "entitlementUnavailable"
];
var ENTITLEMENT_CACHE_KEYS = [
	"requests", "guestRequests", "cacheHits", "cacheMisses", "coalesced",
	"upstreamRequests", "upstreamSuccesses", "upstreamErrors", "invalidSessions",
	"queueFullErrors", "cacheEntries", "pendingEntries", "maxEntries", "ttlMs",
	"invalidTtlMs", "timeoutMs"
];
var HANDOFF_KEYS = [
	"rebalanceChecks", "rebalancesTriggered", "activeRoomsSkipped",
	"emptyRoomsRetargeted", "activeRoomKeeps", "closeRoomActiveSkips",
	"closeRoomRequests", "closeRoomSuccesses", "closeRoomErrors"
];
var REGISTRY_KEYS = [
	"registrations", "updates", "heartbeats", "leaseLost", "drains",
	"unregistrations", "expiredServers", "reloadedServers", "persistErrors",
	"activeLeases", "drainingServers"
];
var REALTIME_TOP_KEYS = [
	"at", "uptimeMs", "minClientVersion", "activeSockets", "activeRooms",
	"connectionsTotal", "disconnectionsTotal", "pathPointsAccepted"
];
var REALTIME_OUTDATED_KEYS = ["current", "reports"];
var REALTIME_PPB_KEYS = [
	"flushes", "pointsBatched", "lastBatchPoints", "maxBatchPoints",
	"lastBatchEntries", "maxBatchEntries", "pendingRooms", "pendingPoints"
];
var REALTIME_CLEANUP_KEYS = ["unloaded", "errors"];
var REALTIME_ROOM_PROTECTION_KEYS = ["loads", "successes", "failures", "retries", "pendingRetries"];
var REALTIME_ENTITLEMENT_KEYS = [
	"checks", "successes", "failures", "invalidSessions", "stale", "waits",
	"capacityBypassGrants", "capacityBypassJoinAllows", "capacityBypassCurrent"
];
var REALTIME_OVERLOAD_NUMBER_KEYS = [
	"until", "activations", "rejectedJoins", "roomLimit", "normalRoomLimit",
	"lagThresholdMs", "memoryLimitMB", "cooldownMs"
];
var REALTIME_LAG_KEYS = ["last", "avg", "max"];
var REALTIME_MEMORY_KEYS = ["rss", "heapUsed", "heapTotal", "external", "arrayBuffers"];
var IMAGE_CACHE_KEYS = [
	"bytes", "entries", "maxBytes", "maxEntryBytes", "hits", "misses",
	"evictions", "invalidations"
];
var RUNTIME_SETTING_KEYS = [
	"roomSoftCap", "roomHardCap", "overloadRoomLimit", "overloadLagThresholdMs",
	"overloadMemoryLimitMb", "overloadCooldownMs", "serverBusyRetryAfterMs",
	"roomUnavailableRetryAfterMs", "entitlementUnavailableRetryAfterMs"
];

function finiteNumber(value, fallback) {
	if (value === undefined || value === null || value === "") return fallback;
	var number = Number(value);
	return isFinite(number) ? number : fallback;
}

function booleanValue(value) {
	return value === true;
}

function textValue(value, maxLength) {
	if (typeof value !== "string") return "";
	return value.slice(0, maxLength || 200);
}

function errorText(err) {
	var message = err && err.message ? err.message : String(err || "");
	message = message.replace(/\s+/g, " ").trim();
	return message ? message.slice(0, 160) : "Request failed";
}

function pickNumbers(source, keys) {
	var result = {};
	var object = source && typeof source === "object" && !Array.isArray(source) ? source : {};
	for (var k = 0; k < keys.length; k++) {
		result[keys[k]] = finiteNumber(object[keys[k]], 0);
	}
	return result;
}

function sanitizeRooms(rooms) {
	var result = {};
	if (!rooms || typeof rooms !== "object" || Array.isArray(rooms)) return result;
	var names = Object.keys(rooms);
	for (var k = 0; k < names.length; k++) {
		var name = names[k];
		if (!name || name.length > 128 || !/^[a-z0-9_]+$/i.test(name)) continue;
		if (name === "__proto__" || name === "constructor" || name === "prototype") continue;
		var count = finiteNumber(rooms[name], null);
		if (count === null || count < 0) continue;
		result[name] = Math.floor(count);
	}
	return result;
}

function countRoomPlayers(rooms) {
	var total = 0;
	for (var name in rooms) {
		if (Object.prototype.hasOwnProperty.call(rooms, name)) total += rooms[name];
	}
	return total;
}

function sanitizeRecentEvents(events) {
	var source = Array.isArray(events) ? events.slice(-MAX_RECENT_EVENTS) : [];
	var result = [];
	for (var k = 0; k < source.length; k++) {
		var event = source[k];
		if (!event || typeof event !== "object") continue;
		var type = textValue(event.type, 40);
		var message = textValue(event.message, 240);
		if (!type && !message) continue;
		result.push({
			at: Math.max(0, finiteNumber(event.at, 0)),
			type: type,
			message: message
		});
	}
	return result;
}

function sanitizeRuntimeSettingsMetrics(raw) {
	var source = raw && typeof raw === "object" ? raw : {};
	return {
		loaded: booleanValue(source.loaded),
		lastSuccessAt: Math.max(0, finiteNumber(source.lastSuccessAt, 0)),
		lastError: textValue(source.lastError, 160),
		fetchCount: Math.max(0, finiteNumber(source.fetchCount, 0)),
		successCount: Math.max(0, finiteNumber(source.successCount, 0)),
		failureCount: Math.max(0, finiteNumber(source.failureCount, 0)),
		refreshIntervalMs: Math.max(0, finiteNumber(source.refreshIntervalMs, 0)),
		retryIntervalMs: Math.max(0, finiteNumber(source.retryIntervalMs, 0)),
		settings: pickNumbers(source.settings, RUNTIME_SETTING_KEYS)
	};
}

function sanitizeLoadBalancerStatus(raw, now) {
	var source = raw && typeof raw === "object" ? raw : {};
	var rawMetrics = source.metrics && typeof source.metrics === "object" ? source.metrics : {};
	var rawServers = Array.isArray(source.servers) ? source.servers : [];
	var servers = [];
	for (var k = 0; k < rawServers.length; k++) {
		var server = rawServers[k];
		if (!server || typeof server !== "object") continue;
		var rooms = sanitizeRooms(server.rooms);
		var lastUpdate = finiteNumber(server.lastUpdate, null);
		var ageMs = lastUpdate === null ? null : Math.max(0, now - lastUpdate);
		servers.push({
			url: textValue(server.url, 255),
			rooms: rooms,
			players: countRoomPlayers(rooms),
			roomCount: Object.keys(rooms).length,
			load: finiteNumber(server.load, 0),
			overloaded: booleanValue(server.overloaded),
			lastUpdate: lastUpdate,
			lastHeartbeatAgeMs: ageMs,
			stale: ageMs === null ? true : ageMs > STALE_SERVER_MS
		});
	}
	return {
		at: finiteNumber(rawMetrics.at, now),
		servers: servers,
		staleRegistrations: servers.filter(function (server) { return server.stale; }).length,
		metrics: {
			placement: pickNumbers(rawMetrics.placement, PLACEMENT_KEYS),
			entitlements: pickNumbers(rawMetrics.entitlements, ENTITLEMENT_CACHE_KEYS),
			handoff: pickNumbers(rawMetrics.handoff, HANDOFF_KEYS),
			registry: pickNumbers(rawMetrics.registry, REGISTRY_KEYS),
			runtimeSettings: sanitizeRuntimeSettingsMetrics(rawMetrics.runtimeSettings)
		},
		recentEvents: sanitizeRecentEvents(rawMetrics.recentEvents)
	};
}

function sanitizeConnectionAccounts(accounts) {
	var result = [];
	if (!Array.isArray(accounts)) return result;
	for (var k = 0; k < accounts.length && result.length < 100; k++) {
		var account = accounts[k];
		if (!account || typeof account !== "object") continue;
		var rawId = account.id;
		if (typeof rawId === "number" && isFinite(rawId)) rawId = String(rawId);
		var id = textValue(rawId, 64);
		if (!id) continue;
		result.push({
			id: id,
			name: textValue(account.name, 64)
		});
	}
	return result;
}

function sanitizeActiveConnections(raw) {
	var source = raw && typeof raw === "object" ? raw : {};
	var accounts = sanitizeConnectionAccounts(source.accounts);
	var ips = [];
	if (Array.isArray(source.ips)) {
		for (var k = 0; k < source.ips.length && ips.length < 200; k++) {
			var item = source.ips[k];
			if (!item || typeof item !== "object") continue;
			var ip = textValue(item.ip, 64);
			if (!ip) continue;
			var ipAccounts = sanitizeConnectionAccounts(item.accounts);
			var rooms = [];
			if (Array.isArray(item.rooms)) {
				for (var r = 0; r < item.rooms.length && rooms.length < 50; r++) {
					var room = item.rooms[r];
					if (!room || typeof room !== "object") continue;
					var roomName = textValue(room.room, 128);
					if (!roomName) continue;
					rooms.push({
						room: roomName,
						connections: Math.max(0, Math.floor(finiteNumber(room.connections, 0)))
					});
				}
			}
			ips.push({
				ip: ip,
				connections: Math.max(0, Math.floor(finiteNumber(item.connections, 0))),
				authenticated: Math.max(0, Math.floor(finiteNumber(item.authenticated, 0))),
				guests: Math.max(0, Math.floor(finiteNumber(item.guests, 0))),
				accounts: ipAccounts,
				rooms: rooms,
				earliestConnectedAt: Math.max(0, finiteNumber(item.earliestConnectedAt, 0))
			});
		}
	}
	var roomList = [];
	if (Array.isArray(source.rooms)) {
		for (var ri = 0; ri < source.rooms.length && roomList.length < 100; ri++) {
			var roomItem = source.rooms[ri];
			if (!roomItem || typeof roomItem !== "object") continue;
			var roomTitle = textValue(roomItem.room, 128);
			if (!roomTitle) continue;
			roomList.push({
				room: roomTitle,
				sockets: Math.max(0, Math.floor(finiteNumber(roomItem.sockets, 0))),
				accounts: Math.max(0, Math.floor(finiteNumber(roomItem.accounts, 0))),
				guests: Math.max(0, Math.floor(finiteNumber(roomItem.guests, 0))),
				uniqueIps: Math.max(0, Math.floor(finiteNumber(roomItem.uniqueIps, 0)))
			});
		}
	}
	return {
		activeSockets: Math.max(0, Math.floor(finiteNumber(source.activeSockets, 0))),
		activeRooms: Math.max(0, Math.floor(finiteNumber(source.activeRooms, 0))),
		uniqueIps: Math.max(0, Math.floor(finiteNumber(source.uniqueIps, 0))),
		uniqueAccounts: Math.max(0, Math.floor(finiteNumber(source.uniqueAccounts, 0))),
		guestSockets: Math.max(0, Math.floor(finiteNumber(source.guestSockets, 0))),
		authenticatedSockets: Math.max(0, Math.floor(finiteNumber(source.authenticatedSockets, 0))),
		accounts: accounts,
		ips: ips,
		rooms: roomList,
		ipsTruncated: booleanValue(source.ipsTruncated),
		roomsTruncated: booleanValue(source.roomsTruncated)
	};
}

function sanitizeRealtimeMetrics(raw) {
	var source = raw && typeof raw === "object" ? raw : {};
	var metrics = source.metrics && typeof source.metrics === "object" ? source.metrics : {};
	var overload = metrics.overload && typeof metrics.overload === "object" ? metrics.overload : {};
	var result = pickNumbers(metrics, REALTIME_TOP_KEYS);
	result.activeConnections = sanitizeActiveConnections(metrics.activeConnections);
	result.outdatedClients = pickNumbers(metrics.outdatedClients, REALTIME_OUTDATED_KEYS);
	result.ppb = pickNumbers(metrics.ppb, REALTIME_PPB_KEYS);
	result.roomCleanup = pickNumbers(metrics.roomCleanup, REALTIME_CLEANUP_KEYS);
	result.roomProtection = pickNumbers(metrics.roomProtection, REALTIME_ROOM_PROTECTION_KEYS);
	result.entitlements = pickNumbers(metrics.entitlements, REALTIME_ENTITLEMENT_KEYS);
	result.overload = pickNumbers(overload, REALTIME_OVERLOAD_NUMBER_KEYS);
	result.overload.active = booleanValue(overload.active);
	result.overload.reason = textValue(overload.reason, 60);
	result.eventLoopLagMs = pickNumbers(metrics.eventLoopLagMs, REALTIME_LAG_KEYS);
	result.memoryMB = pickNumbers(metrics.memoryMB, REALTIME_MEMORY_KEYS);
	result.runtimeSettings = sanitizeRuntimeSettingsMetrics(metrics.runtimeSettings);
	return result;
}

function sanitizeImageStatus(raw) {
	var source = raw && typeof raw === "object" ? raw : {};
	return {
		uptimeMs: finiteNumber(source.uptimeMs, 0),
		chunkCache: pickNumbers(source.chunkCache, IMAGE_CACHE_KEYS)
	};
}

function parseHostPort(value) {
	var text = textValue(value, 300).trim();
	if (!text) return null;
	var match = text.match(/^(?:https?:\/\/)?(\[[0-9a-fA-F:]+\]|[a-z0-9._-]+)(?::(\d+))?$/i);
	if (!match) return null;
	var hostname = match[1].replace(/^\[/, "").replace(/\]$/, "");
	var port = match[2] ? Number(match[2]) : 443;
	if (!hostname || !isFinite(port) || port <= 0 || port > 65535) return null;
	return { hostname: hostname, port: port };
}

function toMB(bytes) {
	return Math.round((finiteNumber(bytes, 0) / 1024 / 1024) * 100) / 100;
}

function AdminObservability(options) {
	options = options || {};
	this.config = options.config || {};
	this.https = options.https || https;
	this.now = typeof options.now === "function" ? options.now : function () { return Date.now(); };
	this.getSessions = typeof options.getSessions === "function" ? options.getSessions : function () { return []; };
	this.processRef = options.process || (typeof process !== "undefined" ? process : null);
	this.timeoutMs = finiteNumber(options.timeoutMs, STATUS_TIMEOUT_MS);
	if (this.timeoutMs < 100) this.timeoutMs = 100;
}

AdminObservability.prototype.requestJson = function requestJson(requestOptions, callback) {
	var self = this;
	var done = false;
	var req;
	function finish(err, data) {
		if (done) return;
		done = true;
		callback(err, data);
	}
	var options = {
		hostname: requestOptions.hostname,
		port: requestOptions.port,
		method: requestOptions.method || "GET",
		path: requestOptions.path,
		rejectUnauthorized: requestOptions.rejectUnauthorized
	};
	if (requestOptions.servername) options.servername = requestOptions.servername;
	if (requestOptions.ca) options.ca = requestOptions.ca;
	try {
		req = this.https.request(options, function (res) {
			var body = "";
			var size = 0;
			res.on("data", function (chunk) {
				if (done) return;
				size += chunk.length;
				if (size > MAX_RESPONSE_BYTES) {
					finish(new Error("Response was too large"));
					if (req && typeof req.destroy === "function") {
						try { req.destroy(); } catch (e) {}
					}
					return;
				}
				body += chunk;
			});
			res.on("end", function () {
				if (done) return;
				if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
					finish(new Error("HTTP " + res.statusCode));
					return;
				}
				var parsed;
				try {
					parsed = JSON.parse(body);
				} catch (e) {
					finish(new Error("Invalid JSON response"));
					return;
				}
				if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
					finish(new Error("Invalid response"));
					return;
				}
				if (Object.prototype.hasOwnProperty.call(parsed, "error") && parsed.error) {
					finish(new Error(textValue(String(parsed.error), 160) || "Service returned an error"));
					return;
				}
				finish(null, parsed);
			});
			res.on("error", function (e) {
				finish(new Error(errorText(e)));
			});
		});
	} catch (e) {
		finish(new Error(errorText(e)));
		return;
	}
	req.on("error", function (e) {
		finish(new Error(errorText(e)));
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(this.timeoutMs, function () {
			finish(new Error("Request timed out"));
			if (typeof req.destroy === "function") {
				try { req.destroy(); } catch (e) {}
			}
		});
	}
	req.end();
};

AdminObservability.prototype.fetchLoadBalancer = function fetchLoadBalancer(callback) {
	var self = this;
	var service = (this.config.service && this.config.service.loadbalancer) || {};
	var password = service.password && service.password.status;
	if (!service.host || !service.port || !password) {
		callback({ ok: false, latencyMs: 0, error: "Load balancer status is not configured." });
		return;
	}
	var started = this.now();
	this.requestJson(InternalTls.internalTlsOptions(this.config, "loadbalancer", {
		hostname: service.host,
		port: Number(service.port),
		path: "/status?pass=" + encodeURIComponent(password)
	}), function (err, raw) {
		var latencyMs = Math.max(0, self.now() - started);
		if (err) {
			callback({ ok: false, latencyMs: latencyMs, error: errorText(err) });
			return;
		}
		callback({
			ok: true,
			latencyMs: latencyMs,
			data: sanitizeLoadBalancerStatus(raw, self.now())
		});
	});
};

AdminObservability.prototype.fetchImageServer = function fetchImageServer(callback) {
	var self = this;
	var service = (this.config.service && this.config.service.image) || {};
	var drawcode = service.password && service.password.draw;
	if (!service.host || !service.port || !drawcode) {
		callback({ ok: false, latencyMs: 0, error: "Image server status is not configured." });
		return;
	}
	var started = this.now();
	this.requestJson(InternalTls.internalTlsOptions(this.config, "image", {
		hostname: service.host,
		port: Number(service.port),
		path: "/status?drawcode=" + encodeURIComponent(drawcode)
	}), function (err, raw) {
		var latencyMs = Math.max(0, self.now() - started);
		if (err) {
			callback({ ok: false, latencyMs: latencyMs, error: errorText(err) });
			return;
		}
		callback({
			ok: true,
			latencyMs: latencyMs,
			data: sanitizeImageStatus(raw)
		});
	});
};

AdminObservability.prototype.fetchRealtimeServer = function fetchRealtimeServer(serverUrl, statusPass, callback) {
	var self = this;
	var target = parseHostPort(serverUrl);
	if (!target) {
		callback({ url: textValue(serverUrl, 255), ok: false, latencyMs: 0, error: "Invalid realtime server URL." });
		return;
	}
	if (!statusPass) {
		callback({ url: textValue(serverUrl, 255), ok: false, latencyMs: 0, error: "Realtime status password is not configured." });
		return;
	}
	var started = this.now();
	this.requestJson(InternalTls.internalTlsOptions(this.config, null, {
		hostname: target.hostname,
		port: target.port,
		path: "/status?pass=" + encodeURIComponent(statusPass),
		servername: target.hostname
	}), function (err, raw) {
		var latencyMs = Math.max(0, self.now() - started);
		if (err) {
			callback({ url: textValue(serverUrl, 255), ok: false, latencyMs: latencyMs, error: errorText(err) });
			return;
		}
		callback({
			url: textValue(serverUrl, 255),
			ok: true,
			latencyMs: latencyMs,
			metrics: sanitizeRealtimeMetrics(raw)
		});
	});
};

AdminObservability.prototype.fetchRealtimeServers = function fetchRealtimeServers(loadBalancerResult, callback) {
	var self = this;
	if (!loadBalancerResult || !loadBalancerResult.ok || !loadBalancerResult.data) {
		callback({ ok: false, latencyMs: 0, servers: [], healthyServers: 0, error: "Cannot discover realtime servers without load balancer status." });
		return;
	}
	var registered = loadBalancerResult.data.servers || [];
	if (!registered.length) {
		callback({ ok: false, latencyMs: 0, servers: [], healthyServers: 0, error: "No realtime servers are registered." });
		return;
	}
	var loadBalancerConfig = (this.config.service && this.config.service.loadbalancer) || {};
	var statusPass = loadBalancerConfig.password && loadBalancerConfig.password.status;
	var results = new Array(registered.length);
	var remaining = registered.length;
	var started = this.now();
	for (var k = 0; k < registered.length; k++) {
		(function (index) {
			self.fetchRealtimeServer(registered[index].url, statusPass, function (result) {
				results[index] = result;
				remaining--;
				if (remaining > 0) return;
				var healthy = 0;
				for (var i = 0; i < results.length; i++) {
					if (results[i] && results[i].ok) healthy++;
				}
				callback({
					ok: healthy > 0 && healthy === results.length,
					latencyMs: Math.max(0, self.now() - started),
					servers: results,
					healthyServers: healthy,
					error: healthy === results.length ? "" : (healthy + " of " + results.length + " realtime servers unreachable.")
				});
			});
		})(k);
	}
};

AdminObservability.prototype.buildPlayerSnapshot = function buildPlayerSnapshot() {
	var sessions;
	try {
		sessions = this.getSessions();
	} catch (e) {
		sessions = [];
	}
	if (!Array.isArray(sessions)) sessions = [];
	var seen = Object.create(null);
	var accounts = 0;
	for (var k = 0; k < sessions.length; k++) {
		var session = sessions[k];
		if (!session || (typeof session.id !== "number" && typeof session.id !== "string")) continue;
		var key = String(session.id);
		if (!seen[key]) {
			seen[key] = true;
			accounts++;
		}
	}
	var memory = { rss: 0, heapUsed: 0, heapTotal: 0, external: 0, arrayBuffers: 0 };
	var uptimeMs = 0;
	if (this.processRef) {
		if (typeof this.processRef.memoryUsage === "function") {
			try {
				memory = this.processRef.memoryUsage();
			} catch (e) {}
		}
		if (typeof this.processRef.uptime === "function") {
			try {
				uptimeMs = Math.round(this.processRef.uptime() * 1000);
			} catch (e) {}
		}
	}
	return {
		ok: true,
		uptimeMs: Math.max(0, finiteNumber(uptimeMs, 0)),
		onlineSessions: sessions.length,
		onlineAccounts: accounts,
		memoryMB: {
			rss: toMB(memory.rss),
			heapUsed: toMB(memory.heapUsed),
			heapTotal: toMB(memory.heapTotal),
			external: toMB(memory.external),
			arrayBuffers: toMB(memory.arrayBuffers)
		}
	};
};

AdminObservability.prototype.getSnapshot = function getSnapshot(callback) {
	var self = this;
	var playerServer = this.buildPlayerSnapshot();
	var loadBalancerResult = null;
	var imageResult = null;
	var remaining = 2;
	function maybeFetchRealtime() {
		remaining--;
		if (remaining > 0) return;
		self.fetchRealtimeServers(loadBalancerResult, function (realtimeResult) {
			var degraded = [];
			if (!loadBalancerResult.ok) degraded.push("loadBalancer");
			if (!realtimeResult.ok) degraded.push("realtime");
			if (!imageResult.ok) degraded.push("imageServer");
			callback(null, {
				generatedAt: self.now(),
				overall: degraded.length ? "degraded" : "ok",
				degradedServices: degraded,
				services: {
					playerServer: playerServer,
					loadBalancer: loadBalancerResult,
					realtime: realtimeResult,
					imageServer: imageResult
				}
			});
		});
	}
	this.fetchLoadBalancer(function (result) {
		loadBalancerResult = result;
		maybeFetchRealtime();
	});
	this.fetchImageServer(function (result) {
		imageResult = result;
		maybeFetchRealtime();
	});
};

AdminObservability.sanitizeLoadBalancerStatus = sanitizeLoadBalancerStatus;
AdminObservability.sanitizeRealtimeMetrics = sanitizeRealtimeMetrics;
AdminObservability.sanitizeActiveConnections = sanitizeActiveConnections;
AdminObservability.sanitizeRuntimeSettingsMetrics = sanitizeRuntimeSettingsMetrics;
AdminObservability.sanitizeImageStatus = sanitizeImageStatus;
AdminObservability.sanitizeRecentEvents = sanitizeRecentEvents;

module.exports = AdminObservability;
