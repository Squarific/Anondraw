"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const RegionRules = require(path.join(root, "src", "common", "RegionRules.js"));
const CustomBrush = require(path.join(root, "src", "common", "CustomBrush.js"));
const Analytics = require(path.join(root, "src", "server", "playerServer", "scripts", "Analytics.js"));
const Feedback = require(path.join(root, "src", "server", "playerServer", "scripts", "Feedback.js"));
const SeoPages = require(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"));
const OverviewBackfillStatus = require(path.join(root, "src", "server", "imageServer", "scripts", "OverviewBackfillStatus.js"));
const OverviewTiles = require(path.join(root, "src", "server", "imageServer", "scripts", "OverviewTiles.js"));
const MessagePresence = require(path.join(root, "src", "server", "playerServer", "scripts", "MessagePresence.js"));
const MessageRelay = require(path.join(root, "src", "server", "playerServer", "scripts", "MessageRelay.js"));
const pluginImages = require(path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "routes", "pluginImages.js"));
const writePolicy = require(path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "routes", "writePolicy.js"));

function read(relativePath) {
	return fs.readFileSync(path.join(root, relativePath), "utf8");
}

test("protected region creation enforces coordinates, reputation, premium and room permissions", function () {
	assert.match(RegionRules.validateCreation([0, 0], [10, 10], 0, false).error, /at least 30/);
	assert.equal(RegionRules.validateCreation([0, 0], [10, 10], 30, false).error, null);
	const maxDistance = RegionRules.maxRegionDistance(30);
	assert.equal(maxDistance, 10134);
	assert.match(RegionRules.validateCreation([0, 0], [maxDistance + 1, 10], 30, false).error, /requires more rep or premium/);
	assert.equal(RegionRules.validateCreation([0, 0], [maxDistance + 1, 10], 30, true).error, null);
	assert.ok(RegionRules.validateCreation([0, 0], [0, 10], 30, true).error);
	assert.ok(RegionRules.validateCreation([0, 0], [RegionRules.MAX_COORDINATE + 1, 10], 30, true).error);
	assert.ok(RegionRules.validateCreation([0, 0], [10.9, 10], 30, true).error === null);

	const player = read("src/server/playerServer/playerserver.js");
	const network = read("src/server/realTime/scripts/Network.js");
	assert.match(player, /RegionRules\.normalizeBounds\(from, to\)/);
	assert.match(player, /RegionRules\.validateCreation\(from, to, reputation, premium === true\)/);
	assert.match(player, /checkUserRoomEditPermission\(user, room/);
	assert.match(player, /playerDatabase\.getReputation\(user\.id/);
	assert.match(player, /playerDatabase\.isPremiumUser\(user\.id/);
	assert.match(player, /protectedRegionLimiter/);
	assert.match(network, /RegionRules\.validateCreation\(/);
	assert.match(network, /regionValidation\.bounds\.minX/);
	assert.match(read("src/server/playerServer/Dockerfile"), /RegionRules\.js/);
	assert.match(read("src/server/realTime/Dockerfile"), /RegionRules\.js/);
});

test("custom brush rendering hoists pressure checks and caps total cell stamps", function () {
	const cellsForFullGrid = 49;
	assert.equal(CustomBrush.MAX_CELL_STAMPS, 60000);
	assert.equal(CustomBrush.getMaxDabsForCells(cellsForFullGrid), Math.floor(60000 / cellsForFullGrid));
	const dabs = CustomBrush.getDabs([
		{ x: 0, y: 0, width: 1 },
		{ x: 1000000000, y: 0, width: 1 }
	], cellsForFullGrid);
	assert.equal(dabs.length, Math.floor(60000 / cellsForFullGrid));

	const tiledCanvas = read("src/server/imageServer/scripts/TiledCanvas.js");
	assert.match(tiledCanvas, /var brushUsesPressure = hasPressurePoints\(path\);/);
	assert.match(tiledCanvas, /CustomBrush\.getDabs\(brushPoints, brushCells\.length\)/);
	const paint = read("src/client/vendor/paintjs/Paint.js");
	assert.match(paint, /var brushUsesPressure = this\.hasPressurePoints\(path\);/);
	assert.match(paint, /this\.getCustomBrushDabs\(renderPoints, cells\.length\)/);
});

test("overview tile invalidation releases flags only after the batch and drops changed inputs", async function () {
	const overviewSource = read("src/server/imageServer/scripts/OverviewTiles.js");
	assert.match(overviewSource, /failedUnlinks/);
	assert.doesNotMatch(overviewSource, /finally\s*\{\s*invalidatingTiles\.delete/);
	const chunkFileSource = read("src/server/imageServer/scripts/ChunkFile.js");
	assert.match(chunkFileSource, /MAX_CACHE_VERSIONS/);
	assert.match(chunkFileSource, /cacheVersions\.clear\(\)/);
	assert.match(chunkFileSource, /beginActiveRead/);

	const imagesDir = fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-sweep6-overview-"));
	try {
		const folder = path.join(imagesDir, "main");
		fs.mkdirSync(folder, { recursive: true });
		fs.writeFileSync(path.join(folder, "0_0.png"), "old");
		let renderCalls = 0;
		const manager = OverviewTiles.create({
			imagesDir: imagesDir,
			renderTile: async function (inputs, output) {
				renderCalls++;
				const contents = fs.readFileSync(inputs[0].path, "utf8");
				if (renderCalls === 1) {
					fs.writeFileSync(inputs[0].path, "updated-content");
				}
				await fs.promises.mkdir(path.dirname(output), { recursive: true });
				await fs.promises.writeFile(output, contents);
			}
		});
		const params = { room: "main", layer: 0, level: 1, x: 0, y: 0 };
		function requestTile() {
			return new Promise(function (resolve, reject) {
				manager.requestTile(params.room, params.layer, params.level, params.x, params.y, function (err, result) {
					if (err) reject(err);
					else resolve(result);
				});
			});
		}
		const started = Date.now();
		let result = await requestTile();
		while (result.state === "pending" && Date.now() - started < 3000) {
			await new Promise(function (resolve) { setTimeout(resolve, 5); });
			result = await requestTile();
		}
		assert.equal(result.state, "ready");
		assert.match(fs.readFileSync(result.path, "utf8"), /updated-content/);
		assert.ok(renderCalls >= 2, "tile rendered from stale input must be discarded and rebuilt");
	} finally {
		fs.rmSync(imagesDir, { recursive: true, force: true });
	}
});

test("backfill status reports failed runs and ignores prototype keys", function () {
	const byLevel = JSON.parse('{"__proto__":{"total":100},"1":{"total":2,"existing":1,"generated":1,"failed":0}}');
	const result = OverviewBackfillStatus.aggregateStatuses([{
		state: "failed",
		room: "main",
		workerIndex: 0,
		workerCount: 1,
		pid: 999,
		assignedTotal: 10,
		existing: 0,
		generated: 0,
		failed: 0,
		byLevel: byLevel
	}], { isProcessAlive: function () { return false; } });
	assert.equal(result.state, "failed");
	assert.equal(Object.getPrototypeOf(result.byLevel), null);
	assert.equal(result.byLevel["1"].total, 2);
	assert.equal(result.byLevel["__proto__"], undefined);
	assert.equal(({}).total, undefined);
	const imageServer = read("src/server/imageServer/imageserver.js");
	assert.match(imageServer, /overviewBackfillStatusLimiters/);
	assert.match(imageServer, /overviewTileLimiters/);
});

test("message relay drops sockets whose session was revoked and presence touches only active connections", async function () {
	let invalidated = 0;
	const socket = {
		events: [],
		emit: function () { this.events.push(Array.from(arguments)); }
	};
	const relay = new MessageRelay({
		messageDatabase: {
			getLatestMessageId: function (callback) { callback(null, 5); },
			getMessagesAfter: function (id, limit, callback) {
				callback(null, [{ id: 6, fromId: 1, toId: 2, message: "secret", send: new Date() }]);
			}
		},
		listeners: { 2: [socket] },
		validateListener: function () { return false; },
		onInvalidListener: function () { invalidated++; },
		pollIntervalMs: 100000
	});
	relay.lastMessageId = 5;
	relay.started = true;
	relay.poll();
	relay.stop();
	assert.equal(socket.events.length, 0);
	assert.equal(invalidated, 1);
	assert.equal(relay.metrics.invalidatedListeners, 1);

	const calls = [];
	const db = {
		query: function (sql, values, callback) {
			calls.push({ sql: String(sql).replace(/\s+/g, " ").trim(), values: values.slice() });
			if (/^SELECT connection_id/.test(sql)) callback(null, [{ connection_id: "a:1" }, { connection_id: "b:2" }]);
			else callback(null, { affectedRows: 1 });
		}
	};
	const presence = new MessagePresence(db);
	await new Promise(function (resolve) {
		presence.touchInstance("instance-a", 2000, ["a:1", "a:1", "b:2"], function (err, count) {
			assert.equal(err, null);
			assert.equal(count, 1);
			resolve();
		});
	});
	assert.match(calls[0].sql, /WHERE instance_id = \? AND connection_id IN \(\?, \?\)$/);
	assert.deepEqual(calls[0].values, [2000, "instance-a", "a:1", "b:2"]);
	await new Promise(function (resolve) {
		presence.cleanupStale(1500, function () { resolve(); });
	});
	assert.match(calls[2].sql, /WHERE connection_id IN \(\?, \?\) AND last_seen_at <= \?$/);
	assert.deepEqual(calls[2].values, ["a:1", "b:2", 1500]);
	const server = read("src/server/playerServer/playerserver.js");
	assert.match(server, /validateListener: validateMessageSocketSession/);
	assert.match(server, /activePresenceConnections/);
	assert.match(server, /messagePresence\.touchInstance\(presenceInstanceId, now, activeConnections/);
});

test("SEO, analytics, feedback and profile lookups contain untrusted output and inputs", function () {
	const post = {
		id: 123,
		userid: 7,
		last_username: "Painter",
		story: "hidden",
		image: "a".repeat(48),
		created: "2027-01-01T12:00:00.000Z",
		nsfw: false,
		search_indexable: false
	};
	const html = SeoPages.renderPostPage(123, post, SeoPages.FALLBACK_TEMPLATE);
	assert.match(html, /<meta property="og:image" content="https:\/\/www\.anondraw\.com\/images\/promotional\/og-card\.png">/);
	const scripts = Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g));
	const schema = JSON.parse(scripts[scripts.length - 1][1]);
	assert.equal(schema.image, undefined);

	assert.equal(Analytics.canonicalEventName("share:room"), "share:room");
	assert.equal(Analytics.canonicalEventName("attacker:arbitrary"), "other");
	const analyticsRows = Analytics.aggregateEvents([{ type: "event", name: "attacker:arbitrary" }], new Date("2027-01-01T00:00:00Z"));
	assert.equal(analyticsRows.length, 1);
	assert.equal(analyticsRows[0].dimension, "other");

	const issueBody = Feedback.buildIssueBody({
		id: 1,
		userid: 2,
		username: "Alice",
		title: "Hi",
		body: "@everyone [click](https://evil.example) ```code```",
		category: "general"
	});
	assert.match(issueBody, /\n````\n@everyone/);
	assert.match(issueBody, /\n````$/);

	const mcp = read("src/server/playerServer/scripts/McpServer.js");
	const discord = read("src/server/playerServer/scripts/DiscordBot.js");
	assert.doesNotMatch(mcp, /if \(!found && users\.length\) found = users\[0\]/);
	assert.doesNotMatch(discord, /var chosen = rows\[0\]/);
});

test("Brightfox UUID validation and image quota accounting use canonical plugin prefixes", async function () {
	const uuid = "11111111-1111-4111-8111-111111111111";
	assert.equal(writePolicy.normalizePluginUuid(uuid), uuid);
	assert.equal(writePolicy.normalizePluginUuid(uuid.toUpperCase()), uuid);
	assert.equal(writePolicy.normalizePluginUuid(uuid.replace(/-/g, "_")), null);
	assert.equal(writePolicy.normalizePluginUuid("not-a-uuid"), null);
	const versionRoute = read("src/server/brightfoxServer/libs/Brightfox-server/routes/versions/new.js");
	const updateRoute = read("src/server/brightfoxServer/libs/Brightfox-server/routes/plugins/update.js");
	assert.match(versionRoute, /matches\(writePolicy\.CANONICAL_UUID_PATTERN\)/);
	assert.match(versionRoute, /normalizePluginUuid\(req\.params\.pluginuuid\)/);
	assert.match(versionRoute, /pluginUuid \+ 'v'/);
	assert.match(updateRoute, /matches\(writePolicy\.CANONICAL_UUID_PATTERN\)/);
	assert.match(updateRoute, /normalizePluginUuid\(req\.params\.uuid\)/);
	assert.match(updateRoute, /pluginImages\.saveImage\(pluginUuid/);

	const oldImageDir = pluginImages.IMAGE_DIR;
	const tempImageDir = fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-brightfox-images-"));
	pluginImages.IMAGE_DIR = tempImageDir;
	try {
		fs.writeFileSync(path.join(tempImageDir, uuid + "-orphan.png"), Buffer.alloc(10));
		const quotaDb = {
			query: function (sql, args, callback) {
				assert.match(sql, /SELECT CAST\(BIN_TO_UUID\(uuid\) AS CHAR\) AS uuid/);
				callback(null, [{ uuid: uuid }]);
			}
		};
		const quotaError = await new Promise(function (resolve) {
			writePolicy.checkImageQuota(quotaDb, "22222222-2222-4222-8222-222222222222",
				writePolicy.LIMITS.maxImageBytesPerUser - 5, function (err) { resolve(err); });
		});
		assert.equal(quotaError && quotaError.isQuota, true);
	} finally {
		pluginImages.IMAGE_DIR = oldImageDir;
		fs.rmSync(tempImageDir, { recursive: true, force: true });
	}
});

test("overview map clears stale fallback after permanent tile retry exhaustion", function () {
	const overviewMap = read("src/client/src/scripts/OverviewMap.js");
	assert.match(overviewMap, /failedPermanent/);
	assert.match(overviewMap, /tile\.attempt >= 120/);
	assert.match(overviewMap, /if \(tile\.attempt >= 120\) \{/);
});
