"use strict";

var https = require("https");

var GUEST_ENTITLEMENTS = {
	authenticated: false,
	memberlevel: 0,
	premium: false,
	capacityBypass: false
};

function isInvalidSessionError(message) {
	return message === "No such session" ||
		message === "User not logged in!" ||
		message === "You are not logged in!";
}

function PlayerEntitlements(options) {
	options = options || {};
	this.host = options.host;
	this.port = options.port;
	this.rejectUnauthorized = options.rejectUnauthorized;
	this.servername = options.servername;
	this.ca = options.ca;
	this.request = options.request || https.request;
	this.now = typeof options.now === "function" ? options.now : function () { return Date.now(); };
	this.ttlMs = options.ttlMs > 0 ? options.ttlMs : 15000;
	this.invalidTtlMs = options.invalidTtlMs > 0 ? options.invalidTtlMs : 5000;
	this.timeoutMs = options.timeoutMs > 0 ? options.timeoutMs : 3000;
	this.maxEntries = options.maxEntries > 0 ? options.maxEntries : 1000;
	this.cache = new Map();
	this.pending = new Map();
	this.metrics = {
		requests: 0,
		guestRequests: 0,
		cacheHits: 0,
		cacheMisses: 0,
		coalesced: 0,
		upstreamRequests: 0,
		upstreamSuccesses: 0,
		upstreamErrors: 0,
		invalidSessions: 0,
		queueFullErrors: 0
	};
}

PlayerEntitlements.prototype.getMetrics = function getMetrics() {
	var metrics = this.metrics;
	return {
		at: this.now(),
		requests: metrics.requests,
		guestRequests: metrics.guestRequests,
		cacheHits: metrics.cacheHits,
		cacheMisses: metrics.cacheMisses,
		coalesced: metrics.coalesced,
		upstreamRequests: metrics.upstreamRequests,
		upstreamSuccesses: metrics.upstreamSuccesses,
		upstreamErrors: metrics.upstreamErrors,
		invalidSessions: metrics.invalidSessions,
		queueFullErrors: metrics.queueFullErrors,
		cacheEntries: this.cache.size,
		pendingEntries: this.pending.size,
		maxEntries: this.maxEntries,
		ttlMs: this.ttlMs,
		invalidTtlMs: this.invalidTtlMs,
		timeoutMs: this.timeoutMs
	};
};

PlayerEntitlements.prototype.get = function get(uKey, callback) {
	if (typeof callback !== "function") callback = function () {};
	this.metrics.requests++;
	if (typeof uKey !== "string" || !uKey || uKey.length > 256) {
		this.metrics.guestRequests++;
		callback(null, GUEST_ENTITLEMENTS);
		return;
	}

	var now = this.now();
	var cached = this.cache.get(uKey);
	if (cached) {
		if (cached.expiresAt > now) {
			this.metrics.cacheHits++;
			callback(null, cached.value);
			return;
		}
		this.cache.delete(uKey);
	}

	var waiting = this.pending.get(uKey);
	if (waiting) {
		this.metrics.coalesced++;
		waiting.push(callback);
		return;
	}
	if (this.pending.size >= this.maxEntries) {
		this.metrics.queueFullErrors++;
		callback(new Error("Player server entitlement lookup queue is full."));
		return;
	}

	this.metrics.cacheMisses++;
	this.metrics.upstreamRequests++;
	this.pending.set(uKey, [callback]);
	this.fetchEntitlements(uKey);
};

PlayerEntitlements.prototype.store = function store(uKey, value, ttlMs) {
	var now = this.now();
	this.cache.delete(uKey);
	this.cache.set(uKey, {
		expiresAt: now + (ttlMs > 0 ? ttlMs : this.ttlMs),
		value: value
	});
	while (this.cache.size > this.maxEntries) {
		var oldestKey = this.cache.keys().next().value;
		if (oldestKey === undefined) break;
		this.cache.delete(oldestKey);
	}
};

PlayerEntitlements.prototype.fetchEntitlements = function fetchEntitlements(uKey) {
	var self = this;
	var finished = false;
	var timeoutMs = this.timeoutMs;

	function finish(err, value, ttlMs) {
		if (finished) return;
		finished = true;
		var waiting = self.pending.get(uKey) || [];
		self.pending.delete(uKey);
		if (err) {
			self.metrics.upstreamErrors++;
		} else if (value) {
			self.store(uKey, value, ttlMs);
			if (value.authenticated === true) self.metrics.upstreamSuccesses++;
		}
		for (var k = 0; k < waiting.length; k++) {
			try {
				waiting[k](err || null, value || null);
			} catch (callbackErr) {
				console.log("[ENTITLEMENTS][CALLBACK ERROR]", callbackErr && callbackErr.message ? callbackErr.message : callbackErr);
			}
		}
	}

	if (typeof this.request !== "function") {
		finish(new Error("Player server entitlement request is unavailable."));
		return;
	}

	var req;
	try {
		var requestOptions = {
			hostname: this.host,
			port: this.port,
			method: "GET",
			path: "/getmemberlevel?uKey=" + encodeURIComponent(uKey),
			rejectUnauthorized: this.rejectUnauthorized
		};
		if (this.servername) requestOptions.servername = this.servername;
		if (this.ca) requestOptions.ca = this.ca;
		req = this.request(requestOptions, function (res) {
			var body = "";
			res.on("data", function (chunk) {
				if (body.length > 64 * 1024) return;
				body += chunk;
			});
			res.on("error", function (err) {
				finish(err instanceof Error ? err : new Error(String(err)));
			});
			res.on("end", function () {
				if (res.statusCode && res.statusCode !== 200) {
					finish(new Error("Player server returned HTTP " + res.statusCode + "."));
					return;
				}

				var parsed;
				try {
					parsed = JSON.parse(body);
				} catch (e) {
					finish(new Error("Invalid response from player server."));
					return;
				}
				if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
					finish(new Error("Invalid response from player server."));
					return;
				}

				var responseError = parsed.error || parsed.err;
				if (responseError) {
					if (isInvalidSessionError(responseError)) {
						self.metrics.invalidSessions++;
						finish(null, GUEST_ENTITLEMENTS, self.invalidTtlMs);
						return;
					}
					finish(new Error(String(responseError)));
					return;
				}

				var memberlevel = Number(parsed.memberlevel) || 0;
				var memberlevelPremium = memberlevel > 0;
				finish(null, {
					authenticated: true,
					memberlevel: memberlevel,
					premium: parsed.premium === true || memberlevelPremium,
					capacityBypass: parsed.capacityBypass === true || Number(parsed.capacityBypass) === 1
				});
			});
		});
	} catch (e) {
		finish(e instanceof Error ? e : new Error(String(e)));
		return;
	}

	req.on("error", function (err) {
		finish(err instanceof Error ? err : new Error(String(err)));
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(timeoutMs, function () {
			var timeoutError = new Error("Player server entitlement lookup timed out.");
			if (typeof req.destroy === "function") req.destroy(timeoutError);
			else finish(timeoutError);
		});
	}
	req.end();
};

PlayerEntitlements.GUEST_ENTITLEMENTS = GUEST_ENTITLEMENTS;

module.exports = PlayerEntitlements;
