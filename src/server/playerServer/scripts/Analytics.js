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
	aggregateEvents: aggregateEvents
};
