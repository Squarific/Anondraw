"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const MessageDatabase = require("../src/server/playerServer/scripts/MessageDatabase.js");

function createFakeDatabase(handler) {
	return {
		calls: [],
		query: function (sql, args, callback) {
			this.calls.push({ sql: sql, args: args });
			handler(sql, args || [], callback);
		}
	};
}

test("getMessages returns the latest window with hasMore and marks it read", function () {
	const rows = [];
	for (let id = 1; id <= 21; id++) {
		rows.push({ id: id, fromId: id % 2 ? 7 : 1, toId: id % 2 ? 1 : 7, message: "m" + id, send: new Date(2027, 0, 1, 0, 0, id), isRead: 1 });
	}
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT * FROM (") === 0) {
			assert.match(sql, /LIMIT 21/);
			assert.doesNotMatch(sql, /m\.send < \?/);
			callback(null, rows);
		} else if (sql.indexOf("UPDATE messages SET isRead = 1") === 0) {
			assert.match(sql, /isRead = 0/);
			callback(null, { affectedRows: 20 });
		} else {
			callback(new Error("Unexpected query: " + sql));
		}
	});
	const messages = new MessageDatabase(db);
	let result = null;
	messages.getMessages(1, 7, 0, function (err, page) {
		assert.equal(err, null);
		result = page;
	});
	assert.ok(result);
	assert.equal(result.hasMore, true);
	assert.equal(result.messages.length, 20);
	assert.equal(result.messages[0].id, 2);
	assert.equal(result.messages[19].id, 21);
	assert.equal(db.calls.length, 2);
	assert.deepEqual(db.calls[0].args, [1, 7, 7, 1]);
	assert.deepEqual(db.calls[1].args, [1, 7]);
});

test("getMessages pages with a validated conversation cursor and reports the final page", function () {
	const cursorSend = new Date(2027, 0, 1, 12, 0, 0);
	const olderRows = [];
	for (let id = 10; id <= 14; id++) {
		olderRows.push({ id: id, fromId: 7, toId: 1, message: "old" + id, send: cursorSend, isRead: 1 });
	}
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT send, id FROM messages") === 0) {
			assert.deepEqual(args, [15, 1, 7, 7, 1]);
			callback(null, [{ send: cursorSend, id: 15 }]);
		} else if (sql.indexOf("SELECT * FROM (") === 0) {
			assert.match(sql, /m\.send < \? OR \(m\.send = \? AND m\.id < \?\)/);
			assert.deepEqual(args, [1, 7, 7, 1, cursorSend, cursorSend, 15]);
			callback(null, olderRows);
		} else if (sql.indexOf("UPDATE messages SET isRead = 1") === 0) {
			callback(null, { affectedRows: 5 });
		} else {
			callback(new Error("Unexpected query: " + sql));
		}
	});
	const messages = new MessageDatabase(db);
	let result = null;
	messages.getMessages(1, 7, 15, function (err, page) {
		assert.equal(err, null);
		result = page;
	});
	assert.ok(result);
	assert.equal(result.hasMore, false);
	assert.equal(result.messages.length, 5);
	assert.deepEqual(result.messages.map(function (row) { return row.id; }), [10, 11, 12, 13, 14]);
});

test("getMessages rejects a cursor from another conversation without returning rows", function () {
	let updates = 0;
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT send, id FROM messages") === 0) {
			callback(null, []);
		} else {
			updates++;
			callback(null, { affectedRows: 0 });
		}
	});
	const messages = new MessageDatabase(db);
	let result = null;
	messages.getMessages(1, 7, 99, function (err, page) {
		assert.equal(err, null);
		result = page;
	});
	assert.deepEqual(JSON.parse(JSON.stringify(result)), { messages: [], hasMore: false });
	assert.equal(db.calls.length, 1);
	assert.equal(updates, 0);
});

test("markAllMessagesRead updates all unread inbound messages for the account", function () {
	let captured = null;
	const db = createFakeDatabase(function (sql, args, callback) {
		captured = { sql: sql, args: args };
		callback(null, { affectedRows: 3 });
	});
	const messages = new MessageDatabase(db);
	let result = null;
	messages.markAllMessagesRead(1, function (err, marked) {
		assert.equal(err, null);
		result = marked;
	});
	assert.equal(result, 3);
	assert.match(captured.sql, /UPDATE messages SET isRead = 1 WHERE toId = \? AND isRead = 0/);
	assert.deepEqual(captured.args, [1]);
});

function loadMessagesClient(xhrFactory) {
	const sandbox = {
		XMLHttpRequest: xhrFactory,
		JSON: JSON,
		encodeURIComponent: encodeURIComponent,
		Object: Object
	};
	vm.createContext(sandbox);
	const filePath = path.join(root, "src", "client", "src", "scripts", "Messages.js");
	vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	return sandbox.Messages;
}

test("Messages client omits absent before cursors and exposes markAllMessagesRead", function () {
	const requests = [];
	function FakeXHR() {
		this.listeners = {};
		this.readyState = 0;
		this.status = 0;
		this.responseText = "{}";
	}
	FakeXHR.prototype.open = function (method, url) {
		this.method = method;
		this.url = url;
		requests.push(this);
	};
	FakeXHR.prototype.send = function () {
		this.readyState = 4;
		this.status = 200;
		this.responseText = JSON.stringify({ messages: [], hasMore: false, marked: 2 });
		const listeners = this.listeners.readystatechange || [];
		for (const listener of listeners) listener.call(this);
	};
	FakeXHR.prototype.addEventListener = function (type, listener) {
		if (!this.listeners[type]) this.listeners[type] = [];
		this.listeners[type].push(listener);
	};
	const Messages = loadMessagesClient(FakeXHR);
	const client = new Messages("https://messages.test", { uKey: "key123" });

	let data = null;
	client.getMessages(7, undefined, function (err, response) {
		assert.equal(err, null);
		data = response;
	});
	assert.ok(data);
	assert.equal(requests[0].url, "https://messages.test/getmessages?uKey=key123&partner=7");
	assert.equal(requests[0].url.indexOf("undefined"), -1);

	client.getMessages(7, 42, function () {});
	assert.equal(requests[1].url, "https://messages.test/getmessages?uKey=key123&partner=7&before=42");

	client.markAllMessagesRead(function (err, response) {
		assert.equal(err, null);
		assert.equal(response.marked, 2);
	});
	assert.equal(requests[2].url, "https://messages.test/markallmessagesread?uKey=key123");
});
