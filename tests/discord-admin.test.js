"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const DiscordAdminNotifier = require(path.join(root, "src", "server", "playerServer", "scripts", "DiscordAdminNotifier.js"));
const siteUrl = "https://www.anondraw.com/";

test("Discord admin events build safe embeds with links and bounded text", function () {
	const report = DiscordAdminNotifier.buildReportEvent({
		postId: 55,
		reason: "spam @everyone",
		reporterId: 9,
		reporterName: "Alice"
	}, siteUrl);
	assert.equal(report.type, "report");
	assert.equal(report.category, "reports");
	assert.equal(report.title, "New post report on #55");
	assert.equal(report.description, "spam @everyone");
	assert.equal(report.url, "https://www.anondraw.com/post/55");
	assert.equal(report.dedupeKey, "report:55:9");
	assert.equal(report.fields[0].value, "[Post #55](https://www.anondraw.com/post/55)");
	assert.equal(report.fields[1].value, "[Alice](https://www.anondraw.com/profile/9)");

	const reportPayload = DiscordAdminNotifier.buildMessage(report, Date.UTC(2027, 0, 1, 12, 0, 0));
	assert.deepEqual(reportPayload.allowed_mentions, { parse: [] });
	assert.equal(reportPayload.embeds[0].title, "New post report on #55");
	assert.equal(reportPayload.embeds[0].url, "https://www.anondraw.com/post/55");
	assert.equal(reportPayload.embeds[0].color, 0xed4245);
	assert.equal(reportPayload.embeds[0].timestamp, "2027-01-01T12:00:00.000Z");

	const feedback = DiscordAdminNotifier.buildFeedbackEvent({
		id: 12,
		userid: 3,
		username: "Bob",
		title: "Canvas bug",
		body: "x".repeat(5000),
		category: "bug"
	}, siteUrl);
	assert.equal(feedback.category, "feedback");
	assert.equal(feedback.title, "New feedback: Canvas bug");
	assert.equal(feedback.url, "https://www.anondraw.com/feedback#feedback-12");
	assert.equal(feedback.dedupeKey, "feedback:12");
	const feedbackPayload = DiscordAdminNotifier.buildMessage(feedback, 0);
	assert.equal(feedbackPayload.embeds[0].color, 0x5865f2);
	assert.equal(feedbackPayload.embeds[0].description.length, 2000);
	assert.match(feedbackPayload.embeds[0].description, /\.\.\.$/);

	const emote = DiscordAdminNotifier.buildEmoteEvent({
		ownerId: 7,
		ownerName: "Artist",
		name: "Wave",
		width: 64,
		height: 64
	}, siteUrl);
	assert.equal(emote.category, "emotes");
	assert.equal(emote.title, "Custom emote awaiting review");
	assert.equal(emote.url, "https://www.anondraw.com/profile/7");
	assert.equal(emote.fields[0].value, "Wave");
	assert.equal(emote.fields[2].value, "64x64");

	const unsafe = DiscordAdminNotifier.buildMessage({
		type: "test",
		title: "Test",
		url: "javascript:alert(1)"
	}, 0);
	assert.equal(unsafe.embeds[0].url, undefined);
	assert.equal(DiscordAdminNotifier.normalizeUserIds("42, 99 bad 42 123456789012345678901").join(","), "42,99,123456789012345678901");

	const appeal = DiscordAdminNotifier.buildAppealEvent({
		banType: "account",
		banId: 8,
		reason: "Griefing",
		enddate: "2027-01-03T12:30:00.000Z",
		message: "I am sorry"
	}, siteUrl);
	assert.equal(appeal.category, "appeals");
	assert.equal(appeal.title, "New ban appeal (account ban)");
	assert.equal(appeal.dedupeKey, "appeal:account ban:8");
	assert.equal(appeal.url, "https://www.anondraw.com/appeal");
	assert.equal(appeal.description, "I am sorry");
	assert.equal(appeal.fields.find(function (field) { return field.name === "Ban"; }).value, "account ban #8");
	assert.equal(appeal.fields.find(function (field) { return field.name === "Ban ends"; }).value, "2027-01-03 12:30 UTC");
	assert.ok(appeal.fields.find(function (field) { return field.name === "Ban reason"; }));
	assert.equal(JSON.stringify(appeal).includes("token"), false);

	const health = DiscordAdminNotifier.buildHealthEvent({
		status: "down",
		checkedAt: 1234,
		failed: [{ name: "Player server", url: "https://127.0.0.1:4552/getfeedback?limit=1", error: "Request timed out" }]
	}, siteUrl);
	assert.equal(health.type, "health");
	assert.equal(health.category, "health");
	assert.equal(health.title, "AnonDraw health check failed");
	assert.match(health.description, /Player server/);
	assert.equal(health.dedupeKey, "health:down:1234");
	assert.equal(health.fields[0].name, "Player server");
	assert.match(health.fields[0].value, /Request timed out/);
	const recovered = DiscordAdminNotifier.buildHealthEvent({ status: "recovered", checkedAt: 5678, failed: [] }, siteUrl);
	assert.equal(recovered.type, "health_recovered");
	assert.equal(recovered.title, "AnonDraw recovered");
	assert.equal(recovered.dedupeKey, "health:recovered:5678");
});

test("Discord admin notifier DMs recipients, caches channels, dedupes and omits disabled events", async function () {
	const requests = [];
	const logs = [];
	let clock = 1000000;
	const notifier = new DiscordAdminNotifier({
		token: "secret-token",
		userIds: "42, bad, 42",
		apiBase: "https://discord.example/api",
		siteUrl: siteUrl,
		minIntervalMs: 0,
		duplicateWindowMs: 1000,
		now: function () { return clock; },
		logger: { log: function () { logs.push(Array.prototype.join.call(arguments, " ")); } },
		request: async function (url, options) {
			requests.push({ url: url, options: options });
			if (url === "https://discord.example/api/users/@me/channels") {
				assert.equal(options.method, "POST");
				assert.equal(options.headers.Authorization, "Bot secret-token");
				assert.deepEqual(options.body, { recipient_id: "42" });
				return { statusCode: 200, data: { id: "dm-42" } };
			}
			if (url === "https://discord.example/api/channels/dm-42/messages") {
				assert.equal(options.method, "POST");
				assert.equal(options.headers.Authorization, "Bot secret-token");
				assert.deepEqual(options.body.allowed_mentions, { parse: [] });
				return { statusCode: 200, data: { id: "message-" + requests.length } };
			}
			throw new Error("Unexpected URL " + url);
		}
	});

	assert.equal(notifier.canNotify(), true);
	assert.deepEqual(Array.from(notifier.userIds), ["42"]);

	const first = await notifier.notifyReport({
		postId: 55,
		reason: "spam",
		reporterId: 9,
		reporterName: "Alice"
	});
	assert.deepEqual(first, { skipped: false, sent: 1, failed: 0 });
	assert.equal(requests.length, 2);
	assert.equal(requests[0].url, "https://discord.example/api/users/@me/channels");
	assert.equal(requests[1].url, "https://discord.example/api/channels/dm-42/messages");
	assert.equal(requests[1].options.body.embeds[0].title, "New post report on #55");

	const duplicate = await notifier.notifyReport({
		postId: 55,
		reason: "changed reason",
		reporterId: 9,
		reporterName: "Alice"
	});
	assert.equal(duplicate.skipped, true);
	assert.equal(duplicate.reason, "duplicate");
	assert.equal(requests.length, 2);

	clock += 1001;
	const second = await notifier.notifyFeedback({
		id: 5,
		userid: 3,
		username: "Bob",
		title: "Idea",
		body: "Add something",
		category: "feature"
	});
	assert.deepEqual(second, { skipped: false, sent: 1, failed: 0 });
	assert.equal(requests.length, 3);
	assert.equal(requests[2].url, "https://discord.example/api/channels/dm-42/messages");
	assert.equal(requests[2].options.body.embeds[0].title, "New feedback: Idea");

	const disabled = new DiscordAdminNotifier({
		token: "secret-token",
		userIds: ["42"],
		events: { reports: false },
		request: async function () { throw new Error("should not send"); }
	});
	const skipped = await disabled.notifyReport({ postId: 1, reporterId: 2 });
	assert.equal(skipped.skipped, true);
	assert.equal(skipped.reason, "disabled");
	assert.equal(logs.join("\n").includes("secret-token"), false);
	assert.equal(new DiscordAdminNotifier({ token: "", userIds: ["42"] }).canNotify(), false);
	assert.equal(new DiscordAdminNotifier({ token: "x", userIds: "bad" }).canNotify(), false);
});

test("Discord admin notifier handles failures, stale DM channels and serialized intervals", async function () {
	const logs = [];
	const failing = new DiscordAdminNotifier({
		token: "secret-token",
		userIds: ["42"],
		apiBase: "https://discord.example/api",
		minIntervalMs: 0,
		logger: { log: function () { logs.push(Array.prototype.join.call(arguments, " ")); } },
		request: async function () {
			const err = new Error("Request returned HTTP 403: Forbidden");
			err.statusCode = 403;
			throw err;
		}
	});
	const failed = await failing.notifyEmote({ ownerId: 7, name: "Wave" });
	assert.deepEqual(failed, { skipped: false, sent: 0, failed: 1 });
	assert.match(logs.join("\n"), /\[DISCORD ADMIN\] Could not DM admin for emote/);
	assert.equal(logs.join("\n").includes("secret-token"), false);

	const channelRequests = [];
	let dm1MessageAttempts = 0;
	const stale = new DiscordAdminNotifier({
		token: "secret-token",
		userIds: ["42"],
		apiBase: "https://discord.example/api",
		minIntervalMs: 0,
		duplicateWindowMs: 0,
		request: async function (url, options) {
			channelRequests.push(url);
			if (url === "https://discord.example/api/users/@me/channels") {
				const count = channelRequests.filter(function (entry) { return entry.endsWith("/users/@me/channels"); }).length;
				return { statusCode: 200, data: { id: "dm-" + count } };
			}
			if (url === "https://discord.example/api/channels/dm-1/messages") {
				dm1MessageAttempts++;
				if (dm1MessageAttempts > 1) {
					const err = new Error("Request returned HTTP 404: Unknown Channel");
					err.statusCode = 404;
					throw err;
				}
			}
			return { statusCode: 200, data: { id: "ok" } };
		}
	});
	await stale.notifyTest();
	const retried = await stale.notifyFeedback({ id: 6, userid: 1, username: "A", title: "B", body: "C" });
	assert.deepEqual(retried, { skipped: false, sent: 1, failed: 0 });
	assert.deepEqual(channelRequests, [
		"https://discord.example/api/users/@me/channels",
		"https://discord.example/api/channels/dm-1/messages",
		"https://discord.example/api/channels/dm-1/messages",
		"https://discord.example/api/users/@me/channels",
		"https://discord.example/api/channels/dm-2/messages"
	]);

	let clock = 1000000;
	const sleeps = [];
	const limited = new DiscordAdminNotifier({
		token: "secret-token",
		userIds: ["42"],
		apiBase: "https://discord.example/api",
		minIntervalMs: 1000,
		duplicateWindowMs: 0,
		now: function () { return clock; },
		sleep: async function (ms) {
			sleeps.push(ms);
			clock += ms;
		},
		request: async function (url) {
			if (url.endsWith("/users/@me/channels")) return { statusCode: 200, data: { id: "dm-42" } };
			return { statusCode: 200, data: { id: "ok" } };
		}
	});
	await Promise.all([
		limited.notifyFeedback({ id: 1, userid: 1, username: "A", title: "One", body: "Body" }),
		limited.notifyFeedback({ id: 2, userid: 1, username: "A", title: "Two", body: "Body" })
	]);
	assert.deepEqual(sleeps, [1000]);
});

test("player server config and docs wire Discord admin DM alerts", function () {
	const config = JSON.parse(fs.readFileSync(path.join(root, "src", "common", "configs", "config.json"), "utf8"));
	assert.equal(config.discord.admin.enabled, false);
	assert.equal(config.discord.admin.botToken, "");
	assert.deepEqual(config.discord.admin.userIds, []);
	assert.deepEqual(config.discord.admin.events, { reports: true, feedback: true, emotes: true, appeals: true, health: true });

	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(playerserver, /DiscordAdminNotifier/);
	assert.match(playerserver, /discordAdminConfig/);
	assert.match(playerserver, /ANONDRAW_DISCORD_ADMIN_BOT_TOKEN/);
	assert.match(playerserver, /ANONDRAW_DISCORD_ADMIN_USER_IDS/);
	assert.match(playerserver, /discordAdmin\.notifyReport/);
	assert.match(playerserver, /discordAdmin\.notifyFeedback/);
	assert.match(playerserver, /discordAdmin\.notifyEmote/);
	assert.match(playerserver, /discordAdmin\.notifyAppeal/);
	const healthScript = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "discordHealthCheck.js"), "utf8");
	assert.match(healthScript, /notifier\.notifyHealth/);

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocols, /### 8\.7 Discord admin DM alerts/);
	assert.match(protocols, /discord\.admin\.botToken/);
	const readme = fs.readFileSync(path.join(root, "docs", "README.md"), "utf8");
	assert.match(readme, /discord\.admin\.botToken/);
});
