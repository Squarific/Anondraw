"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const PlayerDatabase = require(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"));
const RateLimiter = require(path.join(root, "src", "common", "RateLimiter.js"));

function legacyHash(password) {
	const clientHash = crypto.createHash("sha256").update(password).digest("base64");
	return crypto.createHash("sha256").update(clientHash).digest("hex");
}

function createAuthDatabase(options) {
	options = options || {};
	const state = {
		storedPass: options.storedPass || null,
		inserted: [],
		updates: []
	};
	const db = {
		state: state,
		query: function (sql, args, callback) {
			if (typeof args === "function") {
				callback = args;
				args = [];
			}
			if (sql.indexOf("INSERT INTO users (email, pass, referral, register_datetime)") === 0) {
				state.inserted.push({ email: args[0], pass: args[1], referral: args[2] });
				state.storedPass = args[1];
				callback(null, { insertId: 7 });
				return;
			}
			if (sql.indexOf("SELECT users.id, users.email, users.pass") === 0) {
				if (state.storedPass === null) callback(null, []);
				else callback(null, [{ id: 7, email: args[0], pass: state.storedPass, endban: null, reason: null, appeal_token: null }]);
				return;
			}
			if (sql.indexOf("UPDATE users SET pass = ? WHERE id = ?") === 0) {
				state.updates.push({ pass: args[0], id: args[1] });
				state.storedPass = args[0];
				callback(null);
				return;
			}
			if (sql.indexOf("INSERT INTO forgotkeys") === 0) {
				state.forgotArgs = args;
				callback(null, { affectedRows: 1 });
				return;
			}
			callback(new Error("unexpected sql: " + sql));
		}
	};
	return db;
}

function callDatabase(method, args) {
	return new Promise(function (resolve) {
		const finished = args.concat(function () {
			resolve(Array.from(arguments));
		});
		method.apply(null, finished);
	});
}

test("new registrations use salted scrypt hashes and login verifies raw passwords", async function () {
	const db = createAuthDatabase();
	const pd = new PlayerDatabase(db);
	const password = "correct horse battery staple";
	const registered = await callDatabase(pd.register.bind(pd), ["new@example.test", password, 0]);
	assert.equal(registered[0], null);
	assert.equal(registered[1], 7);
	assert.equal(db.state.inserted.length, 1);
	assert.match(db.state.inserted[0].pass, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
	assert.ok(!db.state.inserted[0].pass.includes(password));

	const loggedIn = await callDatabase(pd.login.bind(pd), ["new@example.test", password]);
	assert.equal(loggedIn[0], null);
	assert.equal(loggedIn[1], 7);

	const wrong = await callDatabase(pd.login.bind(pd), ["new@example.test", "wrong password"]);
	assert.equal(wrong[0], "This account/password combo was not found.");
});

test("legacy SHA-256 password rows verify once and upgrade to scrypt on login", async function () {
	const db = createAuthDatabase({ storedPass: legacyHash("legacy-pass") });
	const pd = new PlayerDatabase(db);
	const result = await callDatabase(pd.login.bind(pd), ["legacy@example.test", "legacy-pass"]);
	assert.equal(result[0], null);
	assert.equal(result[1], 7);
	assert.equal(db.state.updates.length, 1);
	assert.match(db.state.updates[0].pass, /^scrypt\$16384\$8\$1\$/);

	const wrong = await callDatabase(pd.login.bind(pd), ["legacy@example.test", "not-the-pass"]);
	assert.equal(wrong[0], "This account/password combo was not found.");
});

test("legacy single SHA-256 rows and old client digests verify without breaking passwords", async function () {
	const singleStored = crypto.createHash("sha256").update("old-single-pass").digest("hex");
	const singleDb = createAuthDatabase({ storedPass: singleStored });
	const singlePd = new PlayerDatabase(singleDb);
	const singleLogin = await callDatabase(singlePd.login.bind(singlePd), ["old@example.test", "old-single-pass"]);
	assert.equal(singleLogin[0], null);
	assert.equal(singleLogin[1], 7);
	assert.equal(singleDb.state.updates.length, 1);
	assert.match(singleDb.state.updates[0].pass, /^scrypt\$16384\$8\$1\$/);

	// An old cached client hashes the password as base64 SHA-256 before sending.
	const clientDigest = crypto.createHash("sha256").update("legacy-raw-pass").digest("base64");
	const oldClientDb = createAuthDatabase({ storedPass: legacyHash("legacy-raw-pass") });
	const oldClientPd = new PlayerDatabase(oldClientDb);
	const oldClientLogin = await callDatabase(oldClientPd.login.bind(oldClientPd), ["cached@example.test", clientDigest]);
	assert.equal(oldClientLogin[0], null);
	assert.equal(oldClientLogin[1], 7);
	assert.equal(oldClientDb.state.updates.length, 0, "pre-hashed client input must not be upgraded as a raw password");

	const rawLogin = await callDatabase(oldClientPd.login.bind(oldClientPd), ["cached@example.test", "legacy-raw-pass"]);
	assert.equal(rawLogin[0], null);
	assert.equal(rawLogin[1], 7);
	assert.equal(oldClientDb.state.updates.length, 1);
	assert.match(oldClientDb.state.updates[0].pass, /^scrypt\$16384\$8\$1\$/);
	assert.equal(oldClientDb.state.updates[0].id, 7);

	// Historical double hashes of the hex client digest and other legacy forms.
	const hexInner = crypto.createHash("sha256")
		.update(crypto.createHash("sha256").update("hex-legacy-pass").digest("hex"))
		.digest("hex");
	const hexDb = createAuthDatabase({ storedPass: hexInner });
	const hexPd = new PlayerDatabase(hexDb);
	const hexLogin = await callDatabase(hexPd.login.bind(hexPd), ["hex@example.test", "hex-legacy-pass"]);
	assert.equal(hexLogin[0], null);
	assert.equal(hexLogin[1], 7);
	assert.equal(hexDb.state.updates.length, 1);

	const base64RawHash = crypto.createHash("sha256")
		.update(Buffer.from("b64-legacy-pass", "utf8").toString("base64"))
		.digest("hex");
	const b64Db = createAuthDatabase({ storedPass: base64RawHash });
	const b64Pd = new PlayerDatabase(b64Db);
	const b64Login = await callDatabase(b64Pd.login.bind(b64Pd), ["b64@example.test", "b64-legacy-pass"]);
	assert.equal(b64Login[0], null);
	assert.equal(b64Login[1], 7);
});

test("password reset codes are stored hashed instead of plaintext", async function () {
	const db = createAuthDatabase();
	const pd = new PlayerDatabase(db);
	const result = await callDatabase(pd.forgot.bind(pd), ["user@example.test", "203.0.113.9", "raw-reset-code"]);
	assert.equal(result[0], null);
	assert.equal(result[1], true);
	assert.match(db.state.forgotArgs[1], /^sha256:[0-9a-f]{64}$/);
	assert.ok(!String(db.state.forgotArgs[1]).includes("raw-reset-code"));
	const code = db.state.forgotArgs[1];
	const playerSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"), "utf8");
	assert.match(playerSource, /INTERVAL 1 HOUR/);
	assert.ok(code.length <= 128);
});

test("common RateLimiter bounds buckets and resets windows", function () {
	const limiter = new RateLimiter({ windowMs: 1000, max: 2 });
	assert.equal(limiter.check("a", 0).allowed, true);
	assert.equal(limiter.check("a", 100).allowed, true);
	const blocked = limiter.check("a", 500);
	assert.equal(blocked.allowed, false);
	assert.equal(blocked.retryAfterMs, 500);
	assert.equal(limiter.check("a", 1000).allowed, true);
});

test("auth/session hardening wiring is present in server and client", function () {
	const server = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	const account = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Account.js"), "utf8");
	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	const switchSource = fs.readFileSync(path.join(root, "src", "server", "loadBalancer", "switch.js"), "utf8");
	assert.match(server, /pathname == "\/login"[\s\S]*?req\.method !== "POST"/);
	assert.match(server, /readJsonBody\(req, res, MAX_SMALL_BODY/);
	assert.match(server, /pathname == "\/status"[\s\S]*?players: sessions\.loggedInUsers\.length/);
	assert.doesNotMatch(server, /JSON\.stringify\(sessions\.loggedInUsers\)/);
	assert.match(server, /pathname == "\/sharepicture"[\s\S]*?readRawBody\(req, 10 \* MB/);
	assert.match(server, /pathname == "\/entercontest"[\s\S]*?readRawBody\(req, 15 \* MB/);
	assert.match(server, /validatePngBuffer/);
	assert.match(account, /postJSON\("\/login"/);
	assert.doesNotMatch(account, /localStorage\.setItem\("drawtogether-pass"/);
	assert.doesNotMatch(account, /CryptoJS\.SHA256\(unhashedPass\)/);
	assert.match(network, /You must be logged in to upload images/);
	assert.match(network, /banCheckDone/);
	assert.match(switchSource, /parsedUrl\.query\.key !== JOIN_CODE/);
	assert.match(switchSource, /Wrong update 'key'/);
});

test("player status no longer exposes session records", function () {
	const server = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	const statusStart = server.indexOf('if (parsedUrl.pathname == "/status")');
	assert.ok(statusStart !== -1);
	const statusEnd = server.indexOf('if (parsedUrl.pathname == "/setcoordfavorite")', statusStart);
	assert.ok(statusEnd > statusStart);
	const statusBlock = server.slice(statusStart, statusEnd);
	assert.doesNotMatch(statusBlock, /loggedInUsers\s*\)\s*\+|uKey|email/);
	assert.match(statusBlock, /sessions\.loggedInUsers\.length/);
});
