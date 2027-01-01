"use strict";

var crypto = require("crypto");
var DiscordWebhook = require("./DiscordWebhook.js");

var DEFAULTS = {
	siteUrl: "https://www.anondraw.com/",
	inviteUrl: "https://discord.gg/MD5x8qE"
};

function isPublicDrawingRoom(room) {
	if (typeof room !== "string" || !room) return false;
	if (room.indexOf("private_") === 0) return false;
	if (room.indexOf("game_") === 0 || room.indexOf("private_game_") === 0) return false;
	return true;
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

function buildRoomUrl(siteUrl, room) {
	var base = String(siteUrl || DEFAULTS.siteUrl).replace(/\/+$/, "");
	return base + "/collab#" + encodeURIComponent(room);
}

function buildPostUrl(siteUrl, postId) {
	var base = String(siteUrl || DEFAULTS.siteUrl).replace(/\/+$/, "");
	return base + "/post/" + encodeURIComponent(String(postId));
}

function verifyInteractionSignature(publicKeyHex, signatureHex, timestamp, rawBody) {
	try {
		if (typeof publicKeyHex !== "string" || !/^[0-9a-f]{64}$/i.test(publicKeyHex)) return false;
		if (typeof signatureHex !== "string" || !/^[0-9a-f]{128}$/i.test(signatureHex)) return false;
		if (!timestamp) return false;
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
}

DiscordBot.DEFAULTS = DEFAULTS;
DiscordBot.summarizeRooms = summarizeRooms;
DiscordBot.verifyInteractionSignature = verifyInteractionSignature;
DiscordBot.buildRoomUrl = buildRoomUrl;
DiscordBot.buildPostUrl = buildPostUrl;

DiscordBot.prototype.fetchStatusFromLoadBalancer = async function fetchStatusFromLoadBalancer() {
	if (!this.loadBalancer.host || !this.loadBalancer.port) {
		return { rooms: {}, activity: {} };
	}
	var response = await DiscordWebhook.requestJson(
		"https://" + this.loadBalancer.host + ":" + this.loadBalancer.port + "/getrooms",
		{ rejectUnauthorized: this.loadBalancer.rejectUnauthorized }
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

DiscordBot.prototype.buildCommandResponse = async function buildCommandResponse(payload) {
	var data = payload && payload.data ? payload.data : {};
	var command = String(data.name || "").toLowerCase();
	var options = Array.isArray(data.options) ? data.options : [];
	var subcommand = "";
	for (var k = 0; k < options.length; k++) {
		if (options[k] && options[k].type === 1 && options[k].name) {
			subcommand = String(options[k].name).toLowerCase();
			break;
		}
	}
	if (command === "anondraw" && subcommand) command = subcommand;
	else if (command === "anondraw") command = "status";

	var responseData;
	if (command === "status" || command === "rooms") {
		responseData = await this.buildStatusResponse();
	} else if (command === "latest") {
		responseData = await this.buildLatestResponse();
	} else if (command === "invite") {
		responseData = {
			content: "Draw with the AnonDraw community: " + buildRoomUrl(this.siteUrl, "main") + "\nJoin the Discord: " + this.inviteUrl
		};
	} else {
		responseData = {
			content: "AnonDraw commands: `/anondraw status`, `/anondraw rooms`, `/anondraw latest`, `/anondraw invite`."
		};
	}
	responseData.allowed_mentions = { parse: [] };
	return {
		type: 4,
		data: responseData
	};
};

DiscordBot.prototype.handleInteraction = async function handleInteraction(headers, rawBody) {
	headers = headers || {};
	var signature = headers["x-signature-ed25519"];
	var timestamp = headers["x-signature-timestamp"];
	if (!verifyInteractionSignature(this.publicKey, signature, timestamp, rawBody)) {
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
	return { statusCode: 400, body: { error: "Unsupported interaction type" } };
};

module.exports = DiscordBot;
