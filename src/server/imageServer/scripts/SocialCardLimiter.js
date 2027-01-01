"use strict";

var RateLimiter = require("../../../common/RateLimiter.js");

function getClientIp(req) {
	var remote = req && req.connection && req.connection.remoteAddress;
	if (!remote && req && req.socket) remote = req.socket.remoteAddress;
	if (!remote) return "unknown";
	var isLoopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
	if (isLoopback && req.headers && typeof req.headers["x-real-ip"] === "string") {
		var forwarded = req.headers["x-real-ip"].split(",")[0].trim();
		if (forwarded && forwarded.length <= 64 && !/[\u0000-\u001f\u007f]/.test(forwarded)) {
			return forwarded;
		}
	}
	return remote;
}

function createEndpointLimiters(options) {
	options = options || {};
	var windowMs = options.windowMs > 0 ? options.windowMs : 60 * 1000;
	var perIp = new RateLimiter({
		windowMs: windowMs,
		max: options.perIpMax > 0 ? options.perIpMax : 20,
		maxBuckets: options.maxBuckets > 0 ? options.maxBuckets : 10000
	});
	var global = new RateLimiter({
		windowMs: windowMs,
		max: options.globalMax > 0 ? options.globalMax : 120,
		maxBuckets: 1
	});
	return {
		perIp: perIp,
		global: global,
		check: function check(req, now) {
			var timestamp = typeof now === "number" && isFinite(now) ? now : Date.now();
			var ipResult = perIp.check(getClientIp(req), timestamp);
			if (!ipResult.allowed) return { allowed: false, retryAfterMs: ipResult.retryAfterMs, scope: "ip" };
			var globalResult = global.check("all", timestamp);
			if (!globalResult.allowed) return { allowed: false, retryAfterMs: globalResult.retryAfterMs, scope: "global" };
			return { allowed: true, retryAfterMs: 0, scope: "" };
		}
	};
}

function createSocialCardLimiters(options) {
	options = options || {};
	return createEndpointLimiters({
		windowMs: options.windowMs,
		perIpMax: options.perIpMax > 0 ? options.perIpMax : 20,
		globalMax: options.globalMax > 0 ? options.globalMax : 120,
		maxBuckets: options.maxBuckets
	});
}

function createRandomDrawingLimiters(options) {
	options = options || {};
	return createEndpointLimiters({
		windowMs: options.windowMs,
		perIpMax: options.perIpMax > 0 ? options.perIpMax : 30,
		globalMax: options.globalMax > 0 ? options.globalMax : 180,
		maxBuckets: options.maxBuckets
	});
}

module.exports = {
	getClientIp: getClientIp,
	createEndpointLimiters: createEndpointLimiters,
	createSocialCardLimiters: createSocialCardLimiters,
	createRandomDrawingLimiters: createRandomDrawingLimiters
};
