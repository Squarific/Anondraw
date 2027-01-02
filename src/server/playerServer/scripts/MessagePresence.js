"use strict";

function toNumber(value) {
	var parsed = Number(value);
	return isFinite(parsed) ? parsed : 0;
}

function MessagePresence(database) {
	if (!database || typeof database.query !== "function") {
		throw new Error("MessagePresence requires a database connection.");
	}
	this.database = database;
}

MessagePresence.prototype.register = function register(connectionId, userId, instanceId, now, callback) {
	callback = callback || function () {};
	this.database.query(
		"INSERT INTO message_presence (connection_id, user_id, instance_id, connected_at, last_seen_at) " +
		"VALUES (?, ?, ?, ?, ?) " +
		"ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), instance_id = VALUES(instance_id), last_seen_at = VALUES(last_seen_at)",
		[connectionId, userId, instanceId, now, now],
		function (err, result) {
			callback(err || null, result);
		}
	);
};

MessagePresence.prototype.touchInstance = function touchInstance(instanceId, now, connectionIds, callback) {
	if (typeof connectionIds === "function") {
		callback = connectionIds;
		connectionIds = null;
	}
	callback = callback || function () {};
	if (Array.isArray(connectionIds)) {
		var ids = [];
		for (var k = 0; k < connectionIds.length; k++) {
			var id = connectionIds[k];
			if (typeof id === "string" && id && ids.indexOf(id) === -1) ids.push(id);
		}
		if (!ids.length) {
			callback(null, 0);
			return;
		}
		var placeholders = [];
		for (var p = 0; p < ids.length; p++) placeholders.push("?");
		this.database.query(
			"UPDATE message_presence SET last_seen_at = ? WHERE instance_id = ? AND connection_id IN (" + placeholders.join(", ") + ")",
			[now, instanceId].concat(ids),
			function (err, result) {
				callback(err || null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
			}
		);
		return;
	}
	this.database.query(
		"UPDATE message_presence SET last_seen_at = ? WHERE instance_id = ?",
		[now, instanceId],
		function (err, result) {
			callback(err || null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
		}
	);
};

MessagePresence.prototype.remove = function remove(connectionId, callback) {
	callback = callback || function () {};
	this.database.query(
		"DELETE FROM message_presence WHERE connection_id = ?",
		[connectionId],
		function (err, result) {
			callback(err || null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
		}
	);
};

MessagePresence.prototype.removeInstance = function removeInstance(instanceId, callback) {
	callback = callback || function () {};
	this.database.query(
		"DELETE FROM message_presence WHERE instance_id = ?",
		[instanceId],
		function (err, result) {
			callback(err || null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
		}
	);
};

MessagePresence.prototype.cleanupStale = function cleanupStale(cutoff, callback) {
	callback = callback || function () {};
	var self = this;
	this.database.query(
		"SELECT connection_id FROM message_presence WHERE last_seen_at <= ? ORDER BY last_seen_at ASC LIMIT 500",
		[cutoff],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			if (!rows || !rows.length) {
				callback(null, 0);
				return;
			}
			var ids = [];
			var placeholders = [];
			for (var k = 0; k < rows.length; k++) {
				ids.push(rows[k].connection_id);
				placeholders.push("?");
			}
			// Delete by primary key after selecting stale rows so the cleanup does
			// not take gap locks on the last_seen_at index while sockets register.
			self.database.query(
				"DELETE FROM message_presence WHERE connection_id IN (" + placeholders.join(", ") + ") AND last_seen_at <= ?",
				ids.concat([cutoff]),
				function (deleteErr, result) {
					if (deleteErr) {
						callback(deleteErr);
						return;
					}
					callback(null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
				}
			);
		}
	);
};

MessagePresence.prototype.getOnlineUserIds = function getOnlineUserIds(cutoff, callback) {
	this.database.query(
		"SELECT DISTINCT user_id FROM message_presence WHERE last_seen_at > ?",
		[cutoff],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var ids = [];
			for (var k = 0; k < (rows || []).length; k++) {
				var id = toNumber(rows[k] && rows[k].user_id);
				if (id) ids.push(id);
			}
			callback(null, ids);
		}
	);
};

module.exports = MessagePresence;
