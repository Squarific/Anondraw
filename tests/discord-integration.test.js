"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const scripts = path.join(root, "src", "server", "playerServer", "scripts");
const DiscordArtwork = require(path.join(scripts, "DiscordArtwork.js"));
const DiscordBot = require(path.join(scripts, "DiscordBot.js"));
const DiscordOAuth = require(path.join(scripts, "DiscordOAuth.js"));

test("Discord artwork announcement builds a safe embed and sends it", async function () {
	const imageId = "a".repeat(48);
	const post = {
		id: 7,
		userid: 12,
		last_username: "Alice",
		story: "A new drawing of a cat",
		image: imageId,
		created: "2027-01-01T10:00:00.000Z"
	};
	const payload = DiscordArtwork.buildPostAnnouncement(post, "https://www.anondraw.com/");
	assert.deepEqual(payload.allowed_mentions, { parse: [] });
	assert.equal(payload.embeds[0].title, "New drawing by Alice");
	assert.equal(payload.embeds[0].url, "https://www.anondraw.com/post/7");
	assert.equal(payload.embeds[0].description, "A new drawing of a cat");
	assert.equal(payload.embeds[0].image.url, "https://www.anondraw.com/userimages/" + imageId + ".png");
	assert.equal(DiscordArtwork.canAnnouncePost({ id: 1, story: "x", nsfw: true }), false);
	assert.equal(DiscordArtwork.canAnnouncePost({ id: 1, story: "x", posttype: "profile" }), false);

	const sent = [];
	const artwork = new DiscordArtwork({
		webhookUrl: "https://example.invalid/webhook",
		siteUrl: "https://www.anondraw.com/",
		sendWebhook: async function (announcement) { sent.push(announcement); }
	});
	assert.equal(await artwork.announcePost(post), true);
	assert.equal(sent.length, 1);
	assert.equal(sent[0].embeds[0].url, "https://www.anondraw.com/post/7");
});

test("Discord bot verifies interaction signatures and answers commands", async function () {
	const keyPair = crypto.generateKeyPairSync("ed25519");
	const publicDer = keyPair.publicKey.export({ type: "spki", format: "der" });
	const publicKeyHex = Buffer.from(publicDer).subarray(-32).toString("hex");
	const bot = new DiscordBot({
		publicKey: publicKeyHex,
		siteUrl: "https://www.anondraw.com/",
		inviteUrl: "https://discord.gg/example",
		fetchStatus: async function () {
			return { rooms: { main: 3, user_5: 1, private_abc: 9, game_x: 2 } };
		},
		getLatestDrawings: function (limit, callback) {
			callback(null, [{
				id: 7,
				userid: 12,
				last_username: "Alice",
				story: "A cat",
				image: "b".repeat(48),
				created: "2027-01-01T10:00:00.000Z"
			}]);
		}
	});

	function signed(payload, timestamp) {
		timestamp = timestamp || String(Math.floor(Date.now() / 1000));
		const rawBody = typeof payload === "string" ? payload : JSON.stringify(payload);
		const signature = crypto.sign(null, Buffer.from(timestamp + rawBody), keyPair.privateKey).toString("hex");
		return bot.handleInteraction({
			"x-signature-ed25519": signature,
			"x-signature-timestamp": timestamp
		}, rawBody);
	}

	const ping = await signed({ type: 1 });
	assert.deepEqual(ping.body, { type: 1 });

	const stale = await signed({ type: 1 }, "1700000000");
	assert.equal(stale.statusCode, 401, "stale signed interactions must be rejected");

	const invalid = await bot.handleInteraction({
		"x-signature-ed25519": "00".repeat(64),
		"x-signature-timestamp": String(Math.floor(Date.now() / 1000))
	}, "{\"type\":1}");
	assert.equal(invalid.statusCode, 401);

	const status = await signed({ type: 2, data: { name: "anondraw", options: [{ type: 1, name: "status" }] } });
	assert.equal(status.body.type, 4);
	assert.match(status.body.data.embeds[0].description, /4 people are online across 2 public rooms/);
	assert.match(status.body.data.embeds[0].fields[0].name, /Room main/);
	assert.match(status.body.data.embeds[0].fields[0].value, /3 people/);
	assert.match(status.body.data.embeds[0].fields[0].value, /https:\/\/www\.anondraw\.com\/collab#main/);
	assert.doesNotMatch(JSON.stringify(status.body), /private_abc|game_x/);

	const latest = await signed({ type: 2, data: { name: "latest" } });
	assert.match(latest.body.data.content, /New public art|Latest public art on AnonDraw/);
	assert.match(latest.body.data.content, /https:\/\/www\.anondraw\.com\/post\/7/);

	const invite = await signed({ type: 2, data: { name: "anondraw", options: [{ type: 1, name: "invite" }] } });
	assert.match(invite.body.data.content, /https:\/\/discord\.gg\/example/);
	assert.match(invite.body.data.content, /https:\/\/www\.anondraw\.com\/collab#main/);
});

test("Discord bot summarizes public drawing rooms only", function () {
	const summary = DiscordBot.summarizeRooms({
		rooms: { main: 2, member_main: 1, private_abc: 5, game_abc: 3, private_game_abc: 2, zero: 0 }
	});
	assert.equal(summary.totalPlayers, 3);
	assert.equal(summary.roomCount, 2);
	assert.deepEqual(summary.rooms, [
		{ room: "main", players: 2 },
		{ room: "member_main", players: 1 }
	]);
});

test("Discord bot supports room, random, profile, contest, help, autocomplete and button interactions", async function () {
	const keyPair = crypto.generateKeyPairSync("ed25519");
	const publicDer = keyPair.publicKey.export({ type: "spki", format: "der" });
	const publicKeyHex = Buffer.from(publicDer).subarray(-32).toString("hex");
	const searchCalls = [];
	const profileIds = [];
	const searchDrawingCalls = [];
	let randomCalls = 0;
	const bot = new DiscordBot({
		publicKey: publicKeyHex,
		siteUrl: "https://www.anondraw.com/",
		now: function () { return 60000; },
		fetchStatus: async function () {
			return {
				rooms: { main: 3, user_5: 1, private_abc: 9, game_x: 2 },
				activity: { user_5: { drawingSince: -25000, lastDrawingAt: 50000 } }
			};
		},
		getRandomDrawing: function (callback) {
			randomCalls++;
			callback(null, {
				id: 6 + randomCalls,
				userid: 12,
				last_username: "Alice",
				story: randomCalls === 1 ? "A cat" : "A dog",
				image: "b".repeat(48),
				created: "2027-01-01T10:00:00.000Z"
			});
		},
		getTopDrawings: function (limit, callback) {
			callback(null, [{
				id: 21,
				userid: 12,
				last_username: "Alice",
				story: "Popular cat",
				image: "d".repeat(48),
				likeCount: 7,
				commentCount: 2
			}]);
		},
		searchDrawings: function (query, limit, callback) {
			searchDrawingCalls.push({ query: query, limit: limit });
			if (query === "none") callback(null, []);
			else callback(null, [{
				id: 22,
				userid: 12,
				last_username: "Alice",
				story: "A cat in a box",
				image: "e".repeat(48)
			}]);
		},
		searchUsers: function (query, limit, callback) {
			searchCalls.push({ query: query, limit: limit });
			if (query === "Zed") callback(null, []);
			else callback(null, [{ id: 12, last_username: "Alice", reputation: 5 }]);
		},
		getProfileData: function (userId, callback) {
			profileIds.push(userId);
			callback(null, {
				last_username: "Alice",
				bio: "Hello bio",
				reputation: 12,
				friendCount: 3,
				registered: "2026-01-02T00:00:00.000Z",
				profileImage: "c".repeat(48),
				discordBadge: true
			});
		},
		getContestOverview: function (callback) {
			callback(null, {
				contest: {
					id: 1,
					month: 1,
					year: 2027,
					theme: "Cats",
					phase: "entry",
					entryStart: new Date(Date.UTC(2027, 0, 1)),
					entryEnd: new Date(Date.UTC(2027, 0, 21, 23, 59, 59)),
					votingStart: new Date(Date.UTC(2027, 0, 22)),
					votingEnd: new Date(Date.UTC(2027, 0, 27, 23, 59, 59))
				},
				winners: []
			});
		}
	});

	function signed(payload, timestamp) {
		timestamp = timestamp || String(Math.floor(bot.now() / 1000));
		const rawBody = typeof payload === "string" ? payload : JSON.stringify(payload);
		const signature = crypto.sign(null, Buffer.from(timestamp + rawBody), keyPair.privateKey).toString("hex");
		return bot.handleInteraction({
			"x-signature-ed25519": signature,
			"x-signature-timestamp": timestamp
		}, rawBody);
	}

	const room = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "room", options: [{ type: 3, name: "room", value: "user_5" }] }] }
	});
	assert.equal(room.body.type, 4);
	assert.equal(room.body.data.embeds[0].title, "AnonDraw room: user_5");
	assert.match(room.body.data.embeds[0].description, /1 person is in this public room/);
	assert.match(room.body.data.embeds[0].description, /Sustained drawing activity/);
	assert.deepEqual(room.body.data.components[0].components[0], {
		type: 2,
		style: 5,
		label: "Open room",
		url: "https://www.anondraw.com/collab#user_5"
	});

	const defaultRoom = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "room" }] }
	});
	assert.equal(defaultRoom.body.data.embeds[0].title, "AnonDraw room: main");
	assert.match(defaultRoom.body.data.embeds[0].description, /3 people are in this public room/);

	const privateRoom = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "room", options: [{ type: 3, name: "room", value: "private_abc" }] }] }
	});
	assert.equal(privateRoom.body.type, 4);
	assert.equal(privateRoom.body.data.flags, 64);
	assert.match(privateRoom.body.data.content, /Private and game rooms/);
	assert.equal(privateRoom.body.data.embeds, undefined);

	const random = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "random" }] }
	});
	assert.equal(random.body.type, 4);
	assert.equal(random.body.data.embeds[0].title, "Random AnonDraw artwork by Alice");
	assert.equal(random.body.data.embeds[0].url, "https://www.anondraw.com/post/7");
	assert.equal(random.body.data.embeds[0].image.url, "https://www.anondraw.com/userimages/" + "b".repeat(48) + ".png");
	assert.equal(random.body.data.components[0].components[0].url, "https://www.anondraw.com/post/7");
	assert.equal(random.body.data.components[0].components[1].custom_id, "anondraw:random");
	assert.equal(random.body.data.components[0].components[1].style, 1);

	const anotherRandom = await signed({
		type: 3,
		data: { custom_id: "anondraw:random", component_type: 2 }
	});
	assert.equal(anotherRandom.body.type, 7);
	assert.equal(anotherRandom.body.data.embeds[0].url, "https://www.anondraw.com/post/8");
	assert.deepEqual(anotherRandom.body.data.allowed_mentions, { parse: [] });
	assert.equal(randomCalls, 2);

	const unknownButton = await signed({
		type: 3,
		data: { custom_id: "anondraw:removed", component_type: 2 }
	});
	assert.equal(unknownButton.body.type, 4);
	assert.equal(unknownButton.body.data.flags, 64);
	assert.match(unknownButton.body.data.content, /no longer supported/);

	const profile = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "profile", options: [{ type: 3, name: "user", value: "Alice" }] }] }
	});
	assert.equal(profile.body.type, 4);
	assert.equal(profile.body.data.embeds[0].title, "Alice — AnonDraw profile");
	assert.match(profile.body.data.embeds[0].description, /Hello bio/);
	assert.equal(profile.body.data.embeds[0].thumbnail.url, "https://www.anondraw.com/userimages/" + "c".repeat(48) + ".png");
	assert.equal(profile.body.data.embeds[0].fields.find(function (field) { return field.name === "Discord"; }).value, "Linked");
	assert.equal(profile.body.data.components[0].components[0].url, "https://www.anondraw.com/profile/12");
	assert.deepEqual(searchCalls[0], { query: "Alice", limit: 5 });
	assert.deepEqual(profileIds.slice(-1), [12]);

	const numericProfile = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "profile", options: [{ type: 3, name: "user", value: "12" }] }] }
	});
	assert.equal(numericProfile.body.data.embeds[0].title, "Alice — AnonDraw profile");
	assert.equal(searchCalls.length, 1);
	assert.equal(profileIds[profileIds.length - 1], 12);

	const missingProfile = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "profile", options: [{ type: 3, name: "user", value: "Zed" }] }] }
	});
	assert.equal(missingProfile.body.type, 4);
	assert.equal(missingProfile.body.data.flags, 64);
	assert.match(missingProfile.body.data.content, /No AnonDraw profile found/);

	const top = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "top" }] }
	});
	assert.equal(top.body.type, 4);
	assert.match(top.body.data.content, /Top public art on AnonDraw \(by likes\)/);
	assert.match(top.body.data.content, /7 likes, 2 comments/);
	assert.match(top.body.data.content, /https:\/\/www\.anondraw\.com\/post\/21/);

	const search = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "search", options: [{ type: 3, name: "query", value: "cat" }] }] }
	});
	assert.equal(search.body.type, 4);
	assert.equal(search.body.data.flags, 64);
	assert.match(search.body.data.content, /Public artwork matching "cat"/);
	assert.match(search.body.data.content, /A cat in a box/);
	assert.deepEqual(searchDrawingCalls[0], { query: "cat", limit: 5 });

	const searchNone = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "search", options: [{ type: 3, name: "query", value: "none" }] }] }
	});
	assert.equal(searchNone.body.data.flags, 64);
	assert.match(searchNone.body.data.content, /No public artwork found/);

	const contest = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "contest" }] }
	});
	assert.equal(contest.body.type, 4);
	assert.equal(contest.body.data.embeds[0].title, "AnonDraw contest — January 2027");
	assert.equal(contest.body.data.embeds[0].description, "Theme: Cats");
	assert.equal(contest.body.data.embeds[0].fields.find(function (field) { return field.name === "Phase"; }).value, "Entries open");
	assert.equal(contest.body.data.embeds[0].fields.find(function (field) { return field.name === "Entries"; }).value, "2027-01-01 to 2027-01-21 UTC");
	assert.equal(contest.body.data.components[0].components[0].url, "https://www.anondraw.com/contest");

	const autocomplete = await signed({
		type: 4,
		data: {
			name: "anondraw",
			options: [{ type: 1, name: "room", options: [{ type: 3, name: "room", value: "us", focused: true }] }]
		}
	});
	assert.equal(autocomplete.body.type, 8);
	assert.deepEqual(autocomplete.body.data.choices, [{ name: "user_5 (1 online)", value: "user_5" }]);

	const userAutocomplete = await signed({
		type: 4,
		data: {
			name: "anondraw",
			options: [{ type: 1, name: "profile", options: [{ type: 3, name: "user", value: "Al", focused: true }] }]
		}
	});
	assert.equal(userAutocomplete.body.type, 8);
	assert.deepEqual(userAutocomplete.body.data.choices, [{ name: "Alice (#12)", value: "12" }]);

	const help = await signed({
		type: 2,
		data: { name: "anondraw", options: [{ type: 1, name: "help" }] }
	});
	assert.equal(help.body.type, 4);
	assert.equal(help.body.data.flags, 64);
	assert.match(help.body.data.content, /\/anondraw random/);
});

test("Discord bot exposes matching application command definitions and random public artwork query", function () {
	const definitions = DiscordBot.buildCommandDefinitions();
	assert.equal(definitions.length, 1);
	assert.equal(definitions[0].name, "anondraw");
	const optionNames = definitions[0].options.map(function (option) { return option.name; });
	assert.deepEqual(optionNames, ["status", "rooms", "latest", "random", "top", "room", "profile", "search", "contest", "invite", "help"]);
	const roomOption = definitions[0].options.find(function (option) { return option.name === "room"; }).options[0];
	assert.equal(roomOption.autocomplete, true);
	assert.equal(roomOption.required, false);
	const profileOption = definitions[0].options.find(function (option) { return option.name === "profile"; }).options[0];
	assert.equal(profileOption.name, "user");
	assert.equal(profileOption.required, true);
	assert.equal(profileOption.autocomplete, true);
	const searchOption = definitions[0].options.find(function (option) { return option.name === "search"; }).options[0];
	assert.equal(searchOption.name, "query");
	assert.equal(searchOption.required, true);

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
	let captured = null;
	const fakeDatabase = {
		query: function (sql, args, callback) {
			captured = { sql: sql, args: args };
			callback(null, [{ id: 7, userid: 12, last_username: "Alice", image: "b".repeat(48), story: "A cat", created: "2027-01-01" }]);
		}
	};
	let randomPost = null;
	new PlayerDatabase(fakeDatabase).getRandomPublicDrawing(function (err, post) {
		assert.equal(err, null);
		randomPost = post;
	});
	assert.match(captured.sql, /posttype = 'story'/);
	assert.match(captured.sql, /deleted_at IS NULL/);
	assert.match(captured.sql, /nsfw = 0/);
	assert.match(captured.sql, /search_indexable = 1/);
	assert.match(captured.sql, /ORDER BY RAND\(\) LIMIT 1/);
	assert.equal(randomPost.id, 7);
	assert.equal(randomPost.last_username, "Alice");
});

test("Discord OAuth builds authorize URLs and links users through injected API", async function () {
	let clock = 1000;
	const requests = [];
	const oauth = new DiscordOAuth({
		clientId: "client-123",
		clientSecret: "secret-456",
		redirectUri: "https://direct.anondraw.com:4552/discord/oauth/callback",
		siteUrl: "https://www.anondraw.com/",
		apiBase: "https://discord.example/api",
		authorizeUrl: "https://discord.example/oauth2/authorize",
		now: function () { return clock; },
		request: async function (url, options) {
			requests.push({ url: url, options: options });
			if (url === "https://discord.example/api/oauth2/token") {
				return { statusCode: 200, data: { access_token: "token-789" } };
			}
			if (url === "https://discord.example/api/users/@me") {
				return { statusCode: 200, data: { id: "42", username: "alice", global_name: "Alice D", avatar: "avatar-hash" } };
			}
			throw new Error("Unexpected URL " + url);
		}
	});

	assert.equal(oauth.canLink(), true);
	const startUrl = oauth.startLink("session-key");
	const parsed = new URL(startUrl);
	assert.equal(parsed.origin + parsed.pathname, "https://discord.example/oauth2/authorize");
	assert.equal(parsed.searchParams.get("client_id"), "client-123");
	assert.equal(parsed.searchParams.get("response_type"), "code");
	assert.equal(parsed.searchParams.get("scope"), "identify");
	assert.equal(parsed.searchParams.get("redirect_uri"), "https://direct.anondraw.com:4552/discord/oauth/callback");
	const state = parsed.searchParams.get("state");
	assert.match(state, /^[a-f0-9]{48}$/);

	const result = await oauth.completeLink(state, "code-abc");
	assert.deepEqual(result, {
		uKey: "session-key",
		discordUser: { id: "42", username: "Alice D", avatar: "avatar-hash" }
	});
	assert.equal(requests.length, 2);
	assert.match(requests[0].options.body, /grant_type=authorization_code/);
	assert.equal(requests[1].options.headers.Authorization, "Bearer token-789");
	await assert.rejects(oauth.completeLink(state, "code-abc"), /Invalid or expired/);

	const expiredState = oauth.createState("session-key");
	clock += oauth.stateTtlMs + 1;
	assert.equal(oauth.consumeState(expiredState), null);
	assert.equal(oauth.buildResultRedirect("linked"), "https://www.anondraw.com/collab?discord=linked");
	assert.equal(new DiscordOAuth({}).canLink(), false);
});

test("Discord OAuth encrypted state stays opaque and is bound to the initiating browser", async function () {
	const oauth = new DiscordOAuth({
		clientId: "client-123",
		clientSecret: "secret-456",
		stateSecret: "server-side-state-secret",
		redirectUri: "https://direct.anondraw.com:4552/discord/oauth/callback",
		request: async function (url) {
			if (url.endsWith("/oauth2/token")) return { statusCode: 200, data: { access_token: "token" } };
			if (url.endsWith("/users/@me")) return { statusCode: 200, data: { id: "42", username: "alice" } };
			throw new Error("Unexpected URL " + url);
		}
	});
	const startUrl = oauth.startLink("session-key", "browser-binding-a");
	const state = new URL(startUrl).searchParams.get("state");
	assert.match(state, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
	assert.ok(!state.includes("session-key"), "state must not expose the session key to Discord");
	assert.equal(oauth.consumeState(state, "browser-binding-b"), null);
	const entry = oauth.consumeState(state, "browser-binding-a");
	assert.equal(entry.uKey, "session-key");
	const stateParts = state.split(".");
	stateParts[1] = (stateParts[1][0] === "A" ? "B" : "A") + stateParts[1].slice(1);
	const tampered = stateParts.join(".");
	assert.equal(oauth.consumeState(tampered, "browser-binding-a"), null);
	const result = await oauth.completeLink(state, "code-abc", "browser-binding-a");
	assert.equal(result.uKey, "session-key");
	assert.equal(result.discordUser.id, "42");
});

test("player server wires the Discord bot, artwork, OAuth and activity routes", function () {
	const source = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(source, /DiscordArtwork/);
	assert.match(source, /DiscordBot/);
	assert.match(source, /DiscordOAuth/);
	assert.match(source, /parsedUrl\.pathname == "\/discord\/interactions"/);
	assert.match(source, /parsedUrl\.pathname == "\/discord\/oauth\/start"/);
	assert.match(source, /parsedUrl\.pathname == "\/discord\/oauth\/callback"/);
	assert.match(source, /parsedUrl\.pathname == "\/getdiscordlink"/);
	assert.match(source, /parsedUrl\.pathname == "\/unlinkdiscord"/);
	assert.match(source, /announceDiscordArtwork/);
	assert.match(source, /getRandomPublicDrawing/);
	assert.match(source, /playerDatabase\.getProfileData\(userId, null, callback\)/);
	assert.match(source, /getContestOverview: contestManager\.getContestOverview/);
});
