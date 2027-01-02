"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const Analytics = require(path.join(root, "src", "server", "playerServer", "scripts", "Analytics.js"));

function loadPlayerDatabase() {
	const sandbox = {
		console: console,
		Buffer: Buffer,
		module: { exports: {} },
		require: function (name) {
			if (name === "crypto-js/sha256") {
				return function () { return { toString: function () { return ""; } }; };
			}
			if (name === "crypto") {
				return {
					createHash: function () {
						return { update: function () { return this; }, digest: function () { return ""; } };
					},
					randomBytes: function () { return Buffer.alloc(16); }
				};
			}
			if (name === "./Analytics.js") return Analytics;
			throw new Error("Unexpected require: " + name);
		}
	};
	vm.createContext(sandbox);
	const filePath = path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js");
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

function loadClientAnalytics(sendBeacon, extraWindow) {
	const windowObject = Object.assign({
		location: { pathname: "/gallery", hostname: "www.anondraw.com" },
		document: { referrer: "https://www.google.com/search?q=draw+online" },
		navigator: { sendBeacon: sendBeacon }
	}, extraWindow || {});
	const sandbox = { window: windowObject, console: console };
	vm.createContext(sandbox);
	const filePath = path.join(root, "src", "client", "src", "scripts", "Analytics.js");
	vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	return windowObject;
}

test("analytics normalizes routes, referrer buckets, event names and day ranges", function () {
	assert.equal(Analytics.normalizePath("/"), "/");
	assert.equal(Analytics.normalizePath("/gallery?utm=1#top"), "/gallery");
	assert.equal(Analytics.normalizePath("https://www.anondraw.com/post/123?x=1"), "/post/:id");
	assert.equal(Analytics.normalizePath("/profile/42/"), "/profile/:id");
	assert.equal(Analytics.normalizePath("/allentries/4/2022"), "/allentries/:month/:year");
	assert.equal(Analytics.normalizePath("/invite/private_abc"), "/invite/:room");
	assert.equal(Analytics.normalizePath("/messages/12/alice"), "/messages/:id/:name");
	assert.equal(Analytics.normalizePath("/guides/how-to-draw-on-a-tablet"), "/guides/how-to-draw-on-a-tablet");
	assert.equal(Analytics.normalizePath("/unexpected/path?x=1"), "other");
	assert.equal(Analytics.normalizePath(""), "");

	assert.equal(Analytics.classifyReferrer("www.google.com"), "search:google");
	assert.equal(Analytics.classifyReferrer("https://www.bing.com/search?q=draw"), "search:bing");
	assert.equal(Analytics.classifyReferrer("www.reddit.com"), "social:reddit");
	assert.equal(Analytics.classifyReferrer("news.ycombinator.com"), "referral:hn");
	assert.equal(Analytics.classifyReferrer("github.com"), "referral:github");
	assert.equal(Analytics.classifyReferrer("example.org"), "referral:other");
	assert.equal(Analytics.classifyReferrer("www.anondraw.com"), "");
	assert.equal(Analytics.classifyReferrer(""), "");

	assert.equal(Analytics.normalizeEvent(" Conversion "), "conversion");
	assert.equal(Analytics.normalizeEvent("Foo Bar!!"), "foo_bar");
	assert.equal(Analytics.normalizeEvent(""), "");
	assert.ok(Analytics.normalizeEvent("x".repeat(200)).length <= Analytics.MAX_EVENT_LENGTH);

	assert.equal(Analytics.normalizeDays(0), 30);
	assert.equal(Analytics.normalizeDays("999"), 365);
	assert.equal(Analytics.normalizeDays(7), 7);
	assert.equal(Analytics.getSinceDay(30, new Date("2027-01-31T12:00:00.000Z")), "2027-01-02");
});

test("aggregateEvents produces daily aggregate rows and caps batches", function () {
	const now = new Date("2027-01-01T12:34:56.000Z");
	const rows = Analytics.aggregateEvents([
		{ type: "pageview", path: "/gallery?x=1", referrerHost: "www.google.com" },
		{ type: "pageview", path: "/post/123" },
		{ type: "pageview", path: "/unknown" },
		{ type: "event", name: "conversion:register" },
		{ type: "event", name: "share:room" },
		{ type: "event", name: "share:room" },
		{ type: "bogus", path: "/" },
		null,
		{ type: "event", name: "" }
	], now);
	const byKey = {};
	for (const row of rows) {
		assert.equal(row.day, "2027-01-01");
		byKey[row.metric + "|" + row.dimension] = row.count;
	}
	assert.equal(byKey["pageview|/gallery"], 1);
	assert.equal(byKey["pageview|/post/:id"], 1);
	assert.equal(byKey["pageview|other"], 1);
	assert.equal(byKey["traffic_source|search:google"], 1);
	assert.equal(byKey["event|conversion:register"], 1);
	assert.equal(byKey["event|share:room"], 2);
	assert.equal(Object.keys(byKey).length, 6);
	assert.deepEqual(Array.from(Analytics.aggregateEvents(null)), []);

	const many = [];
	for (let k = 0; k < 80; k++) many.push({ type: "event", name: "event:" + (k % 3) });
	const capped = Analytics.aggregateEvents(many, now);
	const total = capped.reduce(function (sum, row) { return sum + row.count; }, 0);
	assert.equal(total, Analytics.MAX_EVENTS_PER_BATCH);
});

test("PlayerDatabase stores aggregate analytics and reads summarized rows", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("INSERT INTO analytics_daily") === 0) {
			callback(null, { affectedRows: args[0].length });
		} else if (sql.indexOf("SELECT metric, dimension, SUM(count)") === 0) {
			callback(null, [
				{ metric: "pageview", dimension: "/gallery", count: "12" },
				{ metric: "event", dimension: "conversion:register", count: 3 }
			]);
		} else {
			callback(new Error("unexpected sql: " + sql));
		}
	});
	const pd = new PlayerDatabase(db);
	let trackErr = "unset";
	pd.trackAnalytics([
		{ type: "pageview", path: "/gallery", referrerHost: "www.google.com" },
		{ type: "event", name: "conversion:register" }
	], function (err) { trackErr = err; });
	assert.equal(trackErr, null);
	assert.equal(db.calls.length, 1);
	assert.match(db.calls[0].sql, /ON DUPLICATE KEY UPDATE count = count \+ VALUES\(count\)/);
	const inserted = db.calls[0].args[0];
	assert.equal(inserted.length, 3);
	assert.ok(inserted.some(function (row) { return row[1] === "pageview" && row[2] === "/gallery" && row[3] === 1; }));
	assert.ok(inserted.some(function (row) { return row[1] === "traffic_source" && row[2] === "search:google"; }));
	assert.ok(inserted.some(function (row) { return row[1] === "event" && row[2] === "conversion:register"; }));

	let rows = null;
	let summaryErr = "unset";
	pd.getAnalyticsSummary("30", function (err, data) { summaryErr = err; rows = data; });
	assert.equal(summaryErr, null);
	assert.match(db.calls[1].sql, /SUM\(count\) AS count/);
	assert.match(db.calls[1].sql, /GROUP BY metric, dimension/);
	assert.match(db.calls[1].args[0], /^\d{4}-\d{2}-\d{2}$/);
	assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
		{ metric: "pageview", dimension: "/gallery", count: 12 },
		{ metric: "event", dimension: "conversion:register", count: 3 }
	]);

	let emptyErr = "unset";
	pd.trackAnalytics([{ type: "bogus" }], function (err) { emptyErr = err; });
	assert.equal(emptyErr, null);
	assert.equal(db.calls.length, 2);
});

test("analytics builds daily chart series and merges live connection summaries", function () {
	const series = Analytics.buildDailySeries([
		{ day: "2027-01-01", metric: "pageview", dimension: "/gallery", count: 2 },
		{ day: "2027-01-02", metric: "pageview", dimension: "/gallery", count: 3 },
		{ day: "2027-01-02", metric: "event", dimension: "conversion:register", count: 1 },
		{ day: "2027-01-02", metric: "event", dimension: "share:room", count: 4 },
		{ day: "2027-01-02", metric: "traffic_source", dimension: "search:google", count: 9 },
		{ day: "2026-12-20", metric: "pageview", dimension: "/", count: 99 }
	], 3, new Date("2027-01-03T12:00:00.000Z"));
	assert.deepEqual(JSON.parse(JSON.stringify(series)), [
		{ day: "2027-01-01", pageviews: 2, events: 0, conversions: 0 },
		{ day: "2027-01-02", pageviews: 3, events: 5, conversions: 1 },
		{ day: "2027-01-03", pageviews: 0, events: 0, conversions: 0 }
	]);

	const merged = Analytics.mergeConnectionSnapshots([
		{
			activeSockets: 2,
			activeRooms: 1,
			uniqueIps: 1,
			uniqueAccounts: 1,
			guestSockets: 1,
			authenticatedSockets: 1,
			accounts: [{ id: "7", name: "alice" }],
			ips: [{
				ip: "1.2.3.4",
				connections: 2,
				authenticated: 1,
				guests: 1,
				accounts: [{ id: "7", name: "alice" }],
				rooms: [{ room: "main", connections: 2 }],
				earliestConnectedAt: 100,
				secret: "ignored"
			}],
			rooms: [{ room: "main", sockets: 2, accounts: 1, guests: 1, uniqueIps: 1 }]
		},
		{
			activeSockets: 1,
			activeRooms: 1,
			uniqueIps: 1,
			uniqueAccounts: 1,
			guestSockets: 0,
			authenticatedSockets: 1,
			accounts: [{ id: "8", name: "bob" }],
			ips: [{
				ip: "1.2.3.4",
				connections: 1,
				authenticated: 1,
				guests: 0,
				accounts: [{ id: "8", name: "bob" }],
				rooms: [{ room: "main", connections: 1 }],
				earliestConnectedAt: 50
			}],
			rooms: [{ room: "main", sockets: 1, accounts: 1, guests: 0, uniqueIps: 1 }]
		}
	]);
	assert.equal(merged.activeSockets, 3);
	assert.equal(merged.activeRooms, 1);
	assert.equal(merged.uniqueIps, 1);
	assert.equal(merged.uniqueAccounts, 2);
	assert.equal(merged.ips.length, 1);
	assert.equal(merged.ips[0].connections, 3);
	assert.equal(merged.ips[0].accounts.length, 2);
	assert.equal(merged.ips[0].earliestConnectedAt, 50);
	assert.equal(merged.rooms[0].sockets, 3);
	assert.equal(Object.prototype.hasOwnProperty.call(merged.ips[0], "secret"), false);

	const live = Analytics.buildLiveIpRows(merged, [
		{ userId: 8, username: "bob", ip: "1.2.3.4", lastSeenAt: 500 },
		{ userId: 9, username: "carol", ip: "5.6.7.8", lastSeenAt: 600 },
		{ userId: 9, username: "carol", ip: "", lastSeenAt: 700 }
	]);
	assert.equal(live.uniqueIps, 2);
	assert.equal(live.uniqueAccounts, 3);
	const byIp = {};
	for (const row of live.ips) byIp[row.ip] = row;
	assert.equal(byIp["1.2.3.4"].sockets, 3);
	assert.equal(byIp["1.2.3.4"].sessions, 1);
	assert.equal(byIp["1.2.3.4"].lastSeenAt, 500);
	assert.equal(byIp["5.6.7.8"].sessions, 1);
	assert.equal(byIp["5.6.7.8"].accounts[0].name, "carol");
});

test("PlayerDatabase loads daily analytics, site totals and active session metadata", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT DATE_FORMAT") === 0) {
			callback(null, [
				{ day: "2027-01-02", metric: "pageview", dimension: "/gallery", count: "4" }
			]);
		} else if (sql.indexOf("AS totalAccounts") !== -1) {
			callback(null, [{
				totalAccounts: "100",
				activeAccounts30d: "12",
				publishedDrawings: "40",
				newDrawings30d: "5",
				contestEntries: "6",
				storedSessions: "20",
				activeSessions: "4",
				activeSessionAccounts: "3",
				sessionsSeen30d: "14",
				accountsSeen30d: "9",
				activeSessionIps: "2"
			}]);
		} else if (sql.indexOf("FROM user_sessions us LEFT JOIN users") !== -1) {
			callback(null, [{
				user_id: 7,
				last_username: "alice",
				ip: "1.2.3.4",
				user_agent: "TestBrowser",
				created_at: "100",
				last_seen_at: "200",
				expires_at: "300",
				remember_me: 1
			}]);
		} else {
			callback(new Error("unexpected sql: " + sql));
		}
	});
	const pd = new PlayerDatabase(db);

	let daily = null;
	let dailyErr = "unset";
	pd.getAnalyticsDaily(7, function (err, rows) { dailyErr = err; daily = rows; });
	assert.equal(dailyErr, null);
	assert.deepEqual(JSON.parse(JSON.stringify(daily)), [
		{ day: "2027-01-02", metric: "pageview", dimension: "/gallery", count: 4 }
	]);
	assert.match(db.calls[0].sql, /GROUP BY DATE_FORMAT/);

	let site = null;
	let siteErr = "unset";
	pd.getAnalyticsSiteStats(function (err, stats) { siteErr = err; site = stats; });
	assert.equal(siteErr, null);
	assert.equal(site.totalAccounts, 100);
	assert.equal(site.activeAccounts30d, 12);
	assert.equal(site.publishedDrawings, 40);
	assert.equal(site.activeSessions, 4);

	let sessions = null;
	let sessionsErr = "unset";
	pd.getActiveSessionsWithIps(12345, function (err, rows) { sessionsErr = err; sessions = rows; });
	assert.equal(sessionsErr, null);
	assert.deepEqual(JSON.parse(JSON.stringify(sessions)), [{
		userId: 7,
		username: "alice",
		ip: "1.2.3.4",
		userAgent: "TestBrowser",
		createdAt: 100,
		lastSeenAt: 200,
		expiresAt: 300,
		rememberMe: true
	}]);
});

test("client analytics batches pageviews/events, dedupes conversions and respects DNT", function () {
	const sent = [];
	const win = loadClientAnalytics(function (url, payload) {
		sent.push({ url: url, payload: payload });
		return true;
	});
	assert.equal(typeof win.ga, "function");
	assert.equal(typeof win.Analytics.init, "function");
	win.Analytics.init({ endpoint: "https://direct.anondraw.com:4552/analytics/events" });
	win.ga("set", "page", "/gallery");
	win.ga("send", "pageview");
	win.ga("send", "event", "conversion", "register");
	win.ga("send", "event", "conversion", "register");
	win.ga("send", "event", "share", "room");
	win.Analytics.trackConversion("first_drawing");
	win.Analytics.flush();
	assert.equal(sent.length, 1);
	assert.equal(sent[0].url, "https://direct.anondraw.com:4552/analytics/events");
	const firstBatch = JSON.parse(sent[0].payload).events;
	assert.deepEqual(firstBatch.map(function (event) { return event.type + ":" + (event.path || event.name); }), [
		"pageview:/gallery",
		"event:conversion:register",
		"event:share:room",
		"event:conversion:first_drawing"
	]);
	assert.equal(firstBatch[0].referrerHost, "www.google.com");
	assert.equal(Object.prototype.hasOwnProperty.call(firstBatch[0], "userId"), false);

	win.ga("set", "page", "/profile/1");
	win.ga("send", "pageview");
	win.Analytics.flush();
	assert.equal(sent.length, 2);
	const secondBatch = JSON.parse(sent[1].payload).events;
	assert.equal(secondBatch.length, 1);
	assert.equal(secondBatch[0].path, "/profile/1");
	assert.equal(Object.prototype.hasOwnProperty.call(secondBatch[0], "referrerHost"), false);

	const dntSent = [];
	const dntWin = loadClientAnalytics(function (url, payload) {
		dntSent.push({ url: url, payload: payload });
		return true;
	}, { navigator: { doNotTrack: "1", sendBeacon: function (url, payload) { dntSent.push({ url: url, payload: payload }); return true; } } });
	dntWin.Analytics.init({ endpoint: "https://direct.anondraw.com:4552/analytics/events" });
	assert.equal(dntWin.Analytics.isDisabled(), true);
	dntWin.ga("send", "pageview");
	dntWin.Analytics.trackEvent("conversion", "register");
	dntWin.Analytics.flush();
	assert.equal(dntSent.length, 0);
});

test("analytics API, admin window, tracking hooks, migration and docs are wired up", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.ok(playerserver.includes('parsedUrl.pathname == "/analytics/events"'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/adminanalytics"'));
	assert.ok(playerserver.includes("readSmallBody(req, 32 * 1024"));
	assert.ok(playerserver.includes("playerDatabase.trackAnalytics"));
	assert.ok(playerserver.includes("playerDatabase.getAnalyticsSummary"));
	assert.ok(playerserver.includes("playerDatabase.getAnalyticsDaily"));
	assert.ok(playerserver.includes("playerDatabase.getAnalyticsSiteStats"));
	assert.ok(playerserver.includes("playerDatabase.getActiveSessionsWithIps"));
	assert.ok(playerserver.includes("Analytics.buildDailySeries"));
	assert.ok(playerserver.includes("Analytics.mergeConnectionSnapshots"));
	assert.ok(playerserver.includes("Analytics.buildLiveIpRows"));

	const database = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"), "utf8");
	assert.ok(database.includes("PlayerDatabase.prototype.trackAnalytics ="));
	assert.ok(database.includes("PlayerDatabase.prototype.getAnalyticsSummary ="));
	assert.ok(database.includes("PlayerDatabase.prototype.getAnalyticsDaily ="));
	assert.ok(database.includes("PlayerDatabase.prototype.getAnalyticsSiteStats ="));
	assert.ok(database.includes("PlayerDatabase.prototype.getActiveSessionsWithIps ="));

	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	assert.ok(network.includes("getConnectionSnapshot"));
	assert.ok(network.includes("activeConnections"));

	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_analytics_daily.sql"), "utf8");
	assert.match(migration, /CREATE TABLE IF NOT EXISTS analytics_daily/);
	assert.match(migration, /PRIMARY KEY \(stat_date, metric, dimension\)/);
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.match(schema, /CREATE TABLE IF NOT EXISTS analytics_daily/);
	const docs = fs.readFileSync(path.join(root, "docs", "database.md"), "utf8");
	assert.ok(docs.includes("`analytics_daily`"));
	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("POST /analytics/events"));
	assert.ok(protocols.includes("GET /adminanalytics"));

	const index = fs.readFileSync(path.join(root, "src", "client", "src", "index.html"), "utf8");
	assert.ok(index.includes('window.Analytics.init({ endpoint: collabSettings.accountServer + "/analytics/events" })'));
	const account = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Account.js"), "utf8");
	assert.ok(account.includes("Account.prototype.getAnalyticsSummary ="));
	assert.ok(account.includes('"/adminanalytics"'));
	const drawTogether = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.ok(drawTogether.includes("openAnalyticsWindow"));
	assert.ok(drawTogether.includes("View analytics"));
	assert.ok(drawTogether.includes("Connected IPs"));
	assert.ok(drawTogether.includes("Logged-in sessions"));
	assert.ok(drawTogether.includes("Daily activity"));
	assert.ok(drawTogether.includes("analytics-range-select"));
	assert.ok(drawTogether.includes("trackFirstDrawing"));
	assert.ok(drawTogether.includes('Analytics.trackConversion("first_drawing")'));
	assert.ok(drawTogether.includes('shareEvent: "room"'));
	const shareLinks = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "ShareLinks.js"), "utf8");
	assert.ok(shareLinks.includes('ga("send", "event", "share", shareEvent)'));
	const profile = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "profile.js"), "utf8");
	assert.ok(profile.includes('shareEvent: "profile"'));
	const post = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "post.js"), "utf8");
	assert.ok(post.includes('shareEvent: "post"'));
	const home = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "home.js"), "utf8");
	assert.ok(home.includes('shareEvent: "home"'));
	const allentries = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "allentries.js"), "utf8");
	assert.ok(allentries.includes('shareEvent: "contest"'));
	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "seo.css"), "utf8");
	assert.match(css, /\.analytics-table/);
	assert.match(css, /\.analytics-chart/);
	assert.match(css, /\.analytics-legend/);
	assert.ok(protocols.includes("live socket/IP/session/room tables"));
});
