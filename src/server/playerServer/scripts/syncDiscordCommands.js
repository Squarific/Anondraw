"use strict";

var DiscordBot = require("./DiscordBot.js");
var DiscordWebhook = require("./DiscordWebhook.js");

var DEFAULT_API_BASE = "https://discord.com/api/v10";

function parseArgs(argv) {
	argv = Array.isArray(argv) ? argv : [];
	var options = { guildIds: [], help: false };
	for (var k = 0; k < argv.length; k++) {
		var arg = String(argv[k]);
		if (arg === "--help" || arg === "-h") {
			options.help = true;
		} else if (arg === "--guild" || arg === "--guild-id") {
			if (k + 1 >= argv.length) throw new Error(arg + " requires a guild id");
			var guildId = String(argv[++k]).trim();
			if (!/^\d{1,25}$/.test(guildId)) throw new Error("Invalid guild id: " + guildId);
			if (options.guildIds.indexOf(guildId) === -1) options.guildIds.push(guildId);
		} else if (arg.indexOf("--guild=") === 0) {
			var values = arg.slice("--guild=".length).split(",");
			for (var v = 0; v < values.length; v++) {
				var value = values[v].trim();
				if (!/^\d{1,25}$/.test(value)) throw new Error("Invalid guild id: " + value);
				if (options.guildIds.indexOf(value) === -1) options.guildIds.push(value);
			}
		} else {
			throw new Error("Unknown argument: " + arg);
		}
	}
	return options;
}

function buildSyncUrls(applicationId, options) {
	options = options || {};
	var apiBase = String(options.apiBase || DEFAULT_API_BASE).replace(/\/+$/, "");
	var appId = String(applicationId || "").trim();
	if (!appId || !/^\d{1,25}$/.test(appId)) throw new Error("Invalid Discord application id");
	var urls = [apiBase + "/applications/" + encodeURIComponent(appId) + "/commands"];
	var guildIds = Array.isArray(options.guildIds) ? options.guildIds : [];
	for (var k = 0; k < guildIds.length; k++) {
		var guildId = String(guildIds[k]).trim();
		if (!/^\d{1,25}$/.test(guildId)) throw new Error("Invalid guild id: " + guildId);
		urls.push(apiBase + "/applications/" + encodeURIComponent(appId) + "/guilds/" + encodeURIComponent(guildId) + "/commands");
	}
	return urls;
}

async function syncCommands(options) {
	options = options || {};
	var token = typeof options.token === "string" ? options.token.trim() : "";
	if (!token) throw new Error("Discord bot token is required");
	var applicationId = options.applicationId;
	var urls = buildSyncUrls(applicationId, options);
	var definitions = options.definitions || DiscordBot.buildCommandDefinitions();
	var request = options.request || DiscordWebhook.requestJson;
	var results = [];
	for (var k = 0; k < urls.length; k++) {
		var response = await request(urls[k], {
			method: "PUT",
			headers: { Authorization: "Bot " + token },
			body: definitions
		});
		results.push({
			url: urls[k],
			statusCode: response && response.statusCode ? response.statusCode : 200,
			count: response && Array.isArray(response.data) ? response.data.length : 0
		});
	}
	return results;
}

function printUsage(log) {
	log = log || console.log;
	log("Usage: node -r ./.pnp.cjs ./scripts/syncDiscordCommands.js [--guild <guildId>]...");
	log("");
	log("Updates the global Discord application commands and optional guild-specific commands");
	log("with DiscordBot.buildCommandDefinitions(). Uses discord.admin.botToken or");
	log("ANONDRAW_DISCORD_ADMIN_BOT_TOKEN and discord.oauth.clientId from production config.");
}

async function main(argv) {
	var options = parseArgs(argv);
	if (options.help) {
		printUsage();
		return;
	}
	var config = require("../../../common/config.js");
	var discord = config.discord || {};
	var admin = discord.admin || {};
	var oauth = discord.oauth || {};
	var token = process.env.ANONDRAW_DISCORD_ADMIN_BOT_TOKEN || admin.botToken || "";
	var envGuildIds = String(process.env.ANONDRAW_DISCORD_GUILD_IDS || "").split(/[\s,]+/).filter(Boolean);
	var guildIds = options.guildIds.concat(envGuildIds.filter(function (id) {
		return options.guildIds.indexOf(id) === -1;
	}));
	var results = await syncCommands({
		token: token,
		applicationId: oauth.clientId,
		guildIds: guildIds
	});
	for (var k = 0; k < results.length; k++) {
		console.log("Synced " + results[k].count + " command(s) -> " + results[k].url + " (HTTP " + results[k].statusCode + ")");
	}
}

module.exports = {
	DEFAULT_API_BASE: DEFAULT_API_BASE,
	parseArgs: parseArgs,
	buildSyncUrls: buildSyncUrls,
	syncCommands: syncCommands,
	printUsage: printUsage
};

if (require.main === module) {
	main(process.argv.slice(2)).catch(function (err) {
		console.error("Discord command sync failed:", err && err.message ? err.message : err);
		process.exitCode = 1;
	});
}
