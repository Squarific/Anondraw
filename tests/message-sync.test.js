"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const MessageDatabase = require("../src/server/playerServer/scripts/MessageDatabase.js");
const MessagePresence = require("../src/server/playerServer/scripts/MessagePresence.js");
const MessageRelay = require("../src/server/playerServer/scripts/MessageRelay.js");

function createPresenceDatabase() {
	const state = {
		rows: new Map(),
		queries: []
	};
	const db = {
		state: state,
		query: function (sql, values, callback) {
			if (typeof values === "function") {
				callback = values;
				values = [];
			}
			const normalized = String(sql).replace(/\s+/g, " ").trim();
			state.queries.push({ sql: normalized, values: values.slice() });
			let result;
			try {
				if (/^INSERT INTO message_presence \(connection_id, user_id, instance_id, connected_at, last_seen_at\) VALUES \(\?, \?, \?, \?, \?\) ON DUPLICATE KEY UPDATE/.test(normalized)) {
					state.rows.set(values[0], {
						connection_id: values[0],
						user_id: values[1],
						instance_id: values[2],
						connected_at: values[3],
						last_seen_at: values[4]
					});
					result = { affectedRows: 1 };
				} else if (/^UPDATE message_presence SET last_seen_at = \? WHERE instance_id = \?$/.test(normalized)) {
					let changed = 0;
					for (const row of state.rows.values()) {
						if (row.instance_id === values[1]) {
							row.last_seen_at = values[0];
							changed++;
						}
					}
					result = { affectedRows: changed };
				} else if (/^UPDATE message_presence SET last_seen_at = \? WHERE instance_id = \? AND connection_id IN \(\?(, \?)*\)$/.test(normalized)) {
					let changed = 0;
					const ids = new Set(values.slice(2));
					for (const row of state.rows.values()) {
						if (row.instance_id === values[1] && ids.has(row.connection_id)) {
							row.last_seen_at = values[0];
							changed++;
						}
					}
					result = { affectedRows: changed };
				} else if (/^DELETE FROM message_presence WHERE connection_id = \?$/.test(normalized)) {
					result = { affectedRows: state.rows.delete(values[0]) ? 1 : 0 };
				} else if (/^DELETE FROM message_presence WHERE instance_id = \?$/.test(normalized)) {
					let changed = 0;
					for (const [key, row] of Array.from(state.rows.entries())) {
						if (row.instance_id === values[0]) {
							state.rows.delete(key);
							changed++;
						}
					}
					result = { affectedRows: changed };
				} else if (/^SELECT connection_id FROM message_presence WHERE last_seen_at <= \? ORDER BY last_seen_at ASC LIMIT 500$/.test(normalized)) {
					result = Array.from(state.rows.values())
						.filter(function (row) { return row.last_seen_at <= values[0]; })
						.sort(function (a, b) { return a.last_seen_at - b.last_seen_at; })
						.slice(0, 500)
						.map(function (row) { return { connection_id: row.connection_id }; });
				} else if (/^DELETE FROM message_presence WHERE connection_id IN \(\?(, \?)*\) AND last_seen_at <= \?$/.test(normalized)) {
					let changed = 0;
					const cutoff = values[values.length - 1];
					for (const id of values.slice(0, -1)) {
						const row = state.rows.get(id);
						if (row && row.last_seen_at <= cutoff && state.rows.delete(id)) changed++;
					}
					result = { affectedRows: changed };
				} else if (/^SELECT DISTINCT user_id FROM message_presence WHERE last_seen_at > \?$/.test(normalized)) {
					const ids = new Set();
					for (const row of state.rows.values()) {
						if (row.last_seen_at > values[0]) ids.add(row.user_id);
					}
					result = Array.from(ids).map(function (id) { return { user_id: id }; });
				} else {
					throw new Error("Unexpected presence SQL: " + normalized);
				}
			} catch (err) {
				callback(err);
				return;
			}
			callback(null, result);
		}
	};
	return db;
}

function call(method, args) {
	return new Promise(function (resolve) {
		method.apply(null, args.concat(function () {
			resolve(Array.from(arguments));
		}));
	});
}

function createFakeMessageDatabase(initialRows) {
	const state = {
		rows: (initialRows || []).slice(),
		nextId: (initialRows || []).reduce(function (max, row) { return Math.max(max, row.id); }, 0) + 1,
		failNext: false,
		queries: []
	};
	return {
		state: state,
		getLatestMessageId: function (callback) {
			state.queries.push("latest");
			let max = 0;
			for (const row of state.rows) max = Math.max(max, row.id);
			callback(null, max);
		},
		getMessagesAfter: function (afterId, limit, callback) {
			state.queries.push({ afterId: afterId, limit: limit });
			if (state.failNext) {
				state.failNext = false;
				const err = new Error("simulated poll failure");
				err.code = "SIMULATED";
				callback(err);
				return;
			}
			const rows = state.rows
				.filter(function (row) { return row.id > afterId; })
				.sort(function (a, b) { return a.id - b.id; })
				.slice(0, limit);
			callback(null, rows);
		},
		insert: function (fromId, toId, message, send) {
			const id = state.nextId++;
			state.rows.push({
				id: id,
				fromId: fromId,
				toId: toId,
				message: message,
				send: send || new Date(20270101, 0, 1, 12, 0, id)
			});
			return id;
		}
	};
}

function createFakeSocket() {
	return {
		events: [],
		emit: function () {
			this.events.push(Array.from(arguments));
		}
	};
}

test("MessageDatabase notification polling queries use indexed message ids", async function () {
	const queries = [];
	const db = {
		query: function (sql, args, callback) {
			queries.push({ sql: String(sql).replace(/\s+/g, " ").trim(), args: args });
			if (sql.indexOf("COALESCE(MAX(id), 0)") !== -1) {
				callback(null, [{ maxId: 42 }]);
			} else if (sql.indexOf("WHERE id > ?") !== -1) {
				assert.deepEqual(args, [42, 100]);
				callback(null, [{ id: 43, fromId: 1, toId: 2, message: "hi", send: new Date() }]);
			} else {
				callback(new Error("Unexpected SQL: " + sql));
			}
		}
	};
	const messages = new MessageDatabase(db);
	const latest = await call(messages.getLatestMessageId.bind(messages), []);
	assert.equal(latest[0], null);
	assert.equal(latest[1], 42);
	const after = await call(messages.getMessagesAfter.bind(messages), [42, 100]);
	assert.equal(after[0], null);
	assert.equal(after[1].length, 1);
	assert.equal(after[1][0].id, 43);
	assert.match(queries[0].sql, /^SELECT COALESCE\(MAX\(id\), 0\) AS maxId FROM messages$/);
	assert.match(queries[1].sql, /^SELECT id, fromId, toId, message, send FROM messages WHERE id > \? ORDER BY id ASC LIMIT \?$/);
});

test("MessagePresence tracks shared sockets, heartbeats, cleanup and online users", async function () {
	const db = createPresenceDatabase();
	const presence = new MessagePresence(db);

	await call(presence.register.bind(presence), ["a:1", 7, "instance-a", 1000]);
	await call(presence.register.bind(presence), ["b:1", 7, "instance-b", 1000]);
	await call(presence.register.bind(presence), ["b:2", 8, "instance-b", 1000]);
	// Upsert keeps one row per connection and updates its timestamp.
	await call(presence.register.bind(presence), ["a:1", 7, "instance-a", 1200]);

	let online = await call(presence.getOnlineUserIds.bind(presence), [500]);
	assert.deepEqual(online[1].slice().sort(), [7, 8]);

	const touched = await call(presence.touchInstance.bind(presence), ["instance-a", 2000]);
	assert.equal(touched[1], 1);
	const cleaned = await call(presence.cleanupStale.bind(presence), [1500]);
	assert.equal(cleaned[1], 2);
	online = await call(presence.getOnlineUserIds.bind(presence), [1500]);
	assert.deepEqual(online[1], [7]);

	await call(presence.register.bind(presence), ["b:3", 9, "instance-b", 2500]);
	const removedInstance = await call(presence.removeInstance.bind(presence), ["instance-b"]);
	assert.equal(removedInstance[1], 1);
	const removed = await call(presence.remove.bind(presence), ["a:1"]);
	assert.equal(removed[1], 1);
	online = await call(presence.getOnlineUserIds.bind(presence), [0]);
	assert.deepEqual(online[1], []);
});

test("MessageRelay delivers new messages to local listeners across instances without duplicates", function () {
	const fake = createFakeMessageDatabase([
		{ id: 5, fromId: 1, toId: 2, message: "old", send: new Date(20270101, 0, 1, 11, 0, 5) }
	]);
	const listenersA = {};
	const listenersB = {};
	const relayA = new MessageRelay({
		messageDatabase: fake,
		listeners: listenersA,
		pollIntervalMs: 100000
	});
	const relayB = new MessageRelay({
		messageDatabase: fake,
		listeners: listenersB,
		pollIntervalMs: 100000
	});
	relayA.start();
	relayB.start();
	assert.equal(relayA.lastMessageId, 5, "relay starts at the current latest message");
	assert.equal(relayB.lastMessageId, 5);

	const socketB = createFakeSocket();
	listenersB[2] = [socketB];
	fake.insert(1, 2, "hello", new Date(20270101, 0, 1, 12, 0, 6));
	relayB.poll();
	assert.equal(socketB.events.length, 1);
	assert.equal(socketB.events[0][0], "message");
	assert.equal(socketB.events[0][1], 1);
	assert.equal(socketB.events[0][2], 2);
	assert.ok(socketB.events[0][3] instanceof Date);
	assert.equal(socketB.events[0][4], "hello");
	assert.equal(relayB.metrics.messagesDelivered, 1);
	assert.equal(relayB.metrics.socketsNotified, 1);
	assert.equal(relayB.getMetrics().initialized, true);

	relayB.poll();
	assert.equal(socketB.events.length, 1, "same message is not delivered twice");

	fake.insert(1, 3, "two sockets");
	const socketB2 = createFakeSocket();
	const socketB3 = createFakeSocket();
	listenersB[3] = [socketB2, socketB3, socketB2];
	relayB.poll();
	assert.equal(socketB2.events.length, 1);
	assert.equal(socketB3.events.length, 1);

	fake.insert(1, 4, "nobody listening");
	relayB.poll();
	assert.equal(relayB.metrics.messagesWithoutListeners, 1);

	fake.insert(2, 2, "from another instance");
	const socketA = createFakeSocket();
	listenersA[2] = [socketA];
	relayA.poll();
	assert.equal(socketA.events.length, 2, "relay A catches up independently from its own cursor");
	assert.equal(socketA.events[0][4], "hello");
	assert.equal(socketA.events[1][4], "from another instance");
	assert.equal(socketB.events.length, 1, "relay B already advanced past its delivered messages");

	const beforeErrors = relayB.metrics.errors;
	fake.state.failNext = true;
	const cursorBefore = relayB.lastMessageId;
	relayB.poll();
	assert.equal(relayB.metrics.errors, beforeErrors + 1);
	assert.equal(relayB.lastMessageId, cursorBefore, "failed poll must keep the cursor for retry");
	relayB.poll();
	assert.equal(relayB.metrics.errors, beforeErrors + 1);

	relayA.stop();
	relayB.stop();
});

test("shared message relay, presence and client online indicators are wired up", function () {
	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_message_presence.sql"), "utf8");
	assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS message_presence"));
	assert.ok(migration.includes("instance_id VARCHAR(64) NOT NULL"));
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.ok(schema.includes("CREATE TABLE IF NOT EXISTS message_presence"));
	const seed = fs.readFileSync(path.join(root, "data", "start", "schema_migrations.sql"), "utf8");
	assert.ok(seed.includes("'20270101_message_presence.sql'"));

	const server = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(server, /require\("\.\/scripts\/MessagePresence\.js"\)/);
	assert.match(server, /require\("\.\/scripts\/MessageRelay\.js"\)/);
	assert.match(server, /new MessageRelay\(/);
	assert.match(server, /messageRelay\.start\(\)/);
	assert.match(server, /messagePresence\.register\(/);
	assert.match(server, /messagePresence\.remove\(/);
	assert.match(server, /messagePresence\.touchInstance\(/);
	assert.match(server, /messagePresence\.cleanupStale\(/);
	assert.match(server, /presenceHeartbeatCount % 3 !== 0/);
	assert.match(server, /messagePresence\.getOnlineUserIds\(/);
	assert.match(server, /list\[l\]\.online = !!online\[Number\(list\[l\]\.partner\)\]/);
	assert.doesNotMatch(server, /listeners\[to\]\[k\]\.emit\("message"/);

	const messagesView = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "messages.js"), "utf8");
	assert.match(messagesView, /conversation-presence/);
	assert.match(messagesView, /item\.online/);
	assert.match(messagesView, /conversation-online-status/);
	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "components.css"), "utf8");
	assert.match(css, /\.conversation-presence/);
	assert.match(css, /\.conversation-online-status/);

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocols, /message_presence/);
	assert.match(protocols, /new rows from `messages`/);
	const databaseDocs = fs.readFileSync(path.join(root, "docs", "database.md"), "utf8");
	assert.match(databaseDocs, /\| `message_presence` \|/);
	const testsReadme = fs.readFileSync(path.join(root, "tests", "README.md"), "utf8");
	assert.match(testsReadme, /message-sync\.test\.js/);
});
