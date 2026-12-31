"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const profilePath = path.join(root, "src", "client", "src", "scripts", "Views", "profile.js");

function loadProfile() {
	const document = fakeDom.createDocument();
	const sandbox = {
		console: console,
		document: document,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
		Date: Date,
		Math: Math,
		Array: Array,
		Object: Object,
		String: String,
		Number: Number,
		encodeURIComponent: encodeURIComponent,
		Anondraw: function Anondraw() {}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(profilePath, "utf8"), sandbox, { filename: profilePath });
	return sandbox;
}

function plain(value) {
	return JSON.parse(JSON.stringify(value));
}

function createAnondraw(sandbox, feedHandler) {
	const instance = Object.create(sandbox.Anondraw.prototype);
	instance.account = { id: 1, uKey: "", getFeed: feedHandler };
	instance.getUserImageUrl = function (imageId) {
		return "https://account.test/userimage?id=" + encodeURIComponent(imageId);
	};
	return instance;
}

test("profile drawings grid loads image-only posts and supports load more", function () {
	const sandbox = loadProfile();
	const calls = [];
	const responses = [
		{
			posts: [
				{ id: 1, userid: 42, image: "img-one", story: "First drawing", created: "2026-12-01T12:00:00Z", last_username: "Artist" },
				{ id: 2, userid: 42, image: "img-two", story: "", created: "2026-12-02T12:00:00Z", last_username: "Artist" }
			],
			hasMore: true
		},
		{
			posts: [
				{ id: 3, userid: 42, image: "img-three", story: "Third", created: "2026-12-03T12:00:00Z", last_username: "Artist" }
			],
			hasMore: false
		}
	];
	const anondraw = createAnondraw(sandbox, function (options, callback) {
		calls.push(options);
		callback(null, responses.shift());
	});
	const container = sandbox.document.createElement("div");
	anondraw.createProfileDrawings({ id: 42, last_username: "Artist" }, container);

	assert.deepEqual(plain(calls[0]), {
		scope: "profile",
		userid: 42,
		offset: 0,
		limit: 12,
		imagesOnly: true
	});
	const grid = fakeDom.findByClass(container, "profile-drawings-grid");
	const items = fakeDom.findAllByClass(grid, "profile-drawing");
	assert.equal(items.length, 2);
	assert.equal(items[0].href, "https://account.test/userimage?id=img-one");
	assert.equal(items[0].target, "_blank");
	assert.equal(items[0].title.indexOf("First drawing") !== -1, true);
	const firstImage = items[0].querySelector("img");
	assert.equal(firstImage.src, "https://account.test/userimage?id=img-one");
	assert.equal(firstImage.alt, "Drawing by Artist");
	const meta = fakeDom.findByClass(items[0], "profile-drawing-meta");
	assert.ok(meta.textContent.length > 0);

	const loadMore = fakeDom.findByClass(container, "profile-drawings-load-more");
	assert.equal(loadMore.style.display, "inline-block");
	assert.equal(fakeDom.findByClass(container, "profile-drawings-empty").style.display, "none");

	loadMore.dispatchEvent("click", fakeDom.createEvent());
	assert.deepEqual(plain(calls[1]), {
		scope: "profile",
		userid: 42,
		offset: 2,
		limit: 12,
		imagesOnly: true
	});
	assert.equal(fakeDom.findAllByClass(grid, "profile-drawing").length, 3);
	assert.equal(loadMore.style.display, "none");
});

test("profile drawings grid shows an empty state and error status", function () {
	const sandbox = loadProfile();
	let errorMode = false;
	const anondraw = createAnondraw(sandbox, function (options, callback) {
		if (errorMode) {
			callback("Could not load drawings.");
			return;
		}
		callback(null, { posts: [], hasMore: false });
	});
	const container = sandbox.document.createElement("div");
	anondraw.createProfileDrawings({ id: 42, last_username: "Artist", isSelf: true }, container);
	const empty = fakeDom.findByClass(container, "profile-drawings-empty");
	assert.equal(empty.style.display, "");
	assert.match(empty.textContent, /No drawings shared yet/);
	assert.equal(fakeDom.findByClass(container, "profile-drawings-load-more").style.display, "none");

	errorMode = true;
	const errorContainer = sandbox.document.createElement("div");
	anondraw.createProfileDrawings({ id: 42, last_username: "Artist" }, errorContainer);
	const status = fakeDom.findByClass(errorContainer, "profile-drawings-status");
	assert.equal(status.classList.contains("error"), true);
	assert.equal(status.textContent, "Could not load drawings.");
});
