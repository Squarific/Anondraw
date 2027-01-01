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

	const database = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"), "utf8");
	assert.ok(database.includes("PlayerDatabase.prototype.trackAnalytics ="));
	assert.ok(database.includes("PlayerDatabase.prototype.getAnalyticsSummary ="));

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
});
