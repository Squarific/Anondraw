"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const SocialCard = require(path.join(root, "src", "server", "imageServer", "scripts", "SocialCard.js"));
const SeoPages = require(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"));

function createFakeCanvasFactory(calls) {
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
				createLinearGradient: function () {
					return { addColorStop: function () {} };
				},
				fillRect: function () { calls.fillRect++; },
				beginPath: function () {},
				arc: function () { calls.arcs++; },
				fill: function () { calls.fills++; },
				save: function () {},
				restore: function () {},
				clip: function () {},
				drawImage: function () { calls.drawImages++; },
				stroke: function () { calls.strokes++; },
				moveTo: function () {},
				lineTo: function () {},
				measureText: function (text) { return { width: String(text).length * 12 }; },
				fillText: function (text, x, y) { calls.texts.push({ text: text, x: x, y: y }); }
			};
			return {
				getContext: function () { return ctx; },
				toBuffer: function (mime) {
					calls.buffers.push(mime);
					return Buffer.from("fake-png-" + calls.buffers.length);
				}
			};
		}
	};
}

function newCalls() {
	return { created: [], texts: [], buffers: [], fillRect: 0, arcs: 0, fills: 0, drawImages: 0, strokes: 0 };
}

test("social card params are normalized, truncated and validated", function () {
	const defaults = SocialCard.normalizeParams({});
	assert.equal(defaults.title, "AnonDraw");
	assert.equal(defaults.subtitle, "Draw online with friends on an infinite canvas");
	assert.equal(defaults.avatar, "");

	const long = SocialCard.normalizeParams({
		title: "  A\nvery\tlong " + "x".repeat(100),
		subtitle: "  line   one\nline two " + "y".repeat(200),
		avatar: "../../evil"
	});
	assert.ok(long.title.length <= SocialCard.MAX_TITLE_LENGTH);
	assert.ok(long.subtitle.length <= SocialCard.MAX_SUBTITLE_LENGTH);
	assert.equal(long.avatar, "");
	assert.doesNotMatch(long.title, /[\n\t]/);
	assert.doesNotMatch(long.subtitle, /\s{2,}/);

	const validAvatar = "a".repeat(48);
	const withAvatar = SocialCard.normalizeParams({ title: ["From Array"], avatar: validAvatar });
	assert.equal(withAvatar.title, "From Array");
	assert.equal(withAvatar.avatar, validAvatar);
});

test("social card renders text, initials and caches generated PNG buffers", function () {
	SocialCard.clearCache();
	const calls = newCalls();
	const fakeCanvas = createFakeCanvasFactory(calls);
	const first = SocialCard.getCardBuffer({ title: "Painter", subtitle: "Draws robots" }, fakeCanvas, 1000);
	assert.equal(first.toString(), "fake-png-1");
	assert.equal(calls.created.length, 1);
	assert.deepEqual(calls.created[0], [SocialCard.CARD_WIDTH, SocialCard.CARD_HEIGHT]);
	assert.deepEqual(calls.buffers, ["image/png"]);
	const texts = calls.texts.map(function (entry) { return entry.text; });
	assert.ok(texts.includes("ANONDRAW ARTIST PROFILE"));
	assert.ok(texts.includes("Painter"));
	assert.ok(texts.includes("Draws robots"));
	assert.ok(texts.includes("www.anondraw.com"));
	assert.ok(texts.includes("P"));
	assert.ok(calls.arcs >= 4);

	const second = SocialCard.getCardBuffer({ title: "Painter", subtitle: "Draws robots" }, fakeCanvas, 2000);
	assert.equal(second, first);
	assert.equal(calls.created.length, 1);

	const other = SocialCard.getCardBuffer({ title: "Another Artist" }, fakeCanvas, 2000);
	assert.equal(other.toString(), "fake-png-2");
	assert.equal(calls.created.length, 2);

	SocialCard.clearCache();
	SocialCard.getCardBuffer({ title: "Painter", subtitle: "Draws robots" }, fakeCanvas, 3000);
	assert.equal(calls.created.length, 3);
});

test("long profile names wrap or truncate instead of overflowing", function () {
	const calls = newCalls();
	const fakeCanvas = createFakeCanvasFactory(calls);
	SocialCard.getCardBuffer({
		title: "A very long artist display name that should wrap across lines or truncate cleanly",
		subtitle: "A long profile bio that keeps going with many words to test the subtitle wrapping behavior on social cards and ensure it does not overflow the card boundaries in any case.",
		avatar: "b".repeat(48)
	}, fakeCanvas, 1000);
	assert.equal(calls.created.length, 1);
	for (const entry of calls.texts) {
		assert.ok(entry.text.length <= 61, "text overflows card width: " + entry.text);
	}
	const mockCtx = { measureText: function (text) { return { width: String(text).length * 12 }; } };
	const layout = SocialCard.layoutLines(mockCtx, "x".repeat(80), 740, 2);
	assert.equal(layout.truncated, true);
	assert.match(layout.lines[0], /\.\.\.$/);
});

test("profile meta uses dynamic social card URLs and image server exposes social-card route", function () {
	const url = SeoPages.buildProfileSocialCardUrl("Painter", "Draws robots", { profileImage: "c".repeat(48) });
	assert.equal(url, "https://www.anondraw.com/social-card?title=Painter&subtitle=Draws%20robots&avatar=" + "c".repeat(48));
	const longUrl = SeoPages.buildProfileSocialCardUrl("Painter", "a ".repeat(200), {});
	assert.ok(longUrl.length < 400);
	assert.match(longUrl, /^https:\/\/www\.anondraw\.com\/social-card\?title=Painter&subtitle=/);
	const fs = require("node:fs");
	const imageServerSource = fs.readFileSync(path.join(root, "src", "server", "imageServer", "imageserver.js"), "utf8");
	assert.match(imageServerSource, /require\("\.\/scripts\/SocialCard\.js"\)/);
	assert.match(imageServerSource, /parsedUrl\.pathname == "\/social-card"/);
	assert.match(imageServerSource, /SocialCard\.getCardBuffer\(parsedUrl\.query, Canvas\)/);
});
