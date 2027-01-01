"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const scripts = path.join(root, "src", "server", "playerServer", "scripts");
const Sync = require(path.join(scripts, "syncDiscordCommands.js"));
const DiscordBot = require(path.join(scripts, "DiscordBot.js"));

test("syncDiscordCommands updates global and guild commands with the exported definitions", async function () {
	const requests = [];
	const definitions = DiscordBot.buildCommandDefinitions();
	const results = await Sync.syncCommands({
		token: "secret-token",
		applicationId: "123456789",
		guildIds: ["987654321"],
		apiBase: "https://discord.example/api/v10",
		definitions: definitions,
		request: async function (url, options) {
			requests.push({ url: url, options: options });
			return { statusCode: 200, data: definitions };
		}
	});
	assert.equal(requests.length, 2);
	assert.equal(requests[0].url, "https://discord.example/api/v10/applications/123456789/commands");
	assert.equal(requests[1].url, "https://discord.example/api/v10/applications/123456789/guilds/987654321/commands");
	for (const request of requests) {
		assert.equal(request.options.method, "PUT");
		assert.equal(request.options.headers.Authorization, "Bot secret-token");
		assert.equal(request.options.body, definitions);
	}
	assert.deepEqual(results.map(function (entry) { return entry.statusCode; }), [200, 200]);
	assert.deepEqual(results.map(function (entry) { return entry.count; }), [definitions.length, definitions.length]);

	assert.deepEqual(Sync.parseArgs(["--guild", "456", "--guild=789,456"]).guildIds, ["456", "789"]);
	assert.throws(function () { Sync.parseArgs(["--guild", "bad"]); }, /Invalid guild id/);
	assert.throws(function () { Sync.parseArgs(["--unknown"]); }, /Unknown argument/);
	assert.throws(function () { Sync.buildSyncUrls("bad-app", {}); }, /Invalid Discord application id/);
	assert.equal(Sync.buildSyncUrls("123", { apiBase: "https://discord.example/api/v10/" }).length, 1);
	assert.equal(Sync.buildSyncUrls("123", { apiBase: "https://discord.example/api/v10/", guildIds: ["456"] }).length, 2);
});

test("PlayerDatabase top and search artwork queries filter public posts", function () {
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
	const databasePath = path.join(scripts, "PlayerDatabase.js");
	vm.runInContext(fs.readFileSync(databasePath, "utf8"), sandbox, { filename: databasePath });
	const PlayerDatabase = sandbox.module.exports;
	const calls = [];
	const db = {
		query: function (sql, args, callback) {
			calls.push({ sql: sql, args: args });
			callback(null, []);
		}
	};
	const pd = new PlayerDatabase(db);
	let top = null;
	pd.getTopPublicDrawings(5, function (err, rows) { assert.equal(err, null); top = rows; });
	assert.deepEqual(Array.from(top), []);
	assert.match(calls[0].sql, /ORDER BY likeCount DESC, commentCount DESC/);
	assert.match(calls[0].sql, /posttype = 'story'/);
	assert.match(calls[0].sql, /deleted_at IS NULL/);
	assert.match(calls[0].sql, /nsfw = 0/);
	assert.match(calls[0].sql, /search_indexable = 1/);
	assert.deepEqual(Array.from(calls[0].args), [5]);

	let search = null;
	pd.searchPublicDrawings("cat%", 5, function (err, rows) { assert.equal(err, null); search = rows; });
	assert.deepEqual(Array.from(search), []);
	assert.match(calls[1].sql, /p\.story LIKE \? OR u\.last_username LIKE \?/);
	assert.deepEqual(Array.from(calls[1].args), ["%cat\\%%", "%cat\\%%", 5]);

	let empty = null;
	pd.searchPublicDrawings("", 5, function (err, rows) { assert.equal(err, null); empty = rows; });
	assert.deepEqual(Array.from(empty), []);
	assert.equal(calls.length, 2);

	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(playerserver, /getTopDrawings: playerDatabase\.getTopPublicDrawings/);
	assert.match(playerserver, /searchDrawings: playerDatabase\.searchPublicDrawings/);
});
