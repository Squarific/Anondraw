"use strict";

var crypto = require("crypto");
var DiscordWebhook = require("./DiscordWebhook.js");

var DEFAULTS = {
	siteUrl: "https://www.anondraw.com/",
	inviteUrl: "https://discord.gg/MD5x8qE"
};

var MONTH_NAMES = [
	"January", "February", "March", "April", "May", "June",
	"July", "August", "September", "October", "November", "December"
];

function isPublicDrawingRoom(room) {
	if (typeof room !== "string" || !room) return false;
	if (room.indexOf("private_") === 0) return false;
	if (room.indexOf("game_") === 0 || room.indexOf("private_game_") === 0) return false;
	return true;
}

function isValidRoomName(room) {
	return typeof room === "string" && room.length > 0 && room.length <= 64 && /^[a-z0-9_]+$/i.test(room);
}

function summarizeRooms(status) {
	status = status || {};
	var rooms = status.rooms && typeof status.rooms === "object" && !Array.isArray(status.rooms) ? status.rooms : {};
	var list = [];
	var totalPlayers = 0;
	Object.keys(rooms).forEach(function (room) {
		if (!isPublicDrawingRoom(room)) return;
		var count = Number(rooms[room]);
		if (!isFinite(count) || count <= 0) return;
		count = Math.floor(count);
		totalPlayers += count;
		list.push({ room: room, players: count });
	});
	list.sort(function (a, b) {
		if (b.players !== a.players) return b.players - a.players;
		return a.room < b.room ? -1 : (a.room > b.room ? 1 : 0);
	});
	return {
		rooms: list,
		roomCount: list.length,
		totalPlayers: totalPlayers
	};
}

function buildSiteBase(siteUrl) {
	return String(siteUrl || DEFAULTS.siteUrl).replace(/\/+$/, "");
}

function buildRoomUrl(siteUrl, room) {
	return buildSiteBase(siteUrl) + "/collab#" + encodeURIComponent(room || "main");
}

function buildPostUrl(siteUrl, postId) {
	return buildSiteBase(siteUrl) + "/post/" + encodeURIComponent(String(postId));
}

function buildProfileUrl(siteUrl, userId) {
	return buildSiteBase(siteUrl) + "/profile/" + encodeURIComponent(String(userId));
}

function normalizeText(value) {
	return String(value == null ? "" : value).replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function truncateText(value, maxLength) {
	value = normalizeText(value);
	if (value.length <= maxLength) return value;
	return value.slice(0, maxLength - 3).replace(/\s+\S*$/, "") + "...";
}

function pad2(value) {
	return value < 10 ? "0" + value : String(value);
}

function formatUtcDate(value) {
	if (!value) return "Unknown";
	var date = value instanceof Date ? value : new Date(value);
	if (isNaN(date.getTime())) return "Unknown";
	return date.getUTCFullYear() + "-" + pad2(date.getUTCMonth() + 1) + "-" + pad2(date.getUTCDate());
}

function formatDateRange(start, end) {
	var startText = formatUtcDate(start);
	var endText = formatUtcDate(end);
	if (startText === "Unknown" && endText === "Unknown") return "Dates to be announced";
	if (startText === endText) return startText + " UTC";
	return startText + " to " + endText + " UTC";
}

function contestPhaseLabel(phase) {
	if (phase === "entry") return "Entries open";
	if (phase === "voting") return "Voting open";
	if (phase === "between") return "Entries closed - voting starts soon";
	if (phase === "finalized") return "Finalized";
	if (phase === "ended") return "Ended";
	if (phase === "upcoming") return "Upcoming";
	return phase ? String(phase) : "Unknown";
}

function linkButton(label, url) {
	return {
		type: 2,
		style: 5,
		label: label,
		url: url
	};
}

function actionButton(label, customId, style) {
	return {
		type: 2,
		style: style || 1,
		label: label,
		custom_id: customId
	};
}

function actionRow(components) {
	return {
		type: 1,
		components: components
	};
}

function ephemeralData(content) {
	return {
		content: content,
		flags: 64
	};
}

function finalizeResponseData(data) {
	var result = Object.assign({}, data || {});
	result.allowed_mentions = { parse: [] };
	return result;
}

function parseCommandPayload(payload) {
	var data = payload && payload.data ? payload.data : {};
	var command = String(data.name || "").toLowerCase();
	var options = Array.isArray(data.options) ? data.options : [];
	var subcommand = "";
	var subcommandOptions = [];
	for (var k = 0; k < options.length; k++) {
		if (options[k] && options[k].type === 1 && options[k].name) {
			subcommand = String(options[k].name).toLowerCase();
			subcommandOptions = Array.isArray(options[k].options) ? options[k].options : [];
			break;
		}
	}
	if (command === "anondraw" && subcommand) {
		command = subcommand;
	} else if (command === "anondraw") {
		command = "status";
		subcommandOptions = options;
	}
	var parsedOptions = {};
	for (var o = 0; o < subcommandOptions.length; o++) {
		var option = subcommandOptions[o];
		if (!option || !option.name || option.value === undefined || option.value === null) continue;
		parsedOptions[String(option.name).toLowerCase()] = option.value;
	}
	return { command: command, options: parsedOptions };
}

function findFocusedOption(options) {
	options = Array.isArray(options) ? options : [];
	for (var k = 0; k < options.length; k++) {
		var option = options[k];
		if (!option || typeof option !== "object") continue;
		if (option.focused) return option;
		if (Array.isArray(option.options)) {
			var nested = findFocusedOption(option.options);
			if (nested) return nested;
		}
	}
	return null;
}

var MAX_INTERACTION_TIMESTAMP_SKEW_MS = 5 * 60 * 1000;

function isFreshInteractionTimestamp(timestamp, now) {
	if (typeof timestamp !== "string" || !/^\d{1,15}$/.test(timestamp)) return false;
	var timestampMs = Number(timestamp) * 1000;
	var currentMs = typeof now === "number" && isFinite(now) ? now : Date.now();
	if (!isFinite(timestampMs)) return false;
	return Math.abs(currentMs - timestampMs) <= MAX_INTERACTION_TIMESTAMP_SKEW_MS;
}

function verifyInteractionSignature(publicKeyHex, signatureHex, timestamp, rawBody, now) {
	try {
		if (typeof publicKeyHex !== "string" || !/^[0-9a-f]{64}$/i.test(publicKeyHex)) return false;
		if (typeof signatureHex !== "string" || !/^[0-9a-f]{128}$/i.test(signatureHex)) return false;
		if (!isFreshInteractionTimestamp(timestamp, now)) return false;
		var spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
		var key = crypto.createPublicKey({
			key: Buffer.concat([spkiPrefix, Buffer.from(publicKeyHex, "hex")]),
			format: "der",
			type: "spki"
		});
		var bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
		var message = Buffer.concat([Buffer.from(String(timestamp), "utf8"), bodyBuffer]);
		return crypto.verify(null, message, key, Buffer.from(signatureHex, "hex"));
	} catch (e) {
		return false;
	}
}

function buildCommandDefinitions() {
	return [{
		name: "anondraw",
		description: "Explore AnonDraw live rooms, artwork, profiles and contests",
		type: 1,
		options: [
			{ type: 1, name: "status", description: "Show live public drawing rooms and player counts" },
			{ type: 1, name: "rooms", description: "Show live public drawing rooms and player counts" },
			{ type: 1, name: "latest", description: "Show the latest public artwork" },
			{ type: 1, name: "random", description: "Show a random public artwork" },
			{ type: 1, name: "top", description: "Show the most-liked public artwork" },
			{
				type: 1,
				name: "room",
				description: "Show a public drawing room and its join link",
				options: [{
					type: 3,
					name: "room",
					description: "Public room name (leave empty for the busiest room)",
					required: false,
					autocomplete: true
				}]
			},
			{
				type: 1,
				name: "profile",
				description: "Show a public AnonDraw profile",
				options: [{
					type: 3,
					name: "user",
					description: "AnonDraw username or numeric user id",
					required: true,
					min_length: 1,
					max_length: 64,
					autocomplete: true
				}]
			},
			{
				type: 1,
				name: "search",
				description: "Search public AnonDraw artwork captions and artists",
				options: [{
					type: 3,
					name: "query",
					description: "Search text (at least 2 characters)",
					required: true,
					min_length: 2,
					max_length: 64
				}]
			},
			{ type: 1, name: "contest", description: "Show the current AnonDraw drawing contest" },
			{ type: 1, name: "invite", description: "Get the canvas and Discord invite links" },
			{ type: 1, name: "help", description: "List available AnonDraw bot commands" }
		]
	}];
}

function DiscordBot(options) {
	options = options || {};
	this.publicKey = typeof options.publicKey === "string" ? options.publicKey : "";
	this.siteUrl = options.siteUrl || DEFAULTS.siteUrl;
	this.inviteUrl = options.inviteUrl || DEFAULTS.inviteUrl;
	this.loadBalancer = options.loadBalancer || {};
	this.now = options.now || function () { return Date.now(); };
	this.logger = options.logger || console;
	this.fetchStatus = options.fetchStatus || this.fetchStatusFromLoadBalancer.bind(this);
	this.getLatestDrawings = options.getLatestDrawings || function (limit, callback) {
		callback(null, []);
	};
	this.getRandomDrawing = options.getRandomDrawing || function (callback) {
		callback(null, null);
	};
	this.getTopDrawings = options.getTopDrawings || function (limit, callback) {
		callback(null, []);
	};
	this.searchDrawings = options.searchDrawings || function (query, limit, callback) {
		callback(null, []);
	};
	this.searchUsers = options.searchUsers || function (query, limit, callback) {
		callback(null, []);
	};
	this.getProfileData = options.getProfileData || function (userId, callback) {
		callback("Profile not found!");
	};
	this.getContestOverview = options.getContestOverview || function (callback) {
		callback(null, null);
	};
}

DiscordBot.DEFAULTS = DEFAULTS;
DiscordBot.summarizeRooms = summarizeRooms;
DiscordBot.verifyInteractionSignature = verifyInteractionSignature;
DiscordBot.isFreshInteractionTimestamp = isFreshInteractionTimestamp;
DiscordBot.MAX_INTERACTION_TIMESTAMP_SKEW_MS = MAX_INTERACTION_TIMESTAMP_SKEW_MS;
DiscordBot.buildRoomUrl = buildRoomUrl;
DiscordBot.buildPostUrl = buildPostUrl;
DiscordBot.buildProfileUrl = buildProfileUrl;
DiscordBot.buildCommandDefinitions = buildCommandDefinitions;

DiscordBot.prototype.fetchStatusFromLoadBalancer = async function fetchStatusFromLoadBalancer() {
	if (!this.loadBalancer.host || !this.loadBalancer.port) {
		return { rooms: {}, activity: {} };
	}
	var requestOptions = { rejectUnauthorized: this.loadBalancer.rejectUnauthorized };
	if (this.loadBalancer.servername) requestOptions.servername = this.loadBalancer.servername;
	if (this.loadBalancer.ca) requestOptions.ca = this.loadBalancer.ca;
	var response = await DiscordWebhook.requestJson(
		"https://" + this.loadBalancer.host + ":" + this.loadBalancer.port + "/getrooms",
		requestOptions
	);
	var data = response && response.data ? response.data : {};
	if (!data || data.error || !data.rooms || typeof data.rooms !== "object") {
		throw new Error("Load balancer returned invalid rooms");
	}
	return {
		rooms: data.rooms,
		activity: data.activity && typeof data.activity === "object" ? data.activity : {}
	};
};

DiscordBot.prototype.getLatestDrawingsAsync = function getLatestDrawingsAsync(limit) {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.getLatestDrawings(limit, function (err, rows) {
				if (err) reject(err);
				else resolve(Array.isArray(rows) ? rows : []);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordBot.prototype.getRandomDrawingAsync = function getRandomDrawingAsync() {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.getRandomDrawing(function (err, row) {
				if (err) reject(err);
				else resolve(row || null);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordBot.prototype.getTopDrawingsAsync = function getTopDrawingsAsync(limit) {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.getTopDrawings(limit, function (err, rows) {
				if (err) reject(err);
				else resolve(Array.isArray(rows) ? rows : []);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordBot.prototype.searchDrawingsAsync = function searchDrawingsAsync(query, limit) {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.searchDrawings(query, limit, function (err, rows) {
				if (err) reject(err);
				else resolve(Array.isArray(rows) ? rows : []);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordBot.prototype.searchUsersAsync = function searchUsersAsync(query, limit) {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.searchUsers(query, limit, function (err, rows) {
				if (err) reject(err);
				else resolve(Array.isArray(rows) ? rows : []);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordBot.prototype.getProfileDataAsync = function getProfileDataAsync(userId) {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.getProfileData(userId, function (err, profile) {
				if (err) reject(err);
				else resolve(profile || null);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordBot.prototype.getContestOverviewAsync = function getContestOverviewAsync() {
	var self = this;
	return new Promise(function (resolve, reject) {
		try {
			self.getContestOverview(function (err, data) {
				if (err) reject(err);
				else resolve(data || null);
			});
		} catch (e) {
			reject(e);
		}
	});
};

DiscordBot.prototype.buildStatusResponse = async function buildStatusResponse() {
	var status = await this.fetchStatus();
	var summary = summarizeRooms(status);
	var rooms = summary.rooms.slice(0, 10);
	var fields = rooms.map(function (entry) {
		return {
			name: "Room " + entry.room,
			value: entry.players + (entry.players === 1 ? " person" : " people") + " · [Open room](" + buildRoomUrl(this.siteUrl, entry.room) + ")",
			inline: true
		};
	}.bind(this));
	var description = summary.totalPlayers
		? summary.totalPlayers + (summary.totalPlayers === 1 ? " person is" : " people are") + " online across " + summary.roomCount + " public " + (summary.roomCount === 1 ? "room" : "rooms") + "."
		: "The public canvas is quiet right now. Open it and start a drawing.";
	var embed = {
		title: "AnonDraw live rooms",
		description: description,
		url: buildRoomUrl(this.siteUrl, "main"),
		color: summary.totalPlayers ? 0x4f8cff : 0x64748b,
		fields: fields,
		footer: { text: "Live counts from AnonDraw" }
	};
	return { content: "", embeds: [embed] };
};

DiscordBot.prototype.buildLatestResponse = async function buildLatestResponse() {
	var self = this;
	var posts = await self.getLatestDrawingsAsync(5);
	if (!posts.length) {
		return { content: "No public artwork has been shared yet. Be the first: " + buildRoomUrl(self.siteUrl, "main") };
	}
	var lines = posts.map(function (post) {
		var name = post.last_username || ("User " + (post.userid || ""));
		var caption = String(post.story || "").replace(/\s+/g, " ").trim();
		if (caption.length > 80) caption = caption.slice(0, 77).replace(/\s+\S*$/, "") + "...";
		var label = caption ? caption + " — " + name : (post.image ? "Drawing" : "Post") + " by " + name;
		return "- [" + label.replace(/[\[\]]/g, "") + "](" + buildPostUrl(self.siteUrl, post.id) + ")";
	});
	return {
		content: "Latest public art on AnonDraw:\n" + lines.join("\n")
	};
};

DiscordBot.prototype.buildTopResponse = async function buildTopResponse() {
	var self = this;
	var posts = await self.getTopDrawingsAsync(5);
	if (!posts.length) {
		return { content: "No public artwork has been shared yet. Be the first: " + buildRoomUrl(self.siteUrl, "main") };
	}
	var lines = posts.map(function (post) {
		var name = post.last_username || ("User " + (post.userid || ""));
		var caption = String(post.story || "").replace(/\s+/g, " ").trim();
		if (caption.length > 70) caption = caption.slice(0, 67).replace(/\s+\S*$/, "") + "...";
		var label = caption ? caption + " — " + name : (post.image ? "Drawing" : "Post") + " by " + name;
		var stats = [];
		if (post.likeCount !== undefined) {
			var likes = Number(post.likeCount) || 0;
			stats.push(likes + (likes === 1 ? " like" : " likes"));
		}
		if (post.commentCount !== undefined) {
			var comments = Number(post.commentCount) || 0;
			stats.push(comments + (comments === 1 ? " comment" : " comments"));
		}
		return "- [" + label.replace(/[\[\]]/g, "") + "](" + buildPostUrl(self.siteUrl, post.id) + ")" + (stats.length ? " — " + stats.join(", ") : "");
	});
	return {
		content: "Top public art on AnonDraw (by likes):\n" + lines.join("\n")
	};
};

DiscordBot.prototype.buildSearchResponse = async function buildSearchResponse(queryInput) {
	var self = this;
	var query = normalizeText(queryInput);
	if (query.length < 2) return ephemeralData("Enter at least 2 characters to search public artwork.");
	var posts = await self.searchDrawingsAsync(query.slice(0, 64), 5);
	if (!posts.length) return ephemeralData("No public artwork found for \"" + truncateText(query, 80) + "\".");
	var lines = posts.map(function (post) {
		var name = post.last_username || ("User " + (post.userid || ""));
		var caption = String(post.story || "").replace(/\s+/g, " ").trim();
		if (caption.length > 80) caption = caption.slice(0, 77).replace(/\s+\S*$/, "") + "...";
		var label = caption ? caption + " — " + name : (post.image ? "Drawing" : "Post") + " by " + name;
		return "- [" + label.replace(/[\[\]]/g, "") + "](" + buildPostUrl(self.siteUrl, post.id) + ")";
	});
	return {
		content: "Public artwork matching \"" + truncateText(query, 80) + "\":\n" + lines.join("\n"),
		flags: 64
	};
};

DiscordBot.prototype.buildRandomResponse = async function buildRandomResponse() {
	var self = this;
	var post = await self.getRandomDrawingAsync();
	if (!post || !post.id) {
		return ephemeralData("No public artwork has been shared yet. Be the first: " + buildRoomUrl(self.siteUrl, "main"));
	}
	var author = normalizeText(post.last_username) || ("User " + (post.userid || ""));
	var postUrl = buildPostUrl(self.siteUrl, post.id);
	var imageId = typeof post.image === "string" && /^[a-z0-9]{48}$/.test(post.image) ? post.image : "";
	var story = truncateText(post.story, 500);
	var embed = {
		title: truncateText("Random AnonDraw artwork by " + author, 256),
		url: postUrl,
		description: story || "A public artwork shared on AnonDraw.",
		color: 0x4f8cff,
		fields: [{
			name: "Artist",
			value: "[" + author.replace(/[\[\]]/g, "") + "](" + buildProfileUrl(self.siteUrl, post.userid || "") + ")",
			inline: true
		}],
		footer: { text: "AnonDraw public gallery" }
	};
	if (imageId) embed.image = { url: buildSiteBase(self.siteUrl) + "/userimages/" + imageId + ".png" };
	if (post.created) {
		var created = new Date(post.created);
		if (!isNaN(created.getTime())) embed.timestamp = created.toISOString();
	}
	return {
		embeds: [embed],
		components: [actionRow([
			linkButton("Open artwork", postUrl),
			actionButton("Another random", "anondraw:random", 1)
		])]
	};
};

DiscordBot.prototype.roomDrawingActive = function roomDrawingActive(status, room) {
	var activity = status && status.activity && typeof status.activity === "object" ? status.activity[room] : null;
	if (!activity || typeof activity !== "object") return false;
	var drawingSince = Number(activity.drawingSince);
	var lastDrawingAt = Number(activity.lastDrawingAt);
	if (!isFinite(drawingSince) || !isFinite(lastDrawingAt)) return false;
	if (lastDrawingAt < drawingSince) return false;
	if (lastDrawingAt - drawingSince < 60000) return false;
	return this.now() - lastDrawingAt <= 45000;
};

DiscordBot.prototype.buildRoomResponse = async function buildRoomResponse(roomInput) {
	var status = await this.fetchStatus();
	var summary = summarizeRooms(status);
	var requested = typeof roomInput === "string" ? roomInput.trim() : "";
	if (!requested) requested = summary.rooms.length ? summary.rooms[0].room : "main";
	if (!isValidRoomName(requested)) {
		return ephemeralData("That doesn't look like a valid public room name. Room names use letters, numbers and underscores.");
	}
	if (!isPublicDrawingRoom(requested)) {
		return ephemeralData("Private and game rooms are not listed by the bot.");
	}
	var active = null;
	for (var k = 0; k < summary.rooms.length; k++) {
		if (summary.rooms[k].room === requested) {
			active = summary.rooms[k];
			break;
		}
	}
	var drawing = this.roomDrawingActive(status, requested);
	var roomUrl = buildRoomUrl(this.siteUrl, requested);
	var description = active
		? active.players + (active.players === 1 ? " person is" : " people are") + " in this public room right now."
		: "This public room is quiet right now - be the first to draw.";
	if (drawing) description += " Sustained drawing activity is happening here.";
	var fields = [];
	if (active) fields.push({ name: "Players", value: String(active.players), inline: true });
	fields.push({ name: "Drawing", value: drawing ? "Active" : "No sustained activity", inline: true });
	return {
		embeds: [{
			title: truncateText("AnonDraw room: " + requested, 256),
			url: roomUrl,
			description: description,
			color: active ? 0x4f8cff : 0x64748b,
			fields: fields,
			footer: { text: "Live counts from AnonDraw" }
		}],
		components: [actionRow([linkButton("Open room", roomUrl)])]
	};
};

DiscordBot.prototype.resolveProfileUser = async function resolveProfileUser(query) {
	query = normalizeText(query);
	if (!query) return null;
	var profileId = 0;
	var profile = null;
	if (/^\d{1,10}$/.test(query)) {
		profileId = parseInt(query, 10);
		if (profileId > 0) {
			try {
				profile = await this.getProfileDataAsync(profileId);
			} catch (e) {
				profile = null;
			}
		}
	}
	if (profile && profileId) return { id: profileId, profile: profile };
	if (query.length < 2) return null;
	var rows = await this.searchUsersAsync(query.slice(0, 64), 5);
	if (!rows.length) return null;
	var lower = query.toLowerCase();
	var chosen = null;
	for (var k = 0; k < rows.length; k++) {
		if (String(rows[k].last_username || "").toLowerCase() === lower) {
			chosen = rows[k];
			break;
		}
	}
	if (!chosen) return null;
	profileId = parseInt(chosen.id, 10);
	if (!profileId || profileId < 1) return null;
	profile = await this.getProfileDataAsync(profileId);
	if (!profile) return null;
	return { id: profileId, profile: profile };
};

DiscordBot.prototype.buildProfileResponse = async function buildProfileResponse(userInput) {
	var query = normalizeText(userInput);
	if (!query) return ephemeralData("Provide an AnonDraw username or numeric user id.");
	var resolved;
	try {
		resolved = await this.resolveProfileUser(query);
	} catch (e) {
		this.logger.log("[DISCORD BOT] Profile lookup failed: " + (e && e.message ? e.message : e));
		return ephemeralData("Could not load that AnonDraw profile. Please try again later.");
	}
	if (!resolved) return ephemeralData("No AnonDraw profile found for \"" + truncateText(query, 80) + "\".");
	var profile = resolved.profile;
	var name = normalizeText(profile.last_username) || ("User " + resolved.id);
	var profileUrl = buildProfileUrl(this.siteUrl, resolved.id);
	var bio = truncateText(profile.bio, 600);
	var fields = [
		{ name: "Reputation", value: String(Number(profile.reputation) || 0), inline: true },
		{ name: "Friends", value: String(Number(profile.friendCount) || 0), inline: true },
		{ name: "Joined", value: formatUtcDate(profile.registered), inline: true }
	];
	if (profile.discordBadge) {
		fields.push({ name: "Discord", value: "Linked", inline: true });
	}
	var embed = {
		title: truncateText(name + " — AnonDraw profile", 256),
		url: profileUrl,
		description: bio || "No bio yet.",
		color: 0x4f8cff,
		fields: fields,
		footer: { text: "AnonDraw profile" }
	};
	if (typeof profile.profileImage === "string" && /^[a-z0-9]{48}$/.test(profile.profileImage)) {
		embed.thumbnail = { url: buildSiteBase(this.siteUrl) + "/userimages/" + profile.profileImage + ".png" };
	}
	return {
		embeds: [embed],
		components: [actionRow([linkButton("Open profile", profileUrl)])]
	};
};

DiscordBot.prototype.buildContestResponse = async function buildContestResponse() {
	var data;
	try {
		data = await this.getContestOverviewAsync();
	} catch (e) {
		this.logger.log("[DISCORD BOT] Contest lookup failed: " + (e && e.message ? e.message : e));
		return ephemeralData("Could not load the current contest. Please try again later.");
	}
	var contest = data && data.contest ? data.contest : null;
	if (!contest) return ephemeralData("No AnonDraw contest is available right now.");
	var month = parseInt(contest.month, 10);
	var year = parseInt(contest.year, 10);
	var monthName = month >= 1 && month <= 12 ? MONTH_NAMES[month - 1] : String(contest.month || "");
	var title = truncateText("AnonDraw contest — " + monthName + " " + (year || ""), 256);
	var contestUrl = buildSiteBase(this.siteUrl) + "/contest";
	return {
		embeds: [{
			title: title,
			url: contestUrl,
			description: contest.theme ? "Theme: " + truncateText(contest.theme, 500) : "Open theme",
			color: 0x7c6cff,
			fields: [
				{ name: "Phase", value: contestPhaseLabel(contest.phase), inline: true },
				{ name: "Entries", value: formatDateRange(contest.entryStart, contest.entryEnd), inline: false },
				{ name: "Voting", value: formatDateRange(contest.votingStart, contest.votingEnd), inline: false }
			],
			footer: { text: "AnonDraw contests" }
		}],
		components: [actionRow([linkButton("View contest", contestUrl)])]
	};
};

DiscordBot.prototype.buildHelpResponse = function buildHelpResponse() {
	return {
		content: [
			"AnonDraw commands:",
			"- `/anondraw status` / `/anondraw rooms` — live public room counts",
			"- `/anondraw room [room]` — stats and join link for a public room",
			"- `/anondraw latest` — latest public artwork",
			"- `/anondraw random` — a random public artwork",
			"- `/anondraw top` — most-liked public artwork",
			"- `/anondraw profile <user>` — public artist profile",
			"- `/anondraw search <query>` — search public artwork",
			"- `/anondraw contest` — current drawing contest",
			"- `/anondraw invite` — canvas and Discord invite links",
			"- `/anondraw help` — this message"
		].join("\n"),
		flags: 64
	};
};

DiscordBot.prototype.buildCommandResponse = async function buildCommandResponse(payload) {
	var parsed = parseCommandPayload(payload);
	var command = parsed.command;
	var responseData;
	try {
		if (command === "status" || command === "rooms") {
			responseData = await this.buildStatusResponse();
		} else if (command === "latest") {
			responseData = await this.buildLatestResponse();
		} else if (command === "random") {
			responseData = await this.buildRandomResponse();
		} else if (command === "top") {
			responseData = await this.buildTopResponse();
		} else if (command === "room") {
			responseData = await this.buildRoomResponse(parsed.options.room);
		} else if (command === "profile") {
			responseData = await this.buildProfileResponse(parsed.options.user);
		} else if (command === "search") {
			responseData = await this.buildSearchResponse(parsed.options.query);
		} else if (command === "contest") {
			responseData = await this.buildContestResponse();
		} else if (command === "invite") {
			responseData = {
				content: "Draw with the AnonDraw community: " + buildRoomUrl(this.siteUrl, "main") + "\nJoin the Discord: " + this.inviteUrl
			};
		} else {
			responseData = this.buildHelpResponse();
		}
	} catch (e) {
		this.logger.log("[DISCORD BOT] Command failed for " + command + ": " + (e && e.message ? e.message : e));
		responseData = ephemeralData("Something went wrong while running that command. Please try again.");
	}
	return {
		type: 4,
		data: finalizeResponseData(responseData)
	};
};

DiscordBot.prototype.buildAutocompleteResponse = async function buildAutocompleteResponse(payload) {
	var data = payload && payload.data ? payload.data : {};
	var focused = findFocusedOption(data.options);
	if (!focused) return { type: 8, data: { choices: [] } };
	var focusedName = String(focused.name || "").toLowerCase();
	if (focusedName === "user") {
		var userQuery = normalizeText(focused.value);
		if (userQuery.length < 2) return { type: 8, data: { choices: [] } };
		try {
			var users = await this.searchUsersAsync(userQuery.slice(0, 64), 10);
			return {
				type: 8,
				data: {
					choices: users.slice(0, 25).map(function (user) {
						var label = normalizeText(user.last_username) || ("User " + user.id);
						return { name: truncateText(label + " (#" + user.id + ")", 100), value: String(user.id).slice(0, 100) };
					})
				}
			};
		} catch (e) {
			this.logger.log("[DISCORD BOT] User autocomplete failed: " + (e && e.message ? e.message : e));
			return { type: 8, data: { choices: [] } };
		}
	}
	if (focusedName !== "room") {
		return { type: 8, data: { choices: [] } };
	}
	var query = normalizeText(focused.value).toLowerCase();
	try {
		var status = await this.fetchStatus();
		var summary = summarizeRooms(status);
		var choices = [];
		var seen = Object.create(null);
		function addChoice(room, label) {
			if (!room || seen[room]) return;
			if (query && String(room).toLowerCase().indexOf(query) === -1) return;
			seen[room] = true;
			choices.push({ name: truncateText(label, 100), value: room.slice(0, 100) });
		}
		for (var k = 0; k < summary.rooms.length; k++) {
			var entry = summary.rooms[k];
			addChoice(entry.room, entry.room + " (" + entry.players + " online)");
		}
		addChoice("main", "main (public canvas)");
		return { type: 8, data: { choices: choices.slice(0, 25) } };
	} catch (e) {
		this.logger.log("[DISCORD BOT] Autocomplete failed: " + (e && e.message ? e.message : e));
		return { type: 8, data: { choices: [] } };
	}
};

DiscordBot.prototype.buildComponentResponse = async function buildComponentResponse(payload) {
	var data = payload && payload.data ? payload.data : {};
	var customId = typeof data.custom_id === "string" ? data.custom_id : "";
	if (customId === "anondraw:random") {
		try {
			var randomData = await this.buildRandomResponse();
			if (randomData && Array.isArray(randomData.embeds) && randomData.embeds.length) {
				return { type: 7, data: finalizeResponseData(randomData) };
			}
			return {
				type: 4,
				data: finalizeResponseData(ephemeralData(randomData && randomData.content ? randomData.content : "No public artwork is available right now."))
			};
		} catch (e) {
			this.logger.log("[DISCORD BOT] Random button failed: " + (e && e.message ? e.message : e));
			return {
				type: 4,
				data: finalizeResponseData(ephemeralData("Could not load another random artwork. Please try again."))
			};
		}
	}
	return {
		type: 4,
		data: finalizeResponseData(ephemeralData("That button is no longer supported."))
	};
};

DiscordBot.prototype.handleInteraction = async function handleInteraction(headers, rawBody) {
	headers = headers || {};
	var signature = headers["x-signature-ed25519"];
	var timestamp = headers["x-signature-timestamp"];
	if (!verifyInteractionSignature(this.publicKey, signature, timestamp, rawBody, this.now())) {
		return { statusCode: 401, body: { error: "Invalid request signature" } };
	}
	var payload;
	try {
		payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || ""));
	} catch (e) {
		return { statusCode: 400, body: { error: "Invalid JSON body" } };
	}
	if (!payload || typeof payload !== "object") {
		return { statusCode: 400, body: { error: "Invalid interaction" } };
	}
	if (payload.type === 1) {
		return { statusCode: 200, body: { type: 1 } };
	}
	if (payload.type === 2) {
		return { statusCode: 200, body: await this.buildCommandResponse(payload) };
	}
	if (payload.type === 3) {
		return { statusCode: 200, body: await this.buildComponentResponse(payload) };
	}
	if (payload.type === 4) {
		return { statusCode: 200, body: await this.buildAutocompleteResponse(payload) };
	}
	return { statusCode: 400, body: { error: "Unsupported interaction type" } };
};

module.exports = DiscordBot;
