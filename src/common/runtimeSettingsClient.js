"use strict";

var https = require("https");
var runtimeSettings = require("./runtimeSettings.js");

function RuntimeSettingsClient(options) {
	options = options || {};
	this.host = options.host;
	this.port = options.port;
	this.key = options.key;
	this.rejectUnauthorized = options.rejectUnauthorized;
	this.servername = options.servername;
	this.ca = options.ca;
	this.https = options.https || https;
	this.now = typeof options.now === "function" ? options.now : function () { return Date.now(); };
	this.timeoutMs = options.timeoutMs > 0 ? options.timeoutMs : 3000;
	this.refreshIntervalMs = options.refreshIntervalMs > 0 ? options.refreshIntervalMs : 30000;
	this.retryIntervalMs = options.retryIntervalMs > 0 ? options.retryIntervalMs : 5000;
	this.log = typeof options.log === "function" ? options.log : console.log;
	this.current = runtimeSettings.toRuntime(runtimeSettings.normalize({}));
	this.loaded = false;
	this.lastSuccessAt = 0;
	this.lastError = "";
	this.fetchCount = 0;
	this.successCount = 0;
	this.failureCount = 0;
	this.timer = null;
	this.refreshing = false;
	this.loggedFailure = false;
	this.waiters = null;
	this.stopped = false;
}

RuntimeSettingsClient.prototype.get = function get() {
	var copy = {};
	for (var key in this.current) {
		if (Object.prototype.hasOwnProperty.call(this.current, key)) copy[key] = this.current[key];
	}
	return copy;
};

RuntimeSettingsClient.prototype.getMetrics = function getMetrics() {
	return {
		loaded: this.loaded,
		lastSuccessAt: this.lastSuccessAt,
		lastError: this.lastError,
		fetchCount: this.fetchCount,
		successCount: this.successCount,
		failureCount: this.failureCount,
		refreshIntervalMs: this.refreshIntervalMs,
		retryIntervalMs: this.retryIntervalMs,
		settings: this.get()
	};
};

RuntimeSettingsClient.prototype.start = function start() {
	this.stopped = false;
	if (!this.timer && !this.refreshing) this.refresh();
};

RuntimeSettingsClient.prototype.stop = function stop() {
	this.stopped = true;
	if (this.timer) {
		clearTimeout(this.timer);
		this.timer = null;
	}
};

RuntimeSettingsClient.prototype.scheduleNext = function scheduleNext(success) {
	if (this.stopped) return;
	var self = this;
	if (this.timer) clearTimeout(this.timer);
	var delay = success ? this.refreshIntervalMs : this.retryIntervalMs;
	this.timer = setTimeout(function () {
		self.timer = null;
		if (!self.stopped) self.refresh();
	}, delay);
	if (this.timer && typeof this.timer.unref === "function") this.timer.unref();
};

RuntimeSettingsClient.prototype.refresh = function refresh(callback) {
	if (typeof callback === "function") {
		if (!this.waiters) this.waiters = [];
		this.waiters.push(callback);
	}
	if (this.refreshing) return;
	if (!this.host || !this.port || !this.key) {
		this.failureCount++;
		this.lastError = "Runtime settings source is not configured.";
		this.flushWaiters(new Error(this.lastError));
		this.scheduleNext(false);
		return;
	}
	var self = this;
	this.refreshing = true;
	this.fetchCount++;
	var finished = false;
	var req;
	function finish(err) {
		if (finished) return;
		finished = true;
		self.refreshing = false;
		if (err) {
			self.failureCount++;
			self.lastError = err && err.message ? err.message.slice(0, 160) : "Could not load runtime settings.";
			if (!self.loggedFailure) {
				self.loggedFailure = true;
				self.log("[RUNTIME SETTINGS] Using last known/default values: " + self.lastError);
			}
			self.flushWaiters(new Error(self.lastError));
			self.scheduleNext(false);
			return;
		}
		self.loaded = true;
		self.successCount++;
		self.lastSuccessAt = self.now();
		self.lastError = "";
		if (self.loggedFailure) {
			self.loggedFailure = false;
			self.log("[RUNTIME SETTINGS] Loaded updated runtime settings");
		}
		self.flushWaiters(null);
		self.scheduleNext(true);
	}
	try {
		var requestOptions = {
			hostname: this.host,
			port: Number(this.port),
			method: "GET",
			path: "/getsettings?key=" + encodeURIComponent(this.key),
			rejectUnauthorized: this.rejectUnauthorized
		};
		if (this.servername) requestOptions.servername = this.servername;
		if (this.ca) requestOptions.ca = this.ca;
		req = this.https.request(requestOptions, function (res) {
			var body = "";
			var size = 0;
			res.on("data", function (chunk) {
				if (finished) return;
				size += chunk.length;
				if (size > 64 * 1024) {
					finish(new Error("Runtime settings response was too large."));
					if (req && typeof req.destroy === "function") {
						try { req.destroy(); } catch (e) {}
					}
					return;
				}
				body += chunk;
			});
			res.on("end", function () {
				if (finished) return;
				if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
					finish(new Error("HTTP " + res.statusCode));
					return;
				}
				var parsed;
				try {
					parsed = JSON.parse(body);
				} catch (e) {
					finish(new Error("Invalid runtime settings JSON."));
					return;
				}
				if (!parsed || typeof parsed !== "object" || parsed.error || !parsed.settings || typeof parsed.settings !== "object") {
					finish(new Error("Invalid runtime settings response."));
					return;
				}
				self.current = runtimeSettings.toRuntime(runtimeSettings.normalize(parsed.settings));
				finish(null);
			});
			res.on("error", function (e) {
				finish(new Error(e && e.message ? e.message : "Runtime settings response error."));
			});
		});
	} catch (e) {
		finish(new Error(e && e.message ? e.message : "Runtime settings request failed."));
		return;
	}
	req.on("error", function (e) {
		finish(new Error(e && e.message ? e.message : "Runtime settings request failed."));
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(this.timeoutMs, function () {
			finish(new Error("Runtime settings request timed out."));
			if (typeof req.destroy === "function") {
				try { req.destroy(); } catch (e) {}
			}
		});
	}
	req.end();
};

RuntimeSettingsClient.prototype.flushWaiters = function flushWaiters(err) {
	var waiters = this.waiters || [];
	this.waiters = null;
	for (var k = 0; k < waiters.length; k++) {
		try { waiters[k](err); } catch (e) {}
	}
};

module.exports = RuntimeSettingsClient;
