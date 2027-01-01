"use strict";

const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const DiscordActivity = require(path.join(root, "src", "server", "playerServer", "scripts", "DiscordActivity.js"));

const SIX_HOURS = 6 * 60 * 60 * 1000;

function createStore(initial) {
	let state = initial ? Object.assign({}, initial) : null;
	const saves = [];
	return {
		saves: saves,
		get state() { return state; },
		loadState: async function () {
			return state ? Object.assign({}, state) : null;
		},
		saveState: async function (next) {
			state = Object.assign({}, next);
			saves.push(Object.assign({}, next));
		}
	};
}

function createActivity(options) {
	options = options || {};
	const store = options.store || createStore({ active: false, pending: false, lastAnnouncedAt: null });
	let rooms = options.rooms || {};
	let activityData = options.activity || {};
	let clock = options.now || 0;
	const sent = [];
	const logs = [];
	const attempts = options.attempts || { count: 0 };
	const activity = new DiscordActivity({
		webhookUrl: "https://example.invalid/webhook",
		siteUrl: "https://www.anondraw.com/",
		minPlayersInRoom: options.minPlayersInRoom || 2,
		minDrawingDurationMs: options.minDrawingDurationMs !== undefined ? options.minDrawingDurationMs : 60000,
		drawingActiveTimeoutMs: options.drawingActiveTimeoutMs !== undefined ? options.drawingActiveTimeoutMs : 45000,
		pollIntervalMs: 60000,
		confirmPolls: 2,
		minCooldownMs: SIX_HOURS,
		now: function () { return clock; },
		logger: { log: function () { logs.push(Array.from(arguments).join(" ")); } },
		fetchStatus: options.fetchStatus || async function () {
			return { rooms: rooms, activity: activityData };
		},
		sendWebhook: async function (content) {
			attempts.count++;
			if (options.failWebhook && options.failWebhook(attempts.count)) {
				throw new Error("webhook down");
			}
			sent.push(content);
		},
		loadState: store.loadState,
		saveState: store.saveState
	});
	return {
		activity: activity,
		attempts: attempts,
		sent: sent,
		logs: logs,
		store: store,
		setRooms: function (next) { rooms = next; },
		setActivity: function (next) { activityData = next || {}; },
		setNow: function (next) { clock = next; }
	};
}

async function pollMany(env, rooms, times, now) {
	for (let k = 0; k < times; k++) {
		if (now !== undefined) env.setNow(now);
		env.setRooms(rooms);
		await env.activity.tick();
	}
}

test("countActivePlayers sums public drawing rooms and ignores private/game rooms", function () {
	const count = DiscordActivity.countActivePlayers({
		main: 2,
		member_main: 1,
		user_5: 3,
		private_abc: 5,
		private_game_xyz: 2,
		game_abc: 4,
		empty: 0
	});
	assert.equal(count, 6);
	assert.equal(DiscordActivity.countActivePlayers(null), 0);
	assert.equal(DiscordActivity.countActivePlayers([]), 0);
});

test("first start baselines current activity without announcing", async function () {
	const store = createStore(null);
	const env = createActivity({
		store: store,
		rooms: { main: 3 },
		now: 1000
	});

	await env.activity.tick();
	assert.equal(env.sent.length, 0);
	assert.deepEqual(store.state, { active: true, pending: false, lastAnnouncedAt: null });

	await pollMany(env, { main: 3 }, 2, 2000);
	assert.equal(env.sent.length, 0);
});

test("announces a confirmed dead to active transition once and stays quiet while active", async function () {
	const env = createActivity({ now: 1000 });

	await pollMany(env, { main: 2 }, 1, 1000);
	assert.equal(env.sent.length, 0);
	assert.equal(env.store.state.active, false);

	await pollMany(env, { main: 2 }, 1, 2000);
	assert.equal(env.sent.length, 1);
	assert.match(env.sent[0], /Drawing is happening on the shared AnonDraw canvas right now/);
	assert.match(env.sent[0], /open it, pick a brush and add a stroke/);
	assert.match(env.sent[0], /https:\/\/www\.anondraw\.com\/collab$/);
	assert.deepEqual(env.store.state, { active: true, pending: false, lastAnnouncedAt: 2000 });

	await pollMany(env, { main: 12 }, 5, 10000);
	assert.equal(env.sent.length, 1);
});

test("single idle player and players split across rooms do not qualify", async function () {
	const env = createActivity({ now: 0 });

	await pollMany(env, { main: 1 }, 3, 0);
	assert.equal(env.sent.length, 0);
	assert.equal(env.store.state.active, false);

	await pollMany(env, { main: 1, user_5: 1 }, 3, 1000);
	assert.equal(env.sent.length, 0);
	assert.equal(env.store.state.active, false);

	// Game and private rooms are never counted.
	await pollMany(env, { game_abc: 3, private_abc: 3, private_game_abc: 3 }, 3, 2000);
	assert.equal(env.sent.length, 0);
	assert.equal(env.store.state.active, false);
});

test("sustained drawing by one player qualifies but a brief stroke does not", async function () {
	const env = createActivity({ now: 0 });

	env.setActivity({ main: { drawingSince: 0, lastDrawingAt: 5000 } });
	await pollMany(env, { main: 1 }, 3, 5000);
	assert.equal(env.sent.length, 0);
	assert.equal(env.store.state.active, false);

	env.setActivity({ main: { drawingSince: 0, lastDrawingAt: 60000 } });
	await pollMany(env, { main: 1 }, 1, 60000);
	assert.equal(env.sent.length, 0);
	assert.equal(env.store.state.active, false);

	env.setActivity({ main: { drawingSince: 0, lastDrawingAt: 120000 } });
	await pollMany(env, { main: 1 }, 1, 120000);
	assert.equal(env.sent.length, 1);
	assert.equal(env.store.state.active, true);

	// Activity that stopped long ago is ignored once it falls out of the freshness window.
	await pollMany(env, { main: 0 }, 2, 180000);
	env.setActivity({ main: { drawingSince: 0, lastDrawingAt: 120000 } });
	await pollMany(env, { main: 1 }, 3, 200000);
	assert.equal(env.sent.length, 1);
	assert.equal(env.store.state.active, false);
});

test("cooldown defers a new active wave and drops it if activity ends first", async function () {
	const env = createActivity({ now: 0 });

	await pollMany(env, { main: 2 }, 2, 0);
	assert.equal(env.sent.length, 1);

	await pollMany(env, { main: 0 }, 2, 1000);
	assert.equal(env.store.state.active, false);

	// New active wave starts during the six-hour cooldown.
	await pollMany(env, { main: 2 }, 2, 60 * 60 * 1000);
	assert.equal(env.store.state.active, true);
	assert.equal(env.store.state.pending, true);
	assert.equal(env.sent.length, 1);

	await pollMany(env, { main: 2 }, 1, SIX_HOURS - 1);
	assert.equal(env.sent.length, 1);

	await pollMany(env, { main: 2 }, 1, SIX_HOURS);
	assert.equal(env.sent.length, 2);
	assert.equal(env.store.state.pending, false);
	assert.equal(env.store.state.lastAnnouncedAt, SIX_HOURS);

	// A wave that dies before cooldown expires is dropped and not sent later.
	await pollMany(env, { main: 0 }, 2, SIX_HOURS + 1000);
	await pollMany(env, { main: 2 }, 2, SIX_HOURS + 60 * 60 * 1000);
	assert.equal(env.store.state.pending, true);
	assert.equal(env.sent.length, 2);

	await pollMany(env, { main: 0 }, 2, SIX_HOURS + 2 * 60 * 60 * 1000);
	assert.equal(env.store.state.pending, false);
	await pollMany(env, { main: 0 }, 2, 2 * SIX_HOURS);
	assert.equal(env.sent.length, 2);
});

test("hysteresis ignores brief gaps and brief joins", async function () {
	const env = createActivity({ now: 0 });

	// A brief join while inactive is not a transition.
	await pollMany(env, { main: 2 }, 1, 0);
	await pollMany(env, { main: 0 }, 1, 1000);
	assert.equal(env.sent.length, 0);
	assert.equal(env.store.state.active, false);

	// Transition to active and announce.
	await pollMany(env, { main: 2 }, 2, 2000);
	assert.equal(env.sent.length, 1);

	// A single empty poll does not count as a dead moment.
	await pollMany(env, { main: 0 }, 1, 3000);
	await pollMany(env, { main: 2 }, 1, 4000);
	assert.equal(env.store.state.active, true);
	assert.equal(env.store.state.pending, false);

	// No new dead -> active transition occurred, so no duplicate announcement.
	await pollMany(env, { main: 2 }, 2, 5000);
	assert.equal(env.sent.length, 1);
});

test("failed webhook stays pending and is retried on the next poll", async function () {
	const env = createActivity({
		now: 1000,
		failWebhook: function (attempt) { return attempt === 1; }
	});

	await pollMany(env, { main: 2 }, 2, 1000);
	assert.equal(env.attempts.count, 1);
	assert.equal(env.sent.length, 0);
	assert.equal(env.store.state.pending, true);

	await pollMany(env, { main: 2 }, 1, 2000);
	assert.equal(env.attempts.count, 2);
	assert.equal(env.sent.length, 1);
	assert.equal(env.store.state.pending, false);
	assert.equal(env.store.state.lastAnnouncedAt, 2000);
});

test("persisted state prevents duplicate announcements across restarts", async function () {
	const store = createStore({ active: false, pending: false, lastAnnouncedAt: null });
	const first = createActivity({ store: store, now: 0 });
	await pollMany(first, { main: 2 }, 2, 0);
	assert.equal(first.sent.length, 1);
	assert.deepEqual(store.state, { active: true, pending: false, lastAnnouncedAt: 0 });

	const second = createActivity({ store: store, now: 1000 });
	await pollMany(second, { main: 2 }, 3, 1000);
	assert.equal(second.sent.length, 0);
	assert.equal(second.store.state.active, true);
});

test("tick catches fetch errors without leaving the notifier stuck", async function () {
	let shouldFail = true;
	const logs = [];
	const store = createStore({ active: false, pending: false, lastAnnouncedAt: null });
	const sent = [];
	const activity = new DiscordActivity({
		webhookUrl: "https://example.invalid/webhook",
		pollIntervalMs: 60000,
		confirmPolls: 2,
		minCooldownMs: SIX_HOURS,
		now: function () { return 1000; },
		logger: { log: function () { logs.push(Array.from(arguments).join(" ")); } },
		fetchStatus: async function () {
			if (shouldFail) throw new Error("load balancer down");
			return { rooms: { main: 2 }, activity: {} };
		},
		sendWebhook: async function (content) { sent.push(content); },
		loadState: store.loadState,
		saveState: store.saveState
	});

	await activity.tick();
	assert.equal(logs.length, 1);
	assert.match(logs[0], /load balancer down/);

	shouldFail = false;
	await activity.tick();
	await activity.tick();
	assert.equal(sent.length, 1);
});

test("buildMessage points the CTA at the shared collaboration canvas", function () {
	const message = DiscordActivity.buildMessage("https://example.com/");
	assert.match(message, /shared AnonDraw canvas/);
	assert.match(message, /pick a brush and add a stroke/);
	assert.match(message, /https:\/\/example\.com\/collab$/);
	assert.match(
		DiscordActivity.buildMessage("https://example.com/collab"),
		/https:\/\/example\.com\/collab$/
	);
});

test("default webhook posts mention-safe JSON", async function () {
	let request = null;
	const server = http.createServer(function (req, res) {
		const chunks = [];
		req.on("data", function (chunk) { chunks.push(chunk); });
		req.on("end", function () {
			request = {
				method: req.method,
				url: req.url,
				headers: req.headers,
				body: JSON.parse(Buffer.concat(chunks).toString("utf8"))
			};
			res.writeHead(204);
			res.end();
		});
	});
	await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
	const port = server.address().port;

	try {
		const activity = new DiscordActivity({
			webhookUrl: "http://127.0.0.1:" + port + "/webhook/test"
		});
		await activity.sendWebhook("People are drawing");
		assert.equal(request.method, "POST");
		assert.equal(request.url, "/webhook/test");
		assert.match(request.headers["content-type"], /application\/json/);
		assert.deepEqual(request.body, {
			content: "People are drawing",
			allowed_mentions: { parse: [] }
		});
	} finally {
		await new Promise(function (resolve) { server.close(resolve); });
	}
});

test("default webhook rejects non-success responses without leaking the URL", async function () {
	const server = http.createServer(function (req, res) {
		req.resume();
		req.on("end", function () {
			res.writeHead(500, { "Content-Type": "text/plain" });
			res.end("upstream failure");
		});
	});
	await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
	const port = server.address().port;
	const secretPath = "/webhook/secret-token";

	try {
		const activity = new DiscordActivity({
			webhookUrl: "http://127.0.0.1:" + port + secretPath
		});
		await assert.rejects(
			activity.sendWebhook("hello"),
			function (err) {
				assert.match(err.message, /HTTP 500/);
				assert.doesNotMatch(err.message, /secret-token/);
				return true;
			}
		);
	} finally {
		await new Promise(function (resolve) { server.close(resolve); });
	}
});
