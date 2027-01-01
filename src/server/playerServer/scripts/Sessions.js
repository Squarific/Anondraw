var fs = require("fs");
var path = require("path");
var crypto = require("crypto");
var AsyncLocalStorage = require("async_hooks").AsyncLocalStorage;
var SessionStore = require("./SessionStore.js");
var seconds = 1000;
var minutes = 60 * 1000;
var hours = 60 * 60 * 1000;

var STAY_LOGGED_IN = 30 * minutes; // How long should a session stay valid?
var REMEMBER_ME_DURATION = 30 * 24 * 60 * 60 * 1000; // 30 days
var MAX_SESSIONS = 50; // How many sessions can one user open?
var STORE_RETRY_MS = 30 * 1000;
var MIRROR_REFRESH_MS = 15 * 1000;
var LEGACY_IMPORT_MARKER = "legacy_sessions_file_imported";

function randomString (length) {
	var chars = "abcdefghijklmnopqrstuvwxyz1234567890";
	var string = "";

	for (var k = 0; k < length; k++)
		string += chars[crypto.randomInt(0, chars.length)];

	return string;
}

function newRememberToken () {
	return crypto.randomBytes(32).toString("base64url");
}

function newSessionId () {
	return crypto.randomBytes(24).toString("hex");
}

function sanitizeMetaText (value, maxLength) {
	if (typeof value !== "string") return "";
	return value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maxLength);
}

function sessionActive (entry, now, stayLoggedIn) {
	if (!entry) return false;
	if (typeof entry.expiresAt === "number" && isFinite(entry.expiresAt)) {
		return entry.expiresAt > now;
	}
	return now - entry.lastUpdate <= stayLoggedIn;
}

function rememberActive (entry, now) {
	return !!(entry && entry.rememberMe && entry.rememberTokenHash &&
		typeof entry.rememberExpiresAt === "number" && entry.rememberExpiresAt > now);
}

function sessionSummary (entry) {
	return {
		id: entry.id,
		email: entry.email,
		keyHash: entry.keyHash,
		sessionId: entry.sessionId,
		lastUpdate: entry.lastUpdate,
		expiresAt: entry.expiresAt
	};
}

function publicRememberMeta (entry) {
	return {
		sessionId: entry.sessionId,
		rememberExpiresAt: entry.rememberExpiresAt
	};
}

function Sessions (settings) {
	// Contains users
	// {id: Number, email: String, uKey: String, lastUpdate: Number} //uKey is used for identification
	this.loggedInUsers = [];
	this.settings = settings || {};
	this.normalizeSettings();
	this.settings.file = this.settings.file || process.env.ANONDRAW_SESSIONS_FILE || path.join(__dirname, "..", ".sessions.json");
	this.now = typeof this.settings.now === "function" ? this.settings.now : function () { return Date.now(); };
	this.persistTimer = null;
	this.store = this.settings.store || (this.settings.database ? new SessionStore(this.settings.database) : null);
	this.storeReady = false;
	this.storeInitInProgress = false;
	this.storeInitSettled = false;
	this.storeWaiters = [];
	this.storeRetryTimer = null;
	this.mirrorTimer = null;
	this.context = new AsyncLocalStorage();
	this.localSessions = [];
	this.metrics = {
		storeReads: 0,
		storeWrites: 0,
		storeErrors: 0,
		created: 0,
		rememberCreated: 0,
		rememberRestores: 0,
		fallbackAdds: 0,
		importedLegacy: 0,
		logouts: 0,
		revokedSessions: 0,
		revokedOtherSessions: 0,
		expiredSessions: 0,
		cleanupRuns: 0
	};

	this.load();
	if (!this.store) {
		this.loggedInUsers = this.localSessions;
	} else {
		this.loggedInUsers = this.localSessions.filter(function (entry) {
			return entry.source === "legacy" && sessionActive(entry, this.now(), this.settings.stayLoggedIn);
		}, this).map(sessionSummary);
		this.initStore();
		var refreshSelf = this;
		this.mirrorTimer = setInterval(function () {
			refreshSelf.refreshFromStore(function () {});
		}, MIRROR_REFRESH_MS);
		if (this.mirrorTimer.unref) this.mirrorTimer.unref();
	}

	var cleanInterval = setInterval(this.cleanUsers.bind(this), 10 * 60 * 1000);
	if (cleanInterval.unref) cleanInterval.unref();
}

Sessions.hashKey = SessionStore.hashKey;

Sessions.prototype.normalizeSettings = function normalizeSettings () {
	this.settings.stayLoggedIn = this.settings.stayLoggedIn || STAY_LOGGED_IN;
	this.settings.rememberMeDuration = this.settings.rememberMeDuration || REMEMBER_ME_DURATION;
	this.settings.maxSessions = this.settings.maxSessions || MAX_SESSIONS;
};

Sessions.prototype.logStoreError = function logStoreError (label, err) {
	this.metrics.storeErrors++;
	var reason = err && err.code ? err.code : "error";
	console.log("[SESSIONS] " + label + " (" + reason + "); using local fallback if needed.");
};

Sessions.prototype.load = function load () {
	var file = this.settings.file;
	if (!file) return;

	var raw;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch (e) {
		if (e.code !== "ENOENT") console.log("Could not read session store:", e.message);
		return;
	}

	var parsed;
	try {
		parsed = JSON.parse(raw);
	} catch (e) {
		console.log("Ignoring invalid session store:", e.message);
		return;
	}

	if (!Array.isArray(parsed)) {
		console.log("Ignoring invalid session store: expected an array");
		return;
	}

	var now = this.now();
	var seenKeys = Object.create(null);
	for (var k = 0; k < parsed.length; k++) {
		var entry = parsed[k];
		if (!entry || typeof entry !== "object") continue;
		if (typeof entry.uKey !== "string" || !entry.uKey) continue;
		if (typeof entry.id !== "number" || !isFinite(entry.id)) continue;
		if (typeof entry.email !== "string") continue;
		if (typeof entry.lastUpdate !== "number" || !isFinite(entry.lastUpdate)) continue;
		var keyHash = SessionStore.hashKey(entry.uKey);
		if (seenKeys[keyHash]) continue;
		var loaded = {
			id: entry.id,
			email: entry.email,
			uKey: entry.uKey,
			keyHash: keyHash,
			sessionId: typeof entry.sessionId === "string" && entry.sessionId ? entry.sessionId.slice(0, 48) : keyHash.slice(0, 48),
			lastUpdate: entry.lastUpdate,
			expiresAt: typeof entry.expiresAt === "number" && isFinite(entry.expiresAt) ? entry.expiresAt : entry.lastUpdate + this.settings.stayLoggedIn,
			userAgent: sanitizeMetaText(entry.userAgent, 512),
			ip: sanitizeMetaText(entry.ip, 64),
			rememberMe: !!entry.rememberMe,
			rememberTokenHash: typeof entry.rememberTokenHash === "string" && entry.rememberTokenHash ? entry.rememberTokenHash : null,
			rememberExpiresAt: typeof entry.rememberExpiresAt === "number" && isFinite(entry.rememberExpiresAt) ? entry.rememberExpiresAt : null,
			lastRememberAt: typeof entry.lastRememberAt === "number" && isFinite(entry.lastRememberAt) ? entry.lastRememberAt : null,
			source: "legacy"
		};
		if (!sessionActive(loaded, now, this.settings.stayLoggedIn) && !rememberActive(loaded, now)) continue;
		seenKeys[keyHash] = true;
		this.localSessions.push(loaded);
	}

	if (this.localSessions.length) {
		console.log("Loaded " + this.localSessions.length + " saved session(s).");
	}
};

Sessions.prototype.save = function save () {
	if (this.store) return;
	var file = this.settings.file;
	if (!file) return;

	var tmp = file + ".tmp";
	var entries = this.localSessions.map(function (entry) {
		var saved = {
			id: entry.id,
			email: entry.email,
			uKey: entry.uKey,
			sessionId: entry.sessionId,
			lastUpdate: entry.lastUpdate,
			userAgent: entry.userAgent || "",
			ip: entry.ip || "",
			rememberMe: !!entry.rememberMe,
			rememberTokenHash: entry.rememberTokenHash || null,
			rememberExpiresAt: entry.rememberExpiresAt || null,
			lastRememberAt: entry.lastRememberAt || null
		};
		return saved;
	});
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(tmp, JSON.stringify(entries), { encoding: "utf8", mode: 0o600 });
		try {
			fs.chmodSync(tmp, 0o600);
		} catch (_) {}
		try {
			fs.renameSync(tmp, file);
		} catch (renameErr) {
			fs.writeFileSync(file, JSON.stringify(entries), { encoding: "utf8", mode: 0o600 });
			try {
				fs.unlinkSync(tmp);
			} catch (_) {}
		}
		try {
			fs.chmodSync(file, 0o600);
		} catch (_) {}
	} catch (e) {
		console.log("Could not save session store:", e.message);
	}
};

Sessions.prototype.scheduleSave = function scheduleSave () {
	if (this.store) return;
	if (this.persistTimer) return;
	this.persistTimer = setTimeout(function () {
		this.persistTimer = null;
		this.save();
	}.bind(this), 30 * 1000);
	if (this.persistTimer.unref) this.persistTimer.unref();
};

Sessions.prototype.flush = function flush (callback) {
	if (this.persistTimer) {
		clearTimeout(this.persistTimer);
		this.persistTimer = null;
	}
	if (!this.store) this.save();
	if (typeof callback === "function") callback(null);
};

Sessions.prototype.initStore = function initStore () {
	if (!this.store || this.storeReady || this.storeInitInProgress) return;
	this.storeInitInProgress = true;
	var self = this;

	this.store.getMeta(LEGACY_IMPORT_MARKER, function (err, marker) {
		if (err) {
			self.storeInitFailed(err);
			return;
		}
		function finish(importedCount) {
			self.storeInitInProgress = false;
			self.storeReady = true;
			if (self.storeRetryTimer) {
				clearTimeout(self.storeRetryTimer);
				self.storeRetryTimer = null;
			}
			self.metrics.importedLegacy += importedCount || 0;
			for (var k = self.localSessions.length - 1; k >= 0; k--) {
				if (self.localSessions[k].source === "legacy") self.localSessions.splice(k, 1);
			}
			console.log("[SESSIONS] Shared session store ready" +
				(importedCount ? " (imported " + importedCount + " legacy session(s))" : "") + ".");
			self.settleStoreInit();
			self.refreshFromStore(function () {});
		}

		if (marker) {
			finish(0);
			return;
		}

		var now = self.now();
		var legacyEntries = [];
		for (var k = 0; k < self.localSessions.length; k++) {
			var entry = self.localSessions[k];
			if (entry.source === "legacy" && sessionActive(entry, now, self.settings.stayLoggedIn)) {
				legacyEntries.push(entry);
			}
		}
		var rows = legacyEntries.map(function (entry) {
			return {
				keyHash: entry.keyHash,
				sessionId: entry.sessionId || entry.keyHash.slice(0, 48),
				userId: entry.id,
				email: entry.email,
				createdAt: entry.lastUpdate,
				lastSeenAt: entry.lastUpdate,
				expiresAt: entry.lastUpdate + self.settings.stayLoggedIn
			};
		});
		self.store.importLegacy(rows, now, function (importErr, imported) {
			if (importErr) {
				self.storeInitFailed(importErr);
				return;
			}
			self.store.setMeta(LEGACY_IMPORT_MARKER, String(now), now, function (metaErr) {
				if (metaErr) {
					self.storeInitFailed(metaErr);
					return;
				}
				var importedCount = Number(imported);
				if (!isFinite(importedCount) || importedCount < 0) importedCount = rows.length;
				finish(importedCount);
			});
		});
	});
};

Sessions.prototype.storeInitFailed = function storeInitFailed (err) {
	this.storeInitInProgress = false;
	this.logStoreError("Shared session store unavailable", err);
	this.settleStoreInit();
	this.scheduleStoreRetry();
};

Sessions.prototype.settleStoreInit = function settleStoreInit () {
	if (this.storeInitSettled) return;
	this.storeInitSettled = true;
	var waiters = this.storeWaiters;
	this.storeWaiters = [];
	for (var k = 0; k < waiters.length; k++) waiters[k]();
};

Sessions.prototype.waitForStoreInit = function waitForStoreInit (callback) {
	if (!this.store || this.storeInitSettled) {
		callback();
		return;
	}
	this.storeWaiters.push(callback);
};

Sessions.prototype.scheduleStoreRetry = function scheduleStoreRetry () {
	if (this.storeRetryTimer) return;
	var self = this;
	this.storeRetryTimer = setTimeout(function () {
		self.storeRetryTimer = null;
		self.initStore();
	}, STORE_RETRY_MS);
	if (this.storeRetryTimer.unref) this.storeRetryTimer.unref();
};

Sessions.prototype.refreshFromStore = function refreshFromStore (callback) {
	callback = callback || function () {};
	if (!this.store || !this.storeReady) {
		callback(null);
		return;
	}
	var self = this;
	var now = this.now();
	this.store.listActive(now, function (err, rows) {
		if (err) {
			self.logStoreError("Shared session refresh failed", err);
			callback(null);
			return;
		}
		var list = [];
		for (var k = 0; k < (rows || []).length; k++) {
			var row = rows[k];
			list.push({
				id: row.userId,
				email: row.email,
				keyHash: row.keyHash,
				sessionId: row.sessionId,
				lastUpdate: row.lastSeenAt,
				expiresAt: row.expiresAt
			});
		}
		for (var l = 0; l < self.localSessions.length; l++) {
			var local = self.localSessions[l];
			if (sessionActive(local, now, self.settings.stayLoggedIn)) list.push(sessionSummary(local));
		}
		self.loggedInUsers = list;
		callback(null);
	});
};

Sessions.prototype.upsertMirror = function upsertMirror (user) {
	if (!this.store) return;
	var summary = {
		id: user.id,
		email: user.email,
		keyHash: user.keyHash,
		sessionId: user.sessionId,
		lastUpdate: user.lastUpdate,
		expiresAt: user.expiresAt
	};
	for (var k = 0; k < this.loggedInUsers.length; k++) {
		if (this.loggedInUsers[k].keyHash === summary.keyHash ||
			(summary.sessionId && this.loggedInUsers[k].sessionId === summary.sessionId)) {
			this.loggedInUsers[k] = summary;
			return;
		}
	}
	this.loggedInUsers.push(summary);
};

Sessions.prototype.removeFromMirror = function removeFromMirror (keyHash) {
	if (!this.store) return;
	for (var k = this.loggedInUsers.length - 1; k >= 0; k--) {
		if (this.loggedInUsers[k].keyHash === keyHash) this.loggedInUsers.splice(k, 1);
	}
};

Sessions.prototype.removeFromMirrorBySessionId = function removeFromMirrorBySessionId (sessionId) {
	if (!this.store) return;
	for (var k = this.loggedInUsers.length - 1; k >= 0; k--) {
		if (this.loggedInUsers[k].sessionId === sessionId) this.loggedInUsers.splice(k, 1);
	}
};

Sessions.prototype.removeFromMirrorForUserExcept = function removeFromMirrorForUserExcept (userId, currentSessionId) {
	if (!this.store) return;
	for (var k = this.loggedInUsers.length - 1; k >= 0; k--) {
		if (this.loggedInUsers[k].id == userId && this.loggedInUsers[k].sessionId !== currentSessionId) {
			this.loggedInUsers.splice(k, 1);
		}
	}
};

Sessions.prototype.findLocalSessionByHash = function findLocalSessionByHash (keyHash, now) {
	for (var k = 0; k < this.localSessions.length; k++) {
		if (this.localSessions[k].keyHash === keyHash &&
			sessionActive(this.localSessions[k], now, this.settings.stayLoggedIn)) {
			return this.localSessions[k];
		}
	}
	return null;
};

Sessions.prototype.findLocalByHash = function findLocalByHash (keyHash, now) {
	var local = this.findLocalSessionByHash(keyHash, now);
	if (local) return local;
	for (var l = 0; l < this.loggedInUsers.length; l++) {
		if (this.loggedInUsers[l].keyHash === keyHash &&
			sessionActive(this.loggedInUsers[l], now, this.settings.stayLoggedIn)) {
			return this.loggedInUsers[l];
		}
	}
	return null;
};

Sessions.prototype.touchLocal = function touchLocal (entry, now) {
	entry.lastUpdate = now;
	entry.expiresAt = now + this.settings.stayLoggedIn;
	if (entry.rememberMe && entry.rememberTokenHash && entry.rememberExpiresAt > now) {
		entry.rememberExpiresAt = now + this.settings.rememberMeDuration;
	}
	if (this.store) {
		this.upsertMirror(entry);
	} else {
		this.scheduleSave();
	}
};

Sessions.prototype.userFromEntry = function userFromEntry (entry, uKey, now) {
	return {
		id: entry.id,
		email: entry.email,
		uKey: uKey,
		keyHash: entry.keyHash,
		sessionId: entry.sessionId || entry.keyHash.slice(0, 48),
		lastUpdate: entry.lastUpdate,
		expiresAt: entry.expiresAt,
		rememberMe: rememberActive(entry, now),
		rememberExpiresAt: rememberActive(entry, now) ? entry.rememberExpiresAt : null
	};
};

Sessions.prototype.localLookupForResolve = function localLookupForResolve (keyHash, uKey, now) {
	var found = this.findLocalByHash(keyHash, now);
	if (!found) return null;
	this.touchLocal(found, now);
	return this.userFromEntry(found, uKey, now);
};

Sessions.prototype.resolve = function resolve (uKey, callback) {
	if (typeof callback !== "function") callback = function () {};
	if (typeof uKey !== "string" || !uKey) {
		callback(null, null);
		return;
	}
	var self = this;
	var now = this.now();
	var keyHash = SessionStore.hashKey(uKey);

	if (!this.store) {
		callback(null, this.localLookupForResolve(keyHash, uKey, now));
		return;
	}
	if (!this.storeInitSettled) {
		this.storeWaiters.push(function () {
			self.resolve(uKey, callback);
		});
		return;
	}
	if (!this.storeReady) {
		callback(null, this.localLookupForResolve(keyHash, uKey, now));
		return;
	}

	this.metrics.storeReads++;
	this.store.findActive(keyHash, now, function (err, row) {
		if (err) {
			self.logStoreError("Shared session lookup failed", err);
			callback(null, self.localLookupForResolve(keyHash, uKey, now));
			return;
		}
		if (!row) {
			var localFallback = self.findLocalSessionByHash(keyHash, now);
			if (localFallback) {
				self.touchLocal(localFallback, now);
				callback(null, self.userFromEntry(localFallback, uKey, now));
				return;
			}
			self.removeFromMirror(keyHash);
			callback(null, null);
			return;
		}
		var expiresAt = now + self.settings.stayLoggedIn;
		var rememberExpiresAt = now + self.settings.rememberMeDuration;
		function finishResolve (resolvedRow, effectiveExpiresAt, effectiveRememberExpiresAt) {
			var user = {
				id: resolvedRow.userId,
				email: resolvedRow.email,
				uKey: uKey,
				keyHash: resolvedRow.keyHash || keyHash,
				sessionId: resolvedRow.sessionId || String(resolvedRow.keyHash || keyHash).slice(0, 48),
				lastUpdate: now,
				expiresAt: effectiveExpiresAt,
				rememberMe: !!(resolvedRow.rememberMe && resolvedRow.rememberExpiresAt && resolvedRow.rememberExpiresAt > now),
				rememberExpiresAt: resolvedRow.rememberMe && resolvedRow.rememberExpiresAt && resolvedRow.rememberExpiresAt > now
					? effectiveRememberExpiresAt
					: null
			};
			self.upsertMirror(user);
			callback(null, user);
		}
		self.metrics.storeWrites++;
		self.store.touch(keyHash, now, expiresAt, rememberExpiresAt, function (touchErr, affected) {
			if (touchErr) {
				self.logStoreError("Shared session touch failed", touchErr);
				finishResolve(row, row.expiresAt, row.rememberExpiresAt);
				return;
			}
			if (affected === 0) {
				// MySQL may report zero changed rows when two requests occur in the
				// same millisecond. Confirm the row is still active before rejecting.
				self.metrics.storeReads++;
				self.store.findActive(keyHash, now, function (reErr, reRow) {
					if (reErr || !reRow) {
						if (reErr) self.logStoreError("Shared session recheck failed", reErr);
						self.removeFromMirror(keyHash);
						callback(null, null);
						return;
					}
					finishResolve(reRow, expiresAt, rememberExpiresAt);
				});
				return;
			}
			finishResolve(row, expiresAt, rememberExpiresAt);
		});
	});
};

Sessions.prototype.runWithContext = function runWithContext (usersByKey, callback) {
	this.context.run({ usersByKey: usersByKey || new Map() }, callback);
};

Sessions.prototype.getUser = function getUser (prop, value) {
	var now = this.now();
	if (prop === "uKey") {
		var ctx = this.context.getStore();
		if (ctx && ctx.usersByKey && ctx.usersByKey.has(value)) {
			var resolved = ctx.usersByKey.get(value);
			if (!resolved) return null;
			resolved.lastUpdate = now;
			return resolved;
		}
		var found = this.findLocalByHash(SessionStore.hashKey(value), now);
		if (found) {
			this.touchLocal(found, now);
			if (found.uKey) return found;
			var user = this.userFromEntry(found, value, now);
			return user;
		}
		return null;
	}

	for (var k = 0; k < this.localSessions.length; k++) {
		if (this.localSessions[k][prop] == value &&
			(sessionActive(this.localSessions[k], now, this.settings.stayLoggedIn) || rememberActive(this.localSessions[k], now))) {
			if (sessionActive(this.localSessions[k], now, this.settings.stayLoggedIn)) this.touchLocal(this.localSessions[k], now);
			return this.localSessions[k];
		}
	}
	for (var l = 0; l < this.loggedInUsers.length; l++) {
		if (this.loggedInUsers[l][prop] == value &&
			sessionActive(this.loggedInUsers[l], now, this.settings.stayLoggedIn)) {
			return this.loggedInUsers[l];
		}
	}

	return null;
};

Sessions.prototype.createLocalSession = function createLocalSession (id, email, source, options) {
	options = options || {};
	var uKey = randomString(32);
	var keyHash = SessionStore.hashKey(uKey);
	if (this.findLocalByHash(keyHash, this.now())) {
		console.log("Generated session key was already in use.");
		throw "That's a very small chance o.0 this might mean something is wrong. Too many sessions maybe? Altough even then it have to be a lot of them.";
	}
	var now = this.now();
	var sessionId = newSessionId();
	var rememberMe = !!options.rememberMe;
	var rememberToken = rememberMe ? newRememberToken() : null;
	var rememberTokenHash = rememberToken ? SessionStore.hashKey(rememberToken) : null;
	var rememberExpiresAt = rememberMe ? now + this.settings.rememberMeDuration : null;
	var entry = {
		id: id,
		email: email,
		uKey: uKey,
		keyHash: keyHash,
		sessionId: sessionId,
		lastUpdate: now,
		expiresAt: now + this.settings.stayLoggedIn,
		userAgent: sanitizeMetaText(options.userAgent, 512),
		ip: sanitizeMetaText(options.ip, 64),
		rememberMe: rememberMe,
		rememberTokenHash: rememberTokenHash,
		rememberExpiresAt: rememberExpiresAt,
		lastRememberAt: rememberMe ? now : null,
		source: source || "local"
	};
	this.localSessions.push(entry);
	if (!this.store) {
		this.flush();
	} else {
		this.upsertMirror(entry);
	}
	return {
		entry: entry,
		uKey: uKey,
		rememberToken: rememberToken,
		rememberExpiresAt: rememberExpiresAt,
		sessionId: sessionId
	};
};

Sessions.prototype.addSession = function addSession (id, email, options, callback) {
	if (typeof options === "function") {
		callback = options;
		options = {};
	}
	options = options || {};
	var self = this;
	var now = this.now();
	var rememberMe = !!options.rememberMe;
	var userAgent = sanitizeMetaText(options.userAgent, 512);
	var ip = sanitizeMetaText(options.ip, 64);

	function metaFromLocal (created) {
		return {
			sessionId: created.sessionId,
			rememberToken: created.rememberToken,
			rememberExpiresAt: created.rememberExpiresAt
		};
	}

	if (!this.store) {
		var created = this.createLocalSession(id, email, "local", {
			rememberMe: rememberMe,
			userAgent: userAgent,
			ip: ip
		});
		if (typeof callback === "function") callback(null, created.uKey, metaFromLocal(created));
		return created.uKey;
	}

	var attempts = 0;
	function tryInsert () {
		var uKey = randomString(32);
		var keyHash = SessionStore.hashKey(uKey);
		if (self.findLocalByHash(keyHash, now)) {
			attempts++;
			if (attempts >= 5) {
				if (typeof callback === "function") callback("Could not generate session key.");
				return;
			}
			tryInsert();
			return;
		}
		var sessionId = newSessionId();
		var rememberToken = rememberMe ? newRememberToken() : null;
		var rememberTokenHash = rememberToken ? SessionStore.hashKey(rememberToken) : null;
		var expiresAt = now + self.settings.stayLoggedIn;
		var rememberExpiresAt = rememberMe ? now + self.settings.rememberMeDuration : null;
		self.metrics.storeWrites++;
		self.store.insert({
			keyHash: keyHash,
			sessionId: sessionId,
			userId: id,
			email: email,
			createdAt: now,
			lastSeenAt: now,
			expiresAt: expiresAt,
			userAgent: userAgent,
			ip: ip,
			rememberMe: rememberMe,
			rememberTokenHash: rememberTokenHash,
			rememberExpiresAt: rememberExpiresAt,
			lastRememberAt: rememberMe ? now : null
		}, function (err) {
			if (err && err.code === "ER_DUP_ENTRY" && attempts < 3) {
				attempts++;
				tryInsert();
				return;
			}
			if (err) {
				self.logStoreError("Shared session insert failed", err);
				var fallback = self.createLocalSession(id, email, "fallback", {
					rememberMe: rememberMe,
					userAgent: userAgent,
					ip: ip
				});
				self.metrics.fallbackAdds++;
				if (typeof callback === "function") callback(null, fallback.uKey, metaFromLocal(fallback));
				return;
			}
			self.metrics.created++;
			if (rememberMe) self.metrics.rememberCreated++;
			var user = {
				id: id,
				email: email,
				uKey: uKey,
				keyHash: keyHash,
				sessionId: sessionId,
				lastUpdate: now,
				expiresAt: expiresAt,
				rememberMe: rememberMe,
				rememberExpiresAt: rememberExpiresAt
			};
			self.upsertMirror(user);
			if (typeof callback === "function") {
				callback(null, uKey, {
					sessionId: sessionId,
					rememberToken: rememberToken,
					rememberExpiresAt: rememberExpiresAt
				});
			}
		});
	}
	tryInsert();
};

Sessions.prototype.localRemember = function localRemember (rememberToken, tokenHash, now, options) {
	for (var k = 0; k < this.localSessions.length; k++) {
		var entry = this.localSessions[k];
		if (entry.rememberTokenHash !== tokenHash || !rememberActive(entry, now)) continue;
		var oldKeyHash = entry.keyHash;
		var uKey = randomString(32);
		var keyHash = SessionStore.hashKey(uKey);
		var newToken = newRememberToken();
		entry.uKey = uKey;
		entry.keyHash = keyHash;
		entry.lastUpdate = now;
		entry.expiresAt = now + this.settings.stayLoggedIn;
		entry.rememberTokenHash = SessionStore.hashKey(newToken);
		entry.rememberExpiresAt = now + this.settings.rememberMeDuration;
		entry.lastRememberAt = now;
		if (options.userAgent) entry.userAgent = sanitizeMetaText(options.userAgent, 512);
		if (options.ip) entry.ip = sanitizeMetaText(options.ip, 64);
		if (this.store) {
			this.removeFromMirror(oldKeyHash);
			this.upsertMirror(entry);
		} else {
			this.scheduleSave();
		}
		this.metrics.rememberRestores++;
		return {
			user: this.userFromEntry(entry, uKey, now),
			meta: {
				sessionId: entry.sessionId,
				rememberToken: newToken,
				rememberExpiresAt: entry.rememberExpiresAt
			}
		};
	}
	return null;
};

Sessions.prototype.remember = function remember (rememberToken, options, callback) {
	if (typeof options === "function") {
		callback = options;
		options = {};
	}
	options = options || {};
	if (typeof callback !== "function") callback = function () {};
	if (typeof rememberToken !== "string" || !rememberToken || rememberToken.length > 256) {
		callback(null, null);
		return;
	}
	var self = this;
	var now = this.now();
	var tokenHash = SessionStore.hashKey(rememberToken);
	var userAgent = sanitizeMetaText(options.userAgent, 512);
	var ip = sanitizeMetaText(options.ip, 64);

	if (this.store && !this.storeInitSettled) {
		this.storeWaiters.push(function () {
			self.remember(rememberToken, options, callback);
		});
		return;
	}
	if (!this.store) {
		var localOnly = this.localRemember(rememberToken, tokenHash, now, { userAgent: userAgent, ip: ip });
		if (localOnly) {
			callback(null, localOnly.user, localOnly.meta);
		} else {
			callback(null, null);
		}
		return;
	}
	if (!this.storeReady) {
		var localFallback = this.localRemember(rememberToken, tokenHash, now, { userAgent: userAgent, ip: ip });
		if (localFallback) {
			callback(null, localFallback.user, localFallback.meta);
		} else {
			callback("Could not restore session.");
		}
		return;
	}

	this.metrics.storeReads++;
	this.store.findByRememberToken(tokenHash, now, function (err, row) {
		if (err) {
			self.logStoreError("Shared remember lookup failed", err);
			var fallback = self.localRemember(rememberToken, tokenHash, now, { userAgent: userAgent, ip: ip });
			if (fallback) {
				callback(null, fallback.user, fallback.meta);
			} else {
				callback(err);
			}
			return;
		}
		if (!row) {
			var localMissing = self.localRemember(rememberToken, tokenHash, now, { userAgent: userAgent, ip: ip });
			if (localMissing) {
				callback(null, localMissing.user, localMissing.meta);
			} else {
				callback(null, null);
			}
			return;
		}

		var attempts = 0;
		function tryRotate () {
			var uKey = randomString(32);
			var keyHash = SessionStore.hashKey(uKey);
			if (keyHash === row.keyHash) {
				attempts++;
				if (attempts < 5) {
					tryRotate();
					return;
				}
				callback("Could not create session.");
				return;
			}
			var expiresAt = now + self.settings.stayLoggedIn;
			var rememberExpiresAt = now + self.settings.rememberMeDuration;
			var rotatedRememberToken = newRememberToken();
			var rotatedRememberTokenHash = SessionStore.hashKey(rotatedRememberToken);
			self.metrics.storeWrites++;
			self.store.rotateRememberedSession(row.keyHash, tokenHash, rotatedRememberTokenHash, {
				keyHash: keyHash,
				lastSeenAt: now,
				expiresAt: expiresAt,
				userAgent: userAgent || row.userAgent,
				ip: ip || row.ip,
				rememberExpiresAt: rememberExpiresAt
			}, now, function (rotateErr, affected) {
				if (rotateErr && rotateErr.code === "ER_DUP_ENTRY" && attempts < 3) {
					attempts++;
					tryRotate();
					return;
				}
				if (rotateErr) {
					self.logStoreError("Shared remember restore failed", rotateErr);
					callback(rotateErr);
					return;
				}
				if (!affected) {
					callback(null, null);
					return;
				}
				self.metrics.rememberRestores++;
				self.removeFromMirror(row.keyHash);
				var user = {
					id: row.userId,
					email: row.email,
					uKey: uKey,
					keyHash: keyHash,
					sessionId: row.sessionId || row.keyHash.slice(0, 48),
					lastUpdate: now,
					expiresAt: expiresAt,
					rememberMe: true,
					rememberExpiresAt: rememberExpiresAt
				};
				self.upsertMirror(user);
				callback(null, user, {
					sessionId: user.sessionId,
					rememberToken: rotatedRememberToken,
					rememberExpiresAt: rememberExpiresAt
				});
			});
		}
		tryRotate();
	});
};

Sessions.prototype.logout = function logout (uKey, callback) {
	var self = this;
	var keyHash = SessionStore.hashKey(uKey);
	var changed = false;
	for (var k = this.localSessions.length - 1; k >= 0; k--) {
		if (this.localSessions[k].keyHash === keyHash) {
			this.localSessions.splice(k, 1);
			changed = true;
		}
	}
	this.removeFromMirror(keyHash);
	this.metrics.logouts++;

	if (!this.store) {
		if (changed) this.flush();
		if (typeof callback === "function") callback(null);
		return;
	}
	this.metrics.storeWrites++;
	this.store.removeByKeyHash(keyHash, function (err) {
		if (err) self.logStoreError("Shared session logout failed", err);
		if (typeof callback === "function") callback(err || null);
	});
};

Sessions.prototype.logoutUser = function logoutUser (id, callback) {
	var self = this;
	var changed = false;
	for (var k = this.localSessions.length - 1; k >= 0; k--) {
		if (this.localSessions[k].id == id) {
			this.localSessions.splice(k, 1);
			changed = true;
		}
	}
	if (this.store) {
		for (var m = this.loggedInUsers.length - 1; m >= 0; m--) {
			if (this.loggedInUsers[m].id == id) this.loggedInUsers.splice(m, 1);
		}
	}

	if (!this.store) {
		if (changed) this.flush();
		if (typeof callback === "function") callback(null);
		return;
	}
	this.metrics.storeWrites++;
	this.store.removeByUserId(id, function (err) {
		if (err) self.logStoreError("Shared session user logout failed", err);
		if (typeof callback === "function") callback(err || null);
	});
};

Sessions.prototype.loggedIn = function loggedIn (uKey) {
	var ctx = this.context.getStore();
	if (ctx && ctx.usersByKey && ctx.usersByKey.has(uKey)) {
		return !!ctx.usersByKey.get(uKey);
	}
	var now = this.now();
	var found = this.findLocalByHash(SessionStore.hashKey(uKey), now);
	if (!found) return false;
	this.touchLocal(found, now);
	return true;
};

Sessions.prototype.cleanUsers = function cleanUsers (callback) {
	var self = this;
	var now = this.now();
	var changed = false;
	for (var k = this.localSessions.length - 1; k >= 0; k--) {
		if (!sessionActive(this.localSessions[k], now, this.settings.stayLoggedIn) &&
			!rememberActive(this.localSessions[k], now)) {
			this.localSessions.splice(k, 1);
			changed = true;
		}
	}
	if (!this.store) {
		if (changed) this.flush();
		if (typeof callback === "function") callback(null);
		return;
	}
	if (!this.storeReady) {
		if (changed) this.refreshFromStore(function () {});
		if (typeof callback === "function") callback(null);
		return;
	}
	this.metrics.cleanupRuns++;
	this.store.cleanupExpired(now, function (err, removed) {
		if (err) {
			self.logStoreError("Shared session cleanup failed", err);
		} else {
			self.metrics.expiredSessions += Number(removed) || 0;
		}
		self.refreshFromStore(function () {
			if (typeof callback === "function") callback(null);
		});
	});
};

Sessions.prototype.tooManySessions = function tooManySessions (email, callback) {
	var self = this;
	var now = this.now();

	function localCount () {
		var count = 0;
		for (var k = 0; k < self.localSessions.length; k++) {
			var entry = self.localSessions[k];
			if (entry.email == email &&
				(sessionActive(entry, now, self.settings.stayLoggedIn) || rememberActive(entry, now))) {
				count++;
			}
		}
		return count;
	}

	if (this.store && !this.storeInitSettled) {
		this.storeWaiters.push(function () {
			self.tooManySessions(email, callback);
		});
		return;
	}

	if (!this.store || !this.storeReady) {
		var tooManyLocal = localCount() >= this.settings.maxSessions;
		if (typeof callback === "function") callback(null, tooManyLocal);
		return tooManyLocal;
	}

	this.metrics.storeReads++;
	this.store.countByEmail(email, now, function (err, count) {
		if (err) {
			self.logStoreError("Shared session count failed", err);
			if (typeof callback === "function") callback(null, localCount() >= self.settings.maxSessions);
			return;
		}
		var fallbackCount = 0;
		for (var k = 0; k < self.localSessions.length; k++) {
			var entry = self.localSessions[k];
			if (entry.source === "fallback" && entry.email == email &&
				(sessionActive(entry, now, self.settings.stayLoggedIn) || rememberActive(entry, now))) {
				fallbackCount++;
			}
		}
		if (typeof callback === "function") {
			callback(null, Number(count) + fallbackCount >= self.settings.maxSessions);
		}
	});
};

Sessions.prototype.listUserSessions = function listUserSessions (userId, currentSessionId, callback) {
	if (typeof callback !== "function") callback = function () {};
	var self = this;
	var now = this.now();

	function fromLocal () {
		var list = [];
		for (var k = 0; k < self.localSessions.length; k++) {
			var entry = self.localSessions[k];
			if (entry.id != userId) continue;
			if (!sessionActive(entry, now, self.settings.stayLoggedIn) && !rememberActive(entry, now)) continue;
			var remembered = rememberActive(entry, now);
			list.push({
				id: entry.sessionId,
				createdAt: entry.lastUpdate,
				lastSeenAt: entry.lastUpdate,
				expiresAt: entry.expiresAt,
				rememberMe: remembered,
				rememberExpiresAt: remembered ? entry.rememberExpiresAt : null,
				lastRememberAt: entry.lastRememberAt || null,
				userAgent: entry.userAgent || null,
				ip: entry.ip || null,
				current: !!currentSessionId && entry.sessionId === currentSessionId
			});
		}
		list.sort(function (a, b) { return b.lastSeenAt - a.lastSeenAt; });
		return list;
	}

	if (!this.store || !this.storeReady) {
		callback(null, fromLocal());
		return;
	}
	this.metrics.storeReads++;
	this.store.listForUser(userId, now, function (err, rows) {
		if (err) {
			self.logStoreError("Shared session list failed", err);
			callback(err);
			return;
		}
		var list = [];
		for (var k = 0; k < (rows || []).length; k++) {
			var row = rows[k];
			list.push({
				id: row.sessionId,
				createdAt: row.createdAt,
				lastSeenAt: row.lastSeenAt,
				expiresAt: row.expiresAt,
				rememberMe: row.rememberMe,
				rememberExpiresAt: row.rememberExpiresAt,
				lastRememberAt: row.lastRememberAt,
				userAgent: row.userAgent || null,
				ip: row.ip || null,
				current: !!currentSessionId && row.sessionId === currentSessionId
			});
		}
		callback(null, list);
	});
};

Sessions.prototype.revokeSession = function revokeSession (userId, sessionId, callback) {
	if (typeof callback !== "function") callback = function () {};
	if (typeof sessionId !== "string" || !sessionId || sessionId.length > 64) {
		callback("Invalid session.");
		return;
	}
	var self = this;
	var removedLocal = 0;
	for (var k = this.localSessions.length - 1; k >= 0; k--) {
		if (this.localSessions[k].id == userId && this.localSessions[k].sessionId === sessionId) {
			this.localSessions.splice(k, 1);
			removedLocal++;
		}
	}
	this.removeFromMirrorBySessionId(sessionId);
	if (!this.store) {
		if (removedLocal) this.flush();
		if (removedLocal) this.metrics.revokedSessions += removedLocal;
		callback(null, removedLocal);
		return;
	}
	this.metrics.storeWrites++;
	this.store.revokeSession(userId, sessionId, function (err, removed) {
		if (err) {
			self.logStoreError("Shared session revoke failed", err);
			callback(err);
			return;
		}
		self.metrics.revokedSessions += Number(removed) || 0;
		callback(null, Number(removed) || 0);
	});
};

Sessions.prototype.revokeOtherSessions = function revokeOtherSessions (userId, currentSessionId, callback) {
	if (typeof callback !== "function") callback = function () {};
	if (typeof currentSessionId !== "string" || !currentSessionId || currentSessionId.length > 64) {
		callback("Invalid current session.");
		return;
	}
	var self = this;
	var removedLocal = 0;
	for (var k = this.localSessions.length - 1; k >= 0; k--) {
		if (this.localSessions[k].id == userId && this.localSessions[k].sessionId !== currentSessionId) {
			this.localSessions.splice(k, 1);
			removedLocal++;
		}
	}
	this.removeFromMirrorForUserExcept(userId, currentSessionId);
	if (!this.store) {
		if (removedLocal) this.flush();
		this.metrics.revokedOtherSessions += removedLocal;
		callback(null, removedLocal);
		return;
	}
	this.metrics.storeWrites++;
	this.store.revokeOtherSessions(userId, currentSessionId, function (err, removed) {
		if (err) {
			self.logStoreError("Shared session revoke-others failed", err);
			callback(err);
			return;
		}
		self.metrics.revokedOtherSessions += Number(removed) || 0;
		callback(null, Number(removed) || 0);
	});
};

Sessions.prototype.getMetrics = function getMetrics () {
	return {
		storeReady: this.storeReady,
		localSessions: this.localSessions.length,
		activeSessions: this.loggedInUsers.length,
		storeReads: this.metrics.storeReads,
		storeWrites: this.metrics.storeWrites,
		storeErrors: this.metrics.storeErrors,
		created: this.metrics.created,
		rememberCreated: this.metrics.rememberCreated,
		rememberRestores: this.metrics.rememberRestores,
		fallbackAdds: this.metrics.fallbackAdds,
		importedLegacy: this.metrics.importedLegacy,
		logouts: this.metrics.logouts,
		revokedSessions: this.metrics.revokedSessions,
		revokedOtherSessions: this.metrics.revokedOtherSessions,
		expiredSessions: this.metrics.expiredSessions,
		cleanupRuns: this.metrics.cleanupRuns
	};
};

module.exports = Sessions;
