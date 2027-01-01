"use strict";

function safeJsonParse(text, fallback) {
	if (typeof text !== "string" || !text) return fallback;
	try {
		var parsed = JSON.parse(text);
		return parsed && typeof parsed === "object" ? parsed : fallback;
	} catch (e) {
		return fallback;
	}
}

function httpErrorCode(err, fallback) {
	if (err && err.code === "lease_lost") return "lease_lost";
	return err && err.message ? err.message : fallback;
}

function RegistryStore(options) {
	options = options || {};
	if (options.pool) {
		this.pool = options.pool;
	} else {
		var mysql = require("mysql");
		var config = options.config || {};
		var mysqlConfig = config.mysql || {};
		var poolOptions = {
			connectionLimit: 4,
			host: mysqlConfig.host,
			user: mysqlConfig.user,
			password: mysqlConfig.password,
			database: mysqlConfig.database
		};
		if (mysqlConfig.port) poolOptions.port = Number(mysqlConfig.port);
		this.pool = mysql.createPool(poolOptions);
	}
}

RegistryStore.prototype.query = function query(sql, values, callback) {
	try {
		this.pool.query(sql, values || [], function (err, rows) {
			callback(err, rows || []);
		});
	} catch (err) {
		callback(err);
	}
};

RegistryStore.prototype.loadActive = function loadActive(now, callback) {
	this.query(
		"SELECT server_id, url, lease_token, lease_epoch, lease_expires_at, last_heartbeat_at, " +
		"registered_at, rooms_json, activity_json, load_value, overloaded, draining " +
		"FROM realtime_servers WHERE lease_expires_at > ? ORDER BY registered_at ASC",
		[now],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var servers = [];
			for (var k = 0; k < (rows || []).length; k++) {
				var row = rows[k];
				servers.push({
					id: String(row.server_id),
					url: String(row.url),
					leaseToken: String(row.lease_token),
					leaseEpoch: Number(row.lease_epoch) || 0,
					leaseExpiresAt: Number(row.lease_expires_at) || 0,
					lastHeartbeatAt: Number(row.last_heartbeat_at) || 0,
					registeredAt: Number(row.registered_at) || 0,
					rooms: safeJsonParse(row.rooms_json, {}),
					activity: safeJsonParse(row.activity_json, {}),
					load: Number(row.load_value) || 0,
					overloaded: Number(row.overloaded) === 1,
					draining: Number(row.draining) === 1,
					lastUpdate: Number(row.last_heartbeat_at) || 0
				});
			}
			callback(null, servers);
		}
	);
};

RegistryStore.prototype.register = function register(entry, now, leaseExpiresAt, callback) {
	var roomsJson = JSON.stringify(entry.rooms || {});
	var activityJson = JSON.stringify(entry.activity || {});
	this.query(
		"INSERT INTO realtime_servers (server_id, url, lease_token, lease_epoch, lease_expires_at, " +
		"last_heartbeat_at, registered_at, rooms_json, activity_json, load_value, overloaded, draining) " +
		"VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
		"ON DUPLICATE KEY UPDATE server_id = VALUES(server_id), url = VALUES(url), lease_token = VALUES(lease_token), " +
		"lease_epoch = VALUES(lease_epoch), lease_expires_at = VALUES(lease_expires_at), " +
		"last_heartbeat_at = VALUES(last_heartbeat_at), registered_at = VALUES(registered_at), " +
		"rooms_json = VALUES(rooms_json), activity_json = VALUES(activity_json), " +
		"load_value = VALUES(load_value), overloaded = VALUES(overloaded), draining = VALUES(draining)",
		[
			entry.id,
			entry.url,
			entry.leaseToken,
			entry.leaseEpoch,
			leaseExpiresAt,
			now,
			now,
			roomsJson,
			activityJson,
			Number(entry.load) || 0,
			entry.overloaded === true ? 1 : 0,
			0
		],
		function (err) {
			if (err) callback(err);
			else callback(null);
		}
	);
};

function verifyLease(store, id, leaseToken, now, callback) {
	store.query(
		"SELECT 1 FROM realtime_servers WHERE server_id = ? AND lease_token = ? AND lease_expires_at > ? LIMIT 1",
		[id, leaseToken, now],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			if (!rows || !rows.length) {
				var leaseError = new Error("lease_lost");
				leaseError.code = "lease_lost";
				callback(leaseError);
				return;
			}
			callback(null);
		}
	);
}

RegistryStore.prototype.updateLease = function updateLease(id, leaseToken, now, leaseExpiresAt, rooms, activity, overloaded, load, callback) {
	var roomsJson = JSON.stringify(rooms || {});
	var activityJson = JSON.stringify(activity || {});
	this.query(
		"UPDATE realtime_servers SET rooms_json = ?, activity_json = ?, load_value = ?, overloaded = ?, " +
		"last_heartbeat_at = ?, lease_expires_at = ? " +
		"WHERE server_id = ? AND lease_token = ? AND lease_expires_at > ?",
		[
			roomsJson,
			activityJson,
			Number(load) || 0,
			overloaded === true ? 1 : 0,
			now,
			leaseExpiresAt,
			id,
			leaseToken,
			now
		],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			if (!result || !result.affectedRows) {
				verifyLease(this, id, leaseToken, now, callback);
				return;
			}
			callback(null);
		}.bind(this)
	);
};

RegistryStore.prototype.heartbeat = function heartbeat(id, leaseToken, now, leaseExpiresAt, callback) {
	this.query(
		"UPDATE realtime_servers SET last_heartbeat_at = ?, lease_expires_at = ? " +
		"WHERE server_id = ? AND lease_token = ? AND lease_expires_at > ?",
		[now, leaseExpiresAt, id, leaseToken, now],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			if (!result || !result.affectedRows) {
				verifyLease(this, id, leaseToken, now, callback);
				return;
			}
			callback(null);
		}.bind(this)
	);
};

RegistryStore.prototype.setDraining = function setDraining(id, leaseToken, draining, callback) {
	this.query(
		"UPDATE realtime_servers SET draining = ? WHERE server_id = ? AND lease_token = ?",
		[draining ? 1 : 0, id, leaseToken],
		function (err, result) {
			if (err) {
				callback(err);
				return;
			}
			if (!result || !result.affectedRows) {
				verifyLease(this, id, leaseToken, Date.now(), callback);
				return;
			}
			callback(null);
		}.bind(this)
	);
};

RegistryStore.prototype.remove = function remove(id, leaseToken, callback) {
	this.query(
		"DELETE FROM realtime_servers WHERE server_id = ? AND lease_token = ?",
		[id, leaseToken],
		function (err) {
			if (err) callback(err);
			else callback(null);
		}
	);
};

RegistryStore.prototype.cleanupExpired = function cleanupExpired(now, callback) {
	this.query(
		"DELETE FROM realtime_servers WHERE lease_expires_at <= ?",
		[now],
		function (err, result) {
			if (err) callback(err);
			else callback(null, result ? Number(result.affectedRows) || 0 : 0);
		}
	);
};

RegistryStore.httpErrorCode = httpErrorCode;
module.exports = RegistryStore;
