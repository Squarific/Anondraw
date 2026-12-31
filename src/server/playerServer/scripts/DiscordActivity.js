"use strict";

var http = require("http");
var https = require("https");

var DEFAULTS = {
	siteUrl: "https://www.anondraw.com/",
	minActivePlayers: 1,
	pollIntervalMs: 60 * 1000,
	confirmPolls: 2,
	minCooldownMs: 6 * 60 * 60 * 1000
};

var STATE_ID = 1;
var REQUEST_TIMEOUT_MS = 10 * 1000;
var MAX_RESPONSE_BYTES = 256 * 1024;
var MAX_WEBHOOK_ERROR_BYTES = 512;

function toPositiveNumber(value, fallback) {
	var number = Number(value);
	if (!isFinite(number) || number <= 0) return fallback;
	return number;
}

function toPositiveInteger(value, fallback) {
	var number = Math.floor(toPositiveNumber(value, fallback));
	return number > 0 ? number : fallback;
}

function toNonNegativeNumber(value, fallback) {
	if (value === null || value === undefined || value === "") return fallback;
	var number = Number(value);
	if (!isFinite(number) || number < 0) return fallback;
	return number;
}

function isPublicDrawingRoom(room) {
	if (typeof room !== "string" || !room) return false;
	if (room.indexOf("private_") === 0) return false;
	if (room.indexOf("game_") === 0 || room.indexOf("private_game_") === 0) return false;
	return true;
}

function countActivePlayers(rooms) {
	if (!rooms || typeof rooms !== "object" || Array.isArray(rooms)) return 0;

	var total = 0;
	Object.keys(rooms).forEach(function (room) {
		if (!isPublicDrawingRoom(room)) return;
		var count = Number(rooms[room]);
		if (isFinite(count) && count > 0) total += Math.floor(count);
	});
	return total;
}

function buildMessage(siteUrl) {
	return "People are drawing on AnonDraw right now - jump in: " + siteUrl;
}

function readResponse(res, options) {
	return new Promise(function (resolve, reject) {
		var limit = options.maxBytes;
		var chunks = [];
		var length = 0;

		res.on("data", function (chunk) {
			if (length >= limit) return;
			var remaining = limit - length;
			var slice = chunk.length > remaining ? chunk.slice(0, remaining) : chunk;
			chunks.push(slice);
			length += slice.length;
		});
		res.on("error", reject);
		res.on("end", function () {
			resolve(Buffer.concat(chunks).toString(options.encoding || "utf8"));
		});
	});
}

function DiscordActivity(options) {
	options = options || {};
	this.webhookUrl = typeof options.webhookUrl === "string" ? options.webhookUrl : "";
	this.siteUrl = options.siteUrl || DEFAULTS.siteUrl;
	this.minActivePlayers = toPositiveInteger(options.minActivePlayers, DEFAULTS.minActivePlayers);
	this.pollIntervalMs = toPositiveNumber(options.pollIntervalMs, DEFAULTS.pollIntervalMs);
	this.confirmPolls = toPositiveInteger(options.confirmPolls, DEFAULTS.confirmPolls);
	this.minCooldownMs = toNonNegativeNumber(options.minCooldownMs, DEFAULTS.minCooldownMs);
	this.database = options.database || null;
	this.loadBalancer = options.loadBalancer || {};
	this.now = options.now || function () { return Date.now(); };
	this.logger = options.logger || console;

	this.fetchRooms = options.fetchRooms || this.fetchRoomsFromLoadBalancer.bind(this);
	this.sendWebhook = options.sendWebhook || this.postDiscordWebhook.bind(this);
	this.loadState = options.loadState || this.loadStateFromDatabase.bind(this);
	this.saveState = options.saveState || this.saveStateToDatabase.bind(this);

	this.state = null;
	this.initialized = false;
	this.activeStreak = 0;
	this.inactiveStreak = 0;
	this.dirty = false;
	this.timer = null;
	this.running = false;
}

DiscordActivity.DEFAULTS = DEFAULTS;
DiscordActivity.countActivePlayers = countActivePlayers;
DiscordActivity.isPublicDrawingRoom = isPublicDrawingRoom;
DiscordActivity.buildMessage = buildMessage;

DiscordActivity.prototype.start = function start() {
	if (this.timer) return;
	var self = this;
	this.tick();
	this.timer = setInterval(function () {
		self.tick();
	}, this.pollIntervalMs);
	if (this.timer.unref) this.timer.unref();
};

DiscordActivity.prototype.stop = function stop() {
	if (this.timer) {
		clearInterval(this.timer);
		this.timer = null;
	}
};

DiscordActivity.prototype.loadStateFromDatabase = function loadStateFromDatabase() {
	var self = this;
	return new Promise(function (resolve, reject) {
		if (!self.database) {
			reject(new Error("No database configured"));
			return;
		}
		self.database.query(
			"SELECT active, pending, last_announced_at FROM discord_activity_state WHERE id = ? LIMIT 1",
			[STATE_ID],
			function (err, rows) {
				if (err) {
					reject(err);
					return;
				}
				if (!rows || !rows.length) {
					resolve(null);
					return;
				}
				var row = rows[0];
				resolve({
					active: !!Number(row.active),
					pending: !!Number(row.pending),
					lastAnnouncedAt: row.last_announced_at === null || row.last_announced_at === undefined
						? null
						: Number(row.last_announced_at)
				});
			}
		);
	});
};

DiscordActivity.prototype.saveStateToDatabase = function saveStateToDatabase(state) {
	var self = this;
	return new Promise(function (resolve, reject) {
		if (!self.database) {
			reject(new Error("No database configured"));
			return;
		}
		var active = state.active ? 1 : 0;
		var pending = state.pending ? 1 : 0;
		var lastAnnouncedAt = state.lastAnnouncedAt === null || state.lastAnnouncedAt === undefined
			? null
			: Number(state.lastAnnouncedAt);
		self.database.query(
			"INSERT INTO discord_activity_state (id, active, pending, last_announced_at) " +
			"VALUES (?, ?, ?, ?) " +
			"ON DUPLICATE KEY UPDATE active = ?, pending = ?, last_announced_at = ?, updated_at = CURRENT_TIMESTAMP",
			[STATE_ID, active, pending, lastAnnouncedAt, active, pending, lastAnnouncedAt],
			function (err) {
				if (err) reject(err);
				else resolve();
			}
		);
	});
};

DiscordActivity.prototype.fetchRoomsFromLoadBalancer = function fetchRoomsFromLoadBalancer() {
	var self = this;
	return new Promise(function (resolve, reject) {
		if (!self.loadBalancer.host || !self.loadBalancer.port) {
			reject(new Error("Load balancer host and port are required"));
			return;
		}
		var req = https.request({
			hostname: self.loadBalancer.host,
			port: self.loadBalancer.port,
			path: "/getrooms",
			method: "GET",
			rejectUnauthorized: self.loadBalancer.rejectUnauthorized
		}, function (res) {
			readResponse(res, { maxBytes: MAX_RESPONSE_BYTES }).then(function (body) {
				if (res.statusCode !== 200) {
					reject(new Error("Load balancer returned HTTP " + res.statusCode));
					return;
				}
				var data;
				try {
					data = JSON.parse(body);
				} catch (e) {
					reject(new Error("Invalid JSON from load balancer"));
					return;
				}
				if (!data || data.error) {
					reject(new Error("Load balancer error: " + ((data && data.error) || "empty response")));
					return;
				}
				if (!data.rooms || typeof data.rooms !== "object" || Array.isArray(data.rooms)) {
					reject(new Error("Load balancer returned invalid rooms"));
					return;
				}
				resolve(data.rooms);
			}, reject);
		});
		req.setTimeout(REQUEST_TIMEOUT_MS, function () {
			req.destroy(new Error("Load balancer request timed out"));
		});
		req.on("error", reject);
		req.end();
	});
};

DiscordActivity.prototype.postDiscordWebhook = function postDiscordWebhook(content) {
	var self = this;
	return new Promise(function (resolve, reject) {
		var parsed;
		try {
			parsed = new URL(self.webhookUrl);
		} catch (e) {
			reject(new Error("Invalid Discord webhook URL"));
			return;
		}
		if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
			reject(new Error("Discord webhook URL must use http or https"));
			return;
		}

		var body = JSON.stringify({
			content: content,
			allowed_mentions: { parse: [] }
		});
		var transport = parsed.protocol === "https:" ? https : http;
		var req = transport.request({
			protocol: parsed.protocol,
			hostname: parsed.hostname,
			port: parsed.port || undefined,
			path: parsed.pathname + parsed.search,
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"Content-Length": Buffer.byteLength(body),
				"User-Agent": "AnonDraw"
			}
		}, function (res) {
			readResponse(res, { maxBytes: MAX_WEBHOOK_ERROR_BYTES }).then(function (responseBody) {
				if (res.statusCode >= 200 && res.statusCode < 300) {
					resolve();
					return;
				}
				var detail = responseBody ? ": " + responseBody : "";
				reject(new Error("Discord webhook returned HTTP " + res.statusCode + detail));
			}, reject);
		});
		req.setTimeout(REQUEST_TIMEOUT_MS, function () {
			req.destroy(new Error("Discord webhook request timed out"));
		});
		req.on("error", reject);
		req.end(body);
	});
};

DiscordActivity.prototype.persistState = async function persistState() {
	if (!this.state) return false;
	try {
		await this.saveState({
			active: this.state.active,
			pending: this.state.pending,
			lastAnnouncedAt: this.state.lastAnnouncedAt
		});
		this.dirty = false;
		return true;
	} catch (e) {
		this.logger.log("[DISCORD ACTIVITY] Could not save state:", e && e.message ? e.message : e);
		return false;
	}
};

DiscordActivity.prototype.initialize = async function initialize() {
	var loaded = await this.loadState();
	if (loaded) {
		this.state = {
			active: !!loaded.active,
			pending: !!loaded.pending,
			lastAnnouncedAt: loaded.lastAnnouncedAt === null || loaded.lastAnnouncedAt === undefined
				? null
				: Number(loaded.lastAnnouncedAt)
		};
		this.initialized = true;
		return true;
	}

	var rooms = await this.fetchRooms();
	var count = countActivePlayers(rooms);
	this.state = {
		active: count >= this.minActivePlayers,
		pending: false,
		lastAnnouncedAt: null
	};
	this.activeStreak = 0;
	this.inactiveStreak = 0;
	this.initialized = true;
	this.dirty = true;
	await this.persistState();
	return false;
};

DiscordActivity.prototype.poll = async function poll() {
	var rooms = await this.fetchRooms();
	var count = countActivePlayers(rooms);
	var now = this.now();
	var changed = false;

	if (count >= this.minActivePlayers) {
		this.activeStreak++;
		this.inactiveStreak = 0;
		if (!this.state.active && this.activeStreak >= this.confirmPolls) {
			this.state.active = true;
			this.state.pending = true;
			changed = true;
		}
	} else {
		this.inactiveStreak++;
		this.activeStreak = 0;
		if (this.state.active && this.inactiveStreak >= this.confirmPolls) {
			this.state.active = false;
			this.state.pending = false;
			changed = true;
		}
	}

	if (changed) this.dirty = true;

	if (this.state.active && this.state.pending) {
		var last = this.state.lastAnnouncedAt;
		var cooldownElapsed = last === null || last === undefined || (now - Number(last)) >= this.minCooldownMs;
		if (cooldownElapsed) {
			try {
				await this.sendWebhook(buildMessage(this.siteUrl));
				this.state.pending = false;
				this.state.lastAnnouncedAt = now;
				this.dirty = true;
			} catch (e) {
				this.logger.log("[DISCORD ACTIVITY] Could not send webhook:", e && e.message ? e.message : e);
			}
		}
	}

	if (this.dirty) await this.persistState();
};

DiscordActivity.prototype.tick = async function tick() {
	if (this.running) return;
	this.running = true;
	try {
		if (!this.initialized) {
			var loaded = await this.initialize();
			if (!loaded) return;
		}
		await this.poll();
	} catch (e) {
		this.logger.log("[DISCORD ACTIVITY]", e && e.message ? e.message : e);
	} finally {
		this.running = false;
	}
};

module.exports = DiscordActivity;
