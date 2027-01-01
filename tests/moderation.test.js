"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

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
			if (name === "./Analytics.js") {
				return require(path.join(root, "src", "server", "playerServer", "scripts", "Analytics.js"));
			}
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

test("reportPost creates a report and hides the post only after the report threshold", function () {
	const PlayerDatabase = loadPlayerDatabase();
	let reportCount = 3;
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT userid FROM imageposts") === 0) {
			callback(null, [{ userid: 5 }]);
		} else if (sql.indexOf("INSERT INTO imagepost_reports") === 0) {
			callback(null, { insertId: 10 });
		} else if (sql.indexOf("SELECT COUNT(*) AS count FROM imagepost_reports") === 0) {
			callback(null, [{ count: reportCount }]);
		} else if (sql.indexOf("UPDATE imageposts SET search_indexable = 0") === 0) {
			callback(null, { affectedRows: 1 });
		} else {
			callback(new Error("unexpected sql: " + sql));
		}
	});
	const pd = new PlayerDatabase(db);
	let result = "unset";
	pd.reportPost(123, 9, "  spam\ncontent  ", function (err) { result = err; });
	assert.equal(result, null);
	assert.equal(db.calls.length, 4);
	assert.match(db.calls[1].sql, /INSERT INTO imagepost_reports/);
	assert.equal(db.calls[1].args[2], "spam content");
	assert.match(db.calls[2].sql, /SELECT COUNT\(\*\) AS count FROM imagepost_reports/);
	assert.match(db.calls[3].sql, /search_indexable = 0/);

	const belowDb = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT userid FROM imageposts") === 0) callback(null, [{ userid: 5 }]);
		else if (sql.indexOf("INSERT INTO imagepost_reports") === 0) callback(null, { insertId: 11 });
		else if (sql.indexOf("SELECT COUNT(*) AS count FROM imagepost_reports") === 0) callback(null, [{ count: 1 }]);
		else callback(new Error("unexpected sql: " + sql));
	});
	const belowPd = new PlayerDatabase(belowDb);
	let belowResult = "unset";
	belowPd.reportPost(124, 9, "spam", function (err) { belowResult = err; });
	assert.equal(belowResult, null);
	assert.equal(belowDb.calls.length, 3);
});

test("reportPost rejects own, missing and duplicate reports", function () {
	const PlayerDatabase = loadPlayerDatabase();
	function run(handler) {
		const db = createFakeDatabase(handler);
		const pd = new PlayerDatabase(db);
		let result = "unset";
		pd.reportPost(123, 9, "reason", function (err) { result = err; });
		return result;
	}
	const own = run(function (sql, args, callback) {
		if (sql.indexOf("SELECT userid") === 0) callback(null, [{ userid: 9 }]);
	});
	assert.equal(own, "You cannot report your own post.");
	const missing = run(function (sql, args, callback) {
		if (sql.indexOf("SELECT userid") === 0) callback(null, []);
	});
	assert.equal(missing, "Post not found.");
	const duplicate = run(function (sql, args, callback) {
		if (sql.indexOf("SELECT userid") === 0) callback(null, [{ userid: 5 }]);
		else if (sql.indexOf("INSERT") === 0) {
			const err = new Error("duplicate");
			err.code = "ER_DUP_ENTRY";
			callback(err);
		}
	});
	assert.equal(duplicate, "You already reported this post.");
});

test("listPostReports groups open reports by post and surfaces resolved history", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const rows = [
		{ reportId: 2, postid: 10, reporterId: 1, reporterName: "Alice", reason: "nsfw", reportCreated: "2027-01-02", postUserid: 7, postUsername: "Artist", image: "a".repeat(48), story: "hi", postCreated: "2027-01-01", nsfw: 1, search_indexable: 0 },
		{ reportId: 1, postid: 10, reporterId: 2, reporterName: "Bob", reason: "spam", reportCreated: "2027-01-01", postUserid: 7, postUsername: "Artist", image: "a".repeat(48), story: "hi", postCreated: "2027-01-01", nsfw: 1, search_indexable: 0 },
		{ reportId: 3, postid: 11, reporterId: 1, reporterName: "Alice", reason: "", reportCreated: "2027-01-03", postUserid: 8, postUsername: "Other", image: null, story: "text", postCreated: "2027-01-01", nsfw: 0, search_indexable: 0 },
		{ reportId: 9, postid: 10, reporterId: 3, reporterName: "Carol", reason: "old reason", reportCreated: "2026-12-31", reportResolvedAt: "2026-12-31T12:00:00.000Z", reportResolvedBy: 99, resolverName: "Admin", postUserid: 7, postUsername: "Artist", image: "a".repeat(48), story: "hi", postCreated: "2026-12-30", nsfw: 0, search_indexable: 1 }
	];
	const db = createFakeDatabase(function (sql, args, callback) { callback(null, rows); });
	const pd = new PlayerDatabase(db);
	let posts = null;
	let error = "unset";
	pd.listPostReports(function (err, data) { error = err; posts = data; });
	assert.equal(error, null);
	assert.match(db.calls[0].sql, /LEFT JOIN users resolver/);
	assert.match(db.calls[0].sql, /EXISTS \(SELECT 1 FROM imagepost_reports open_report/);
	assert.equal(posts.length, 2);
	assert.equal(posts[0].postid, 10);
	assert.equal(posts[0].reportCount, 2);
	assert.equal(posts[0].nsfw, true);
	assert.equal(posts[0].search_indexable, false);
	assert.equal(posts[0].reports[0].username, "Alice");
	assert.equal(posts[0].resolvedReports.length, 1);
	assert.equal(posts[0].resolvedReports[0].username, "Carol");
	assert.equal(posts[0].resolvedReports[0].reason, "old reason");
	assert.equal(posts[0].resolvedReports[0].resolvedAt, "2026-12-31T12:00:00.000Z");
	assert.equal(posts[0].resolvedReports[0].resolvedBy, 99);
	assert.equal(posts[0].resolvedReports[0].resolvedByName, "Admin");
	assert.equal(posts[1].postid, 11);
	assert.equal(posts[1].reportCount, 1);
	assert.equal(posts[1].reports[0].reason, "");
	assert.equal(posts[1].resolvedReports.length, 0);
});

test("moderatePost maps actions and resolves reports", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const cases = {
		approve: /SET nsfw = 0, search_indexable = 1/,
		nsfw: /SET nsfw = 1, search_indexable = 0/,
		hide: /SET search_indexable = 0/,
		"delete": /SET deleted_at = \?, search_indexable = 0/
	};
	for (const action of Object.keys(cases)) {
		const db = createFakeDatabase(function (sql, args, callback) {
			if (sql.indexOf("UPDATE imageposts") === 0) callback(null, { affectedRows: 1 });
			else if (sql.indexOf("UPDATE imagepost_reports") === 0) callback(null, { affectedRows: 2 });
			else callback(new Error("unexpected sql: " + sql));
		});
		const pd = new PlayerDatabase(db);
		let result = "unset";
		pd.moderatePost(55, action, 99, function (err) { result = err; });
		assert.equal(result, null, action);
		assert.equal(db.calls.length, 2, action);
		assert.match(db.calls[0].sql, cases[action]);
		assert.match(db.calls[1].sql, /UPDATE imagepost_reports/);
		assert.deepEqual(Array.from(db.calls[1].args).slice(1), [99, 55]);
	}

	const db = createFakeDatabase(function () { callback(); });
	const pd = new PlayerDatabase(db);
	let invalid = "unset";
	pd.moderatePost(55, "bogus", 99, function (err) { invalid = err; });
	assert.equal(invalid, "Unknown moderation action.");
	assert.equal(db.calls.length, 0);
});

test("moderation API, report UI, admin window and migration are wired up", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.ok(playerserver.includes('parsedUrl.pathname == "/reportpost"'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/adminlistreports"'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/adminmoderatepost"'));
	const database = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"), "utf8");
	assert.ok(database.includes("PlayerDatabase.prototype.reportPost ="));
	assert.ok(database.includes("PlayerDatabase.prototype.listPostReports ="));
	assert.ok(database.includes("PlayerDatabase.prototype.moderatePost ="));

	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_imagepost_reports.sql"), "utf8");
	assert.match(migration, /CREATE TABLE IF NOT EXISTS imagepost_reports/);
	assert.match(migration, /UNIQUE KEY imagepost_reports_post_user \(postid, userid\)/);
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.match(schema, /CREATE TABLE IF NOT EXISTS imagepost_reports/);

	const account = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Account.js"), "utf8");
	assert.ok(account.includes("Account.prototype.reportPost ="));
	assert.ok(account.includes("Account.prototype.getPostReports ="));
	assert.ok(account.includes("Account.prototype.adminModeratePost ="));
	const postView = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "post.js"), "utf8");
	assert.ok(postView.includes("Report post"));
	assert.ok(postView.includes("account.reportPost(post.id"));
	assert.ok(postView.includes("post-report-form"));
	const drawTogether = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.ok(drawTogether.includes("Review reported posts"));
	assert.ok(drawTogether.includes("openPostModerationWindow"));
	assert.ok(drawTogether.includes("adminModeratePost"));
	assert.ok(drawTogether.includes("resolvedReports"));
	assert.ok(drawTogether.includes("Previous reports"));
	const seoCss = fs.readFileSync(path.join(root, "src", "client", "src", "css", "seo.css"), "utf8");
	assert.match(seoCss, /\.post-report-form/);
	assert.match(seoCss, /\.post-moderation-card/);
	assert.match(seoCss, /\.post-moderation-history/);
});
