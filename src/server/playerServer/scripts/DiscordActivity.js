"use strict";

var http = require("http");
var https = require("https");

var DEFAULTS = {
	siteUrl: "https://www.anondraw.com/",
	minPlayersInRoom: 2,
	minDrawingDurationMs: 60 * 1000,
	drawingActiveTimeoutMs: 45 * 1000,
	pollIntervalMs: 60 * 1000,
	confirmPolls: 2,
	minCooldownMs: 6 * 60 * 60 * 1000,
	deleteWhenInactive: false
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

function getStatusRooms(status) {
	if (status && typeof status === "object" && status.rooms && typeof status.rooms === "object" && !Array.isArray(status.rooms)) {
		return status.rooms;
	}
	if (status && typeof status === "object" && !Array.isArray(status)) return status;
	return {};
}

function getStatusActivity(status) {
	if (status && typeof status === "object" && status.activity &&
	    typeof status.activity === "object" && !Array.isArray(status.activity)) {
		return status.activity;
	}
	return {};
}

function isSustainedDrawingRoom(room, activity, now, options) {
	var entry = activity[room];
	if (!entry || typeof entry !== "object") return false;
	var drawingSince = Number(entry.drawingSince);
	var lastDrawingAt = Number(entry.lastDrawingAt);
	if (!isFinite(drawingSince) || !isFinite(lastDrawingAt)) return false;
	if (lastDrawingAt < drawingSince) return false;
	if (lastDrawingAt - drawingSince < options.minDrawingDurationMs) return false;
	if (now - lastDrawingAt > options.drawingActiveTimeoutMs) return false;
	return true;
}

function getQualifyingRooms(status, options) {
	var rooms = getStatusRooms(status);
	var activity = getStatusActivity(status);
	var result = [];

	for (var room in rooms) {
		if (!isPublicDrawingRoom(room)) continue;
		var count = Number(rooms[room]);
		if (!isFinite(count) || count <= 0) continue;

		var players = Math.floor(count);
		var drawing = isSustainedDrawingRoom(room, activity, options.now, options);
		if (players >= options.minPlayersInRoom || drawing) {
			result.push({
				room: room,
				players: players,
				drawing: drawing
			});
		}
	}

	result.sort(function (a, b) {
		if (b.players !== a.players) return b.players - a.players;
		if (a.drawing !== b.drawing) return a.drawing ? -1 : 1;
		return a.room < b.room ? -1 : (a.room > b.room ? 1 : 0);
	});

	return result;
}

function hasQualifyingActivity(status, options) {
	return getQualifyingRooms(status, options).length > 0;
}

function buildCanvasUrl(siteUrl) {
	var base = (typeof siteUrl === "string" && siteUrl) ? siteUrl : DEFAULTS.siteUrl;
	try {
		var url = new URL(base);
		if (!/\/collab\/?$/.test(url.pathname)) {
			url.pathname = url.pathname.replace(/\/?$/, "/") + "collab";
		}
		return url.toString();
	} catch (e) {
		return base.replace(/\/?$/, "/") + (/\/collab\/?$/.test(base) ? "" : "collab");
	}
}

function formatRooms(rooms) {
	if (!Array.isArray(rooms) || !rooms.length) return "";
	var limit = 5;
	var shown = rooms.slice(0, limit);
	var parts = shown.map(function (entry) {
		var players = Number(entry.players);
		if (!isFinite(players) || players <= 0) players = 1;
		players = Math.floor(players);
		var label = players + (players === 1 ? " person" : " people");
		if (entry.drawing) label += players === 1 ? " drawing" : ", drawing";
		return "room " + entry.room + " (" + label + ")";
	});
	if (rooms.length > shown.length) {
		parts.push("+" + (rooms.length - shown.length) + " more");
	}
	return parts.join(", ");
}

function buildMessage(siteUrl, rooms) {
	var summary = formatRooms(rooms);
	var lead = summary
		? "Drawing is active on AnonDraw right now: " + summary + ". "
		: "Drawing is active on AnonDraw right now. ";
	return lead + "Open the shared canvas, pick a brush and add a stroke (no account needed): " + buildCanvasUrl(siteUrl);
}

function buildSiteBase(siteUrl) {
	var base = (typeof siteUrl === "string" && siteUrl) ? siteUrl : DEFAULTS.siteUrl;
	return base.replace(/\/+$/, "");
}

function buildRoomUrl(siteUrl, room) {
	return buildSiteBase(siteUrl) + "/collab#" + encodeURIComponent(String(room || "main"));
}

function buildActivityPayload(siteUrl, rooms, now) {
	var canvasUrl = buildCanvasUrl(siteUrl);
	var content = buildMessage(siteUrl, rooms);
	var fields = [];
	if (Array.isArray(rooms)) {
		for (var k = 0; k < rooms.length && k < 5; k++) {
			var entry = rooms[k];
			var players = Math.max(1, Math.floor(Number(entry.players) || 1));
			var value = players + (players === 1 ? " person" : " people");
			if (entry.drawing) value += entry.players === 1 ? " drawing" : " · drawing";
			value += " · [Open room](" + buildRoomUrl(siteUrl, entry.room) + ")";
			fields.push({
				name: "Room " + String(entry.room).slice(0, 200),
				value: value,
				inline: true
			});
		}
	}
	var embed = {
		title: "Drawing is active on AnonDraw",
		description: content,
		url: canvasUrl,
		color: 0x4f8cff,
		fields: fields,
		footer: { text: "Live room counts update automatically" }
	};
	var imageUrl = buildSiteBase(siteUrl) + "/images/promotional/og-card.png";
	if (Array.isArray(rooms) && rooms.length) {
		var busiest = rooms[0];
		var players = Math.max(1, Math.floor(Number(busiest.players) || 1));
		var cardTitle = "AnonDraw live: room " + String(busiest.room || "main");
		var cardSubtitle = players + (players === 1 ? " person" : " people") + (busiest.drawing ? " drawing now" : " in this public room") + " - click to join the shared canvas";
		imageUrl = buildSiteBase(siteUrl) + "/social-card?kind=room&title=" + encodeURIComponent(cardTitle) + "&subtitle=" + encodeURIComponent(cardSubtitle);
	}
	if (/^https?:\/\//i.test(imageUrl)) embed.image = { url: imageUrl };
	if (typeof now === "number" && isFinite(now)) embed.timestamp = new Date(now).toISOString();
	return {
		content: content,
		allowed_mentions: { parse: [] },
		embeds: [embed]
	};
}

function buildInactiveMessage(siteUrl) {
	return "Drawing activity on AnonDraw has ended for now - open the canvas anytime: " + buildCanvasUrl(siteUrl);
}

function buildInactivePayload(siteUrl, now) {
	var canvasUrl = buildCanvasUrl(siteUrl);
	var content = buildInactiveMessage(siteUrl);
	var embed = {
		title: "Drawing activity ended on AnonDraw",
		description: "The shared canvas is quiet right now. Open it and start a drawing anytime.",
		url: canvasUrl,
		color: 0x64748b,
		footer: { text: "AnonDraw" }
	};
	if (typeof now === "number" && isFinite(now)) embed.timestamp = new Date(now).toISOString();
	return {
		content: content,
		allowed_mentions: { parse: [] },
		embeds: [embed]
	};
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
	var minPlayers = options.minPlayersInRoom !== undefined ? options.minPlayersInRoom : options.minActivePlayers;
	this.minPlayersInRoom = toPositiveInteger(minPlayers, DEFAULTS.minPlayersInRoom);
	this.minDrawingDurationMs = toNonNegativeNumber(options.minDrawingDurationMs, DEFAULTS.minDrawingDurationMs);
	this.drawingActiveTimeoutMs = toPositiveNumber(options.drawingActiveTimeoutMs, DEFAULTS.drawingActiveTimeoutMs);
	this.pollIntervalMs = toPositiveNumber(options.pollIntervalMs, DEFAULTS.pollIntervalMs);
	this.confirmPolls = toPositiveInteger(options.confirmPolls, DEFAULTS.confirmPolls);
	this.minCooldownMs = toNonNegativeNumber(options.minCooldownMs, DEFAULTS.minCooldownMs);
	this.deleteWhenInactive = !!options.deleteWhenInactive;
	this.database = options.database || null;
	this.loadBalancer = options.loadBalancer || {};
	this.now = options.now || function () { return Date.now(); };
	this.logger = options.logger || console;

	if (options.fetchStatus) {
		this.fetchStatus = options.fetchStatus;
	} else if (options.fetchRooms) {
		var fetchRooms = options.fetchRooms;
		this.fetchStatus = async function () {
			var status = await fetchRooms();
			if (status && typeof status === "object" && status.rooms &&
			    typeof status.rooms === "object" && status.activity && typeof status.activity === "object") {
				return status;
			}
			return { rooms: status, activity: {} };
		};
	} else {
		this.fetchStatus = this.fetchStatusFromLoadBalancer.bind(this);
	}
	this.sendWebhook = options.sendWebhook || this.postDiscordWebhook.bind(this);
	this.editWebhook = options.editWebhook || this.editDiscordWebhook.bind(this);
	this.deleteWebhook = options.deleteWebhook || this.deleteDiscordWebhook.bind(this);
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
DiscordActivity.getQualifyingRooms = getQualifyingRooms;
DiscordActivity.hasQualifyingActivity = hasQualifyingActivity;
DiscordActivity.isPublicDrawingRoom = isPublicDrawingRoom;
DiscordActivity.buildMessage = buildMessage;
DiscordActivity.buildRoomUrl = buildRoomUrl;
DiscordActivity.buildActivityPayload = buildActivityPayload;
DiscordActivity.buildInactiveMessage = buildInactiveMessage;
DiscordActivity.buildInactivePayload = buildInactivePayload;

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
			"SELECT active, pending, last_announced_at, message_id, message_content FROM discord_activity_state WHERE id = ? LIMIT 1",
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
						: Number(row.last_announced_at),
					messageId: row.message_id === null || row.message_id === undefined || row.message_id === ""
						? null
						: String(row.message_id),
					messageContent: row.message_content === null || row.message_content === undefined
						? null
						: String(row.message_content)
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
		var messageId = state.messageId === null || state.messageId === undefined || state.messageId === ""
			? null
			: String(state.messageId);
		var messageContent = state.messageContent === null || state.messageContent === undefined
			? null
			: String(state.messageContent);
		self.database.query(
			"INSERT INTO discord_activity_state (id, active, pending, last_announced_at, message_id, message_content) " +
			"VALUES (?, ?, ?, ?, ?, ?) " +
			"ON DUPLICATE KEY UPDATE active = ?, pending = ?, last_announced_at = ?, message_id = ?, message_content = ?, updated_at = CURRENT_TIMESTAMP",
			[STATE_ID, active, pending, lastAnnouncedAt, messageId, messageContent,
				active, pending, lastAnnouncedAt, messageId, messageContent],
			function (err) {
				if (err) reject(err);
				else resolve();
			}
		);
	});
};

DiscordActivity.prototype.fetchStatusFromLoadBalancer = function fetchStatusFromLoadBalancer() {
	var self = this;
	return new Promise(function (resolve, reject) {
		if (!self.loadBalancer.host || !self.loadBalancer.port) {
			reject(new Error("Load balancer host and port are required"));
			return;
		}
		var requestOptions = {
			hostname: self.loadBalancer.host,
			port: self.loadBalancer.port,
			path: "/getrooms",
			method: "GET",
			rejectUnauthorized: self.loadBalancer.rejectUnauthorized
		};
		if (self.loadBalancer.servername) requestOptions.servername = self.loadBalancer.servername;
		if (self.loadBalancer.ca) requestOptions.ca = self.loadBalancer.ca;
		var req = https.request(requestOptions, function (res) {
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
				resolve({
					rooms: data.rooms,
					activity: (data.activity && typeof data.activity === "object" && !Array.isArray(data.activity))
						? data.activity
						: {}
				});
			}, reject);
		});
		req.setTimeout(REQUEST_TIMEOUT_MS, function () {
			req.destroy(new Error("Load balancer request timed out"));
		});
		req.on("error", reject);
		req.end();
	});
};

DiscordActivity.prototype.requestDiscordWebhook = function requestDiscordWebhook(method, content, messageId, payload) {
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

		var requestPath = parsed.pathname.replace(/\/+$/, "");
		var search = parsed.search || "";
		if (messageId) {
			requestPath += "/messages/" + encodeURIComponent(messageId);
		} else if (method === "POST" && !parsed.searchParams.has("wait")) {
			parsed.searchParams.set("wait", "true");
			search = "?" + parsed.searchParams.toString();
		}

		var body = null;
		var headers = {
			"User-Agent": "AnonDraw"
		};
		if (method !== "DELETE") {
			var payloadObject;
			if (payload && typeof payload === "object" && !Array.isArray(payload)) {
				payloadObject = Object.assign({}, payload);
			} else {
				payloadObject = {};
			}
			if (content !== undefined && content !== null && payloadObject.content === undefined) {
				payloadObject.content = content;
			}
			payloadObject.allowed_mentions = { parse: [] };
			body = JSON.stringify(payloadObject);
			headers["Content-Type"] = "application/json";
			headers["Content-Length"] = Buffer.byteLength(body);
		}
		var transport = parsed.protocol === "https:" ? https : http;
		var req = transport.request({
			protocol: parsed.protocol,
			hostname: parsed.hostname,
			port: parsed.port || undefined,
			path: requestPath + search,
			method: method,
			headers: headers
		}, function (res) {
			readResponse(res, { maxBytes: MAX_RESPONSE_BYTES }).then(function (responseBody) {
				if (res.statusCode >= 200 && res.statusCode < 300) {
					if (!responseBody) {
						resolve(null);
						return;
					}
					try {
						resolve(JSON.parse(responseBody));
					} catch (e) {
						resolve(null);
					}
					return;
				}
				var detail = responseBody ? ": " + responseBody.slice(0, MAX_WEBHOOK_ERROR_BYTES) : "";
				var error = new Error("Discord webhook returned HTTP " + res.statusCode + detail);
				error.statusCode = res.statusCode;
				reject(error);
			}, reject);
		});
		req.setTimeout(REQUEST_TIMEOUT_MS, function () {
			req.destroy(new Error("Discord webhook request timed out"));
		});
		req.on("error", reject);
		if (body !== null) req.write(body);
		req.end();
	});
};

DiscordActivity.prototype.postDiscordWebhook = function postDiscordWebhook(content, payload) {
	return this.requestDiscordWebhook("POST", content, null, payload);
};

DiscordActivity.prototype.editDiscordWebhook = function editDiscordWebhook(messageId, content, payload) {
	if (!messageId) return Promise.reject(new Error("Discord message id is required"));
	return this.requestDiscordWebhook("PATCH", content, String(messageId), payload);
};

DiscordActivity.prototype.deleteDiscordWebhook = function deleteDiscordWebhook(messageId) {
	if (!messageId) return Promise.reject(new Error("Discord message id is required"));
	return this.requestDiscordWebhook("DELETE", null, String(messageId), null);
};

DiscordActivity.prototype.persistState = async function persistState() {
	if (!this.state) return false;
	try {
		await this.saveState({
			active: this.state.active,
			pending: this.state.pending,
			lastAnnouncedAt: this.state.lastAnnouncedAt,
			messageId: this.state.messageId,
			messageContent: this.state.messageContent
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
				: Number(loaded.lastAnnouncedAt),
			messageId: loaded.messageId === null || loaded.messageId === undefined || loaded.messageId === ""
				? null
				: String(loaded.messageId),
			messageContent: loaded.messageContent === null || loaded.messageContent === undefined
				? null
				: String(loaded.messageContent)
		};
		this.initialized = true;
		return true;
	}

	var status = await this.fetchStatus();
	var now = this.now();
	this.state = {
		active: this.isQualifying(status, now),
		pending: false,
		lastAnnouncedAt: null,
		messageId: null,
		messageContent: null
	};
	this.activeStreak = 0;
	this.inactiveStreak = 0;
	this.initialized = true;
	this.dirty = true;
	await this.persistState();
	return false;
};

DiscordActivity.prototype.getQualifyingRooms = function getQualifyingRoomsForActivity(status, now) {
	return getQualifyingRooms(status, {
		now: now,
		minPlayersInRoom: this.minPlayersInRoom,
		minDrawingDurationMs: this.minDrawingDurationMs,
		drawingActiveTimeoutMs: this.drawingActiveTimeoutMs
	});
};

DiscordActivity.prototype.isQualifying = function isQualifying(status, now) {
	return this.getQualifyingRooms(status, now).length > 0;
};

function extractMessageId(result) {
	if (!result) return null;
	if (typeof result === "string") return result || null;
	if (typeof result === "object" && result.id !== undefined && result.id !== null && result.id !== "") {
		return String(result.id);
	}
	return null;
}

DiscordActivity.prototype.poll = async function poll() {
	var status = await this.fetchStatus();
	var now = this.now();
	var qualifyingRooms = this.getQualifyingRooms(status, now);
	var qualifying = qualifyingRooms.length > 0;
	var changed = false;
	var inactiveMessageId = null;

	if (qualifying) {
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
			if (this.state.messageId) inactiveMessageId = this.state.messageId;
			this.state.active = false;
			this.state.pending = false;
			this.state.messageId = null;
			this.state.messageContent = null;
			changed = true;
		}
	}

	if (changed) this.dirty = true;

	if (inactiveMessageId) {
		try {
			if (this.deleteWhenInactive) {
				await this.deleteWebhook(inactiveMessageId);
			} else {
				await this.editWebhook(inactiveMessageId, buildInactiveMessage(this.siteUrl), buildInactivePayload(this.siteUrl, now));
			}
		} catch (e) {
			this.logger.log("[DISCORD ACTIVITY] Could not update inactive message:", e && e.message ? e.message : e);
		}
	}

	if (this.state.active && this.state.pending && qualifying) {
		var last = this.state.lastAnnouncedAt;
		var cooldownElapsed = last === null || last === undefined || (now - Number(last)) >= this.minCooldownMs;
		if (cooldownElapsed) {
			var content = buildMessage(this.siteUrl, qualifyingRooms);
			var payload = buildActivityPayload(this.siteUrl, qualifyingRooms, now);
			try {
				var sent = await this.sendWebhook(content, payload);
				this.state.pending = false;
				this.state.lastAnnouncedAt = now;
				this.state.messageId = extractMessageId(sent);
				this.state.messageContent = content;
				this.dirty = true;
			} catch (e) {
				this.logger.log("[DISCORD ACTIVITY] Could not send webhook:", e && e.message ? e.message : e);
			}
		}
	} else if (this.state.active && !this.state.pending && qualifying && this.state.messageId) {
		var nextContent = buildMessage(this.siteUrl, qualifyingRooms);
		if (nextContent !== this.state.messageContent) {
			var nextPayload = buildActivityPayload(this.siteUrl, qualifyingRooms, now);
			try {
				await this.editWebhook(this.state.messageId, nextContent, nextPayload);
				this.state.messageContent = nextContent;
				this.dirty = true;
			} catch (e) {
				this.logger.log("[DISCORD ACTIVITY] Could not edit webhook:", e && e.message ? e.message : e);
				if (e && Number(e.statusCode) === 404) {
					this.state.messageId = null;
					this.state.messageContent = null;
					this.state.pending = true;
					this.dirty = true;
				}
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
