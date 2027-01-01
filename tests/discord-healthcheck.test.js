"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const Health = require(path.join(root, "src", "server", "playerServer", "scripts", "discordHealthCheck.js"));

function createHarness() {
	const state = { value: null };
	const notifications = [];
	const requests = [];
	let failUrls = {};
	let failNotifications = false;
	const notifier = {
		notifyHealth: async function (info) {
			if (failNotifications) return { skipped: false, sent: 0, failed: 1 };
			notifications.push(info);
			return { skipped: false, sent: 1, failed: 0 };
		}
	};
	const options = {
		checks: [
			{ name: "Website", url: "https://example.test/", rejectUnauthorized: true },
			{ name: "Player", url: "https://127.0.0.1:4552/health", rejectUnauthorized: false }
		],
		notifier: notifier,
		now: function () { return 1700000000000; },
		request: async function (url, requestOptions) {
			requests.push({ url: url, options: requestOptions });
			if (failUrls[url]) throw new Error(failUrls[url]);
			return { statusCode: 200, data: {} };
		},
		loadState: async function () { return state.value ? Object.assign({}, state.value) : null; },
		saveState: async function (next) { state.value = Object.assign({}, next); }
	};
	return {
		options: options,
		state: state,
		notifications: notifications,
		requests: requests,
		setFail: function (url, message) {
			if (message) failUrls[url] = message;
			else delete failUrls[url];
		},
		setFailNotifications: function (value) { failNotifications = value; }
	};
}

test("Discord health check alerts once on failure, stays quiet while down and alerts on recovery", async function () {
	const harness = createHarness();
	let result = await Health.runHealthCheck(harness.options);
	assert.equal(result.status, "healthy");
	assert.equal(result.alerted, false);
	assert.equal(harness.notifications.length, 0);
	assert.equal(harness.state.value.status, "healthy");
	assert.equal(harness.requests[0].options.rejectUnauthorized, true);
	assert.equal(harness.requests[1].options.rejectUnauthorized, false);
	assert.equal(harness.requests[0].options.timeoutMs, 10000);

	harness.setFail("https://127.0.0.1:4552/health", "Request timed out");
	result = await Health.runHealthCheck(harness.options);
	assert.equal(result.status, "down");
	assert.equal(result.alerted, true);
	assert.equal(result.failed.length, 1);
	assert.equal(harness.notifications.length, 1);
	assert.equal(harness.notifications[0].status, "down");
	assert.equal(harness.notifications[0].failed[0].name, "Player");
	assert.equal(harness.state.value.status, "down");
	assert.equal(harness.state.value.since, 1700000000000);

	result = await Health.runHealthCheck(harness.options);
	assert.equal(result.status, "down");
	assert.equal(result.alerted, false);
	assert.equal(harness.notifications.length, 1, "still-down checks do not re-alert");

	harness.setFailNotifications(true);
	harness.setFail("https://127.0.0.1:4552/health", "");
	result = await Health.runHealthCheck(harness.options);
	assert.equal(result.status, "healthy");
	assert.equal(result.alerted, false);
	assert.equal(harness.state.value.status, "down", "recovery state waits for the recovery DM to send");
	harness.setFailNotifications(false);
	result = await Health.runHealthCheck(harness.options);
	assert.equal(result.status, "healthy");
	assert.equal(result.alerted, true);
	assert.equal(result.recovered, true);
	assert.equal(harness.notifications.length, 2);
	assert.equal(harness.notifications[1].status, "recovered");
	assert.equal(harness.state.value.status, "healthy");

	harness.setFail("https://example.test/", "HTTP 503");
	harness.state.value = { status: "healthy" };
	harness.setFailNotifications(true);
	result = await Health.runHealthCheck(harness.options);
	assert.equal(result.status, "down");
	assert.equal(result.alerted, false);
	assert.equal(harness.state.value.status, "healthy", "failed down DM is retried next run");
});

test("Discord health check configuration and scripts are wired", function () {
	const fs = require("node:fs");
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(playerserver, /DiscordEvents/);
	const packageConfig = JSON.parse(fs.readFileSync(path.join(root, "src", "common", "configs", "config.json"), "utf8"));
	assert.equal(packageConfig.discord.events.enabled, false);
	assert.equal(packageConfig.discord.events.webhookUrl, "");
	assert.equal(packageConfig.discord.admin.events.health, true);
	const healthSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "discordHealthCheck.js"), "utf8");
	assert.match(healthSource, /https:\/\/www\.anondraw\.com\//);
	assert.match(healthSource, /127\.0\.0\.1:4552/);
	assert.match(healthSource, /127\.0\.0\.1:3552/);
	const docs = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(docs, /discordHealthCheck\.js/);
	const normalized = Health.normalizeConfiguredChecks([{ name: "Custom", url: "https://example.test/status", rejectUnauthorized: false }, { url: "javascript:bad" }]);
	assert.deepEqual(normalized, [{ name: "Custom", url: "https://example.test/status", rejectUnauthorized: false }]);
	assert.equal(Health.normalizeConfiguredChecks([]), null);
});
