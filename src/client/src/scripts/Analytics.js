/*
	Privacy-friendly first-party analytics.

	No cookies, localStorage identifiers, user ids or IP addresses are sent.
	Events are batched and posted to the player server's /analytics/events
	endpoint, which stores only daily aggregate counters. The legacy ga()
	shim maps existing pageview/event call sites to the same queue.
*/

(function (window) {
	"use strict";

	var endpoint = "";
	var queue = [];
	var currentPage = "/";
	var sourceReported = false;
	var disabled = false;
	var flushTimer = null;
	var sending = false;
	var sentOnce = {};
	var MAX_QUEUE = 200;
	var BATCH_SIZE = 50;
	var FLUSH_DELAY_MS = 5000;

	function getNavigator() {
		return window.navigator || (typeof navigator !== "undefined" ? navigator : null);
	}

	function isDoNotTrack() {
		var nav = getNavigator();
		if (!nav) return false;
		if (nav.doNotTrack === "1" || nav.doNotTrack === "yes" || nav.msDoNotTrack === "1") return true;
		if (nav.globalPrivacyControl === true) return true;
		return window.doNotTrack === "1" || window.doNotTrack === "yes";
	}

	function getLocationPath() {
		try {
			return (window.location && window.location.pathname) || "/";
		} catch (e) {
			return "/";
		}
	}

	function getReferrerHost() {
		try {
			var doc = window.document || (typeof document !== "undefined" ? document : null);
			var ref = doc && doc.referrer ? String(doc.referrer) : "";
			if (!ref) return "";
			var host = "";
			var parser = typeof URL === "function" ? URL : (window.URL || null);
			if (parser) {
				var parsed = new parser(ref);
				host = parsed.hostname || "";
			} else {
				var match = /^[a-z][a-z0-9+.-]*:\/\/([^\/?#:]+)/i.exec(ref);
				host = match ? match[1] : "";
			}
			var ownHost = (window.location && window.location.hostname) || "";
			if (!host || host.toLowerCase() === ownHost.toLowerCase()) return "";
			return host;
		} catch (e) {
			return "";
		}
	}

	function scheduleFlush() {
		if (flushTimer || typeof setTimeout !== "function") return;
		flushTimer = setTimeout(function () {
			flushTimer = null;
			flush();
		}, FLUSH_DELAY_MS);
		if (flushTimer && typeof flushTimer.unref === "function") flushTimer.unref();
	}

	function finishSend() {
		sending = false;
		if (queue.length) scheduleFlush();
	}

	function flush() {
		if (sending || !queue.length) return;
		if (disabled || !endpoint) {
			if (disabled) queue = [];
			return;
		}
		var batch = queue.splice(0, BATCH_SIZE);
		var body = JSON.stringify({ events: batch });
		sending = true;
		var done = false;
		function finish() {
			if (done) return;
			done = true;
			finishSend();
		}

		var nav = getNavigator();
		if (nav && typeof nav.sendBeacon === "function") {
			try {
				var payload = body;
				if (typeof Blob === "function") {
					payload = new Blob([body], { type: "text/plain;charset=UTF-8" });
				}
				if (nav.sendBeacon(endpoint, payload)) {
					finish();
					return;
				}
			} catch (e) {
				// Fall through to fetch or drop silently.
			}
		}

		if (typeof fetch === "function") {
			try {
				fetch(endpoint, {
					method: "POST",
					mode: "cors",
					credentials: "omit",
					keepalive: true,
					headers: { "Content-Type": "text/plain;charset=UTF-8" },
					body: body
				}).then(finish, finish);
				return;
			} catch (e) {
				// Fall through and drop silently.
			}
		}
		finish();
	}

	function enqueue(event) {
		if (disabled || !endpoint) return;
		if (queue.length >= MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE + 1);
		queue.push(event);
		scheduleFlush();
	}

	function trackPageview(path) {
		if (disabled || !endpoint) return;
		var event = {
			type: "pageview",
			path: String(path || currentPage || getLocationPath() || "/")
		};
		if (!sourceReported) {
			sourceReported = true;
			var host = getReferrerHost();
			if (host) event.referrerHost = host;
		}
		enqueue(event);
	}

	function trackEvent(category, action) {
		if (disabled || !endpoint) return;
		var name = String(category || "").trim() + ":" + String(action || "").trim();
		if (name === ":") return;
		enqueue({ type: "event", name: name });
	}

	function trackConversion(name) {
		name = String(name || "").trim();
		if (!name) return;
		var key = "conversion:" + name;
		if (sentOnce[key]) return;
		sentOnce[key] = true;
		trackEvent("conversion", name);
	}

	function init(options) {
		options = options || {};
		endpoint = typeof options.endpoint === "string" ? options.endpoint : "";
		disabled = isDoNotTrack();
		if (disabled) {
			queue = [];
			return;
		}
		if (!endpoint) return;
		var doc = window.document || (typeof document !== "undefined" ? document : null);
		if (doc && typeof doc.addEventListener === "function" && !doc.__anondrawAnalyticsFlush) {
			doc.__anondrawAnalyticsFlush = true;
			doc.addEventListener("visibilitychange", function () {
				if (doc.hidden) flush();
			});
		}
		if (typeof window.addEventListener === "function" && !window.__anondrawAnalyticsFlush) {
			window.__anondrawAnalyticsFlush = true;
			window.addEventListener("pagehide", flush);
		}
	}

	var Analytics = {
		init: init,
		flush: flush,
		trackPageview: trackPageview,
		trackEvent: trackEvent,
		trackConversion: trackConversion,
		getEndpoint: function () { return endpoint; },
		isDisabled: function () { return disabled; }
	};

	window.Analytics = Analytics;

	// Backwards-compatible Universal Analytics-style calls used across the client.
	window.ga = function () {
		var args = Array.prototype.slice.call(arguments);
		var command = args[0];
		if (command === "set" && args[1] === "page") {
			currentPage = String(args[2] || "/");
			return;
		}
		if (command === "send") {
			if (args[1] === "pageview") {
				trackPageview(currentPage || getLocationPath());
				return;
			}
			if (args[1] === "event") {
				var category = args[2];
				var action = args[3];
				if (String(category || "").toLowerCase() === "conversion") trackConversion(action);
				else trackEvent(category, action);
			}
		}
	};
})(window);
