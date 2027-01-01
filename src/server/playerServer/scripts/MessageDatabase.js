var MESSAGES_PER_REQUEST = 20;

function MessageDatabase (database) {
	this.database = database;
}

/* callback(err, messageId) */
MessageDatabase.prototype.addMessage = function addMessage (userId, to, message, callback) {
	this.database.query("INSERT INTO messages (fromId, toId, message, send, isRead) VALUES (?, ?, ?, ?, 0)", [userId, to, message, new Date()], function (err, results, fields) {
		callback(err, results && results.insertId);
	});
};

MessageDatabase.prototype.getMessageList = function getMessageList (userId, callback) {
	var query =
		"SELECT p.partner, u.last_username, p.isRead, lm.message AS lastMessage, lm.send AS lastSend, " +
		"CASE WHEN lm.fromId = ? THEN 1 ELSE 0 END AS lastFromSelf " +
		"FROM (" +
			"SELECT partner, CAST(MIN(isRead) AS UNSIGNED) AS isRead FROM (" +
				"SELECT toId AS partner, 1 AS isRead FROM messages WHERE fromId = ? " +
				"UNION ALL " +
				"SELECT fromId AS partner, isRead FROM messages WHERE toId = ?" +
			") AS allMessages GROUP BY partner" +
		") AS p " +
		"JOIN users u ON u.id = p.partner " +
		"JOIN messages lm ON lm.id = (" +
			"SELECT m.id FROM messages m " +
			"WHERE (m.fromId = ? AND m.toId = p.partner) OR (m.fromId = p.partner AND m.toId = ?) " +
			"ORDER BY m.send DESC, m.id DESC LIMIT 1" +
		") " +
		"ORDER BY lm.send DESC, lm.id DESC";

	this.database.query(query, [userId, userId, userId, userId, userId], function (err, rows, fields) {
		callback(err, rows);
	});
};

function selectMessagesPage (database, userId, partnerId, cursor, callback) {
	var whereClause = "((m.toId = ? AND m.fromId = ?) OR (m.toId = ? AND m.fromId = ?))";
	var queryArguments = [userId, partnerId, partnerId, userId];
	if (cursor) {
		whereClause += " AND (m.send < ? OR (m.send = ? AND m.id < ?))";
		queryArguments.push(cursor.send, cursor.send, cursor.id);
	}
	var query = "SELECT * FROM (" +
		"SELECT m.id, m.fromId, m.toId, m.message, m.send, m.isRead FROM messages m WHERE " +
		whereClause +
		" ORDER BY m.send DESC, m.id DESC LIMIT " + (MESSAGES_PER_REQUEST + 1) +
		") AS page ORDER BY page.send ASC, page.id ASC";

	database.query(query, queryArguments, function (err, results, fields) {
		if (err) {
			callback(err);
			return;
		}

		var messages = results || [];
		var hasMore = messages.length > MESSAGES_PER_REQUEST;
		if (hasMore) messages.shift();
		callback(null, { messages: messages, hasMore: hasMore });
	});
}

/* callback(err, {messages: [...ascending], hasMore}) */
MessageDatabase.prototype.getMessages = function getMessages (userId, partnerId, beforeId, callback) {
	var self = this;
	var parsedBefore = parseInt(beforeId, 10);
	if (!isFinite(parsedBefore) || parsedBefore < 1) parsedBefore = 0;

	function finish (err, page) {
		if (err) {
			callback(err);
			return;
		}

		self.database.query(
			"UPDATE messages SET isRead = 1 WHERE toId = ? AND fromId = ? AND isRead = 0",
			[userId, partnerId],
			function (readErr) {
				if (readErr) console.log("[MESSAGE READ ERROR]", readErr);
				callback(null, page);
			}
		);
	}

	if (!parsedBefore) {
		selectMessagesPage(this.database, userId, partnerId, null, finish);
		return;
	}

	this.database.query(
		"SELECT send, id FROM messages WHERE id = ? AND ((fromId = ? AND toId = ?) OR (fromId = ? AND toId = ?)) LIMIT 1",
		[parsedBefore, userId, partnerId, partnerId, userId],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			if (!rows || !rows.length) {
				callback(null, { messages: [], hasMore: false });
				return;
			}
			selectMessagesPage(self.database, userId, partnerId, rows[0], finish);
		}
	);
};

/* callback(err, markedCount) */
MessageDatabase.prototype.markAllMessagesRead = function markAllMessagesRead (userId, callback) {
	this.database.query(
		"UPDATE messages SET isRead = 1 WHERE toId = ? AND isRead = 0",
		[userId],
		function (err, results) {
			callback(err, results && results.affectedRows != null ? results.affectedRows : 0);
		}
	);
};

MessageDatabase.prototype.getLatestMessageId = function getLatestMessageId (callback) {
	this.database.query(
		"SELECT COALESCE(MAX(id), 0) AS maxId FROM messages",
		[],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var row = rows && rows[0];
			callback(null, row ? Number(row.maxId) || 0 : 0);
		}
	);
};

MessageDatabase.prototype.getMessagesAfter = function getMessagesAfter (afterId, limit, callback) {
	var parsedAfter = parseInt(afterId, 10);
	if (!isFinite(parsedAfter) || parsedAfter < 0) parsedAfter = 0;
	var parsedLimit = parseInt(limit, 10);
	if (!isFinite(parsedLimit) || parsedLimit < 1) parsedLimit = 100;
	if (parsedLimit > 500) parsedLimit = 500;
	this.database.query(
		"SELECT id, fromId, toId, message, send FROM messages WHERE id > ? ORDER BY id ASC LIMIT ?",
		[parsedAfter, parsedLimit],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, rows || []);
		}
	);
};

module.exports = MessageDatabase;
