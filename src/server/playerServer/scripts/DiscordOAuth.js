"use strict";

var crypto = require("crypto");
var DiscordWebhook = require("./DiscordWebhook.js");

var DEFAULTS = {
	apiBase: "https://discord.com/api",
	authorizeUrl: "https://discord.com/oauth2/authorize",
	redirectUri: "https://direct.anondraw.com:4552/discord/oauth/callback",
	linkedRolesVerificationUrl: "https://www.anondraw.com/discord/linked-roles",
	siteUrl: "https://www.anondraw.com/",
	stateTtlMs: 10 * 60 * 1000,
	maxPendingStates: 1000
};

var ROLE_CONNECTION_METADATA = [
	{
		key: "linked",
		name: "AnonDraw linked",
		description: "Linked an AnonDraw account",
		type: 7
	},
	{
		key: "premium",
		name: "AnonDraw Premium",
		description: "Has an active AnonDraw Premium subscription",
		type: 7
	},
	{
		key: "artworks",
		name: "Public artworks",
		description: "Number of public artworks shared on AnonDraw",
		type: 2
	}
];

function DiscordOAuth(options) {
	options = options || {};
	this.clientId = typeof options.clientId === "string" ? options.clientId : "";
	this.clientSecret = typeof options.clientSecret === "string" ? options.clientSecret : "";
	this.redirectUri = options.redirectUri || DEFAULTS.redirectUri;
	this.linkedRolesVerificationUrl = options.linkedRolesVerificationUrl || DEFAULTS.linkedRolesVerificationUrl;
	this.siteUrl = options.siteUrl || DEFAULTS.siteUrl;
	this.apiBase = (options.apiBase || DEFAULTS.apiBase).replace(/\/+$/, "");
	this.authorizeUrl = options.authorizeUrl || DEFAULTS.authorizeUrl;
	this.stateTtlMs = options.stateTtlMs || DEFAULTS.stateTtlMs;
	this.maxPendingStates = options.maxPendingStates || DEFAULTS.maxPendingStates;
	this.now = options.now || function () { return Date.now(); };
	this.request = options.request || DiscordWebhook.requestJson;
	this.states = new Map();
	this.stateKey = null;
	if (options.stateSecret) {
		try {
			var secretMaterial = Buffer.isBuffer(options.stateSecret)
				? options.stateSecret
				: (typeof options.stateSecret.export === "function" ? options.stateSecret.export() : Buffer.from(String(options.stateSecret), "utf8"));
			this.stateKey = crypto.createHash("sha256").update(secretMaterial).digest();
		} catch (e) {
			this.stateKey = null;
		}
	}
}

DiscordOAuth.DEFAULTS = DEFAULTS;
DiscordOAuth.ROLE_CONNECTION_METADATA = ROLE_CONNECTION_METADATA;

DiscordOAuth.prototype.canLink = function canLink() {
	return !!(this.clientId && this.clientSecret && this.redirectUri);
};

DiscordOAuth.prototype.canLinkRoles = function canLinkRoles() {
	return !!(this.clientId && this.clientSecret && this.linkedRolesVerificationUrl);
};

DiscordOAuth.prototype.pruneStates = function pruneStates() {
	var now = this.now();
	var self = this;
	for (var entry of this.states) {
		if (!entry[1] || entry[1].expiresAt <= now) this.states.delete(entry[0]);
	}
	while (this.states.size >= this.maxPendingStates) {
		var first = this.states.keys().next();
		if (first.done) break;
		this.states.delete(first.value);
	}
};

DiscordOAuth.prototype.createState = function createState(uKey, binding) {
	var expiresAt = this.now() + this.stateTtlMs;
	var cleanBinding = typeof binding === "string" ? binding.slice(0, 256) : "";
	if (this.stateKey) {
		try {
			var payload = JSON.stringify({
				u: String(uKey || ""),
				b: cleanBinding,
				e: expiresAt,
				n: crypto.randomBytes(12).toString("hex")
			});
			var iv = crypto.randomBytes(12);
			var cipher = crypto.createCipheriv("aes-256-gcm", this.stateKey, iv);
			var encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
			var tag = cipher.getAuthTag();
			return iv.toString("base64url") + "." + encrypted.toString("base64url") + "." + tag.toString("base64url");
		} catch (e) {
			throw new Error("Could not create Discord link state");
		}
	}
	this.pruneStates();
	var state = crypto.randomBytes(24).toString("hex");
	this.states.set(state, {
		uKey: String(uKey || ""),
		binding: cleanBinding,
		expiresAt: expiresAt
	});
	return state;
};

DiscordOAuth.prototype.consumeState = function consumeState(state, binding) {
	if (typeof state !== "string" || !state) return null;
	var cleanBinding = typeof binding === "string" ? binding.slice(0, 256) : "";
	if (this.stateKey) {
		var parts = state.split(".");
		if (parts.length !== 3) return null;
		try {
			var iv = Buffer.from(parts[0], "base64url");
			var encrypted = Buffer.from(parts[1], "base64url");
			var tag = Buffer.from(parts[2], "base64url");
			if (iv.length !== 12 || tag.length !== 16) return null;
			var decipher = crypto.createDecipheriv("aes-256-gcm", this.stateKey, iv);
			decipher.setAuthTag(tag);
			var payloadText = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
			var payload = JSON.parse(payloadText);
			if (!payload || typeof payload.u !== "string" || typeof payload.e !== "number") return null;
			if (payload.e <= this.now()) return null;
			if (payload.b && payload.b !== cleanBinding) return null;
			return {
				uKey: payload.u,
				binding: payload.b || "",
				expiresAt: payload.e
			};
		} catch (e) {
			return null;
		}
	}
	var entry = this.states.get(state);
	if (!entry) return null;
	this.states.delete(state);
	if (entry.expiresAt <= this.now()) return null;
	if (entry.binding && entry.binding !== cleanBinding) return null;
	return entry;
};

DiscordOAuth.prototype.buildAuthorizeUrl = function buildAuthorizeUrl(state) {
	var parsed;
	try {
		parsed = new URL(this.authorizeUrl);
	} catch (e) {
		throw new Error("Invalid Discord authorize URL");
	}
	parsed.searchParams.set("client_id", this.clientId);
	parsed.searchParams.set("response_type", "code");
	parsed.searchParams.set("redirect_uri", this.redirectUri);
	parsed.searchParams.set("scope", "identify");
	parsed.searchParams.set("state", state);
	return parsed.toString();
};

DiscordOAuth.prototype.startLink = function startLink(uKey, binding) {
	if (!this.canLink()) throw new Error("Discord account linking is not configured");
	var state = this.createState(uKey, binding);
	return this.buildAuthorizeUrl(state);
};

DiscordOAuth.prototype.exchangeCode = async function exchangeCode(code, redirectUri) {
	if (!this.canLink()) throw new Error("Discord account linking is not configured");
	if (typeof code !== "string" || !code) throw new Error("Missing authorization code");
	var body = new URLSearchParams();
	body.set("client_id", this.clientId);
	body.set("client_secret", this.clientSecret);
	body.set("grant_type", "authorization_code");
	body.set("code", code);
	body.set("redirect_uri", redirectUri || this.redirectUri);
	var response = await this.request(this.apiBase + "/oauth2/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: body.toString()
	});
	var token = response && response.data && response.data.access_token;
	if (typeof token !== "string" || !token) throw new Error("Discord did not return an access token");
	return token;
};

DiscordOAuth.prototype.fetchUser = async function fetchUser(accessToken) {
	var response = await this.request(this.apiBase + "/users/@me", {
		headers: { Authorization: "Bearer " + accessToken }
	});
	var user = response && response.data;
	if (!user || typeof user !== "object" || typeof user.id !== "string" || !/^\d+$/.test(user.id)) {
		throw new Error("Discord did not return a valid user");
	}
	var username = String(user.global_name || user.username || ("Discord user " + user.id)).trim().slice(0, 128);
	return {
		id: user.id,
		username: username || ("Discord user " + user.id),
		avatar: typeof user.avatar === "string" ? user.avatar.slice(0, 256) : null
	};
};

DiscordOAuth.prototype.completeLink = async function completeLink(state, code, binding) {
	var stateEntry = this.consumeState(state, binding);
	if (!stateEntry) throw new Error("Invalid or expired Discord link state");
	var accessToken = await this.exchangeCode(code);
	var discordUser = await this.fetchUser(accessToken);
	return {
		uKey: stateEntry.uKey,
		discordUser: discordUser
	};
};

DiscordOAuth.prototype.completeLinkedRoleVerification = async function completeLinkedRoleVerification(code) {
	if (!this.canLinkRoles()) throw new Error("Discord linked roles are not configured");
	if (typeof code !== "string" || !code) throw new Error("Missing authorization code");
	var accessToken = await this.exchangeCode(code, this.linkedRolesVerificationUrl);
	var discordUser = await this.fetchUser(accessToken);
	return {
		discordUser: discordUser,
		accessToken: accessToken
	};
};

DiscordOAuth.prototype.updateRoleConnection = async function updateRoleConnection(accessToken, platformUsername, metadata) {
	if (!this.clientId) throw new Error("Discord client id is missing");
	if (typeof accessToken !== "string" || !accessToken) throw new Error("Missing Discord access token");
	var body = {
		platform_name: "AnonDraw",
		platform_username: String(platformUsername || "Not linked").trim().slice(0, 128) || "Not linked",
		metadata: {}
	};
	var keys = ROLE_CONNECTION_METADATA.map(function (entry) { return entry.key; });
	for (var k = 0; k < keys.length; k++) {
		var key = keys[k];
		body.metadata[key] = metadata && metadata[key] !== undefined ? String(metadata[key]) : "0";
	}
	var response = await this.request(
		this.apiBase + "/users/@me/applications/" + encodeURIComponent(this.clientId) + "/role-connection",
		{
			method: "PUT",
			headers: { Authorization: "Bearer " + accessToken },
			body: body
		}
	);
	return response && response.data ? response.data : null;
};

DiscordOAuth.prototype.buildResultRedirect = function buildResultRedirect(result) {
	var base = String(this.siteUrl || DEFAULTS.siteUrl).replace(/\/+$/, "");
	var target = base + "/collab";
	try {
		var url = new URL(target);
		url.searchParams.set("discord", result === "linked" ? "linked" : "error");
		return url.toString();
	} catch (e) {
		return target + "?discord=" + encodeURIComponent(result === "linked" ? "linked" : "error");
	}
};

module.exports = DiscordOAuth;
