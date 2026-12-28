const environment = require("../environment.js");
const config = require("../" + environment.config);
var https = require("https");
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
// callback()
Players.prototype.kickbanAccount = function kickbanAccount(target, by, minutes, reason, callback) {
	this.request("kickban", {
		target: target,
		by: by,
		minutes: minutes,
		reason: reason,
		kickbancode: kickbancode
	}, callback);
};

// Kickban the given ip
// callback()
Players.prototype.kickbanIp = function kickbanAccount(target, by, minutes, reason, callback) {
	this.request("kickban", {
		ip: target,
		by: by,
		minutes: minutes,
		reason: reason,
		kickbancode: kickbancode
	}, callback);
};

// Callback (err, banned, till)
Players.prototype.isBanned = function isBanned(ip, callback) {
	this.request("isbanned", {
		ip: ip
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

Players.prototype.request = function request(method, urlArguments, callback) {
	if (typeof callback !== "function") callback = function () { };

	var req = https.request({
		hostname: this.server,
		port: config.service.player.port,
		method: "GET",
		path: "/" + encodeURIComponent(method) + "?" + querystring.stringify(urlArguments),
		rejectUnauthorized: config.insecure
	}, function (res) {
		var data = "";
		res.on("data", function (chunk) {
			data += chunk;
		});

		// Here because the docs are too hard
		// Just wanna make sure everything can be garbagecollected
		res.on("end", function () {
			var parsed = JSON.parse(data);
			callback(parsed.error, parsed);
		});
	});

	req.on("error", function (e) {
		callback(e.message);
	});

	req.end();
};

module.exports = Players;
