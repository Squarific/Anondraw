"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const SeoPages = require(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"));
const SocialCard = require(path.join(root, "src", "server", "imageServer", "scripts", "SocialCard.js"));

const template = [
	"<!DOCTYPE html><html lang=\"en\"><head>",
	"<title>Old title</title>",
	"<meta name=\"description\" content=\"old description\">",
	"<meta name=\"robots\" content=\"index, follow\">",
	"<link rel=\"canonical\" href=\"https://www.anondraw.com/\" />",
	"<meta property=\"og:type\" content=\"website\">",
	"<meta property=\"og:title\" content=\"old\">",
	"<meta property=\"og:description\" content=\"old\">",
	"<meta property=\"og:url\" content=\"https://www.anondraw.com/\" />",
	"<meta property=\"og:image\" content=\"https://www.anondraw.com/logo.png\">",
	"<meta property=\"og:image:width\" content=\"1200\">",
	"<meta property=\"og:image:height\" content=\"630\">",
	"<meta property=\"og:image:alt\" content=\"old\">",
	"<meta name=\"twitter:card\" content=\"summary_large_image\">",
	"<meta name=\"twitter:title\" content=\"old\">",
	"<meta name=\"twitter:description\" content=\"old\">",
	"<meta name=\"twitter:image\" content=\"old\">",
	"<meta name=\"twitter:image:alt\" content=\"old\">",
	"</head><body><div id=\"fullscreen\"><!--seo-prerender-start-->old home<!--seo-prerender-end--></div>",
	"<script src=\"anondraw.min.js\"></script></body></html>"
].join("\n");

function createFakeCanvas(calls) {
	return {
		createCanvas: function (width, height) {
			calls.created.push([width, height]);
			var ctx = {
				font: "",
				fillStyle: "",
				strokeStyle: "",
				lineWidth: 1,
				textAlign: "",
				textBaseline: "",
				createLinearGradient: function () { return { addColorStop: function () {} }; },
				fillRect: function () {},
				beginPath: function () {},
				arc: function () {},
				fill: function () {},
				save: function () {},
				restore: function () {},
				clip: function () {},
				drawImage: function () {},
				stroke: function () {},
				moveTo: function () {},
				lineTo: function () {},
				measureText: function (text) { return { width: String(text).length * 12 }; },
				fillText: function (text) { calls.texts.push(text); }
			};
			return {
				getContext: function () { return ctx; },
				toBuffer: function () { return Buffer.from("fake-png"); }
			};
		}
	};
}

test("room social cards use the room invite eyebrow and kind-aware cache key", function () {
	const defaultParams = SocialCard.normalizeParams({});
	assert.equal(defaultParams.kind, "profile");
	const roomParams = SocialCard.normalizeParams({ kind: "room", title: "Draw with me", subtitle: "Join the room" });
	assert.equal(roomParams.kind, "room");
	assert.equal(SocialCard.normalizeParams({ kind: "invite" }).kind, "room");
	assert.equal(SocialCard.normalizeParams({ kind: "unknown" }).kind, "profile");
	assert.notEqual(
		SocialCard.cacheKey(SocialCard.normalizeParams({ kind: "room", title: "Draw" })),
		SocialCard.cacheKey(SocialCard.normalizeParams({ kind: "profile", title: "Draw" }))
	);

	SocialCard.clearCache();
	const calls = { created: [], texts: [] };
	const first = SocialCard.getCardBuffer({ kind: "room", title: "Draw with me", subtitle: "Join the room" }, createFakeCanvas(calls), 1000);
	assert.equal(first.toString(), "fake-png");
	assert.ok(calls.texts.includes("ANONDRAW ROOM INVITE"));
	assert.ok(!calls.texts.includes("ANONDRAW ARTIST PROFILE"));
	assert.deepEqual(calls.created[0], [1200, 630]);
});

test("private room invite page renders a noindex share page with join link and dynamic card", function () {
	const room = "private_abc123";
	const meta = SeoPages.getRoomInviteMeta(room);
	assert.equal(meta.title, "You're invited to a private drawing room | AnonDraw");
	assert.equal(meta.heading, "You're invited to draw");
	assert.equal(meta.actionLabel, "Join the private drawing room");
	const cardUrl = SeoPages.buildRoomSocialCardUrl(room);
	assert.match(cardUrl, /^https:\/\/www\.anondraw\.com\/social-card\?kind=room&title=Draw%20with%20me%20on%20AnonDraw&subtitle=/);

	const html = SeoPages.renderRoomInvitePage(room, template);
	assert.match(html, /<title>You&#39;re invited to a private drawing room \| AnonDraw<\/title>/);
	assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
	assert.doesNotMatch(html, /rel="canonical"/);
	assert.match(html, /<meta property="og:type" content="website">/);
	assert.ok(html.includes('<meta property="og:url" content="https://www.anondraw.com/invite/private_abc123" />'));
	assert.ok(html.includes('<meta property="og:image" content="' + SeoPages.escapeHtml(cardUrl) + '">'));
	assert.match(html, /<meta property="og:image:width" content="1200">/);
	assert.match(html, /<meta property="og:image:height" content="630">/);
	assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
	assert.ok(html.includes('<meta name="twitter:image" content="' + SeoPages.escapeHtml(cardUrl) + '">'));
	assert.doesNotMatch(html, /old home/);
	assert.match(html, /<div class="seo-page room-invite-seo-page">/);
	assert.match(html, /<h1>You&#39;re invited to draw<\/h1>/);
	assert.match(html, /href="\/collab#private_abc123" data-navigo>Join the private drawing room<\/a>/);
	assert.match(html, /href="\/draw-with-friends" data-navigo>How private rooms work<\/a>/);
	assert.match(html, /class="share-row share-row-static"/);
	assert.match(html, /https%3A%2F%2Fwww\.anondraw\.com%2Finvite%2Fprivate_abc123/);
	assert.match(html, /href="\/draw-with-friends" data-navigo>Learn how private drawing rooms work<\/a>/);
});

test("room invite metadata and pages cover public, custom and game rooms", function () {
	const mainHtml = SeoPages.renderRoomInvitePage("main", template);
	assert.match(mainHtml, /<title>Join the public drawing canvas \| AnonDraw<\/title>/);
	assert.match(mainHtml, /<h1>Join the public canvas<\/h1>/);
	assert.match(mainHtml, /href="\/collab#main" data-navigo>Join the public canvas<\/a>/);

	const customMeta = SeoPages.getRoomInviteMeta("my_room");
	assert.equal(customMeta.title, "Join my room on AnonDraw");
	assert.equal(customMeta.heading, "Join my room");
	assert.match(customMeta.description, /my room/);
	const customHtml = SeoPages.renderRoomInvitePage("my_room", template);
	assert.match(customHtml, /<title>Join my room on AnonDraw<\/title>/);
	assert.match(customHtml, /href="\/collab#my_room" data-navigo>Join my room<\/a>/);

	const gameMeta = SeoPages.getRoomInviteMeta("private_game_xyz");
	assert.equal(gameMeta.title, "Join the drawing game | AnonDraw");
	assert.equal(gameMeta.heading, "Join the drawing game");
	assert.equal(gameMeta.actionLabel, "Join the drawing game");
	assert.equal(SeoPages.getRoomInviteMeta("game_abc").title, "Join the drawing game | AnonDraw");
});

test("invalid room invites render a noindex 404 page without a canonical", function () {
	const html = SeoPages.renderRoomInviteNotFound("bad-room", template);
	assert.match(html, /<title>Room Invite Not Found \| AnonDraw<\/title>/);
	assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
	assert.doesNotMatch(html, /rel="canonical"/);
	assert.match(html, /<h1>Room invite not found<\/h1>/);
	assert.match(html, /href="\/collab"/);
	assert.match(html, /href="\/draw-with-friends"/);
	assert.match(html, /images\/promotional\/og-card\.png/);
});

test("room invite API, client redirect, legacy hash support, share links and nginx are wired up", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.ok(playerserver.includes("\\/seo\\/invite\\/"));
	assert.ok(playerserver.includes("SeoPages.renderRoomInvitePage"));
	assert.ok(playerserver.includes("SeoPages.renderRoomInviteNotFound"));

	const client = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Anondraw.js"), "utf8");
	assert.ok(client.includes(".on('/invite/:room'"));
	assert.match(client, /"\/collab#" \+ encodeURIComponent\(room\)/);
	assert.match(client, /if \(location\.hash\)/);
	assert.match(client, /location\.origin \+ "\/collab" \+ location\.hash/);

	const shareLinks = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "ShareLinks.js"), "utf8");
	assert.match(shareLinks, /\/invite\/" \+ encodeURIComponent/);

	const nginx = fs.readFileSync(path.join(root, "docker", "nginx.default.conf"), "utf8");
	assert.match(nginx, /location ~ \^\/invite\/\[A-Za-z0-9_\]\+\$/);

	const sandbox = { console: console };
	vm.createContext(sandbox);
	for (const file of ["SeoContent.js", "Seo.js"]) {
		const filePath = path.join(root, "src", "client", "src", "scripts", file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	const meta = sandbox.Seo.getRouteMeta("/invite/private_abc");
	assert.equal(meta.robots, "noindex, nofollow");
	assert.equal(meta.canonical, null);
	assert.match(meta.title, /Invite/);

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("/seo/invite/:room"));
	assert.ok(protocols.includes("/invite/:room"));
});
