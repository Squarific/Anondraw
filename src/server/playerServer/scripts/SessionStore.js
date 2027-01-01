"use strict";

var crypto = require("crypto");

function hashKey(uKey) {
	return crypto.createHash("sha256").update(String(uKey), "utf8").digest("hex");
}

function numOrNull(value) {
	if (value === null || typeof value === "undefined") return null;
	var parsed = Number(value);
	return isFinite(parsed) ? parsed : null;
}

function normalizeRow(row) {
	if (!row) return null;
	return {
		keyHash: row.key_hash,
		sessionId: row.session_id,
		userId: Number(row.user_id),
		email: row.email,
		createdAt: Number(row.created_at),
		lastSeenAt: Number(row.last_seen_at),
		expiresAt: Number(row.expires_at),
		userAgent: row.user_agent || "",
		ip: row.ip || "",
		rememberMe: !!Number(row.remember_me),
		rememberTokenHash: row.remember_token_hash || null,
		rememberExpiresAt: numOrNull(row.remember_expires_at),
		lastRememberAt: numOrNull(row.last_remember_at)
	};
}

function normalizeListRow(row) {
	if (!row) return null;
	return {
		keyHash: row.key_hash,
		sessionId: row.session_id,
		userId: Number(row.user_id),
		email: row.email,
		lastSeenAt: Number(row.last_seen_at),
		expiresAt: Number(row.expires_at)
	};
}

function normalizeUserSessionRow(row, now) {
	if (!row) return null;
	var rememberExpiresAt = numOrNull(row.remember_expires_at);
	return {
		sessionId: row.session_id,
		userId: Number(row.user_id),
		email: row.email,
		createdAt: Number(row.created_at),
		lastSeenAt: Number(row.last_seen_at),
		expiresAt: Number(row.expires_at),
		userAgent: row.user_agent || "",
		ip: row.ip || "",
		rememberMe: !!Number(row.remember_me) && rememberExpiresAt !== null && rememberExpiresAt > now,
		rememberExpiresAt: rememberExpiresAt,
		lastRememberAt: numOrNull(row.last_remember_at)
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
		"SELECT key_hash, session_id, user_id, email, created_at, last_seen_at, expires_at, " +
		"user_agent, ip, remember_me, remember_token_hash, remember_expires_at, last_remember_at " +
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

SessionStore.prototype.findByRememberToken = function findByRememberToken(tokenHash, now, callback) {
	this.database.query(
		"SELECT key_hash, session_id, user_id, email, created_at, last_seen_at, expires_at, " +
		"user_agent, ip, remember_me, remember_token_hash, remember_expires_at, last_remember_at " +
		"FROM user_sessions WHERE remember_token_hash = ? AND remember_me = 1 AND remember_expires_at > ? LIMIT 1",
		[tokenHash, now],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, normalizeRow(rows && rows[0]));
		}
	);
};

SessionStore.prototype.touch = function touch(keyHash, now, expiresAt, rememberExpiresAt, callback) {
	if (typeof rememberExpiresAt === "function") {
		callback = rememberExpiresAt;
		rememberExpiresAt = null;
	}
	this.database.query(
		"UPDATE user_sessions SET last_seen_at = ?, expires_at = ?, " +
		"remember_expires_at = CASE WHEN remember_me = 1 AND remember_token_hash IS NOT NULL AND remember_expires_at > ? " +
		"THEN ? ELSE remember_expires_at END " +
		"WHERE key_hash = ? AND expires_at > ?",
		[now, expiresAt, now, rememberExpiresAt, keyHash, now],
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
		"INSERT INTO user_sessions (key_hash, session_id, user_id, email, created_at, last_seen_at, expires_at, " +
		"user_agent, ip, remember_me, remember_token_hash, remember_expires_at, last_remember_at) " +
		"VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		[
			session.keyHash,
			session.sessionId,
			session.userId,
			session.email,
			session.createdAt,
			session.lastSeenAt,
			session.expiresAt,
			session.userAgent || null,
			session.ip || null,
			session.rememberMe ? 1 : 0,
			session.rememberTokenHash || null,
			session.rememberExpiresAt === undefined ? null : session.rememberExpiresAt,
			session.lastRememberAt === undefined ? null : session.lastRememberAt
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

SessionStore.prototype.rotateRememberedSession = function rotateRememberedSession(oldKeyHash, tokenHash, newTokenHash, session, now, callback) {
	this.database.query(
		"UPDATE user_sessions SET key_hash = ?, last_seen_at = ?, expires_at = ?, user_agent = ?, ip = ?, " +
		"remember_token_hash = ?, remember_expires_at = ?, last_remember_at = ? " +
		"WHERE key_hash = ? AND remember_token_hash = ? AND remember_me = 1 AND remember_expires_at > ?",
		[
			session.keyHash,
			session.lastSeenAt,
			session.expiresAt,
			session.userAgent || null,
			session.ip || null,
			newTokenHash || tokenHash,
			session.rememberExpiresAt,
			now,
			oldKeyHash,
			tokenHash,
			now
		],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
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
		"SELECT COUNT(*) AS count FROM user_sessions WHERE email = ? " +
		"AND (expires_at > ? OR (remember_me = 1 AND remember_expires_at > ?))",
		[email, now, now],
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
		"SELECT key_hash, session_id, user_id, email, last_seen_at, expires_at " +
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

SessionStore.prototype.listForUser = function listForUser(userId, now, callback) {
	this.database.query(
		"SELECT session_id, user_id, email, created_at, last_seen_at, expires_at, user_agent, ip, " +
		"remember_me, remember_expires_at, last_remember_at " +
		"FROM user_sessions WHERE user_id = ? " +
		"AND (expires_at > ? OR (remember_me = 1 AND remember_expires_at > ?)) " +
		"ORDER BY last_seen_at DESC",
		[userId, now, now],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var list = [];
			for (var k = 0; k < (rows || []).length; k++) {
				var row = normalizeUserSessionRow(rows[k], now);
				if (row) list.push(row);
			}
			callback(null, list);
		}
	);
};

SessionStore.prototype.revokeSession = function revokeSession(userId, sessionId, callback) {
	this.database.query(
		"DELETE FROM user_sessions WHERE user_id = ? AND session_id = ?",
		[userId, sessionId],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
		}
	);
};

SessionStore.prototype.revokeOtherSessions = function revokeOtherSessions(userId, currentSessionId, callback) {
	this.database.query(
		"DELETE FROM user_sessions WHERE user_id = ? AND session_id <> ?",
		[userId, currentSessionId],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, result && typeof result.affectedRows === "number" ? result.affectedRows : 0);
		}
	);
};

SessionStore.prototype.cleanupExpired = function cleanupExpired(now, callback) {
	this.database.query(
		"DELETE FROM user_sessions WHERE expires_at <= ? " +
		"AND (remember_me = 0 OR remember_expires_at IS NULL OR remember_expires_at <= ?)",
		[now, now],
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
		placeholders.push("(?, ?, ?, ?, ?, ?, ?)");
		values.push(
			entry.keyHash,
			entry.sessionId || String(entry.keyHash).slice(0, 48),
			entry.userId,
			entry.email,
			entry.createdAt,
			entry.lastSeenAt,
			entry.expiresAt
		);
	}
	this.database.query(
		"INSERT IGNORE INTO user_sessions (key_hash, session_id, user_id, email, created_at, last_seen_at, expires_at) " +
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
