"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const DiscordEvents = require(path.join(root, "src", "server", "playerServer", "scripts", "DiscordEvents.js"));

function makeContest(overrides) {
	return Object.assign({
		id: 5,
		month: 1,
		year: 2027,
		theme: "medieval",
		phase: "entry",
		entryStart: new Date(Date.UTC(2027, 0, 1)),
		entryEnd: new Date(Date.UTC(2027, 0, 21, 23, 59, 59)),
		votingStart: new Date(Date.UTC(2027, 0, 22)),
		votingEnd: new Date(Date.UTC(2027, 0, 27, 23, 59, 59))
	}, overrides || {});
}

test("DiscordWebhook.postWebhook appends wait=true so Discord returns the created message", async function () {
	const fs = require("node:fs");
	const http = require("node:http");
	const vm = require("node:vm");
	const sandbox = { console: console, URL: URL, Buffer: Buffer, module: { exports: {} }, require: require };
	vm.createContext(sandbox);
	const filePath = path.join(root, "src", "server", "playerServer", "scripts", "DiscordWebhook.js");
	vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	const DiscordWebhook = sandbox.module.exports;
	let captured = null;
	const server = http.createServer(function (req, res) {
		const chunks = [];
		req.on("data", function (chunk) { chunks.push(chunk); });
		req.on("end", function () {
			captured = { url: req.url, method: req.method, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
			res.writeHead(200, { "Content-Type": "application/json" });
			res.end(JSON.stringify({ id: "123" }));
		});
	});
	await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
	try {
		const result = await DiscordWebhook.postWebhook("http://127.0.0.1:" + server.address().port + "/webhooks/1/token", { content: "hello" });
		assert.equal(result.statusCode, 200);
		assert.equal(captured.method, "POST");
		assert.equal(captured.url, "/webhooks/1/token?wait=true");
		assert.equal(captured.body.content, "hello");
		assert.deepEqual(captured.body.allowed_mentions, { parse: [] });
	} finally {
		await new Promise(function (resolve) { server.close(resolve); });
	}
});

test("Discord event payloads build safe contest and weekly digest embeds", function () {
	const siteUrl = "https://www.anondraw.com/";
	const entry = DiscordEvents.buildContestPayload(makeContest(), "entry", siteUrl);
	assert.equal(entry.embeds[0].title, "Entries open: AnonDraw January 2027 contest");
	assert.match(entry.embeds[0].description, /Theme: medieval/);
	assert.match(entry.embeds[0].description, /2027-01-21/);
	assert.equal(entry.embeds[0].url, "https://www.anondraw.com/contest");
	assert.deepEqual(entry.allowed_mentions, { parse: [] });
	assert.equal(DiscordEvents.buildContestPayload(makeContest({ phase: "voting" }), "voting", siteUrl).embeds[0].color, 0xfaa61a);
	assert.match(DiscordEvents.buildContestPayload(makeContest({ phase: "voting" }), "voting", siteUrl).embeds[0].description, /Vote for your favorite entries/);
	assert.match(DiscordEvents.buildContestPayload(makeContest({ phase: "finalized" }), "finalized", siteUrl).embeds[0].title, /Contest results/);
	assert.equal(DiscordEvents.buildContestPayload(makeContest({ phase: "between" }), "between", siteUrl), null);

	const digest = DiscordEvents.buildDigestPayload([{
		id: 7,
		userid: 12,
		last_username: "Alice",
		story: "A cat",
		image: "a".repeat(48),
		likeCount: 5,
		commentCount: 2
	}], siteUrl, Date.UTC(2027, 0, 1, 12, 0, 0));
	assert.equal(digest.embeds[0].title, "This week on AnonDraw");
	assert.equal(digest.embeds[0].url, "https://www.anondraw.com/post/7");
	assert.match(digest.embeds[0].description, /Featured artwork: A cat — Alice/);
	assert.equal(digest.embeds[0].image.url, "https://www.anondraw.com/userimages/" + "a".repeat(48) + ".png");
	assert.match(digest.embeds[0].fields[0].value, /5 likes · 2 comments/);
	assert.equal(digest.embeds[0].timestamp, "2027-01-01T12:00:00.000Z");
	assert.equal(DiscordEvents.buildDigestPayload([], siteUrl, 0), null);
});

test("Discord events announce each contest phase once, send weekly digests and retry failures", async function () {
	const state = new Map();
	const sent = [];
	const sinceArgs = [];
	let contest = makeContest();
	let posts = [];
	let now = 1000000;
	let failSend = false;
	const events = new DiscordEvents({
		webhookUrl: "https://example.invalid/webhook",
		siteUrl: "https://www.anondraw.com/",
		pollIntervalMs: 60000,
		contestAnnouncements: true,
		weeklyDigest: true,
		weeklyDigestIntervalMs: 1000,
		now: function () { return now; },
		fetchContest: function (callback) { callback(null, { contest: contest, winners: [] }); },
		getPostsSince: function (since, limit, callback) {
			sinceArgs.push({ since: since, limit: limit });
			callback(null, posts);
		},
		loadState: async function (key) { return state.has(key) ? state.get(key) : null; },
		saveState: async function (key, value) { state.set(key, value); },
		sendWebhook: async function (payload) {
			if (failSend) throw new Error("webhook down");
			sent.push(payload);
		}
	});

	await events.tick();
	assert.equal(sent.length, 1);
	assert.match(sent[0].embeds[0].title, /Entries open/);
	assert.equal(state.get("contest:5:entry"), "1000000");
	assert.equal(state.get("weekly_digest:last"), "1000000");

	await events.tick();
	assert.equal(sent.length, 1);

	contest = makeContest({ phase: "voting" });
	await events.tick();
	assert.equal(sent.length, 2);
	assert.match(sent[1].embeds[0].title, /Voting open/);

	contest = makeContest({ phase: "finalized" });
	await events.tick();
	assert.equal(sent.length, 3);
	assert.match(sent[2].embeds[0].title, /Contest results/);

	now += 1000;
	posts = [{
		id: 7,
		userid: 12,
		last_username: "Alice",
		story: "A cat",
		image: "a".repeat(48),
		likeCount: 5,
		commentCount: 2
	}];
	await events.tick();
	assert.equal(sent.length, 4);
	assert.equal(sent[3].embeds[0].title, "This week on AnonDraw");
	assert.equal(state.get("weekly_digest:last"), "1001000");
	assert.equal(sinceArgs.length, 1);
	assert.equal(sinceArgs[0].since.getTime(), 1000000);
	assert.equal(sinceArgs[0].limit, 5);

	contest = makeContest({ id: 6, phase: "entry" });
	failSend = true;
	await events.tick();
	assert.equal(state.has("contest:6:entry"), false);
	assert.equal(sent.length, 4);
	failSend = false;
	await events.tick();
	assert.equal(state.get("contest:6:entry"), "1001000");
	assert.equal(sent.length, 5);

	now += 1000;
	posts = [];
	await events.tick();
	assert.equal(sent.length, 5);
	assert.equal(state.get("weekly_digest:last"), "1002000");
});

test("Discord events wiring and migration seed are present", function () {
	const fs = require("node:fs");
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(playerserver, /DiscordEvents/);
	assert.match(playerserver, /discordEventsConfig/);
	assert.match(playerserver, /playerDatabase\.getTopPublicDrawingsSince/);
	assert.match(playerserver, /playerDatabase\.getDiscordEventState/);
	assert.match(playerserver, /playerDatabase\.setDiscordEventState/);
	assert.match(playerserver, /discordEvents\.stop\(\)/);
	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_discord_event_state.sql"), "utf8");
	assert.match(migration, /CREATE TABLE IF NOT EXISTS discord_event_state/);
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.match(schema, /CREATE TABLE IF NOT EXISTS discord_event_state/);
	const seed = fs.readFileSync(path.join(root, "data", "start", "schema_migrations.sql"), "utf8");
	assert.match(seed, /20270101_discord_event_state\.sql/);
	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocols, /### 8\.3 Discord event announcements/);
});
