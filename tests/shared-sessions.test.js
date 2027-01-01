"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const Sessions = require(path.join(root, "src", "server", "playerServer", "scripts", "Sessions.js"));
const SessionStore = require(path.join(root, "src", "server", "playerServer", "scripts", "SessionStore.js"));

function normalizeSql(sql) {
	return String(sql).replace(/\s+/g, " ").trim();
}

function cloneRow(row) {
	return row ? Object.assign({}, row) : row;
}

function createSessionDatabase() {
	const state = {
		sessions: new Map(),
		meta: new Map(),
		queries: [],
		failPredicate: null
	};

	function fail(sql) {
		if (!state.failPredicate) return false;
		return state.failPredicate(normalizeSql(sql), sql);
	}

	function findRememberRow(tokenHash, now) {
		for (const row of state.sessions.values()) {
			if (row.remember_token_hash === tokenHash && row.remember_me === 1 &&
				row.remember_expires_at !== null && row.remember_expires_at > now) {
				return row;
			}
		}
		return null;
	}

	function duplicateError() {
		const err = new Error("duplicate session key");
		err.code = "ER_DUP_ENTRY";
		return err;
	}

	function query(sql, values, callback) {
		if (typeof values === "function") {
			callback = values;
			values = [];
		}
		values = Array.isArray(values) ? values.slice() : [];
		const normalized = normalizeSql(sql);
		state.queries.push({ sql: normalized, values: values.slice() });
		process.nextTick(function () {
			if (fail(sql)) {
				const err = new Error("simulated session database failure");
				err.code = "SIMULATED";
				callback(err);
				return;
			}
			let result;
			try {
				if (/^SELECT meta_value FROM user_sessions_meta WHERE meta_key = \? LIMIT 1$/.test(normalized)) {
					const value = state.meta.get(values[0]);
					result = value === undefined ? [] : [{ meta_value: value }];
				} else if (/^INSERT INTO user_sessions_meta \(meta_key, meta_value, updated_at\) VALUES \(\?, \?, \?\) ON DUPLICATE KEY UPDATE/.test(normalized)) {
					state.meta.set(values[0], values[1]);
					result = { affectedRows: 1 };
				} else if (/^INSERT INTO user_sessions \(key_hash, session_id, user_id, email, created_at, last_seen_at, expires_at, user_agent, ip, remember_me, remember_token_hash, remember_expires_at, last_remember_at\) VALUES /.test(normalized)) {
					for (const existing of state.sessions.values()) {
						if (existing.key_hash === values[0] || existing.session_id === values[1]) throw duplicateError();
					}
					state.sessions.set(values[0], {
						key_hash: values[0],
						session_id: values[1],
						user_id: values[2],
						email: values[3],
						created_at: values[4],
						last_seen_at: values[5],
						expires_at: values[6],
						user_agent: values[7],
						ip: values[8],
						remember_me: values[9],
						remember_token_hash: values[10],
						remember_expires_at: values[11],
						last_remember_at: values[12]
					});
					result = { affectedRows: 1 };
				} else if (/^INSERT IGNORE INTO user_sessions \(key_hash, session_id, user_id, email, created_at, last_seen_at, expires_at\) VALUES /.test(normalized)) {
					let inserted = 0;
					for (let k = 0; k + 6 < values.length; k += 7) {
						const keyHash = values[k];
						const sessionId = values[k + 1];
						let exists = false;
						for (const existing of state.sessions.values()) {
							if (existing.key_hash === keyHash || existing.session_id === sessionId) exists = true;
						}
						if (exists) continue;
						state.sessions.set(keyHash, {
							key_hash: keyHash,
							session_id: sessionId,
							user_id: values[k + 2],
							email: values[k + 3],
							created_at: values[k + 4],
							last_seen_at: values[k + 5],
							expires_at: values[k + 6],
							user_agent: "",
							ip: "",
							remember_me: 0,
							remember_token_hash: null,
							remember_expires_at: null,
							last_remember_at: null
						});
						inserted++;
					}
					result = { affectedRows: inserted };
				} else if (/^SELECT key_hash, session_id, user_id, email, created_at, last_seen_at, expires_at, user_agent, ip, remember_me, remember_token_hash, remember_expires_at, last_remember_at FROM user_sessions WHERE key_hash = \? AND expires_at > \? LIMIT 1$/.test(normalized)) {
					const row = state.sessions.get(values[0]);
					result = row && row.expires_at > values[1] ? [cloneRow(row)] : [];
				} else if (/^SELECT key_hash, session_id, user_id, email, created_at, last_seen_at, expires_at, user_agent, ip, remember_me, remember_token_hash, remember_expires_at, last_remember_at FROM user_sessions WHERE remember_token_hash = \? AND remember_me = 1 AND remember_expires_at > \? LIMIT 1$/.test(normalized)) {
					const row = findRememberRow(values[0], values[1]);
					result = row ? [cloneRow(row)] : [];
				} else if (/^UPDATE user_sessions SET last_seen_at = \?, expires_at = \?, remember_expires_at = CASE WHEN remember_me = 1 AND remember_token_hash IS NOT NULL AND remember_expires_at > \? THEN \? ELSE remember_expires_at END WHERE key_hash = \? AND expires_at > \?$/.test(normalized)) {
					const row = state.sessions.get(values[4]);
					if (row && row.expires_at > values[5]) {
						row.last_seen_at = values[0];
						row.expires_at = values[1];
						if (row.remember_me === 1 && row.remember_token_hash && row.remember_expires_at !== null && row.remember_expires_at > values[2]) {
							row.remember_expires_at = values[3];
						}
						result = { affectedRows: 1 };
					} else {
						result = { affectedRows: 0 };
					}
				} else if (/^UPDATE user_sessions SET key_hash = \?, last_seen_at = \?, expires_at = \?, user_agent = \?, ip = \?, remember_token_hash = \?, remember_expires_at = \?, last_remember_at = \? WHERE key_hash = \? AND remember_token_hash = \? AND remember_me = 1 AND remember_expires_at > \?$/.test(normalized)) {
					const oldKeyHash = values[8];
					const tokenHash = values[9];
					const row = state.sessions.get(oldKeyHash);
					if (row && row.remember_token_hash === tokenHash && row.remember_me === 1 && row.remember_expires_at !== null && row.remember_expires_at > values[10]) {
						if (values[0] !== oldKeyHash && state.sessions.has(values[0])) throw duplicateError();
						state.sessions.delete(oldKeyHash);
						row.key_hash = values[0];
						row.last_seen_at = values[1];
						row.expires_at = values[2];
						row.user_agent = values[3];
						row.ip = values[4];
						row.remember_token_hash = values[5];
						row.remember_expires_at = values[6];
						row.last_remember_at = values[7];
						state.sessions.set(row.key_hash, row);
						result = { affectedRows: 1 };
					} else {
						result = { affectedRows: 0 };
					}
				} else if (/^DELETE FROM user_sessions WHERE key_hash = \?$/.test(normalized)) {
					result = { affectedRows: state.sessions.delete(values[0]) ? 1 : 0 };
				} else if (/^DELETE FROM user_sessions WHERE user_id = \?$/.test(normalized)) {
					let removed = 0;
					for (const [key, row] of Array.from(state.sessions.entries())) {
						if (row.user_id === values[0]) {
							state.sessions.delete(key);
							removed++;
						}
					}
					result = { affectedRows: removed };
				} else if (/^SELECT COUNT\(\*\) AS count FROM user_sessions WHERE email = \? AND \(expires_at > \? OR \(remember_me = 1 AND remember_expires_at > \?\)\)$/.test(normalized)) {
					let count = 0;
					for (const row of state.sessions.values()) {
						if (row.email === values[0] && (row.expires_at > values[1] || (row.remember_me === 1 && row.remember_expires_at !== null && row.remember_expires_at > values[2]))) count++;
					}
					result = [{ count: count }];
				} else if (/^SELECT key_hash, session_id, user_id, email, last_seen_at, expires_at FROM user_sessions WHERE expires_at > \? ORDER BY last_seen_at DESC$/.test(normalized)) {
					result = Array.from(state.sessions.values())
						.filter(function (row) { return row.expires_at > values[0]; })
						.sort(function (a, b) { return b.last_seen_at - a.last_seen_at; })
						.map(function (row) {
							return {
								key_hash: row.key_hash,
								session_id: row.session_id,
								user_id: row.user_id,
								email: row.email,
								last_seen_at: row.last_seen_at,
								expires_at: row.expires_at
							};
						});
				} else if (/^SELECT session_id, user_id, email, created_at, last_seen_at, expires_at, user_agent, ip, remember_me, remember_expires_at, last_remember_at FROM user_sessions WHERE user_id = \? AND \(expires_at > \? OR \(remember_me = 1 AND remember_expires_at > \?\)\) ORDER BY last_seen_at DESC$/.test(normalized)) {
					result = Array.from(state.sessions.values())
						.filter(function (row) {
							return row.user_id === values[0] &&
								(row.expires_at > values[1] || (row.remember_me === 1 && row.remember_expires_at !== null && row.remember_expires_at > values[2]));
						})
						.sort(function (a, b) { return b.last_seen_at - a.last_seen_at; })
						.map(function (row) {
							return {
								session_id: row.session_id,
								user_id: row.user_id,
								email: row.email,
								created_at: row.created_at,
								last_seen_at: row.last_seen_at,
								expires_at: row.expires_at,
								user_agent: row.user_agent,
								ip: row.ip,
								remember_me: row.remember_me,
								remember_expires_at: row.remember_expires_at,
								last_remember_at: row.last_remember_at
							};
						});
				} else if (/^DELETE FROM user_sessions WHERE user_id = \? AND session_id = \?$/.test(normalized)) {
					let removed = 0;
					for (const [key, row] of Array.from(state.sessions.entries())) {
						if (row.user_id === values[0] && row.session_id === values[1]) {
							state.sessions.delete(key);
							removed++;
						}
					}
					result = { affectedRows: removed };
				} else if (/^DELETE FROM user_sessions WHERE user_id = \? AND session_id <> \?$/.test(normalized)) {
					let removed = 0;
					for (const [key, row] of Array.from(state.sessions.entries())) {
						if (row.user_id === values[0] && row.session_id !== values[1]) {
							state.sessions.delete(key);
							removed++;
						}
					}
					result = { affectedRows: removed };
				} else if (/^DELETE FROM user_sessions WHERE expires_at <= \? AND \(remember_me = 0 OR remember_expires_at IS NULL OR remember_expires_at <= \?\)$/.test(normalized)) {
					let removed = 0;
					for (const [key, row] of Array.from(state.sessions.entries())) {
						if (row.expires_at <= values[0] &&
							(row.remember_me === 0 || row.remember_expires_at === null || row.remember_expires_at <= values[1])) {
							state.sessions.delete(key);
							removed++;
						}
					}
					result = { affectedRows: removed };
				} else {
					throw new Error("Unexpected session SQL: " + normalized);
				}
			} catch (err) {
				callback(err);
				return;
			}
			callback(null, result);
		});
	}

	return {
		state: state,
		query: query
	};
}

function addSession(sessions, id, email, options) {
	return new Promise(function (resolve) {
		sessions.addSession(id, email, options || {}, function (err, uKey, meta) {
			resolve({ err: err, uKey: uKey, meta: meta });
		});
	});
}

function rememberSession(sessions, token, options) {
	return new Promise(function (resolve) {
		sessions.remember(token, options || {}, function (err, user, meta) {
			resolve({ err: err, user: user, meta: meta });
		});
	});
}

function listUserSessions(sessions, userId, currentSessionId) {
	return new Promise(function (resolve) {
		sessions.listUserSessions(userId, currentSessionId, function (err, list) {
			resolve({ err: err, list: list });
		});
	});
}

function revokeSession(sessions, userId, sessionId) {
	return new Promise(function (resolve) {
		sessions.revokeSession(userId, sessionId, function (err, removed) {
			resolve({ err: err, removed: removed });
		});
	});
}

function revokeOtherSessions(sessions, userId, currentSessionId) {
	return new Promise(function (resolve) {
		sessions.revokeOtherSessions(userId, currentSessionId, function (err, removed) {
			resolve({ err: err, removed: removed });
		});
	});
}

function resolveSession(sessions, uKey) {
	return new Promise(function (resolve) {
		sessions.resolve(uKey, function (err, user) {
			resolve({ err: err, user: user });
		});
	});
}

function logoutSession(sessions, uKey) {
	return new Promise(function (resolve) {
		sessions.logout(uKey, function (err) { resolve(err || null); });
	});
}

function logoutUserSessions(sessions, id) {
	return new Promise(function (resolve) {
		sessions.logoutUser(id, function (err) { resolve(err || null); });
	});
}

function countSessions(sessions, email) {
	return new Promise(function (resolve) {
		sessions.tooManySessions(email, function (err, tooMany) {
			resolve({ err: err, tooMany: tooMany });
		});
	});
}

function cleanSessions(sessions) {
	return new Promise(function (resolve) {
		sessions.cleanUsers(function (err) { resolve(err || null); });
	});
}

async function waitForStore(sessions) {
	for (let attempt = 0; attempt < 100 && !sessions.storeReady; attempt++) {
		await new Promise(function (resolve) { setImmediate(resolve); });
	}
	assert.equal(sessions.storeReady, true, "shared session store should become ready");
}

function tempSessionFile(contents) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-sessions-"));
	const file = path.join(dir, ".sessions.json");
	if (contents !== undefined) fs.writeFileSync(file, contents, "utf8");
	return { dir: dir, file: file };
}

test("shared session migrations, store and player-server wiring are present", function () {
	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_user_sessions.sql"), "utf8");
	assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS user_sessions"));
	assert.ok(migration.includes("key_hash CHAR(64) NOT NULL"));
	assert.ok(migration.includes("last_seen_at BIGINT NOT NULL"));
	assert.ok(migration.includes("expires_at BIGINT NOT NULL"));
	assert.ok(migration.includes("KEY user_sessions_expires_at (expires_at)"));
	assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS user_sessions_meta"));
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.ok(schema.includes("CREATE TABLE IF NOT EXISTS user_sessions"));
	assert.ok(schema.includes("CREATE TABLE IF NOT EXISTS user_sessions_meta"));
	const rememberMigration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_user_sessions_remember.sql"), "utf8");
	assert.ok(rememberMigration.includes("ADD COLUMN session_id CHAR(48)"));
	assert.ok(rememberMigration.includes("ADD COLUMN remember_token_hash CHAR(64)"));
	assert.ok(rememberMigration.includes("ADD COLUMN remember_expires_at BIGINT"));
	const seed = fs.readFileSync(path.join(root, "data", "start", "schema_migrations.sql"), "utf8");
	assert.ok(seed.includes("'20270101_user_sessions.sql'"));
	assert.ok(seed.includes("'20270101_user_sessions_remember.sql'"));
	assert.ok(schema.includes("session_id CHAR(48) NOT NULL"));
	assert.ok(schema.includes("remember_token_hash CHAR(64)"));

	const sessionsSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "Sessions.js"), "utf8");
	const storeSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "SessionStore.js"), "utf8");
	const playerSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(storeSource, /sha256/);
	assert.match(storeSource, /FROM user_sessions/);
	assert.match(storeSource, /INSERT IGNORE INTO user_sessions/);
	assert.match(storeSource, /findByRememberToken/);
	assert.match(storeSource, /listForUser/);
	assert.match(storeSource, /revokeOtherSessions/);
	assert.match(sessionsSource, /AsyncLocalStorage/);
	assert.match(sessionsSource, /legacy_sessions_file_imported/);
	assert.match(sessionsSource, /rememberMeDuration/);
	assert.match(sessionsSource, /listUserSessions/);
	assert.doesNotMatch(sessionsSource, /console\.log\([^;\n]*uKey/);
	assert.doesNotMatch(storeSource, /console\.log/);
	assert.match(playerSource, /new Sessions\(\{ database: database \}\)/);
	assert.match(playerSource, /resolveRequestSessionUsers/);
	assert.match(playerSource, /sessions\.resolve\(key/);
	assert.match(playerSource, /sessions\.addSession\(id, email, \{/);
	assert.match(playerSource, /sessions\.tooManySessions\(email, function/);
	assert.match(playerSource, /sessions\.logout\(uKey, function/);
	assert.match(playerSource, /pathname == "\/remember"/);
	assert.match(playerSource, /pathname == "\/getsessions"/);
	assert.match(playerSource, /pathname == "\/revokesession"/);
	assert.match(playerSource, /pathname == "\/revokeothersessions"/);
	assert.doesNotMatch(playerSource, /var uKey = sessions\.addSession\(/);
	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("user_sessions"));
	assert.ok(protocols.includes("rememberToken"));
	const databaseDocs = fs.readFileSync(path.join(root, "docs", "database.md"), "utf8");
	assert.ok(databaseDocs.includes("user_sessions"));
	assert.ok(databaseDocs.includes("remember_token_hash"));
	const testsReadme = fs.readFileSync(path.join(root, "tests", "README.md"), "utf8");
	assert.ok(testsReadme.includes("shared-sessions.test.js"));
});

test("login on one player server validates on another and logout invalidates everywhere", async function () {
	const dir = tempSessionFile();
	const logs = [];
	const originalLog = console.log;
	console.log = function () { logs.push(Array.from(arguments).join(" ")); };
	try {
		const db = createSessionDatabase();
		const clock = { now: 1000000 };
		const options = function (file) {
			return {
				database: db,
				file: file,
				now: function () { return clock.now; }
			};
		};
		const serverA = new Sessions(options(path.join(dir.dir, "a.sessions.json")));
		const serverB = new Sessions(options(path.join(dir.dir, "b.sessions.json")));
		await waitForStore(serverA);
		await waitForStore(serverB);

		const created = await addSession(serverA, 7, "a@example.test");
		assert.equal(created.err, null);
		assert.match(created.uKey, /^[a-z0-9]{32}$/);
		const key = created.uKey;
		const keyHash = SessionStore.hashKey(key);
		assert.equal(db.state.sessions.size, 1);
		const row = db.state.sessions.get(keyHash);
		assert.equal(row.user_id, 7);
		assert.equal(row.email, "a@example.test");
		assert.equal(row.key_hash, keyHash);
		assert.ok(!Object.values(row).includes(key), "raw session keys must not be stored");
		assert.ok(db.state.queries.every(function (entry) {
			return !entry.values.includes(key);
		}), "raw session keys must not be passed to persisted queries");
		assert.ok(logs.every(function (line) { return !line.includes(key); }), "raw session keys must not be logged");

		const onB = await resolveSession(serverB, key);
		assert.equal(onB.err, null);
		assert.equal(onB.user.id, 7);
		assert.equal(onB.user.email, "a@example.test");
		assert.equal(serverB.metrics.storeReads, 1);
		assert.equal(serverB.metrics.storeWrites, 1);

		let contextUser = null;
		serverB.runWithContext(new Map([[key, onB.user]]), function () {
			contextUser = serverB.getUser("uKey", key);
		});
		assert.equal(contextUser.id, 7);
		assert.equal(serverB.getUser("uKey", key).id, 7, "mirror fallback resolves the validated session");

		await logoutSession(serverA, key);
		assert.equal(db.state.sessions.size, 0);
		const afterLogout = await resolveSession(serverB, key);
		assert.equal(afterLogout.err, null);
		assert.equal(afterLogout.user, null);
		assert.equal(serverB.getUser("uKey", key), null);
		assert.equal(serverA.metrics.logouts, 1);
		assert.ok(logs.every(function (line) { return !line.includes(key); }));
	} finally {
		console.log = originalLog;
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});

test("sessions slide on activity and expired sessions are rejected and cleaned up", async function () {
	const dir = tempSessionFile();
	try {
		const db = createSessionDatabase();
		const clock = { now: 2000000 };
		const options = function (file) {
			return {
				database: db,
				file: file,
				stayLoggedIn: 30000,
				now: function () { return clock.now; }
			};
		};
		const serverA = new Sessions(options(path.join(dir.dir, "a.sessions.json")));
		const serverB = new Sessions(options(path.join(dir.dir, "b.sessions.json")));
		await waitForStore(serverA);
		await waitForStore(serverB);

		const created = await addSession(serverA, 11, "slide@example.test");
		const key = created.uKey;
		clock.now += 20000;
		const active = await resolveSession(serverB, key);
		assert.equal(active.user.id, 11);
		const row = db.state.sessions.get(SessionStore.hashKey(key));
		assert.equal(row.last_seen_at, clock.now);
		assert.equal(row.expires_at, clock.now + 30000);

		clock.now = row.expires_at - 1;
		const stillActive = await resolveSession(serverB, key);
		assert.equal(stillActive.user.id, 11);

		clock.now = stillActive.user.expiresAt + 1;
		const expired = await resolveSession(serverB, key);
		assert.equal(expired.user, null);
		assert.equal(db.state.sessions.size, 1, "expired row remains until cleanup");
		await cleanSessions(serverA);
		assert.equal(db.state.sessions.size, 0);
		assert.equal(serverA.metrics.expiredSessions, 1);
		assert.equal(serverA.metrics.cleanupRuns, 1);

		const second = await addSession(serverA, 12, "fresh@example.test");
		await cleanSessions(serverB);
		assert.equal((await resolveSession(serverA, second.uKey)).user.id, 12);
	} finally {
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});

test("session limits and logout are shared across player servers", async function () {
	const dir = tempSessionFile();
	try {
		const db = createSessionDatabase();
		const clock = { now: 3000000 };
		const options = function (file) {
			return {
				database: db,
				file: file,
				maxSessions: 1,
				stayLoggedIn: 30000,
				now: function () { return clock.now; }
			};
		};
		const serverA = new Sessions(options(path.join(dir.dir, "a.sessions.json")));
		const serverB = new Sessions(options(path.join(dir.dir, "b.sessions.json")));
		await waitForStore(serverA);
		await waitForStore(serverB);

		const first = await addSession(serverA, 21, "limit@example.test");
		const limitedOnB = await countSessions(serverB, "limit@example.test");
		assert.equal(limitedOnB.tooMany, true);
		const otherEmail = await countSessions(serverB, "other@example.test");
		assert.equal(otherEmail.tooMany, false);

		await logoutSession(serverB, first.uKey);
		const freeAgain = await countSessions(serverA, "limit@example.test");
		assert.equal(freeAgain.tooMany, false);

		const second = await addSession(serverB, 21, "limit@example.test");
		clock.now += 30001;
		const expiredFreesSlot = await countSessions(serverA, "limit@example.test");
		assert.equal(expiredFreesSlot.tooMany, false);

		await logoutUserSessions(serverA, 21);
		assert.equal(db.state.sessions.size, 0);
		assert.equal(second.err, null);
	} finally {
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});

test("legacy sessions file imports once, survives restarts and is not resurrected", async function () {
	const legacyKey = "legacykey123456789012345678901234";
	const expiredKey = "expiredkey12345678901234567890123";
	const clock = { now: 4000000 };
	const fileContent = JSON.stringify([
		{ id: 9, email: "legacy@example.test", uKey: legacyKey, lastUpdate: clock.now - 1000 },
		{ id: 10, email: "expired@example.test", uKey: expiredKey, lastUpdate: clock.now - 60000 }
	]);
	const dir = tempSessionFile(fileContent);
	try {
		const db = createSessionDatabase();
		const options = function () {
			return {
				database: db,
				file: dir.file,
				stayLoggedIn: 30000,
				now: function () { return clock.now; }
			};
		};
		const serverA = new Sessions(options());
		await waitForStore(serverA);
		assert.equal(serverA.metrics.importedLegacy, 1);
		assert.equal(db.state.sessions.size, 1);
		assert.equal(db.state.meta.has("legacy_sessions_file_imported"), true);
		const legacyHash = SessionStore.hashKey(legacyKey);
		assert.ok(db.state.sessions.has(legacyHash));
		assert.equal(db.state.sessions.has(SessionStore.hashKey(expiredKey)), false);
		const legacyResolved = await resolveSession(serverA, legacyKey);
		assert.equal(legacyResolved.user.id, 9);
		assert.ok(db.state.queries.every(function (entry) {
			return !entry.values.includes(legacyKey);
		}), "legacy session keys must be hashed before persistence");

		const fresh = await addSession(serverA, 15, "fresh@example.test");
		await logoutSession(serverA, legacyKey);
		assert.equal((await resolveSession(serverA, legacyKey)).user, null);

		const serverB = new Sessions(options());
		await waitForStore(serverB);
		assert.equal(serverB.metrics.importedLegacy, 0, "legacy file must import only once per database");
		assert.equal((await resolveSession(serverB, legacyKey)).user, null, "logged-out legacy session must not be resurrected");
		assert.equal((await resolveSession(serverB, fresh.uKey)).user.id, 15, "restart keeps shared sessions");
		assert.equal(fs.readFileSync(dir.file, "utf8"), fileContent, "legacy sessions file stays untouched");
	} finally {
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});

test("remember-me sessions issue opaque tokens and restore after the short session expires", async function () {
	const dir = tempSessionFile();
	try {
		const db = createSessionDatabase();
		const clock = { now: 6000000 };
		const options = function (file) {
			return {
				database: db,
				file: file,
				now: function () { return clock.now; }
			};
		};
		const serverA = new Sessions(options(path.join(dir.dir, "a.sessions.json")));
		const serverB = new Sessions(options(path.join(dir.dir, "b.sessions.json")));
		await waitForStore(serverA);
		await waitForStore(serverB);

		const created = await addSession(serverA, 55, "remember@example.test", {
			rememberMe: true,
			userAgent: "TestBrowser/1.0 (Windows)",
			ip: "203.0.113.5"
		});
		assert.equal(created.err, null);
		assert.match(created.meta.sessionId, /^[a-f0-9]{48}$/);
		assert.match(created.meta.rememberToken, /^[A-Za-z0-9_-]{43}$/);
		const token = created.meta.rememberToken;
		assert.equal(created.meta.rememberExpiresAt, clock.now + 30 * 24 * 60 * 60 * 1000);
		const row = db.state.sessions.get(SessionStore.hashKey(created.uKey));
		assert.equal(row.session_id, created.meta.sessionId);
		assert.equal(row.user_agent, "TestBrowser/1.0 (Windows)");
		assert.equal(row.ip, "203.0.113.5");
		assert.equal(row.remember_me, 1);
		assert.equal(row.remember_token_hash, SessionStore.hashKey(token));
		assert.ok(!Object.values(row).includes(token));
		assert.ok(db.state.queries.every(function (entry) {
			return !entry.values.includes(token) && !entry.values.includes(created.uKey);
		}), "raw remember and session tokens must not be persisted");

		clock.now += 10 * 60 * 1000;
		const active = await resolveSession(serverB, created.uKey);
		assert.equal(active.user.id, 55);
		assert.equal(active.user.sessionId, created.meta.sessionId);
		assert.equal(active.user.rememberMe, true);
		assert.equal(row.last_seen_at, clock.now);
		assert.equal(row.remember_expires_at, clock.now + 30 * 24 * 60 * 60 * 1000);

		clock.now += 31 * 60 * 1000;
		assert.equal((await resolveSession(serverB, created.uKey)).user, null);
		assert.equal(db.state.sessions.size, 1, "remembered row must survive short session expiry");

		const restored = await rememberSession(serverB, token, {
			userAgent: "TestBrowser/1.0 (Windows)",
			ip: "203.0.113.5"
		});
		assert.equal(restored.err, null);
		assert.equal(restored.user.id, 55);
		assert.equal(restored.user.sessionId, created.meta.sessionId);
		assert.notEqual(restored.user.uKey, created.uKey);
		assert.equal(restored.user.rememberMe, true);
		assert.notEqual(restored.meta.rememberToken, token);
		assert.match(restored.meta.rememberToken, /^[A-Za-z0-9_-]{43}$/);
		const rotatedToken = restored.meta.rememberToken;
		assert.equal(restored.meta.rememberExpiresAt, clock.now + 30 * 24 * 60 * 60 * 1000);
		assert.equal(db.state.sessions.size, 1, "restoring rotates the uKey on the same session row");
		assert.equal((await resolveSession(serverA, created.uKey)).user, null);
		assert.equal((await resolveSession(serverA, restored.user.uKey)).user.id, 55);
		assert.equal(serverB.metrics.rememberRestores, 1);
		assert.equal((await rememberSession(serverB, token, {})).user, null, "rotated remember tokens cannot be replayed");
		assert.equal((await rememberSession(serverB, "not-a-real-token", {})).user, null);

		clock.now = restored.meta.rememberExpiresAt + 1;
		assert.equal((await resolveSession(serverA, restored.user.uKey)).user, null);
		assert.equal((await rememberSession(serverA, rotatedToken, {})).user, null);
		await cleanSessions(serverA);
		assert.equal(db.state.sessions.size, 0);
	} finally {
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});

test("session management lists, revokes individual sessions and logs out other sessions", async function () {
	const dir = tempSessionFile();
	try {
		const db = createSessionDatabase();
		const clock = { now: 7000000 };
		const options = function (file) {
			return {
				database: db,
				file: file,
				now: function () { return clock.now; }
			};
		};
		const serverA = new Sessions(options(path.join(dir.dir, "a.sessions.json")));
		const serverB = new Sessions(options(path.join(dir.dir, "b.sessions.json")));
		await waitForStore(serverA);
		await waitForStore(serverB);

		const first = await addSession(serverA, 77, "multi@example.test", {
			rememberMe: true, userAgent: "DeviceOne/1", ip: "198.51.100.1"
		});
		clock.now += 1000;
		const second = await addSession(serverB, 77, "multi@example.test", {
			rememberMe: false, userAgent: "DeviceTwo/2", ip: "198.51.100.2"
		});
		clock.now += 1000;
		const third = await addSession(serverA, 77, "multi@example.test", {
			rememberMe: true, userAgent: "DeviceThree/3", ip: "198.51.100.3"
		});
		clock.now += 1000;
		const fourth = await addSession(serverB, 77, "multi@example.test", {
			rememberMe: true, userAgent: "DeviceFour/4", ip: "198.51.100.4"
		});
		assert.ok(first.meta.sessionId && second.meta.sessionId && third.meta.sessionId && fourth.meta.sessionId);

		const listed = await listUserSessions(serverA, 77, first.meta.sessionId);
		assert.equal(listed.err, null);
		assert.equal(listed.list.length, 4);
		const current = listed.list.filter(function (session) { return session.current; });
		assert.equal(current.length, 1);
		assert.equal(current[0].id, first.meta.sessionId);
		const byId = new Map(listed.list.map(function (session) { return [session.id, session]; }));
		assert.equal(byId.get(first.meta.sessionId).rememberMe, true);
		assert.equal(byId.get(second.meta.sessionId).rememberMe, false);
		assert.equal(byId.get(second.meta.sessionId).userAgent, "DeviceTwo/2");
		assert.equal(byId.get(second.meta.sessionId).ip, "198.51.100.2");
		for (const session of listed.list) {
			assert.equal(session.keyHash, undefined);
			assert.equal(session.uKey, undefined);
			assert.equal(session.rememberTokenHash, undefined);
		}

		const crossUser = await revokeSession(serverB, 999, second.meta.sessionId);
		assert.equal(crossUser.removed, 0);
		assert.equal((await resolveSession(serverA, second.uKey)).user.id, 77);

		const revokedSecond = await revokeSession(serverA, 77, second.meta.sessionId);
		assert.equal(revokedSecond.err, null);
		assert.equal(revokedSecond.removed, 1);
		assert.equal((await resolveSession(serverA, second.uKey)).user, null);

		const revokedThird = await revokeSession(serverA, 77, third.meta.sessionId);
		assert.equal(revokedThird.removed, 1);
		assert.equal((await rememberSession(serverA, third.meta.rememberToken, {})).user, null);

		const afterRevokes = await listUserSessions(serverA, 77, first.meta.sessionId);
		assert.equal(afterRevokes.list.length, 2);
		assert.deepEqual(afterRevokes.list.map(function (session) { return session.id; }).sort(), [
			first.meta.sessionId, fourth.meta.sessionId
		].sort());

		const others = await revokeOtherSessions(serverA, 77, first.meta.sessionId);
		assert.equal(others.err, null);
		assert.equal(others.removed, 1);
		assert.equal((await resolveSession(serverA, fourth.uKey)).user, null);
		assert.equal((await rememberSession(serverA, fourth.meta.rememberToken, {})).user, null);
		assert.equal((await resolveSession(serverB, first.uKey)).user.id, 77);
		const finalList = await listUserSessions(serverB, 77, first.meta.sessionId);
		assert.equal(finalList.list.length, 1);
		assert.equal(finalList.list[0].id, first.meta.sessionId);
		assert.equal(finalList.list[0].current, true);

		await logoutSession(serverA, first.uKey);
		assert.equal((await rememberSession(serverA, first.meta.rememberToken, {})).user, null);
		assert.equal((await listUserSessions(serverA, 77, first.meta.sessionId)).list.length, 0);
	} finally {
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});

test("local fallback supports remember-me tokens without a database", async function () {
	const dir = tempSessionFile();
	try {
		const clock = { now: 8000000 };
		const sessions = new Sessions({
			file: dir.file,
			now: function () { return clock.now; },
			rememberMeDuration: 60 * 60 * 1000
		});
		let sessionKey = null;
		let meta = null;
		sessions.addSession(88, "local-remember@example.test", {
			rememberMe: true,
			userAgent: "LocalBrowser/1",
			ip: "127.0.0.1"
		}, function (err, uKey, sessionMeta) {
			sessionKey = uKey;
			meta = sessionMeta;
		});
		assert.match(sessionKey, /^[a-z0-9]{32}$/);
		assert.match(meta.rememberToken, /^[A-Za-z0-9_-]{43}$/);
		assert.equal(sessions.getUser("uKey", sessionKey).id, 88);

		clock.now += 31 * 60 * 1000;
		assert.equal((await resolveSession(sessions, sessionKey)).user, null);
		const restored = await rememberSession(sessions, meta.rememberToken, {
			userAgent: "LocalBrowser/1",
			ip: "127.0.0.1"
		});
		assert.equal(restored.err, null);
		assert.equal(restored.user.id, 88);
		assert.notEqual(restored.user.uKey, sessionKey);
		assert.equal(restored.user.sessionId, meta.sessionId);
		assert.equal((await resolveSession(sessions, restored.user.uKey)).user.id, 88);
		assert.notEqual(restored.meta.rememberToken, meta.rememberToken);
		assert.equal((await rememberSession(sessions, meta.rememberToken, {})).user, null);
		const rotatedLocalToken = restored.meta.rememberToken;

		clock.now += 61 * 60 * 1000;
		assert.equal((await resolveSession(sessions, restored.user.uKey)).user, null);
		assert.equal((await rememberSession(sessions, rotatedLocalToken, {})).user, null);
	} finally {
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});

test("Sessions without a database keeps local file fallback behavior", function () {
	const dir = tempSessionFile();
	const clock = { now: 4500000 };
	try {
		const options = { file: dir.file, now: function () { return clock.now; } };
		const sessions = new Sessions(options);
		const key = sessions.addSession(41, "local-file@example.test");
		assert.match(key, /^[a-z0-9]{32}$/);
		assert.equal(sessions.getUser("uKey", key).id, 41);
		assert.equal(sessions.loggedIn(key), true);
		assert.equal(sessions.tooManySessions("local-file@example.test"), false);
		const saved = JSON.parse(fs.readFileSync(dir.file, "utf8"));
		assert.equal(saved.length, 1);
		assert.equal(saved[0].uKey, key);
		sessions.logout(key);
		assert.equal(sessions.getUser("uKey", key), null);

		const secondKey = sessions.addSession(42, "reload@example.test");
		sessions.flush();
		const reloaded = new Sessions(options);
		assert.equal(reloaded.getUser("uKey", secondKey).id, 42);
		reloaded.logout(secondKey);
		assert.equal(reloaded.getUser("uKey", secondKey), null);
	} finally {
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});

test("shared session store failures fall back to local sessions without logging keys", async function () {
	const dir = tempSessionFile();
	const logs = [];
	const originalLog = console.log;
	console.log = function () { logs.push(Array.from(arguments).join(" ")); };
	try {
		const db = createSessionDatabase();
		const clock = { now: 5000000 };
		db.state.failPredicate = function () { return true; };
		const server = new Sessions({
			database: db,
			file: path.join(dir.dir, "fallback.sessions.json"),
			now: function () { return clock.now; }
		});
		await new Promise(function (resolve) { setImmediate(resolve); });
		assert.equal(server.storeReady, false);
		const created = await addSession(server, 31, "fallback@example.test");
		assert.equal(created.err, null);
		assert.match(created.uKey, /^[a-z0-9]{32}$/);
		assert.equal(server.metrics.fallbackAdds, 1);
		const unavailableRemember = await rememberSession(server, "stored-remember-token", {});
		assert.equal(unavailableRemember.err, "Could not restore session.", "store failures stay retryable instead of invalidating the token");
		assert.equal(unavailableRemember.user, undefined);
		const resolved = await resolveSession(server, created.uKey);
		assert.equal(resolved.user.id, 31);
		await logoutSession(server, created.uKey);
		assert.equal((await resolveSession(server, created.uKey)).user, null);
		assert.equal(fs.existsSync(path.join(dir.dir, "fallback.sessions.json")), false, "fallback mode does not overwrite legacy session files");
		assert.ok(logs.every(function (line) { return !line.includes(created.uKey); }));

		// A healthy store that fails only on insert keeps the session locally until logout.
		const healthyDb = createSessionDatabase();
		const healthy = new Sessions({
			database: healthyDb,
			file: path.join(dir.dir, "healthy.sessions.json"),
			now: function () { return clock.now; }
		});
		await waitForStore(healthy);
		healthyDb.state.failPredicate = function (sql) {
			return /^INSERT INTO user_sessions /.test(sql);
		};
		const fallback = await addSession(healthy, 32, "local@example.test");
		assert.equal(fallback.err, null);
		assert.equal(healthy.metrics.fallbackAdds, 1);
		const fallbackResolved = await resolveSession(healthy, fallback.uKey);
		assert.equal(fallbackResolved.user.id, 32);
		await logoutSession(healthy, fallback.uKey);
		assert.equal((await resolveSession(healthy, fallback.uKey)).user, null);
		assert.ok(logs.every(function (line) { return !line.includes(fallback.uKey); }));
	} finally {
		console.log = originalLog;
		fs.rmSync(dir.dir, { recursive: true, force: true });
	}
});
