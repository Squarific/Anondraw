"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const originalLoad = Module._load;
Module._load = function (request) {
	if (request === "crypto-js/sha256") {
		return function () { return { toString: function () { return ""; } }; };
	}
	return originalLoad.apply(this, arguments);
};
let PlayerDatabase;
try {
	PlayerDatabase = require(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"));
} finally {
	Module._load = originalLoad;
}

function queryFeed(options, rows) {
	const queries = [];
	const database = {
		query: function (sql, args, callback) {
			queries.push({ sql: sql, args: args });
			callback(null, rows || []);
		}
	};
	const playerDatabase = new PlayerDatabase(database);
	let result = null;
	let error = null;
	playerDatabase.getFeed(options, function (err, data) {
		error = err;
		result = data;
	});
	return { queries: queries, error: error, result: result };
}

test("getFeed imagesOnly filters profile posts to image posts", function () {
	const response = queryFeed({
		scope: "profile",
		userid: 42,
		viewerId: 7,
		imagesOnly: true,
		limit: 12,
		offset: 24
	}, [{
		id: 1,
		userid: 42,
		image: "img",
		liked: 1,
		edited_at: "2026-12-01",
		likeCount: 2,
		commentCount: 3
	}]);
	assert.equal(response.error, null);
	assert.equal(response.queries.length, 1);
	const query = response.queries[0];
	assert.match(query.sql, /p\.image IS NOT NULL AND p\.image <> ''/);
	assert.match(query.sql, /LIMIT 13 OFFSET 24/);
	assert.deepEqual(query.args, [7, 42]);
	assert.equal(response.result.hasMore, false);
	assert.equal(response.result.posts[0].liked, true);
	assert.equal(response.result.posts[0].edited, true);
	assert.equal(response.result.posts[0].isOwner, false);
	assert.equal("edited_at" in response.result.posts[0], false);
});

test("getFeed without imagesOnly returns all story post types", function () {
	const response = queryFeed({
		scope: "profile",
		userid: 42,
		limit: 10,
		offset: 0
	});
	assert.equal(response.error, null);
	const query = response.queries[0];
	assert.doesNotMatch(query.sql, /p\.image IS NOT NULL/);
	assert.deepEqual(query.args, [0, 42]);
});

test("getFeed validates profile/friends scopes and clamps pagination", function () {
	const missingProfile = queryFeed({ scope: "profile" });
	assert.equal(missingProfile.error, "Profile not found!");

	const missingViewer = queryFeed({ scope: "friends", userid: 42 });
	assert.equal(missingViewer.error, "You need to be logged in to view the friends feed.");

	const clamped = queryFeed({ scope: "public", limit: 999, offset: -10 });
	assert.equal(clamped.error, null);
	assert.match(clamped.queries[0].sql, /LIMIT 51 OFFSET 0/);
});
