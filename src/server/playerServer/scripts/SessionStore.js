"use strict";

var crypto = require("crypto");

function hashKey(uKey) {
	return crypto.createHash("sha256").update(String(uKey), "utf8").digest("hex");
}

function normalizeRow(row) {
	if (!row) return null;
	return {
		keyHash: row.key_hash,
		userId: Number(row.user_id),
		email: row.email,
		createdAt: Number(row.created_at),
		lastSeenAt: Number(row.last_seen_at),
		expiresAt: Number(row.expires_at)
	};
}

function normalizeListRow(row) {
	if (!row) return null;
	return {
		keyHash: row.key_hash,
		userId: Number(row.user_id),
		email: row.email,
		lastSeenAt: Number(row.last_seen_at),
		expiresAt: Number(row.expires_at)
	};
}

function SessionStore(database) {
	if (!database || typeof database.query !== "function") {
		throw new Error("SessionStore requires a database connection.");
	}
	this.database = database;
}

SessionStore.prototype.hashKey = hashKey;

SessionStore.prototype.findActive = function findActive(keyHash, now, callback) {
	this.database.query(
		"SELECT key_hash, user_id, email, created_at, last_seen_at, expires_at " +
		"FROM user_sessions WHERE key_hash = ? AND expires_at > ? LIMIT 1",
		[keyHash, now],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, normalizeRow(rows && rows[0]));
		}
	);
};

SessionStore.prototype.touch = function touch(keyHash, now, expiresAt, callback) {
	this.database.query(
		"UPDATE user_sessions SET last_seen_at = ?, expires_at = ? " +
		"WHERE key_hash = ? AND expires_at > ?",
		[now, expiresAt, keyHash, now],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
		}
	);
};

SessionStore.prototype.insert = function insert(session, callback) {
	this.database.query(
		"INSERT INTO user_sessions (key_hash, user_id, email, created_at, last_seen_at, expires_at) " +
		"VALUES (?, ?, ?, ?, ?, ?)",
		[
			session.keyHash,
			session.userId,
			session.email,
			session.createdAt,
			session.lastSeenAt,
			session.expiresAt
		],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result);
		}
	);
};

SessionStore.prototype.removeByKeyHash = function removeByKeyHash(keyHash, callback) {
	this.database.query(
		"DELETE FROM user_sessions WHERE key_hash = ?",
		[keyHash],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result);
		}
	);
};

SessionStore.prototype.removeByUserId = function removeByUserId(userId, callback) {
	this.database.query(
		"DELETE FROM user_sessions WHERE user_id = ?",
		[userId],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result);
		}
	);
};

SessionStore.prototype.countByEmail = function countByEmail(email, now, callback) {
	this.database.query(
		"SELECT COUNT(*) AS count FROM user_sessions WHERE email = ? AND expires_at > ?",
		[email, now],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var row = rows && rows[0];
			callback(null, row ? Number(row.count) || 0 : 0);
		}
	);
};

SessionStore.prototype.listActive = function listActive(now, callback) {
	this.database.query(
		"SELECT key_hash, user_id, email, last_seen_at, expires_at " +
		"FROM user_sessions WHERE expires_at > ? ORDER BY last_seen_at DESC",
		[now],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var list = [];
			for (var k = 0; k < (rows || []).length; k++) {
				var row = normalizeListRow(rows[k]);
				if (row) list.push(row);
			}
			callback(null, list);
		}
	);
};

SessionStore.prototype.cleanupExpired = function cleanupExpired(now, callback) {
	this.database.query(
		"DELETE FROM user_sessions WHERE expires_at <= ?",
		[now],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
		}
	);
};

SessionStore.prototype.getMeta = function getMeta(metaKey, callback) {
	this.database.query(
		"SELECT meta_value FROM user_sessions_meta WHERE meta_key = ? LIMIT 1",
		[metaKey],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var row = rows && rows[0];
			callback(null, row ? row.meta_value : null);
		}
	);
};

SessionStore.prototype.setMeta = function setMeta(metaKey, metaValue, now, callback) {
	this.database.query(
		"INSERT INTO user_sessions_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?) " +
		"ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)",
		[metaKey, metaValue, now],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result);
		}
	);
};

SessionStore.prototype.importLegacy = function importLegacy(entries, now, callback) {
	if (typeof now === "function") {
		callback = now;
	}
	if (!entries || !entries.length) {
		callback(null, 0);
		return;
	}
	var placeholders = [];
	var values = [];
	for (var k = 0; k < entries.length; k++) {
		var entry = entries[k];
		placeholders.push("(?, ?, ?, ?, ?, ?)");
		values.push(
			entry.keyHash,
			entry.userId,
			entry.email,
			entry.createdAt,
			entry.lastSeenAt,
			entry.expiresAt
		);
	}
	this.database.query(
		"INSERT IGNORE INTO user_sessions (key_hash, user_id, email, created_at, last_seen_at, expires_at) " +
		"VALUES " + placeholders.join(", "),
		values,
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result && typeof result.affectedRows === "number" ? result.affectedRows : entries.length);
		}
	);
};

SessionStore.hashKey = hashKey;
module.exports = SessionStore;
