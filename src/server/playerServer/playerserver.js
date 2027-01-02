require("../../common/nice_console_log.js");
const environment = require("./environment.js")
const config = require(environment.config);
var emailTemplate = require("./emailTemplate.js");

var https = require("https");
var mysql = require("mysql");
var fs = require('fs');
var path = require("path");
var jwt = require('jsonwebtoken');
var crypto = require('crypto');
var RateLimiter = require("../../common/RateLimiter.js");
var InternalTls = require("../../common/InternalTls.js");
var RoomValidation = require("../../common/RoomValidation.js");
var SafeUrl = require("../../common/SafeUrl.js");
var RegionRules = require("../../common/RegionRules.js");

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: InternalTls.readServerCertificate(config, fs),
	ca: fs.readFileSync(config.permfolder + '/chain.pem')
};

// fix to use config
// jsonwebtoken 9 parses PEM-looking buffers as asymmetric keys even when using HS256.
// Keep treating the configured key material as an HMAC secret, matching the previous behavior.
var privateKeyMaterial = fs.readFileSync(config.permfolder + '/private.key');
var privateKey = crypto.createSecretKey(privateKeyMaterial);

var kickbancode = config.service.player.password.kickban;
var statuscode = config.service.player.password.status;

var database = mysql.createPool({
	connectionLimit: 10,
	host: config.mysql.host,
	user: config.mysql.user,
	password: config.mysql.password,
	database: config.mysql.database,
	multipleStatements: true
});

function sendMail(data, callback) {
	var payload = new URLSearchParams();
	payload.append("from", config.mail.sender);
	payload.append("to", data.recipient);
	payload.append("subject", data.subject);
	payload.append("html", data.body);
	var body = payload.toString();

	var req = https.request({
		method: "POST",
		hostname: "api.mailgun.net",
		path: "/v3/" + encodeURIComponent(config.mail.domain) + "/messages",
		headers: {
			"Authorization": "Basic " + Buffer.from("api:" + config.mail.key).toString("base64"),
			"Content-Type": "application/x-www-form-urlencoded",
			"Content-Length": Buffer.byteLength(body)
		}
	}, function (res) {
		var responseBody = "";
		res.on("data", function (chunk) {
			responseBody += chunk;
		});
		res.on("end", function () {
			if (res.statusCode >= 200 && res.statusCode < 300) {
				callback(null);
			} else {
				callback(new Error("Mailgun returned " + res.statusCode + ": " + responseBody));
			}
		});
	});
	req.on("error", callback);
	req.write(body);
	req.end();
}

var PlayerDatabase = require("./scripts/PlayerDatabase.js");
var MessageDatabase = require("./scripts/MessageDatabase.js");
var MessagePresence = require("./scripts/MessagePresence.js");
var MessageRelay = require("./scripts/MessageRelay.js");
var ContestManager = require("./scripts/ContestManager.js");
var Sessions = require("./scripts/Sessions.js");
var DiscordActivity = require("./scripts/DiscordActivity.js");
var DiscordAdminNotifier = require("./scripts/DiscordAdminNotifier.js");
var DiscordArtwork = require("./scripts/DiscordArtwork.js");
var DiscordEvents = require("./scripts/DiscordEvents.js");
var DiscordBot = require("./scripts/DiscordBot.js");
var DiscordOAuth = require("./scripts/DiscordOAuth.js");
var SpamGuard = require("../../common/spamGuard.js");
var emoteValidation = require("../../common/customEmote.js");
var SeoPages = require("./scripts/SeoPages.js");
var Analytics = require("./scripts/Analytics.js");
var Feedback = require("./scripts/Feedback.js");
var AdminObservability = require("./scripts/AdminObservability.js");
var AdminSettings = require("./scripts/AdminSettings.js");
var McpServer = require("./scripts/McpServer.js");

var playerDatabase = new PlayerDatabase(database);
var messageDatabase = new MessageDatabase(database);
var listeners = {};
var presenceInstanceId = String(process.env.ANONDRAW_INSTANCE_ID || crypto.randomBytes(8).toString("hex"))
	.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "instance";
var MESSAGE_PRESENCE_TTL_MS = 60 * 1000;
var MESSAGE_PRESENCE_HEARTBEAT_MS = 20 * 1000;
var activePresenceConnections = new Set();
var messagePresence = new MessagePresence(database);
var messageRelay = new MessageRelay({
	messageDatabase: messageDatabase,
	listeners: listeners,
	validateListener: validateMessageSocketSession,
	onInvalidListener: function (socket) {
		removeListener(socket);
		if (socket && typeof socket.disconnect === "function") socket.disconnect();
	},
	pollIntervalMs: 500,
	batchSize: 100
});
var presenceHeartbeatTimer = null;
var presenceHeartbeatCount = 0;
var contestManager = new ContestManager(database);
contestManager.start(60 * 1000);
var sessions = new Sessions({ database: database });
var adminObservability = new AdminObservability({
	config: config,
	getSessions: function () { return sessions.loggedInUsers; }
});
var adminSettings = new AdminSettings({ database: database });
var mcpServer = new McpServer({
	siteUrl: "https://www.anondraw.com",
	playerDatabase: playerDatabase,
	contestManager: contestManager,
	loadBalancerOptions: InternalTls.internalTlsOptions(config, "loadbalancer", {
		hostname: config.service.loadbalancer.host,
		port: Number(config.service.loadbalancer.port)
	})
});

var feedbackGitHubConfig = (config.feedback && config.feedback.github) || {};
var feedbackGitHubToken = process.env.ANONDRAW_FEEDBACK_GITHUB_TOKEN || feedbackGitHubConfig.token || "";
var feedbackGitHubRepo = Feedback.normalizeRepo(feedbackGitHubConfig.repo);

var discordActivity = null;
var discordActivityConfig = config.discord && config.discord.activity;
if (discordActivityConfig && discordActivityConfig.enabled) {
	if (!discordActivityConfig.webhookUrl) {
		console.log("[DISCORD ACTIVITY] Enabled but webhookUrl is missing; skipping.");
	} else {
		discordActivity = new DiscordActivity({
			database: database,
			webhookUrl: discordActivityConfig.webhookUrl,
			siteUrl: discordActivityConfig.siteUrl,
			minPlayersInRoom: discordActivityConfig.minPlayersInRoom,
			minDrawingDurationMs: discordActivityConfig.minDrawingDurationMs,
			drawingActiveTimeoutMs: discordActivityConfig.drawingActiveTimeoutMs,
			pollIntervalMs: discordActivityConfig.pollIntervalMs,
			confirmPolls: discordActivityConfig.confirmPolls,
			minCooldownMs: discordActivityConfig.minCooldownMs,
			deleteWhenInactive: discordActivityConfig.deleteWhenInactive,
			loadBalancer: Object.assign({
				host: config.service.loadbalancer.host,
				port: config.service.loadbalancer.port
			}, InternalTls.internalTlsOptions(config, "loadbalancer"))
		});
		discordActivity.start();
	}
}

var discordArtwork = null;
var discordArtworkConfig = config.discord && config.discord.artwork;
if (discordArtworkConfig && discordArtworkConfig.enabled) {
	if (!discordArtworkConfig.webhookUrl) {
		console.log("[DISCORD ARTWORK] Enabled but webhookUrl is missing; skipping.");
	} else {
		discordArtwork = new DiscordArtwork({
			webhookUrl: discordArtworkConfig.webhookUrl,
			siteUrl: discordArtworkConfig.siteUrl
		});
	}
}

var discordEvents = null;
var discordEventsConfig = config.discord && config.discord.events;
if (discordEventsConfig && discordEventsConfig.enabled) {
	if (!discordEventsConfig.webhookUrl) {
		console.log("[DISCORD EVENTS] Enabled but webhookUrl is missing; skipping.");
	} else {
		discordEvents = new DiscordEvents({
			webhookUrl: discordEventsConfig.webhookUrl,
			siteUrl: discordEventsConfig.siteUrl,
			pollIntervalMs: discordEventsConfig.pollIntervalMs,
			contestAnnouncements: discordEventsConfig.contestAnnouncements,
			weeklyDigest: discordEventsConfig.weeklyDigest,
			weeklyDigestIntervalMs: discordEventsConfig.weeklyDigestIntervalMs,
			fetchContest: function (callback) {
				contestManager.getContestOverview(callback);
			},
			getPostsSince: playerDatabase.getTopPublicDrawingsSince.bind(playerDatabase),
			loadState: function (key) {
				return new Promise(function (resolve, reject) {
					playerDatabase.getDiscordEventState(key, function (err, value) {
						if (err) reject(new Error(err));
						else resolve(value);
					});
				});
			},
			saveState: function (key, value) {
				return new Promise(function (resolve, reject) {
					playerDatabase.setDiscordEventState(key, value, function (err) {
						if (err) reject(new Error(err));
						else resolve();
					});
				});
			}
		});
		discordEvents.start();
	}
}

var discordBot = null;
var discordBotConfig = config.discord && config.discord.bot;
if (discordBotConfig && discordBotConfig.enabled) {
	if (!discordBotConfig.publicKey) {
		console.log("[DISCORD BOT] Enabled but publicKey is missing; skipping.");
	} else {
		discordBot = new DiscordBot({
			publicKey: discordBotConfig.publicKey,
			siteUrl: discordBotConfig.siteUrl,
			inviteUrl: discordBotConfig.inviteUrl,
			loadBalancer: Object.assign({
				host: config.service.loadbalancer.host,
				port: config.service.loadbalancer.port
			}, InternalTls.internalTlsOptions(config, "loadbalancer")),
			getLatestDrawings: playerDatabase.getLatestPublicDrawings.bind(playerDatabase),
			getRandomDrawing: playerDatabase.getRandomPublicDrawing.bind(playerDatabase),
			getTopDrawings: playerDatabase.getTopPublicDrawings.bind(playerDatabase),
			searchDrawings: playerDatabase.searchPublicDrawings.bind(playerDatabase),
			searchUsers: playerDatabase.searchUsers.bind(playerDatabase),
			getProfileData: function (userId, callback) {
				playerDatabase.getProfileData(userId, null, callback);
			},
			getContestOverview: contestManager.getContestOverview.bind(contestManager)
		});
	}
}

var discordOAuth = null;
var discordOAuthConfig = config.discord && config.discord.oauth;
if (discordOAuthConfig && discordOAuthConfig.enabled) {
	if (!discordOAuthConfig.clientId || !discordOAuthConfig.clientSecret) {
		console.log("[DISCORD OAUTH] Enabled but clientId/clientSecret is missing; skipping.");
	} else {
		discordOAuth = new DiscordOAuth({
			clientId: discordOAuthConfig.clientId,
			clientSecret: discordOAuthConfig.clientSecret,
			redirectUri: discordOAuthConfig.redirectUri,
			linkedRolesVerificationUrl: discordOAuthConfig.linkedRolesVerificationUrl,
			siteUrl: discordOAuthConfig.siteUrl,
			stateSecret: privateKeyMaterial
		});
	}
}

var discordAdmin = null;
var discordAdminConfig = config.discord && config.discord.admin;
if (discordAdminConfig && discordAdminConfig.enabled) {
	var discordAdminToken = process.env.ANONDRAW_DISCORD_ADMIN_BOT_TOKEN || discordAdminConfig.botToken || "";
	var discordAdminUserIds = process.env.ANONDRAW_DISCORD_ADMIN_USER_IDS || discordAdminConfig.userIds || [];
	if (!discordAdminToken) {
		console.log("[DISCORD ADMIN] Enabled but botToken is missing; skipping.");
	} else if (!DiscordAdminNotifier.normalizeUserIds(discordAdminUserIds).length) {
		console.log("[DISCORD ADMIN] Enabled but userIds is missing; skipping.");
	} else {
		discordAdmin = new DiscordAdminNotifier({
			token: discordAdminToken,
			userIds: discordAdminUserIds,
			siteUrl: discordAdminConfig.siteUrl,
			events: discordAdminConfig.events,
			minIntervalMs: discordAdminConfig.minIntervalMs,
			duplicateWindowMs: discordAdminConfig.duplicateWindowMs
		});
	}
}

function announceDiscordArtwork(postId) {
	if (!discordArtwork || !postId) return;
	playerDatabase.getImagePost(postId, function (err, post) {
		if (err || !post) return;
		discordArtwork.announcePost(post);
	});
}

function readRawBody(req, maxBytes, callback) {
	var chunks = [];
	var size = 0;
	var finished = false;
	function finish(err, body) {
		if (finished) return;
		finished = true;
		callback(err, body);
	}
	req.on("data", function (chunk) {
		size += chunk.length;
		if (size > maxBytes) {
			finish(new Error("Request is too large."));
			return;
		}
		chunks.push(chunk);
	});
	req.on("end", function () {
		if (!finished) finish(null, Buffer.concat(chunks));
	});
	req.on("error", function (err) {
		if (!finished) finish(err);
	});
}

function redirectResponse(res, location) {
	res.statusCode = 302;
	res.setHeader("Location", location);
	res.end();
}

var DISCORD_OAUTH_COOKIE = "anondraw_discord_oauth";

function readRequestCookie(req, name) {
	var header = req && req.headers && req.headers.cookie;
	if (typeof header !== "string" || !header) return "";
	var parts = header.split(";");
	for (var k = 0; k < parts.length; k++) {
		var part = parts[k].trim();
		var eq = part.indexOf("=");
		if (eq === -1) continue;
		if (part.slice(0, eq) === name) {
			try {
				return decodeURIComponent(part.slice(eq + 1));
			} catch (e) {
				return "";
			}
		}
	}
	return "";
}

function escapeHtml(value) {
	return String(value == null ? "" : value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function sendDiscordHtmlResponse(res, statusCode, title, message) {
	res.statusCode = statusCode;
	res.setHeader("Content-Type", "text/html; charset=utf-8");
	res.setHeader("Cache-Control", "no-store");
	res.end(
		"<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
		"<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
		"<title>" + escapeHtml(title) + " | AnonDraw</title>" +
		"<style>body{font-family:system-ui,-apple-system,sans-serif;background:#f4f7fb;color:#1f2a35;margin:0;padding:2rem;}" +
		"main{max-width:34rem;margin:4rem auto;background:#fff;border:1px solid #d9e3ee;border-radius:1rem;padding:1.5rem 1.75rem;box-shadow:0 1rem 2.5rem rgba(31,42,53,.08);}" +
		"h1{margin:0 0 .75rem;font-size:1.35rem;}p{line-height:1.5;margin:.5rem 0;}a{color:#3800a8;font-weight:600;}</style>" +
		"</head><body><main><h1>" + escapeHtml(title) + "</h1><p>" + escapeHtml(message) + "</p>" +
		"<p><a href=\"" + escapeHtml(discordOAuth && discordOAuth.siteUrl ? discordOAuth.siteUrl : "https://www.anondraw.com/") + "\">Open AnonDraw</a></p>" +
		"</main></body></html>"
	);
}

function flushSessionsOnExit() {
	if (discordActivity) discordActivity.stop();
	if (discordEvents) discordEvents.stop();
	if (messageRelay) messageRelay.stop();
	if (presenceHeartbeatTimer) {
		clearInterval(presenceHeartbeatTimer);
		presenceHeartbeatTimer = null;
	}
	sessions.flush();
	process.exit(0);
}
process.once("SIGTERM", flushSessionsOnExit);
process.once("SIGINT", flushSessionsOnExit);
var messageSpamGuard = new SpamGuard({
	rules: {
		account: {
			minIntervalMs: 750,
			shortWindowMs: 10 * 1000, shortMax: 5,
			longWindowMs: 60 * 1000, longMax: 25,
			duplicateWindowMs: 15 * 1000,
			violationWindowMs: 10 * 1000, violationMax: 5, penaltyMs: 30 * 1000
		}
	}
});
var feedbackSpamGuard = new SpamGuard({
	rules: {
		account: {
			minIntervalMs: 5000,
			shortWindowMs: 60 * 1000, shortMax: 5,
			longWindowMs: 60 * 60 * 1000, longMax: 15,
			duplicateWindowMs: 5 * 60 * 1000,
			violationWindowMs: 60 * 1000, violationMax: 5, penaltyMs: 5 * 60 * 1000
		}
	}
});

var loginLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 40 });
var registerLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 20 });
var forgotLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 5 });
var resetLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });
var statusLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 30 });
var isBannedLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 120 });
var appealLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 20 });
var analyticsLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 60 });
var feedbackLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 20 });
var reportLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 30 });
var adminSettingsLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 120 });
var userSearchLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 120 });
var sessionLookupLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 300 });
var rememberLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 120 });
var sessionManagementLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 120 });
var uploadIpLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 120 });
var uploadAccountLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 30 });
var contestUploadLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 10 });
var emoteUploadLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 20 });
var socialPostLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 60 });
var commentWriteLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 120 });
var voteLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 300 });
var likeWriteLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 300 });
var friendWriteLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 120 });
var clickableAreaLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 30 });
var protectedRegionLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 60 });
var discordOAuthLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 30 });
var mcpLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 120 });
var mcpGlobalLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 600 });
var MAX_STORY_LENGTH = 4096;
var MAX_SITEMAP_CHUNK_INDEX = 1000;
var MAX_COMMENT_LENGTH = 2000;
var MAX_ROOM_CHAT_MESSAGE_LENGTH = 4096;
var MAX_SMALL_BODY = 64 * 1024;
var MAX_EMOTE_BODY = 4 * 1024 * 1024;

var KB = 1024;
var MB = 1024 * KB;

function randomString(length) {
	var chars = "abcdefghijklmnopqrstuvwxyz1234567890";
	var string = "";

	for (var k = 0; k < length; k++)
		string += chars[crypto.randomInt(0, chars.length)];

	return string;
}

function parsePositiveInt(value) {
	if (typeof value !== "string" || !/^\d+$/.test(value)) return 0;
	var parsed = parseInt(value, 10);
	if (!parsed || parsed > 4294967295) return 0;
	return parsed;
}

function toQueryArray(value) {
	if (value === undefined || value === null || value === "") return [];
	return Array.isArray(value) ? value : [value];
}

function contestProfileUrl(userid) {
	return "https://www.anondraw.com/profile/" + userid;
}

function formatCustomEmote(row, includeOwner) {
	if (!row) return null;
	var emote = {
		userid: row.userid,
		name: row.name,
		imageId: row.image_id,
		mediaType: row.media_type,
		fileSize: row.file_size,
		width: row.width,
		height: row.height,
		frameCount: row.frame_count,
		loopCount: row.loop_count,
		durationMs: row.duration_ms,
		status: row.status,
		rejectionReason: row.rejection_reason || null,
		warnings: emoteValidation.getEmoteWarnings({
			fileSize: row.file_size,
			width: row.width,
			height: row.height,
			frameCount: row.frame_count,
			loopCount: row.loop_count,
			durationMs: row.duration_ms
		})
	};

	if (includeOwner) {
		emote.ownerName = row.ownerName || row.last_username || ("User " + row.userid);
		emote.created = row.created;
		emote.updated = row.updated;
		emote.reviewedAt = row.reviewed_at;
		emote.reviewedBy = row.reviewed_by;
	}

	return emote;
}

function requireAdminUser(uKey, res, callback) {
	var user = sessions.getUser("uKey", uKey);
	if (!user) {
		res.end(JSON.stringify({ error: "User not logged in!" }));
		return;
	}

	playerDatabase.getUserRole(user.id, function (err, role) {
		if (err) {
			res.end(JSON.stringify({ error: err }));
			return;
		}
		if (role !== "admin") {
			res.end(JSON.stringify({ error: "Admin only." }));
			return;
		}
		callback(user);
	});
}

function readSmallBody(req, maxBytes, callback) {
	var chunks = [];
	var size = 0;
	var finished = false;

	function finish(err, body) {
		if (finished) return;
		finished = true;
		callback(err, body);
	}

	req.on("data", function (chunk) {
		size += chunk.length;
		if (size > maxBytes) {
			finish("Request is too large.");
			return;
		}
		chunks.push(chunk);
	});
	req.on("end", function () {
		if (!finished) finish(null, Buffer.concat(chunks).toString());
	});
	req.on("error", function (err) {
		console.log("REQUEST BODY ERROR", err);
		if (!finished) finish("Something went wrong.");
	});
}

function getClientIp(req) {
	var remote = (req.connection && req.connection.remoteAddress) ||
		(req.socket && req.socket.remoteAddress) || "unknown";
	var isLoopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
	if (isLoopback && req.headers && typeof req.headers["x-real-ip"] === "string") {
		var forwarded = req.headers["x-real-ip"].split(",")[0].trim();
		if (forwarded && forwarded.length <= 64 && !/[\u0000-\u001f\u007f]/.test(forwarded)) {
			return forwarded;
		}
	}
	return remote;
}

function isLoopbackAddress(address) {
	return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function getSessionClientMeta(req) {
	var userAgent = req && req.headers && typeof req.headers["user-agent"] === "string"
		? req.headers["user-agent"]
		: "";
	return {
		userAgent: userAgent.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 512),
		ip: String(getClientIp(req) || "unknown").slice(0, 64)
	};
}

function wantsRememberMe(payload) {
	return !!(payload && (payload.rememberMe === true || payload.rememberMe === 1 ||
		payload.rememberMe === "1" || payload.rememberMe === "true"));
}

function sessionAuthResponseFields(meta) {
	var fields = {};
	if (meta && meta.rememberToken) {
		fields.rememberToken = meta.rememberToken;
		fields.rememberExpiresAt = meta.rememberExpiresAt;
	}
	return fields;
}

function banAppealSuffix(info) {
	return info && info.appealToken
		? " Appeal this ban at https://www.anondraw.com/appeal?token=" + encodeURIComponent(info.appealToken)
		: "";
}

function accountBanMessage(info) {
	return "You have been banned till " + new Date(info.enddate) + ". Reason: " + info.reason + "." + banAppealSuffix(info);
}

function ipBanMessage(info) {
	return "Your ip has been banned till " + new Date(info.enddate) + ". Reason: " + info.reason + "." + banAppealSuffix(info);
}

function checkIpBan(req, callback) {
	playerDatabase.isIpBanned(getClientIp(req), function (err, banned, info) {
		if (err) {
			console.log("[BAN CHECK] IP ban check failed:", err);
			callback("Couldn't check if your ip was banned.");
			return;
		}
		callback(banned ? ipBanMessage(info) : null);
	});
}

function checkSessionBans(userId, req, callback) {
	playerDatabase.isIdBanned(userId, function (err, banned, info) {
		if (err) {
			console.log("[BAN CHECK] Account ban check failed:", err);
			callback("Couldn't check if your account was banned.");
			return;
		}
		if (banned) {
			callback(accountBanMessage(info));
			return;
		}
		checkIpBan(req, callback);
	});
}

function getMcpClientIp(req) {
	var remote = getClientIp(req);
	if (!isLoopbackAddress(remote)) return remote;
	var realIp = req.headers && req.headers["x-real-ip"];
	if (typeof realIp === "string" && realIp.trim()) return realIp.trim().slice(0, 128);
	var forwarded = req.headers && req.headers["x-forwarded-for"];
	if (typeof forwarded === "string" && forwarded.trim()) {
		return forwarded.split(",")[0].trim().slice(0, 128);
	}
	return remote;
}

function enforceMcpRateLimit(res, limiter, key, message) {
	var result = limiter.check(key, Date.now());
	if (result.allowed) return false;
	var retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
	res.statusCode = 429;
	res.setHeader("Retry-After", String(retryAfterSeconds));
	res.end(JSON.stringify({ error: message }));
	return true;
}

function handleMcpRequest(req, res) {
	res.setHeader("Content-Type", "application/json; charset=utf-8");
	res.setHeader("Cache-Control", "no-store");
	var clientIp = getMcpClientIp(req);
	if (enforceMcpRateLimit(res, mcpLimiter, clientIp, "Too many MCP requests. Please wait before trying again.")) return;
	if (enforceMcpRateLimit(res, mcpGlobalLimiter, "mcp-global", "The MCP endpoint is temporarily busy. Please wait before trying again.")) return;
	mcpServer.handleRequest(req, res);
}

function handleMcpServerCardRequest(req, res) {
	res.setHeader("Content-Type", "application/json; charset=utf-8");
	var clientIp = getMcpClientIp(req);
	if (enforceMcpRateLimit(res, mcpLimiter, clientIp, "Too many MCP requests. Please wait before trying again.")) return;
	mcpServer.handleServerCardRequest(req, res);
}

function allowedCorsOrigin(req) {
	var origin = req.headers && req.headers.origin;
	if (typeof origin !== "string" || !origin) return null;
	if (/^https?:\/\/([a-z0-9-]+\.)*anondraw\.com(?::\d+)?$/i.test(origin)) return origin;
	if (/^http:\/\/(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)) return origin;
	return null;
}

function applyCors(req, res) {
	var origin = allowedCorsOrigin(req);
	if (origin) {
		res.setHeader("Access-Control-Allow-Origin", origin);
		res.setHeader("Vary", "Origin");
	}
}

function isPreflight(req, res) {
	if (req.method !== "OPTIONS") return false;
	res.statusCode = 204;
	res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
	res.setHeader("Access-Control-Allow-Headers", "Content-Type");
	res.setHeader("Access-Control-Max-Age", "600");
	res.end();
	return true;
}

function enforceKeyedRateLimit(res, limiter, key, message) {
	var result = limiter.check(String(key), Date.now());
	if (result.allowed) return false;
	var retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
	res.statusCode = 429;
	res.setHeader("Retry-After", String(retryAfterSeconds));
	res.end(JSON.stringify({ error: message || "Too many requests. Please wait before trying again." }));
	return true;
}

function enforceAccountRateLimit(res, limiter, user, message) {
	if (!user || user.id === undefined || user.id === null) return false;
	return enforceKeyedRateLimit(res, limiter, "account:" + user.id, message);
}

function checkUserRoomEditPermission(user, room, callback) {
	if (room.indexOf("user_") !== 0) {
		callback(null);
		return;
	}
	var ownerId = parseInt(room.slice(5), 10);
	if (!ownerId) {
		callback("Invalid user room.");
		return;
	}
	if (Number(user.id) === ownerId) {
		callback(null);
		return;
	}
	playerDatabase.getPermission(ownerId, user.id, function (err, level) {
		if (err) {
			callback("Could not verify room permissions.");
			return;
		}
		if (!(parseInt(level, 10) & 1)) {
			callback("You don't have permission to edit this room.");
			return;
		}
		callback(null);
	});
}

function enforceRateLimit(req, res, limiter, message) {
	return enforceKeyedRateLimit(res, limiter, "ip:" + getClientIp(req), message);
}

function safeEqual(a, b) {
	if (typeof a !== "string" || typeof b !== "string") return false;
	var left = Buffer.from(a, "utf8");
	var right = Buffer.from(b, "utf8");
	if (left.length !== right.length) return false;
	try {
		return crypto.timingSafeEqual(left, right);
	} catch (e) {
		return false;
	}
}

function readJsonBody(req, res, maxBytes, callback) {
	readRawBody(req, maxBytes, function (err, raw) {
		if (err) {
			res.statusCode = 400;
			res.end(JSON.stringify({ error: "Invalid request body." }));
			return;
		}
		var rawText = raw ? raw.toString("utf8") : "";
		var payload;
		try {
			payload = JSON.parse(rawText || "{}");
		} catch (e) {
			res.statusCode = 400;
			res.end(JSON.stringify({ error: "Invalid JSON." }));
			return;
		}
		if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
			res.statusCode = 400;
			res.end(JSON.stringify({ error: "Invalid JSON." }));
			return;
		}
		callback(payload);
	});
}

function validatePngBuffer(buffer, maxDimension) {
	if (!Buffer.isBuffer(buffer) || buffer.length < 24) return false;
	var signature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
	for (var i = 0; i < signature.length; i++) {
		if (buffer[i] !== signature[i]) return false;
	}
	if (buffer.toString("ascii", 12, 16) !== "IHDR") return false;
	var width = buffer.readUInt32BE(16);
	var height = buffer.readUInt32BE(20);
	return width > 0 && height > 0 && width <= maxDimension && height <= maxDimension;
}

var clientIndexCandidates = [
	path.resolve(__dirname, "../../client/dist/index.html"),
	path.resolve(process.cwd(), "../../client/dist/index.html")
];
var clientIndexCache = { path: null, mtimeMs: 0, html: null };
var seoFallbackBuildTime = new Date().toISOString();

function loadClientIndexTemplate() {
	for (var k = 0; k < clientIndexCandidates.length; k++) {
		var candidate = clientIndexCandidates[k];
		try {
			var stats = fs.statSync(candidate);
			if (clientIndexCache.html && clientIndexCache.path === candidate && clientIndexCache.mtimeMs === stats.mtimeMs) {
				return clientIndexCache.html;
			}
			if (fs.existsSync(candidate)) {
				var html = fs.readFileSync(candidate, "utf8");
				clientIndexCache = { path: candidate, mtimeMs: stats.mtimeMs, html: html };
				return html;
			}
		} catch (e) {
			// Try the next candidate or fall back to the built-in shell.
		}
	}
	return SeoPages.FALLBACK_TEMPLATE;
}

function getClientBuildTime() {
	for (var k = 0; k < clientIndexCandidates.length; k++) {
		try {
			if (fs.existsSync(clientIndexCandidates[k])) {
				return fs.statSync(clientIndexCandidates[k]).mtime.toISOString();
			}
		} catch (e) {}
	}
	return seoFallbackBuildTime;
}

function sendSeoResponse(res, status, contentType, body, cacheControl) {
	res.statusCode = status;
	res.setHeader("Content-Type", contentType);
	res.setHeader("Cache-Control", cacheControl || "public, max-age=300");
	res.end(body);
}

function handleSeoRequest(parsedUrl, res) {
	var pathname = parsedUrl.pathname;
	var profileMatch = pathname.match(/^\/seo\/profile\/(\d+)$/);
	if (profileMatch) {
		var profileId = parsePositiveInt(profileMatch[1]);
		if (!profileId) {
			sendSeoResponse(res, 404, "text/html; charset=utf-8", SeoPages.renderProfileNotFound(0, loadClientIndexTemplate()), "public, max-age=60");
			return;
		}
		playerDatabase.getProfileData(profileId, null, function (err, profile) {
			if (err || !profile) {
				sendSeoResponse(res, 404, "text/html; charset=utf-8", SeoPages.renderProfileNotFound(profileId, loadClientIndexTemplate()), "public, max-age=60");
				return;
			}
			sendSeoResponse(res, 200, "text/html; charset=utf-8", SeoPages.renderProfilePage(profileId, profile, loadClientIndexTemplate()), "public, max-age=300");
		});
		return;
	}

	var postMatch = pathname.match(/^\/seo\/post\/(\d+)$/);
	if (postMatch) {
		var postId = parsePositiveInt(postMatch[1]);
		if (!postId) {
			sendSeoResponse(res, 404, "text/html; charset=utf-8", SeoPages.renderPostNotFound(0, loadClientIndexTemplate()), "public, max-age=60");
			return;
		}
		playerDatabase.getImagePost(postId, function (err, post) {
			if (err || !post) {
				sendSeoResponse(res, 404, "text/html; charset=utf-8", SeoPages.renderPostNotFound(postId, loadClientIndexTemplate()), "public, max-age=60");
				return;
			}
			sendSeoResponse(res, 200, "text/html; charset=utf-8", SeoPages.renderPostPage(postId, post, loadClientIndexTemplate()), "public, max-age=300");
		});
		return;
	}

	if (pathname === "/seo/sitemap.xml") {
		playerDatabase.countPublicProfiles(function (err, count) {
			if (err) {
				sendSeoResponse(res, 500, "text/plain; charset=utf-8", "Could not generate sitemap.", "no-store");
				return;
			}
			playerDatabase.countPublicPosts(function (postErr, postCount) {
				if (postErr) {
					sendSeoResponse(res, 500, "text/plain; charset=utf-8", "Could not generate sitemap.", "no-store");
					return;
				}
				sendSeoResponse(res, 200, "application/xml; charset=utf-8", SeoPages.renderSitemapIndex(count, SeoPages.PROFILE_CHUNK_SIZE, getClientBuildTime(), postCount, SeoPages.POST_CHUNK_SIZE), "public, max-age=3600");
			});
		});
		return;
	}

	var inviteMatch = pathname.match(/^\/seo\/invite\/([A-Za-z0-9_]+)$/);
	if (inviteMatch) {
		var inviteRoom = inviteMatch[1];
		if (!RoomValidation.isValidRoomName(inviteRoom)) {
			sendSeoResponse(res, 404, "text/html; charset=utf-8", SeoPages.renderRoomInviteNotFound(inviteRoom, loadClientIndexTemplate()), "public, max-age=60");
			return;
		}
		sendSeoResponse(res, 200, "text/html; charset=utf-8", SeoPages.renderRoomInvitePage(inviteRoom, loadClientIndexTemplate()), "public, max-age=300");
		return;
	}

	var contestMatch = pathname.match(/^\/seo\/allentries\/(\d+)\/(\d+)$/);
	if (contestMatch) {
		var contestMonth = parseInt(contestMatch[1], 10);
		var contestYear = parseInt(contestMatch[2], 10);
		if (!contestMonth || contestMonth < 1 || contestMonth > 12 || !contestYear || contestYear < 2000) {
			sendSeoResponse(res, 404, "text/html; charset=utf-8", SeoPages.renderContestNotFound(contestMonth, contestYear, loadClientIndexTemplate()), "public, max-age=60");
			return;
		}
		contestManager.getContestPageData(contestMonth, contestYear, function (err, data) {
			if (err) {
				console.log("SEO CONTEST DB ERROR", err, contestMonth, contestYear);
				sendSeoResponse(res, 500, "text/plain; charset=utf-8", "Could not generate contest page.", "no-store");
				return;
			}
			if (!data || !data.contest) {
				sendSeoResponse(res, 404, "text/html; charset=utf-8", SeoPages.renderContestNotFound(contestMonth, contestYear, loadClientIndexTemplate()), "public, max-age=60");
				return;
			}
			sendSeoResponse(res, 200, "text/html; charset=utf-8", SeoPages.renderContestPage(contestMonth, contestYear, data, loadClientIndexTemplate()), "public, max-age=300");
		});
		return;
	}

	if (pathname === "/seo/sitemap-pages.xml") {
		contestManager.getContestSitemapPages(function (err, contests) {
			if (err) {
				console.log("SEO CONTEST SITEMAP DB ERROR", err);
				contests = [];
			}
			sendSeoResponse(res, 200, "application/xml; charset=utf-8", SeoPages.renderPagesSitemap(getClientBuildTime(), contests), "public, max-age=3600");
		});
		return;
	}

	var sitemapProfilesMatch = pathname.match(/^\/seo\/sitemap-profiles-(\d+)\.xml$/);
	if (sitemapProfilesMatch) {
		var chunk = parseInt(sitemapProfilesMatch[1], 10);
		if (!isFinite(chunk) || chunk < 1 || chunk > MAX_SITEMAP_CHUNK_INDEX) {
			sendSeoResponse(res, 404, "text/plain; charset=utf-8", "Not found", "public, max-age=60");
			return;
		}
		var offset = (chunk - 1) * SeoPages.PROFILE_CHUNK_SIZE;
		playerDatabase.getPublicProfilesForSitemap(SeoPages.PROFILE_CHUNK_SIZE, offset, function (err, rows) {
			if (err) {
				sendSeoResponse(res, 500, "text/plain; charset=utf-8", "Could not generate sitemap.", "no-store");
				return;
			}
			sendSeoResponse(res, 200, "application/xml; charset=utf-8", SeoPages.renderProfilesSitemap(rows), "public, max-age=3600");
		});
		return;
	}

	var sitemapPostsMatch = pathname.match(/^\/seo\/sitemap-posts-(\d+)\.xml$/);
	if (sitemapPostsMatch) {
		var postChunk = parseInt(sitemapPostsMatch[1], 10);
		if (!isFinite(postChunk) || postChunk < 1 || postChunk > MAX_SITEMAP_CHUNK_INDEX) {
			sendSeoResponse(res, 404, "text/plain; charset=utf-8", "Not found", "public, max-age=60");
			return;
		}
		var postOffset = (postChunk - 1) * SeoPages.POST_CHUNK_SIZE;
		playerDatabase.getPublicPostsForSitemap(SeoPages.POST_CHUNK_SIZE, postOffset, function (err, rows) {
			if (err) {
				sendSeoResponse(res, 500, "text/plain; charset=utf-8", "Could not generate sitemap.", "no-store");
				return;
			}
			sendSeoResponse(res, 200, "application/xml; charset=utf-8", SeoPages.renderPostsSitemap(rows), "public, max-age=3600");
		});
		return;
	}

	sendSeoResponse(res, 404, "text/plain; charset=utf-8", "Not found", "public, max-age=60");
}

function resolveRequestSessionUsers(parsedUrl, callback) {
	var query = parsedUrl.query || {};
	var keys = [];
	var names = ["uKey", "by", "target", "uKeyTo"];
	for (var n = 0; n < names.length; n++) {
		var value = query[names[n]];
		if (typeof value === "string" && value && keys.indexOf(value) === -1) keys.push(value);
	}
	if (!keys.length) {
		callback(new Map());
		return;
	}
	var usersByKey = new Map();
	var remaining = keys.length;
	var completed = false;
	keys.forEach(function (key) {
		sessions.resolve(key, function (err, user) {
			usersByKey.set(key, user || null);
			remaining--;
			if (remaining === 0 && !completed) {
				completed = true;
				callback(usersByKey);
			}
		});
	});
}

function dispatchRequest(req, res, parsedUrl) {
	if (parsedUrl.pathname.indexOf("/seo/") === 0) {
		handleSeoRequest(parsedUrl, res);
		return;
	}

	if (parsedUrl.pathname == "/discord/interactions") {
		if (!discordBot) {
			res.statusCode = 503;
			res.end(JSON.stringify({ error: "Discord bot is not configured." }));
			return;
		}
		readRawBody(req, MAX_SMALL_BODY, function (err, rawBody) {
			if (err) {
				res.statusCode = 400;
				res.end(JSON.stringify({ error: "Could not read Discord interaction body." }));
				return;
			}
			discordBot.handleInteraction(req.headers, rawBody).then(function (result) {
				res.statusCode = result.statusCode || 200;
				res.end(JSON.stringify(result.body || {}));
			}).catch(function (e) {
				console.log("[DISCORD BOT]", e && e.message ? e.message : e);
				res.statusCode = 500;
				res.end(JSON.stringify({ error: "Could not handle Discord interaction." }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/discord/linked-roles") {
		if (!discordOAuth || !discordOAuth.canLinkRoles()) {
			sendDiscordHtmlResponse(res, 503, "Discord Linked Roles unavailable", "Discord Linked Roles are not configured on AnonDraw right now.");
			return;
		}
		if (enforceRateLimit(req, res, discordOAuthLimiter, "Too many Discord authorization requests. Please wait before trying again.")) return;
		var linkedRolesCode = parsedUrl.query.code;
		if (parsedUrl.query.error || !linkedRolesCode) {
			sendDiscordHtmlResponse(res, 400, "Discord Linked Roles authorization failed", "Discord did not return an authorization code. Please try connecting again from Discord.");
			return;
		}
		discordOAuth.completeLinkedRoleVerification(String(linkedRolesCode)).then(function (verification) {
			function finish(linked, stats) {
				var platformUsername = linked && stats ? stats.username : "Not linked";
				var metadata = {
					linked: linked ? "1" : "0",
					premium: linked && stats && stats.premium ? "1" : "0",
					artworks: String(linked && stats ? stats.artworks : 0)
				};
				return discordOAuth.updateRoleConnection(verification.accessToken, platformUsername, metadata).then(function () {
					if (!linked) {
						sendDiscordHtmlResponse(res, 200, "Discord connected", "Your Discord account is connected, but no AnonDraw account is linked to it yet. Connect Discord from your AnonDraw account settings, then retry the connection in Discord.");
						return;
					}
					sendDiscordHtmlResponse(res, 200, "Discord Linked Roles updated", "Your AnonDraw role connection has been updated. You can close this tab and return to Discord.");
				});
			}

			playerDatabase.getAnonDrawUserByDiscordId(verification.discordUser.id, function (linkErr, linkedUser) {
				if (linkErr) {
					console.log("[DISCORD LINKED ROLES] linked account lookup failed:", linkErr);
					sendDiscordHtmlResponse(res, 500, "Discord Linked Roles failed", "Could not load your linked AnonDraw account. Please try again later.");
					return;
				}
				if (!linkedUser) {
					finish(false, null).catch(function (updateErr) {
						console.log("[DISCORD LINKED ROLES] role connection update failed:", updateErr && updateErr.message ? updateErr.message : updateErr);
						sendDiscordHtmlResponse(res, 502, "Discord Linked Roles failed", "Could not update your Discord role connection. Please try again later.");
					});
					return;
				}
				playerDatabase.getDiscordRoleConnectionStats(linkedUser.userid, function (statsErr, stats) {
					if (statsErr || !stats) {
						console.log("[DISCORD LINKED ROLES] stats lookup failed:", statsErr || "missing stats");
						sendDiscordHtmlResponse(res, 500, "Discord Linked Roles failed", "Could not load your AnonDraw profile stats. Please try again later.");
						return;
					}
					finish(true, stats).catch(function (updateErr) {
						console.log("[DISCORD LINKED ROLES] role connection update failed:", updateErr && updateErr.message ? updateErr.message : updateErr);
						sendDiscordHtmlResponse(res, 502, "Discord Linked Roles failed", "Could not update your Discord role connection. Please try again later.");
					});
				});
			});
		}).catch(function (e) {
			console.log("[DISCORD LINKED ROLES] verification failed:", e && e.message ? e.message : e);
			sendDiscordHtmlResponse(res, 400, "Discord Linked Roles verification failed", "Discord authorization could not be verified. Please try connecting again from Discord.");
		});
		return;
	}

	if (parsedUrl.pathname == "/discord/oauth/start") {
		if (!discordOAuth || !discordOAuth.canLink()) {
			res.statusCode = 503;
			res.end(JSON.stringify({ error: "Discord account linking is not configured." }));
			return;
		}
		if (enforceRateLimit(req, res, discordOAuthLimiter, "Too many Discord authorization requests. Please wait before trying again.")) return;
		var oauthUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!oauthUser) {
			redirectResponse(res, discordOAuth.buildResultRedirect("error"));
			return;
		}
		var oauthBinding = crypto.randomBytes(24).toString("hex");
		res.setHeader("Set-Cookie", DISCORD_OAUTH_COOKIE + "=" + oauthBinding + "; Path=/discord/oauth; HttpOnly; Secure; SameSite=Lax; Max-Age=600");
		try {
			redirectResponse(res, discordOAuth.startLink(oauthUser.uKey || parsedUrl.query.uKey, oauthBinding));
		} catch (e) {
			console.log("[DISCORD OAUTH] could not start link:", e && e.message ? e.message : e);
			redirectResponse(res, discordOAuth.buildResultRedirect("error"));
		}
		return;
	}

	if (parsedUrl.pathname == "/discord/oauth/callback") {
		if (!discordOAuth || !discordOAuth.canLink()) {
			res.statusCode = 503;
			res.end(JSON.stringify({ error: "Discord account linking is not configured." }));
			return;
		}
		if (enforceRateLimit(req, res, discordOAuthLimiter, "Too many Discord authorization requests. Please wait before trying again.")) return;
		var oauthCode = parsedUrl.query.code;
		var oauthState = parsedUrl.query.state;
		var oauthBinding = readRequestCookie(req, DISCORD_OAUTH_COOKIE);
		res.setHeader("Set-Cookie", DISCORD_OAUTH_COOKIE + "=; Path=/discord/oauth; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
		if (parsedUrl.query.error || !oauthCode || !oauthState || !oauthBinding) {
			redirectResponse(res, discordOAuth.buildResultRedirect("error"));
			return;
		}
		discordOAuth.completeLink(oauthState, oauthCode, oauthBinding).then(function (result) {
			sessions.resolve(result.uKey, function (sessionErr, sessionUser) {
				if (!sessionUser) {
					redirectResponse(res, discordOAuth.buildResultRedirect("error"));
					return;
				}
				playerDatabase.linkDiscordAccount(sessionUser.id, result.discordUser, function (err) {
					if (err) {
						console.log("[DISCORD OAUTH] link failed:", err);
						redirectResponse(res, discordOAuth.buildResultRedirect("error"));
						return;
					}
					redirectResponse(res, discordOAuth.buildResultRedirect("linked"));
				});
			});
		}).catch(function (e) {
			console.log("[DISCORD OAUTH] callback failed:", e && e.message ? e.message : e);
			redirectResponse(res, discordOAuth.buildResultRedirect("error"));
		});
		return;
	}

	if (parsedUrl.pathname == "/getdiscordlink") {
		var discordLinkUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!discordLinkUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		var oauthEnabled = !!(discordOAuth && discordOAuth.canLink());
		if (!oauthEnabled) {
			res.end(JSON.stringify({ error: null, oauthEnabled: false, linked: false, link: null }));
			return;
		}
		playerDatabase.getDiscordLink(discordLinkUser.id, function (err, link) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}
			res.end(JSON.stringify({
				error: null,
				oauthEnabled: true,
				linked: !!link,
				link: link || null
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/setdiscordprofilebadge") {
		var discordBadgeUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!discordBadgeUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		var showDiscordBadge = parsedUrl.query.show === "1" || parsedUrl.query.show === "true";
		playerDatabase.setDiscordProfileBadge(discordBadgeUser.id, showDiscordBadge, function (err) {
			res.end(JSON.stringify({ error: err || null, showProfileBadge: showDiscordBadge }));
		});
		return;
	}

	if (parsedUrl.pathname == "/unlinkdiscord") {
		var discordUnlinkUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!discordUnlinkUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		playerDatabase.unlinkDiscordAccount(discordUnlinkUser.id, function (err) {
			res.end(JSON.stringify({ error: err || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/userimage") {
		var imageId = parsedUrl.query.id;
		if (typeof imageId !== "string" || !/^[a-z0-9]{48}$/.test(imageId)) {
			res.statusCode = 400;
			res.end(JSON.stringify({ error: "Invalid image id." }));
			return;
		}

		fs.readFile("images/" + imageId + ".png", function (err, data) {
			if (err) {
				res.statusCode = 404;
				res.end(JSON.stringify({ error: "Image not found." }));
				return;
			}

			res.setHeader("Content-Type", "image/png");
			res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
			res.end(data);
		});
		return;
	}

	if (parsedUrl.pathname == "/emoteimage") {
		var imageId = parsedUrl.query.id;
		var imageType = parsedUrl.query.type;
		if (typeof imageId !== "string" || !/^[a-z0-9]{48}$/.test(imageId) ||
			(imageType !== "png" && imageType !== "gif")) {
			res.statusCode = 400;
			res.end(JSON.stringify({ error: "Invalid emote image id." }));
			return;
		}

		fs.readFile("images/" + imageId + "." + imageType, function (err, data) {
			if (err) {
				res.statusCode = 404;
				res.end(JSON.stringify({ error: "Emote image not found." }));
				return;
			}

			res.setHeader("Content-Type", imageType === "gif" ? "image/gif" : "image/png");
			res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
			res.end(data);
		});
		return;
	}

	if (parsedUrl.pathname == "/analytics/events") {
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		if (enforceRateLimit(req, res, analyticsLimiter, "Too many analytics requests.")) return;
		readSmallBody(req, 32 * 1024, function (err, body) {
			if (err) {
				res.statusCode = 400;
				res.end(JSON.stringify({ error: "Invalid analytics request." }));
				return;
			}
			var payload;
			try {
				payload = JSON.parse(body);
			} catch (e) {
				res.statusCode = 400;
				res.end(JSON.stringify({ error: "Invalid analytics payload." }));
				return;
			}
			var events = payload && Array.isArray(payload.events) ? payload.events : null;
			if (!events) {
				res.statusCode = 400;
				res.end(JSON.stringify({ error: "Invalid analytics payload." }));
				return;
			}
			playerDatabase.trackAnalytics(events, function (err) {
				if (err) console.log("ANALYTICS TRACK ERROR", err);
				res.end(JSON.stringify({ error: err || null }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/getfeedback") {
		var feedbackViewer = parsedUrl.query.uKey ? sessions.getUser("uKey", parsedUrl.query.uKey) : null;
		function respondWithFeedbackRole(role) {
			playerDatabase.getFeedbackList({
				limit: parsedUrl.query.limit,
				offset: parsedUrl.query.offset
			}, function (err, data) {
				var entries = [];
				var rows = data && data.feedback ? data.feedback : [];
				for (var f = 0; f < rows.length; f++) {
					entries.push(Feedback.formatEntry(rows[f], feedbackViewer ? feedbackViewer.id : null, role === "admin", feedbackGitHubRepo));
				}
				res.end(JSON.stringify({
					error: err || null,
					feedback: entries,
					hasMore: data ? data.hasMore : false,
					githubIssuesEnabled: !!feedbackGitHubToken
				}));
			});
		}
		if (feedbackViewer) {
			playerDatabase.getUserRole(feedbackViewer.id, function (roleErr, role) {
				respondWithFeedbackRole(roleErr ? null : role);
			});
		} else {
			respondWithFeedbackRole(null);
		}
		return;
	}

	if (parsedUrl.pathname == "/createfeedback") {
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		if (enforceRateLimit(req, res, feedbackLimiter, "Too many feedback requests.")) return;
		var createFeedbackUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!createFeedbackUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}

		readSmallBody(req, MAX_SMALL_BODY, function (err, body) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}
			var payload;
			try {
				payload = JSON.parse(body || "{}");
			} catch (e) {
				res.end(JSON.stringify({ error: "Invalid feedback payload." }));
				return;
			}
			if (!payload || typeof payload !== "object") {
				res.end(JSON.stringify({ error: "Invalid feedback payload." }));
				return;
			}

			var validated = Feedback.validateFeedback(payload.title, payload.body, payload.category);
			if (validated.error) {
				res.end(JSON.stringify({ error: validated.error }));
				return;
			}

			var feedbackSignature = (validated.title + "\n" + validated.body).toLowerCase().replace(/\s+/g, " ").trim();
			var feedbackSpam = feedbackSpamGuard.check([
				{ type: "account", id: createFeedbackUser.id }
			], feedbackSignature);
			if (!feedbackSpam.allowed) {
				var feedbackWaitSeconds = Math.max(1, Math.ceil(feedbackSpam.retryAfterMs / 1000));
				res.end(JSON.stringify({
					error: "You are sending feedback too fast. Please wait " + feedbackWaitSeconds + " second" + (feedbackWaitSeconds === 1 ? "" : "s") + " and try again."
				}));
				return;
			}

			playerDatabase.createFeedback(createFeedbackUser.id, validated.title, validated.body, validated.category, function (createErr, feedbackId) {
				if (createErr || !feedbackId) {
					res.end(JSON.stringify({ error: createErr || "Could not create feedback." }));
					return;
				}

				playerDatabase.getFeedbackById(feedbackId, function (loadErr, entry) {
					if (loadErr || !entry) {
						res.end(JSON.stringify({ error: loadErr || "Could not load feedback." }));
						return;
					}
					if (discordAdmin) discordAdmin.notifyFeedback(entry);

					function respondWithFeedbackIssue(issueError) {
						res.end(JSON.stringify({
							error: null,
							feedback: Feedback.formatEntry(entry, createFeedbackUser.id, false, feedbackGitHubRepo),
							githubIssueError: issueError || null
						}));
					}

					if (!feedbackGitHubToken) {
						respondWithFeedbackIssue(null);
						return;
					}

					Feedback.createGitHubIssue({
						token: feedbackGitHubToken,
						repo: feedbackGitHubRepo,
						entry: {
							id: entry.id,
							userid: entry.userid,
							username: entry.username,
							title: entry.title,
							body: entry.body,
							category: entry.category,
							created: entry.created
						}
					}, function (issueErr, issue) {
						if (issueErr || !issue || !issue.url) {
							console.log("FEEDBACK GITHUB ISSUE ERROR", issueErr || "missing issue URL", feedbackId);
							respondWithFeedbackIssue("Could not create a GitHub issue automatically. Use the GitHub issue link on the post to open one.");
							return;
						}
						entry.github_issue_number = issue.number;
						entry.github_issue_url = issue.url;
						playerDatabase.updateFeedbackGitHubIssue(feedbackId, issue.number, issue.url, function (updateErr) {
							if (updateErr) console.log("FEEDBACK GITHUB ISSUE SAVE ERROR", updateErr, feedbackId);
							respondWithFeedbackIssue(null);
						});
					});
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/deletefeedback") {
		var deleteFeedbackUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var deleteFeedbackId = parsePositiveInt(parsedUrl.query.feedbackid);
		if (!deleteFeedbackUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!deleteFeedbackId) {
			res.end(JSON.stringify({ error: "Feedback not found." }));
			return;
		}
		playerDatabase.getUserRole(deleteFeedbackUser.id, function (roleErr, role) {
			if (roleErr) {
				res.end(JSON.stringify({ error: roleErr }));
				return;
			}
			playerDatabase.deleteFeedback(deleteFeedbackId, deleteFeedbackUser.id, role === "admin", function (deleteErr) {
				res.end(JSON.stringify({ error: deleteErr || null }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/adminobservability") {
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			res.setHeader("Cache-Control", "no-store");
			adminObservability.getSnapshot(function (err, snapshot) {
				if (err) {
					res.end(JSON.stringify({ error: "Could not load observability data." }));
					return;
				}
				res.end(JSON.stringify({ error: null, snapshot: snapshot }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/getsettings") {
		if (req.method !== "GET") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		if (!safeEqual(parsedUrl.query.key, kickbancode)) {
			res.statusCode = 403;
			res.end(JSON.stringify({ error: "Unauthorized settings request." }));
			return;
		}
		res.setHeader("Cache-Control", "no-store");
		adminSettings.getEffective(function (err, settings) {
			if (err) {
				res.statusCode = 500;
				res.end(JSON.stringify({ error: err }));
				return;
			}
			res.end(JSON.stringify({ error: null, settings: settings, generatedAt: Date.now() }));
		});
		return;
	}

	if (parsedUrl.pathname == "/adminsettings") {
		if (enforceRateLimit(req, res, adminSettingsLimiter, "Too many admin settings requests.")) return;
		requireAdminUser(parsedUrl.query.uKey, res, function (adminUser) {
			res.setHeader("Cache-Control", "no-store");
			if (req.method === "GET") {
				adminSettings.getAdminState(function (err, state) {
					if (err) {
						res.end(JSON.stringify({ error: err }));
						return;
					}
					adminSettings.getAuditLog(20, function (auditErr, audit) {
						res.end(JSON.stringify({
							error: auditErr || null,
							settings: state.settings,
							audit: audit || []
						}));
					});
				});
				return;
			}
			if (req.method !== "POST") {
				res.statusCode = 405;
				res.end(JSON.stringify({ error: "Method not allowed." }));
				return;
			}
			readJsonBody(req, res, MAX_SMALL_BODY, function (payload) {
				adminSettings.updateSettings(payload.changes, adminUser, payload.reason, function (err, result) {
					if (err) {
						res.end(JSON.stringify({ error: err }));
						return;
					}
					adminSettings.getAdminState(function (stateErr, state) {
						if (stateErr) {
							res.end(JSON.stringify({ error: stateErr }));
							return;
						}
						adminSettings.getAuditLog(20, function (auditErr, audit) {
							res.end(JSON.stringify({
								error: auditErr || null,
								changed: result.changed,
								settings: state.settings,
								audit: audit || []
							}));
						});
					});
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/adminaccount") {
		if (enforceRateLimit(req, res, adminSettingsLimiter, "Too many admin account requests.")) return;
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			res.setHeader("Cache-Control", "no-store");
			adminSettings.lookupAccount(parsedUrl.query.query || parsedUrl.query.id, function (err, accounts) {
				if (err) {
					res.end(JSON.stringify({ error: err }));
					return;
				}
				res.end(JSON.stringify({ error: null, accounts: accounts }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/admincapacitybypass") {
		if (enforceRateLimit(req, res, adminSettingsLimiter, "Too many capacity bypass requests.")) return;
		requireAdminUser(parsedUrl.query.uKey, res, function (adminUser) {
			res.setHeader("Cache-Control", "no-store");
			if (req.method !== "POST") {
				res.statusCode = 405;
				res.end(JSON.stringify({ error: "Method not allowed." }));
				return;
			}
			readJsonBody(req, res, MAX_SMALL_BODY, function (payload) {
				adminSettings.setCapacityBypass(payload.userid, payload.enabled, adminUser, payload.reason, function (err, result) {
					if (err) {
						res.end(JSON.stringify({ error: err }));
						return;
					}
					res.end(JSON.stringify({ error: null, result: result }));
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/adminaudit") {
		if (enforceRateLimit(req, res, adminSettingsLimiter, "Too many admin audit requests.")) return;
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			res.setHeader("Cache-Control", "no-store");
			adminSettings.getAuditLog(parsedUrl.query.limit, function (err, audit) {
				if (err) {
					res.end(JSON.stringify({ error: err }));
					return;
				}
				res.end(JSON.stringify({ error: null, audit: audit || [] }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/adminanalytics") {
		if (enforceRateLimit(req, res, adminSettingsLimiter, "Too many admin analytics requests.")) return;
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			res.setHeader("Cache-Control", "no-store");
			var analyticsDays = Analytics.normalizeDays(parsedUrl.query.days, 30);
			var analyticsNow = Date.now();
			var analytics = {};
			var analyticsErrors = [];
			var pendingAnalytics = 5;
			var analyticsResponded = false;

			function finishAnalyticsPart() {
				if (analyticsResponded) return;
				pendingAnalytics--;
				if (pendingAnalytics > 0) return;
				analyticsResponded = true;

				if (analytics.summaryError) {
					res.end(JSON.stringify({ error: analytics.summaryError }));
					return;
				}
				var rows = analytics.summary || [];
				var totals = { pageviews: 0, events: 0, conversions: 0 };
				for (var k = 0; k < rows.length; k++) {
					if (rows[k].metric === "pageview") totals.pageviews += rows[k].count;
					else if (rows[k].metric === "event") {
						totals.events += rows[k].count;
						if (rows[k].dimension.indexOf("conversion:") === 0) totals.conversions += rows[k].count;
					}
				}

				var snapshot = analytics.snapshot || {};
				var services = snapshot.services || {};
				var playerSnapshot = services.playerServer || {};
				var realtime = services.realtime || { ok: false, servers: [] };
				var realtimeServers = [];
				var connectionSnapshots = [];
				var realtimeServerList = Array.isArray(realtime.servers) ? realtime.servers : [];
				for (var s = 0; s < realtimeServerList.length; s++) {
					var server = realtimeServerList[s] || {};
					if (!server.ok) {
						realtimeServers.push({
							url: server.url || "",
							ok: false,
							error: server.error || "Realtime status unavailable."
						});
						continue;
					}
					var metrics = server.metrics || {};
					var connection = metrics.activeConnections || {};
					var connectionSnapshot = {
						activeSockets: connection.activeSockets !== undefined ? connection.activeSockets : (Number(metrics.activeSockets) || 0),
						activeRooms: connection.activeRooms !== undefined ? connection.activeRooms : (Number(metrics.activeRooms) || 0),
						uniqueIps: Number(connection.uniqueIps) || 0,
						uniqueAccounts: Number(connection.uniqueAccounts) || 0,
						guestSockets: Number(connection.guestSockets) || 0,
						authenticatedSockets: Number(connection.authenticatedSockets) || 0,
						accounts: Array.isArray(connection.accounts) ? connection.accounts : [],
						ips: Array.isArray(connection.ips) ? connection.ips : [],
						rooms: Array.isArray(connection.rooms) ? connection.rooms : [],
						ipsTruncated: connection.ipsTruncated === true,
						roomsTruncated: connection.roomsTruncated === true
					};
					connectionSnapshots.push(connectionSnapshot);
					realtimeServers.push({
						url: server.url || "",
						ok: true,
						latencyMs: Number(server.latencyMs) || 0,
						activeSockets: connectionSnapshot.activeSockets,
						activeRooms: connectionSnapshot.activeRooms,
						uniqueIps: connectionSnapshot.uniqueIps,
						uniqueAccounts: connectionSnapshot.uniqueAccounts,
						guestSockets: connectionSnapshot.guestSockets,
						authenticatedSockets: connectionSnapshot.authenticatedSockets,
						connectionsTotal: Number(metrics.connectionsTotal) || 0,
						disconnectionsTotal: Number(metrics.disconnectionsTotal) || 0,
						ipsTruncated: connectionSnapshot.ipsTruncated,
						roomsTruncated: connectionSnapshot.roomsTruncated
					});
				}

				var realtimeConnections = Analytics.mergeConnectionSnapshots(connectionSnapshots);
				var sessionRows = analytics.sessions || [];
				var liveIpSummary = Analytics.buildLiveIpRows(realtimeConnections, sessionRows);

				var siteStats = analytics.siteStats || null;
				res.end(JSON.stringify({
					error: null,
					days: analyticsDays,
					generatedAt: analyticsNow,
					totals: totals,
					rows: rows,
					daily: Analytics.buildDailySeries(analytics.dailyRows || [], analyticsDays, new Date(analyticsNow)),
					site: siteStats,
					live: {
						generatedAt: analyticsNow,
						playerServer: {
							onlineSessions: Number(playerSnapshot.onlineSessions) || 0,
							onlineAccounts: Number(playerSnapshot.onlineAccounts) || 0,
							activeSessionIps: siteStats ? siteStats.activeSessionIps : 0
						},
						realtime: {
							ok: realtime.ok === true,
							error: realtime.error || "",
							healthyServers: Number(realtime.healthyServers) || 0,
							servers: realtimeServers,
							totals: {
								activeSockets: realtimeConnections.activeSockets,
								activeRooms: realtimeConnections.activeRooms,
								uniqueIps: realtimeConnections.uniqueIps,
								uniqueAccounts: realtimeConnections.uniqueAccounts,
								guestSockets: realtimeConnections.guestSockets,
								authenticatedSockets: realtimeConnections.authenticatedSockets
							},
							rooms: realtimeConnections.rooms
						},
						ips: liveIpSummary.ips,
						uniqueIps: liveIpSummary.uniqueIps,
						uniqueAccounts: liveIpSummary.uniqueAccounts,
						accounts: liveIpSummary.accounts,
						sessions: sessionRows.slice(0, 200),
						errors: analyticsErrors
					}
				}));
			}

			function nonFatalAnalyticsError(message) {
				if (message) analyticsErrors.push(message);
			}

			playerDatabase.getAnalyticsSummary(analyticsDays, function (err, rows) {
				if (err) analytics.summaryError = err;
				else analytics.summary = rows || [];
				finishAnalyticsPart();
			});
			playerDatabase.getAnalyticsDaily(analyticsDays, function (err, rows) {
				if (err) nonFatalAnalyticsError(err);
				else analytics.dailyRows = rows || [];
				finishAnalyticsPart();
			});
			playerDatabase.getAnalyticsSiteStats(function (err, stats) {
				if (err) nonFatalAnalyticsError(err);
				else analytics.siteStats = stats || null;
				finishAnalyticsPart();
			});
			playerDatabase.getActiveSessionsWithIps(analyticsNow, function (err, rows) {
				if (err) nonFatalAnalyticsError(err);
				else analytics.sessions = rows || [];
				finishAnalyticsPart();
			});
			adminObservability.getSnapshot(function (err, snapshot) {
				if (err) nonFatalAnalyticsError(err || "Could not load live service status.");
				else analytics.snapshot = snapshot || {};
				finishAnalyticsPart();
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/setbio") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var bio = parsedUrl.query.bio;
		if (typeof bio !== "string") bio = "";

		if (!user) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}

		if (bio.length > MAX_STORY_LENGTH) {
			res.end(JSON.stringify({ error: "Your bio is too long. Max " + MAX_STORY_LENGTH + " chars. Yours is: " + bio.length }));
			return;
		}

		playerDatabase.setBio(user.id, bio, function (err) {
			res.end(JSON.stringify({
				error: err
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getclickableareas") {
		var room = parsedUrl.query.room;

		playerDatabase.getClickableAreas(room, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				areas: data
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/deleteClickableArea") {
		var room = parsedUrl.query.room;
		var areaId = parsedUrl.query.areaId;
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({ error: "You need to be logged in to delete a clickable area" }));
			return;
		}
		if (enforceAccountRateLimit(res, clickableAreaLimiter, user, "Too many clickable area changes. Please wait before trying again.")) return;
		playerDatabase.deleteClickableArea(room, areaId, user.id, function (err) {
			res.end(JSON.stringify({
				error: err
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/createclickablearea") {
		var room = parsedUrl.query.room;
		var x = parseInt(parsedUrl.query.x, 10);
		var y = parseInt(parsedUrl.query.y, 10);
		var width = parseInt(parsedUrl.query.width, 10);
		var height = parseInt(parsedUrl.query.height, 10);
		var url = parsedUrl.query.url;

		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({ error: "You need to be logged in to create a clickable area" }));
			return;
		}
		if (enforceAccountRateLimit(res, clickableAreaLimiter, user, "Too many clickable area changes. Please wait before trying again.")) return;

		if (typeof room !== "string" || !RoomValidation.isValidRoomName(room) || !isFinite(x) || !isFinite(y) ||
			!isFinite(width) || !isFinite(height) || width <= 0 || height <= 0) {
			res.end(JSON.stringify({ error: "Invalid clickable area position or size." }));
			return;
		}
		if (Math.abs(x) > 1000000000 || Math.abs(y) > 1000000000) {
			res.end(JSON.stringify({ error: "Clickable area coordinates are out of range." }));
			return;
		}

		if (width > 500 || height > 500) {
			res.end(JSON.stringify({ error: "That is a bit big don't you think?" }));
			return;
		}

		url = SafeUrl.normalizeClickableTarget(parsedUrl.query.url);
		if (!url) {
			res.end(JSON.stringify({ error: "Invalid clickable area target." }));
			return;
		}

		checkUserRoomEditPermission(user, room, function (permissionError) {
			if (permissionError) {
				res.end(JSON.stringify({ error: permissionError }));
				return;
			}
			playerDatabase.createClickableArea(user.id, room, x, y, width, height, url, function (err) {
				res.end(JSON.stringify({
					error: err
				}));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/getContest") {
		contestManager.getContestOverview(function (err, data) {
			res.end(JSON.stringify({
				error: err,
				contest: data ? data.contest : null,
				winners: data ? data.winners : []
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getFullEntries") {
		var month = parsedUrl.query.month;
		var year = parsedUrl.query.year;

		contestManager.getFullEntries(month, year, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				entries: data || []
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getJWT") {
		if (enforceRateLimit(req, res, sessionLookupLimiter, "Too many session requests. Please wait before trying again.")) return;
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({ error: "You need to be logged in to get a JWT token!" }));
			return;
		}

		playerDatabase.getUUID(user.id, function (err, uuid) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				jwt: jwt.sign({ uuid: uuid }, privateKey, { algorithm: 'HS256', expiresIn: '1d' })
			}));
		});

		return;
	}

	if (parsedUrl.pathname == "/getContestEntries") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({ error: "You need to be logged in to vote!" }));
			return;
		}

		contestManager.getContestEntriesForUser(user.id, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				entries: data || []
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/vote") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var imageId = parsedUrl.query.image;

		if (!user) {
			res.end(JSON.stringify({ error: "You need to be logged in to vote!" }));
			return;
		}
		if (enforceAccountRateLimit(res, voteLimiter, user, "Too many votes. Please wait before trying again.")) return;
		if (typeof imageId !== "string" || !imageId || imageId.length > 128) {
			res.end(JSON.stringify({ error: "Invalid contest entry." }));
			return;
		}

		contestManager.canVote(function (voteErr, contest) {
			if (voteErr) {
				res.end(JSON.stringify({ error: voteErr }));
				return;
			}

			contestManager.isEntryInContest(contest, imageId, function (entryErr, isEntry) {
				if (entryErr) {
					res.end(JSON.stringify({ error: "Could not verify contest entry." }));
					return;
				}
				if (!isEntry) {
					res.end(JSON.stringify({ error: "That entry is not part of the current contest." }));
					return;
				}
				playerDatabase.vote(user.id, imageId, function (err) {
					res.end(JSON.stringify({
						error: err
					}));
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/getprofiledata") {
		var id = parsePositiveInt(parsedUrl.query.id);
		var profileViewer = parsedUrl.query.uKey ? sessions.getUser("uKey", parsedUrl.query.uKey) : null;
		if (!id) {
			res.end(JSON.stringify({ error: "Profile not found." }));
			return;
		}
		playerDatabase.getProfileData(id, profileViewer ? profileViewer.id : null, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				profile: data
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getpost") {
		var postLookupId = parsePositiveInt(parsedUrl.query.id);
		if (!postLookupId) {
			res.end(JSON.stringify({ error: "Post not found." }));
			return;
		}
		playerDatabase.getImagePost(postLookupId, function (err, post) {
			res.end(JSON.stringify({
				error: err,
				post: post
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/reportpost") {
		if (enforceRateLimit(req, res, reportLimiter, "Too many report requests.")) return;
		var reporter = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!reporter) {
			res.end(JSON.stringify({ error: "You need to be logged in to report posts." }));
			return;
		}
		var reportPostId = parsePositiveInt(parsedUrl.query.postid);
		if (!reportPostId) {
			res.end(JSON.stringify({ error: "Post not found." }));
			return;
		}
		var reportReason = typeof parsedUrl.query.reason === "string" ? parsedUrl.query.reason : "";
		playerDatabase.reportPost(reportPostId, reporter.id, reportReason, function (err) {
			if (!err && discordAdmin) {
				playerDatabase.getName(reporter.id, function (nameErr, reporterName) {
					discordAdmin.notifyReport({
						postId: reportPostId,
						reason: reportReason,
						reporterId: reporter.id,
						reporterName: nameErr ? "" : reporterName
					});
				});
			}
			res.end(JSON.stringify({ error: err || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/adminlistreports") {
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			playerDatabase.listPostReports(function (err, posts) {
				res.end(JSON.stringify({ error: err || null, posts: posts || [] }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/adminmoderatepost") {
		requireAdminUser(parsedUrl.query.uKey, res, function (adminUser) {
			var moderatePostId = parsePositiveInt(parsedUrl.query.postid);
			var moderateAction = parsedUrl.query.action;
			if (!moderatePostId) {
				res.end(JSON.stringify({ error: "Post not found." }));
				return;
			}
			if (moderateAction !== "approve" && moderateAction !== "nsfw" && moderateAction !== "hide" && moderateAction !== "delete") {
				res.end(JSON.stringify({ error: "Unknown moderation action." }));
				return;
			}
			playerDatabase.moderatePost(moderatePostId, moderateAction, adminUser.id, function (err) {
				res.end(JSON.stringify({ error: err || null, action: moderateAction }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/setpostvisibility") {
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			var visibilityPostId = parsePositiveInt(parsedUrl.query.postid);
			if (!visibilityPostId) {
				res.end(JSON.stringify({ error: "Post not found." }));
				return;
			}
			var nsfwParam = String(parsedUrl.query.nsfw || "0");
			var indexParam = String(parsedUrl.query.search_indexable || "1");
			var visibilityNsfw = nsfwParam === "1" || nsfwParam === "true";
			var visibilityIndexable = !(indexParam === "0" || indexParam === "false");
			playerDatabase.setPostVisibility(visibilityPostId, visibilityNsfw, visibilityIndexable, function (err) {
				res.end(JSON.stringify({ error: err }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/getpicturestories") {
		playerDatabase.getPictureStories(function (err, stories) {
			res.end(JSON.stringify({
				error: err,
				stories: stories
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getfeed") {
		var feedViewer = parsedUrl.query.uKey ? sessions.getUser("uKey", parsedUrl.query.uKey) : null;
		playerDatabase.getFeed({
			scope: parsedUrl.query.scope || "public",
			userid: parsePositiveInt(parsedUrl.query.userid),
			viewerId: feedViewer ? feedViewer.id : null,
			limit: parsedUrl.query.limit,
			offset: parsedUrl.query.offset
		}, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				posts: data ? data.posts : [],
				hasMore: data ? data.hasMore : false
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/createpost") {
		var createPostUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!createPostUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (enforceAccountRateLimit(res, socialPostLimiter, createPostUser, "You are posting too quickly. Please wait before trying again.")) return;

		readSmallBody(req, MAX_SMALL_BODY, function (err, body) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}

			var story = (body || "").trim();
			if (!story) {
				res.end(JSON.stringify({ error: "Post cannot be empty." }));
				return;
			}
			if (story.length > MAX_STORY_LENGTH) {
				res.end(JSON.stringify({ error: "Your post is too long. Max " + MAX_STORY_LENGTH + " chars. Yours is: " + story.length }));
				return;
			}

			playerDatabase.createPost(createPostUser.id, story, function (err, postId) {
				res.end(JSON.stringify({ error: err, id: postId }));
				if (!err && postId) announceDiscordArtwork(postId);
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/editpost") {
		var editPostUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var editPostId = parsePositiveInt(parsedUrl.query.postid);
		if (!editPostUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!editPostId) {
			res.end(JSON.stringify({ error: "Post not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, socialPostLimiter, editPostUser, "You are editing too quickly. Please wait before trying again.")) return;

		readSmallBody(req, MAX_SMALL_BODY, function (err, body) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}

			var story = (body || "").trim();
			if (story.length > MAX_STORY_LENGTH) {
				res.end(JSON.stringify({ error: "Your post is too long. Max " + MAX_STORY_LENGTH + " chars. Yours is: " + story.length }));
				return;
			}

			playerDatabase.editPost(editPostId, editPostUser.id, story, function (err) {
				res.end(JSON.stringify({ error: err }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/deletepost") {
		var deletePostUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var deletePostId = parsePositiveInt(parsedUrl.query.postid);
		if (!deletePostUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!deletePostId) {
			res.end(JSON.stringify({ error: "Post not found." }));
			return;
		}

		playerDatabase.deletePost(deletePostId, deletePostUser.id, function (err) {
			res.end(JSON.stringify({ error: err }));
		});
		return;
	}

	if (parsedUrl.pathname == "/togglepostlike") {
		var likeUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var likePostId = parsePositiveInt(parsedUrl.query.postid);
		if (!likeUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!likePostId) {
			res.end(JSON.stringify({ error: "Post not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, likeWriteLimiter, likeUser, "You are liking posts too quickly. Please wait before trying again.")) return;

		playerDatabase.togglePostLike(likePostId, likeUser.id, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				liked: data ? data.liked : false,
				likeCount: data ? data.likeCount : 0
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/togglecommentlike") {
		var commentLikeUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var commentLikeId = parsePositiveInt(parsedUrl.query.commentid);
		if (!commentLikeUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!commentLikeId) {
			res.end(JSON.stringify({ error: "Comment not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, likeWriteLimiter, commentLikeUser, "You are liking comments too quickly. Please wait before trying again.")) return;

		playerDatabase.toggleCommentLike(commentLikeId, commentLikeUser.id, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				liked: data ? data.liked : false,
				likeCount: data ? data.likeCount : 0
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getpostcomments") {
		var commentsViewer = parsedUrl.query.uKey ? sessions.getUser("uKey", parsedUrl.query.uKey) : null;
		var commentsPostId = parsePositiveInt(parsedUrl.query.postid);
		if (!commentsPostId) {
			res.end(JSON.stringify({ error: "Post not found." }));
			return;
		}

		playerDatabase.getPostComments(commentsPostId, commentsViewer ? commentsViewer.id : null, parsedUrl.query.limit, parsedUrl.query.offset, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				comments: data ? data.comments : [],
				hasMore: data ? data.hasMore : false
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/addcomment") {
		var addCommentUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var addCommentPostId = parsePositiveInt(parsedUrl.query.postid);
		var addCommentParentId = parsePositiveInt(parsedUrl.query.parentid);
		if (!addCommentUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!addCommentPostId) {
			res.end(JSON.stringify({ error: "Post not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, commentWriteLimiter, addCommentUser, "You are commenting too quickly. Please wait before trying again.")) return;

		readSmallBody(req, MAX_SMALL_BODY, function (err, body) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}

			var story = (body || "").trim();
			if (!story) {
				res.end(JSON.stringify({ error: "Comment cannot be empty." }));
				return;
			}
			if (story.length > MAX_COMMENT_LENGTH) {
				res.end(JSON.stringify({ error: "Your comment is too long. Max " + MAX_COMMENT_LENGTH + " chars. Yours is: " + story.length }));
				return;
			}

			playerDatabase.addComment(addCommentPostId, addCommentUser.id, story, addCommentParentId || null, function (err, comment) {
				res.end(JSON.stringify({ error: err, comment: comment }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/editcomment") {
		var editCommentUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var editCommentId = parsePositiveInt(parsedUrl.query.commentid);
		if (!editCommentUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!editCommentId) {
			res.end(JSON.stringify({ error: "Comment not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, commentWriteLimiter, editCommentUser, "You are editing comments too quickly. Please wait before trying again.")) return;

		readSmallBody(req, MAX_SMALL_BODY, function (err, body) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}

			var story = (body || "").trim();
			if (!story) {
				res.end(JSON.stringify({ error: "Comment cannot be empty." }));
				return;
			}
			if (story.length > MAX_COMMENT_LENGTH) {
				res.end(JSON.stringify({ error: "Your comment is too long. Max " + MAX_COMMENT_LENGTH + " chars. Yours is: " + story.length }));
				return;
			}

			playerDatabase.editComment(editCommentId, editCommentUser.id, story, function (err) {
				res.end(JSON.stringify({ error: err }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/deletecomment") {
		var deleteCommentUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var deleteCommentId = parsePositiveInt(parsedUrl.query.commentid);
		if (!deleteCommentUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!deleteCommentId) {
			res.end(JSON.stringify({ error: "Comment not found." }));
			return;
		}

		playerDatabase.deleteComment(deleteCommentId, deleteCommentUser.id, function (err) {
			res.end(JSON.stringify({ error: err }));
		});
		return;
	}

	if (parsedUrl.pathname == "/addfriend") {
		var addFriendUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var friendId = parsePositiveInt(parsedUrl.query.friendid);
		if (!addFriendUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!friendId) {
			res.end(JSON.stringify({ error: "User not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, friendWriteLimiter, addFriendUser, "Too many friend requests. Please wait before trying again.")) return;

		playerDatabase.addFriend(addFriendUser.id, friendId, function (err, result) {
			res.end(JSON.stringify({ error: err, status: result && result.status }));
		});
		return;
	}

	if (parsedUrl.pathname == "/removefriend") {
		var removeFriendUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var removeFriendId = parsePositiveInt(parsedUrl.query.friendid);
		if (!removeFriendUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!removeFriendId) {
			res.end(JSON.stringify({ error: "User not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, friendWriteLimiter, removeFriendUser, "Too many friend changes. Please wait before trying again.")) return;

		playerDatabase.removeFriend(removeFriendUser.id, removeFriendId, function (err, result) {
			res.end(JSON.stringify({ error: err, status: result && result.status }));
		});
		return;
	}

	if (parsedUrl.pathname == "/acceptfriendrequest") {
		var acceptFriendUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var acceptFriendId = parsePositiveInt(parsedUrl.query.friendid);
		if (!acceptFriendUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!acceptFriendId) {
			res.end(JSON.stringify({ error: "Friend request not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, friendWriteLimiter, acceptFriendUser, "Too many friend changes. Please wait before trying again.")) return;

		playerDatabase.acceptFriendRequest(acceptFriendUser.id, acceptFriendId, function (err, result) {
			res.end(JSON.stringify({ error: err, status: result && result.status }));
		});
		return;
	}

	if (parsedUrl.pathname == "/declinefriendrequest") {
		var declineFriendUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var declineFriendId = parsePositiveInt(parsedUrl.query.friendid);
		if (!declineFriendUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!declineFriendId) {
			res.end(JSON.stringify({ error: "Friend request not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, friendWriteLimiter, declineFriendUser, "Too many friend changes. Please wait before trying again.")) return;

		playerDatabase.declineFriendRequest(declineFriendUser.id, declineFriendId, function (err, result) {
			res.end(JSON.stringify({ error: err, status: result && result.status }));
		});
		return;
	}

	if (parsedUrl.pathname == "/cancelfriendrequest") {
		var cancelFriendUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var cancelFriendId = parsePositiveInt(parsedUrl.query.friendid);
		if (!cancelFriendUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!cancelFriendId) {
			res.end(JSON.stringify({ error: "Friend request not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, friendWriteLimiter, cancelFriendUser, "Too many friend changes. Please wait before trying again.")) return;

		playerDatabase.cancelFriendRequest(cancelFriendUser.id, cancelFriendId, function (err, result) {
			res.end(JSON.stringify({ error: err, status: result && result.status }));
		});
		return;
	}

	if (parsedUrl.pathname == "/getfriendrequests") {
		var getFriendRequestsUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!getFriendRequestsUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}

		playerDatabase.getFriendRequests(getFriendRequestsUser.id, function (err, result) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}

			res.end(JSON.stringify({
				incoming: result.incoming,
				outgoing: result.outgoing
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getnotifications") {
		var notificationsUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!notificationsUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		playerDatabase.getNotifications(notificationsUser.id, parsedUrl.query.limit, parsedUrl.query.offset, function (err, data) {
			res.end(JSON.stringify({
				error: err,
				notifications: data ? data.notifications : [],
				hasMore: data ? data.hasMore : false,
				unreadCount: data ? data.unreadCount : 0
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getnotificationcount") {
		var notificationCountUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!notificationCountUser) {
			res.end(JSON.stringify({ error: "User not logged in!", unreadCount: 0 }));
			return;
		}
		playerDatabase.getUnreadNotificationCount(notificationCountUser.id, function (err, unreadCount) {
			res.end(JSON.stringify({ error: err || null, unreadCount: unreadCount || 0 }));
		});
		return;
	}

	if (parsedUrl.pathname == "/marknotificationsread") {
		var markNotificationsUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!markNotificationsUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		var markNotificationId = parsePositiveInt(parsedUrl.query.id);
		playerDatabase.markNotificationsRead(markNotificationsUser.id, markNotificationId || null, function (err, data) {
			res.end(JSON.stringify({
				error: err || null,
				marked: data ? data.marked : 0,
				unreadCount: data ? data.unreadCount : 0
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/friendsuggestions") {
		var suggestionsUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!suggestionsUser) {
			res.end(JSON.stringify({ error: "User not logged in!", users: [] }));
			return;
		}
		playerDatabase.getFriendSuggestions(suggestionsUser.id, parsedUrl.query.limit, function (err, data) {
			res.end(JSON.stringify({ error: err || null, users: data ? data.users : [] }));
		});
		return;
	}

	if (parsedUrl.pathname == "/getprofileactivity") {
		var activityUserId = parsePositiveInt(parsedUrl.query.userid);
		var activityViewer = parsedUrl.query.uKey ? sessions.getUser("uKey", parsedUrl.query.uKey) : null;
		if (!activityUserId) {
			res.end(JSON.stringify({ error: "Profile not found." }));
			return;
		}
		playerDatabase.getProfileActivity(activityUserId, activityViewer ? activityViewer.id : null, parsedUrl.query.limit, parsedUrl.query.offset, function (err, data) {
			res.end(JSON.stringify({
				error: err || null,
				activity: data ? data.activity : [],
				hasMore: data ? data.hasMore : false
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/setprofilelinks") {
		var linksUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!linksUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		var linkValues = {
			website: typeof parsedUrl.query.website === "string" ? parsedUrl.query.website : "",
			github: typeof parsedUrl.query.github === "string" ? parsedUrl.query.github : "",
			x: typeof parsedUrl.query.x === "string" ? parsedUrl.query.x : "",
			discord: typeof parsedUrl.query.discord === "string" ? parsedUrl.query.discord : ""
		};
		playerDatabase.setProfileLinks(linksUser.id, linkValues, function (err, links) {
			res.end(JSON.stringify({ error: err || null, links: links || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/getprivacysettings") {
		var privacyGetUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!privacyGetUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		playerDatabase.getPrivacySettings(privacyGetUser.id, function (err, settings) {
			res.end(JSON.stringify({ error: err || null, settings: settings || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/setprivacysettings") {
		var privacySetUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!privacySetUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		var showOnlineParam = String(parsedUrl.query.showOnline === undefined ? "1" : parsedUrl.query.showOnline);
		playerDatabase.setPrivacySettings(privacySetUser.id, {
			allowMessages: parsedUrl.query.allowMessages,
			allowComments: parsedUrl.query.allowComments,
			showOnline: !(showOnlineParam === "0" || showOnlineParam === "false")
		}, function (err, settings) {
			res.end(JSON.stringify({ error: err || null, settings: settings || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/blockuser" || parsedUrl.pathname == "/unblockuser" || parsedUrl.pathname == "/muteuser" || parsedUrl.pathname == "/unmuteuser") {
		var controlUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var controlTarget = parsePositiveInt(parsedUrl.query.userid);
		if (!controlUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (!controlTarget) {
			res.end(JSON.stringify({ error: "User not found." }));
			return;
		}
		if (enforceAccountRateLimit(res, friendWriteLimiter, controlUser, "Too many social updates. Please wait before trying again.")) return;
		var isBlockAction = parsedUrl.pathname == "/blockuser" || parsedUrl.pathname == "/unblockuser";
		var controlEnabled = parsedUrl.pathname == "/blockuser" || parsedUrl.pathname == "/muteuser";
		if (isBlockAction) {
			playerDatabase.setBlock(controlUser.id, controlTarget, controlEnabled, function (err, data) {
				res.end(JSON.stringify({ error: err || null, blocked: !!(data && data.blocked) }));
			});
		} else {
			playerDatabase.setMute(controlUser.id, controlTarget, controlEnabled, function (err, data) {
				res.end(JSON.stringify({ error: err || null, muted: !!(data && data.muted) }));
			});
		}
		return;
	}

	if (parsedUrl.pathname == "/reportuser") {
		if (enforceRateLimit(req, res, reportLimiter, "Too many report requests.")) return;
		var userReportReporter = sessions.getUser("uKey", parsedUrl.query.uKey);
		var userReportTarget = parsePositiveInt(parsedUrl.query.userid);
		if (!userReportReporter) {
			res.end(JSON.stringify({ error: "You need to be logged in to report users." }));
			return;
		}
		if (!userReportTarget) {
			res.end(JSON.stringify({ error: "User not found." }));
			return;
		}
		var userReportReason = typeof parsedUrl.query.reason === "string" ? parsedUrl.query.reason : "";
		playerDatabase.reportUser(userReportReporter.id, userReportTarget, userReportReason, function (err) {
			res.end(JSON.stringify({ error: err || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/entercontest") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var names = toQueryArray(parsedUrl.query.names);
		var socials = toQueryArray(parsedUrl.query.socials);
		var rawMemberIds = toQueryArray(parsedUrl.query.memberUserIds);
		var rawMemberSocials = toQueryArray(parsedUrl.query.memberUserSocials);
		var ownerSocial = typeof parsedUrl.query.ownerSocial == "string" ? parsedUrl.query.ownerSocial.trim() : "";

		if (!user) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (enforceAccountRateLimit(res, contestUploadLimiter, user, "Too many contest entries. Please wait before trying again.")) return;
		if (enforceRateLimit(req, res, uploadIpLimiter, "Too many image uploads. Please wait before trying again.")) return;

		if (ownerSocial.length > 128) {
			res.end(JSON.stringify({ error: "Profile url is too long (max 128 chars)." }));
			return;
		}

		var memberRequests = [];
		var seenMemberIds = {};
		for (var m = 0; m < rawMemberIds.length; m++) {
			var memberId = parsePositiveInt(String(rawMemberIds[m]));
			if (!memberId) {
				res.end(JSON.stringify({ error: "Invalid member user id." }));
				return;
			}
			if (memberId === user.id || seenMemberIds[memberId]) continue;
			seenMemberIds[memberId] = true;

			var memberSocial = rawMemberSocials[m] !== undefined ? String(rawMemberSocials[m]).trim() : "";
			if (memberSocial.length > 128) {
				res.end(JSON.stringify({ error: "Member profile url is too long (max 128 chars)." }));
				return;
			}
			memberRequests.push({ userId: memberId, social: memberSocial });
		}

		var externalTeam = [];
		var maxExternal = Math.max(names.length, socials.length);
		for (var e = 0; e < maxExternal; e++) {
			var externalName = names[e] !== undefined ? String(names[e]).trim() : "";
			var externalSocial = socials[e] !== undefined ? String(socials[e]).trim() : "";
			if (!externalName && !externalSocial) continue;
			if (!externalName) {
				res.end(JSON.stringify({ error: "External members need a display name." }));
				return;
			}
			if (externalName.length > 32) {
				res.end(JSON.stringify({ error: "Member name is too long (max 32 chars)." }));
				return;
			}
			if (externalSocial.length > 128) {
				res.end(JSON.stringify({ error: "Member url is too long (max 128 chars)." }));
				return;
			}
			externalTeam.push({ name: externalName, social: externalSocial });
		}

		var lookupIds = [user.id];
		for (var m = 0; m < memberRequests.length; m++) lookupIds.push(memberRequests[m].userId);

		readRawBody(req, 15 * MB, function (bodyErr, bodyBuffer) {
			if (bodyErr) {
				res.end(JSON.stringify({ error: "Image is too large or invalid." }));
				return;
			}
			var body = bodyBuffer ? bodyBuffer.toString("utf8") : "";
			if (!body || body.length > 15 * MB) {
				res.end(JSON.stringify({ error: "Image is too large!" }));
				return;
			}
			var imageMatch = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(body);
			if (!imageMatch || !imageMatch[1].length) {
				res.end(JSON.stringify({ error: "Only PNG images are supported." }));
				return;
			}
			var imageBuffer = Buffer.from(imageMatch[1], "base64");
			if (!imageBuffer.length || !validatePngBuffer(imageBuffer, 4096)) {
				res.end(JSON.stringify({ error: "Invalid or too large PNG image." }));
				return;
			}

			contestManager.canEnter(function (entryErr) {
				if (entryErr) {
					res.end(JSON.stringify({ error: entryErr }));
					return;
				}

				playerDatabase.getContestUsers(lookupIds, function (userErr, userRows) {
					if (userErr) {
						console.log("ENTERCONTEST USER LOOKUP ERROR", userErr);
						res.end(JSON.stringify({ error: "Could not verify team members." }));
						return;
					}

					var usersById = {};
					userRows = userRows || [];
					for (var u = 0; u < userRows.length; u++) usersById[userRows[u].id] = userRows[u];

					if (!usersById[user.id]) {
						res.end(JSON.stringify({ error: "User not found!" }));
						return;
					}

					var team = [{
						userId: user.id,
						name: usersById[user.id].last_username || ("User " + user.id),
						social: ownerSocial || contestProfileUrl(user.id)
					}];

					for (var r = 0; r < memberRequests.length; r++) {
						var foundMember = usersById[memberRequests[r].userId];
						if (!foundMember) {
							res.end(JSON.stringify({ error: "One or more selected members could not be found." }));
							return;
						}
						team.push({
							userId: foundMember.id,
							name: foundMember.last_username || ("User " + foundMember.id),
							social: memberRequests[r].social || contestProfileUrl(foundMember.id)
						});
					}

					for (var x = 0; x < externalTeam.length; x++) {
						team.push({
							userId: null,
							name: externalTeam[x].name,
							social: externalTeam[x].social
						});
					}

					var postId = randomString(48);
					fs.writeFile("images/" + postId + ".png", imageBuffer, function (err) {
						if (err) {
							res.end(JSON.stringify({ error: "Could not save image." }));
							console.log(err);
							return;
						}

						playerDatabase.enterContest(user.id, postId, team, function (err) {
							if (err) {
								fs.unlink("images/" + postId + ".png", function () {});
							}
							res.end(JSON.stringify({
								error: err
							}));
						});
					});
				});
			});
		});

		return;
	}

	if (parsedUrl.pathname == "/sharepicture") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var story = parsedUrl.query.story;
		var type = parsedUrl.query.type;
		if (typeof story !== "string") story = "";

		if (!user) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (enforceAccountRateLimit(res, uploadAccountLimiter, user, "Too many image uploads. Please wait before trying again.")) return;
		if (enforceRateLimit(req, res, uploadIpLimiter, "Too many image uploads. Please wait before trying again.")) return;

		if (story.length > MAX_STORY_LENGTH) {
			res.end(JSON.stringify({ error: "Your story is too long. Max " + MAX_STORY_LENGTH + " chars. Yours is: " + story.length }));
			return;
		}

		readRawBody(req, 10 * MB, function (bodyErr, bodyBuffer) {
			if (bodyErr) {
				res.end(JSON.stringify({ error: "Image is too large or invalid." }));
				return;
			}
			var body = bodyBuffer ? bodyBuffer.toString("utf8") : "";
			if (!body || body.length > 10 * MB) {
				res.end(JSON.stringify({ error: "Image is too large!" }));
				return;
			}

			var imageMatch = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(body);
			if (!imageMatch || !imageMatch[1].length) {
				res.end(JSON.stringify({ error: "Only PNG images are supported." }));
				return;
			}
			var imageBuffer = Buffer.from(imageMatch[1], "base64");
			if (!imageBuffer.length || !validatePngBuffer(imageBuffer, 4096)) {
				res.end(JSON.stringify({ error: "Invalid or too large PNG image." }));
				return;
			}

			var id = randomString(48);
			fs.writeFile("images/" + id + ".png", imageBuffer, function (err) {
				if (err) {
					res.end(JSON.stringify({ error: "Could not save image." }));
					console.log(err);
					return;
				}

				playerDatabase.sharePicture(user.id, id, story, type, function (err, postId) {
					if (err) {
						fs.unlink("images/" + id + ".png", function () {});
					}
					res.end(JSON.stringify({ error: err, id: id }));
					if (!err && postId && type !== "header" && type !== "profile") {
						announceDiscordArtwork(postId);
					}
				});
			});
		});

		return;
	}

	if (parsedUrl.pathname == "/getcustomemotes") {
		playerDatabase.getPublicCustomEmotes(function (err, rows) {
			if (err) {
				console.log("GET CUSTOM EMOTES DB ERROR", err);
				res.end(JSON.stringify({ error: "Could not load custom emotes." }));
				return;
			}

			res.end(JSON.stringify({
				error: null,
				emotes: rows.map(function (row) {
					return {
						name: row.name,
						imageId: row.image_id,
						mediaType: row.media_type,
						width: row.width,
						height: row.height,
						ownerName: row.ownerName || ("User " + row.userid)
					};
				})
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getmyemote") {
		var myEmoteUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!myEmoteUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}

		playerDatabase.getCustomEmoteByUser(myEmoteUser.id, function (err, row) {
			if (err) {
				console.log("GET MY EMOTE DB ERROR", err, myEmoteUser.id);
				res.end(JSON.stringify({ error: "Could not load custom emote." }));
				return;
			}

			res.end(JSON.stringify({ error: null, emote: formatCustomEmote(row, true) }));
		});
		return;
	}

	if (parsedUrl.pathname == "/saveemote") {
		var saveEmoteUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		var emoteName = typeof parsedUrl.query.name === "string" ? parsedUrl.query.name.trim() : "";
		if (!saveEmoteUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		if (enforceAccountRateLimit(res, emoteUploadLimiter, saveEmoteUser, "Too many emote uploads. Please wait before trying again.")) return;

		var emoteNameError = emoteValidation.validateEmoteName(emoteName);
		if (emoteNameError) {
			res.end(JSON.stringify({ error: emoteNameError }));
			return;
		}

		playerDatabase.isPremiumUser(saveEmoteUser.id, function (err, premium) {
			if (err) {
				console.log("SAVE EMOTE PREMIUM CHECK ERROR", err, saveEmoteUser.id);
				res.end(JSON.stringify({ error: "Could not verify Premium status." }));
				return;
			}
			if (!premium) {
				res.end(JSON.stringify({ error: "Custom emotes are a Premium feature." }));
				return;
			}
			if (enforceRateLimit(req, res, uploadIpLimiter, "Too many image uploads. Please wait before trying again.")) return;

			readSmallBody(req, MAX_EMOTE_BODY, function (err, body) {
				if (err) {
					res.end(JSON.stringify({ error: err }));
					return;
				}

				var match = /^data:image\/(png|gif);base64,([A-Za-z0-9+/=]+)$/.exec(body || "");
				if (!match) {
					res.end(JSON.stringify({ error: "Only PNG and GIF images are supported." }));
					return;
				}

				var imageBuffer;
				try {
					imageBuffer = Buffer.from(match[2], "base64");
				} catch (e) {
					res.end(JSON.stringify({ error: "Invalid image data." }));
					return;
				}

				var metadata;
				try {
					metadata = emoteValidation.validateEmoteImage(imageBuffer);
				} catch (validationError) {
					res.end(JSON.stringify({ error: validationError.message || "Invalid image." }));
					return;
				}

				var imageId = randomString(48);
				var filename = "images/" + imageId + "." + metadata.extension;
				fs.writeFile(filename, imageBuffer, function (err) {
					if (err) {
						console.log("SAVE EMOTE IMAGE WRITE ERROR", err);
						res.end(JSON.stringify({ error: "Could not save image." }));
						return;
					}

					playerDatabase.saveCustomEmote(saveEmoteUser.id, {
						name: emoteName,
						imageId: imageId,
						mediaType: metadata.mediaType,
						fileSize: imageBuffer.length,
						width: metadata.width,
						height: metadata.height,
						frameCount: metadata.frameCount,
						loopCount: metadata.loopCount,
						durationMs: metadata.durationMs
					}, function (err, result) {
						if (err) {
							fs.unlink(filename, function () {});
							res.end(JSON.stringify({ error: err }));
							return;
						}

						if (result.oldImageId && result.oldImageId !== imageId) {
							var oldExt = result.oldMediaType === "image/gif" ? "gif" : "png";
							fs.unlink("images/" + result.oldImageId + "." + oldExt, function () {});
						}

						if (discordAdmin && result.emote) {
							discordAdmin.notifyEmote({
								ownerId: saveEmoteUser.id,
								ownerName: result.emote.ownerName,
								name: result.emote.name,
								width: result.emote.width,
								height: result.emote.height
							});
						}

						res.end(JSON.stringify({ error: null, emote: formatCustomEmote(result.emote, true) }));
					});
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/adminlistemotes") {
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			playerDatabase.listAllCustomEmotes(function (err, rows) {
				if (err) {
					console.log("ADMIN LIST EMOTES DB ERROR", err);
					res.end(JSON.stringify({ error: "Could not load custom emotes." }));
					return;
				}

				res.end(JSON.stringify({
					error: null,
					emotes: rows.map(function (row) { return formatCustomEmote(row, true); })
				}));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/adminreviewemote") {
		requireAdminUser(parsedUrl.query.uKey, res, function (adminUser) {
			var ownerId = parsePositiveInt(parsedUrl.query.ownerid);
			var action = parsedUrl.query.action;
			if (!ownerId) {
				res.end(JSON.stringify({ error: "Custom emote not found." }));
				return;
			}

			if (action === "approve" || action === "reject") {
				var reason = typeof parsedUrl.query.reason === "string" ? parsedUrl.query.reason.trim() : "";
				if (reason.length > 255) reason = reason.slice(0, 255);
				if (action === "approve") reason = "";
				playerDatabase.setCustomEmoteStatus(ownerId, action === "approve" ? "approved" : "rejected", reason, adminUser.id, function (err) {
					res.end(JSON.stringify({ error: err || null }));
				});
				return;
			}

			if (action === "rename") {
				var newName = typeof parsedUrl.query.name === "string" ? parsedUrl.query.name.trim() : "";
				var nameError = emoteValidation.validateEmoteName(newName);
				if (nameError) {
					res.end(JSON.stringify({ error: nameError }));
					return;
				}

				playerDatabase.renameCustomEmote(ownerId, newName, adminUser.id, function (err) {
					res.end(JSON.stringify({ error: err || null }));
				});
				return;
			}

			res.end(JSON.stringify({ error: "Unknown custom emote action." }));
		});
		return;
	}

	if (parsedUrl.pathname == "/profile") {
		var userId = parsedUrl.query.user;

		playerDatabase.getProfile(userId, function (err, data) {
			res.end(JSON.stringify({
				err: err,
				data: data
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/forgot") {
		if (enforceRateLimit(req, res, forgotLimiter, "You are doing this too quickly.")) return;
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		readJsonBody(req, res, MAX_SMALL_BODY, function (payload) {
			var email = payload.email;
			if (typeof email !== "string" || !email.trim()) {
				res.end(JSON.stringify({ err: "No email provided" }));
				return;
			}
			email = email.trim();
			if (email.length > 255) {
				res.end(JSON.stringify({ err: "Invalid email address" }));
				return;
			}

			var code = randomString(32);
			console.log("Forgot pass request from", getClientIp(req));

			playerDatabase.forgot(email, getClientIp(req), code, function (err, created) {
				if (!err && created) {
					var forgotLink = config.mail.forgotlink + '/reset?code=' + code;
					sendMail({
						subject: "Password reset for anondraw.com",
						recipient: email,
						body: emailTemplate.replace("$forgotlink", forgotLink)
					}, function (mailErr) {
						if (mailErr) console.log("Forgot send mail error:", mailErr);
					});
				}

				res.end(JSON.stringify({
					err: err
				}));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/reset") {
		if (enforceRateLimit(req, res, resetLimiter, "Too many reset attempts. Please wait before trying again.")) return;
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		readJsonBody(req, res, MAX_SMALL_BODY, function (payload) {
			var code = payload.code;
			var pass = payload.pass;
			var rememberMe = wantsRememberMe(payload);
			var clientMeta = getSessionClientMeta(req);

			if (typeof code !== "string" || !code || code.length > 128 ||
				typeof pass !== "string" || !pass || pass.length > 512) {
				res.end(JSON.stringify({ err: "Invalid reset request." }));
				return;
			}

			console.log("Resetting password from", getClientIp(req));

			playerDatabase.reset(code, pass, function (err, id, email) {
				if (err) {
					res.end(JSON.stringify({ err: err }));
					return;
				}

				checkSessionBans(id, req, function (banError) {
					if (banError) {
						sessions.logoutUser(id, function () {
							res.end(JSON.stringify({ err: banError }));
						});
						return;
					}
					sessions.logoutUser(id, function (logoutErr) {
						if (logoutErr) {
							res.statusCode = 503;
							res.setHeader("Retry-After", "2");
							res.end(JSON.stringify({ err: "Could not revoke previous sessions. Please try again." }));
							return;
						}
						sessions.addSession(id, email, {
							rememberMe: rememberMe,
							userAgent: clientMeta.userAgent,
							ip: clientMeta.ip
						}, function (sessionErr, uKey, sessionMeta) {
							if (sessionErr || !uKey) {
								res.end(JSON.stringify({ err: "Could not create session." }));
								return;
							}
							playerDatabase.setOnline(id);
							var response = {
								uKey: uKey,
								id: id,
								email: email
							};
							var rememberFields = sessionAuthResponseFields(sessionMeta);
							for (var field in rememberFields) response[field] = rememberFields[field];
							res.end(JSON.stringify(response));
						});
					});
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/login") {
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		if (enforceRateLimit(req, res, loginLimiter, "Too many login attempts. Please wait before trying again.")) return;
		readJsonBody(req, res, MAX_SMALL_BODY, function (payload) {
			var email = payload.email;
			var pass = payload.pass;
			var rememberMe = wantsRememberMe(payload);
			var clientMeta = getSessionClientMeta(req);

			if (typeof email !== "string" || typeof pass !== "string" ||
				!email || !pass || email.length > 255 || pass.length > 512) {
				res.end(JSON.stringify({ error: "No user or password provided" }));
				return;
			}

			checkIpBan(req, function (ipBanError) {
				if (ipBanError) {
					res.end(JSON.stringify({ error: ipBanError }));
					return;
				}
				sessions.tooManySessions(email, function (limitErr, tooMany) {
					if (tooMany) {
						res.end(JSON.stringify({ error: "You have too many open sessions. Try logging out or waiting!" }));
						return;
					}

					playerDatabase.login(email, pass, function (err, id) {
						if (err) {
							res.end(JSON.stringify({ error: err }));
							return;
						}

						sessions.addSession(id, email, {
							rememberMe: rememberMe,
							userAgent: clientMeta.userAgent,
							ip: clientMeta.ip
						}, function (sessionErr, uKey, sessionMeta) {
							if (sessionErr || !uKey) {
								res.end(JSON.stringify({ error: "Could not create session." }));
								return;
							}
							playerDatabase.setOnline(id);
							playerDatabase.getUserRole(id, function (roleErr, role) {
								var response = {
									success: "Logged in",
									uKey: uKey,
									id: id,
									role: role || "user"
								};
								var rememberFields = sessionAuthResponseFields(sessionMeta);
								for (var field in rememberFields) response[field] = rememberFields[field];
								res.end(JSON.stringify(response));
							});
						});
					});
				});
			});
		});

		return;
	}

	if (parsedUrl.pathname == "/remember") {
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		if (enforceRateLimit(req, res, rememberLimiter, "Too many session restore attempts. Please wait before trying again.")) return;
		res.setHeader("Cache-Control", "no-store");
		readJsonBody(req, res, MAX_SMALL_BODY, function (payload) {
			var rememberToken = payload.rememberToken;
			if (typeof rememberToken !== "string" || !rememberToken || rememberToken.length > 256) {
				res.end(JSON.stringify({ error: "Remember me token is invalid or expired." }));
				return;
			}
			var clientMeta = getSessionClientMeta(req);
			sessions.remember(rememberToken, {
				userAgent: clientMeta.userAgent,
				ip: clientMeta.ip
			}, function (err, user, sessionMeta) {
				if (err) {
					console.log("[REMEMBER] restore failed");
					res.end(JSON.stringify({ error: "Could not restore session." }));
					return;
				}
				if (!user) {
					res.end(JSON.stringify({ error: "Remember me token is invalid or expired." }));
					return;
				}
				checkSessionBans(user.id, req, function (banError) {
					if (banError) {
						sessions.logoutUser(user.id, function () {
							res.end(JSON.stringify({ error: banError }));
						});
						return;
					}
					playerDatabase.setOnline(user.id);
					playerDatabase.getUserRole(user.id, function (roleErr, role) {
						var response = {
							success: "Logged in",
							uKey: user.uKey,
							id: user.id,
							role: roleErr ? "user" : (role || "user")
						};
						var rememberFields = sessionAuthResponseFields(sessionMeta);
						for (var field in rememberFields) response[field] = rememberFields[field];
						res.end(JSON.stringify(response));
					});
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/register") {
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		if (enforceRateLimit(req, res, registerLimiter, "Too many registration attempts. Please wait before trying again.")) return;
		readJsonBody(req, res, MAX_SMALL_BODY, function (payload) {
			var email = payload.email;
			var pass = payload.pass;
			var referral = parseInt(payload.referral, 10);
			var rememberMe = wantsRememberMe(payload);
			var clientMeta = getSessionClientMeta(req);

			if (typeof email !== "string" || typeof pass !== "string" ||
				!email || !pass || email.length > 255 || pass.length > 512) {
				res.end(JSON.stringify({ error: "No user or password provided" }));
				return;
			}

			if (!isFinite(referral) || referral <= 0 || referral > 4294967295) referral = 0;

			playerDatabase.isIpBanned(getClientIp(req), function (err, banned, info) {
				if (err) {
					res.end(JSON.stringify({ error: "Couldn't check if your ip was banned." }));
					console.error(err);
					return;
				}

				if (banned) {
					var appealMessage = info.appealToken
						? " Appeal this ban at https://www.anondraw.com/appeal?token=" + encodeURIComponent(info.appealToken)
						: "";
					res.end(JSON.stringify({ error: "Your ip has been banned till " + new Date(info.enddate) + ". Reason: " + info.reason + "." + appealMessage }));
					return;
				}

				playerDatabase.register(email, pass, referral, function (err, id) {
					if (err) {
						res.end(JSON.stringify({ error: err }));
						return;
					}

					sessions.addSession(id, email, {
						rememberMe: rememberMe,
						userAgent: clientMeta.userAgent,
						ip: clientMeta.ip
					}, function (sessionErr, uKey, sessionMeta) {
						if (sessionErr || !uKey) {
							res.end(JSON.stringify({ error: "Could not create session." }));
							return;
						}
						playerDatabase.setOnline(id);
						playerDatabase.getUserRole(id, function (roleErr, role) {
							var response = {
								success: "Logged in",
								uKey: uKey,
								id: id,
								role: role || "user"
							};
							var rememberFields = sessionAuthResponseFields(sessionMeta);
							for (var field in rememberFields) response[field] = rememberFields[field];
							res.end(JSON.stringify(response));
						});
					});
				});
			});
		});

		return;
	}

	if (parsedUrl.pathname == "/getmemberlevel") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}

		playerDatabase.getCapacityEntitlements(user.id, function (err, entitlements) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}
			playerDatabase.getUserRole(user.id, function (roleErr, role) {
				if (roleErr) {
					res.end(JSON.stringify({ error: roleErr }));
					return;
				}
				playerDatabase.getName(user.id, function (nameErr, lastUsername) {
					res.end(JSON.stringify({
						memberlevel: entitlements.memberlevel,
						premium: entitlements.premium,
						capacityBypass: entitlements.capacityBypass,
						userid: user.id,
						role: role || "user",
						last_username: nameErr ? null : (lastUsername || null)
					}));
				});
			});
		});

		return;
	}

	if (parsedUrl.pathname == "/setpermission") {
		var roomid = parsePositiveInt(parsedUrl.query.roomid);
		var targetUserId = parsePositiveInt(parsedUrl.query.userid);
		var level = parseInt(parsedUrl.query.level, 10);
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({
				err: "You are not logged in!"
			}));
			return;
		}

		if (!roomid) {
			res.end(JSON.stringify({
				err: "Invalid room owner."
			}));
			return;
		}

		if (!targetUserId || targetUserId === user.id || targetUserId === roomid) {
			res.end(JSON.stringify({
				err: "Invalid target user."
			}));
			return;
		}

		if (isNaN(level) || level < 0 || level > 7) {
			res.end(JSON.stringify({
				err: "Invalid permission level."
			}));
			return;
		}

		function applyPermission () {
			playerDatabase.setPermission(roomid, targetUserId, level, function (err) {
				if (err) {
					res.end(JSON.stringify({ err: err }));
					return;
				}

				res.end(JSON.stringify({ success: "Permission set!" }));
			});
		}

		if (roomid === user.id) {
			applyPermission();
			return;
		}

		playerDatabase.getPermission(roomid, user.id, function (permErr, permittedLevel) {
			if (permErr) {
				res.end(JSON.stringify({ err: permErr }));
				return;
			}

			var parsedLevel = parseInt(permittedLevel, 10) || 0;
			if (!(parsedLevel & 4)) {
				res.end(JSON.stringify({
					err: "You don't have permission to change permissions in this room."
				}));
				return;
			}

			applyPermission();
		});
		return;
	}

	if (parsedUrl.pathname == "/getpermission") {
		var uKey = parsedUrl.query.uKey;
		var roomid = parsedUrl.query.roomid;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({ err: "User not logged in!" }));
			return;
		}

		playerDatabase.getPermission(roomid, user.id, function (err, level) {
			res.end(JSON.stringify({
				err: err,
				level: level
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getpermissionlist") {
		var roomid = parsedUrl.query.roomid;

		playerDatabase.getPermissionList(roomid, function (err, list) {
			res.end(JSON.stringify({
				err: err,
				list: list
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getname") {
		var userId = parsedUrl.query.userId;

		playerDatabase.getName(userId, function (err, name) {
			res.end(JSON.stringify({
				err: err,
				name: name
			}));
		});

		return;
	}

	if (parsedUrl.pathname == "/searchusers") {
		if (enforceRateLimit(req, res, userSearchLimiter, "Too many user search requests. Please wait before trying again.")) return;

		var rawSearchQuery = typeof parsedUrl.query.query == "string" ? parsedUrl.query.query.trim() : "";
		var searchLimit = parseInt(parsedUrl.query.limit, 10);
		if (!isFinite(searchLimit) || searchLimit < 1) searchLimit = 10;
		if (searchLimit > 50) searchLimit = 50;
		var searchOffset = parseInt(parsedUrl.query.offset, 10);
		if (!isFinite(searchOffset) || searchOffset < 0) searchOffset = 0;
		if (searchOffset > 1000) searchOffset = 1000;

		var searchIdMatch = /^#?([0-9]{1,10})$/.exec(rawSearchQuery);
		if (searchIdMatch) {
			var searchUserId = parsePositiveInt(searchIdMatch[1]);
			if (!searchUserId) {
				res.end(JSON.stringify({ error: null, users: [], hasMore: false }));
				return;
			}
			playerDatabase.getUserSearchResult(searchUserId, function (err, user) {
				res.end(JSON.stringify({
					error: err ? "Could not search users." : null,
					users: user ? [user] : [],
					hasMore: false
				}));
			});
			return;
		}

		var searchQuery = rawSearchQuery;
		if (searchQuery.length < 2) {
			searchQuery = "";
		} else if (searchQuery.length > 64) {
			searchQuery = searchQuery.slice(0, 64);
		}

		playerDatabase.searchUsersPage(searchQuery, searchLimit, searchOffset, function (err, page) {
			page = page || { users: [], hasMore: false };
			res.end(JSON.stringify({
				error: err ? "Could not search users." : null,
				users: page.users || [],
				hasMore: !!page.hasMore
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/teammatesuggestions") {
		if (enforceRateLimit(req, res, userSearchLimiter, "Too many user search requests. Please wait before trying again.")) return;
		var suggestionUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!suggestionUser) {
			res.end(JSON.stringify({ error: "You are not logged in!" }));
			return;
		}
		var suggestionLimit = parseInt(parsedUrl.query.limit, 10);
		if (!isFinite(suggestionLimit) || suggestionLimit < 1) suggestionLimit = 8;
		if (suggestionLimit > 12) suggestionLimit = 12;

		playerDatabase.getTeammateSuggestions(suggestionUser.id, suggestionLimit, function (err, data) {
			if (err) {
				console.log("[TEAMMATE SUGGESTIONS][ERROR]", err);
				res.end(JSON.stringify({ error: "Could not load teammate suggestions." }));
				return;
			}
			data = data || {};
			res.end(JSON.stringify({
				error: null,
				friends: data.friends || [],
				previousTeammates: data.previousTeammates || [],
				recentlyActive: data.recentlyActive || []
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/savechatmessage") {
		if (!safeEqual(parsedUrl.query.kickbancode, kickbancode)) {
			res.end(JSON.stringify({ error: "Unauthorized room chat request." }));
			return;
		}

		var chatRoom = parsedUrl.query.room;
		var chatType = parsedUrl.query.type;
		var chatUser = parsedUrl.query.user;
		var chatMessage = parsedUrl.query.message;
		var chatUserId = null;
		var chatSocketId = null;
		var chatTimestamp = parseInt(parsedUrl.query.timestamp, 10);

		if (!RoomValidation.isValidRoomName(chatRoom)) {
			res.end(JSON.stringify({ error: "Invalid room name." }));
			return;
		}
		if (chatType !== "chat" && chatType !== "emote") {
			res.end(JSON.stringify({ error: "Invalid room chat type." }));
			return;
		}
		if (typeof chatUser !== "string" || !chatUser || chatUser.length > 255) {
			res.end(JSON.stringify({ error: "Invalid room chat user." }));
			return;
		}
		if (typeof chatMessage !== "string" || !chatMessage || chatMessage.length > MAX_ROOM_CHAT_MESSAGE_LENGTH) {
			res.end(JSON.stringify({ error: "Invalid room chat message." }));
			return;
		}
		if (parsedUrl.query.userid !== undefined && parsedUrl.query.userid !== "") {
			chatUserId = parsePositiveInt(String(parsedUrl.query.userid));
			if (!chatUserId) {
				res.end(JSON.stringify({ error: "Invalid room chat user id." }));
				return;
			}
		}
		if (parsedUrl.query.id !== undefined && parsedUrl.query.id !== "") {
			if (typeof parsedUrl.query.id !== "string" || parsedUrl.query.id.length > 64) {
				res.end(JSON.stringify({ error: "Invalid room chat socket id." }));
				return;
			}
			chatSocketId = parsedUrl.query.id;
		}
		if (!isFinite(chatTimestamp) || chatTimestamp <= 0) chatTimestamp = Date.now();

		playerDatabase.saveRoomChatMessage({
			room: chatRoom,
			type: chatType,
			user: chatUser,
			message: chatMessage,
			userid: chatUserId,
			id: chatSocketId,
			timestamp: chatTimestamp
		}, function (err) {
			res.end(JSON.stringify({ error: err || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/getroomchathistory") {
		if (!safeEqual(parsedUrl.query.kickbancode, kickbancode)) {
			res.end(JSON.stringify({ error: "Unauthorized room chat request." }));
			return;
		}

		var historyRoom = parsedUrl.query.room;
		if (!RoomValidation.isValidRoomName(historyRoom)) {
			res.end(JSON.stringify({ error: "Invalid room name." }));
			return;
		}

		var historyLimit = parseInt(parsedUrl.query.limit, 10);
		if (!isFinite(historyLimit) || historyLimit < 1) historyLimit = 100;
		if (historyLimit > 100) historyLimit = 100;
		var historyBefore = parseInt(parsedUrl.query.before, 10);
		if (!isFinite(historyBefore) || historyBefore < 1) historyBefore = 0;

		playerDatabase.getRoomChatHistory(historyRoom, historyLimit, historyBefore, function (err, data) {
			res.end(JSON.stringify({
				error: err || null,
				messages: (data && data.messages) || [],
				hasMore: !!(data && data.hasMore)
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/sendmessage") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var to = parsedUrl.query.to;
		var message = parsedUrl.query.message;

		if (!user) {
			res.end('{"error": "You are not logged in!"}');
			return;
		}

		if (typeof message !== "string" || !message.trim()) {
			res.end('{"error": "You need to put something in the message"}');
			return;
		}

		if (message.length > 4096) {
			res.end('{"error": "Messages should not be longer than 1024 characters"}');
			return;
		}

		message = message.trim();

		var toId = parsePositiveInt(typeof to === "string" ? to : "");
		if (!toId) {
			res.end(JSON.stringify({ error: "You need to specify who you want to send a message to" }));
			return;
		}
		to = toId;

		if (message.length > 1024) {
			res.end('{"error": "Messages should not be longer than 1024 characters"}');
			return;
		}

		var messageSignature = message.toLowerCase().replace(/\s+/g, " ");
		var spam = messageSpamGuard.check([
			{ type: "account", id: user.id }
		], messageSignature, Date.now());

		if (!spam.allowed) {
			var waitSeconds = Math.max(1, Math.ceil(spam.retryAfterMs / 1000));
			res.end(JSON.stringify({
				error: "You are sending messages too fast. Please wait " + waitSeconds + " second" + (waitSeconds === 1 ? "" : "s") + " and try again."
			}));
			return;
		}

		playerDatabase.canMessage(user.id, to, function (canMessageErr) {
			if (canMessageErr) {
				res.end(JSON.stringify({ error: canMessageErr }));
				return;
			}
			messageDatabase.addMessage(user.id, to, message, function (err, id) {
				if (err) {
					res.end(JSON.stringify({
						err: err,
						id: id
					}));
					return;
				}
				if (messageRelay) messageRelay.wake();
				if (typeof playerDatabase.createNotification === "function") {
					playerDatabase.createNotification({
						userid: to,
						actorid: user.id,
						type: "message",
						preview: message
					}, function () {
						res.end(JSON.stringify({
							err: null,
							id: id
						}));
					});
					return;
				}
				res.end(JSON.stringify({
					err: null,
					id: id
				}));
			});
		});
		return;
	}

	/*
		Returns the list of conversations for a given user
	*/
	if (parsedUrl.pathname == "/getmessagelist") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end('{"error": "You are not logged in!"}');
			return;
		}

		messageDatabase.getMessageList(user.id, function (err, list) {
			if (err) {
				res.end(JSON.stringify({ err: err, list: list }));
				return;
			}
			list = list || [];
			if (!list.length) {
				res.end(JSON.stringify({ err: null, list: list }));
				return;
			}
			messagePresence.getOnlineUserIds(Date.now() - MESSAGE_PRESENCE_TTL_MS, function (presenceErr, onlineIds) {
				if (presenceErr) {
					console.log("[MESSAGE PRESENCE] lookup failed", presenceErr && presenceErr.code ? presenceErr.code : "error");
					onlineIds = [];
				}
				var online = Object.create(null);
				for (var k = 0; k < onlineIds.length; k++) online[onlineIds[k]] = true;
				for (var l = 0; l < list.length; l++) {
					list[l].online = !!online[Number(list[l].partner)];
				}
				res.end(JSON.stringify({ err: null, list: list }));
			});
		});
		return;
	}

	/*
		Returns the MESSAGES_PER_REQUEST messages before the given message
		if no message is given, gives the last MESSAGES_PER_REQUEST messages
	*/
	if (parsedUrl.pathname == "/getmessages") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var before = parsePositiveInt(typeof parsedUrl.query.before === "string" ? parsedUrl.query.before : "");
		var partner = parsePositiveInt(typeof parsedUrl.query.partner === "string" ? parsedUrl.query.partner : "");

		if (!user) {
			res.end('{"error": "You are not logged in!"}');
			return;
		}
		if (!partner) {
			res.end(JSON.stringify({ error: "Invalid conversation partner." }));
			return;
		}

		messageDatabase.getMessages(user.id, partner, before, function (err, data) {
			function respond () {
				res.end(JSON.stringify({
					err: err,
					messages: (data && data.messages) || [],
					hasMore: !!(data && data.hasMore)
				}));
			}
			if (!err && typeof playerDatabase.markMessageNotificationsRead === "function") {
				playerDatabase.markMessageNotificationsRead(user.id, partner, respond);
				return;
			}
			respond();
		});
		return;
	}

	if (parsedUrl.pathname == "/markallmessagesread") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end('{"error": "You are not logged in!"}');
			return;
		}

		messageDatabase.markAllMessagesRead(user.id, function (err, marked) {
			function respond () {
				res.end(JSON.stringify({
					err: err,
					marked: marked || 0
				}));
			}
			if (!err && typeof playerDatabase.markMessageNotificationsRead === "function") {
				playerDatabase.markMessageNotificationsRead(user.id, respond);
				return;
			}
			respond();
		});
		return;
	}

	if (parsedUrl.pathname == "/setname") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var name = parsedUrl.query.name;

		if (!user) {
			res.end(JSON.stringify({ error: "You are not logged in!" }));
			return;
		}

		if (typeof name !== "string") {
			res.end(JSON.stringify({ error: "Invalid name." }));
			return;
		}

		name = name.replace(/[^\x20-\x7E]/g, "").trim();
		if (!name) {
			res.end(JSON.stringify({ error: "Name cannot be empty." }));
			return;
		}
		if (name.length > 32) name = name.slice(0, 32);
		if (name.toLowerCase() === "server") {
			res.end(JSON.stringify({ error: "Don't steal my name!" }));
			return;
		}

		playerDatabase.setName(user.id, name, function (err) {
			if (err) {
				res.end(JSON.stringify({ error: "Could not update name, a database error occured." }));
				return;
			}
			res.end(JSON.stringify({ success: "done" }));
		});
		return;
	}

	if (parsedUrl.pathname == "/reputationlist") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end('{"error": "You are not logged in!"}');
			return;
		}

		playerDatabase.reputationList(user.id, function (err, list) {
			if (err) {
				res.end('{"error": "' + err + '"}');
				console.log("[GETREPUTATIONLIST][ERROR]", err);
				return;
			}

			res.end('{"reputationlist": ' + JSON.stringify(list) + '}');
		});
		return;
	}

	if (parsedUrl.pathname == "/friendlist") {
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end('{"error": "You are not logged in!"}');
			return;
		}

		playerDatabase.friendList(user.id, function (err, list) {
			if (err) {
				res.end('{"error": "' + err + '"}');
				console.log("[FRIENDLIST][ERROR]", err);
				return;
			}

			res.end('{"friendlist": ' + JSON.stringify(list) + '}');
		});
		return;
	}


	if (parsedUrl.pathname == "/checklogin") {
		if (enforceRateLimit(req, res, sessionLookupLimiter, "Too many session checks. Please wait before trying again.")) return;
		var uKey = parsedUrl.query.uKey;

		if (!uKey) {
			res.end('{"error": "No uKey provided"}');
			return;
		}

		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end('{"error": "Not logged in."}');
			return;
		}

		playerDatabase.setOnline(user.id);
		playerDatabase.getUserRole(user.id, function (roleErr, role) {
			if (roleErr) {
				res.end(JSON.stringify({ error: roleErr }));
				return;
			}
			res.end(JSON.stringify({
				success: "Logged in",
				id: user.id,
				role: role || "user"
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getreputation") {
		var userId = parsedUrl.query.userid;

		if (!userId) {
			var uKey = parsedUrl.query.uKey;
			if (!uKey) {
				res.end('{"error": "No userid or ukey provided"}');
				return;
			}

			var user = sessions.getUser("uKey", uKey);
			if (!user) {
				res.end('{"error": "No such session"}');
				return;
			}
			userId = user.id;
		}

		playerDatabase.getReputation(userId, function (err, rep) {
			if (err) {
				res.end('{"error": "' + err + '"}');
				return;
			}

			res.end('{"rep": ' + rep + '}');
			return;
		});
		return;
	}

	if (parsedUrl.pathname == "/givereputation") {
		var uKey = parsedUrl.query.uKey;
		var userid = parsedUrl.query.userid;
		var uKeyTo = parsedUrl.query.uKeyTo;
		var amount = parseInt(parsedUrl.query.amount, 10);
		if (isNaN(amount)) amount = 1;

		if (!uKey || (!userid && !uKeyTo)) {
			res.end('{"error": "This command requires a uKey and (userid or uKeyTo) to be provided!"}');
			return;
		}

		var fromUser = sessions.getUser("uKey", uKey);
		if (!fromUser) {
			res.end('{"error": "You are not logged in!"}');
			return;
		}

		if (!userid) {
			var toUser = sessions.getUser("uKey", uKeyTo);
			if (!toUser) {
				res.end('{"error": "That person is not logged in!"}');
				return;
			}
			userid = toUser.id;
		}

		playerDatabase.giveReputation(fromUser.id, userid, amount, function (err, result) {
			if (err) {
				res.end(JSON.stringify({ error: err }));
				return;
			}

			res.end(JSON.stringify({
				success: "You gave reputation!",
				amount: result && result.amount
			}));
		});
		return;
	}

	// Query params: target, by, minutes, reason, kickbancode, room, targetname
	if (parsedUrl.pathname == "/kickban") {
		if (!safeEqual(parsedUrl.query.kickbancode, kickbancode)) {
			console.log("Unauthorized kickban request.", req.connection.remoteAddress);
			res.end('{"error": "Your kickbancode was wrong!"}');
			return;
		}

		requireAdminUser(parsedUrl.query.by, res, function (by) {
			var minutes = parseInt(parsedUrl.query.minutes, 10);
			if (!isFinite(minutes) || minutes <= 0 || minutes > 10 * 365 * 24 * 60) {
				res.end(JSON.stringify({ error: "Invalid ban duration." }));
				return;
			}
			var reason = typeof parsedUrl.query.reason === "string" ? parsedUrl.query.reason.slice(0, 500) : "";
			var room = typeof parsedUrl.query.room === "string" ? parsedUrl.query.room.slice(0, 255) : null;
			var targetName = typeof parsedUrl.query.targetname === "string" ? parsedUrl.query.targetname.slice(0, 64) : null;

			if (parsedUrl.query.target) {
				var target = sessions.getUser("uKey", parsedUrl.query.target);
				if (!target) {
					res.end(JSON.stringify({ error: "The account you are trying to ban is not logged in" }));
					return;
				}

				playerDatabase.banId(target.id, by.id, minutes, reason, { room: room, targetName: targetName }, function (err, record) {
					if (err) {
						res.end(JSON.stringify({ error: "Couldn't ban this person" }));
						console.log("[BANID][ERROR]", err, target.id);
						return;
					}

					sessions.logoutUser(target.id, function (logoutErr) {
						var payload = { success: "User banned", bans: record ? [record] : [] };
						if (logoutErr) {
							console.log("[BANID][LOGOUT ERROR]", logoutErr, target.id);
							payload.warning = "User banned but active sessions could not be revoked.";
						}
						res.end(JSON.stringify(payload));
					});
				});
				return;
			}

			if (typeof parsedUrl.query.ip !== "string" || !parsedUrl.query.ip) {
				res.end(JSON.stringify({ error: "No target ukey or ip provided!" }));
				return;
			}

			var targetUserId = parsePositiveInt(parsedUrl.query.targetuserid);
			playerDatabase.banIp(parsedUrl.query.ip, by.id, minutes, reason, {
				room: room,
				targetName: targetName,
				targetUserId: targetUserId || null
			}, function (err, record) {
				if (err) {
					res.end(JSON.stringify({ error: "Couldn't ban this ip" }));
					console.log("[BANIP][ERROR]", err, parsedUrl.query.ip);
					return;
				}

				if (!targetUserId) {
					res.end(JSON.stringify({ success: "Ip banned", bans: record ? [record] : [] }));
					return;
				}
				sessions.logoutUser(targetUserId, function (logoutErr) {
					var payload = { success: "Ip banned", bans: record ? [record] : [] };
					if (logoutErr) {
						console.log("[BANIP][LOGOUT ERROR]", logoutErr, targetUserId);
						payload.warning = "IP banned but target active sessions could not be revoked.";
					}
					res.end(JSON.stringify(payload));
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/setbanevidence") {
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			var banType = parsedUrl.query.bantype;
			var banId = parsePositiveInt(parsedUrl.query.banid);
			var evidence = typeof parsedUrl.query.evidence === "string" ? parsedUrl.query.evidence.trim() : "";
			if (!banId) {
				res.end(JSON.stringify({ error: "Invalid ban id." }));
				return;
			}
			if (!evidence || evidence.length > 1000 || !/^https?:\/\/\S+$/i.test(evidence)) {
				res.end(JSON.stringify({ error: "Invalid evidence URL." }));
				return;
			}
			playerDatabase.setBanEvidence(banType, banId, evidence, function (err) {
				res.end(JSON.stringify({ error: err || null }));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/appealinfo") {
		if (enforceRateLimit(req, res, appealLimiter, "Too many appeal requests.")) return;
		playerDatabase.getBanByToken(parsedUrl.query.token, function (err, ban) {
			res.end(JSON.stringify({ error: err || null, ban: ban || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/appealban") {
		if (enforceRateLimit(req, res, appealLimiter, "Too many appeal requests.")) return;
		var appealMessage = typeof parsedUrl.query.message === "string" ? parsedUrl.query.message : "";
		var appealToken = parsedUrl.query.token;
		playerDatabase.createBanAppeal(appealToken, appealMessage, function (err) {
			if (!err && discordAdmin) {
				playerDatabase.getBanByToken(appealToken, function (infoErr, ban) {
					if (infoErr || !ban) return;
					discordAdmin.notifyAppeal({
						banType: ban.banType,
						banId: ban.banId,
						reason: ban.reason,
						enddate: ban.enddate,
						message: appealMessage
					});
				});
			}
			res.end(JSON.stringify({ error: err || null }));
		});
		return;
	}

	if (parsedUrl.pathname == "/adminlistbans") {
		requireAdminUser(parsedUrl.query.uKey, res, function () {
			playerDatabase.listBansForAdmin({
				page: parsedUrl.query.page,
				limit: parsedUrl.query.limit,
				filter: parsedUrl.query.filter
			}, function (err, data) {
				data = data || {};
				res.end(JSON.stringify({
					error: err || null,
					bans: data.bans || [],
					page: data.page || 1,
					hasMore: !!data.hasMore,
					openAppeals: data.openAppeals
				}));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/adminresolveappeal") {
		requireAdminUser(parsedUrl.query.uKey, res, function (adminUser) {
			var appealId = parsePositiveInt(parsedUrl.query.appealid);
			if (!appealId) {
				res.end(JSON.stringify({ error: "Invalid appeal id." }));
				return;
			}
			playerDatabase.resolveBanAppeal(
				appealId,
				parsedUrl.query.action,
				adminUser.id,
				parsedUrl.query.resolution,
				function (err) {
					res.end(JSON.stringify({ error: err || null, action: parsedUrl.query.action }));
				}
			);
		});
		return;
	}

	if (parsedUrl.pathname == "/adminliftban") {
		requireAdminUser(parsedUrl.query.uKey, res, function (adminUser) {
			var banId = parsePositiveInt(parsedUrl.query.banid);
			if (!banId) {
				res.end(JSON.stringify({ error: "Invalid ban id." }));
				return;
			}
			playerDatabase.liftBan(
				parsedUrl.query.bantype,
				banId,
				adminUser.id,
				parsedUrl.query.reason,
				function (err) {
					res.end(JSON.stringify({ error: err || null }));
				}
			);
		});
		return;
	}

	if (parsedUrl.pathname == "/isbanned") {
		var includeInternalBanInfo = typeof parsedUrl.query.kickbancode === "string" &&
			kickbancode && safeEqual(parsedUrl.query.kickbancode, kickbancode);
		if (!includeInternalBanInfo && enforceRateLimit(req, res, isBannedLimiter, "Too many ban checks.")) return;
		var ip = parsedUrl.query.ip;
		if (typeof ip !== "string" || !ip || ip.length > 64) {
			res.end(JSON.stringify({ error: "Invalid IP.", banned: false }));
			return;
		}

		playerDatabase.isIpBanned(ip, function (err, banned, info) {
			var response = {
				error: err,
				banned: banned
			};
			if (includeInternalBanInfo) response.info = info;
			res.end(JSON.stringify(response));
		});
		return;
	}

	if (parsedUrl.pathname == "/logout") {
		var uKey = parsedUrl.query.uKey;
		sessions.logout(uKey, function (logoutErr) {
			if (logoutErr) {
				res.statusCode = 503;
				res.setHeader("Retry-After", "2");
				res.end(JSON.stringify({ error: "Could not complete logout. Please try again." }));
				return;
			}
			res.end('{"success": "You have been logged out."}');
		});
		return;
	}

	if (parsedUrl.pathname == "/getsessions") {
		if (enforceRateLimit(req, res, sessionManagementLimiter, "Too many session requests. Please wait before trying again.")) return;
		var sessionListUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!sessionListUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		res.setHeader("Cache-Control", "no-store");
		sessions.listUserSessions(sessionListUser.id, sessionListUser.sessionId, function (listErr, list) {
			if (listErr) {
				res.end(JSON.stringify({ error: "Could not load sessions." }));
				return;
			}
			res.end(JSON.stringify({ sessions: list || [] }));
		});
		return;
	}

	if (parsedUrl.pathname == "/revokesession") {
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		if (enforceRateLimit(req, res, sessionManagementLimiter, "Too many session changes. Please wait before trying again.")) return;
		var revokeUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!revokeUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		readJsonBody(req, res, MAX_SMALL_BODY, function (payload) {
			var sessionId = payload.sessionId;
			if (typeof sessionId !== "string" || !sessionId || sessionId.length > 64) {
				res.end(JSON.stringify({ error: "Invalid session." }));
				return;
			}
			sessions.revokeSession(revokeUser.id, sessionId, function (revokeErr, removed) {
				if (revokeErr) {
					res.end(JSON.stringify({ error: "Could not revoke session." }));
					return;
				}
				res.end(JSON.stringify({
					success: "Session revoked",
					revoked: removed > 0,
					currentRevoked: sessionId === revokeUser.sessionId
				}));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/revokeothersessions") {
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.end(JSON.stringify({ error: "Method not allowed." }));
			return;
		}
		if (enforceRateLimit(req, res, sessionManagementLimiter, "Too many session changes. Please wait before trying again.")) return;
		var revokeOthersUser = sessions.getUser("uKey", parsedUrl.query.uKey);
		if (!revokeOthersUser) {
			res.end(JSON.stringify({ error: "User not logged in!" }));
			return;
		}
		readJsonBody(req, res, MAX_SMALL_BODY, function () {
			sessions.revokeOtherSessions(revokeOthersUser.id, revokeOthersUser.sessionId, function (revokeErr, removed) {
				if (revokeErr) {
					res.end(JSON.stringify({ error: "Could not revoke other sessions." }));
					return;
				}
				res.end(JSON.stringify({
					success: "Other sessions revoked",
					revoked: Number(removed) || 0
				}));
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/status") {
		if (enforceRateLimit(req, res, statusLimiter, "Too many status requests.")) return;
		var pass = parsedUrl.query.pass;
		if (!safeEqual(pass, statuscode)) {
			res.end('{"error": "No pass provided or wrong!"}');
			return;
		}

		res.end(JSON.stringify({
			players: sessions.loggedInUsers.length
		}));
		return;
	}
	if (parsedUrl.pathname == "/setcoordfavorite") {
		var x = parseInt(parsedUrl.query.x || "");
		var y = parseInt(parsedUrl.query.y || "");
		var newX = parseInt(parsedUrl.query.newX || "");
		var newY = parseInt(parsedUrl.query.newY || "");
		var room = parsedUrl.query.room;
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var name = parsedUrl.query.name;
		if (!user) {
			res.end(JSON.stringify({
				error: "not logged in"
			}));
			return;
		}
		if (isNaN(x) || isNaN(y) || isNaN(newX) || isNaN(newY)) {
			res.end(JSON.stringify({
				error: "Bad number in x or y!"
			}));
			return;
		}
		playerDatabase.setCoordFavorite(user.id, newX, newY, x, y, name, room, function (err) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				success: true
			}));
		});

		return;
	}
	if (parsedUrl.pathname == "/removefavorite") {
		var x = parseInt(parsedUrl.query.x || "");
		var y = parseInt(parsedUrl.query.y || "");
		var room = parsedUrl.query.room;
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var name = parsedUrl.query.name;
		if (!user) {
			res.end(JSON.stringify({
				error: "not logged in"
			}));
			return;
		}
		if (isNaN(x) || isNaN(y)) {
			res.end(JSON.stringify({
				error: "Bad number in x or y!"
			}));
			return;
		}
		playerDatabase.removeFavorite(user.id, x, y, name, room, function (err) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				success: true
			}));
		});

		return;
	}
	if (parsedUrl.pathname == "/renamefavorite") {
		var x = parseInt(parsedUrl.query.x || "");
		var y = parseInt(parsedUrl.query.y || "");
		var room = parsedUrl.query.room;
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		var name = parsedUrl.query.name;
		if (!user) {
			res.end(JSON.stringify({
				error: "not logged in"
			}));
			return;
		}
		if (isNaN(x) || isNaN(y)) {
			res.end(JSON.stringify({
				error: "Bad number in x or y!"
			}));
			return;
		}
		playerDatabase.renameFavorite(user.id, x, y, name, room, function (err) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				success: true
			}));
		});

		return;
	}

	if (parsedUrl.pathname == "/setfavoritepublic") {
		var x = parseInt(parsedUrl.query.x || "");
		var y = parseInt(parsedUrl.query.y || "");
		var room = parsedUrl.query.room;
		var uKey = parsedUrl.query.uKey;
		var name = parsedUrl.query.name || "";
		var isPublic = parsedUrl.query.isPublic === "1" || parsedUrl.query.isPublic === "true";
		var user = sessions.getUser("uKey", uKey);
		if (!user) {
			res.end(JSON.stringify({
				error: "not logged in"
			}));
			return;
		}
		if (isNaN(x) || isNaN(y)) {
			res.end(JSON.stringify({
				error: "Bad number in x or y!"
			}));
			return;
		}
		playerDatabase.setFavoritePublic(user.id, x, y, name, room, isPublic, function (err) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				success: true
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getpublicfavorites") {
		var room = parsedUrl.query.room;
		if (!room) {
			res.end(JSON.stringify({
				error: "No room provided"
			}));
			return;
		}
		playerDatabase.getPublicFavorites(room, function (err, favorites) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify(favorites));
		});
		return;
	}

	if (parsedUrl.pathname == "/getfavorites") {
		var room = parsedUrl.query.room;
		var uKey = parsedUrl.query.uKey;
		var user = sessions.getUser("uKey", uKey);
		if (!user) {
			res.end(JSON.stringify({
				error: "not logged in"
			}));
			return;
		}
		playerDatabase.getFavorites(user.id, room, function (err, favorites) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify(favorites));
		});

		return;
	}
	if (parsedUrl.pathname == "/createfavorite") {
		var x = parseInt(parsedUrl.query.x || "");
		var y = parseInt(parsedUrl.query.y || "");
		var name = parsedUrl.query.name || "";
		var uKey = parsedUrl.query.uKey;
		var room = parsedUrl.query.room;

		var user = sessions.getUser("uKey", uKey);
		if (!user) {
			res.end(JSON.stringify({
				error: "not logged in"
			}));
			return;
		}
		if (isNaN(x) || isNaN(y)) {
			res.end(JSON.stringify({
				error: "Bad number in x or y!"
			}));
			return;
		}
		playerDatabase.addFavorite(user.id, x, y, name, room, function (err) {
			if (err) {
				console.log('Create favorite database error', err, user.id, x, y);
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			console.log("[FAVORITE ADDED]", user.id, x, y, err);
			res.end(JSON.stringify({
				success: 'Added favorite.',
				owner: user.id
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/getallmods") {
		var uKey = parsedUrl.query.uKey;

		var user = sessions.getUser("uKey", uKey);
		if (!user) {
			res.end(JSON.stringify({
				error: "not logged in"
			}));
			return;
		}

		playerDatabase.getAllMods(function (err, mods) {
			console.log("hier");

			if (err) {
				console.log('Get all mods database error', err);
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify(mods));
		});


		return;
	}

	if (parsedUrl.pathname == "/createprotectedregion") {
		var rawFrom = parsedUrl.query.from;
		var rawTo = parsedUrl.query.to;
		var uKey = parsedUrl.query.uKey;
		var room = parsedUrl.query.room;

		if (typeof rawFrom !== "string" || typeof rawTo !== "string" ||
			typeof room !== "string" || !RoomValidation.isValidRoomName(room)) {
			res.end(JSON.stringify({
				error: "Invalid protected region request."
			}));
			return;
		}

		var rawFromParts = rawFrom.split(',');
		var rawToParts = rawTo.split(',');
		if (rawFromParts.length !== 2 || rawToParts.length !== 2 ||
			!/^-?\d{1,10}$/.test(rawFromParts[0]) || !/^-?\d{1,10}$/.test(rawFromParts[1]) ||
			!/^-?\d{1,10}$/.test(rawToParts[0]) || !/^-?\d{1,10}$/.test(rawToParts[1])) {
			res.end(JSON.stringify({
				error: "From or to was not an array of length 2, format: from=5,4"
			}));
			return;
		}
		var from = [parseInt(rawFromParts[0], 10), parseInt(rawFromParts[1], 10)];
		var to = [parseInt(rawToParts[0], 10), parseInt(rawToParts[1], 10)];
		var bounds = RegionRules.normalizeBounds(from, to);
		if (!bounds) {
			res.end(JSON.stringify({ error: "Invalid protected region coordinates." }));
			return;
		}
		from = [bounds.minX, bounds.minY];
		to = [bounds.maxX, bounds.maxY];

		var user = sessions.getUser("uKey", uKey);
		if (!user) {
			res.end(JSON.stringify({
				error: "No user found with that uKey!"
			}));
			return;
		}
		if (enforceAccountRateLimit(res, protectedRegionLimiter, user, "Too many protected region changes. Please wait before trying again.")) return;

		checkUserRoomEditPermission(user, room, function (permissionError) {
			if (permissionError) {
				res.end(JSON.stringify({ error: permissionError }));
				return;
			}
			playerDatabase.isPremiumUser(user.id, function (premiumErr, premium) {
				if (premiumErr) {
					res.end(JSON.stringify({ error: "Could not verify account status." }));
					return;
				}
				playerDatabase.getReputation(user.id, function (repErr, reputation) {
					if (repErr) {
						res.end(JSON.stringify({ error: "Could not verify reputation." }));
						return;
					}
					var validation = RegionRules.validateCreation(from, to, reputation, premium === true);
					if (validation.error) {
						res.end(JSON.stringify({ error: validation.error }));
						return;
					}
					playerDatabase.addProtectedRegion(user.id, from, to, room, function (err) {
						if (err) {
							console.log('Creat protected region database error', err, user.id, from, to);
							res.end(JSON.stringify({
								error: err
							}));
							return;
						}

						console.log("[PROTECTED REGION ADDED]", user.id, from, to);
						res.end(JSON.stringify({
							success: 'Added region.'
						}));
					});
				});
			});
		});
		return;
	}

	if (parsedUrl.pathname == "/resetprotectedregions") {
		var uKey = parsedUrl.query.uKey;
		var room = parsedUrl.query.room;

		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({
				error: "No user found with that uKey!"
			}));
			return;
		}

		playerDatabase.resetProtectedRegions(user.id, room, function (err) {
			if (err) {
				console.log(err);
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				success: 'Reset your regions.'
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/removeprotectedregion") {
		var uKey = parsedUrl.query.uKey;
		var room = parsedUrl.query.room;
		var regionId = parsedUrl.query.regionId;
		var overrideOwner = (parsedUrl.query.overrideOwner === 'true'); //sent in as string. so we convert

		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({
				error: "No user found with that uKey!"
			}));
			return;
		}

		playerDatabase.removeProtectedRegion(user.id, room, regionId, overrideOwner, function (err) {
			if (err) {
				console.log(err);
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				success: 'Remove your region.'
			}));
		});
		return;
	}


	if (parsedUrl.pathname == "/getprotectedregions") {
		var room = parsedUrl.query.room;

		playerDatabase.getProtectedRegions(room, function (err, regions) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify(regions));
		});

		return;
	}

	if (parsedUrl.pathname == "/getProtectedRegionsAndPermissions") {
		var room = parsedUrl.query.room;

		playerDatabase.getProtectedRegionsAndPermissions(room, function (err, regions) {
			if (err) {
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify(regions));
		});

		return;
	}

	if (parsedUrl.pathname == "/getregionhistory") {
		var regionHistoryKey = parsedUrl.query.uKey;
		var regionHistoryId = parsePositiveInt(parsedUrl.query.regionId);
		var regionHistoryUser = sessions.getUser("uKey", regionHistoryKey);

		if (!regionHistoryUser) {
			res.end(JSON.stringify({
				error: "No user found with that uKey!"
			}));
			return;
		}

		if (!regionHistoryId) {
			res.end(JSON.stringify({
				error: "Region not found."
			}));
			return;
		}

		playerDatabase.getRegionHistory(regionHistoryId, regionHistoryUser.id, function (err, history) {
			res.end(JSON.stringify({
				error: err,
				history: history || []
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/setnameofprotectedregion") {
		var uKey = parsedUrl.query.uKey;
		var room = parsedUrl.query.room;
		var name = parsedUrl.query.name;
		if (name === undefined || name === null) name = "";
		if (typeof name !== "string" || name.length > RegionRules.MAX_NAME_LENGTH) {
			res.end(JSON.stringify({ error: "Region name must be " + RegionRules.MAX_NAME_LENGTH + " characters or fewer." }));
			return;
		}

		var regionId = parsedUrl.query.regionId;

		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({
				error: "No user found with that uKey!"
			}));
			return;
		}

		playerDatabase.setNameOfProtectedRegion(user.id, room, name, regionId, function (err) {
			if (err) {
				console.log(err);
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				success: 'Renamed Region'
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/adduserstomyprotectedregion") {
		var uKey = parsedUrl.query.uKey;
		var room = parsedUrl.query.room;
		var userIdArr = parsedUrl.query.userIdArr;
		// when userIdArr is only one element it's parsed as just a string of that number. idk why. -intOrFloat
		var regionId = parsedUrl.query.regionId;

		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({
				error: "No user found with that uKey!"
			}));
			return;
		}

		playerDatabase.addUsersToMyProtectedRegion(user.id, room, userIdArr, regionId, function (err) {
			if (err) {
				console.log(err);
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}
			var responseStringValue = "1";
			if (typeof userIdArr !== 'string')
				responseStringValue = userIdArr.length;

			res.end(JSON.stringify({
				success: 'Added ' + responseStringValue + ' Permissions'
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/removeUsersFromMyProtectedRegion") {
		var uKey = parsedUrl.query.uKey;
		var room = parsedUrl.query.room;
		var userIdArr = parsedUrl.query.userIdArr;
		// when userIdArr is only one element it's parsed as just a string of that number. idk why. -intOrFloat
		var regionId = parsedUrl.query.regionId;

		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({
				error: "No user found with that uKey!"
			}));
			return;
		}

		playerDatabase.removeUsersToMyProtectedRegion(user.id, room, userIdArr, regionId, function (err) {
			if (err) {
				console.log(err);
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}
			var responseStringValue = "1";
			if (typeof userIdArr !== 'string')
				responseStringValue = userIdArr.length;

			res.end(JSON.stringify({
				success: 'removed ' + responseStringValue + ' Permissions'
			}));
		});
		return;
	}

	if (parsedUrl.pathname == "/setminimumrepinprotectedregion") {
		var uKey = parsedUrl.query.uKey;
		var room = parsedUrl.query.room;
		var repAmount = parsedUrl.query.repAmount;
		var regionId = parsedUrl.query.regionId;

		var user = sessions.getUser("uKey", uKey);

		if (!user) {
			res.end(JSON.stringify({
				error: "No user found with that uKey!"
			}));
			return;
		}

		playerDatabase.setMinimunRepInProtectedRegion(user.id, room, repAmount, regionId, function (err) {
			if (err) {
				console.log(err);
				res.end(JSON.stringify({
					error: err
				}));
				return;
			}

			res.end(JSON.stringify({
				success: 'Set minimum rep.'
			}));
		});
		return;
	}

	res.end('{"error": "Unknown command"}');
}

var server = https.createServer(options, function (req, res) {
	var url = require("url");
	var parsedUrl = url.parse(req.url, true);

	console.log(parsedUrl.pathname);

	applyCors(req, res);
	res.setHeader("X-Content-Type-Options", "nosniff");
	if (parsedUrl.pathname == "/mcp" || parsedUrl.pathname == "/mcp/") {
		handleMcpRequest(req, res);
		return;
	}
	if (parsedUrl.pathname == "/mcp/server-card") {
		handleMcpServerCardRequest(req, res);
		return;
	}
	if (isPreflight(req, res)) return;
	res.setHeader("Content-Type", "application/json");

	resolveRequestSessionUsers(parsedUrl, function (usersByKey) {
		sessions.runWithContext(usersByKey, function () {
			dispatchRequest(req, res, parsedUrl);
		});
	});
});
server.listen(config.service.player.port);

var app = https.createServer(options, handler);
var io = require('socket.io')(app);
var fs = require('fs');

app.listen(config.service.messages.port);

function handler(req, res) {
	res.writeHead(200);
	res.end("Sup");
}

function validateMessageSocketSession(socket) {
	if (!socket || typeof socket.uKey !== "string" || !socket.uKey || !socket.userid) return false;
	var sessionUser = sessions.getUser("uKey", socket.uKey);
	if (!sessionUser || Number(sessionUser.id) !== Number(socket.userid)) return false;
	if (socket.sessionKeyHash && sessionUser.keyHash && socket.sessionKeyHash !== sessionUser.keyHash) return false;
	if (socket.sessionId && sessionUser.sessionId && socket.sessionId !== sessionUser.sessionId) return false;
	return true;
}

function removePresence(socket) {
	if (!socket || !socket.presenceConnectionId) return;
	var connectionId = socket.presenceConnectionId;
	socket.presenceConnectionId = null;
	activePresenceConnections.delete(connectionId);
	messagePresence.remove(connectionId, function (err) {
		if (err) console.log("[MESSAGE PRESENCE] remove failed", err && err.code ? err.code : "error");
	});
}

function registerPresence(socket, userid) {
	removePresence(socket);
	socket.presenceSeq = (socket.presenceSeq || 0) + 1;
	var connectionId = (presenceInstanceId + ":" + String(socket.id || "socket") + ":" + socket.presenceSeq).slice(0, 128);
	socket.presenceConnectionId = connectionId;
	activePresenceConnections.add(connectionId);
	messagePresence.register(connectionId, userid, presenceInstanceId, Date.now(), function (err) {
		if (err) {
			if (socket.presenceConnectionId === connectionId) activePresenceConnections.delete(connectionId);
			console.log("[MESSAGE PRESENCE] register failed", err && err.code ? err.code : "error");
		}
	});
}

function addListener(socket, user) {
	var userid = user.id;
	listeners[userid] = listeners[userid] || [];
	if (listeners[userid].indexOf(socket) === -1) listeners[userid].push(socket);

	socket.userid = userid;
	socket.uKey = user.uKey;
	socket.sessionKeyHash = user.keyHash || null;
	socket.sessionId = user.sessionId || null;
	registerPresence(socket, userid);
}

function removeListener(socket) {
	if (socket && socket.userid !== undefined && listeners[socket.userid]) {
		while (listeners[socket.userid].indexOf(socket) !== -1)
			listeners[socket.userid].splice(listeners[socket.userid].indexOf(socket), 1);
	}
	if (socket) {
		removePresence(socket);
		delete socket.userid;
		delete socket.uKey;
		delete socket.sessionKeyHash;
		delete socket.sessionId;
	}
}

function heartbeatMessagePresence() {
	var now = Date.now();
	var activeConnections = Array.from(activePresenceConnections);
	messagePresence.touchInstance(presenceInstanceId, now, activeConnections, function (err) {
		if (err) console.log("[MESSAGE PRESENCE] heartbeat failed", err && err.code ? err.code : "error");
		presenceHeartbeatCount++;
		// Presence lookups already ignore rows past the TTL; physically remove
		// stale rows roughly once a minute after the heartbeat update.
		if (presenceHeartbeatCount % 3 !== 0) return;
		messagePresence.cleanupStale(now - MESSAGE_PRESENCE_TTL_MS, function (cleanupErr) {
			if (cleanupErr) console.log("[MESSAGE PRESENCE] cleanup failed", cleanupErr && cleanupErr.code ? cleanupErr.code : "error");
		});
	});
}

messageRelay.start();
heartbeatMessagePresence();
presenceHeartbeatTimer = setInterval(heartbeatMessagePresence, MESSAGE_PRESENCE_HEARTBEAT_MS);
if (presenceHeartbeatTimer.unref) presenceHeartbeatTimer.unref();

/*
	server events:    listen uKey
	client events:    message fromId, toId, send, text
*/
io.on('connection', function (socket) {
	socket.on('listen', function (uKey) {
		removeListener(socket);
		socket.sessionListenSeq = (socket.sessionListenSeq || 0) + 1;
		var listenSeq = socket.sessionListenSeq;

		sessions.resolve(uKey, function (err, user) {
			if (socket.sessionListenSeq !== listenSeq) return;
			if (!user) return;

			addListener(socket, user);
		});
	});

	socket.on('disconnect', function () {
		socket.sessionListenSeq = (socket.sessionListenSeq || 0) + 1;
		removeListener(socket);
	});
});
