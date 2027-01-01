"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");
var DiscordAdminNotifier = require("./DiscordAdminNotifier.js");
var DiscordWebhook = require("./DiscordWebhook.js");
var InternalTls = require("../../../common/InternalTls.js");

var DEFAULT_STATE_FILE = path.join(os.homedir(), ".anondraw-discord-health.json");

var DEFAULT_CHECKS = [
	{ name: "Public website", url: "https://www.anondraw.com/", rejectUnauthorized: true },
	{ name: "Player server", url: "https://127.0.0.1:4552/getfeedback?limit=1", rejectUnauthorized: true, servername: "direct.anondraw.com" },
	{ name: "Load balancer", url: "https://127.0.0.1:3552/getrooms", rejectUnauthorized: true, servername: "direct.anondraw.com" }
];

async function readStateFile(stateFile) {
	try {
		var raw = await fs.promises.readFile(stateFile, "utf8");
		var parsed = JSON.parse(raw);
		return parsed && typeof parsed === "object" ? parsed : null;
	} catch (e) {
		if (e && e.code !== "ENOENT") return null;
		return null;
	}
}

async function writeStateFile(stateFile, state) {
	await fs.promises.mkdir(path.dirname(stateFile), { recursive: true });
	var tmpFile = stateFile + ".tmp-" + process.pid;
	await fs.promises.writeFile(tmpFile, JSON.stringify(state, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
	await fs.promises.rename(tmpFile, stateFile);
	try {
		await fs.promises.chmod(stateFile, 0o600);
	} catch (e) {}
}

async function runHealthCheck(options) {
	options = options || {};
	var checks = Array.isArray(options.checks) ? options.checks : DEFAULT_CHECKS;
	var request = options.request || DiscordWebhook.requestJson;
	var logger = options.logger || console;
	var now = options.now || function () { return Date.now(); };
	var notifier = options.notifier || null;
	var timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 10000;
	var stateFile = options.stateFile || process.env.ANONDRAW_DISCORD_HEALTH_STATE_FILE || DEFAULT_STATE_FILE;
	var loadState = options.loadState || function () { return readStateFile(stateFile); };
	var saveState = options.saveState || function (state) { return writeStateFile(stateFile, state); };

	var failed = [];
	for (var k = 0; k < checks.length; k++) {
		var check = checks[k] || {};
		if (!check.url) continue;
		try {
			var requestOptions = {
				method: "GET",
				timeoutMs: timeoutMs,
				maxBytes: 4096,
				rejectUnauthorized: check.rejectUnauthorized !== false
			};
			if (check.servername) requestOptions.servername = check.servername;
			if (check.servername && options.ca) requestOptions.ca = options.ca;
			await request(check.url, requestOptions);
		} catch (e) {
			failed.push({
				name: check.name || check.url,
				url: check.url,
				error: e && e.message ? e.message : String(e)
			});
		}
	}

	var previousState = null;
	try {
		previousState = await loadState();
	} catch (e) {
		logger.log("[DISCORD HEALTH] Could not load state:", e && e.message ? e.message : e);
		previousState = null;
	}
	var wasDown = !!(previousState && previousState.status === "down");
	var checkedAt = now();

	if (failed.length) {
		var alerted = false;
		if (!wasDown) {
			if (notifier) {
				try {
					var downResult = await notifier.notifyHealth({ status: "down", failed: failed, checkedAt: checkedAt });
					alerted = !!(downResult && downResult.sent > 0);
				} catch (e) {
					logger.log("[DISCORD HEALTH] Could not send down alert:", e && e.message ? e.message : e);
				}
				if (!alerted) {
					return { status: "down", alerted: false, failed: failed };
				}
			} else {
				logger.log("[DISCORD HEALTH] Checks failed but Discord admin notifier is not configured.");
			}
		}
		await saveState({
			status: "down",
			failed: failed.map(function (entry) { return { name: entry.name, url: entry.url, error: entry.error }; }),
			since: wasDown && previousState.since ? previousState.since : checkedAt,
			checkedAt: checkedAt
		});
		return { status: "down", alerted: alerted, failed: failed };
	}

	if (wasDown) {
		var recoveryAlerted = true;
		if (notifier) {
			try {
				var recoveredResult = await notifier.notifyHealth({
					status: "recovered",
					failed: previousState.failed || [],
					checkedAt: checkedAt
				});
				recoveryAlerted = !!(recoveredResult && recoveredResult.sent > 0);
			} catch (e) {
				logger.log("[DISCORD HEALTH] Could not send recovery alert:", e && e.message ? e.message : e);
				recoveryAlerted = false;
			}
			if (!recoveryAlerted) return { status: "healthy", alerted: false, failed: [] };
		}
		await saveState({ status: "healthy", checkedAt: checkedAt });
		return { status: "healthy", alerted: true, recovered: true, failed: [] };
	}

	await saveState({ status: "healthy", checkedAt: checkedAt });
	return { status: "healthy", alerted: false, failed: [] };
}

function normalizeConfiguredChecks(value) {
	if (!Array.isArray(value) || !value.length) return null;
	var checks = [];
	for (var k = 0; k < value.length; k++) {
		var entry = value[k];
		if (!entry || typeof entry.url !== "string" || !/^https?:\/\//i.test(entry.url)) continue;
		var check = {
			name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim().slice(0, 80) : entry.url,
			url: entry.url,
			rejectUnauthorized: entry.rejectUnauthorized !== false
		};
		if (typeof entry.servername === "string" && entry.servername.trim()) {
			check.servername = entry.servername.trim().slice(0, 255);
		}
		checks.push(check);
	}
	return checks.length ? checks : null;
}

async function main() {
	var config = require("../../../common/config.js");
	var discord = config.discord || {};
	var admin = discord.admin || {};
	var healthConfig = admin.healthCheck || {};
	var token = process.env.ANONDRAW_DISCORD_ADMIN_BOT_TOKEN || admin.botToken || "";
	var userIds = process.env.ANONDRAW_DISCORD_ADMIN_USER_IDS || admin.userIds || [];
	var notifier = null;
	if (token && DiscordAdminNotifier.normalizeUserIds(userIds).length) {
		notifier = new DiscordAdminNotifier({
			token: token,
			userIds: userIds,
			siteUrl: admin.siteUrl || "https://www.anondraw.com/",
			events: admin.events,
			minIntervalMs: admin.minIntervalMs,
			duplicateWindowMs: admin.duplicateWindowMs
		});
	}
	var checks = normalizeConfiguredChecks(healthConfig.checks) || DEFAULT_CHECKS;
	var stateFile = process.env.ANONDRAW_DISCORD_HEALTH_STATE_FILE || healthConfig.stateFile || DEFAULT_STATE_FILE;
	var result = await runHealthCheck({
		notifier: notifier,
		checks: checks,
		ca: InternalTls.trustedCaBundle(config),
		stateFile: stateFile,
		timeoutMs: healthConfig.timeoutMs
	});
	console.log(JSON.stringify({
		status: result.status,
		alerted: result.alerted,
		recovered: !!result.recovered,
		failed: (result.failed || []).map(function (entry) { return entry.name; })
	}));
	process.exitCode = result.status === "healthy" ? 0 : 1;
}

module.exports = {
	DEFAULT_CHECKS: DEFAULT_CHECKS,
	DEFAULT_STATE_FILE: DEFAULT_STATE_FILE,
	readStateFile: readStateFile,
	writeStateFile: writeStateFile,
	runHealthCheck: runHealthCheck,
	normalizeConfiguredChecks: normalizeConfiguredChecks
};

if (require.main === module) {
	main().catch(function (err) {
		console.error("Discord health check failed:", err && err.message ? err.message : err);
		process.exitCode = 1;
	});
}
