"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const McpServer = require(path.join(root, "src", "server", "playerServer", "scripts", "McpServer.js"));
const MODERN = McpServer.MODERN_PROTOCOL_VERSION;

function createMockHttps(handler) {
	const requests = [];
	return {
		requests: requests,
		request: function (options, callback) {
			requests.push({
				hostname: options.hostname,
				port: options.port,
				path: options.path,
				rejectUnauthorized: options.rejectUnauthorized
			});
			const req = {
				handlers: {},
				timeoutFn: null,
				timeoutMs: null,
				destroyed: false,
				on: function (event, handler) {
					this.handlers[event] = handler;
					return this;
				},
				setTimeout: function (ms, handler) {
					this.timeoutMs = ms;
					this.timeoutFn = handler;
					return this;
				},
				destroy: function () {
					this.destroyed = true;
				},
				end: function () {
					setImmediate(function () {
						const response = handler(options);
						if (!response || response.networkError) {
							if (req.handlers.error) req.handlers.error(new Error(response ? response.networkError : "No response"));
							return;
						}
						const res = {
							statusCode: response.statusCode || 200,
							handlers: {},
							on: function (event, resHandler) {
								this.handlers[event] = resHandler;
								return this;
							}
						};
						callback(res);
						const body = response.raw !== undefined ? response.raw : JSON.stringify(response.body || {});
						if (res.handlers.data) res.handlers.data(Buffer.from(body));
						if (res.handlers.end) res.handlers.end();
					});
				}
			};
			return req;
		}
	};
}

function createServer(overrides) {
	return new McpServer(Object.assign({
		siteUrl: "https://www.anondraw.com",
		https: createMockHttps(function () {
			return { body: { rooms: {}, activity: {} } };
		}),
		loadBalancerOptions: { hostname: "lb.test", port: 4444, rejectUnauthorized: false },
		playerDatabase: {},
		contestManager: null
	}, overrides || {}));
}

function callRpc(server, message, context) {
	return new Promise(function (resolve) {
		server.handleRpcMessage(message, context || {}, resolve);
	});
}

function modernMeta() {
	return {
		"io.modelcontextprotocol/protocolVersion": MODERN,
		"io.modelcontextprotocol/clientCapabilities": {},
		"io.modelcontextprotocol/clientInfo": { name: "test-client", version: "1.0.0" }
	};
}

function modernMessage(id, method, params, toolName) {
	const fullParams = Object.assign({}, params || {}, { _meta: modernMeta() });
	return { jsonrpc: "2.0", id: id, method: method, params: fullParams };
}

function modernContext(method, toolName) {
	return {
		protocolVersion: MODERN,
		methodHeader: method,
		nameHeader: toolName || null
	};
}

function callHandleRequest(server, options) {
	return new Promise(function (resolve) {
		const req = new EventEmitter();
		req.method = options.method || "POST";
		req.headers = options.headers || {};
		const res = {
			statusCode: 200,
			headers: {},
			body: "",
			setHeader: function (name, value) {
				this.headers[String(name).toLowerCase()] = value;
			},
			end: function (chunk) {
				this.body = chunk === undefined || chunk === null ? "" : String(chunk);
				resolve({ statusCode: this.statusCode, headers: this.headers, body: this.body });
			}
		};
		server.handleRequest(req, res);
		if (options.method !== "GET" && options.method !== "OPTIONS") {
			setImmediate(function () {
				if (options.body !== undefined) req.emit("data", Buffer.from(options.body));
				req.emit("end");
			});
		}
	});
}

test("legacy initialize and notifications use the stateless Streamable HTTP flow", async function () {
	const server = createServer();
	const init = await callRpc(server, {
		jsonrpc: "2.0",
		id: 1,
		method: "initialize",
		params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } }
	}, {});
	assert.equal(init.statusCode, 200);
	assert.equal(init.body.result.protocolVersion, "2025-11-25");
	assert.equal(init.body.result.serverInfo.name, "AnonDraw");
	assert.equal(init.body.result.capabilities.tools.listChanged, false);

	const notified = await callRpc(server, {
		jsonrpc: "2.0",
		method: "notifications/initialized"
	}, {});
	assert.equal(notified.statusCode, 202);
	assert.equal(notified.body, null);

	const ping = await callRpc(server, { jsonrpc: "2.0", id: 2, method: "ping" }, {});
	assert.deepEqual(ping.body.result, {});
});

test("tools/list exposes only read-only tools with valid input schemas", async function () {
	const server = createServer();
	const listed = await callRpc(server, { jsonrpc: "2.0", id: 1, method: "tools/list" }, {});
	const tools = listed.body.result.tools;
	assert.ok(Array.isArray(tools));
	assert.equal(tools.length, 9);
	const names = tools.map(function (tool) { return tool.name; });
	for (const expected of [
		"get_public_rooms",
		"get_public_gallery",
		"search_public_artwork",
		"search_players",
		"get_player_profile",
		"get_contest_info",
		"get_faq",
		"get_guides",
		"get_canvas_links"
	]) {
		assert.ok(names.includes(expected), "missing tool " + expected);
	}
	for (const tool of tools) {
		assert.equal(tool._siteUrl, undefined);
		assert.equal(tool.annotations.readOnlyHint, true);
		assert.equal(tool.annotations.destructiveHint, false);
		assert.equal(tool.annotations.idempotentHint, true);
		assert.equal(tool.inputSchema.type, "object");
		assert.equal(tool.inputSchema.properties._meta, undefined);
	}
});

test("modern discovery and header validation follow the 2026-07-28 protocol", async function () {
	const server = createServer();
	const discover = await callRpc(
		server,
		modernMessage("discover-1", "server/discover", {}),
		modernContext("server/discover")
	);
	assert.equal(discover.statusCode, 200);
	assert.equal(discover.body.result.resultType, "complete");
	assert.ok(discover.body.result.supportedVersions.includes(MODERN));
	assert.deepEqual(discover.body.result.capabilities, { tools: { listChanged: false } });
	assert.equal(discover.body.result._meta["io.modelcontextprotocol/serverInfo"].name, "AnonDraw");
	assert.equal(discover.body.result.cacheScope, "public");
	assert.ok(discover.body.result.ttlMs > 0);

	const missingMethod = await callRpc(
		server,
		modernMessage(2, "tools/list", {}),
		{ protocolVersion: MODERN }
	);
	assert.equal(missingMethod.statusCode, 400);
	assert.equal(missingMethod.body.error.code, -32020);

	const mismatch = await callRpc(
		server,
		modernMessage(3, "tools/list", {}),
		{ protocolVersion: "2025-11-25", methodHeader: "tools/list" }
	);
	assert.equal(mismatch.statusCode, 400);
	assert.equal(mismatch.body.error.code, -32020);

	const unsupported = await callRpc(server, {
		jsonrpc: "2.0",
		id: 4,
		method: "tools/list",
		params: {
			_meta: {
				"io.modelcontextprotocol/protocolVersion": "2099-01-01",
				"io.modelcontextprotocol/clientCapabilities": {}
			}
		}
	}, {});
	assert.equal(unsupported.statusCode, 400);
	assert.equal(unsupported.body.error.code, -32022);
	assert.ok(unsupported.body.error.data.supported.includes(MODERN));

	const list = await callRpc(
		server,
		modernMessage(5, "tools/list", {}),
		modernContext("tools/list")
	);
	assert.equal(list.statusCode, 200);
	assert.equal(list.body.result.resultType, "complete");
	assert.equal(list.body.result.ttlMs, 60000);
	assert.equal(list.body.result.cacheScope, "public");
	assert.equal(list.body.result._meta["io.modelcontextprotocol/serverInfo"].version, "1.0.0");
	assert.equal(list.body.result.tools.length, 9);

	const unknownMethod = await callRpc(
		server,
		modernMessage(6, "prompts/list", {}),
		modernContext("prompts/list")
	);
	assert.equal(unknownMethod.statusCode, 404);
	assert.equal(unknownMethod.body.error.code, -32601);
});

test("modern tools/call requires Mcp-Name to match and returns structured content", async function () {
	const server = createServer();
	const missingName = await callRpc(
		server,
		modernMessage(1, "tools/call", { name: "get_canvas_links", arguments: {} }, "get_canvas_links"),
		modernContext("tools/call")
	);
	assert.equal(missingName.statusCode, 400);
	assert.equal(missingName.body.error.code, -32020);

	const wrongName = await callRpc(
		server,
		modernMessage(2, "tools/call", { name: "get_canvas_links", arguments: {} }, "get_canvas_links"),
		modernContext("tools/call", "get_faq")
	);
	assert.equal(wrongName.statusCode, 400);
	assert.equal(wrongName.body.error.code, -32020);

	const called = await callRpc(
		server,
		modernMessage(3, "tools/call", { name: "get_canvas_links", arguments: {} }, "get_canvas_links"),
		modernContext("tools/call", "get_canvas_links")
	);
	assert.equal(called.statusCode, 200);
	assert.equal(called.body.result.resultType, "complete");
	assert.equal(called.body.result.isError, false);
	assert.equal(called.body.result._meta["io.modelcontextprotocol/serverInfo"].name, "AnonDraw");
	assert.ok(called.body.result.structuredContent.links.some(function (link) {
		return link.url === "https://www.anondraw.com/collab";
	}));
	assert.equal(called.body.result.content[0].type, "text");
	assert.deepEqual(JSON.parse(called.body.result.content[0].text), called.body.result.structuredContent);
});

test("get_public_rooms filters private and empty rooms, reports activity and caches requests", async function () {
	const now = 1000000;
	const https = createMockHttps(function () {
		return {
			body: {
				rooms: {
					main: 4,
					empty_room: 0,
					private_secret: 9,
					game_abc123: 2,
					member_main: 3
				},
				activity: {
					main: { drawingSince: now - 5000, lastDrawingAt: now - 1000 },
					game_abc123: { drawingSince: now - 200000, lastDrawingAt: now - 200000 },
					private_secret: { drawingSince: now - 5000, lastDrawingAt: now - 1000 }
				}
			}
		};
	});
	const server = createServer({
		https: https,
		now: function () { return now; }
	});
	const first = await callRpc(server, {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name: "get_public_rooms", arguments: { limit: 10 } }
	}, {});
	assert.equal(first.body.result.isError, false);
	const data = first.body.result.structuredContent;
	assert.equal(data.totalPublicRooms, 4);
	assert.equal(data.totalPlayersOnline, 9);
	assert.equal(data.rooms.length, 3);
	assert.equal(data.rooms[0].name, "main");
	assert.equal(data.rooms[0].kind, "canvas");
	assert.equal(data.rooms[0].drawingActive, true);
	assert.equal(data.rooms[0].url, "https://www.anondraw.com/collab#main");
	assert.ok(!data.rooms.some(function (room) { return room.name.indexOf("private_") === 0; }));
	const game = data.rooms.find(function (room) { return room.name === "game_abc123"; });
	assert.equal(game.kind, "game");
	assert.equal(game.drawingActive, false);
	assert.equal(game.url, "https://www.anondraw.com/drawing-game");

	const second = await callRpc(server, {
		jsonrpc: "2.0",
		id: 2,
		method: "tools/call",
		params: { name: "get_public_rooms", arguments: { include_empty: true } }
	}, {});
	assert.equal(second.body.result.isError, false);
	assert.equal(second.body.result.structuredContent.rooms.length, 4);
	assert.equal(https.requests.length, 1);
});

test("gallery, artwork search, player search and profile tools map public data only", async function () {
	const artworkRows = [{
		id: 77,
		userid: 12,
		last_username: "Artist",
		image: "a".repeat(48),
		story: "A public drawing",
		created: new Date("2026-12-01T10:00:00Z")
	}];
	const searchCalls = [];
	const profileCalls = [];
	const server = createServer({
		playerDatabase: {
			getLatestPublicDrawings: function (limit, callback) {
				assert.equal(limit, 3);
				callback(null, artworkRows);
			},
			searchPublicDrawings: function (query, limit, callback) {
				searchCalls.push({ query: query, limit: limit });
				callback(null, artworkRows);
			},
			searchUsersPage: function (query, limit, offset, callback) {
				callback(null, {
					users: [{ id: 12, last_username: "Artist", reputation: 42 }],
					hasMore: false
				});
			},
			searchUsers: function (query, limit, callback) {
				callback(null, [{ id: 12, last_username: "Artist", reputation: 42 }]);
			},
			getProfileData: function (userId, viewerId, callback) {
				profileCalls.push({ userId: userId, viewerId: viewerId });
				callback(null, {
					last_username: "Artist",
					bio: "Draws things",
					email: "private@example.test",
					pass: "never-return-this",
					friendCount: 5,
					reputation: 42,
					discordBadge: true,
					registered: new Date("2025-01-02T03:04:05Z"),
					profileImage: "b".repeat(48),
					headerImage: null
				});
			}
		}
	});

	const gallery = await callRpc(server, {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name: "get_public_gallery", arguments: { limit: 3 } }
	}, {});
	const galleryData = gallery.body.result.structuredContent;
	assert.equal(galleryData.returned, 1);
	assert.equal(galleryData.artwork[0].pageUrl, "https://www.anondraw.com/post/77");
	assert.equal(galleryData.artwork[0].imageUrl, "https://www.anondraw.com/userimages/" + "a".repeat(48) + ".png");

	const search = await callRpc(server, {
		jsonrpc: "2.0",
		id: 2,
		method: "tools/call",
		params: { name: "search_public_artwork", arguments: { query: "  public   drawing ", limit: 2 } }
	}, {});
	assert.equal(search.body.result.isError, false);
	assert.deepEqual(searchCalls[0], { query: "public drawing", limit: 2 });
	assert.equal(search.body.result.structuredContent.returned, 1);

	const players = await callRpc(server, {
		jsonrpc: "2.0",
		id: 3,
		method: "tools/call",
		params: { name: "search_players", arguments: { query: "Art" } }
	}, {});
	assert.equal(players.body.result.structuredContent.users[0].profileUrl, "https://www.anondraw.com/profile/12");

	const byName = await callRpc(server, {
		jsonrpc: "2.0",
		id: 4,
		method: "tools/call",
		params: { name: "get_player_profile", arguments: { username: "Artist" } }
	}, {});
	const profile = byName.body.result.structuredContent.profile;
	assert.equal(profile.id, 12);
	assert.equal(profile.username, "Artist");
	assert.equal(profile.email, undefined);
	assert.equal(profile.pass, undefined);
	assert.equal(profile.registeredAt, "2025-01-02T03:04:05.000Z");
	assert.equal(profile.profileImageUrl, "https://www.anondraw.com/userimages/" + "b".repeat(48) + ".png");
	assert.equal(profileCalls[0].viewerId, null);

	const byId = await callRpc(server, {
		jsonrpc: "2.0",
		id: 5,
		method: "tools/call",
		params: { name: "get_player_profile", arguments: { userid: 12 } }
	}, {});
	assert.equal(byId.body.result.structuredContent.profile.id, 12);
	assert.equal(profileCalls[1].userId, 12);

	const missing = await callRpc(server, {
		jsonrpc: "2.0",
		id: 6,
		method: "tools/call",
		params: { name: "get_player_profile", arguments: {} }
	}, {});
	assert.equal(missing.body.result.isError, true);
	assert.match(missing.body.result.content[0].text, /Provide a userid or username/);
});

test("contest, FAQ and guide tools return structured public content", async function () {
	const server = createServer({
		contestManager: {
			getContestOverview: function (callback) {
				callback(null, {
					contest: {
						id: 9,
						year: 2027,
						month: 1,
						theme: "New beginnings",
						phase: "entry",
						entryStart: new Date("2027-01-01T00:00:00Z"),
						entryEnd: new Date("2027-01-21T23:59:59Z"),
						votingStart: new Date("2027-01-22T00:00:00Z"),
						votingEnd: new Date("2027-01-27T23:59:59Z"),
						finalizedAt: null
					},
					winners: [{
						year: 2026,
						month: 12,
						theme: "Winter lights",
						finalizedAt: new Date("2026-12-28T00:00:00Z"),
						teams: [{
							rank: 1,
							score: 12.5,
							voteCount: 20,
							image: "c".repeat(48),
							members: [{ userId: 3, name: "Winner" }]
						}]
					}]
				});
			}
		}
	});

	const contest = await callRpc(server, {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name: "get_contest_info", arguments: {} }
	}, {});
	const contestData = contest.body.result.structuredContent;
	assert.equal(contestData.contest.theme, "New beginnings");
	assert.equal(contestData.contest.entryStart, "2027-01-01T00:00:00.000Z");
	assert.equal(contestData.recentWinners.length, 1);
	assert.equal(contestData.recentWinners[0].teams[0].members[0].name, "Winner");
	assert.equal(contestData.recentWinners[0].contestUrl, "https://www.anondraw.com/allentries/12/2026");

	const faq = await callRpc(server, {
		jsonrpc: "2.0",
		id: 2,
		method: "tools/call",
		params: { name: "get_faq", arguments: { query: "ink", limit: 5 } }
	}, {});
	const faqData = faq.body.result.structuredContent;
	assert.equal(faq.body.result.isError, false);
	assert.ok(faqData.returned > 0);
	assert.ok(faqData.entries.length <= 5);
	for (const entry of faqData.entries) {
		assert.match((entry.question + " " + entry.answer).toLowerCase(), /ink/);
		assert.equal(entry.url, "https://www.anondraw.com/faq");
		assert.ok(!/<[a-z][^>]*>/i.test(entry.answer));
	}

	const guides = await callRpc(server, {
		jsonrpc: "2.0",
		id: 3,
		method: "tools/call",
		params: { name: "get_guides", arguments: { query: "whiteboard" } }
	}, {});
	const guidesData = guides.body.result.structuredContent;
	assert.equal(guides.body.result.isError, false);
	assert.ok(guidesData.guides.some(function (guide) {
		return guide.url === "https://www.anondraw.com/guides/online-whiteboard-for-teams";
	}));
	const guide = guidesData.guides[0];
	assert.ok(guide.sections.length > 0);
	assert.ok(guide.sections[0].paragraphs.length > 0);
});

test("argument validation and unknown tools return JSON-RPC errors", async function () {
	const server = createServer();
	const unknown = await callRpc(server, {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name: "delete_room", arguments: {} }
	}, {});
	assert.equal(unknown.statusCode, 200);
	assert.equal(unknown.body.error.code, -32602);

	const extraProperty = await callRpc(server, {
		jsonrpc: "2.0",
		id: 2,
		method: "tools/call",
		params: { name: "get_canvas_links", arguments: { extra: true } }
	}, {});
	assert.equal(extraProperty.body.error.code, -32602);
	assert.match(extraProperty.body.error.message, /not allowed/);

	const badUser = await callRpc(server, {
		jsonrpc: "2.0",
		id: 3,
		method: "tools/call",
		params: { name: "get_player_profile", arguments: { userid: "12" } }
	}, {});
	assert.equal(badUser.body.error.code, -32602);

	const missingQuery = await callRpc(server, {
		jsonrpc: "2.0",
		id: 4,
		method: "tools/call",
		params: { name: "search_public_artwork", arguments: {} }
	}, {});
	assert.equal(missingQuery.body.error.code, -32602);
	assert.match(missingQuery.body.error.message, /query is required/);
});

test("HTTP handler implements CORS preflight, origin checks, parsing and status codes", async function () {
	const server = createServer();
	const options = await callHandleRequest(server, {
		method: "OPTIONS",
		headers: { origin: "https://claude.ai" }
	});
	assert.equal(options.statusCode, 204);
	assert.equal(options.headers["access-control-allow-origin"], "https://claude.ai");
	assert.match(options.headers["access-control-allow-methods"], /POST/);
	assert.match(options.headers["access-control-allow-headers"], /MCP-Protocol-Version/);

	const get = await callHandleRequest(server, { method: "GET", headers: {} });
	assert.equal(get.statusCode, 405);
	assert.equal(get.headers.allow, "POST, OPTIONS");

	const badOrigin = await callHandleRequest(server, {
		method: "POST",
		headers: { origin: "null" },
		body: "{}"
	});
	assert.equal(badOrigin.statusCode, 403);

	const parseError = await callHandleRequest(server, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: "{broken"
	});
	assert.equal(parseError.statusCode, 400);
	assert.equal(JSON.parse(parseError.body).error.code, -32700);

	const post = await callHandleRequest(server, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"mcp-protocol-version": MODERN,
			"mcp-method": "tools/list",
			"mcp-name": "get_canvas_links"
		},
		body: JSON.stringify(modernMessage(1, "tools/list", {}))
	});
	assert.equal(post.statusCode, 200);
	assert.equal(post.headers["content-type"], "application/json; charset=utf-8");
	assert.equal(post.headers["cache-control"], "no-store");
	const parsed = JSON.parse(post.body);
	assert.equal(parsed.result.resultType, "complete");

	const notification = await callHandleRequest(server, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })
	});
	assert.equal(notification.statusCode, 202);
	assert.equal(notification.body, "");
});

test("player server wiring, Dockerfile asset copy and test documentation cover MCP", function () {
	const playerSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(playerSource, /McpServer = require\("\.\/scripts\/McpServer\.js"\)/);
	assert.match(playerSource, /new McpServer\(/);
	assert.match(playerSource, /pathname == "\/mcp"/);
	assert.match(playerSource, /mcpLimiter = new RateLimiter/);
	assert.match(playerSource, /mcpGlobalLimiter = new RateLimiter/);
	assert.match(playerSource, /getMcpClientIp/);
	assert.match(playerSource, /x-real-ip/);

	const dockerfile = fs.readFileSync(path.join(root, "src", "server", "playerServer", "Dockerfile"), "utf8");
	assert.match(dockerfile, /COPY \.\/src\/client\/src\/scripts\/SeoContent\.js \.\/client\/src\/scripts\/SeoContent\.js/);

	const testReadme = fs.readFileSync(path.join(root, "tests", "README.md"), "utf8");
	assert.match(testReadme, /mcp-server\.test\.js/);
});
