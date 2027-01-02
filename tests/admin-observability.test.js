"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const AdminObservability = require(path.join(root, "src", "server", "playerServer", "scripts", "AdminObservability.js"));

function createMockHttps(responses) {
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
					const key = options.hostname + ":" + options.port + options.path;
					const response = responses[key];
					setImmediate(function () {
						if (!response) {
							if (req.handlers.error) req.handlers.error(new Error("Unexpected request " + key));
							return;
						}
						if (response.networkError) {
							if (req.handlers.error) req.handlers.error(new Error(response.networkError));
							return;
						}
						if (response.timeout) {
							if (req.timeoutFn) req.timeoutFn();
							return;
						}
						const res = {
							statusCode: response.statusCode || 200,
							handlers: {},
							on: function (event, handler) {
								this.handlers[event] = handler;
								return this;
							}
						};
						callback(res);
						const body = response.raw !== undefined
							? response.raw
							: JSON.stringify(response.body !== undefined ? response.body : {});
						if (res.handlers.data) res.handlers.data(Buffer.from(body));
						if (res.handlers.end) res.handlers.end();
					});
				}
			};
			return req;
		}
	};
}

function createConfig() {
	return {
		insecure: false,
		service: {
			loadbalancer: {
				host: "lb.internal",
				port: 3552,
				password: { status: "lb-status-secret", join: "lb-join-secret" }
			},
			image: {
				host: "image.internal",
				port: 5552,
				password: { draw: "image-draw-secret" }
			},
			realtime: {
				imgur: { password: "imgur-secret" }
			}
		}
	};
}

function requestSnapshot(observability) {
	return new Promise(function (resolve, reject) {
		observability.getSnapshot(function (err, snapshot) {
			if (err) reject(err);
			else resolve(snapshot);
		});
	});
}

test("admin observability aggregates sanitized service status and redacts secrets", async function () {
	const config = createConfig();
	const https = createMockHttps({
		"lb.internal:3552/status?pass=lb-status-secret": {
			body: {
				servers: [{
					id: "server-id-secret",
					url: "rt.internal:2556",
					rooms: { main: 3, game_abc: 2, "bad room": 99, "__proto__": 5 },
					activity: { main: { drawingSince: 1, lastDrawingAt: 2 } },
					load: 63,
					overloaded: false,
					lastUpdate: 9000,
					secret: "lb-server-secret"
				}],
				metrics: {
					at: 9900,
					placement: {
						requests: 10,
						belowSoftAllowed: 7,
						entitlementChecks: 3,
						premiumAllowed: 1,
						capacityBypassAllowed: 1,
						roomFullRejected: 1,
						entitlementUnavailable: 0,
						secretPlacement: 123
					},
					entitlements: {
						requests: 3,
						guestRequests: 0,
						cacheHits: 1,
						cacheMisses: 2,
						coalesced: 0,
						upstreamRequests: 2,
						upstreamSuccesses: 2,
						upstreamErrors: 0,
						invalidSessions: 0,
						queueFullErrors: 0,
						cacheEntries: 2,
						pendingEntries: 0,
						maxEntries: 1000,
						ttlMs: 5000,
						invalidTtlMs: 1000,
						timeoutMs: 2000,
						secretCache: "no"
					},
					handoff: {
						rebalanceChecks: 4,
						rebalancesTriggered: 1,
						activeRoomsSkipped: 2,
						emptyRoomsRetargeted: 1,
						activeRoomKeeps: 1,
						closeRoomActiveSkips: 2,
						closeRoomRequests: 1,
						closeRoomSuccesses: 1,
						closeRoomErrors: 0,
						secretHandoff: true
					},
					recentEvents: [
						{ at: 9500, type: "rebalance", message: "Moved empty room test to rt.internal:2556", secret: "nope" },
						{ at: 9600, type: "closeroom-error", message: "Close room failed" }
					]
				},
				statusPassword: "lb-status-secret",
				secret: "top"
			}
		},
		"rt.internal:2556/status?pass=lb-status-secret": {
			body: {
				metrics: {
					at: 9990,
					uptimeMs: 100000,
					minClientVersion: 15,
					activeSockets: 5,
					activeRooms: 2,
					connectionsTotal: 10,
					disconnectionsTotal: 5,
					outdatedClients: { current: 1, reports: 2 },
					pathPointsAccepted: 50,
					ppb: {
						flushes: 3,
						pointsBatched: 25,
						lastBatchPoints: 5,
						maxBatchPoints: 9,
						lastBatchEntries: 2,
						maxBatchEntries: 4,
						pendingRooms: 1,
						pendingPoints: 2
					},
					roomCleanup: { unloaded: 3, errors: 1 },
					roomProtection: { loads: 2, successes: 1, failures: 1, retries: 1, pendingRetries: 0, secret: "x" },
					entitlements: {
						checks: 5,
						successes: 4,
						failures: 1,
						invalidSessions: 1,
						stale: 0,
						waits: 2,
						capacityBypassGrants: 1,
						capacityBypassJoinAllows: 1,
						capacityBypassCurrent: 1
					},
					overload: {
						active: true,
						reason: "event_loop_lag",
						until: 12000,
						activations: 2,
						rejectedJoins: 3,
						roomLimit: 15,
						normalRoomLimit: 40,
						lagThresholdMs: 150,
						memoryLimitMB: 1024,
						cooldownMs: 30000,
						secretOverload: "x"
					},
					eventLoopLagMs: { last: 200, avg: 180.5, max: 400 },
					memoryMB: { rss: 120.5, heapUsed: 40.2, heapTotal: 60, external: 5, arrayBuffers: 1 },
					secretMetrics: "nope"
				},
				statusPass: "lb-status-secret"
			}
		},
		"image.internal:5552/status?drawcode=image-draw-secret": {
			body: {
				chunkCache: {
					bytes: 2048,
					entries: 4,
					maxBytes: 65536,
					maxEntryBytes: 8192,
					hits: 10,
					misses: 2,
					evictions: 1,
					invalidations: 3,
					secret: "x"
				},
				uptimeMs: 5555,
				secret: "no"
			}
		}
	});
	const observability = new AdminObservability({
		config: config,
		https: https,
		now: function () { return 10000; },
		getSessions: function () {
			return [
				{ id: 1, uKey: "session-secret-1", email: "a@example.com" },
				{ id: 1, uKey: "session-secret-2", email: "a@example.com" },
				{ id: 2, uKey: "session-secret-3", email: "b@example.com" }
			];
		},
		process: {
			uptime: function () { return 123.4; },
			memoryUsage: function () {
				return {
					rss: 104857600,
					heapUsed: 20971520,
					heapTotal: 31457280,
					external: 1048576,
					arrayBuffers: 524288
				};
			}
		}
	});

	const snapshot = await requestSnapshot(observability);
	assert.equal(https.requests.length, 3);
	assert.equal(snapshot.overall, "ok");
	assert.deepEqual(Array.from(snapshot.degradedServices), []);

	const lb = snapshot.services.loadBalancer;
	assert.equal(lb.ok, true);
	assert.equal(lb.data.servers.length, 1);
	const server = lb.data.servers[0];
	assert.equal(server.url, "rt.internal:2556");
	assert.deepEqual(JSON.parse(JSON.stringify(server.rooms)), { main: 3, game_abc: 2 });
	assert.equal(server.players, 5);
	assert.equal(server.roomCount, 2);
	assert.equal(server.load, 63);
	assert.equal(server.overloaded, false);
	assert.equal(server.lastHeartbeatAgeMs, 1000);
	assert.equal(server.stale, false);
	assert.equal(lb.data.staleRegistrations, 0);
	assert.equal(lb.data.metrics.placement.requests, 10);
	assert.equal(lb.data.metrics.placement.capacityBypassAllowed, 1);
	assert.equal(lb.data.metrics.entitlements.cacheEntries, 2);
	assert.equal(lb.data.metrics.handoff.rebalanceChecks, 4);
	assert.equal(lb.data.metrics.handoff.closeRoomErrors, 0);
	assert.equal(lb.data.recentEvents.length, 2);
	assert.deepEqual(Object.keys(lb.data.recentEvents[0]).sort(), ["at", "message", "type"]);

	const rt = snapshot.services.realtime;
	assert.equal(rt.ok, true);
	assert.equal(rt.healthyServers, 1);
	assert.equal(rt.servers.length, 1);
	const rtMetrics = rt.servers[0].metrics;
	assert.equal(rtMetrics.activeSockets, 5);
	assert.equal(rtMetrics.activeRooms, 2);
	assert.equal(rtMetrics.overload.active, true);
	assert.equal(rtMetrics.overload.reason, "event_loop_lag");
	assert.equal(rtMetrics.overload.roomLimit, 15);
	assert.equal(rtMetrics.eventLoopLagMs.max, 400);
	assert.equal(rtMetrics.memoryMB.rss, 120.5);
	assert.equal(rtMetrics.entitlements.capacityBypassGrants, 1);
	assert.equal(rtMetrics.roomCleanup.errors, 1);
	assert.equal(rtMetrics.roomProtection.loads, 2);
	assert.equal(rtMetrics.roomProtection.failures, 1);
	assert.equal(rtMetrics.roomProtection.retries, 1);

	const image = snapshot.services.imageServer;
	assert.equal(image.ok, true);
	assert.equal(image.data.uptimeMs, 5555);
	assert.equal(image.data.chunkCache.entries, 4);
	assert.equal(image.data.chunkCache.hits, 10);
	assert.equal(image.data.chunkCache.invalidations, 3);

	const player = snapshot.services.playerServer;
	assert.equal(player.ok, true);
	assert.equal(player.onlineSessions, 3);
	assert.equal(player.onlineAccounts, 2);
	assert.equal(player.memoryMB.rss, 100);
	assert.equal(player.memoryMB.heapUsed, 20);

	const serialized = JSON.stringify(snapshot);
	for (const forbidden of [
		"lb-status-secret",
		"lb-join-secret",
		"image-draw-secret",
		"session-secret",
		"a@example.com",
		"b@example.com",
		"server-id-secret",
		"secretPlacement",
		"secretCache",
		"secretHandoff",
		"secretMetrics",
		"secretOverload"
	]) {
		assert.equal(serialized.includes(forbidden), false, "snapshot must not contain " + forbidden);
	}
	assert.equal(snapshot.services.loadBalancer.data.servers[0].id, undefined);
});

test("admin observability reports degraded services without leaking request secrets", async function () {
	const config = createConfig();
	const https = createMockHttps({
		"lb.internal:3552/status?pass=lb-status-secret": {
			statusCode: 503,
			body: { error: "lb-status-secret" }
		},
		"image.internal:5552/status?drawcode=image-draw-secret": {
			raw: "not-json"
		}
	});
	const observability = new AdminObservability({
		config: config,
		https: https,
		now: function () { return 5000; },
		getSessions: function () { return []; },
		process: { uptime: function () { return 0; }, memoryUsage: function () { return {}; } }
	});
	const snapshot = await requestSnapshot(observability);
	assert.equal(snapshot.overall, "degraded");
	assert.deepEqual(Array.from(snapshot.degradedServices).sort(), ["imageServer", "loadBalancer", "realtime"]);
	assert.equal(snapshot.services.loadBalancer.ok, false);
	assert.equal(snapshot.services.loadBalancer.error, "HTTP 503");
	assert.equal(snapshot.services.imageServer.ok, false);
	assert.equal(snapshot.services.imageServer.error, "Invalid JSON response");
	assert.equal(snapshot.services.realtime.ok, false);
	assert.equal(snapshot.services.realtime.servers.length, 0);
	const serialized = JSON.stringify(snapshot);
	assert.equal(serialized.includes("lb-status-secret"), false);
	assert.equal(serialized.includes("image-draw-secret"), false);
});

test("admin observability reports partial realtime failures and invalid server URLs", async function () {
	const config = createConfig();
	const https = createMockHttps({
		"lb.internal:3552/status?pass=lb-status-secret": {
			body: {
				servers: [
					{ url: "rt1.internal:2556", rooms: { main: 1 }, load: 51, overloaded: false, lastUpdate: 199500 },
					{ url: "rt2.internal:2556", rooms: {}, load: 0, overloaded: true, lastUpdate: 50000 },
					{ url: "invalid url", rooms: {}, load: 0, overloaded: false, lastUpdate: 199000 }
				],
				metrics: { at: 200000, placement: {}, entitlements: {}, handoff: {} }
			}
		},
		"rt1.internal:2556/status?pass=lb-status-secret": {
			body: { metrics: { activeSockets: 1, activeRooms: 1 } }
		},
		"rt2.internal:2556/status?pass=lb-status-secret": {
			timeout: true
		},
		"image.internal:5552/status?drawcode=image-draw-secret": {
			body: { chunkCache: {}, uptimeMs: 1 }
		}
	});
	const observability = new AdminObservability({
		config: config,
		https: https,
		now: function () { return 200000; },
		timeoutMs: 250,
		getSessions: function () { return []; },
		process: { uptime: function () { return 0; }, memoryUsage: function () { return {}; } }
	});
	const snapshot = await requestSnapshot(observability);
	assert.equal(snapshot.overall, "degraded");
	assert.deepEqual(Array.from(snapshot.degradedServices), ["realtime"]);
	const lb = snapshot.services.loadBalancer;
	assert.equal(lb.data.staleRegistrations, 1);
	assert.equal(lb.data.servers[1].stale, true);
	assert.equal(lb.data.servers[1].overloaded, true);
	const realtime = snapshot.services.realtime;
	assert.equal(realtime.ok, false);
	assert.equal(realtime.healthyServers, 1);
	assert.equal(realtime.servers.length, 3);
	assert.equal(realtime.servers[0].ok, true);
	assert.equal(realtime.servers[1].ok, false);
	assert.equal(realtime.servers[1].error, "Request timed out");
	assert.equal(realtime.servers[2].ok, false);
	assert.equal(realtime.servers[2].error, "Invalid realtime server URL.");
});

test("admin observability sanitizes active connection details and strips extras", function () {
	const metrics = AdminObservability.sanitizeRealtimeMetrics({
		metrics: {
			activeSockets: 2,
			activeRooms: 1,
			activeConnections: {
				activeSockets: 2,
				activeRooms: 1,
				uniqueIps: 1,
				uniqueAccounts: 1,
				guestSockets: 1,
				authenticatedSockets: 1,
				secret: "nope",
				accounts: [{ id: 7, name: "alice", email: "a@example.com" }],
				ips: [{
					ip: "1.2.3.4",
					connections: 2,
					authenticated: 1,
					guests: 1,
					accounts: [{ id: 7, name: "alice", uKey: "secret-uKey" }],
					rooms: [{ room: "main", connections: 2 }],
					earliestConnectedAt: 1234,
					secretIpField: "no"
				}],
				rooms: [{ room: "main", sockets: 2, accounts: 1, guests: 1, uniqueIps: 1, secretRoom: "x" }]
			}
		}
	});
	const connections = metrics.activeConnections;
	assert.equal(connections.activeSockets, 2);
	assert.equal(connections.uniqueIps, 1);
	assert.equal(connections.accounts.length, 1);
	assert.deepEqual(JSON.parse(JSON.stringify(connections.accounts[0])), { id: "7", name: "alice" });
	assert.equal(connections.ips.length, 1);
	assert.equal(connections.ips[0].ip, "1.2.3.4");
	assert.equal(connections.ips[0].connections, 2);
	assert.equal(connections.ips[0].earliestConnectedAt, 1234);
	assert.equal(connections.ips[0].accounts.length, 1);
	assert.deepEqual(JSON.parse(JSON.stringify(connections.ips[0].rooms[0])), { room: "main", connections: 2 });
	assert.equal(connections.rooms[0].room, "main");
	const serialized = JSON.stringify(connections);
	assert.equal(serialized.includes("a@example.com"), false);
	assert.equal(serialized.includes("secret-uKey"), false);
	assert.equal(serialized.includes("secretIpField"), false);
	assert.equal(serialized.includes("secretRoom"), false);
});

test("admin observability route, client API, dashboard and docs are wired up", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.ok(playerserver.includes('var AdminObservability = require("./scripts/AdminObservability.js")'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/adminobservability"'));
	assert.match(playerserver, /parsedUrl\.pathname == "\/adminobservability"[\s\S]{0,180}requireAdminUser\(parsedUrl\.query\.uKey/);
	assert.ok(playerserver.includes("adminObservability.getSnapshot"));

	const account = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Account.js"), "utf8");
	assert.ok(account.includes("Account.prototype.getAdminObservability ="));
	assert.ok(account.includes('"/adminobservability"'));

	const drawTogether = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.ok(drawTogether.includes("openObservabilityWindow"));
	assert.ok(drawTogether.includes('"Server status"'));
	assert.ok(drawTogether.includes('"observability-window"'));
	assert.ok(drawTogether.includes("getAdminObservability"));

	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "seo.css"), "utf8");
	assert.ok(css.includes(".observability-content"));
	assert.ok(css.includes(".observability-badge.degraded"));

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("GET /adminobservability?uKey=..."));
	assert.ok(protocols.includes("Server status"));
	const switchApi = fs.readFileSync(path.join(root, "src", "server", "loadBalancer", "SwitchApi.md"), "utf8");
	assert.ok(switchApi.includes("recentEvents"));
	assert.ok(switchApi.includes("/adminobservability"));
});
