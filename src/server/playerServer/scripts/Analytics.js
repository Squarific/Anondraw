"use strict";

var MAX_EVENTS_PER_BATCH = 50;
var MAX_EVENT_LENGTH = 80;
var MAX_DAYS = 365;
var ALLOWED_EVENT_NAMES = Object.create(null);
[
	"other",
	"githubmain:open",
	"githubcollab:open",
	"share:home",
	"share:room",
	"share:profile",
	"share:post",
	"share:contest",
	"share:link",
	"share:copy",
	"conversion:register",
	"conversion:join",
	"conversion:buy",
	"conversion:first_drawing"
].forEach(function (name) { ALLOWED_EVENT_NAMES[name] = true; });

var STATIC_PATHS = {
	"/": true,
	"/collab": true,
	"/gallery": true,
	"/feed": true,
	"/faq": true,
	"/contest": true,
	"/vote": true,
	"/search": true,
	"/profile": true,
	"/new": true,
	"/allentries": true,
	"/post": true,
	"/login": true,
	"/register": true,
	"/forgot": true,
	"/reset": true,
	"/logout": true,
	"/settings": true,
	"/messages": true,
	"/draw-online": true,
	"/draw-with-friends": true,
	"/drawing-game": true,
	"/guides": true,
	"/guides/how-to-draw-with-friends-online": true,
	"/guides/how-to-play-drawing-game-online": true,
	"/guides/online-whiteboard-for-teams": true,
	"/guides/drawing-games-for-virtual-team-building": true,
	"/guides/how-to-draw-on-a-tablet": true,
	"/guides/how-to-create-a-private-drawing-room": true,
	"/guides/how-to-animate-and-export-drawings": true,
	"/about": true,
	"/privacy": true,
	"/terms": true,
	"/rules": true,
	"/404": true
};

var REFERRER_BUCKETS = [
	{ test: /^google\./, bucket: "search:google" },
	{ test: /^bing\.com$/, bucket: "search:bing" },
	{ test: /^duckduckgo\.com$/, bucket: "search:duckduckgo" },
	{ test: /^search\.brave\.com$/, bucket: "search:brave" },
	{ test: /^(?:search\.)?yahoo\.com$/, bucket: "search:yahoo" },
	{ test: /^ecosia\.org$/, bucket: "search:ecosia" },
	{ test: /(^|\.)yandex\./, bucket: "search:yandex" },
	{ test: /(^|\.)reddit\.com$|^redd\.it$/, bucket: "social:reddit" },
	{ test: /^(?:discord\.com|discord\.gg)$/, bucket: "social:discord" },
	{ test: /^(?:twitter\.com|x\.com|t\.co)$/, bucket: "social:x" },
	{ test: /(^|\.)facebook\.com$/, bucket: "social:facebook" },
	{ test: /(^|\.)instagram\.com$/, bucket: "social:instagram" },
	{ test: /(^|\.)tiktok\.com$/, bucket: "social:tiktok" },
	{ test: /(^|\.)youtube\.com$|^youtu\.be$/, bucket: "social:youtube" },
	{ test: /(^|\.)linkedin\.com$/, bucket: "social:linkedin" },
	{ test: /^news\.ycombinator\.com$/, bucket: "referral:hn" },
	{ test: /(^|\.)github\.com$/, bucket: "referral:github" },
	{ test: /(^|\.)producthunt\.com$/, bucket: "referral:producthunt" },
	{ test: /(^|\.)indiehackers\.com$/, bucket: "referral:indiehackers" }
];

function normalizePath(value) {
	if (typeof value !== "string") return "";
	var path = value.trim();
	if (!path) return "";
	path = path.replace(/^[a-z][a-z0-9+.-]*:\/\/[^\/]*/i, "");
	path = path.split("#")[0].split("?")[0];
	path = path.replace(/\/+/g, "/");
	if (path.charAt(0) !== "/") path = "/" + path;
	if (path.length > 1) path = path.replace(/\/+$/, "");
	if (STATIC_PATHS[path]) return path;
	if (/^\/post\/\d+$/.test(path)) return "/post/:id";
	if (/^\/profile\/\d+$/.test(path)) return "/profile/:id";
	if (/^\/allentries\/\d+\/\d+$/.test(path)) return "/allentries/:month/:year";
	if (/^\/invite\/[a-z0-9_]+$/i.test(path)) return "/invite/:room";
	if (/^\/messages\/[^\/]+\/[^\/]+$/.test(path)) return "/messages/:id/:name";
	return "other";
}

function classifyReferrer(value) {
	if (typeof value !== "string") return "";
	var host = value.trim().toLowerCase();
	if (!host) return "";
	host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split("/")[0].split(":")[0];
	if (!host || host.length > 120 || !/^[a-z0-9.-]+$/.test(host)) return "";
	if (host === "anondraw.com" || host === "www.anondraw.com" || /(^|\.)anondraw\.com$/.test(host)) return "";
	var bare = host.replace(/^www\./, "");
	for (var k = 0; k < REFERRER_BUCKETS.length; k++) {
		if (REFERRER_BUCKETS[k].test.test(bare)) return REFERRER_BUCKETS[k].bucket;
	}
	return "referral:other";
}

function normalizeEvent(value) {
	if (typeof value !== "string") return "";
	var name = value.trim().toLowerCase().replace(/[^a-z0-9_:-]+/g, "_").replace(/^_+|_+$/g, "");
	if (!name) return "";
	if (name.length > MAX_EVENT_LENGTH) name = name.slice(0, MAX_EVENT_LENGTH);
	return name;
}

function canonicalEventName(value) {
	var name = normalizeEvent(value);
	if (!name) return "";
	return ALLOWED_EVENT_NAMES[name] ? name : "other";
}

function getUtcDay(now) {
	var date = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();
	return date.toISOString().slice(0, 10);
}

function normalizeDays(days, fallback) {
	var value = parseInt(days, 10);
	if (!isFinite(value) || value < 1) value = fallback || 30;
	if (value > MAX_DAYS) value = MAX_DAYS;
	return value;
}

function getSinceDay(days, now) {
	var date = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();
	var since = new Date(date.getTime() - (normalizeDays(days, 30) - 1) * 24 * 60 * 60 * 1000);
	return getUtcDay(since);
}

function aggregateEvents(events, now) {
	if (!Array.isArray(events)) return [];
	var day = getUtcDay(now);
	var counts = {};
	function add(metric, dimension) {
		var key = metric + "\n" + dimension;
		counts[key] = (counts[key] || 0) + 1;
	}

	var limit = Math.min(events.length, MAX_EVENTS_PER_BATCH);
	for (var k = 0; k < limit; k++) {
		var event = events[k];
		if (!event || typeof event !== "object") continue;
		if (event.type === "pageview") {
			var path = normalizePath(event.path);
			if (!path) continue;
			add("pageview", path);
			var source = classifyReferrer(event.referrerHost);
			if (source) add("traffic_source", source);
		} else if (event.type === "event") {
			var name = canonicalEventName(event.name);
			if (!name) continue;
			add("event", name);
		}
	}

	var rows = [];
	for (var key in counts) {
		if (!Object.prototype.hasOwnProperty.call(counts, key)) continue;
		var parts = key.split("\n");
		rows.push({
			day: day,
			metric: parts[0],
			dimension: parts[1],
			count: counts[key]
		});
	}
	return rows;
}

function formatDay(value) {
	if (value instanceof Date && !isNaN(value.getTime())) return value.toISOString().slice(0, 10);
	if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
	return "";
}

function buildDailySeries(dailyRows, days, now) {
	days = normalizeDays(days, 30);
	var date = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();
	var series = [];
	var index = Object.create(null);
	for (var k = days - 1; k >= 0; k--) {
		var day = new Date(date.getTime() - k * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
		var entry = { day: day, pageviews: 0, events: 0, conversions: 0 };
		series.push(entry);
		index[day] = entry;
	}
	if (!Array.isArray(dailyRows)) return series;
	for (var r = 0; r < dailyRows.length; r++) {
		var row = dailyRows[r];
		if (!row || typeof row !== "object") continue;
		var target = index[formatDay(row.day !== undefined ? row.day : row.stat_date)];
		if (!target) continue;
		var count = Math.max(0, Number(row.count) || 0);
		if (row.metric === "pageview") {
			target.pageviews += count;
		} else if (row.metric === "event") {
			target.events += count;
			if (typeof row.dimension === "string" && row.dimension.indexOf("conversion:") === 0) {
				target.conversions += count;
			}
		}
	}
	return series;
}

function cleanConnectionsText(value, maxLength) {
	if (typeof value !== "string") return "";
	return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, maxLength || 80);
}

function cleanConnectionsIp(value) {
	if (typeof value !== "string") return "";
	return cleanConnectionsText(value, 64).replace(/[^0-9a-fA-F:.\-]/g, "").slice(0, 64);
}

function mergeAccounts(target, accounts, limit) {
	if (!Array.isArray(accounts)) return target;
	limit = limit || 20;
	var seen = Object.create(null);
	for (var k = 0; k < target.length; k++) {
		seen[String(target[k].id)] = true;
	}
	for (var a = 0; a < accounts.length && target.length < limit; a++) {
		var account = accounts[a];
		if (!account || typeof account !== "object") continue;
		var id = account.id === undefined || account.id === null ? "" : String(account.id).slice(0, 64);
		if (!id) continue;
		var name = cleanConnectionsText(account.name, 64);
		if (seen[id]) {
			var existing = target.find(function (item) { return String(item.id) === id; });
			if (existing && !existing.name && name) existing.name = name;
			continue;
		}
		seen[id] = true;
		target.push({ id: id, name: name });
	}
	return target;
}

function mergeRooms(target, rooms, limit) {
	if (!Array.isArray(rooms)) return target;
	limit = limit || 20;
	var byRoom = Object.create(null);
	for (var k = 0; k < target.length; k++) byRoom[target[k].room] = target[k];
	for (var r = 0; r < rooms.length && target.length < limit; r++) {
		var room = rooms[r];
		if (!room || typeof room !== "object") continue;
		var name = cleanConnectionsText(room.room, 128);
		if (!name) continue;
		var connections = Math.max(0, Number(room.connections) || 0);
		if (byRoom[name]) {
			byRoom[name].connections += connections;
			continue;
		}
		var entry = { room: name, connections: connections };
		byRoom[name] = entry;
		target.push(entry);
	}
	return target;
}

function mergeConnectionSnapshots(snapshots) {
	var result = {
		activeSockets: 0,
		activeRooms: 0,
		uniqueIps: 0,
		uniqueAccounts: 0,
		guestSockets: 0,
		authenticatedSockets: 0,
		ips: [],
		rooms: []
	};
	if (!Array.isArray(snapshots)) return result;
	var ipMap = Object.create(null);
	var roomMap = Object.create(null);
	var accounts = [];
	var accountIds = Object.create(null);
	var activeRoomNames = Object.create(null);
	var sawRoomList = false;
	var fallbackActiveRooms = 0;

	for (var s = 0; s < snapshots.length; s++) {
		var snapshot = snapshots[s];
		if (!snapshot || typeof snapshot !== "object") continue;
		result.activeSockets += Math.max(0, Number(snapshot.activeSockets) || 0);
		result.guestSockets += Math.max(0, Number(snapshot.guestSockets) || 0);
		result.authenticatedSockets += Math.max(0, Number(snapshot.authenticatedSockets) || 0);
		fallbackActiveRooms += Math.max(0, Number(snapshot.activeRooms) || 0);

		var snapshotAccounts = Array.isArray(snapshot.accounts) ? snapshot.accounts : [];
		for (var sa = 0; sa < snapshotAccounts.length; sa++) {
			var account = snapshotAccounts[sa];
			if (!account || typeof account !== "object") continue;
			var id = account.id === undefined || account.id === null ? "" : String(account.id).slice(0, 64);
			if (!id || accountIds[id]) continue;
			accountIds[id] = true;
			accounts.push({ id: id, name: cleanConnectionsText(account.name, 64) });
		}

		var ips = Array.isArray(snapshot.ips) ? snapshot.ips : [];
		for (var i = 0; i < ips.length; i++) {
			var item = ips[i];
			if (!item || typeof item !== "object") continue;
			var ip = cleanConnectionsIp(item.ip);
			if (!ip) continue;
			var ipEntry = ipMap[ip];
			if (!ipEntry) {
				ipEntry = ipMap[ip] = {
					ip: ip,
					connections: 0,
					authenticated: 0,
					guests: 0,
					accounts: [],
					rooms: [],
					earliestConnectedAt: 0
				};
			}
			ipEntry.connections += Math.max(0, Number(item.connections) || 0);
			ipEntry.authenticated += Math.max(0, Number(item.authenticated) || 0);
			ipEntry.guests += Math.max(0, Number(item.guests) || 0);
			mergeAccounts(ipEntry.accounts, item.accounts, 20);
			mergeRooms(ipEntry.rooms, item.rooms, 20);
			var connectedAt = Math.max(0, Number(item.earliestConnectedAt) || 0);
			if (connectedAt && (!ipEntry.earliestConnectedAt || connectedAt < ipEntry.earliestConnectedAt)) {
				ipEntry.earliestConnectedAt = connectedAt;
			}
			for (var ia = 0; ia < ipEntry.accounts.length; ia++) {
				var ipAccount = ipEntry.accounts[ia];
				if (ipAccount.id && !accountIds[ipAccount.id]) {
					accountIds[ipAccount.id] = true;
					accounts.push({ id: ipAccount.id, name: ipAccount.name || "" });
				}
			}
		}

		var snapshotRooms = Array.isArray(snapshot.rooms) ? snapshot.rooms : [];
		if (snapshotRooms.length) sawRoomList = true;
		for (var r = 0; r < snapshotRooms.length; r++) {
			var room = snapshotRooms[r];
			if (!room || typeof room !== "object") continue;
			var roomName = cleanConnectionsText(room.room, 128);
			if (!roomName) continue;
			activeRoomNames[roomName] = true;
			var roomEntry = roomMap[roomName];
			if (!roomEntry) {
				roomEntry = roomMap[roomName] = {
					room: roomName,
					sockets: 0,
					accounts: 0,
					guests: 0,
					uniqueIps: 0
				};
			}
			roomEntry.sockets += Math.max(0, Number(room.sockets) || 0);
			roomEntry.accounts += Math.max(0, Number(room.accounts) || 0);
			roomEntry.guests += Math.max(0, Number(room.guests) || 0);
			roomEntry.uniqueIps += Math.max(0, Number(room.uniqueIps) || 0);
		}
	}

	result.accounts = accounts.slice(0, 100);
	result.uniqueAccounts = accounts.length;
	result.uniqueIps = Object.keys(ipMap).length;
	result.ips = Object.keys(ipMap).map(function (ip) { return ipMap[ip]; }).sort(function (a, b) {
		return b.connections - a.connections || a.ip.localeCompare(b.ip);
	}).slice(0, 200);
	result.rooms = Object.keys(roomMap).map(function (name) { return roomMap[name]; }).sort(function (a, b) {
		return b.sockets - a.sockets || a.room.localeCompare(b.room);
	}).slice(0, 100);
	result.activeRooms = sawRoomList ? Object.keys(activeRoomNames).length : fallbackActiveRooms;
	return result;
}

function buildLiveIpRows(realtimeConnections, sessionRows) {
	var map = Object.create(null);
	var accounts = [];
	var accountIds = Object.create(null);

	function ensure(ip) {
		var row = map[ip];
		if (!row) {
			row = map[ip] = {
				ip: ip,
				sockets: 0,
				authenticatedSockets: 0,
				guestSockets: 0,
				sessions: 0,
				accounts: [],
				rooms: [],
				lastSeenAt: 0
			};
		}
		return row;
	}

	function addAccount(account) {
		if (!account || typeof account !== "object") return;
		var id = account.id === undefined || account.id === null ? "" : String(account.id).slice(0, 64);
		if (!id) return;
		var name = cleanConnectionsText(account.name, 64);
		if (!accountIds[id]) {
			accountIds[id] = true;
			accounts.push({ id: id, name: name });
		} else if (name) {
			for (var a = 0; a < accounts.length; a++) {
				if (accounts[a].id === id && !accounts[a].name) {
					accounts[a].name = name;
					break;
				}
			}
		}
	}

	var realtimeIps = realtimeConnections && Array.isArray(realtimeConnections.ips) ? realtimeConnections.ips : [];
	for (var k = 0; k < realtimeIps.length; k++) {
		var entry = realtimeIps[k];
		if (!entry || typeof entry !== "object") continue;
		var ip = cleanConnectionsIp(entry.ip);
		if (!ip) continue;
		var row = ensure(ip);
		row.sockets += Math.max(0, Number(entry.connections) || 0);
		row.authenticatedSockets += Math.max(0, Number(entry.authenticated) || 0);
		row.guestSockets += Math.max(0, Number(entry.guests) || 0);
		mergeAccounts(row.accounts, entry.accounts, 20);
		mergeRooms(row.rooms, entry.rooms, 20);
		for (var a = 0; a < row.accounts.length; a++) addAccount(row.accounts[a]);
	}

	var sessions = Array.isArray(sessionRows) ? sessionRows : [];
	for (var s = 0; s < sessions.length; s++) {
		var session = sessions[s];
		if (!session || typeof session !== "object") continue;
		var sessionIp = cleanConnectionsIp(session.ip);
		if (!sessionIp) continue;
		var sessionRow = ensure(sessionIp);
		sessionRow.sessions++;
		var lastSeenAt = Math.max(0, Number(session.lastSeenAt) || 0);
		if (lastSeenAt > sessionRow.lastSeenAt) sessionRow.lastSeenAt = lastSeenAt;
		if (session.userId !== undefined && session.userId !== null) {
			var account = { id: String(session.userId).slice(0, 64), name: cleanConnectionsText(session.username, 64) };
			mergeAccounts(sessionRow.accounts, [account], 20);
			addAccount(account);
		}
	}

	var rows = Object.keys(map).map(function (ip) { return map[ip]; }).sort(function (a, b) {
		return (b.sockets + b.sessions) - (a.sockets + a.sessions) ||
			b.lastSeenAt - a.lastSeenAt ||
			a.ip.localeCompare(b.ip);
	});
	return {
		ips: rows.slice(0, 200),
		uniqueIps: rows.length,
		uniqueAccounts: accounts.length,
		accounts: accounts.slice(0, 100)
	};
}

module.exports = {
	MAX_EVENTS_PER_BATCH: MAX_EVENTS_PER_BATCH,
	MAX_EVENT_LENGTH: MAX_EVENT_LENGTH,
	MAX_DAYS: MAX_DAYS,
	normalizePath: normalizePath,
	classifyReferrer: classifyReferrer,
	normalizeEvent: normalizeEvent,
	canonicalEventName: canonicalEventName,
	ALLOWED_EVENT_NAMES: ALLOWED_EVENT_NAMES,
	getUtcDay: getUtcDay,
	normalizeDays: normalizeDays,
	getSinceDay: getSinceDay,
	aggregateEvents: aggregateEvents,
	buildDailySeries: buildDailySeries,
	mergeConnectionSnapshots: mergeConnectionSnapshots,
	buildLiveIpRows: buildLiveIpRows
};
