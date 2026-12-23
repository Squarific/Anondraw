const environment = require("../environment.js");
const config = require("../" + environment.config);
var https = require("https");
var fs = require('fs');

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: fs.readFileSync(config.permfolder + '/cert.pem'),
	ca: fs.readFileSync(config.permfolder + '/chain.pem')
};

function Background(server, httpListenServer, drawcode) {
	this.server = server;
	this.drawcode = drawcode;
	this.httpListenServer = httpListenServer;
}

Background.prototype.getLayers = function (room, callback) {
	this.requestLayers("GET", room, null, callback);
};

Background.prototype.sendLayers = function (room, layers, callback) {
	this.requestLayers("POST", room, { layers: layers }, callback);
};

Background.prototype.requestLayers = function (method, room, payload, callback) {
	var finished = false;
	function done() {
		if (finished) return;
		finished = true;
		callback.apply(null, arguments);
	}

	var path = "/layers?room=" + encodeURIComponent(room);
	if (method === "POST") {
		path += "&drawcode=" + encodeURIComponent(this.drawcode);
	}

	var req = https.request({
		hostname: this.server,
		port: config.service.image.port,
		method: method,
		path: path,
		rejectUnauthorized: config.insecure
	}, function (res) {
		var body = "";
		res.on("data", function (chunk) {
			body += chunk;
		});
		res.on("end", function () {
			var data;
			try {
				data = JSON.parse(body);
			} catch (e) {
				done("Invalid response from image server");
				return;
			}

			if (data && data.error) {
				done(data.error);
				return;
			}
			done(null, data && data.layers);
		});
	});

	req.on("error", function (e) {
		done(e);
	});

	if (payload) req.write(JSON.stringify(payload));
	req.end();
};

Background.prototype.sendDrawings = function (room, drawings, callback) {
	var req = https.request({
		hostname: this.server,
		port: config.service.image.port,
		method: "POST",
		path: "/drawings?drawcode=" + encodeURIComponent(this.drawcode) + "&room=" + encodeURIComponent(room),
		rejectUnauthorized: config.insecure
	}, function (res) {
		res.on("data", function (chunk) {
			data = JSON.parse(chunk);

			if (data.error) {
				callback(data.error);
				return;
			}

			callback();

		}.bind(this));
	}.bind(this));

	req.on("error", function (e) {
		callback(e);
	});

	req.write(JSON.stringify(drawings));
	req.end();
};

module.exports = Background;
