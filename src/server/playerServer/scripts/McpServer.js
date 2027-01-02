"use strict";

var crypto = require("crypto");
var fs = require("fs");
var https = require("https");
var path = require("path");
var vm = require("vm");

var SERVER_INFO = {
	name: "AnonDraw",
	version: "1.0.0",
	title: "AnonDraw",
	websiteUrl: "https://www.anondraw.com"
};
var MODERN_PROTOCOL_VERSION = "2026-07-28";
var LEGACY_PROTOCOL_VERSIONS = [
	"2025-11-25",
	"2025-06-18",
	"2025-03-26",
	"2024-11-05"
];
var SUPPORTED_PROTOCOL_VERSIONS = [MODERN_PROTOCOL_VERSION].concat(LEGACY_PROTOCOL_VERSIONS);
var MAX_BODY_BYTES = 64 * 1024;
var MAX_RESPONSE_BYTES = 512 * 1024;
var REQUEST_TIMEOUT_MS = 3000;
var ROOMS_CACHE_MS = 2000;
var ROOM_ACTIVITY_WINDOW_MS = 120000;
var DEFAULT_SITE_URL = "https://www.anondraw.com";
var SERVER_CARD_SCHEMA_URL = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
var SERVER_CARD_NAME = "com.anondraw/mcp";
var SERVER_CARD_DESCRIPTION = "Read-only discovery of AnonDraw public rooms, artwork, profiles, contests, guides and FAQ.";
var AI_CATALOG_IDENTIFIER = "urn:air:anondraw.com:mcp:anondraw";
var INSTRUCTIONS = "Read-only tools for AnonDraw, a free browser-based multiplayer drawing canvas and online paint pad. Guests can draw with friends or strangers on a shared infinite canvas, create private invite-only rooms, play an online pictionary-style drawing game, browse public artwork, profiles and monthly contests, and read guides and FAQ. Use get_canvas_links for direct links, get_public_rooms for live rooms, and get_guides/get_faq for help content. Public documentation for assistants is at https://www.anondraw.com/llms.txt and the MCP server card is at https://www.anondraw.com/mcp/server-card. This server is public and read-only; it cannot modify drawings, accounts, rooms or settings and requires no login or API key.";

function normalizeSiteUrl(value) {
	var siteUrl = typeof value === "string" && value.trim() ? value.trim() : DEFAULT_SITE_URL;
	return siteUrl.replace(/\/+$/, "");
}

function isPlainObject(value) {
	return !!(value && typeof value === "object" && !Array.isArray(value));
}

function clampInteger(value, fallback, min, max) {
	var number = parseInt(value, 10);
	if (!isFinite(number)) number = fallback;
	if (number < min) number = min;
	if (number > max) number = max;
	return number;
}

function cleanQuery(value, maxLength) {
	if (typeof value !== "string") return "";
	return value.replace(/\s+/g, " ").trim().slice(0, maxLength || 64);
}

function formatDate(value) {
	if (!value) return null;
	var date = value instanceof Date ? value : new Date(value);
	if (isNaN(date.getTime())) return null;
	return date.toISOString();
}

function isImageId(value) {
	return typeof value === "string" && /^[a-z0-9]{48}$/.test(value);
}

function plainText(value, maxLength) {
	var text = String(value === undefined || value === null ? "" : value);
	text = text.replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)");
	text = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
	if (maxLength && text.length > maxLength) {
		text = text.slice(0, maxLength - 3).replace(/\s+\S*$/, "") + "...";
	}
	return text;
}

function loadSeoContent(filePath, sandbox) {
	try {
		if (!filePath || !fs.existsSync(filePath)) return null;
		var source = fs.readFileSync(filePath, "utf8");
		var context = sandbox || {};
		vm.createContext(context);
		vm.runInContext(source, context, { filename: filePath, timeout: 1500 });
		return context.SeoContent || null;
	} catch (e) {
		return null;
	}
}

function isAllowedOrigin(origin) {
	if (typeof origin !== "string" || !origin) return true;
	if (origin === "null") return false;
	return /^[a-z][a-z0-9+.-]*:\/\/[^\s/]+$/i.test(origin);
}

function jsonRpcResult(id, result) {
	return { jsonrpc: "2.0", id: id, result: result };
}

function jsonRpcError(id, code, message, data) {
	var error = { code: code, message: message };
	if (data !== undefined) error.data = data;
	return { jsonrpc: "2.0", id: id === undefined ? null : id, error: error };
}

function rpcSuccess(id, result) {
	return { statusCode: 200, body: jsonRpcResult(id, result) };
}

function rpcError(id, code, message, data, statusCode) {
	return {
		statusCode: statusCode || 200,
		body: jsonRpcError(id, code, message, data)
	};
}

function withServerMeta(result) {
	var copy = {};
	if (isPlainObject(result)) {
		for (var key in result) {
			if (Object.prototype.hasOwnProperty.call(result, key)) copy[key] = result[key];
		}
	}
	var meta = {};
	if (isPlainObject(copy._meta)) {
		for (var metaKey in copy._meta) {
			if (Object.prototype.hasOwnProperty.call(copy._meta, metaKey)) meta[metaKey] = copy._meta[metaKey];
		}
	}
	meta["io.modelcontextprotocol/serverInfo"] = {
		name: SERVER_INFO.name,
		version: SERVER_INFO.version
	};
	copy._meta = meta;
	copy.resultType = "complete";
	return copy;
}

function headerString(headers, name) {
	if (!headers) return null;
	var value = headers[name];
	if (typeof value !== "string") return null;
	value = value.trim();
	return value || null;
}

function decodeHeaderValue(value) {
	if (typeof value !== "string") return null;
	if (value.indexOf("=?base64?") === 0 && value.slice(-2) === "?=") {
		try {
			return Buffer.from(value.slice(9, -2), "base64").toString("utf8");
		} catch (e) {
			return null;
		}
	}
	return value;
}

function createToolDefinitions() {
	return [{
		name: "get_public_rooms",
		title: "Get public AnonDraw rooms",
		description: "List currently open public AnonDraw rooms on the free multiplayer drawing canvas, with player counts and recent drawing activity. Read-only.",
		inputSchema: {
			type: "object",
			properties: {
				include_empty: {
					type: "boolean",
					description: "Include rooms with zero connected players. Defaults to false."
				},
				limit: {
					type: "integer",
					minimum: 1,
					maximum: 50,
					description: "Maximum number of rooms to return. Defaults to 20."
				}
			},
			additionalProperties: false
		}
	}, {
		name: "get_public_gallery",
		title: "Get recent public artwork",
		description: "Get recently shared public artwork and drawings from the AnonDraw community gallery. NSFW and non-indexable posts are excluded. Read-only.",
		inputSchema: {
			type: "object",
			properties: {
				limit: {
					type: "integer",
					minimum: 1,
					maximum: 10,
					description: "Number of artworks to return. Defaults to 5."
				}
			},
			additionalProperties: false
		}
	}, {
		name: "search_public_artwork",
		title: "Search public artwork",
		description: "Search public AnonDraw drawings, paintings and artwork captions or artist names. NSFW and non-indexable posts are excluded. Read-only.",
		inputSchema: {
			type: "object",
			properties: {
				query: {
					type: "string",
					minLength: 1,
					maxLength: 64,
					description: "Text to search for in artwork captions and artist names."
				},
				limit: {
					type: "integer",
					minimum: 1,
					maximum: 10,
					description: "Maximum number of results. Defaults to 5."
				}
			},
			required: ["query"],
			additionalProperties: false
		}
	}, {
		name: "search_players",
		title: "Search public AnonDraw players",
		description: "Search public AnonDraw players by username. An empty query returns top players by reputation. Read-only.",
		inputSchema: {
			type: "object",
			properties: {
				query: {
					type: "string",
					maxLength: 64,
					description: "Username text to search for. Leave empty to list top players."
				},
				limit: {
					type: "integer",
					minimum: 1,
					maximum: 20,
					description: "Maximum number of players to return. Defaults to 10."
				}
			},
			additionalProperties: false
		}
	}, {
		name: "get_player_profile",
		title: "Get public player profile",
		description: "Get a public AnonDraw player profile by numeric user ID or username. Read-only; never returns private account data.",
		inputSchema: {
			type: "object",
			properties: {
				userid: {
					type: "integer",
					minimum: 1,
					description: "Numeric AnonDraw user ID."
				},
				username: {
					type: "string",
					minLength: 1,
					maxLength: 64,
					description: "Username to look up. Used when userid is not supplied."
				}
			},
			additionalProperties: false
		}
	}, {
		name: "get_contest_info",
		title: "Get AnonDraw contest information",
		description: "Get the current AnonDraw monthly online drawing contest theme, phase, schedule and recent winners. Read-only.",
		inputSchema: {
			type: "object",
			properties: {},
			additionalProperties: false
		}
	}, {
		name: "get_faq",
		title: "Search AnonDraw FAQ",
		description: "Search or list AnonDraw frequently asked questions about drawing online, private rooms, the drawing game, ink, reputation, rules and accounts.",
		inputSchema: {
			type: "object",
			properties: {
				query: {
					type: "string",
					maxLength: 120,
					description: "Optional keywords to filter questions and answers."
				},
				limit: {
					type: "integer",
					minimum: 1,
					maximum: 25,
					description: "Maximum number of FAQ entries to return. Defaults to 10 when searching or 25 when listing."
				}
			},
			additionalProperties: false
		}
	}, {
		name: "get_guides",
		title: "Get AnonDraw guides",
		description: "List and search AnonDraw step-by-step guides for drawing with friends, private rooms, online whiteboards, team-building drawing games, drawing on a tablet and animation export.",
		inputSchema: {
			type: "object",
			properties: {
				query: {
					type: "string",
					maxLength: 120,
					description: "Optional keywords to filter guides."
				}
			},
			additionalProperties: false
		}
	}, {
		name: "get_canvas_links",
		title: "Get AnonDraw canvas links",
		description: "Get direct links to open the free multiplayer drawing canvas, create a private drawing room, play the online drawing game, browse the gallery and read help, guides or assistant documentation.",
		inputSchema: {
			type: "object",
			properties: {},
			additionalProperties: false
		}
	}].map(function (tool) {
		tool.annotations = {
			readOnlyHint: true,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false
		};
		return tool;
	});
}

function validateArguments(schema, value, location, errors) {
	location = location || "arguments";
	if (!schema || typeof schema !== "object") return;
	if (schema.type === "object") {
		if (!isPlainObject(value)) {
			errors.push(location + " must be an object");
			return;
		}
		var properties = schema.properties || {};
		if (schema.required) {
			for (var r = 0; r < schema.required.length; r++) {
				if (!Object.prototype.hasOwnProperty.call(value, schema.required[r])) {
					errors.push(location + "." + schema.required[r] + " is required");
				}
			}
		}
		for (var key in value) {
			if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
			if (!Object.prototype.hasOwnProperty.call(properties, key)) {
				if (schema.additionalProperties === false) errors.push(location + "." + key + " is not allowed");
				continue;
			}
			validateArguments(properties[key], value[key], location + "." + key, errors);
		}
		return;
	}
	if (value === undefined) return;
	if (schema.type === "string") {
		if (typeof value !== "string") {
			errors.push(location + " must be a string");
			return;
		}
		if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(location + " is too short");
		if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(location + " is too long");
	} else if (schema.type === "boolean") {
		if (typeof value !== "boolean") errors.push(location + " must be a boolean");
	} else if (schema.type === "integer") {
		if (typeof value !== "number" || !isFinite(value) || Math.floor(value) !== value) {
			errors.push(location + " must be an integer");
			return;
		}
		if (schema.minimum !== undefined && value < schema.minimum) errors.push(location + " is too small");
		if (schema.maximum !== undefined && value > schema.maximum) errors.push(location + " is too large");
	} else if (schema.type === "number") {
		if (typeof value !== "number" || !isFinite(value)) {
			errors.push(location + " must be a number");
			return;
		}
		if (schema.minimum !== undefined && value < schema.minimum) errors.push(location + " is too small");
		if (schema.maximum !== undefined && value > schema.maximum) errors.push(location + " is too large");
	}
}

function McpServer(options) {
	options = options || {};
	this.siteUrl = normalizeSiteUrl(options.siteUrl);
	this.playerDatabase = options.playerDatabase || {};
	this.contestManager = options.contestManager || null;
	this.loadBalancerOptions = options.loadBalancerOptions || null;
	this.https = options.https || https;
	this.now = typeof options.now === "function" ? options.now : function () { return Date.now(); };
	this.seoContentPath = options.seoContentPath || path.resolve(__dirname, "../../../client/src/scripts/SeoContent.js");
	this.seoContent = options.seoContent !== undefined ? options.seoContent : loadSeoContent(this.seoContentPath);
	this.roomsCache = { at: 0, data: null, waiters: null };
	this.tools = createToolDefinitions();
	this.toolsByName = Object.create(null);
	for (var k = 0; k < this.tools.length; k++) this.toolsByName[this.tools[k].name] = this.tools[k];
}

McpServer.prototype.requestJson = function requestJson(baseOptions, requestPath, callback) {
	var finished = false;
	var request;
	function finish(err, data) {
		if (finished) return;
		finished = true;
		callback(err, data);
	}
	var options = {
		hostname: baseOptions.hostname,
		port: baseOptions.port,
		method: "GET",
		path: requestPath,
		rejectUnauthorized: baseOptions.rejectUnauthorized
	};
	if (baseOptions.servername) options.servername = baseOptions.servername;
	if (baseOptions.ca) options.ca = baseOptions.ca;
	try {
		request = this.https.request(options, function (res) {
			var body = "";
			var size = 0;
			res.on("data", function (chunk) {
				if (finished) return;
				size += chunk.length;
				if (size > MAX_RESPONSE_BYTES) {
					finish(new Error("Response was too large"));
					if (request && typeof request.destroy === "function") {
						try { request.destroy(); } catch (e) {}
					}
					return;
				}
				body += chunk;
			});
			res.on("end", function () {
				if (finished) return;
				if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
					finish(new Error("Service returned HTTP " + res.statusCode));
					return;
				}
				var parsed;
				try {
					parsed = JSON.parse(body);
				} catch (e) {
					finish(new Error("Invalid JSON response"));
					return;
				}
				if (!isPlainObject(parsed)) {
					finish(new Error("Invalid response"));
					return;
				}
				if (Object.prototype.hasOwnProperty.call(parsed, "error") && parsed.error) {
					finish(new Error("Service returned an error"));
					return;
				}
				finish(null, parsed);
			});
			res.on("error", function (err) {
				finish(new Error(err && err.message ? err.message : "Response error"));
			});
		});
	} catch (e) {
		finish(new Error(e && e.message ? e.message : "Request failed"));
		return;
	}
	request.on("error", function (err) {
		finish(new Error(err && err.message ? err.message : "Request failed"));
	});
	if (typeof request.setTimeout === "function") {
		request.setTimeout(REQUEST_TIMEOUT_MS, function () {
			finish(new Error("Request timed out"));
			if (typeof request.destroy === "function") {
				try { request.destroy(); } catch (e) {}
			}
		});
	}
	request.end();
};

McpServer.prototype.getServerCard = function getServerCard() {
	return {
		"$schema": SERVER_CARD_SCHEMA_URL,
		name: SERVER_CARD_NAME,
		version: SERVER_INFO.version,
		title: SERVER_INFO.title,
		description: SERVER_CARD_DESCRIPTION,
		websiteUrl: this.siteUrl,
		repository: {
			source: "github",
			url: "https://github.com/Squarific/anondraw"
		},
		icons: [{
			src: this.siteUrl + "/images/promotional/logo-modern.png",
			mimeType: "image/png",
			sizes: ["580x580"]
		}],
		remotes: [{
			type: "streamable-http",
			url: this.siteUrl + "/mcp",
			supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS.slice()
		}]
	};
};

McpServer.prototype.getAiCatalog = function getAiCatalog() {
	return {
		specVersion: "1.0",
		entries: [{
			identifier: AI_CATALOG_IDENTIFIER,
			type: "application/mcp-server-card+json",
			url: this.siteUrl + "/mcp/server-card"
		}]
	};
};

McpServer.prototype.handleServerCardRequest = function handleServerCardRequest(req, res) {
	var method = String(req.method || "GET").toUpperCase();
	res.setHeader("Access-Control-Allow-Origin", "*");
	res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
	res.setHeader("Access-Control-Allow-Headers", "Content-Type, If-None-Match");
	res.setHeader("Access-Control-Expose-Headers", "ETag");
	if (method === "OPTIONS") {
		res.statusCode = 204;
		res.setHeader("Access-Control-Max-Age", "600");
		res.end();
		return;
	}
	if (method !== "GET" && method !== "HEAD") {
		res.statusCode = 405;
		res.setHeader("Allow", "GET, HEAD, OPTIONS");
		res.setHeader("Content-Type", "application/json; charset=utf-8");
		res.end(JSON.stringify(jsonRpcError(null, -32600, "Use GET for the MCP server card.")));
		return;
	}
	var body = JSON.stringify(this.getServerCard(), null, 2) + "\n";
	var etag = '"' + crypto.createHash("sha256").update(body).digest("hex").slice(0, 32) + '"';
	res.setHeader("Content-Type", "application/mcp-server-card+json; charset=utf-8");
	res.setHeader("Cache-Control", "public, max-age=3600");
	res.setHeader("ETag", etag);
	var ifNoneMatch = req.headers && req.headers["if-none-match"];
	if (typeof ifNoneMatch === "string") {
		var candidates = ifNoneMatch.split(",").map(function (value) { return value.trim(); });
		if (candidates.indexOf(etag) !== -1 || candidates.indexOf("*") !== -1) {
			res.statusCode = 304;
			res.end();
			return;
		}
	}
	res.statusCode = 200;
	res.setHeader("Content-Length", Buffer.byteLength(body));
	res.end(method === "HEAD" ? undefined : body);
};

McpServer.prototype.fetchPublicRooms = function fetchPublicRooms(callback) {
	var self = this;
	if (!this.loadBalancerOptions || !this.loadBalancerOptions.hostname || !this.loadBalancerOptions.port) {
		callback(new Error("Public room data is not configured."));
		return;
	}
	var now = this.now();
	if (this.roomsCache.data && now - this.roomsCache.at < ROOMS_CACHE_MS) {
		callback(null, this.roomsCache.data);
		return;
	}
	if (this.roomsCache.waiters) {
		this.roomsCache.waiters.push(callback);
		return;
	}
	this.roomsCache.waiters = [callback];
	this.requestJson(this.loadBalancerOptions, "/getrooms", function (err, data) {
		var waiters = self.roomsCache.waiters || [];
		self.roomsCache.waiters = null;
		if (!err) {
			self.roomsCache.data = data;
			self.roomsCache.at = self.now();
		}
		for (var k = 0; k < waiters.length; k++) waiters[k](err, data);
	});
};

McpServer.prototype.mapArtwork = function mapArtwork(post) {
	if (!post) return null;
	var imageId = isImageId(post.image) ? post.image : "";
	return {
		id: post.id,
		artistId: post.userid,
		artist: post.last_username || "",
		caption: post.story || "",
		imageUrl: imageId ? this.siteUrl + "/userimages/" + imageId + ".png" : null,
		pageUrl: this.siteUrl + "/post/" + post.id,
		createdAt: formatDate(post.created)
	};
};

McpServer.prototype.mapProfile = function mapProfile(profile, userId) {
	if (!profile) return null;
	return {
		id: userId,
		username: profile.last_username || "",
		bio: profile.bio || "",
		reputation: Number(profile.reputation) || 0,
		friendCount: Number(profile.friendCount) || 0,
		discordBadge: !!profile.discordBadge,
		registeredAt: formatDate(profile.registered),
		profileImageUrl: isImageId(profile.profileImage) ? this.siteUrl + "/userimages/" + profile.profileImage + ".png" : null,
		headerImageUrl: isImageId(profile.headerImage) ? this.siteUrl + "/userimages/" + profile.headerImage + ".png" : null,
		profileUrl: this.siteUrl + "/profile/" + userId
	};
};

McpServer.prototype.mapContest = function mapContest(contest) {
	if (!contest) return null;
	return {
		id: contest.id,
		year: contest.year,
		month: contest.month,
		theme: contest.theme,
		phase: contest.phase,
		entryStart: formatDate(contest.entryStart),
		entryEnd: formatDate(contest.entryEnd),
		votingStart: formatDate(contest.votingStart),
		votingEnd: formatDate(contest.votingEnd),
		finalizedAt: formatDate(contest.finalizedAt),
		contestUrl: this.siteUrl + "/contest"
	};
};

McpServer.prototype.mapWinnerContest = function mapWinnerContest(contest) {
	if (!contest) return null;
	var self = this;
	var teams = [];
	var sourceTeams = contest.teams || [];
	for (var k = 0; k < sourceTeams.length; k++) {
		var team = sourceTeams[k];
		if (!team) continue;
		var members = [];
		for (var m = 0; m < (team.members || []).length; m++) {
			var member = team.members[m];
			if (!member) continue;
			members.push({
				userId: member.userId || null,
				name: member.name || ""
			});
		}
		teams.push({
			rank: Number(team.rank) || 0,
			score: Number(team.score) || 0,
			voteCount: Number(team.voteCount) || 0,
			imageUrl: isImageId(team.image) ? self.siteUrl + "/userimages/" + team.image + ".png" : null,
			members: members
		});
	}
	return {
		year: contest.year,
		month: contest.month,
		theme: contest.theme,
		finalizedAt: formatDate(contest.finalizedAt),
		teams: teams,
		contestUrl: this.siteUrl + "/allentries/" + contest.month + "/" + contest.year
	};
};

McpServer.prototype.getPublicRooms = function getPublicRooms(args, callback) {
	var self = this;
	var includeEmpty = args.include_empty === true;
	var limit = clampInteger(args.limit, 20, 1, 50);
	this.fetchPublicRooms(function (err, raw) {
		if (err) {
			callback("Public room activity is temporarily unavailable.");
			return;
		}
		var now = self.now();
		var rooms = [];
		var rawRooms = raw && isPlainObject(raw.rooms) ? raw.rooms : {};
		var activity = raw && isPlainObject(raw.activity) ? raw.activity : {};
		var total = 0;
		var totalPlayers = 0;
		for (var name in rawRooms) {
			if (!Object.prototype.hasOwnProperty.call(rawRooms, name)) continue;
			if (name.indexOf("private_") === 0) continue;
			var players = Number(rawRooms[name]) || 0;
			total++;
			totalPlayers += players;
			if (!includeEmpty && players <= 0) continue;
			var roomActivity = activity[name] || {};
			var lastDrawingAt = Number(roomActivity.lastDrawingAt) || 0;
			var kind = name.indexOf("game_") === 0 ? "game" : (name.indexOf("member_") === 0 ? "member" : "canvas");
			rooms.push({
				name: name,
				kind: kind,
				players: players,
				drawingActive: lastDrawingAt > 0 && now - lastDrawingAt <= ROOM_ACTIVITY_WINDOW_MS,
				url: kind === "game" ? self.siteUrl + "/drawing-game" : self.siteUrl + "/collab#" + encodeURIComponent(name)
			});
		}
		rooms.sort(function (a, b) {
			if (a.drawingActive !== b.drawingActive) return a.drawingActive ? -1 : 1;
			if (b.players !== a.players) return b.players - a.players;
			return a.name.localeCompare(b.name);
		});
		var returned = rooms.slice(0, limit);
		callback(null, {
			rooms: returned,
			totalPublicRooms: total,
			totalPlayersOnline: totalPlayers,
			returned: returned.length,
			generatedAt: new Date(now).toISOString()
		});
	});
};

McpServer.prototype.getPublicGallery = function getPublicGallery(args, callback) {
	var self = this;
	var limit = clampInteger(args.limit, 5, 1, 10);
	if (typeof this.playerDatabase.getLatestPublicDrawings !== "function") {
		callback("Recent artwork is unavailable.");
		return;
	}
	this.playerDatabase.getLatestPublicDrawings(limit, function (err, rows) {
		if (err) {
			callback("Could not load recent artwork.");
			return;
		}
		var artwork = [];
		rows = rows || [];
		for (var k = 0; k < rows.length; k++) {
			var mapped = self.mapArtwork(rows[k]);
			if (mapped) artwork.push(mapped);
		}
		callback(null, {
			artwork: artwork,
			returned: artwork.length,
			galleryUrl: self.siteUrl + "/gallery"
		});
	});
};

McpServer.prototype.searchPublicArtwork = function searchPublicArtwork(args, callback) {
	var self = this;
	var query = cleanQuery(args.query, 64);
	if (!query) {
		callback("A search query is required.");
		return;
	}
	var limit = clampInteger(args.limit, 5, 1, 10);
	if (typeof this.playerDatabase.searchPublicDrawings !== "function") {
		callback("Artwork search is unavailable.");
		return;
	}
	this.playerDatabase.searchPublicDrawings(query, limit, function (err, rows) {
		if (err) {
			callback("Could not search artwork.");
			return;
		}
		var artwork = [];
		rows = rows || [];
		for (var k = 0; k < rows.length; k++) {
			var mapped = self.mapArtwork(rows[k]);
			if (mapped) artwork.push(mapped);
		}
		callback(null, {
			query: query,
			artwork: artwork,
			returned: artwork.length,
			galleryUrl: self.siteUrl + "/gallery"
		});
	});
};

McpServer.prototype.searchPlayers = function searchPlayers(args, callback) {
	var self = this;
	var query = cleanQuery(args.query, 64);
	var limit = clampInteger(args.limit, 10, 1, 20);
	if (typeof this.playerDatabase.searchUsersPage !== "function") {
		callback("Player search is unavailable.");
		return;
	}
	this.playerDatabase.searchUsersPage(query, limit, 0, function (err, page) {
		if (err) {
			callback("Could not search players.");
			return;
		}
		page = page || { users: [], hasMore: false };
		var users = [];
		for (var k = 0; k < (page.users || []).length; k++) {
			var user = page.users[k];
			if (!user) continue;
			users.push({
				id: user.id,
				username: user.last_username || "",
				reputation: Number(user.reputation) || 0,
				profileUrl: self.siteUrl + "/profile/" + user.id
			});
		}
		callback(null, {
			query: query,
			users: users,
			hasMore: !!page.hasMore
		});
	});
};

McpServer.prototype.getPlayerProfile = function getPlayerProfile(args, callback) {
	var self = this;
	if (typeof this.playerDatabase.getProfileData !== "function") {
		callback("Player profiles are unavailable.");
		return;
	}
	function loadProfile(userId) {
		self.playerDatabase.getProfileData(userId, null, function (err, profile) {
			if (err) {
				callback(typeof err === "string" && /not found/i.test(err) ? "Player not found." : "Could not load player profile.");
				return;
			}
			if (!profile) {
				callback("Player not found.");
				return;
			}
			callback(null, { profile: self.mapProfile(profile, userId) });
		});
	}
	if (args.userid !== undefined && args.userid !== null) {
		loadProfile(parseInt(args.userid, 10));
		return;
	}
	var username = cleanQuery(args.username, 64);
	if (!username) {
		callback("Provide a userid or username.");
		return;
	}
	if (typeof this.playerDatabase.searchUsers !== "function") {
		callback("Player lookup is unavailable.");
		return;
	}
	this.playerDatabase.searchUsers(username, 5, function (err, users) {
		if (err) {
			callback("Could not look up that player.");
			return;
		}
		var found = null;
		users = users || [];
		for (var k = 0; k < users.length; k++) {
			if (users[k] && String(users[k].last_username || "").toLowerCase() === username.toLowerCase()) {
				found = users[k];
				break;
			}
		}
		if (!found) {
			callback("Player not found.");
			return;
		}
		loadProfile(found.id);
	});
};

McpServer.prototype.getContestInfo = function getContestInfo(args, callback) {
	var self = this;
	if (!this.contestManager || typeof this.contestManager.getContestOverview !== "function") {
		callback("Contest information is unavailable.");
		return;
	}
	this.contestManager.getContestOverview(function (err, data) {
		if (err) {
			callback("Could not load contest information.");
			return;
		}
		var winners = [];
		var sourceWinners = data && data.winners ? data.winners : [];
		for (var k = 0; k < sourceWinners.length && k < 3; k++) {
			var mapped = self.mapWinnerContest(sourceWinners[k]);
			if (mapped) winners.push(mapped);
		}
		callback(null, {
			contest: self.mapContest(data && data.contest),
			recentWinners: winners,
			contestUrl: self.siteUrl + "/contest",
			guideUrl: self.siteUrl + "/guides/how-to-play-drawing-game-online"
		});
	});
};

McpServer.prototype.getFaq = function getFaq(args, callback) {
	var questions = this.seoContent && typeof this.seoContent.getFaqQuestions === "function"
		? this.seoContent.getFaqQuestions()
		: [];
	if (!questions || !questions.length) {
		callback("FAQ content is unavailable.");
		return;
	}
	var query = cleanQuery(args.query, 120).toLowerCase();
	var limit = clampInteger(args.limit, query ? 10 : 25, 1, 25);
	var entries = [];
	for (var k = 0; k < questions.length; k++) {
		var item = questions[k];
		if (!item) continue;
		var question = plainText(item.question);
		var answer = plainText(item.answer, 2000);
		if (query) {
			var haystack = (question + " " + answer + " " + (item.category || "")).toLowerCase();
			if (haystack.indexOf(query) === -1) continue;
		}
		entries.push({
			question: question,
			category: item.category || "Getting started",
			answer: answer,
			url: this.siteUrl + "/faq"
		});
		if (entries.length >= limit) break;
	}
	callback(null, {
		query: query,
		entries: entries,
		returned: entries.length,
		faqUrl: this.siteUrl + "/faq",
		markdownUrl: this.siteUrl + "/faq.md",
		llmsTxtUrl: this.siteUrl + "/llms.txt"
	});
};

McpServer.prototype.getGuides = function getGuides(args, callback) {
	var pages = this.seoContent && this.seoContent.PAGES ? this.seoContent.PAGES : null;
	if (!pages) {
		callback("Guide content is unavailable.");
		return;
	}
	var query = cleanQuery(args.query, 120).toLowerCase();
	var guides = [];
	for (var pagePath in pages) {
		if (!Object.prototype.hasOwnProperty.call(pages, pagePath)) continue;
		if (pagePath.indexOf("/guides/") !== 0) continue;
		var page = pages[pagePath] || {};
		var title = plainText(page.heading || page.title || pagePath);
		var description = plainText(page.description || page.lead || "", 500);
		var lead = plainText(page.lead || "", 1000);
		var highlights = [];
		var sourceHighlights = page.highlights || [];
		for (var h = 0; h < sourceHighlights.length; h++) {
			highlights.push(plainText(sourceHighlights[h], 300));
		}
		var sections = [];
		var sourceSections = page.sections || [];
		for (var s = 0; s < sourceSections.length; s++) {
			var section = sourceSections[s] || {};
			var paragraphs = [];
			var sourceParagraphs = section.paragraphs || [];
			for (var p = 0; p < sourceParagraphs.length; p++) {
				paragraphs.push(plainText(sourceParagraphs[p], 1500));
			}
			var bullets = [];
			var sourceBullets = section.bullets || [];
			for (var b = 0; b < sourceBullets.length; b++) {
				bullets.push(plainText(sourceBullets[b], 600));
			}
			var mappedSection = {
				heading: plainText(section.heading || "", 200),
				paragraphs: paragraphs
			};
			if (bullets.length) mappedSection.bullets = bullets;
			sections.push(mappedSection);
		}
		if (query) {
			var haystack = (title + " " + description + " " + lead + " " + sections.map(function (section) {
				return section.heading + " " + section.paragraphs.join(" ") + " " + (section.bullets || []).join(" ");
			}).join(" ")).toLowerCase();
			if (haystack.indexOf(query) === -1) continue;
		}
		guides.push({
			title: title,
			description: description,
			url: this.siteUrl + pagePath,
			markdownUrl: this.siteUrl + pagePath + ".md",
			highlights: highlights,
			sections: sections
		});
	}
	callback(null, {
		query: query,
		guides: guides,
		returned: guides.length,
		guidesUrl: this.siteUrl + "/guides",
		markdownUrl: this.siteUrl + "/guides.md",
		llmsTxtUrl: this.siteUrl + "/llms.txt"
	});
};

McpServer.prototype.getCanvasLinks = function getCanvasLinks(args, callback) {
	var siteUrl = this.siteUrl;
	callback(null, {
		siteUrl: siteUrl,
		readOnly: true,
		mcpEndpoint: siteUrl + "/mcp",
		serverCardUrl: siteUrl + "/mcp/server-card",
		aiCatalogUrl: siteUrl + "/.well-known/ai-catalog.json",
		llmsTxtUrl: siteUrl + "/llms.txt",
		llmsFullTxtUrl: siteUrl + "/llms-full.txt",
		llmsFactsUrl: siteUrl + "/llms-facts.txt",
		githubUrl: "https://github.com/Squarific/anondraw",
		links: [{
			label: "Open the shared canvas",
			url: siteUrl + "/collab",
			description: "Join the public multiplayer drawing canvas as a guest."
		}, {
			label: "Draw with friends",
			url: siteUrl + "/draw-with-friends",
			description: "Start a private drawing room and invite friends."
		}, {
			label: "Play the drawing game",
			url: siteUrl + "/drawing-game",
			description: "Take turns drawing a secret word while others guess."
		}, {
			label: "Browse the gallery",
			url: siteUrl + "/gallery",
			description: "View public drawings shared by the AnonDraw community."
		}, {
			label: "Community feed",
			url: siteUrl + "/feed",
			description: "See recent public posts and artwork."
		}, {
			label: "Contest",
			url: siteUrl + "/contest",
			description: "View the monthly drawing contest."
		}, {
			label: "Guides",
			url: siteUrl + "/guides",
			description: "Step-by-step drawing and whiteboard guides."
		}, {
			label: "FAQ",
			url: siteUrl + "/faq",
			description: "Answers about rooms, tools, ink, reputation and accounts."
		}, {
			label: "LLM documentation",
			url: siteUrl + "/llms.txt",
			description: "Curated Markdown index of public AnonDraw content for AI assistants."
		}, {
			label: "Full public text",
			url: siteUrl + "/llms-full.txt",
			description: "Complete Markdown content of public pages, guides and FAQ."
		}, {
			label: "MCP server card",
			url: siteUrl + "/mcp/server-card",
			description: "Machine-readable metadata for connecting MCP clients to AnonDraw."
		}, {
			label: "AI catalog",
			url: siteUrl + "/.well-known/ai-catalog.json",
			description: "Well-known catalog advertising the AnonDraw MCP server card."
		}]
	});
};

McpServer.prototype.callTool = function callTool(name, args, callback) {
	var tool = Object.prototype.hasOwnProperty.call(this.toolsByName, name) ? this.toolsByName[name] : null;
	if (!tool) {
		callback(null, null);
		return;
	}
	switch (name) {
		case "get_public_rooms": this.getPublicRooms(args, callback); break;
		case "get_public_gallery": this.getPublicGallery(args, callback); break;
		case "search_public_artwork": this.searchPublicArtwork(args, callback); break;
		case "search_players": this.searchPlayers(args, callback); break;
		case "get_player_profile": this.getPlayerProfile(args, callback); break;
		case "get_contest_info": this.getContestInfo(args, callback); break;
		case "get_faq": this.getFaq(args, callback); break;
		case "get_guides": this.getGuides(args, callback); break;
		case "get_canvas_links": this.getCanvasLinks(args, callback); break;
		default: callback(null, null);
	}
};

McpServer.prototype.handleRpcMessage = function handleRpcMessage(message, context, callback) {
	context = context || {};
	if (!isPlainObject(message)) {
		callback(rpcError(null, -32600, "Invalid Request", undefined, 400));
		return;
	}
	if (message.jsonrpc !== "2.0") {
		callback(rpcError(message.id, -32600, "Invalid Request: jsonrpc must be 2.0", undefined, 400));
		return;
	}
	var hasId = Object.prototype.hasOwnProperty.call(message, "id") && message.id !== null && message.id !== undefined;
	if (typeof message.method !== "string" || !message.method) {
		if (!hasId && (Object.prototype.hasOwnProperty.call(message, "result") || Object.prototype.hasOwnProperty.call(message, "error"))) {
			callback({ statusCode: 202, body: null });
			return;
		}
		callback(rpcError(message.id, -32600, "Invalid Request: method is required", undefined, 400));
		return;
	}
	if (!hasId) {
		// Notifications (including notifications/initialized) require no JSON-RPC response.
		callback({ statusCode: 202, body: null });
		return;
	}
	var id = message.id;
	var params = isPlainObject(message.params) ? message.params : {};
	var meta = isPlainObject(params._meta) ? params._meta : null;
	var metaVersion = meta && typeof meta["io.modelcontextprotocol/protocolVersion"] === "string"
		? meta["io.modelcontextprotocol/protocolVersion"]
		: null;
	var headerVersion = context.protocolVersion || null;
	var modern = false;

	if (headerVersion && SUPPORTED_PROTOCOL_VERSIONS.indexOf(headerVersion) === -1) {
		callback(rpcError(id, -32022, "Unsupported protocol version", {
			supported: SUPPORTED_PROTOCOL_VERSIONS,
			requested: headerVersion
		}, 400));
		return;
	}
	if (metaVersion) {
		if (SUPPORTED_PROTOCOL_VERSIONS.indexOf(metaVersion) === -1) {
			callback(rpcError(id, -32022, "Unsupported protocol version", {
				supported: SUPPORTED_PROTOCOL_VERSIONS,
				requested: metaVersion
			}, 400));
			return;
		}
		modern = metaVersion === MODERN_PROTOCOL_VERSION;
		if (headerVersion && headerVersion !== metaVersion) {
			callback(rpcError(id, -32020, "Header mismatch: MCP-Protocol-Version header does not match request metadata", undefined, 400));
			return;
		}
	} else if (headerVersion === MODERN_PROTOCOL_VERSION) {
		callback(rpcError(id, -32602, "Missing required _meta member: io.modelcontextprotocol/protocolVersion", undefined, 400));
		return;
	}
	if (modern) {
		if (!headerVersion) {
			callback(rpcError(id, -32020, "Header mismatch: missing MCP-Protocol-Version header", undefined, 400));
			return;
		}
		if (!context.methodHeader) {
			callback(rpcError(id, -32020, "Header mismatch: missing Mcp-Method header", undefined, 400));
			return;
		}
		var headerMethod = decodeHeaderValue(context.methodHeader);
		if (headerMethod !== message.method) {
			callback(rpcError(id, -32020, "Header mismatch: Mcp-Method header does not match request method", undefined, 400));
			return;
		}
		if (message.method === "tools/call") {
			if (!context.nameHeader) {
				callback(rpcError(id, -32020, "Header mismatch: missing Mcp-Name header", undefined, 400));
				return;
			}
			var headerName = decodeHeaderValue(context.nameHeader);
			if (typeof params.name !== "string" || headerName !== params.name) {
				callback(rpcError(id, -32020, "Header mismatch: Mcp-Name header does not match tool name", undefined, 400));
				return;
			}
		}
	}

	if (message.method === "server/discover") {
		callback(rpcSuccess(id, withServerMeta({
			supportedVersions: SUPPORTED_PROTOCOL_VERSIONS,
			capabilities: { tools: { listChanged: false } },
			instructions: INSTRUCTIONS,
			ttlMs: 3600000,
			cacheScope: "public"
		})));
		return;
	}

	if (message.method === "initialize") {
		if (modern) {
			callback(rpcError(id, -32601, "Method not found: initialize", undefined, 404));
			return;
		}
		var requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
		var negotiated = LEGACY_PROTOCOL_VERSIONS.indexOf(requested) !== -1 ? requested : LEGACY_PROTOCOL_VERSIONS[0];
		callback(rpcSuccess(id, {
			protocolVersion: negotiated,
			capabilities: { tools: { listChanged: false } },
			serverInfo: SERVER_INFO,
			instructions: INSTRUCTIONS
		}));
		return;
	}

	if (message.method === "ping") {
		callback(rpcSuccess(id, modern ? withServerMeta({}) : {}));
		return;
	}

	if (message.method === "tools/list") {
		var listResult = { tools: this.tools };
		if (modern) {
			listResult.ttlMs = 60000;
			listResult.cacheScope = "public";
			listResult = withServerMeta(listResult);
		}
		callback(rpcSuccess(id, listResult));
		return;
	}

	if (message.method === "tools/call") {
		if (typeof params.name !== "string" || !params.name) {
			callback(rpcError(id, -32602, "Invalid params: tool name is required"));
			return;
		}
		var tool = Object.prototype.hasOwnProperty.call(this.toolsByName, params.name) ? this.toolsByName[params.name] : null;
		if (!tool) {
			callback(rpcError(id, -32602, "Unknown tool: " + params.name));
			return;
		}
		var args = params.arguments === undefined || params.arguments === null ? {} : params.arguments;
		if (!isPlainObject(args)) {
			callback(rpcError(id, -32602, "Invalid params: arguments must be an object"));
			return;
		}
		var errors = [];
		validateArguments(tool.inputSchema, args, "arguments", errors);
		if (errors.length) {
			callback(rpcError(id, -32602, "Invalid arguments: " + errors.join("; ")));
			return;
		}
		try {
			this.callTool(tool.name, args, function (err, data) {
				if (err) {
					var errorResult = {
						content: [{ type: "text", text: typeof err === "string" ? err : "Tool call failed." }],
						isError: true
					};
					callback(rpcSuccess(id, modern ? withServerMeta(errorResult) : errorResult));
					return;
				}
				if (data === null) {
					callback(rpcError(id, -32602, "Unknown tool: " + tool.name));
					return;
				}
				var result = {
					content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
					structuredContent: data,
					isError: false
				};
				callback(rpcSuccess(id, modern ? withServerMeta(result) : result));
			});
		} catch (e) {
			callback(rpcError(id, -32603, "Internal error"));
		}
		return;
	}

	callback(rpcError(
		id,
		-32601,
		"Method not found: " + message.method,
		undefined,
		modern ? 404 : 200
	));
};

McpServer.prototype.handleRequest = function handleRequest(req, res) {
	var self = this;
	res.setHeader("Content-Type", "application/json; charset=utf-8");
	res.setHeader("Cache-Control", "no-store");
	var method = String(req.method || "GET").toUpperCase();
	var origin = req.headers && req.headers.origin;
	if (origin && !isAllowedOrigin(origin)) {
		res.statusCode = 403;
		res.end(JSON.stringify(jsonRpcError(null, -32600, "Origin not allowed.")));
		return;
	}
	if (origin) {
		res.setHeader("Access-Control-Allow-Origin", origin);
		res.setHeader("Vary", "Origin");
	}
	if (method === "OPTIONS") {
		res.statusCode = 204;
		res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
		res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id");
		res.setHeader("Access-Control-Max-Age", "600");
		res.end();
		return;
	}
	if (method !== "POST") {
		res.statusCode = 405;
		res.setHeader("Allow", "POST, OPTIONS");
		res.end(JSON.stringify(jsonRpcError(null, -32600, "Use POST for MCP JSON-RPC requests.")));
		return;
	}
	var chunks = [];
	var size = 0;
	var finished = false;
	function finish(err, payload) {
		if (finished) return;
		finished = true;
		if (err) {
			res.statusCode = err.statusCode || 400;
			res.end(JSON.stringify(jsonRpcError(null, err.code || -32700, err.message || "Invalid request")));
			return;
		}
		var context = {
			protocolVersion: headerString(req.headers, "mcp-protocol-version"),
			methodHeader: headerString(req.headers, "mcp-method"),
			nameHeader: headerString(req.headers, "mcp-name")
		};
		self.handleRpcMessage(payload, context, function (envelope) {
			if (!envelope || !envelope.body) {
				res.statusCode = 202;
				res.end();
				return;
			}
			res.statusCode = envelope.statusCode || 200;
			res.end(JSON.stringify(envelope.body));
		});
	}
	var declaredLength = parseInt(req.headers && req.headers["content-length"], 10);
	if (isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
		finish({ statusCode: 413, code: -32600, message: "Request body is too large." });
		return;
	}
	req.on("data", function (chunk) {
		if (finished) return;
		size += chunk.length;
		if (size > MAX_BODY_BYTES) {
			finish({ statusCode: 413, code: -32600, message: "Request body is too large." });
			return;
		}
		chunks.push(chunk);
	});
	req.on("end", function () {
		if (finished) return;
		var raw = Buffer.concat(chunks).toString("utf8");
		var parsed;
		try {
			parsed = JSON.parse(raw);
		} catch (e) {
			finish({ statusCode: 400, code: -32700, message: "Parse error: invalid JSON" });
			return;
		}
		if (Array.isArray(parsed)) {
			finish({ statusCode: 400, code: -32600, message: "Batch requests are not supported." });
			return;
		}
		if (!isPlainObject(parsed)) {
			finish({ statusCode: 400, code: -32600, message: "Invalid Request" });
			return;
		}
		finish(null, parsed);
	});
	req.on("error", function () {
		finish({ statusCode: 400, code: -32700, message: "Could not read request body" });
	});
};

McpServer.SUPPORTED_PROTOCOL_VERSIONS = SUPPORTED_PROTOCOL_VERSIONS;
McpServer.MODERN_PROTOCOL_VERSION = MODERN_PROTOCOL_VERSION;
McpServer.LEGACY_PROTOCOL_VERSIONS = LEGACY_PROTOCOL_VERSIONS;
McpServer.SERVER_CARD_SCHEMA_URL = SERVER_CARD_SCHEMA_URL;
McpServer.SERVER_CARD_NAME = SERVER_CARD_NAME;
McpServer.AI_CATALOG_IDENTIFIER = AI_CATALOG_IDENTIFIER;
McpServer.isAllowedOrigin = isAllowedOrigin;

module.exports = McpServer;
