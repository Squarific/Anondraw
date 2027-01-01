"use strict";

var DiscordWebhook = require("./DiscordWebhook.js");

var DEFAULTS = {
	siteUrl: "https://www.anondraw.com/",
	pollIntervalMs: 60000,
	contestAnnouncements: true,
	weeklyDigest: true,
	weeklyDigestIntervalMs: 7 * 24 * 60 * 60 * 1000
};

var MONTH_NAMES = [
	"January", "February", "March", "April", "May", "June",
	"July", "August", "September", "October", "November", "December"
];

function pad2(value) {
	return value < 10 ? "0" + value : String(value);
}

function buildSiteBase(siteUrl) {
	return String(siteUrl || DEFAULTS.siteUrl).replace(/\/+$/, "");
}

function buildPostUrl(siteUrl, postId) {
	return buildSiteBase(siteUrl) + "/post/" + encodeURIComponent(String(postId));
}

function buildContestUrl(siteUrl) {
	return buildSiteBase(siteUrl) + "/contest";
}

function normalizeText(value) {
	return String(value == null ? "" : value).replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function truncateText(value, maxLength) {
	value = normalizeText(value);
	if (value.length <= maxLength) return value;
	return value.slice(0, maxLength - 3).replace(/\s+\S*$/, "") + "...";
}

function formatCalendarDate(value) {
	if (!value) return "Unknown";
	var date = value instanceof Date ? value : new Date(value);
	if (isNaN(date.getTime())) return "Unknown";
	// mysql returns DATETIME values as local Date objects; preserve the stored
	// calendar date across server timezones.
	return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
}

function buildContestPayload(contest, phase, siteUrl) {
	contest = contest || {};
	phase = String(phase || contest.phase || "").toLowerCase();
	if (phase !== "entry" && phase !== "voting" && phase !== "finalized") return null;
	var month = parseInt(contest.month, 10);
	var year = parseInt(contest.year, 10);
	var monthName = month >= 1 && month <= 12 ? MONTH_NAMES[month - 1] : String(contest.month || "");
	var label = monthName + " " + (year || "");
	var theme = normalizeText(contest.theme) || "Open theme";
	var url = buildContestUrl(siteUrl);
	var title;
	var description;
	var color;
	if (phase === "entry") {
		title = "Entries open: AnonDraw " + label + " contest";
		description = "Theme: " + theme + "\nSubmit your entry before " + formatCalendarDate(contest.entryEnd) + " (UTC).";
		color = 0x4f8cff;
	} else if (phase === "voting") {
		title = "Voting open: AnonDraw " + label + " contest";
		description = "Theme: " + theme + "\nVote for your favorite entries until " + formatCalendarDate(contest.votingEnd) + " (UTC).";
		color = 0xfaa61a;
	} else {
		title = "Contest results: AnonDraw " + label + " contest";
		description = "Theme: " + theme + "\nWinners and entries are published on the contest page.";
		color = 0x57f287;
	}
	var embed = {
		title: truncateText(title, 256),
		url: url,
		description: description,
		color: color,
		fields: [
			{ name: "Entries", value: formatCalendarDate(contest.entryStart) + " to " + formatCalendarDate(contest.entryEnd) + " UTC", inline: false },
			{ name: "Voting", value: formatCalendarDate(contest.votingStart) + " to " + formatCalendarDate(contest.votingEnd) + " UTC", inline: false }
		],
		footer: { text: "AnonDraw contests" }
	};
	return {
		content: title + " — " + theme + " — " + url,
		allowed_mentions: { parse: [] },
		embeds: [embed]
	};
}

function buildDigestPayload(posts, siteUrl, now) {
	posts = Array.isArray(posts) ? posts.filter(function (post) {
		return post && post.id;
	}) : [];
	if (!posts.length) return null;
	var top = posts[0];
	var topAuthor = normalizeText(top.last_username) || ("User " + (top.userid || ""));
	var topCaption = truncateText(top.story, 400);
	var topUrl = buildPostUrl(siteUrl, top.id);
	var fields = [];
	for (var k = 0; k < posts.length && k < 3; k++) {
		var post = posts[k];
		var author = normalizeText(post.last_username) || ("User " + (post.userid || ""));
		var caption = truncateText(post.story, 100);
		var label = caption || ((post.image ? "Drawing" : "Post") + " by " + author);
		var likes = Number(post.likeCount) || 0;
		var comments = Number(post.commentCount) || 0;
		fields.push({
			name: "#" + (k + 1) + " — " + author,
			value: "[" + label.replace(/[\[\]]/g, "") + "](" + buildPostUrl(siteUrl, post.id) + ") · " +
				likes + (likes === 1 ? " like" : " likes") + " · " +
				comments + (comments === 1 ? " comment" : " comments"),
			inline: false
		});
	}
	var embed = {
		title: "This week on AnonDraw",
		url: topUrl,
		description: "Featured artwork: " + (topCaption ? topCaption + " — " + topAuthor : "Drawing by " + topAuthor),
		color: 0x7c6cff,
		fields: fields,
		footer: { text: "AnonDraw weekly community digest" }
	};
	if (typeof top.image === "string" && /^[a-z0-9]{48}$/.test(top.image)) {
		embed.image = { url: buildSiteBase(siteUrl) + "/userimages/" + top.image + ".png" };
	}
	var date = new Date(now);
	if (!isNaN(date.getTime())) embed.timestamp = date.toISOString();
	return {
		content: "This week on AnonDraw — featured artwork and community picks: " + topUrl,
		allowed_mentions: { parse: [] },
		embeds: [embed]
	};
}

function DiscordEvents(options) {
	options = options || {};
	this.webhookUrl = typeof options.webhookUrl === "string" ? options.webhookUrl : "";
	this.siteUrl = options.siteUrl || DEFAULTS.siteUrl;
	this.pollIntervalMs = Number(options.pollIntervalMs) > 0 ? Number(options.pollIntervalMs) : DEFAULTS.pollIntervalMs;
	this.contestAnnouncements = options.contestAnnouncements !== false;
	this.weeklyDigest = options.weeklyDigest !== false;
	this.weeklyDigestIntervalMs = Number(options.weeklyDigestIntervalMs) > 0 ? Number(options.weeklyDigestIntervalMs) : DEFAULTS.weeklyDigestIntervalMs;
	this.now = options.now || function () { return Date.now(); };
	this.logger = options.logger || console;
	this.fetchContest = options.fetchContest || function (callback) {
		callback(null, null);
	};
	this.getPostsSince = options.getPostsSince || function (since, limit, callback) {
		callback(null, []);
	};
	this.loadState = options.loadState || async function () {
		return null;
	};
	this.saveState = options.saveState || async function () {};
	var self = this;
	this.sendWebhook = options.sendWebhook || function (payload) {
		return DiscordWebhook.postWebhook(self.webhookUrl, payload);
	};
	this.running = false;
	this.ticking = false;
	this.timer = null;
}

DiscordEvents.DEFAULTS = DEFAULTS;
DiscordEvents.buildContestPayload = buildContestPayload;
DiscordEvents.buildDigestPayload = buildDigestPayload;

DiscordEvents.prototype.fetchContestAsync = function fetchContestAsync() {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.fetchContest(function (err, data) {
				if (err) reject(err);
				else resolve(data || null);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordEvents.prototype.getPostsSinceAsync = function getPostsSinceAsync(since, limit) {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.getPostsSince(since, limit, function (err, rows) {
				if (err) reject(err);
				else resolve(Array.isArray(rows) ? rows : []);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordEvents.prototype.checkContest = async function checkContest() {
	if (!this.webhookUrl) return;
	var data = await this.fetchContestAsync();
	var contest = data && data.contest ? data.contest : null;
	if (!contest || !contest.id) return;
	var phase = String(contest.phase || "").toLowerCase();
	if (phase !== "entry" && phase !== "voting" && phase !== "finalized") return;
	var key = "contest:" + String(contest.id) + ":" + phase;
	var sent = await this.loadState(key);
	if (sent) return;
	var payload = buildContestPayload(contest, phase, this.siteUrl);
	if (!payload) return;
	await this.sendWebhook(payload);
	await this.saveState(key, String(this.now()));
};

DiscordEvents.prototype.checkWeeklyDigest = async function checkWeeklyDigest() {
	if (!this.webhookUrl) return;
	var now = this.now();
	var lastRaw = await this.loadState("weekly_digest:last");
	var last = Number(lastRaw);
	if (!lastRaw || !isFinite(last) || last <= 0) {
		await this.saveState("weekly_digest:last", String(now));
		return;
	}
	if (now - last < this.weeklyDigestIntervalMs) return;
	var posts = await this.getPostsSinceAsync(new Date(last), 5);
	if (!posts.length) {
		await this.saveState("weekly_digest:last", String(now));
		return;
	}
	var payload = buildDigestPayload(posts, this.siteUrl, now);
	if (!payload) {
		await this.saveState("weekly_digest:last", String(now));
		return;
	}
	await this.sendWebhook(payload);
	await this.saveState("weekly_digest:last", String(now));
};

DiscordEvents.prototype.tick = async function tick() {
	if (!this.webhookUrl || this.ticking) return;
	this.ticking = true;
	try {
		if (this.contestAnnouncements) {
			try {
				await this.checkContest();
			} catch (e) {
				this.logger.log("[DISCORD EVENTS] Contest announcement failed:", e && e.message ? e.message : e);
			}
		}
		if (this.weeklyDigest) {
			try {
				await this.checkWeeklyDigest();
			} catch (e) {
				this.logger.log("[DISCORD EVENTS] Weekly digest failed:", e && e.message ? e.message : e);
			}
		}
	} finally {
		this.ticking = false;
	}
};

DiscordEvents.prototype.start = function start() {
	if (this.running || !this.webhookUrl) return;
	this.running = true;
	var self = this;
	this.tick();
	this.timer = setInterval(function () {
		self.tick();
	}, this.pollIntervalMs);
	if (this.timer && typeof this.timer.unref === "function") this.timer.unref();
};

DiscordEvents.prototype.stop = function stop() {
	this.running = false;
	if (this.timer) clearInterval(this.timer);
	this.timer = null;
};

module.exports = DiscordEvents;
