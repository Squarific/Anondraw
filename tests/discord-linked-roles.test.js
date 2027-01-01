"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const scripts = path.join(root, "src", "server", "playerServer", "scripts");
const DiscordOAuth = require(path.join(scripts, "DiscordOAuth.js"));

function loadPlayerDatabase() {
	const sandbox = {
		console: console,
		Buffer: Buffer,
		module: { exports: {} },
		require: function (name) {
			if (name === "crypto-js/sha256") return function () { return { toString: function () { return ""; } }; };
			if (name === "crypto") {
				return {
					createHash: function () { return { update: function () { return this; }, digest: function () { return ""; } }; },
					randomBytes: function () { return Buffer.alloc(16); }
				};
			}
			if (name === "./Analytics.js") return {};
			throw new Error("Unexpected require: " + name);
		}
	};
	vm.createContext(sandbox);
	const filePath = path.join(scripts, "PlayerDatabase.js");
	vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	return sandbox.module.exports;
}

function createFakeDatabase(handler) {
	return {
		calls: [],
		query: function (sql, args, callback) {
			this.calls.push({ sql: sql, args: args });
			handler(sql, args || [], callback);
		}
	};
}

test("Discord OAuth Linked Roles exchanges code with verification URL and updates metadata", async function () {
	const requests = [];
	const oauth = new DiscordOAuth({
		clientId: "app-1",
		clientSecret: "secret-1",
		linkedRolesVerificationUrl: "https://www.anondraw.com/discord/linked-roles",
		apiBase: "https://discord.example/api",
		request: async function (url, options) {
			requests.push({ url: url, options: options });
			if (url === "https://discord.example/api/oauth2/token") {
				return { statusCode: 200, data: { access_token: "access-1" } };
			}
			if (url === "https://discord.example/api/users/@me") {
				return { statusCode: 200, data: { id: "42", username: "alice", global_name: "Alice D" } };
			}
			if (url === "https://discord.example/api/users/@me/applications/app-1/role-connection") {
				return { statusCode: 200, data: { platform_name: "AnonDraw", platform_username: "Alice" } };
			}
			throw new Error("Unexpected URL " + url);
		}
	});

	assert.equal(oauth.canLinkRoles(), true);
	assert.deepEqual(DiscordOAuth.ROLE_CONNECTION_METADATA.map(function (entry) { return entry.key; }), ["linked", "premium", "artworks"]);
	assert.equal(DiscordOAuth.ROLE_CONNECTION_METADATA[0].type, 7);
	assert.equal(DiscordOAuth.ROLE_CONNECTION_METADATA[2].type, 2);

	const verification = await oauth.completeLinkedRoleVerification("code-1");
	assert.deepEqual(verification, {
		discordUser: { id: "42", username: "Alice D", avatar: null },
		accessToken: "access-1"
	});
	assert.equal(requests.length, 2);
	const tokenBody = new URLSearchParams(requests[0].options.body);
	assert.equal(tokenBody.get("redirect_uri"), "https://www.anondraw.com/discord/linked-roles");
	assert.equal(tokenBody.get("client_id"), "app-1");
	assert.equal(tokenBody.get("code"), "code-1");

	await oauth.updateRoleConnection("access-1", "Alice", { linked: "1", premium: "1", artworks: 12, ignored: "x" });
	const update = requests[2];
	assert.equal(update.options.method, "PUT");
	assert.equal(update.options.headers.Authorization, "Bearer access-1");
	assert.deepEqual(update.options.body, {
		platform_name: "AnonDraw",
		platform_username: "Alice",
		metadata: { linked: "1", premium: "1", artworks: "12" }
	});

	await oauth.updateRoleConnection("access-1", "Not linked", {});
	assert.deepEqual(requests[3].options.body.metadata, { linked: "0", premium: "0", artworks: "0" });
	assert.equal(new DiscordOAuth({}).canLinkRoles(), false);
	assert.equal(new DiscordOAuth({}).linkedRolesVerificationUrl, "https://www.anondraw.com/discord/linked-roles");
});

test("PlayerDatabase stores Discord badge opt-in and reads Linked Roles stats", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const calls = [];
	const db = createFakeDatabase(function (sql, args, callback) {
		calls.push({ sql: sql, args: args });
		if (sql.indexOf("FROM users WHERE id = ?") !== -1) {
			callback(null, [{
				last_username: "Alice",
				bio: "bio",
				reputation: 3,
				friendCount: 2,
				registered: "2026-01-01",
				discordBadge: 1
			}]);
		} else if (sql.indexOf("SELECT discord_user_id") === 0) {
			callback(null, [{ discord_user_id: "42", discord_username: "Alice D", discord_avatar: null, show_profile_badge: 1, linked_at: "2026-01-01" }]);
		} else if (sql.indexOf("UPDATE discord_account_links SET show_profile_badge") === 0) {
			callback(null, { affectedRows: 1 });
		} else if (sql.indexOf("FROM discord_account_links l JOIN users u") !== -1) {
			callback(null, [{ userid: 12, last_username: "Alice" }]);
		} else if (sql.indexOf("FROM users u WHERE u.id = ?") !== -1) {
			callback(null, [{ id: 12, last_username: "Alice", premium: 1, publicPosts: 7 }]);
		} else {
			callback(new Error("Unexpected SQL: " + sql));
		}
	});
	const pd = new PlayerDatabase(db);

	let profile = null;
	pd.getProfileData(12, null, function (err, data) {
		assert.equal(err, null);
		profile = data;
	});
	assert.equal(profile.discordBadge, true);
	assert.match(calls[0].sql, /show_profile_badge = 1/);

	let link = null;
	pd.getDiscordLink(12, function (err, data) {
		assert.equal(err, null);
		link = data;
	});
	assert.equal(link.showProfileBadge, true);

	let badgeError = "unset";
	pd.setDiscordProfileBadge(12, true, function (err) { badgeError = err; });
	assert.equal(badgeError, null);
	assert.equal(calls[calls.length - 1].args[0], 1);
	assert.match(calls[calls.length - 1].sql, /show_profile_badge = \?/);

	let linkedUser = null;
	pd.getAnonDrawUserByDiscordId("42", function (err, data) {
		assert.equal(err, null);
		linkedUser = data;
	});
	assert.deepEqual(JSON.parse(JSON.stringify(linkedUser)), { userid: 12, username: "Alice" });

	let stats = null;
	pd.getDiscordRoleConnectionStats(12, function (err, data) {
		assert.equal(err, null);
		stats = data;
	});
	assert.deepEqual(JSON.parse(JSON.stringify(stats)), { userid: 12, username: "Alice", premium: true, artworks: 7 });
	assert.match(calls[calls.length - 1].sql, /FROM premium p WHERE p.userid = u\.id/);
});

test("linkDiscordAccount rejects a Discord account already linked to another AnonDraw user", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT userid FROM discord_account_links WHERE discord_user_id") === 0) {
			callback(null, [{ userid: 1 }]);
		} else {
			throw new Error("Unexpected SQL: " + sql);
		}
	});
	const pd = new PlayerDatabase(db);
	let result = "unset";
	pd.linkDiscordAccount(99, { id: "42", username: "Alice", avatar: null }, function (err) {
		result = err;
	});
	assert.equal(result, "That Discord account is already linked to another AnonDraw account.");
	assert.equal(db.calls.length, 1);
	assert.deepEqual(Array.from(db.calls[0].args), ["42", 99]);
});

test("Linked Roles route, profile badge UI and migration wiring exist", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(playerserver, /parsedUrl\.pathname == "\/discord\/linked-roles"/);
	assert.match(playerserver, /completeLinkedRoleVerification/);
	assert.match(playerserver, /updateRoleConnection/);
	assert.match(playerserver, /getAnonDrawUserByDiscordId/);
	assert.match(playerserver, /getDiscordRoleConnectionStats/);
	assert.match(playerserver, /parsedUrl\.pathname == "\/setdiscordprofilebadge"/);
	assert.match(playerserver, /setDiscordProfileBadge/);

	const account = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Account.js"), "utf8");
	assert.match(account, /Account\.prototype\.setDiscordProfileBadge/);
	const drawTogether = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.match(drawTogether, /drawtogether-discord-badge-toggle/);
	assert.match(drawTogether, /setDiscordProfileBadge/);
	const profileView = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "profile.js"), "utf8");
	assert.match(profileView, /profile-discord-badge/);
	assert.match(profileView, /data\.discordBadge/);
	const profileCss = fs.readFileSync(path.join(root, "src", "client", "src", "css", "profile.css"), "utf8");
	assert.match(profileCss, /\.profile-discord-badge/);
	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_discord_profile_badge.sql"), "utf8");
	assert.match(migration, /ADD COLUMN show_profile_badge TINYINT\(1\) NOT NULL DEFAULT 0/);
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.match(schema, /show_profile_badge TINYINT\(1\) NOT NULL DEFAULT 0/);
	const seed = fs.readFileSync(path.join(root, "data", "start", "schema_migrations.sql"), "utf8");
	assert.match(seed, /20270101_discord_profile_badge\.sql/);
	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocols, /Discord Linked Roles/);
});
