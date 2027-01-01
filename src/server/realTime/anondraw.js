Error.stackTraceLimit = Infinity;
require("../../common/nice_console_log.js");
const environment = require("./environment.js")
const config = require(environment.config);
var https = require('https');
var fs = require('fs');
var InternalTls = require("../../common/InternalTls.js");
var RateLimiter = require("../../common/RateLimiter.js");

var options = {
	key: fs.readFileSync(config.permfolder + '/privkey.pem'),
	cert: InternalTls.readServerCertificate(config, fs),
	ca: fs.readFileSync(config.permfolder + '/chain.pem')
};

var port = process.argv[2];
if (!port) throw "No port provided!";

var server = https.createServer(options);
server.listen(port);

// Bound unauthenticated Socket.IO handshake floods per client IP. Legitimate
// canvases open one connection and only reconnect occasionally.
var handshakeLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 120, maxBuckets: 20000 });

// Socket library
var io = require('socket.io')(server, {
	transports: ['websocket'],
	allowRequest: function (req, callback) {
		var ip = (req && req.socket && req.socket.remoteAddress) ||
			(req && req.connection && req.connection.remoteAddress) || "unknown";
		var result = handshakeLimiter.check(String(ip), Date.now());
		if (result.allowed) callback(null, true);
		else callback("Too many connection attempts.", false);
	}
});

// Library to register to the main server
var Register = require("./scripts/Register.js");
var register = new Register(config.service.loadbalancer.host, config.service.loadbalancer.password.join, io, server.address().port, server);

// Library to check login/register and skins
var Players = require("./scripts/Players.js");
var players = new Players(config.service.player.host);

var Background = require("./scripts/Background.js");
var background = new Background(config.service.image.host, undefined, config.service.image.password.draw);

// Drawtogether library
var DrawTogether = require("./scripts/DrawTogether.js");
var drawTogether = new DrawTogether(background);

var createImgurClient = require("./scripts/Imgur.js").createImgurClient;
var imgur = createImgurClient(config.service.realtime.imgur);

var RuntimeSettingsClient = require("../../common/runtimeSettingsClient.js");
var runtimeSettingsClient = new RuntimeSettingsClient(Object.assign({
	host: config.service.player.host,
	port: config.service.player.port,
	key: config.service.player.password && config.service.player.password.kickban,
	refreshIntervalMs: 15000,
	retryIntervalMs: 3000
}, InternalTls.internalTlsOptions(config, "player")));
runtimeSettingsClient.start();

var Protocol = require("./scripts/Network.js");
var protocol = new Protocol(io, drawTogether, imgur, players, register, saveAndShutdown);
protocol.runtimeSettingsClient = runtimeSettingsClient;
register.protocol = protocol;
register.onLeaseLost = function () {
	saveAndShutdown();
};

var shuttingDown = false;

function finishShutdown() {
	if (register && typeof register.unregister === "function") {
		register.unregister(function () {
			process.exit(0);
		});
		return;
	}
	process.exit(0);
}

function roomSavedCallbackSync(rooms, attempts, err) {
	var currentRoomName = rooms.pop();

	if (err) {
		console.log("ROOM SHUTDOWN ERROR:", currentRoomName, err);
		if (attempts <= 3) {
			rooms.push(currentRoomName);
			setTimeout(function () {
				background.sendDrawings(currentRoomName, drawTogether.drawings[currentRoomName], roomSavedCallbackSync.bind(this, rooms, ++attempts));
			}.bind(this), 3000 * attempts);

			return;
		}
	}

	console.log("ROOM", currentRoomName, "HAS", (err) ? "NOT" : "", "BEEN SAVED", rooms.length, "ROOMS TO GO");

	if (rooms.length === 0) {
		finishShutdown();
		return;
	}
	var nextRoomName = rooms[rooms.length - 1];

	console.log("SAVING ROOM", nextRoomName);
	background.sendDrawings(nextRoomName, drawTogether.drawings[nextRoomName], roomSavedCallbackSync.bind(this, rooms, 0));

}

function warnAboutShutdown() {
	io.emit("chatmessage", {
		user: "SERVER",
		message: "SERVER IS RESTARTING IN 1 MINUTE"
	});
}

function saveAndShutdown() {
	if (shuttingDown) return;
	shuttingDown = true;
	console.log("SAVING AND SHUTTING DOWN");
	if (register && typeof register.drain === "function") register.drain();
	var rooms = Object.keys(drawTogether.drawings);

	if (rooms.length > 0) {
		rooms.sort(function (roomNameA, roomNameB) {// sorts  greatest to least 10, 5, 4, 1
			return protocol.getUserCount(roomNameB) - protocol.getUserCount(roomNameA);
		}.bind(this));

		var lastRoom = rooms[rooms.length - 1];
		background.sendDrawings(lastRoom, drawTogether.drawings[lastRoom], roomSavedCallbackSync.bind(this, rooms, 0));

	}

	console.log("LETTING THE CLIENTS KNOW");
	io.emit("chatmessage", {
		user: "SERVER",
		message: "SERVER IS RESTARTING"
	});

	io.emit("chatmessage", {
		user: "SERVER",
		message: "You will automatically reconnect."
	});

	server.close();

	// If there were no rooms, unregister and shutdown now
	if (rooms.length === 0) {
		finishShutdown();
	}
}

// Shut down, send drawings and stop all connections
process.on("SIGTERM", saveAndShutdown);

var restartTime = 4 * 60 * 60 * 1000 + Math.floor(Math.random() * 3 * 60 * 60 * 1000);
// Restart the server every so often
setTimeout(saveAndShutdown, restartTime);
setTimeout(warnAboutShutdown, restartTime - 60 * 1000);
