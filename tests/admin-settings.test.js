"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const runtimeSettings = require("../src/common/runtimeSettings.js");
const RuntimeSettingsClient = require("../src/common/runtimeSettingsClient.js");
const AdminSettings = require("../src/server/playerServer/scripts/AdminSettings.js");

function createFakeDatabase(initial) {
	const settings = new Map();
	const audit = [];
	const users = (initial && initial.users ? initial.users : []).map(function (user) {
		return Object.assign({ role: "user", capacityBypass: 0, premium: false }, user);
	});
	let auditId = 1;

	function cloneRows(rows) {
		return rows.map(function (row) { return Object.assign({}, row); });
	}

	function findUser(id) {
		return users.find(function (user) { return Number(user.id) === Number(id); });
	}

	function query(sql, values, callback) {
		if (typeof values === "function") {
			callback = values;
			values = [];
		}
		values = values || [];
		const text = String(sql).replace(/\s+/g, " ").trim();
		let rows = [];
		if (/^SELECT setting_key, setting_value FROM admin_settings FOR UPDATE$/i.test(text) ||
			/^SELECT setting_key, setting_value FROM admin_settings$/i.test(text)) {
			rows = Array.from(settings.entries()).map(function (entry) {
				return { setting_key: entry[0], setting_value: entry[1].value };
			});
		} else if (/^SELECT s\.setting_key, s\.setting_value, s\.updated_at, s\.updated_by/i.test(text)) {
			rows = Array.from(settings.entries()).map(function (entry) {
				const actor = findUser(entry[1].updatedBy);
				return {
					setting_key: entry[0],
					setting_value: entry[1].value,
					updated_at: entry[1].updatedAt,
					updated_by: entry[1].updatedBy,
					updated_by_name: actor ? actor.last_username : null
				};
			});
		} else if (/^INSERT INTO admin_settings/i.test(text)) {
			settings.set(values[0], {
				value: String(values[1]),
				updatedAt: new Date(),
				updatedBy: values[2]
			});
			rows = { affectedRows: 1 };
		} else if (/^INSERT INTO admin_audit_log/i.test(text)) {
			audit.push({
				id: auditId++,
				actor_id: values[0],
				action: values[1],
				target_type: values[2],
				target_id: values[3],
				old_value: values[4],
				new_value: values[5],
				reason: values[6],
				created_at: new Date()
			});
			rows = { insertId: auditId - 1 };
		} else if (/^SELECT a\.id, a\.actor_id/i.test(text)) {
			const limit = Number(values[0]) || 30;
			rows = audit.slice().reverse().slice(0, limit).map(function (entry) {
				const actor = findUser(entry.actor_id);
				return Object.assign({}, entry, { actor_name: actor ? actor.last_username : null });
			});
		} else if (/^SELECT u\.id, u\.last_username, u\.role, u\.capacityBypass/i.test(text)) {
			let matched;
			if (/WHERE u\.id = \?/i.test(text)) matched = users.filter(function (user) { return Number(user.id) === Number(values[0]); }).slice(0, 1);
			else matched = users.filter(function (user) { return user.last_username === values[0]; }).slice(0, 5);
			rows = matched.map(function (user) {
				return {
					id: user.id,
					last_username: user.last_username,
					role: user.role,
					capacityBypass: user.capacityBypass,
					premium: user.premium ? 1 : 0
				};
			});
		} else if (/^SELECT id, last_username, role, capacityBypass FROM users WHERE id = \? FOR UPDATE$/i.test(text)) {
			const user = findUser(values[0]);
			rows = user ? [{ id: user.id, last_username: user.last_username, role: user.role, capacityBypass: user.capacityBypass }] : [];
		} else if (/^SELECT 1 FROM premium WHERE userid = \? LIMIT 1$/i.test(text)) {
			const user = findUser(values[0]);
			rows = user && user.premium ? [{ 1: 1 }] : [];
		} else if (/^UPDATE users SET capacityBypass = \? WHERE id = \?$/i.test(text)) {
			const user = findUser(values[1]);
			if (user) user.capacityBypass = values[0];
			rows = { affectedRows: user ? 1 : 0 };
		} else {
			callback(new Error("Unexpected SQL: " + text));
			return;
		}
		callback(null, rows);
	}

	const connection = {
		query: query,
		beginTransaction: function (callback) { callback(null); },
		commit: function (callback) { callback(null); },
		rollback: function (callback) { callback(null); },
		release: function () {}
	};

	return {
		settings: settings,
		audit: audit,
		users: users,
		query: query,
		getConnection: function (callback) { callback(null, connection); }
	};
}

function callAdminSettings(target, method, args) {
	return new Promise(function (resolve, reject) {
		target[method].apply(target, args.concat(function (err, result) {
			if (err) reject(new Error(err));
			else resolve(result);
		}));
	});
}

test("runtime settings defaults, normalization and validation enforce safe ranges", function () {
	const defaults = runtimeSettings.normalize({});
	assert.equal(defaults["room.softCap"], 25);
	assert.equal(defaults["room.hardCap"], 40);
	assert.equal(defaults["room.overloadLimit"], 15);
	assert.equal(defaults["overload.lagThresholdMs"], 150);
	assert.equal(defaults["overload.memoryLimitMb"], 1024);
	assert.equal(defaults["overload.cooldownMs"], 30000);
	assert.equal(defaults["retry.serverBusyMs"], 5000);
	assert.equal(defaults["retry.roomUnavailableMs"], 2000);
	assert.equal(defaults["retry.entitlementUnavailableMs"], 2000);

	const normalized = runtimeSettings.normalize({
		"room.softCap": "30",
		"room.hardCap": 10,
		"overload.lagThresholdMs": "bad",
		"overload.memoryLimitMb": 999999,
		"unknown.key": 1
	});
	assert.equal(normalized["room.softCap"], 10, "soft cap clamps to hard cap");
	assert.equal(normalized["room.hardCap"], 10);
	assert.equal(normalized["overload.lagThresholdMs"], 150);
	assert.equal(normalized["overload.memoryLimitMb"], 1024);
	assert.equal(normalized["room.overloadLimit"], 10, "overload limit clamps to hard cap");

	assert.equal(runtimeSettings.validateValue("room.hardCap", 60).ok, true);
	assert.equal(runtimeSettings.validateValue("room.hardCap", 501).ok, false);
	assert.equal(runtimeSettings.validateValue("room.hardCap", 40.5).ok, false);
	assert.equal(runtimeSettings.validateValue("unknown.key", 1).ok, false);
	assert.equal(runtimeSettings.validatePatch({ "room.hardCap": 50, "room.softCap": 60 }, defaults).ok, false);
	assert.equal(runtimeSettings.validatePatch({ "overload.memoryLimitMb": 256 }, defaults).ok, true);
	assert.equal(runtimeSettings.validatePatch({}, defaults).ok, false);

	const runtime = runtimeSettings.toRuntime(defaults);
	assert.equal(runtime.roomSoftCap, 25);
	assert.equal(runtime.roomHardCap, 40);
	assert.equal(runtime.overloadRoomLimit, 15);
	assert.equal(runtime.serverBusyRetryAfterMs, 5000);
	assert.equal(runtime.roomUnavailableRetryAfterMs, 2000);
	assert.equal(runtime.entitlementUnavailableRetryAfterMs, 2000);
});

test("AdminSettings returns defaults, saves validated settings and records audit entries", async function () {
	const database = createFakeDatabase({ users: [{ id: 1, last_username: "Admin" }] });
	const adminSettings = new AdminSettings({ database: database });
	const initial = await callAdminSettings(adminSettings, "getAdminState", []);
	assert.equal(initial.settings.length, runtimeSettings.DEFINITIONS.length);
	assert.equal(initial.effective["room.softCap"], 25);
	const softCap = initial.settings.find(function (item) { return item.key === "room.softCap"; });
	assert.equal(softCap.source, "default");
	assert.equal(softCap.updatedBy, null);

	const updated = await callAdminSettings(adminSettings, "updateSettings", [
		{ "room.softCap": 30, "room.hardCap": 50 },
		{ id: 1 },
		"Capacity test"
	]);
	assert.equal(updated.changed.length, 2);
	assert.equal(updated.effective["room.softCap"], 30);
	assert.equal(updated.effective["room.hardCap"], 50);
	const state = await callAdminSettings(adminSettings, "getAdminState", []);
	const savedSoft = state.settings.find(function (item) { return item.key === "room.softCap"; });
	assert.equal(savedSoft.value, 30);
	assert.equal(savedSoft.source, "database");
	assert.equal(savedSoft.updatedBy, 1);
	assert.equal(savedSoft.updatedByName, "Admin");
	const audit = await callAdminSettings(adminSettings, "getAuditLog", [30]);
	assert.equal(audit.length, 2);
	assert.equal(audit[0].actorName, "Admin");
	assert.equal(audit[0].action, "setting.update");
	assert.ok(audit.some(function (entry) { return entry.targetId === "room.softCap" && entry.oldValue === "25" && entry.newValue === "30" && entry.reason === "Capacity test"; }));

	const unchanged = await callAdminSettings(adminSettings, "updateSettings", [
		{ "room.softCap": 30 },
		{ id: 1 },
		"No-op check"
	]);
	assert.equal(unchanged.changed.length, 0);
	assert.equal(database.audit.length, 2, "unchanged values should not add audit rows");

	await assert.rejects(
		callAdminSettings(adminSettings, "updateSettings", [{ "room.softCap": 80 }, { id: 1 }, "Invalid relation"]),
		/soft cap/i
	);
	await assert.rejects(
		callAdminSettings(adminSettings, "updateSettings", [{ "room.softCap": 30 }, { id: 1 }, ""]),
		/reason is required/i
	);
	await assert.rejects(
		callAdminSettings(adminSettings, "updateSettings", [{ "unknown.key": 1 }, { id: 1 }, "Bad key"]),
		/Unknown setting/i
	);
	assert.equal(database.audit.length, 2);
});

test("AdminSettings looks up accounts and grants/revokes capacity bypass with audit", async function () {
	const database = createFakeDatabase({
		users: [
			{ id: 1, last_username: "Admin" },
			{ id: 5, last_username: "Alice", premium: true },
			{ id: 6, last_username: "Bob", role: "admin" }
		]
	});
	const adminSettings = new AdminSettings({ database: database });
	const byId = await callAdminSettings(adminSettings, "lookupAccount", ["5"]);
	assert.equal(byId.length, 1);
	assert.equal(byId[0].username, "Alice");
	assert.equal(byId[0].premium, true);
	assert.equal(byId[0].capacityBypass, false);
	const byName = await callAdminSettings(adminSettings, "lookupAccount", ["Bob"]);
	assert.equal(byName.length, 1);
	assert.equal(byName[0].id, 6);
	assert.equal(byName[0].role, "admin");

	const granted = await callAdminSettings(adminSettings, "setCapacityBypass", [5, true, { id: 1 }, "Support access"]);
	assert.equal(granted.changed, true);
	assert.equal(granted.account.capacityBypass, true);
	assert.equal(database.users.find(function (user) { return user.id === 5; }).capacityBypass, 1);
	const audit = await callAdminSettings(adminSettings, "getAuditLog", [10]);
	assert.equal(audit.length, 1);
	assert.equal(audit[0].action, "capacity_bypass.grant");
	assert.equal(audit[0].targetType, "user");
	assert.equal(audit[0].targetId, "5");
	assert.equal(audit[0].oldValue, "0");
	assert.equal(audit[0].newValue, "1");
	assert.equal(audit[0].reason, "Support access");

	const repeated = await callAdminSettings(adminSettings, "setCapacityBypass", [5, true, { id: 1 }, "Again"]);
	assert.equal(repeated.changed, false);
	assert.equal(database.audit.length, 1, "no duplicate audit when state is unchanged");

	const revoked = await callAdminSettings(adminSettings, "setCapacityBypass", [5, false, { id: 1 }, "Done"]);
	assert.equal(revoked.changed, true);
	assert.equal(revoked.account.capacityBypass, false);
	assert.equal(database.audit.length, 2);
	assert.equal(database.audit[1].action, "capacity_bypass.revoke");

	await assert.rejects(
		callAdminSettings(adminSettings, "setCapacityBypass", [5, true, { id: 1 }, ""]),
		/reason is required/i
	);
	await assert.rejects(
		callAdminSettings(adminSettings, "setCapacityBypass", [999, true, { id: 1 }, "Missing"]),
		/Account not found/i
	);
	await assert.rejects(
		callAdminSettings(adminSettings, "setCapacityBypass", [0, true, { id: 1 }, "Bad id"]),
		/Invalid account id/i
	);
});

function createMockSettingsHttps(responses) {
	const requests = [];
	return {
		requests: requests,
		request: function (options, callback) {
			requests.push({ hostname: options.hostname, port: options.port, path: options.path });
			const entry = responses.shift();
			const req = {
				handlers: {},
				on: function (event, handler) {
					this.handlers[event] = handler;
					return this;
				},
				setTimeout: function () { return this; },
				destroy: function () {},
				end: function () {
					setImmediate(function () {
						if (!entry || entry.networkError) {
							if (req.handlers.error) req.handlers.error(new Error(entry ? entry.networkError : "no mock response"));
							return;
						}
						const res = {
							statusCode: entry.statusCode || 200,
							handlers: {},
							on: function (event, handler) {
								this.handlers[event] = handler;
								return this;
							}
						};
						callback(res);
						const body = entry.raw !== undefined ? entry.raw : JSON.stringify(entry.body || {});
						if (res.handlers.data) res.handlers.data(Buffer.from(body));
						if (res.handlers.end) res.handlers.end();
					});
				}
			};
			return req;
		}
	};
}

function refreshClient(client) {
	return new Promise(function (resolve) {
		client.refresh(function (err) { resolve(err); });
	});
}

test("RuntimeSettingsClient loads settings, keeps last known values on failure and exposes metrics", async function () {
	const https = createMockSettingsHttps([
		{
			body: {
				error: null,
				settings: {
					"room.softCap": 30,
					"room.hardCap": 60,
					"overload.lagThresholdMs": "invalid",
					"overload.memoryLimitMb": 2048,
					"secret.extra": 1
				}
			}
		},
		{ networkError: "connect ECONNREFUSED" }
	]);
	const client = new RuntimeSettingsClient({
		host: "player.internal",
		port: 4552,
		key: "kick ban secret",
		rejectUnauthorized: false,
		https: https,
		now: function () { return 5000; },
		refreshIntervalMs: 15000,
		retryIntervalMs: 3000
	});
	assert.equal(client.get().roomSoftCap, 25, "defaults are available before the first load");
	assert.equal((await refreshClient(client)), null);
	assert.equal(https.requests[0].path, "/getsettings?key=kick%20ban%20secret");
	assert.equal(https.requests[0].rejectUnauthorized, undefined);
	assert.equal(client.get().roomSoftCap, 30);
	assert.equal(client.get().roomHardCap, 60);
	assert.equal(client.get().overloadLagThresholdMs, 150, "invalid remote value falls back to default");
	assert.equal(client.get().overloadMemoryLimitMb, 2048);
	assert.equal(client.get().secretExtra, undefined);
	let metrics = client.getMetrics();
	assert.equal(metrics.loaded, true);
	assert.equal(metrics.successCount, 1);
	assert.equal(metrics.failureCount, 0);
	assert.equal(metrics.lastSuccessAt, 5000);
	assert.equal(metrics.settings.roomHardCap, 60);

	const failure = await refreshClient(client);
	assert.ok(failure instanceof Error);
	assert.match(failure.message, /ECONNREFUSED/);
	assert.equal(client.get().roomHardCap, 60, "last known settings remain active after a failed refresh");
	metrics = client.getMetrics();
	assert.equal(metrics.loaded, true);
	assert.equal(metrics.successCount, 1);
	assert.equal(metrics.failureCount, 1);
	assert.match(metrics.lastError, /ECONNREFUSED/);
	client.stop();
});

test("runtime settings schema, migration, routes, services, client and docs are wired up", function () {
	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_admin_settings_audit.sql"), "utf8");
	assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS admin_settings"));
	assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS admin_audit_log"));
	assert.ok(migration.includes("action VARCHAR(64) NOT NULL"));
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.ok(schema.includes("CREATE TABLE IF NOT EXISTS admin_settings"));
	assert.ok(schema.includes("CREATE TABLE IF NOT EXISTS admin_audit_log"));
	const seed = fs.readFileSync(path.join(root, "data", "start", "schema_migrations.sql"), "utf8");
	assert.ok(seed.includes("'20270101_admin_settings_audit.sql'"));

	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.ok(playerserver.includes('parsedUrl.pathname == "/getsettings"'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/adminsettings"'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/adminaccount"'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/admincapacitybypass"'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/adminaudit"'));
	assert.ok(playerserver.includes("safeEqual(parsedUrl.query.key, kickbancode)"));

	const switchSource = fs.readFileSync(path.join(root, "src", "server", "loadBalancer", "switch.js"), "utf8");
	assert.ok(switchSource.includes("RuntimeSettingsClient"));
	assert.ok(switchSource.includes("roomSoftCap"));
	assert.ok(switchSource.includes("entitlementUnavailableRetryAfterMs"));
	const realtimeSource = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	assert.ok(realtimeSource.includes("getRuntimeSettings"));
	assert.ok(realtimeSource.includes("overloadLagThresholdMs"));
	assert.ok(realtimeSource.includes("roomUnavailableRetryAfterMs"));
	const realtimeBoot = fs.readFileSync(path.join(root, "src", "server", "realTime", "anondraw.js"), "utf8");
	assert.ok(realtimeBoot.includes("runtimeSettingsClient.start()"));
	assert.ok(realtimeBoot.includes("protocol.runtimeSettingsClient = runtimeSettingsClient"));

	const account = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Account.js"), "utf8");
	assert.ok(account.includes("Account.prototype.getAdminSettings ="));
	assert.ok(account.includes("Account.prototype.updateAdminSettings ="));
	assert.ok(account.includes("Account.prototype.lookupAdminAccount ="));
	assert.ok(account.includes("Account.prototype.adminSetCapacityBypass ="));
	const drawTogether = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "DrawTogether.js"), "utf8");
	assert.ok(drawTogether.includes("openAdminSettingsWindow"));
	assert.ok(drawTogether.includes('"Admin settings"'));
	assert.ok(drawTogether.includes("admin-bypass-action"));

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("GET /getsettings"));
	assert.ok(protocols.includes("GET /adminsettings"));
	assert.ok(protocols.includes("POST /admincapacitybypass"));
	assert.ok(protocols.includes("admin_audit_log"));
});
