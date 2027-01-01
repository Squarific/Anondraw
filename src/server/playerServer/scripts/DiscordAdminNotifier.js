"use strict";

var DiscordWebhook = require("./DiscordWebhook.js");

var DEFAULTS = {
	siteUrl: "https://www.anondraw.com/",
	apiBase: "https://discord.com/api",
	events: {
		reports: true,
		feedback: true,
		emotes: true,
		appeals: true,
		health: true
	},
	minIntervalMs: 1500,
	duplicateWindowMs: 60000
};

var MAX_TITLE_LENGTH = 256;
var MAX_DESCRIPTION_LENGTH = 2000;
var MAX_FIELD_NAME_LENGTH = 256;
var MAX_FIELD_VALUE_LENGTH = 1024;
var MAX_FIELDS = 25;

var TYPE_COLORS = {
	report: 0xed4245,
	feedback: 0x5865f2,
	emote: 0xfaa61a,
	appeal: 0xf97316,
	health: 0xed4245,
	health_recovered: 0x57f287,
	test: 0x57f287
};

function normalizeUserIds(value) {
	var items;
	if (Array.isArray(value)) items = value;
	else if (typeof value === "string") items = value.split(/[\s,]+/);
	else items = [];
	var seen = Object.create(null);
	var result = [];
	for (var k = 0; k < items.length; k++) {
		var id = String(items[k] == null ? "" : items[k]).trim();
		if (!/^\d{1,25}$/.test(id) || seen[id]) continue;
		seen[id] = true;
		result.push(id);
	}
	return result;
}

function normalizeEvents(value) {
	value = value && typeof value === "object" ? value : {};
	return {
		reports: value.reports !== false,
		feedback: value.feedback !== false,
		emotes: value.emotes !== false,
		appeals: value.appeals !== false,
		health: value.health !== false
	};
}

function normalizeUrl(base, path) {
	return String(base || DEFAULTS.siteUrl).replace(/\/+$/, "") + path;
}

function safeHttpUrl(value) {
	if (!value) return "";
	try {
		var parsed = new URL(String(value));
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
		return parsed.toString();
	} catch (e) {
		return "";
	}
}

function normalizeText(value) {
	return String(value == null ? "" : value)
		.replace(/\r\n/g, "\n")
		.replace(/\r/g, "\n")
		.trim();
}

function truncateText(value, maxLength) {
	value = normalizeText(value);
	if (value.length <= maxLength) return value;
	value = value.slice(0, maxLength - 3).replace(/\s+\S*$/, "");
	return value.replace(/[,.;:!?-]+$/, "") + "...";
}

function buildReportEvent(info, siteUrl) {
	info = info || {};
	var postId = Number(info.postId);
	var hasPost = isFinite(postId) && postId > 0;
	var postUrl = hasPost ? normalizeUrl(siteUrl, "/post/" + encodeURIComponent(String(postId))) : normalizeUrl(siteUrl, "/collab");
	var reporterId = Number(info.reporterId);
	var hasReporter = isFinite(reporterId) && reporterId > 0;
	var reporterName = normalizeText(info.reporterName) || (hasReporter ? "User " + reporterId : "Unknown reporter");
	var fields = [];
	if (hasPost) {
		fields.push({ name: "Post", value: "[Post #" + postId + "](" + postUrl + ")", inline: true });
	}
	if (hasReporter) {
		fields.push({
			name: "Reporter",
			value: "[" + reporterName.replace(/[\[\]]/g, "") + "](" + normalizeUrl(siteUrl, "/profile/" + encodeURIComponent(String(reporterId))) + ")",
			inline: true
		});
	}
	return {
		type: "report",
		category: "reports",
		title: hasPost ? "New post report on #" + postId : "New post report",
		description: normalizeText(info.reason) || "No reason provided.",
		url: postUrl,
		fields: fields,
		dedupeKey: "report:" + (hasPost ? postId : "unknown") + ":" + (hasReporter ? reporterId : "")
	};
}

function buildFeedbackEvent(entry, siteUrl) {
	entry = entry || {};
	var id = Number(entry.id);
	var hasId = isFinite(id) && id > 0;
	var userId = Number(entry.userid);
	var hasUser = isFinite(userId) && userId > 0;
	var title = normalizeText(entry.title) || "Untitled feedback";
	var feedbackUrl = normalizeUrl(siteUrl, hasId ? "/feedback#feedback-" + encodeURIComponent(String(id)) : "/feedback");
	var fields = [
		{ name: "Category", value: normalizeText(entry.category) || "general", inline: true }
	];
	if (hasUser) {
		var username = normalizeText(entry.username) || ("User " + userId);
		fields.push({
			name: "Author",
			value: "[" + username.replace(/[\[\]]/g, "") + "](" + normalizeUrl(siteUrl, "/profile/" + encodeURIComponent(String(userId))) + ")",
			inline: true
		});
	}
	return {
		type: "feedback",
		category: "feedback",
		title: "New feedback: " + title,
		description: normalizeText(entry.body) || "No message provided.",
		url: feedbackUrl,
		fields: fields,
		dedupeKey: "feedback:" + (hasId ? id : "unknown")
	};
}

function buildEmoteEvent(info, siteUrl) {
	info = info || {};
	var ownerId = Number(info.ownerId);
	var hasOwner = isFinite(ownerId) && ownerId > 0;
	var ownerName = normalizeText(info.ownerName) || (hasOwner ? "User " + ownerId : "Unknown owner");
	var name = normalizeText(info.name) || "Unnamed emote";
	var fields = [
		{ name: "Emote", value: name, inline: true }
	];
	if (hasOwner) {
		fields.push({
			name: "Owner",
			value: "[" + ownerName.replace(/[\[\]]/g, "") + "](" + normalizeUrl(siteUrl, "/profile/" + encodeURIComponent(String(ownerId))) + ")",
			inline: true
		});
	}
	if (info.width && info.height) {
		fields.push({ name: "Dimensions", value: info.width + "x" + info.height, inline: true });
	}
	return {
		type: "emote",
		category: "emotes",
		title: "Custom emote awaiting review",
		description: "A Premium user saved a custom emote and it is pending review.",
		url: hasOwner ? normalizeUrl(siteUrl, "/profile/" + encodeURIComponent(String(ownerId))) : normalizeUrl(siteUrl, "/collab"),
		fields: fields,
		dedupeKey: "emote:" + (hasOwner ? ownerId : "unknown") + ":" + name
	};
}

function buildAppealEvent(info, siteUrl) {
	info = info || {};
	var banType = info.banType === "ip" ? "IP ban" : "account ban";
	var banId = Number(info.banId);
	var hasBan = isFinite(banId) && banId > 0;
	var fields = [];
	if (hasBan) {
		fields.push({ name: "Ban", value: banType + " #" + banId, inline: true });
	}
	if (normalizeText(info.reason)) {
		fields.push({ name: "Ban reason", value: truncateText(info.reason, 500), inline: false });
	}
	if (info.enddate) {
		var endDate = new Date(info.enddate);
		if (!isNaN(endDate.getTime())) {
			fields.push({ name: "Ban ends", value: endDate.toISOString().replace("T", " ").slice(0, 16) + " UTC", inline: true });
		}
	}
	return {
		type: "appeal",
		category: "appeals",
		title: "New ban appeal (" + banType + ")",
		description: normalizeText(info.message) || "No appeal message provided.",
		url: normalizeUrl(siteUrl, "/appeal"),
		fields: fields,
		dedupeKey: "appeal:" + banType + ":" + (hasBan ? banId : "unknown")
	};
}

function buildHealthEvent(info, siteUrl) {
	info = info || {};
	var recovered = info.status === "recovered";
	var failed = Array.isArray(info.failed) ? info.failed : [];
	var fields = [];
	for (var k = 0; k < failed.length && k < 10; k++) {
		var check = failed[k] || {};
		var name = normalizeText(check.name) || "Health check";
		var error = normalizeText(check.error) || "Check failed";
		fields.push({
			name: truncateText(name, 120),
			value: truncateText(error, 300) + (check.url ? "\n" + truncateText(check.url, 200) : ""),
			inline: false
		});
	}
	var description = recovered
		? "All AnonDraw health checks are passing again."
		: "One or more AnonDraw health checks failed: " + failed.map(function (check) {
			return normalizeText(check && check.name) || "check";
		}).join(", ") + ".";
	return {
		type: recovered ? "health_recovered" : "health",
		category: "health",
		title: recovered ? "AnonDraw recovered" : "AnonDraw health check failed",
		description: description,
		url: normalizeUrl(siteUrl, "/"),
		fields: fields,
		dedupeKey: recovered ? "health:recovered:" + String(info.checkedAt || "") : "health:down:" + String(info.checkedAt || "")
	};
}

function buildMessage(event, now) {
	event = event || {};
	var type = normalizeText(event.type) || "alert";
	var embed = {
		title: truncateText(event.title || "AnonDraw admin alert", MAX_TITLE_LENGTH) || "AnonDraw admin alert",
		description: truncateText(event.description || "", MAX_DESCRIPTION_LENGTH),
		color: TYPE_COLORS[type] || 0x4f8cff,
		footer: { text: "AnonDraw admin alerts" }
	};
	var url = safeHttpUrl(event.url);
	if (url) embed.url = url;
	var fields = Array.isArray(event.fields) ? event.fields.slice(0, MAX_FIELDS) : [];
	if (fields.length) {
		embed.fields = fields.map(function (field) {
			field = field || {};
			return {
				name: truncateText(field.name || "Details", MAX_FIELD_NAME_LENGTH) || "Details",
				value: truncateText(field.value || "-", MAX_FIELD_VALUE_LENGTH) || "-",
				inline: !!field.inline
			};
		});
	}
	var timestamp = event.timestamp !== undefined ? event.timestamp : now;
	var date = new Date(timestamp);
	if (!isNaN(date.getTime())) embed.timestamp = date.toISOString();
	if (!embed.description) delete embed.description;
	return {
		allowed_mentions: { parse: [] },
		embeds: [embed]
	};
}

function DiscordAdminNotifier(options) {
	options = options || {};
	this.token = typeof options.token === "string" ? options.token.trim() : "";
	this.userIds = normalizeUserIds(options.userIds);
	this.siteUrl = options.siteUrl || DEFAULTS.siteUrl;
	this.apiBase = (options.apiBase || DEFAULTS.apiBase).replace(/\/+$/, "");
	this.events = normalizeEvents(options.events);
	this.minIntervalMs = isFinite(options.minIntervalMs) && options.minIntervalMs >= 0 ? Number(options.minIntervalMs) : DEFAULTS.minIntervalMs;
	this.duplicateWindowMs = isFinite(options.duplicateWindowMs) && options.duplicateWindowMs >= 0 ? Number(options.duplicateWindowMs) : DEFAULTS.duplicateWindowMs;
	this.now = options.now || function () { return Date.now(); };
	this.sleep = options.sleep || function (ms) {
		return new Promise(function (resolve) {
			var timer = setTimeout(resolve, ms);
			if (timer.unref) timer.unref();
		});
	};
	this.request = options.request || DiscordWebhook.requestJson;
	this.logger = options.logger || console;
	this.dmChannels = new Map();
	this.recent = new Map();
	this.queue = Promise.resolve();
	this.lastSentAt = 0;
}

DiscordAdminNotifier.DEFAULTS = DEFAULTS;
DiscordAdminNotifier.normalizeUserIds = normalizeUserIds;
DiscordAdminNotifier.buildReportEvent = buildReportEvent;
DiscordAdminNotifier.buildFeedbackEvent = buildFeedbackEvent;
DiscordAdminNotifier.buildEmoteEvent = buildEmoteEvent;
DiscordAdminNotifier.buildAppealEvent = buildAppealEvent;
DiscordAdminNotifier.buildHealthEvent = buildHealthEvent;
DiscordAdminNotifier.buildMessage = buildMessage;

DiscordAdminNotifier.prototype.canNotify = function canNotify() {
	return !!(this.token && this.userIds.length);
};

DiscordAdminNotifier.prototype.pruneRecent = function pruneRecent(now) {
	for (var entry of this.recent) {
		if (now - entry[1] >= this.duplicateWindowMs) this.recent.delete(entry[0]);
	}
};

DiscordAdminNotifier.prototype.isEventEnabled = function isEventEnabled(event) {
	if (!event || !event.category) return true;
	return this.events[event.category] !== false;
};

DiscordAdminNotifier.prototype.notify = function notify(event) {
	var self = this;
	if (!this.canNotify()) return Promise.resolve({ skipped: true, reason: "not-configured", sent: 0, failed: 0 });
	if (!event || typeof event !== "object") return Promise.resolve({ skipped: true, reason: "invalid-event", sent: 0, failed: 0 });
	if (!this.isEventEnabled(event)) return Promise.resolve({ skipped: true, reason: "disabled", sent: 0, failed: 0 });

	var now = this.now();
	this.pruneRecent(now);
	var key = typeof event.dedupeKey === "string" ? event.dedupeKey : "";
	if (key) {
		var last = this.recent.get(key);
		if (last !== undefined && now - last < this.duplicateWindowMs) {
			return Promise.resolve({ skipped: true, reason: "duplicate", sent: 0, failed: 0 });
		}
		this.recent.set(key, now);
	}

	var payload = buildMessage(event, now);
	var run = this.queue.then(function () {
		return self.sendPayload(event, payload);
	});
	this.queue = run.catch(function () {});
	return run;
};

DiscordAdminNotifier.prototype.notifyReport = function notifyReport(info) {
	return this.notify(buildReportEvent(info, this.siteUrl));
};

DiscordAdminNotifier.prototype.notifyFeedback = function notifyFeedback(entry) {
	return this.notify(buildFeedbackEvent(entry, this.siteUrl));
};

DiscordAdminNotifier.prototype.notifyEmote = function notifyEmote(info) {
	return this.notify(buildEmoteEvent(info, this.siteUrl));
};

DiscordAdminNotifier.prototype.notifyAppeal = function notifyAppeal(info) {
	return this.notify(buildAppealEvent(info, this.siteUrl));
};

DiscordAdminNotifier.prototype.notifyHealth = function notifyHealth(info) {
	return this.notify(buildHealthEvent(info, this.siteUrl));
};

DiscordAdminNotifier.prototype.notifyTest = function notifyTest() {
	return this.notify({
		type: "test",
		title: "AnonDraw admin DM test",
		description: "Admin DM notifications are configured and working."
	});
};

DiscordAdminNotifier.prototype.sendPayload = async function sendPayload(event, payload) {
	var wait = this.lastSentAt ? this.minIntervalMs - (this.now() - this.lastSentAt) : 0;
	if (wait > 0) await this.sleep(wait);

	var sent = 0;
	var failed = 0;
	for (var k = 0; k < this.userIds.length; k++) {
		try {
			await this.sendToUser(this.userIds[k], payload);
			sent++;
		} catch (e) {
			failed++;
			this.logger.log("[DISCORD ADMIN] Could not DM admin for " + (event && event.type ? event.type : "alert") + ": " + (e && e.message ? e.message : e));
		}
	}
	this.lastSentAt = this.now();
	return { skipped: false, sent: sent, failed: failed };
};

DiscordAdminNotifier.prototype.createDmChannel = async function createDmChannel(userId, headers) {
	var response = await this.request(this.apiBase + "/users/@me/channels", {
		method: "POST",
		headers: headers,
		body: { recipient_id: userId }
	});
	var channelId = response && response.data && response.data.id;
	if (typeof channelId !== "string" || !channelId) {
		throw new Error("Discord did not return a DM channel");
	}
	this.dmChannels.set(userId, channelId);
	return channelId;
};

DiscordAdminNotifier.prototype.sendToUser = async function sendToUser(userId, payload) {
	var headers = { Authorization: "Bot " + this.token };
	var channelId = this.dmChannels.get(userId);
	if (!channelId) channelId = await this.createDmChannel(userId, headers);
	var channelUrl = this.apiBase + "/channels/" + encodeURIComponent(channelId) + "/messages";
	try {
		await this.request(channelUrl, {
			method: "POST",
			headers: headers,
			body: payload
		});
	} catch (e) {
		if (!e || e.statusCode !== 404) throw e;
		this.dmChannels.delete(userId);
		channelId = await this.createDmChannel(userId, headers);
		await this.request(this.apiBase + "/channels/" + encodeURIComponent(channelId) + "/messages", {
			method: "POST",
			headers: headers,
			body: payload
		});
	}
};

module.exports = DiscordAdminNotifier;
