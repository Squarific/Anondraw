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
	this.database.query("SELECT partner, last_username, CAST(MIN(isRead) AS UNSIGNED) as isRead FROM ((SELECT toId as partner, 1 as isRead FROM messages WHERE fromId = ? ORDER BY send DESC) UNION ALL (SELECT fromId as partner, isRead FROM messages WHERE toId = ? ORDER BY send DESC)) as partners JOIN users ON partners.partner = users.id GROUP BY partner, last_username", [userId, userId], function (err, rows, fields) {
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