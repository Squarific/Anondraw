const environment = require("../environment.js");
const config = require("../" + environment.config);
var https = require("https");
var InternalTls = require("../../../common/InternalTls.js");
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

	var req = https.request(InternalTls.internalTlsOptions(config, "image", {
		hostname: this.server,
		port: config.service.image.port,
		method: method,
		path: path
	}), function (res) {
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

// Serialize an array to JSON in bounded batches so large room saves do not
// block the real-time event loop with one long JSON.stringify call.
function writeJsonArrayToStream (stream, items, onError) {
	var index = 0;
	var total = items.length;
	var failed = false;

	function fail(err) {
		if (failed) return;
		failed = true;
		if (typeof onError === "function") onError(err);
	}

	function writeNext() {
		if (failed) return;
		if (stream.destroyed) {
			fail(new Error("Stream closed"));
			return;
		}

		var start = Date.now();
		if (total === 0) {
			stream.end("[]");
			return;
		}
		if (index === 0) stream.write("[");

		while (index < total) {
			if (stream.destroyed) {
				fail(new Error("Stream closed"));
				return;
			}
			var json;
			try {
				json = JSON.stringify(items[index]);
			} catch (e) {
				fail(e);
				return;
			}
			if (json === undefined) json = "null";
			var chunk = (index === 0 ? "" : ",") + json;
			index++;
			if (!stream.write(chunk)) {
				stream.once("drain", writeNext);
				return;
			}
			if ((index & 31) === 0 && Date.now() - start >= 4) {
				setImmediate(writeNext);
				return;
			}
		}
		stream.end("]");
	}

	writeNext();
}

Background.prototype.sendDrawings = function (room, drawings, callback) {
	callback = (typeof callback === "function") ? callback : function () {};
	var finished = false;
	function done(err) {
		if (finished) return;
		finished = true;
		callback(err);
	}

	var req = https.request(InternalTls.internalTlsOptions(config, "image", {
		hostname: this.server,
		port: config.service.image.port,
		method: "POST",
		path: "/drawings?drawcode=" + encodeURIComponent(this.drawcode) + "&room=" + encodeURIComponent(room)
	}), function (res) {
		var data = "";
		res.on("data", function (chunk) {
			data += chunk;
		});
		res.on("end", function () {
			var parsed;
			try {
				parsed = JSON.parse(data);
			} catch (e) {
				done("Invalid response from image server");
				return;
			}

			if (parsed && parsed.error) {
				done(parsed.error);
				return;
			}

			done();
		});
		res.on("error", function (e) {
			done(e);
		});
	});

	req.on("error", function (e) {
		done(e);
	});

	var drawingList = Array.isArray(drawings) ? drawings : [];
	writeJsonArrayToStream(req, drawingList, function (err) {
		done(err);
	});
};

Background.writeJsonArrayToStream = writeJsonArrayToStream;

module.exports = Background;
