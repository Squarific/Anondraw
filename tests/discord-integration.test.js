"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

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
		timestamp = timestamp || "1700000000";
		const rawBody = typeof payload === "string" ? payload : JSON.stringify(payload);
		const signature = crypto.sign(null, Buffer.from(timestamp + rawBody), keyPair.privateKey).toString("hex");
		return bot.handleInteraction({
			"x-signature-ed25519": signature,
			"x-signature-timestamp": timestamp
		}, rawBody);
	}

	const ping = await signed({ type: 1 });
	assert.deepEqual(ping.body, { type: 1 });

	const invalid = await bot.handleInteraction({
		"x-signature-ed25519": "00".repeat(64),
		"x-signature-timestamp": "1700000000"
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
});
