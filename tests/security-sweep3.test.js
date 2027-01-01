"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const SafeUrl = require(path.join(root, "src", "common", "SafeUrl.js"));
const DrawTogether = require(path.join(root, "src", "server", "realTime", "scripts", "DrawTogether.js"));
const SocialCardLimiter = require(path.join(root, "src", "server", "imageServer", "scripts", "SocialCardLimiter.js"));
const DiscordBot = require(path.join(root, "src", "server", "playerServer", "scripts", "DiscordBot.js"));
const McpServer = require(path.join(root, "src", "server", "playerServer", "scripts", "McpServer.js"));

test("clickable targets only allow http(s) URLs or bounded canvas coordinates", function () {
	assert.equal(SafeUrl.isSafeHttpUrl("https://example.com/share"), true);
	assert.equal(SafeUrl.isSafeHttpUrl("http://example.com/share"), true);
	assert.equal(SafeUrl.isSafeHttpUrl("javascript:alert(1)"), false);
	assert.equal(SafeUrl.isSafeHttpUrl("java\tscript:alert(1)"), false);
	assert.equal(SafeUrl.isSafeHttpUrl("data:text/html,<script>alert(1)</script>"), false);
	assert.equal(SafeUrl.isSafeHttpUrl("https://example.com/\n"), true);

	assert.equal(SafeUrl.normalizeClickableTarget("https://example.com/a?b=1"), "https://example.com/a?b=1");
	assert.equal(SafeUrl.normalizeClickableTarget(" 500, -600 "), "500,-600");
	assert.equal(SafeUrl.normalizeClickableTarget("java\tscript:alert(1)"), null);
	assert.equal(SafeUrl.normalizeClickableTarget("javascript:alert(1)"), null);
	assert.equal(SafeUrl.normalizeClickableTarget("vbscript:msgbox(1)"), null);
	assert.equal(SafeUrl.normalizeClickableTarget("1000000001,0"), null);
	assert.equal(SafeUrl.normalizeClickableTarget("not a url"), null);
});

test("realtime draw buffers are bounded per path and per room", function () {
	const drawTogether = new DrawTogether({
		sendDrawings: function () {
			// Keep the first save in flight so the pending room budget can be checked.
		}
	});
	drawTogether.onFinalize = function () {};
	assert.equal(drawTogether.MAX_PATH_POINTS_PER_STROKE, 4096);
	drawTogether.addPath("main", "socket-1", { type: "path", size: 1, points: [] });
	let added = 0;
	for (let i = 0; i < drawTogether.MAX_PATH_POINTS_PER_STROKE + 10; i++) {
		if (drawTogether.addPathPoint("main", "socket-1", [i, i])) added++;
	}
	assert.equal(added, drawTogether.MAX_PATH_POINTS_PER_STROKE);
	assert.equal(drawTogether.addPathPoint("main", "socket-1", [1, 1]), false);
	drawTogether.removePath("main", "socket-1");

	let accepted = 0;
	let rejected = null;
	for (let i = 0; i < 6000; i++) {
		drawTogether.addDrawing("main", { type: "brush", x: i, y: i, size: 1, color: "#000000", layer: 0 }, function (ok) {
			if (ok) accepted++;
			else rejected = ok;
		});
	}
	assert.equal(accepted, 5000);
	assert.equal(rejected, false);
	assert.equal(drawTogether.drawings.main.currentParts + 10 > drawTogether.MAX_PENDING_PARTS_PER_ROOM, true);
});

test("random drawing endpoint limiter applies per-IP and global caps", function () {
	const limiters = SocialCardLimiter.createRandomDrawingLimiters({ windowMs: 1000, perIpMax: 2, globalMax: 3 });
	const first = { connection: { remoteAddress: "203.0.113.7" }, headers: {} };
	const second = { connection: { remoteAddress: "203.0.113.8" }, headers: {} };
	assert.equal(limiters.check(first, 0).allowed, true);
	assert.equal(limiters.check(first, 1).allowed, true);
	assert.equal(limiters.check(first, 2).allowed, false);
	assert.equal(limiters.check(second, 3).allowed, true);
	const third = { connection: { remoteAddress: "203.0.113.9" }, headers: {} };
	assert.equal(limiters.check(third, 4).allowed, false);
});

test("Discord interaction timestamps must be fresh and numeric", function () {
	assert.equal(DiscordBot.isFreshInteractionTimestamp("1700000000", 1700000000000), true);
	assert.equal(DiscordBot.isFreshInteractionTimestamp("1699990000", 1700000000000), false);
	assert.equal(DiscordBot.isFreshInteractionTimestamp("1700000301", 1700000000000), false);
	assert.equal(DiscordBot.isFreshInteractionTimestamp("1700000000.5", 1700000000000), false);
	assert.equal(DiscordBot.isFreshInteractionTimestamp("", 1700000000000), false);
	assert.equal(DiscordBot.isFreshInteractionTimestamp("not-a-timestamp", 1700000000000), false);
});

test("MCP tool lookup rejects prototype-property names", function () {
	const mcp = new McpServer({ seoContent: null });
	assert.equal(Object.getPrototypeOf(mcp.toolsByName), null);
	let envelope = null;
	mcp.handleRpcMessage({
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name: "__proto__", arguments: {} }
	}, {}, function (result) {
		envelope = result;
	});
	assert.equal(envelope.statusCode, 200);
	assert.equal(envelope.body.error.code, -32602);
	assert.match(envelope.body.error.message, /Unknown tool: __proto__/);
	let called = "unset";
	mcp.callTool("constructor", {}, function (err, data) {
		called = data;
	});
	assert.equal(called, null);
});

test("sweep 3 hardening wiring is present", function () {
	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	assert.match(network, /SafeUrl\.normalizeClickableTarget/);
	assert.match(network, /SafeUrl\.isSafeHttpUrl/);
	assert.match(network, /consumeDrawingBudget/);
	assert.match(network, /drawing\.type === "path"/);
	assert.match(network, /lastOldIpBanCheck/);
	const player = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(player, /SafeUrl\.normalizeClickableTarget/);
	assert.match(player, /uploadAccountLimiter/);
	assert.match(player, /contestUploadLimiter/);
	assert.match(player, /MAX_SITEMAP_CHUNK_INDEX/);
	assert.match(player, /discordOAuthLimiter/);
	assert.match(player, /sessionLookupLimiter/);
	assert.match(player, /"\/logout"[\s\S]*?logoutErr/);
	const imageServer = fs.readFileSync(path.join(root, "src", "server", "imageServer", "imageserver.js"), "utf8");
	assert.match(imageServer, /createRandomDrawingLimiters/);
	const realtimeMain = fs.readFileSync(path.join(root, "src", "server", "realTime", "anondraw.js"), "utf8");
	assert.match(realtimeMain, /handshakeLimiter/);
	assert.match(realtimeMain, /allowRequest/);
	const discordBot = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "DiscordBot.js"), "utf8");
	assert.match(discordBot, /isFreshInteractionTimestamp/);
	const upvote = fs.readFileSync(path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "routes", "plugins", "upvote.js"), "utf8");
	assert.match(upvote, /writePolicy\.consume\(useruuid\.uuid, "pluginUpvote"\)/);
});
