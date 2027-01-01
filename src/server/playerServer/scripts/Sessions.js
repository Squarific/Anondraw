var fs = require("fs");
var path = require("path");
var crypto = require("crypto");
var seconds = 1000;
var minutes = 60 * 1000;
var hours = 60 * 60 * 1000;

var STAY_LOGGED_IN = 30 * minutes; // How long should a session stay valid?
var MAX_SESSIONS = 50; // How many sessions can one user open?

function randomString (length) {
	var chars = "abcdefghijklmnopqrstuvwxyz1234567890";
	var string = "";

	for (var k = 0; k < length; k++)
		string += chars[crypto.randomInt(0, chars.length)];

	return string;
}

function Sessions (settings) {
	// Contains users
	// {id: Number, email: String, uKey: String, lastUpdate: Number} //uKey is used for identification
	this.loggedInUsers = [];
	
	this.settings = settings || {};
	this.normalizeSettings();
	this.settings.file = this.settings.file || process.env.ANONDRAW_SESSIONS_FILE || path.join(__dirname, "..", ".sessions.json");
	this.persistTimer = null;

	this.load();

	var cleanInterval = setInterval(this.cleanUsers.bind(this), 10 * 60 * 1000);
	if (cleanInterval.unref) cleanInterval.unref();
}

Sessions.prototype.normalizeSettings = function normalizeSettings () {
	this.settings.stayLoggedIn = this.settings.stayLoggedIn || STAY_LOGGED_IN;
	this.settings.maxSessions = this.settings.maxSessions || MAX_SESSIONS;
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

	var now = Date.now();
	var seenKeys = Object.create(null);
	for (var k = 0; k < parsed.length; k++) {
		var entry = parsed[k];
		if (!entry || typeof entry !== "object") continue;
		if (typeof entry.uKey !== "string" || !entry.uKey) continue;
		if (typeof entry.id !== "number" || !isFinite(entry.id)) continue;
		if (typeof entry.email !== "string") continue;
		if (typeof entry.lastUpdate !== "number" || !isFinite(entry.lastUpdate)) continue;
		if (now - entry.lastUpdate > this.settings.stayLoggedIn) continue;
		if (seenKeys[entry.uKey]) continue;
		seenKeys[entry.uKey] = true;
		this.loggedInUsers.push({
			id: entry.id,
			email: entry.email,
			uKey: entry.uKey,
			lastUpdate: entry.lastUpdate
		});
	}

	if (this.loggedInUsers.length) {
		console.log("Loaded " + this.loggedInUsers.length + " saved session(s).");
	}
};

Sessions.prototype.save = function save () {
	var file = this.settings.file;
	if (!file) return;

	var tmp = file + ".tmp";
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(tmp, JSON.stringify(this.loggedInUsers), { encoding: "utf8", mode: 0o600 });
		try {
			fs.chmodSync(tmp, 0o600);
		} catch (_) {}
		try {
			fs.renameSync(tmp, file);
		} catch (renameErr) {
			fs.writeFileSync(file, JSON.stringify(this.loggedInUsers), { encoding: "utf8", mode: 0o600 });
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
	if (this.persistTimer) return;
	this.persistTimer = setTimeout(function () {
		this.persistTimer = null;
		this.save();
	}.bind(this), 30 * 1000);
	if (this.persistTimer.unref) this.persistTimer.unref();
};

Sessions.prototype.flush = function flush () {
	if (this.persistTimer) {
		clearTimeout(this.persistTimer);
		this.persistTimer = null;
	}
	this.save();
};

Sessions.prototype.getUser = function getUser (prop, value) {
	for (var k = 0; k < this.loggedInUsers.length; k++) {
		if (this.loggedInUsers[k][prop] == value) {
			this.loggedInUsers[k].lastUpdate = Date.now();
			this.scheduleSave();
			return this.loggedInUsers[k];
		}
	}
		
	return null;
};

Sessions.prototype.addSession = function addSession (id, email) {
	var uKey = randomString(32);

	if (this.getUser("uKey", uKey)) {
		console.log("Generated uKey was already in use.", uKey, this.loggedInUsers.length);
		throw "That's a very small chance o.0 this might mean something is wrong. Too many sessions maybe? Altough even then it have to be a lot of them.";
	}

	this.loggedInUsers.push({
		id: id,
		email: email,
		uKey: uKey,
		lastUpdate: Date.now()
	});

	this.flush();
	return uKey;
};

Sessions.prototype.logout = function logout (uKey) {
	var changed = false;
	for (var k = 0; k < this.loggedInUsers.length; k++) {
		if (this.loggedInUsers[k].uKey == uKey) {
			this.loggedInUsers.splice(k, 1);
			k--;
			changed = true;
		}
	}
	if (changed) this.flush();
};

Sessions.prototype.logoutUser = function logoutUser (id) {
	var changed = false;
	for (var k = 0; k < this.loggedInUsers.length; k++) {
		if (this.loggedInUsers[k].id == id) {
			this.loggedInUsers.splice(k, 1);
			k--;
			changed = true;
		}
	}
	if (changed) this.flush();
};

Sessions.prototype.loggedIn = function loggedIn (uKey) {
	for (var k = 0; k < this.loggedInUsers.length; k++) {
		if (this.loggedInUsers[k].uKey == uKey) {
			this.loggedInUsers[k].lastUpdate = Date.now();
			this.scheduleSave();
			return true;
		}
	}

	return false;
};

Sessions.prototype.cleanUsers = function cleanUsers () {
	var changed = false;
	for (var k = 0; k < this.loggedInUsers.length; k++) {
		if (Date.now() - this.loggedInUsers[k].lastUpdate > this.settings.stayLoggedIn) {
			this.loggedInUsers.splice(k, 1);
			k--;
			changed = true;
		}
	}
	if (changed) this.flush();
};

Sessions.prototype.tooManySessions = function tooManySessions (email) {
	var sessions = 0;
	for (var k = 0; k < this.loggedInUsers.length; k++)
		if (this.loggedInUsers[k].email == email) sessions++;

	return sessions >= this.settings.maxSessions;
};

module.exports = Sessions;
