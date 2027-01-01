"use strict";

var runtimeSettings = require("../../../common/runtimeSettings.js");

function query(connection, sql, values) {
	return new Promise(function (resolve, reject) {
		try {
			connection.query(sql, values || [], function (err, rows) {
				if (err) reject(err);
				else resolve(rows || []);
			});
		} catch (err) {
			reject(err);
		}
	});
}

function beginTransaction(connection) {
	return new Promise(function (resolve, reject) {
		connection.beginTransaction(function (err) {
			if (err) reject(err);
			else resolve();
		});
	});
}

function commitTransaction(connection) {
	return new Promise(function (resolve, reject) {
		connection.commit(function (err) {
			if (err) reject(err);
			else resolve();
		});
	});
}

function rollbackTransaction(connection) {
	return new Promise(function (resolve) {
		if (typeof connection.rollback !== "function") {
			resolve();
			return;
		}
		try {
			connection.rollback(function () { resolve(); });
		} catch (e) {
			resolve();
		}
	});
}

function validateReason(reason) {
	if (typeof reason !== "string") return { error: "A reason is required." };
	var trimmed = reason.trim();
	if (!trimmed) return { error: "A reason is required." };
	if (trimmed.length > 500) return { error: "Reason must be 500 characters or fewer." };
	return { value: trimmed };
}

function validateActor(actor) {
	if (!actor || !actor.id || !isFinite(Number(actor.id)) || Number(actor.id) <= 0) {
		return { error: "Admin account required." };
	}
	return { id: Math.floor(Number(actor.id)) };
}

function normalizeAccountRow(row, premium) {
	return {
		id: Number(row.id),
		username: row.last_username || ("User " + row.id),
		role: row.role || "user",
		premium: !!premium,
		capacityBypass: !!row.capacityBypass
	};
}

function AdminSettings(options) {
	options = options || {};
	this.database = options.database;
	this.definitions = runtimeSettings.listDefinitions();
}

AdminSettings.prototype.getEffective = function getEffective(callback) {
	var self = this;
	this.database.query("SELECT setting_key, setting_value FROM admin_settings", [], function (err, rows) {
		if (err) {
			console.log("ADMIN SETTINGS LOAD ERROR", err && err.message ? err.message : err);
			callback("Could not load runtime settings.");
			return;
		}
		var raw = {};
		for (var k = 0; k < (rows || []).length; k++) {
			raw[rows[k].setting_key] = rows[k].setting_value;
		}
		callback(null, runtimeSettings.normalize(raw));
	});
};

AdminSettings.prototype.getAdminState = function getAdminState(callback) {
	var self = this;
	this.database.query(
		"SELECT s.setting_key, s.setting_value, s.updated_at, s.updated_by, u.last_username AS updated_by_name " +
		"FROM admin_settings s LEFT JOIN users u ON u.id = s.updated_by",
		[],
		function (err, rows) {
			if (err) {
				console.log("ADMIN SETTINGS STATE ERROR", err && err.message ? err.message : err);
				callback("Could not load admin settings.");
				return;
			}
			var stored = {};
			for (var k = 0; k < (rows || []).length; k++) stored[rows[k].setting_key] = rows[k];
			var rawValues = {};
			for (var key in stored) {
				if (Object.prototype.hasOwnProperty.call(stored, key)) {
					rawValues[key] = stored[key].setting_value;
				}
			}
			var effective = runtimeSettings.normalize(rawValues);
			var settings = self.definitions.map(function (definition) {
				var row = stored[definition.key];
				var item = {
					key: definition.key,
					label: definition.label,
					description: definition.description,
					defaultValue: definition.defaultValue,
					min: definition.min,
					max: definition.max,
					value: effective[definition.key],
					source: row ? "database" : "default",
					updatedAt: row ? row.updated_at : null,
					updatedBy: row ? row.updated_by : null,
					updatedByName: row ? row.updated_by_name : null
				};
				return item;
			});
			callback(null, {
				settings: settings,
				effective: effective
			});
		}
	);
};

AdminSettings.prototype.getAuditLog = function getAuditLog(limit, callback) {
	if (typeof limit === "function") {
		callback = limit;
		limit = 30;
	}
	var parsedLimit = parseInt(limit, 10);
	if (!isFinite(parsedLimit) || parsedLimit <= 0) parsedLimit = 30;
	if (parsedLimit > 100) parsedLimit = 100;
	this.database.query(
		"SELECT a.id, a.actor_id, u.last_username AS actor_name, a.action, a.target_type, a.target_id, " +
		"a.old_value, a.new_value, a.reason, a.created_at " +
		"FROM admin_audit_log a LEFT JOIN users u ON u.id = a.actor_id " +
		"ORDER BY a.id DESC LIMIT ?",
		[parsedLimit],
		function (err, rows) {
			if (err) {
				console.log("ADMIN AUDIT LOAD ERROR", err && err.message ? err.message : err);
				callback("Could not load admin audit log.");
				return;
			}
			var entries = [];
			for (var k = 0; k < (rows || []).length; k++) {
				var row = rows[k];
				entries.push({
					id: Number(row.id),
					actorId: Number(row.actor_id),
					actorName: row.actor_name || ("User " + row.actor_id),
					action: row.action,
					targetType: row.target_type,
					targetId: row.target_id == null ? null : String(row.target_id),
					oldValue: row.old_value == null ? null : String(row.old_value),
					newValue: row.new_value == null ? null : String(row.new_value),
					reason: row.reason == null ? "" : String(row.reason),
					createdAt: row.created_at
				});
			}
			callback(null, entries);
		}
	);
};

AdminSettings.prototype.updateSettings = function updateSettings(changes, actor, reason, callback) {
	var self = this;
	var actorCheck = validateActor(actor);
	if (actorCheck.error) {
		callback(actorCheck.error);
		return;
	}
	var reasonCheck = validateReason(reason);
	if (reasonCheck.error) {
		callback(reasonCheck.error);
		return;
	}
	this.database.getConnection(function (err, connection) {
		if (err || !connection) {
			console.log("ADMIN SETTINGS CONNECTION ERROR", err && err.message ? err.message : err);
			callback("Could not save settings.");
			return;
		}
		(async function () {
			try {
				await beginTransaction(connection);
				var rows = await query(connection, "SELECT setting_key, setting_value FROM admin_settings FOR UPDATE");
				var raw = {};
				for (var k = 0; k < rows.length; k++) raw[rows[k].setting_key] = rows[k].setting_value;
				var current = runtimeSettings.normalize(raw);
				var validation = runtimeSettings.validatePatch(changes, current);
				if (!validation.ok) {
					var validationError = new Error(validation.error);
					validationError.isValidation = true;
					throw validationError;
				}
				var changed = [];
				for (var i = 0; i < self.definitions.length; i++) {
					var key = self.definitions[i].key;
					if (!Object.prototype.hasOwnProperty.call(validation.values, key)) continue;
					var oldValue = current[key];
					var newValue = validation.values[key];
					if (oldValue === newValue) continue;
					await query(
						connection,
						"INSERT INTO admin_settings (setting_key, setting_value, updated_at, updated_by) VALUES (?, ?, NOW(), ?) " +
						"ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW(), updated_by = VALUES(updated_by)",
						[key, String(newValue), actorCheck.id]
					);
					await query(
						connection,
						"INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, old_value, new_value, reason, created_at) " +
						"VALUES (?, ?, ?, ?, ?, ?, ?, NOW())",
						[actorCheck.id, "setting.update", "setting", key, String(oldValue), String(newValue), reasonCheck.value]
					);
					changed.push({ key: key, oldValue: oldValue, newValue: newValue });
				}
				await commitTransaction(connection);
				return { changed: changed, effective: validation.effective };
			} catch (error) {
				await rollbackTransaction(connection);
				var message = error && error.message ? error.message : "Could not save settings.";
				if (error && error.isValidation) throw error;
				console.log("ADMIN SETTINGS UPDATE ERROR", message);
				throw new Error("Could not save settings.");
			}
		})().then(function (result) {
			connection.release();
			callback(null, result);
		}, function (error) {
			connection.release();
			callback(error.message || "Could not save settings.");
		});
	});
};

AdminSettings.prototype.lookupAccount = function lookupAccount(search, callback) {
	var text = typeof search === "string" ? search.trim() : String(search == null ? "" : search).trim();
	if (!text || text.length > 128) {
		callback("Enter an account id or username.");
		return;
	}
	var isId = /^\d+$/.test(text);
	var sql = "SELECT u.id, u.last_username, u.role, u.capacityBypass, " +
		"EXISTS(SELECT 1 FROM premium p WHERE p.userid = u.id) AS premium " +
		"FROM users u WHERE ";
	var values;
	if (isId) {
		sql += "u.id = ? LIMIT 1";
		values = [Number(text)];
	} else {
		sql += "u.last_username = ? ORDER BY u.id ASC LIMIT 5";
		values = [text];
	}
	this.database.query(sql, values, function (err, rows) {
		if (err) {
			console.log("ADMIN ACCOUNT LOOKUP ERROR", err && err.message ? err.message : err);
			callback("Could not look up account.");
			return;
		}
		var accounts = [];
		for (var k = 0; k < (rows || []).length; k++) {
			accounts.push(normalizeAccountRow(rows[k], rows[k].premium));
		}
		callback(null, accounts);
	});
};

AdminSettings.prototype.setCapacityBypass = function setCapacityBypass(userId, enabled, actor, reason, callback) {
	var parsedId = Number(userId);
	if (!isFinite(parsedId) || Math.floor(parsedId) !== parsedId || parsedId <= 0) {
		callback("Invalid account id.");
		return;
	}
	var actorCheck = validateActor(actor);
	if (actorCheck.error) {
		callback(actorCheck.error);
		return;
	}
	var reasonCheck = validateReason(reason);
	if (reasonCheck.error) {
		callback(reasonCheck.error);
		return;
	}
	var newValue = enabled === true || enabled === 1 || enabled === "1" ? 1 : 0;
	this.database.getConnection(function (err, connection) {
		if (err || !connection) {
			console.log("CAPACITY BYPASS CONNECTION ERROR", err && err.message ? err.message : err);
			callback("Could not update account capacity bypass.");
			return;
		}
		(async function () {
			try {
				await beginTransaction(connection);
				var rows = await query(
					connection,
					"SELECT id, last_username, role, capacityBypass FROM users WHERE id = ? FOR UPDATE",
					[parsedId]
				);
				if (!rows.length) throw new Error("Account not found.");
				var row = rows[0];
				var premiumRows = await query(connection, "SELECT 1 FROM premium WHERE userid = ? LIMIT 1", [parsedId]);
				var oldValue = row.capacityBypass ? 1 : 0;
				var account = normalizeAccountRow(row, premiumRows.length > 0);
				if (oldValue === newValue) {
					account.capacityBypass = newValue === 1;
					await commitTransaction(connection);
					return { changed: false, account: account };
				}
				await query(connection, "UPDATE users SET capacityBypass = ? WHERE id = ?", [newValue, parsedId]);
				await query(
					connection,
					"INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, old_value, new_value, reason, created_at) " +
					"VALUES (?, ?, ?, ?, ?, ?, ?, NOW())",
					[
						actorCheck.id,
						newValue ? "capacity_bypass.grant" : "capacity_bypass.revoke",
						"user",
						String(parsedId),
						String(oldValue),
						String(newValue),
						reasonCheck.value
					]
				);
				account.capacityBypass = newValue === 1;
				await commitTransaction(connection);
				return { changed: true, account: account };
			} catch (error) {
				await rollbackTransaction(connection);
				var message = error && error.message ? error.message : "Could not update account capacity bypass.";
				if (message === "Account not found.") throw error;
				console.log("CAPACITY BYPASS UPDATE ERROR", message);
				throw new Error("Could not update account capacity bypass.");
			}
		})().then(function (result) {
			connection.release();
			callback(null, result);
		}, function (error) {
			connection.release();
			callback(error.message || "Could not update account capacity bypass.");
		});
	});
};

module.exports = AdminSettings;
