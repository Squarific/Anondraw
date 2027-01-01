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
					randomBytes: function (size) { return Buffer.alloc(size || 16, 7); }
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
			if (typeof args === "function") {
				callback = args;
				args = [];
			}
			this.calls.push({ sql: sql, args: args });
			handler(sql, args || [], callback);
		}
	};
}

function formatAppealRow(overrides) {
	return Object.assign({
		id: 5,
		ban_type: "account",
		startdate: "2026-01-01T00:00:00.000Z",
		enddate: "2099-01-01T00:00:00.000Z",
		reason: "griefing",
		lifted_at: null,
		appeal_id: null,
		appeal_message: null,
		appeal_status: null,
		appeal_created: null,
		appeal_resolved_at: null,
		appeal_resolution: null
	}, overrides || {});
}

test("ban creation stores context, returns ids and generates appeal tokens", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("INSERT INTO accountbans") === 0) callback(null, { insertId: 41 });
		else if (sql.indexOf("INSERT INTO ipbans") === 0) callback(null, { insertId: 42 });
		else callback(new Error("unexpected sql: " + sql));
	});
	const pd = new PlayerDatabase(db);
	let accountResult = null;
	let ipResult = null;
	pd.banId(12, 3, 60, "spam", { room: "main", targetName: "Bob" }, function (err, data) { accountResult = { err: err, data: data }; });
	pd.banIp("1.2.3.4", 3, 120, "spam too", { room: "main", targetName: "Bob", targetUserId: 12 }, function (err, data) { ipResult = { err: err, data: data }; });

	assert.equal(accountResult.err, null);
	assert.equal(accountResult.data.banType, "account");
	assert.equal(accountResult.data.banId, 41);
	assert.match(accountResult.data.appealToken, /^[0-9a-f]+$/);
	assert.match(db.calls[0].sql, /INSERT INTO accountbans \(userid, banned_by, startdate, enddate, reason, room, target_name, appeal_token\)/);
	assert.equal(db.calls[0].args[0], 12);
	assert.equal(db.calls[0].args[1], 3);
	assert.equal(db.calls[0].args[5], "main");
	assert.equal(db.calls[0].args[6], "Bob");
	assert.equal(db.calls[0].args[7], accountResult.data.appealToken);

	assert.equal(ipResult.err, null);
	assert.equal(ipResult.data.banType, "ip");
	assert.equal(ipResult.data.banId, 42);
	assert.match(db.calls[1].sql, /INSERT INTO ipbans \(ip, banned_by, startdate, enddate, reason, room, target_name, target_userid, appeal_token\)/);
	assert.equal(db.calls[1].args[0], "1.2.3.4");
	assert.equal(db.calls[1].args[7], 12);
	assert.equal(db.calls[1].args[8], ipResult.data.appealToken);
});

test("active ban checks ignore lifted bans and include appeal token", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		callback(null, [{ id: 9, enddate: "2099-01-01T00:00:00.000Z", reason: "reason", appeal_token: "tok" }]);
	});
	const pd = new PlayerDatabase(db);
	let result = null;
	pd.isIpBanned("1.2.3.4", function (err, banned, info) { result = { err: err, banned: banned, info: info }; });
	assert.equal(result.err, null);
	assert.equal(result.banned, true);
	assert.equal(result.info.banId, 9);
	assert.equal(result.info.appealToken, "tok");
	assert.match(db.calls[0].sql, /lifted_at IS NULL/);
	assert.match(db.calls[0].sql, /SELECT id, enddate, reason, appeal_token FROM ipbans/);
});

test("setBanEvidence validates URLs and updates only the selected ban table", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		callback(null, { affectedRows: 1 });
	});
	const pd = new PlayerDatabase(db);
	let result = "unset";
	pd.setBanEvidence("account", 4, " https://i.imgur.com/abc.png ", function (err) { result = err; });
	assert.equal(result, null);
	assert.equal(db.calls.length, 1);
	assert.equal(db.calls[0].sql, "UPDATE accountbans SET evidence = ? WHERE id = ?");
	assert.deepEqual(Array.from(db.calls[0].args), ["https://i.imgur.com/abc.png", 4]);

	let invalidUrl = "unset";
	pd.setBanEvidence("ip", 2, "javascript:alert(1)", function (err) { invalidUrl = err; });
	assert.equal(invalidUrl, "Invalid evidence URL.");
	let invalidType = "unset";
	pd.setBanEvidence("other", 2, "https://example.test/a.png", function (err) { invalidType = err; });
	assert.equal(invalidType, "Invalid ban type.");
	assert.equal(db.calls.length, 1);
});

test("appeal info and submission enforce one active unlifted appeal per ban", function () {
	const PlayerDatabase = loadPlayerDatabase();
	function makePd(overrides) {
		const db = createFakeDatabase(function (sql, args, callback) {
			if (sql.indexOf("SELECT b.id, 'account' AS ban_type") === 0) callback(null, [formatAppealRow(overrides)]);
			else if (sql.indexOf("INSERT INTO ban_appeals") === 0) callback(null, { insertId: 1 });
			else callback(new Error("unexpected sql: " + sql));
		});
		return { db: db, pd: new PlayerDatabase(db) };
	}

	const fresh = makePd({});
	let inserted = "unset";
	fresh.pd.createBanAppeal("token", "  Please reconsider  ", function (err) { inserted = err; });
	assert.equal(inserted, null);
	assert.equal(fresh.db.calls.length, 2);
	assert.match(fresh.db.calls[0].sql, /UNION ALL/);
	assert.match(fresh.db.calls[0].sql, /appeal_token = \?/);
	assert.equal(fresh.db.calls[0].args[0], "token");
	assert.equal(fresh.db.calls[0].args[1], "token");
	assert.deepEqual(Array.from(fresh.db.calls[1].args).slice(0, 3), ["account", 5, "Please reconsider"]);

	const lifted = makePd({ lifted_at: "2026-02-01T00:00:00.000Z" });
	let liftedErr = "unset";
	lifted.pd.createBanAppeal("token", "please", function (err) { liftedErr = err; });
	assert.equal(liftedErr, "This ban has already been lifted.");

	const expired = makePd({ enddate: "2020-01-01T00:00:00.000Z" });
	let expiredErr = "unset";
	expired.pd.createBanAppeal("token", "please", function (err) { expiredErr = err; });
	assert.equal(expiredErr, "This ban has expired and can no longer be appealed.");

	const existing = makePd({ appeal_id: 8, appeal_status: "open", appeal_message: "first" });
	let duplicateErr = "unset";
	existing.pd.createBanAppeal("token", "second", function (err) { duplicateErr = err; });
	assert.equal(duplicateErr, "An appeal was already submitted for this ban.");
	assert.equal(existing.db.calls.length, 1);

	let missing = "unset";
	fresh.pd.createBanAppeal("token", "   ", function (err) { missing = err; });
	assert.equal(missing, "Please write an appeal message.");
});

test("admin ban listing maps historical rows, filters, pagination and open appeal count", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const rows = [
		{
			ban_type: "account", id: 20, target_userid: 7, target_name: "Alice", ip: null,
			banned_by: 3, banned_by_name: "Admin", startdate: "2026-01-02T00:00:00.000Z", enddate: "2099-01-01T00:00:00.000Z",
			reason: "grief", evidence: "https://i.imgur.com/e.png", room: "main", lifted_at: null, lifted_by_name: null,
			appeal_id: 4, appeal_message: "wasn't me", appeal_status: "open", appeal_created: "2026-01-03T00:00:00.000Z",
			appeal_resolved_at: null, appeal_resolved_by_name: null, appeal_resolution: null
		},
		{
			ban_type: "ip", id: 21, target_userid: null, target_name: "IP ban", ip: "1.2.3.4",
			banned_by: 3, banned_by_name: "Admin", startdate: "2026-01-01T00:00:00.000Z", enddate: "2020-01-01T00:00:00.000Z",
			reason: "old", evidence: null, room: null, lifted_at: "2026-01-02T00:00:00.000Z", lifted_by_name: "Admin",
			appeal_id: null, appeal_message: null, appeal_status: null, appeal_created: null,
			appeal_resolved_at: null, appeal_resolved_by_name: null, appeal_resolution: null
		}
	];
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT * FROM (") === 0) callback(null, rows);
		else if (sql.indexOf("SELECT COUNT(*) AS count FROM ban_appeals") === 0) callback(null, [{ count: 3 }]);
		else callback(new Error("unexpected sql: " + sql));
	});
	const pd = new PlayerDatabase(db);
	let result = null;
	pd.listBansForAdmin({ page: 2, limit: 1, filter: "open_appeals" }, function (err, data) {
		result = { err: err, data: data };
	});
	assert.equal(result.err, null);
	assert.match(db.calls[0].sql, /WHERE appeal_status = 'open'/);
	assert.match(db.calls[0].sql, /UNION ALL/);
	assert.match(db.calls[0].sql, /LEFT JOIN ban_appeals a/);
	assert.deepEqual(Array.from(db.calls[0].args), [2, 1]);
	assert.equal(result.data.hasMore, true);
	assert.equal(result.data.bans.length, 1);
	assert.equal(result.data.page, 2);
	assert.equal(result.data.openAppeals, 3);
	const ban = result.data.bans[0];
	assert.equal(ban.banType, "account");
	assert.equal(ban.banId, 20);
	assert.equal(ban.targetName, "Alice");
	assert.equal(ban.evidence, "https://i.imgur.com/e.png");
	assert.equal(ban.room, "main");
	assert.equal(ban.active, true);
	assert.equal(ban.appeal.id, 4);
	assert.equal(ban.appeal.status, "open");
});

test("lifting a ban resolves open appeals and appeal rejection leaves the ban active", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT id, ban_type, ban_id, status FROM ban_appeals") === 0) {
			callback(null, [{ id: 4, ban_type: "ip", ban_id: 21, status: "open" }]);
		} else if (sql.indexOf("UPDATE ipbans SET lifted_at") === 0) {
			callback(null, { affectedRows: 1 });
		} else if (sql.indexOf("UPDATE ban_appeals SET status = 'rejected'") === 0) {
			callback(null, { affectedRows: 1 });
		} else if (sql.indexOf("UPDATE ban_appeals SET status = 'accepted'") === 0) {
			callback(null, { affectedRows: 1 });
		} else {
			callback(new Error("unexpected sql: " + sql));
		}
	});
	const pd = new PlayerDatabase(db);
	let liftErr = "unset";
	pd.resolveBanAppeal(4, "lift", 3, "accepted", function (err) { liftErr = err; });
	assert.equal(liftErr, null);
	assert.equal(db.calls.length, 3);
	assert.match(db.calls[1].sql, /UPDATE ipbans SET lifted_at = \?, lifted_by = \? WHERE id = \? AND lifted_at IS NULL/);
	assert.match(db.calls[2].sql, /UPDATE ban_appeals SET status = 'accepted'/);
	assert.equal(db.calls[2].args[3], "ip");
	assert.equal(db.calls[2].args[4], 21);

	const rejectDb = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT id, ban_type, ban_id, status FROM ban_appeals") === 0) {
			callback(null, [{ id: 4, ban_type: "ip", ban_id: 21, status: "open" }]);
		} else if (sql.indexOf("UPDATE ban_appeals SET status = 'rejected'") === 0) {
			callback(null, { affectedRows: 1 });
		} else {
			callback(new Error("unexpected sql: " + sql));
		}
	});
	const rejectPd = new PlayerDatabase(rejectDb);
	let rejectErr = "unset";
	rejectPd.resolveBanAppeal(4, "reject", 3, "no", function (err) { rejectErr = err; });
	assert.equal(rejectErr, null);
	assert.equal(rejectDb.calls.length, 2);
	assert.match(rejectDb.calls[1].sql, /status = 'rejected'/);
});

test("ban appeals, evidence and admin listing are wired through server, client, schema and docs", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	for (const route of ["/setbanevidence", "/appealinfo", "/appealban", "/adminlistbans", "/adminresolveappeal", "/adminliftban"]) {
		assert.ok(playerserver.includes('parsedUrl.pathname == "' + route + '"'), "missing route " + route);
	}
	const kickbanSection = playerserver.slice(playerserver.indexOf('parsedUrl.pathname == "/kickban"'), playerserver.indexOf('parsedUrl.pathname == "/setbanevidence"'));
	assert.match(kickbanSection, /requireAdminUser\(parsedUrl\.query\.by/);
	const setEvidenceSection = playerserver.slice(playerserver.indexOf('parsedUrl.pathname == "/setbanevidence"'), playerserver.indexOf('parsedUrl.pathname == "/appealinfo"'));
	assert.ok(setEvidenceSection.includes("requireAdminUser"));
	assert.ok(!setEvidenceSection.includes("kickbancode"));

	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	assert.match(network, /socket\.role !== "admin"/);
	assert.ok(network.includes("Only admins can ban players."));
	assert.ok(!network.includes("KICKBAN_MIN_REP"));
	assert.ok(network.includes('PUBLIC_URL + "/appeal?token="'));
	assert.match(network, /banAlbum && socket\.role !== "admin"/);
	assert.ok(network.includes("banContext"));
	assert.ok(network.includes("targetUserId: targetSocket.userid"));

	const players = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Players.js"), "utf8");
	assert.ok(players.includes("function kickbanAccount(target, by, minutes, reason, context, callback)"));
	assert.ok(players.includes("function kickbanIp(target, by, minutes, reason, context, callback)"));
	assert.ok(players.includes("targetuserid"));

	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_ban_evidence_appeals.sql"), "utf8");
	assert.match(migration, /ALTER TABLE ipbans/);
	assert.match(migration, /ALTER TABLE accountbans/);
	assert.match(migration, /ADD COLUMN evidence TEXT/);
	assert.match(migration, /appeal_token/);
	assert.match(migration, /CREATE TABLE IF NOT EXISTS ban_appeals/);
	assert.match(migration, /UPDATE ipbans SET appeal_token = REPLACE\(UUID\(\), '-', ''\)/);
	assert.match(migration, /UPDATE accountbans SET appeal_token = REPLACE\(UUID\(\), '-', ''\)/);
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.match(schema, /CREATE TABLE IF NOT EXISTS ban_appeals/);
	assert.match(schema, /evidence TEXT NULL DEFAULT NULL/);
	assert.match(schema, /appeal_token VARCHAR\(64\)/);

	const account = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Account.js"), "utf8");
	for (const method of ["getBanAppealInfo", "submitBanAppeal", "setBanEvidence", "adminListBans", "adminResolveBanAppeal", "adminLiftBan"]) {
		assert.ok(account.includes("Account.prototype." + method + " ="), "missing account method " + method);
	}
	const drawTogether = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.ok(drawTogether.includes('"Bans and appeals"'));
	assert.ok(drawTogether.includes("openBanAdminWindow"));
	assert.ok(drawTogether.includes("saveBanEvidence"));
	assert.ok(drawTogether.includes("setBanEvidence"));
	assert.ok(drawTogether.includes("canBanPlayers"));
	assert.ok(!drawTogether.includes("KICKBAN_MIN_REP"));
	const accountForms = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "accountForms.js"), "utf8");
	assert.ok(accountForms.includes("createAppealPage"));
	assert.ok(accountForms.includes("getBanAppealInfo"));
	assert.ok(accountForms.includes("submitBanAppeal"));
	const anondraw = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Anondraw.js"), "utf8");
	assert.match(anondraw, /\.on\('\/appeal\*'/);
	const build = fs.readFileSync(path.join(root, "src", "client", "build.js"), "utf8");
	assert.ok(build.includes('route: "/appeal", output: "appeal.html"'));

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("/appealinfo"));
	assert.ok(protocols.includes("/adminlistbans"));
	assert.ok(protocols.includes("/setbanevidence"));
	const databaseDoc = fs.readFileSync(path.join(root, "docs", "database.md"), "utf8");
	assert.ok(databaseDoc.includes("`ban_appeals`"));
	assert.ok(databaseDoc.includes("`evidence`"));
});

test("ban admin window widens the generic gui window to fit its content", function () {
	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "drawtogether.css"), "utf8");
	assert.match(css, /\.gui-window\.ban-admin-window \{[^}]*width:min\(66rem, calc\(100vw - 2em\)\);[^}]*max-width:min\(66rem, calc\(100vw - 2em\)\);/);
	assert.match(css, /\.gui-window\.ban-admin-window \.content\.ban-admin-content \{[^}]*width:auto;[^}]*min-width:0;[^}]*max-width:none;/);
	assert.match(css, /\.ban-admin-content \{[^}]*min-width:0;[^}]*max-width:none;/);
});

test("only admin accounts can see or trigger ban controls in the client", function () {
	const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");
	const sandbox = {
		console: console,
		window: { addEventListener: function () {} },
		document: { addEventListener: function () {} },
		localStorage: { getItem: function () { return null; }, setItem: function () {} },
		sessionStorage: { getItem: function () { return null; }, setItem: function () {} }
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	const dt = Object.create(sandbox.DrawTogether.prototype);
	assert.equal(dt.canBanPlayers(), false);
	dt.account = { isAdmin: function () { return false; } };
	assert.equal(dt.canBanPlayers(), false);
	dt.account = { isAdmin: function () { return true; } };
	assert.equal(dt.canBanPlayers(), true);

	const saved = [];
	dt.account = {
		setBanEvidence: function (type, id, url, callback) {
			saved.push([type, id, url]);
			callback(null);
		}
	};
	dt.saveBanEvidence([
		{ banType: "account", banId: 1 },
		{ banType: "ip", banId: 2 },
		{ banType: "ip" }
	], "https://i.imgur.com/proof.png");
	assert.deepEqual(saved, [
		["account", 1, "https://i.imgur.com/proof.png"],
		["ip", 2, "https://i.imgur.com/proof.png"]
	]);
});
