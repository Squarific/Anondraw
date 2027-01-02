"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");

function loadPlayerDatabase() {
	const sandbox = {
		console: console,
		Buffer: Buffer,
		module: { exports: {} },
		require: function (name) {
			if (name === "crypto-js/sha256") {
				return function () { return { toString: function () { return ""; } }; };
			}
			if (name === "crypto") {
				return {
					createHash: function () {
						return { update: function () { return this; }, digest: function () { return ""; } };
					},
					randomBytes: function () { return Buffer.alloc(16); }
				};
			}
			if (name === "./Analytics.js") {
				return require(path.join(root, "src", "server", "playerServer", "scripts", "Analytics.js"));
			}
			throw new Error("Unexpected require: " + name);
		}
	};
	vm.createContext(sandbox);
	const filePath = path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js");
	vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	return sandbox.module.exports;
}

function createFakeDatabase(handler) {
	return {
		calls: [],
		query: function (sql, args, callback) {
			if (typeof args === "function") {
				callback = args;
				args = [];
			}
			this.calls.push({ sql: sql, args: args || [] });
			handler(sql, args || [], callback);
		},
		getConnection: function (callback) {
			var conn = {
				query: function (sql, args, cb) {
					if (typeof args === "function") {
						cb = args;
						args = [];
					}
					conn.calls.push({ sql: sql, args: args || [] });
					handler(sql, args || [], cb);
				},
				beginTransaction: function (cb) { cb(null); },
				commit: function (cb) { if (cb) cb(null); },
				rollback: function (cb) { if (cb) cb(null); },
				release: function () {},
				calls: []
			};
			this.connection = conn;
			callback(null, conn);
		}
	};
}

function loadClientScripts(relativePaths, extraGlobals) {
	const document = fakeDom.createDocument();
	const location = { pathname: "/", search: "", hash: "", href: "https://example.test/", origin: "https://example.test" };
	const router = { navigate: function () {}, updatePageLinks: function () {} };
	const sandbox = Object.assign({
		console: console,
		document: document,
		window: { addEventListener: function () {}, location: location, confirm: function () { return true; } },
		location: location,
		localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
		URLSearchParams: URLSearchParams,
		encodeURIComponent: encodeURIComponent,
		decodeURIComponent: decodeURIComponent,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		Date: Date,
		Math: Math,
		Object: Object,
		Array: Array,
		String: String,
		Number: Number,
		Boolean: Boolean,
		JSON: JSON,
		isFinite: isFinite,
		isNaN: isNaN,
		Infinity: Infinity,
		RegExp: RegExp
	}, extraGlobals || {});
	vm.createContext(sandbox);
	for (const relativePath of relativePaths) {
		const filePath = path.join(scriptsRoot, relativePath);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return { sandbox: sandbox, document: document, location: location, router: router };
}

test("social feature migration, schema, prerender route and client wiring exist", function () {
	const migrationPath = path.join(root, "data", "migrations", "20270102_social_features_378.sql");
	const migration = fs.readFileSync(migrationPath, "utf8");
	for (const table of ["social_notifications", "imagepost_comment_likes", "user_blocks", "user_mutes", "user_privacy", "user_reports"]) {
		assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS " + table), "migration missing " + table);
	}
	assert.match(migration, /ALTER TABLE imagepost_comments[\s\S]*parentid/);
	assert.match(migration, /ALTER TABLE users[\s\S]*profile_website/);

	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	for (const table of ["social_notifications", "imagepost_comment_likes", "user_blocks", "user_mutes", "user_privacy", "user_reports"]) {
		assert.ok(schema.includes("CREATE TABLE IF NOT EXISTS " + table), "database.sql missing " + table);
	}
	assert.match(schema, /imagepost_comments[\s\S]*parentid/);
	assert.match(schema, /profile_website/);

	const seed = fs.readFileSync(path.join(root, "data", "start", "schema_migrations.sql"), "utf8");
	assert.match(seed, /20270102_social_features_378\.sql/);

	const build = fs.readFileSync(path.join(root, "src", "client", "build.js"), "utf8");
	assert.match(build, /route: "\/notifications", output: "notifications\.html"/);
	const seoContent = fs.readFileSync(path.join(scriptsRoot, "SeoContent.js"), "utf8");
	assert.match(seoContent, /"\/notifications": \{/);
	const anondraw = fs.readFileSync(path.join(scriptsRoot, "Anondraw.js"), "utf8");
	assert.match(anondraw, /\.on\('\/notifications'/);
	const topBar = fs.readFileSync(path.join(scriptsRoot, "Views", "topBar.js"), "utf8");
	assert.match(topBar, /refreshNotificationBadges/);
	assert.match(topBar, /notification-badge/);
	const account = fs.readFileSync(path.join(scriptsRoot, "Account.js"), "utf8");
	for (const endpoint of ["/getnotifications", "/marknotificationsread", "/togglecommentlike", "/friendsuggestions", "/setprofilelinks", "/getprivacysettings", "/setprivacysettings", "/blockuser", "/muteuser", "/reportuser", "/getprofileactivity"]) {
		assert.ok(account.includes('"' + endpoint + '"'), "Account missing " + endpoint);
	}
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	for (const endpoint of ["/getnotifications", "/getnotificationcount", "/marknotificationsread", "/friendsuggestions", "/getprofileactivity", "/setprofilelinks", "/getprivacysettings", "/setprivacysettings", "/blockuser", "/unblockuser", "/muteuser", "/unmuteuser", "/reportuser", "/togglecommentlike"]) {
		assert.ok(playerserver.includes('"' + endpoint + '"'), "playerserver missing " + endpoint);
	}
	assert.match(playerserver, /playerDatabase\.canMessage\(/);
});

test("PlayerDatabase notifications dedupe, list and mark read", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const inserted = [];
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("INSERT INTO social_notifications") === 0) {
			inserted.push(args[0]);
			callback(null, { affectedRows: args[0].length });
		} else if (sql.indexOf("DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'message'") === 0) {
			callback(null, { affectedRows: 1 });
		} else if (sql.indexOf("SELECT n.id") === 0) {
			callback(null, [
				{ id: 2, actorid: 9, actorName: "Bob", type: "post_like", postid: 5, commentid: null, preview: "", created: new Date("2027-01-02T10:00:00Z"), isRead: 0 },
				{ id: 1, actorid: 8, actorName: "Alice", type: "friend_request", postid: null, commentid: null, preview: "", created: new Date("2027-01-01T10:00:00Z"), isRead: 1 }
			]);
		} else if (sql.indexOf("SELECT COUNT(*) AS unreadCount") === 0) {
			callback(null, [{ unreadCount: 1 }]);
		} else if (sql.indexOf("UPDATE social_notifications SET isRead = 1") === 0) {
			callback(null, { affectedRows: 1 });
		} else {
			callback(new Error("unexpected sql: " + sql));
		}
	});
	const pd = new PlayerDatabase(db);
	let created = null;
	pd.createNotification({ userid: 5, actorid: 9, type: "post_like", postid: 7, preview: "nice" }, function (err) { created = err; });
	assert.equal(created, null);
	assert.equal(inserted[0][0][0], 5);
	assert.equal(inserted[0][0][1], 9);
	assert.equal(inserted[0][0][2], "post_like");
	assert.equal(inserted[0][0][3], 7);

	pd.createNotification({ userid: 5, actorid: 9, type: "message", preview: "hello" }, function () {});
	assert.ok(db.calls.some(function (call) { return /type = 'message'/.test(call.sql); }));
	assert.equal(inserted.length, 2);

	let listResult = null;
	pd.getNotifications(5, 20, 0, function (err, data) { listResult = { err: err, data: data }; });
	assert.equal(listResult.err, null);
	assert.equal(listResult.data.notifications.length, 2);
	assert.equal(listResult.data.notifications[0].actorId, 9);
	assert.equal(listResult.data.notifications[0].isRead, false);
	assert.equal(listResult.data.notifications[1].isRead, true);
	assert.equal(listResult.data.unreadCount, 1);

	let marked = null;
	pd.markNotificationsRead(5, null, function (err, data) { marked = { err: err, data: data }; });
	assert.equal(marked.err, null);
	assert.equal(marked.data.marked, 1);
	assert.equal(marked.data.unreadCount, 1);
	assert.match(db.calls[db.calls.length - 2].sql, /WHERE userid = \? AND isRead = 0/);
});

test("PlayerDatabase addComment enforces block/privacy, validates replies and notifies recipients", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const notificationValues = [];
	let postRow = { ownerid: 5, allowComments: "everyone", blocked: 0, isFriend: 0 };
	let parentRows = [{ id: 20, userid: 7 }];
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT p.userid AS ownerid") === 0) callback(null, [postRow]);
		else if (sql.indexOf("SELECT id, userid FROM imagepost_comments") === 0) callback(null, parentRows);
		else if (sql.indexOf("INSERT INTO imagepost_comments") === 0) callback(null, { insertId: 99 });
		else if (sql.indexOf("SELECT last_username FROM users WHERE id = ?") === 0) callback(null, [{ last_username: "Alice" }]);
		else if (sql.indexOf("SELECT id, last_username FROM users WHERE LOWER(last_username) IN") === 0) callback(null, [{ id: 8, last_username: "Bob" }]);
		else if (sql.indexOf("INSERT INTO social_notifications") === 0) {
			notificationValues.push(args[0]);
			callback(null, { affectedRows: args[0].length });
		} else callback(new Error("unexpected sql: " + sql));
	});
	const pd = new PlayerDatabase(db);

	let badPost = null;
	postRow = { ownerid: 5, allowComments: "everyone", blocked: 1, isFriend: 0 };
	pd.addComment(10, 3, "blocked", null, function (err) { badPost = err; });
	assert.equal(badPost, "You cannot comment on this post.");

	postRow = { ownerid: 5, allowComments: "nobody", blocked: 0, isFriend: 0 };
	let nobody = null;
	pd.addComment(10, 3, "hello", null, function (err) { nobody = err; });
	assert.equal(nobody, "This user is not accepting comments.");

	postRow = { ownerid: 5, allowComments: "friends", blocked: 0, isFriend: 0 };
	let friendsOnly = null;
	pd.addComment(10, 3, "hello", null, function (err) { friendsOnly = err; });
	assert.equal(friendsOnly, "You can only comment if you are friends with this user.");

	postRow = { ownerid: 3, allowComments: "nobody", blocked: 1, isFriend: 0 };
	let owner = null;
	pd.addComment(10, 3, "self comment", null, function (err) { owner = err; });
	assert.equal(owner, null);

	postRow = { ownerid: 5, allowComments: "everyone", blocked: 0, isFriend: 0 };
	let created = null;
	pd.addComment(10, 3, "Hi @bob and @alice", 20, function (err, comment) { created = { err: err, comment: comment }; });
	assert.equal(created.err, null);
	assert.equal(created.comment.id, 99);
	assert.equal(created.comment.parentid, 20);
	assert.equal(created.comment.likeCount, 0);
	assert.equal(notificationValues.length, 1);
	const recipients = {};
	for (const row of notificationValues[0]) recipients[row[0]] = row[2];
	assert.equal(recipients[7], "comment_reply");
	assert.equal(recipients[5], "post_comment");
	assert.equal(recipients[8], "comment_mention");
	assert.equal(recipients[3], undefined, "actor should not notify self");

	let missingParent = null;
	parentRows = [];
	pd.addComment(10, 3, "reply", 999, function (err) { missingParent = err; });
	assert.equal(missingParent, "Parent comment not found.");
});

test("PlayerDatabase comment and post likes toggle and create/remove notifications", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const notifications = [];
	let likeExists = false;
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT id, userid FROM imageposts") === 0) callback(null, [{ id: 10, userid: 5 }]);
		else if (sql.indexOf("SELECT c.id, c.userid, c.postid FROM imagepost_comments") === 0) callback(null, [{ id: 20, userid: 7, postid: 10 }]);
		else if (sql.indexOf("SELECT 1 FROM user_blocks WHERE (blockerid = ? AND blockedid = ?) OR (blockerid = ? AND blockedid = ?) LIMIT 1") === 0) callback(null, []);
		else if (sql.indexOf("SELECT 1 FROM imagepost_likes") === 0) callback(null, likeExists ? [{}] : []);
		else if (sql.indexOf("SELECT 1 FROM imagepost_comment_likes") === 0) callback(null, likeExists ? [{}] : []);
		else if (sql.indexOf("INSERT INTO imagepost_likes") === 0 || sql.indexOf("INSERT INTO imagepost_comment_likes") === 0) {
			likeExists = true;
			callback(null, { affectedRows: 1 });
		} else if (sql.indexOf("DELETE FROM imagepost_likes") === 0 || sql.indexOf("DELETE FROM imagepost_comment_likes") === 0) {
			likeExists = false;
			callback(null, { affectedRows: 1 });
		} else if (sql.indexOf("SELECT COUNT(*) AS likeCount") === 0) callback(null, [{ likeCount: likeExists ? 1 : 0 }]);
		else if (sql.indexOf("DELETE FROM social_notifications") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("INSERT INTO social_notifications") === 0) {
			notifications.push(args[0]);
			callback(null, { affectedRows: args[0].length });
		} else callback(new Error("unexpected sql: " + sql));
	});
	const pd = new PlayerDatabase(db);

	let postLike = null;
	pd.togglePostLike(10, 9, function (err, data) { postLike = { err: err, data: data }; });
	assert.equal(postLike.err, null);
	assert.equal(postLike.data.liked, true);
	assert.equal(postLike.data.likeCount, 1);
	assert.equal(notifications[notifications.length - 1][0][0], 5);
	assert.equal(notifications[notifications.length - 1][0][2], "post_like");

	likeExists = false;
	let commentLike = null;
	pd.toggleCommentLike(20, 9, function (err, data) { commentLike = { err: err, data: data }; });
	assert.equal(commentLike.err, null);
	assert.equal(commentLike.data.liked, true);
	assert.equal(commentLike.data.likeCount, 1);
	assert.equal(notifications[notifications.length - 1][0][0], 7);
	assert.equal(notifications[notifications.length - 1][0][2], "comment_like");
});

test("PlayerDatabase friend requests create and clear social notifications", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const notifications = [];
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT id FROM users WHERE id IN (?, ?)") === 0) callback(null, [{ id: 1 }, { id: 2 }]);
		else if (sql.indexOf("SELECT 1 FROM user_blocks WHERE") === 0) callback(null, []);
		else if (sql.indexOf("SELECT") === 0 && sql.indexOf("AS isFriend") !== -1) callback(null, [{ isFriend: 0, outgoingRequest: 0, incomingRequest: 0 }]);
		else if (sql.indexOf("INSERT INTO friend_requests") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("DELETE FROM social_notifications") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("INSERT INTO social_notifications") === 0) {
			notifications.push(args[0]);
			callback(null, { affectedRows: args[0].length });
		} else if (sql.indexOf("DELETE FROM friend_requests") === 0) callback(null, { affectedRows: 1 });
		else callback(new Error("unexpected sql: " + sql));
	});
	const pd = new PlayerDatabase(db);

	let added = null;
	pd.addFriend(1, 2, function (err, data) { added = { err: err, data: data }; });
	assert.equal(added.err, null);
	assert.equal(added.data.status, "requested");
	assert.equal(notifications[0][0][0], 2);
	assert.equal(notifications[0][0][1], 1);
	assert.equal(notifications[0][0][2], "friend_request");

	let declined = null;
	pd.declineFriendRequest(2, 1, function (err, data) { declined = { err: err, data: data }; });
	assert.equal(declined.err, null);
	assert.equal(declined.data.status, "none");
	assert.ok(db.calls.some(function (call) {
		return call.sql.indexOf("DELETE FROM social_notifications") === 0 &&
			call.args[0] === 2 && call.args[1] === 1;
	}));
});

test("PlayerDatabase profile links, privacy, blocks/mutes, user reports and message permissions", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("UPDATE users SET profile_website") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("INSERT INTO user_privacy") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("SELECT allow_messages") === 0) callback(null, [{ allow_messages: "friends", allow_comments: "everyone", show_online: 0 }]);
		else if (sql.indexOf("SELECT id FROM users WHERE id = ?") === 0) callback(null, [{ id: args[0] }]);
		else if (sql.indexOf("INSERT IGNORE INTO user_blocks") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("DELETE FROM user_blocks") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("INSERT IGNORE INTO user_mutes") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("DELETE FROM user_mutes") === 0) callback(null, { affectedRows: 1 });
		else if (sql.indexOf("INSERT INTO user_reports") === 0) callback(null, { insertId: 4 });
		else if (sql.indexOf("SELECT COALESCE((SELECT allow_messages") === 0) callback(null, [{ allowMessages: "friends", blocked: 0, isFriend: 0 }]);
		else callback(new Error("unexpected sql: " + sql));
	});
	const pd = new PlayerDatabase(db);

	let links = null;
	pd.setProfileLinks(1, { website: "https://example.test/me", github: "", x: "", discord: "" }, function (err, data) { links = { err: err, data: data }; });
	assert.equal(links.err, null);
	assert.equal(links.data.website, "https://example.test/me");

	let badLinks = null;
	pd.setProfileLinks(1, { website: "javascript:alert(1)" }, function (err) { badLinks = err; });
	assert.match(badLinks, /valid http\(s\) URLs/);

	let savedPrivacy = null;
	pd.setPrivacySettings(1, { allowMessages: "friends", allowComments: "nobody", showOnline: false }, function (err, data) { savedPrivacy = { err: err, data: data }; });
	assert.equal(savedPrivacy.err, null);
	assert.equal(savedPrivacy.data.allowMessages, "friends");
	assert.equal(savedPrivacy.data.showOnline, false);

	let badPrivacy = null;
	pd.setPrivacySettings(1, { allowMessages: "invalid" }, function (err) { badPrivacy = err; });
	assert.equal(badPrivacy, "Invalid privacy setting.");

	let loadedPrivacy = null;
	pd.getPrivacySettings(1, function (err, data) { loadedPrivacy = { err: err, data: data }; });
	assert.equal(loadedPrivacy.err, null);
	assert.equal(loadedPrivacy.data.allowMessages, "friends");
	assert.equal(loadedPrivacy.data.showOnline, false);

	let blocked = null;
	pd.setBlock(1, 2, true, function (err, data) { blocked = { err: err, data: data }; });
	assert.equal(blocked.err, null);
	assert.equal(blocked.data.blocked, true);
	assert.ok(db.calls.some(function (call) { return /DELETE FROM friendlist/.test(call.sql) && /DELETE FROM social_notifications/.test(call.sql); }));

	let muted = null;
	pd.setMute(1, 2, true, function (err, data) { muted = { err: err, data: data }; });
	assert.equal(muted.err, null);
	assert.equal(muted.data.muted, true);

	let report = null;
	pd.reportUser(1, 2, "  spam  ", function (err) { report = err; });
	assert.equal(report, null);
	assert.equal(db.calls[db.calls.length - 1].args[2], "spam");

	let messagePermission = null;
	pd.canMessage(1, 2, function (err) { messagePermission = err; });
	assert.equal(messagePermission, "You can only message friends.");
});

test("PlayerDatabase friend suggestions, profile online privacy and activity", function () {
	const PlayerDatabase = loadPlayerDatabase();
	const db = createFakeDatabase(function (sql, args, callback) {
		if (sql.indexOf("SELECT last_username, bio, last_online") === 0) {
			callback(null, [{
				last_username: "Alice",
				bio: "Hi",
				last_online: new Date(),
				registered: new Date("2026-01-01"),
				reputation: 3,
				friendCount: 1,
				discordBadge: 0,
				show_online: 0,
				viewerHasBlocked: 0,
				viewerHasMuted: 0,
				profile_website: "https://alice.test",
				profile_github: "",
				profile_x: "",
				profile_discord: ""
			}]);
		} else if (sql.indexOf("SELECT (SELECT COUNT(*) FROM friendlist") === 0) {
			callback(null, [{ isFriend: 0, outgoingRequest: 0, incomingRequest: 0 }]);
		} else if (sql.indexOf("COUNT(DISTINCT f2.to_id)") !== -1) {
			callback(null, [{ id: 9, last_username: "Bob", mutualCount: 2, online: 1, last_online: new Date() }]);
		} else if (sql.indexOf("SELECT u.id, u.last_username, MAX(t.id) AS latestTeamId") === 0) {
			callback(null, []);
		} else if (sql.indexOf("SELECT u.id, u.last_username, 0 AS mutualCount") === 0) {
			callback(null, []);
		} else if (sql.indexOf("FROM imagepost_comments c JOIN imageposts p") !== -1) {
			callback(null, [{ id: 7, postid: 12, story: "A long comment that should show as activity", created: new Date("2027-01-02T00:00:00Z"), postAuthorId: 5, postAuthorName: "Carol" }]);
		} else {
			callback(new Error("unexpected sql: " + sql));
		}
	});
	const pd = new PlayerDatabase(db);

	let profile = null;
	pd.getProfileData(1, 2, function (err, data) { profile = { err: err, data: data }; });
	assert.equal(profile.err, null);
	assert.equal(profile.data.presenceHidden, true);
	assert.equal(profile.data.last_online, null);
	assert.equal(profile.data.website, "https://alice.test");

	let suggestions = null;
	pd.getFriendSuggestions(1, 6, function (err, data) { suggestions = { err: err, data: data }; });
	assert.equal(suggestions.err, null);
	assert.equal(suggestions.data.users.length, 1);
	assert.equal(suggestions.data.users[0].id, 9);
	assert.equal(suggestions.data.users[0].mutualFriendCount, 2);
	assert.equal(suggestions.data.users[0].online, true);

	let activity = null;
	pd.getProfileActivity(1, 2, 5, 0, function (err, data) { activity = { err: err, data: data }; });
	assert.equal(activity.err, null);
	assert.equal(activity.data.activity.length, 1);
	assert.equal(activity.data.activity[0].postId, 12);
	assert.match(activity.data.activity[0].preview, /long comment/);
});

test("client notifications page, topbar badge and comment mentions render in the fake DOM", function () {
	const loaded = loadClientScripts(["Views/notifications.js", "Views/topBar.js"], {
		Anondraw: function Anondraw () {},
		ga: function () {}
	});
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.router = loaded.router;
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	let markedAll = false;
	anondraw.account = {
		uKey: "session",
		isLoggedIn: function (callback) { callback(null, true); },
		getNotificationCount: function (callback) { callback(null, { unreadCount: 3 }); },
		getNotifications: function (options, callback) {
			callback(null, {
				notifications: [
					{ id: 1, actorId: 9, actorName: "Bob", type: "post_like", postId: 5, commentId: null, preview: "nice", created: new Date("2027-01-02T10:00:00Z"), isRead: false },
					{ id: 2, actorId: 8, actorName: "Alice", type: "message", postId: null, commentId: null, preview: "hi", created: new Date("2027-01-02T11:00:00Z"), isRead: true }
				],
				hasMore: false,
				unreadCount: 1
			});
		},
		markNotificationsRead: function (options, callback) { markedAll = true; callback(null, { marked: 1, unreadCount: 0 }); }
	};
	const page = anondraw.createNotificationsPage();
	loaded.document.body.appendChild(page);
	assert.equal(fakeDom.findAllByClass(page, "notification-item").length, 2);
	assert.equal(fakeDom.findByClass(page, "notifications-mark-all").hidden, false);
	const links = page.querySelectorAll(".notification-link");
	assert.equal(links.length, 2);
	assert.equal(links[0].href, "/post/5");
	assert.equal(links[1].href, "/messages/8/Alice");
	const markAll = fakeDom.findByClass(page, "notifications-mark-all");
	markAll.dispatchEvent("click", fakeDom.createEvent());
	assert.equal(markedAll, true);

	// Topbar notification badge
	anondraw.createTopBar = loaded.sandbox.Anondraw.prototype.createTopBar;
	const topbar = anondraw.createTopBar();
	loaded.document.body.appendChild(topbar);
	const bubble = fakeDom.findByClass(topbar, "notification-badge");
	assert.ok(bubble);
	assert.equal(bubble.hidden, true);
	anondraw.refreshNotificationBadges();
	assert.equal(bubble.hidden, false);
	assert.equal(bubble.textContent, "3");
	assert.equal(fakeDom.findByClass(topbar, "topbar-notifications").getAttribute("href"), "/notifications");
});

test("client feed comment DOM supports mentions, likes and replies", function () {
	const loaded = loadClientScripts(["Views/publicfeed.js"], {
		Anondraw: function Anondraw () {}
	});
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.router = loaded.router;
	let replied = null;
	let liked = false;
	anondraw.account = {
		uKey: "session",
		toggleCommentLike: function (id, callback) { liked = true; callback(null, { liked: true, likeCount: 4 }); }
	};
	let deleted = false;
	const comment = {
		id: 22,
		postid: 10,
		userid: 2,
		last_username: "Bob",
		story: "Hello @Alice",
		created: new Date("2027-01-02T00:00:00Z"),
		edited: false,
		isOwner: false,
		liked: false,
		likeCount: 0,
		parentid: 21,
		parent_username: "Carol"
	};
	const node = anondraw.createFeedCommentDom(comment, function () { deleted = true; }, { onReply: function (target) { replied = target; } });
	assert.equal(fakeDom.findAllByClass(node, "feed-mention").length, 1);
	assert.equal(fakeDom.findByClass(node, "feed-mention").textContent, "@Alice");
	assert.equal(fakeDom.findByClass(node, "feed-mention").getAttribute("href"), "/search?q=Alice");
	assert.equal(fakeDom.findByClass(node, "feed-comment-reply-ref").textContent, "Replying to @Carol");
	const likeButton = fakeDom.findByClass(node, "feed-comment-like");
	likeButton.dispatchEvent("click", fakeDom.createEvent());
	assert.equal(liked, true);
	assert.match(likeButton.textContent, /Liked \(4\)/);
	const replyButton = fakeDom.findByClass(node, "feed-comment-reply-button");
	replyButton.dispatchEvent("click", fakeDom.createEvent());
	assert.equal(replied, comment);
});

test("client profile links, safety controls and privacy inputs render and call the API", function () {
	const loaded = loadClientScripts(["Views/profile.js"], {
		Anondraw: function Anondraw () {}
	});
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	let blockCalled = false;
	let savedPrivacy = null;
	anondraw.account = {
		uKey: "session",
		id: 1,
		blockUser: function (id, callback) { blockCalled = id === 2; callback(null, { blocked: true }); },
		muteUser: function (id, callback) { callback(null, { muted: true }); },
		reportUser: function (id, reason, callback) { callback(null); },
		setProfileLinks: function (links, callback) { callback(null, links); },
		getPrivacySettings: function (callback) { callback(null, { settings: { allowMessages: "friends", allowComments: "nobody", showOnline: false } }); },
		setPrivacySettings: function (settings, callback) { savedPrivacy = settings; callback(null, settings); }
	};
	anondraw.confirmAction = function (message, label, callback) { callback(); };
	anondraw.refreshProfileView = function () {};

	const container = loaded.document.createElement("div");
	anondraw.createProfileLinks({
		website: "https://alice.test",
		github: "https://github.com/alice",
		x: "",
		discord: "javascript:alert(1)"
	}, container);
	const links = fakeDom.findAllByClass(container, "profile-link");
	assert.equal(links.length, 2);
	assert.equal(links[0].href, "https://alice.test");
	assert.equal(links[0].getAttribute("rel") || links[0].rel, "noopener noreferrer");

	const actions = loaded.document.createElement("div");
	anondraw.createProfileSafetyActions({ id: 2, last_username: "Bob", viewerHasBlocked: false, viewerHasMuted: false }, actions);
	const blockButton = fakeDom.findAllByClass(actions, "profile-safety-button")[0];
	blockButton.dispatchEvent("click", fakeDom.createEvent());
	assert.equal(blockCalled, true);
	assert.equal(blockButton.textContent, "Unblock");

	const edit = loaded.document.createElement("div");
	const data = { id: 1, website: "https://alice.test", github: "", x: "", discord: "" };
	anondraw.createProfileLinksInput(data, edit);
	anondraw.createPrivacySettingsInput(edit);
	const privacySelect = fakeDom.findByClass(edit, "privacy-allow-messages");
	assert.ok(privacySelect);
	assert.equal(privacySelect.value, "friends");
	const onlineToggle = fakeDom.findByClass(edit, "privacy-show-online");
	assert.equal(onlineToggle.checked, false);
	const saveButtons = fakeDom.findAllByClass(edit, "button");
	// Save privacy settings is the second button (links first, privacy second).
	saveButtons[saveButtons.length - 1].dispatchEvent("click", fakeDom.createEvent());
	assert.deepEqual(JSON.parse(JSON.stringify(savedPrivacy)), {
		allowMessages: "friends",
		allowComments: "nobody",
		showOnline: false
	});
});
