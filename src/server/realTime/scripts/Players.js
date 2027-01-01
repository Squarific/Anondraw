const environment = require("../environment.js");
const config = require("../" + environment.config);
var https = require("https");
var InternalTls = require("../../../common/InternalTls.js");
var querystring = require("querystring");
var kickbancode = config.service.player.password.kickban;

var fs = require('fs');

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: fs.readFileSync(config.permfolder + '/cert.pem'),
	ca: fs.readFileSync(config.permfolder + '/chain.pem')
};

function Players(server) {
	this.server = server;
}

// Kickban the given uKey
// callback(err, data) where data.bans contains created ban records
Players.prototype.kickbanAccount = function kickbanAccount(target, by, minutes, reason, context, callback) {
	if (typeof context === "function") {
		callback = context;
		context = {};
	}
	context = context || {};
	this.request("kickban", {
		target: target,
		by: by,
		minutes: minutes,
		reason: reason,
		room: context.room || "",
		targetname: context.targetName || "",
		kickbancode: kickbancode
	}, callback);
};

// Kickban the given ip
// callback(err, data) where data.bans contains created ban records
Players.prototype.kickbanIp = function kickbanIp(target, by, minutes, reason, context, callback) {
	if (typeof context === "function") {
		callback = context;
		context = {};
	}
	context = context || {};
	var args = {
		ip: target,
		by: by,
		minutes: minutes,
		reason: reason,
		room: context.room || "",
		targetname: context.targetName || "",
		kickbancode: kickbancode
	};
	if (context.targetUserId) args.targetuserid = context.targetUserId;
	this.request("kickban", args, callback);
};

// Callback (err, banned, till)
Players.prototype.isBanned = function isBanned(ip, callback) {
	this.request("isbanned", {
		ip: ip,
		kickbancode: kickbancode
	}, callback);
};

Players.prototype.getReputationFromUKey = function getReputationFromUKey(uKey, callback) {
	this.request("getreputation", {
		uKey: uKey
	}, callback);
};

Players.prototype.giveReputation = function giveReputation(fromUkey, toUkey, amount, callback) {
	if (typeof amount === "function") {
		callback = amount;
		amount = 1;
	}

	this.request("givereputation", {
		uKey: fromUkey,
		uKeyTo: toUkey,
		amount: amount || 1
	}, callback);
};

Players.prototype.setName = function setName(uKey, name, callback) {
	this.request("setname", {
		uKey: uKey,
		name: name
	}, callback);
};

Players.prototype.saveRoomChatMessage = function saveRoomChatMessage(room, entry, callback) {
	this.request("savechatmessage", {
		kickbancode: kickbancode,
		room: room,
		type: entry.type,
		user: entry.user,
		message: entry.message,
		userid: entry.userid == null ? "" : entry.userid,
		id: entry.id == null ? "" : entry.id,
		timestamp: entry.timestamp
	}, callback);
};

Players.prototype.getRoomChatHistory = function getRoomChatHistory(room, limit, before, callback) {
	this.request("getroomchathistory", {
		kickbancode: kickbancode,
		room: room,
		limit: limit,
		before: before || 0
	}, callback);
};

Players.prototype.request = function request(method, urlArguments, callback) {
	if (typeof callback !== "function") callback = function () { };

	var finished = false;
	function done(err, data) {
		if (finished) return;
		finished = true;
		callback(err, data);
	}

	var req = https.request(InternalTls.internalTlsOptions(config, "player", {
		hostname: this.server,
		port: config.service.player.port,
		method: "GET",
		path: "/" + encodeURIComponent(method) + "?" + querystring.stringify(urlArguments)
	}), function (res) {
		var data = "";
		res.on("data", function (chunk) {
			data += chunk;
		});

		// Here because the docs are too hard
		// Just wanna make sure everything can be garbagecollected
		res.on("end", function () {
			var parsed;
			try {
				parsed = JSON.parse(data);
			} catch (e) {
				done("Invalid response from player server.");
				return;
			}

			if (!parsed || typeof parsed !== "object") {
				done("Invalid response from player server.");
				return;
			}

			done(parsed.error || parsed.err, parsed);
		});
		res.on("error", function (e) {
			done(e.message);
		});
	});

	req.on("error", function (e) {
		done(e.message);
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(10000, function () {
			var timeoutError = new Error("Player server request timed out.");
			if (typeof req.destroy === "function") req.destroy(timeoutError);
			else done(timeoutError.message);
		});
	}

	req.end();
};

module.exports = Players;
