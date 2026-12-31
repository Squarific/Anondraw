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

MessageDatabase.prototype.getMessages = function getMessages (userId, partnerId, beforeId, callback) {
	var whereClause = "((m.toId = ? AND m.fromId = ?) OR (m.toId = ? AND m.fromId = ?))";
	var queryArguments = [userId, partnerId, partnerId, userId];
	if (beforeId) {
		whereClause += " AND (m.send < (SELECT send FROM messages WHERE id = ?) OR (m.send = (SELECT send FROM messages WHERE id = ?) AND m.id < ?))";
		queryArguments.push(beforeId, beforeId, beforeId);
	}
	var query = "(SELECT m.* FROM messages m WHERE " + whereClause + " ORDER BY m.send DESC, m.id DESC LIMIT " + MESSAGES_PER_REQUEST + ") ORDER BY send ASC, id ASC";

	this.database.query(query, queryArguments, function (err, results, fields) {
		callback(err, results);
	});

	this.database.query("UPDATE messages SET isRead = 1 WHERE toId = ? AND fromId = ?", [userId, partnerId]);
};

module.exports = MessageDatabase;