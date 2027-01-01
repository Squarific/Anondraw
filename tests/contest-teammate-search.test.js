"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const playerDatabasePath = path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js");
const playerserverPath = path.join(root, "src", "server", "playerServer", "playerserver.js");
const accountPath = path.join(root, "src", "client", "src", "scripts", "Account.js");
const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");

function plain(value) {
	return JSON.parse(JSON.stringify(value));
}

function hasClass(node, className) {
	return !!(node && node.classList && typeof node.classList.contains === "function" && node.classList.contains(className));
}

function findByClass(rootNode, className) {
	if (hasClass(rootNode, className)) return rootNode;
	const children = rootNode && rootNode.children ? rootNode.children : [];
	for (const child of children) {
		const found = findByClass(child, className);
		if (found) return found;
	}
	return null;
}

function findAllByClass(rootNode, className, results) {
	results = results || [];
	if (hasClass(rootNode, className)) results.push(rootNode);
	const children = rootNode && rootNode.children ? rootNode.children : [];
	for (const child of children) findAllByClass(child, className, results);
	return results;
}

function createStorage(initial) {
	const store = Object.assign({}, initial || {});
	return {
		getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
		setItem: function (key, value) { store[key] = String(value); },
		removeItem: function (key) { delete store[key]; }
	};
}

function loadAccount() {
	const sandbox = {
		console: console,
		localStorage: createStorage(),
		setInterval: function () { return 1; },
		clearInterval: function () {},
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		Date: Date,
		Math: Math,
		JSON: JSON,
		isFinite: isFinite,
		parseInt: parseInt,
		parseFloat: parseFloat
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(accountPath, "utf8"), sandbox, { filename: accountPath });
	const account = Object.create(sandbox.Account.prototype);
	account.uKey = "test-key";
	return account;
}

function loadDrawTogetherWithDom() {
	const document = fakeDom.createDocument();
	const timers = [];
	let nextTimerId = 1;
	const window = {
		location: { origin: "https://example.test", href: "https://example.test/", search: "", hash: "", pathname: "/" },
		history: { replaceState: function () {} },
		addEventListener: function () {},
		confirm: function () { return true; },
		matchMedia: function () { return { matches: false }; }
	};
	const sandbox = {
		console: console,
		document: document,
		window: window,
		location: window.location,
		history: window.history,
		localStorage: createStorage(),
		sessionStorage: createStorage(),
		setTimeout: function (callback, delay) {
			const id = nextTimerId++;
			timers.push({ id: id, callback: callback, delay: delay, cleared: false });
			return id;
		},
		clearTimeout: function (id) {
			for (const timer of timers) if (timer.id === id) timer.cleared = true;
		},
		setInterval: function () { return 1; },
		clearInterval: function () {},
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		ga: function () {},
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
		encodeURIComponent: encodeURIComponent,
		decodeURIComponent: decodeURIComponent
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	return {
		DrawTogether: sandbox.DrawTogether,
		document: document,
		window: window,
		flushTimers: function () {
			const pending = timers.filter(function (timer) { return !timer.cleared; });
			timers.length = 0;
			for (const timer of pending) timer.callback();
		}
	};
}

function createPlayerDatabase(handler) {
	const PlayerDatabase = require(playerDatabasePath);
	const calls = [];
	const db = {
		query: function (sql, args, callback) {
			calls.push({ sql: sql, args: args });
			handler(sql, args, callback);
		}
	};
	return { pd: new PlayerDatabase(db), calls: calls };
}

function createContestHarness() {
	const loaded = loadDrawTogetherWithDom();
	const dt = Object.create(loaded.DrawTogether.prototype);
	dt.account = {
		id: 1,
		uKey: "test-key",
		getProfileData: function (id, callback) {
			callback(null, { profile: { id: id, last_username: "Owner" } });
		},
		getTeammateSuggestions: function (callback) {
			suggestionCallbacks.push(callback);
		},
		searchUsers: function (query, callback, options) {
			searchCalls.push({ query: query, callback: callback, options: options });
		},
		enterContest: function () {}
	};
	const suggestionCallbacks = [];
	const searchCalls = [];
	dt.playerList = [
		{ userid: 2, name: "Roomie" },
		{ userid: 1, name: "Owner" },
		{ userid: null, name: "Guest" }
	];
	dt.paint = {
		exportImage: function () { return "data:image/png;base64,abc"; }
	};
	let windowNode = null;
	dt.gui = {
		createWindow: function () {
			windowNode = loaded.document.createElement("div");
			return windowNode;
		}
	};
	dt.enterTheContest([0, 0], [10, 10]);
	return {
		dt: dt,
		root: windowNode,
		document: loaded.document,
		flushTimers: loaded.flushTimers,
		suggestionCallbacks: suggestionCallbacks,
		searchCalls: searchCalls
	};
}

test("searchUsersPage pages results, ranks names and returns only public fields", function () {
	const { pd, calls } = createPlayerDatabase(function (sql, args, callback) {
		callback(null, [
			{ id: 1, last_username: "Alice", reputation: "12", email: "private@example.test" },
			{ id: 2, last_username: "Alicia", reputation: 4 },
			{ id: 3, last_username: "Alina", reputation: 8 }
		]);
	});

	let page = null;
	pd.searchUsersPage("ali", 2, 5, function (err, result) {
		assert.equal(err, null);
		page = result;
	});
	assert.deepEqual(plain(page), {
		users: [
			{ id: 1, last_username: "Alice", reputation: 12 },
			{ id: 2, last_username: "Alicia", reputation: 4 }
		],
		hasMore: true
	});
	assert.equal(Object.prototype.hasOwnProperty.call(page.users[0], "email"), false);
	assert.match(calls[0].sql, /LOCATE\(\?, u\.last_username\) = 1/);
	assert.match(calls[0].sql, /MAX\(u\.last_online\)/);
	assert.match(calls[0].sql, /LIMIT \? OFFSET \?/);
	assert.deepEqual(plain(calls[0].args), ["ali", "ali", "ali", 3, 5]);

	pd.searchUsersPage("", 10, 0, function (err, result) {
		assert.equal(result.hasMore, false);
		assert.equal(result.users.length, 3);
	});
	assert.match(calls[1].sql, /ORDER BY reputation DESC, u\.last_username ASC, u\.id ASC/);
	assert.deepEqual(plain(calls[1].args), [11, 0]);
});

test("legacy searchUsers still returns an array and numeric IDs resolve directly", function () {
	const { pd } = createPlayerDatabase(function (sql, args, callback) {
		if (sql.indexOf("WHERE u.id = ?") !== -1) {
			callback(null, args[0] === 123
				? [{ id: 123, last_username: "NumberOne", reputation: "7" }]
				: []);
			return;
		}
		callback(null, [{ id: 2, last_username: "Bob", reputation: 1 }]);
	});

	let legacy = null;
	pd.searchUsers("bo", 10, function (err, rows) { legacy = rows; });
	assert.deepEqual(plain(legacy), [{ id: 2, last_username: "Bob", reputation: 1 }]);

	let found = "pending";
	pd.getUserSearchResult("123", function (err, user) { found = user; });
	assert.deepEqual(plain(found), { id: 123, last_username: "NumberOne", reputation: 7 });

	let missing = "pending";
	pd.getUserSearchResult(999, function (err, user) { missing = user; });
	assert.equal(missing, null);
});

test("teammate suggestions return de-duplicated-group inputs without private fields", function () {
	const calls = [];
	const { pd } = createPlayerDatabase(function (sql, args, callback) {
		calls.push({ sql: sql, args: args });
		if (sql.indexOf("FROM friendlist") !== -1) {
			callback(null, [
				{ id: 2, last_username: "Friend", email: "private@example.test" },
				{ id: 3, last_username: "FriendTwo" }
			]);
		} else if (sql.indexOf("FROM members me") !== -1) {
			callback(null, [{ id: 4, last_username: "FormerTeammate" }]);
		} else {
			callback(null, [{ id: 5, last_username: "ActiveUser" }]);
		}
	});

	let result = null;
	pd.getTeammateSuggestions(1, 8, function (err, data) {
		assert.equal(err, null);
		result = data;
	});
	assert.deepEqual(plain(result), {
		friends: [
			{ id: 2, last_username: "Friend" },
			{ id: 3, last_username: "FriendTwo" }
		],
		previousTeammates: [{ id: 4, last_username: "FormerTeammate" }],
		recentlyActive: [{ id: 5, last_username: "ActiveUser" }]
	});
	assert.equal(Object.prototype.hasOwnProperty.call(result.friends[0], "email"), false);
	assert.match(calls[0].sql, /FROM friendlist/);
	assert.match(calls[1].sql, /FROM members me JOIN teams t/);
	assert.match(calls[1].sql, /ORDER BY latestTeamId DESC/);
	assert.match(calls[2].sql, /last_online IS NOT NULL/);
	assert.deepEqual(calls.map(function (call) { return plain(call.args); }), [[1, 8], [1, 1, 8], [1, 8]]);
});

test("account search and teammate suggestion helpers send pagination and auth parameters", function () {
	const account = loadAccount();
	const calls = [];
	account.request = function (pathname, params, callback) {
		calls.push({ pathname: pathname, params: params });
		callback(null, {});
	};
	account.parseData = function (callback, data) { callback(null, data); };

	account.searchUsers("ali", function () {}, { limit: 10, offset: 20 });
	assert.deepEqual(plain(calls[0]), {
		pathname: "/searchusers",
		params: { uKey: "test-key", query: "ali", limit: 10, offset: 20 }
	});
	account.searchUsers("ali", function () {}, 25);
	assert.deepEqual(plain(calls[1].params), { uKey: "test-key", query: "ali", limit: 25 });
	account.getTeammateSuggestions(function () {}, 6);
	assert.deepEqual(plain(calls[2]), {
		pathname: "/teammatesuggestions",
		params: { uKey: "test-key", limit: 6 }
	});
});

test("contextual teammate groups prioritize room, friends, previous and recent without duplicates", function () {
	const loaded = loadDrawTogetherWithDom();
	const dt = Object.create(loaded.DrawTogether.prototype);
	dt.account = { id: 1 };
	dt.playerList = [
		{ userid: 2, name: "Roomie" },
		{ userid: 1, name: "Owner" },
		{ userid: 3, name: "Friend" },
		{ userid: null, name: "Guest" }
	];
	const groups = dt.getContestTeammateGroups({
		friends: [{ id: 3, last_username: "Friend" }, { id: 4, last_username: "FriendTwo" }],
		previousTeammates: [{ id: 5, last_username: "Former" }, { id: 3, last_username: "Friend" }],
		recentlyActive: [{ id: 6, last_username: "Active" }, { id: 4, last_username: "FriendTwo" }]
	}, { 5: true });

	assert.deepEqual(plain(groups), [
		{ key: "room", label: "In this room", users: [{ id: 2, last_username: "Roomie" }, { id: 3, last_username: "Friend" }] },
		{ key: "friends", label: "Friends", users: [{ id: 4, last_username: "FriendTwo" }] },
		{ key: "recent", label: "Recently active", users: [{ id: 6, last_username: "Active" }] }
	]);
});

test("contest picker shows contextual groups, searches by ID, handles stale responses, keyboard and load more", function () {
	const harness = createContestHarness();
	const rootNode = harness.root;
	const input = findByClass(rootNode, "contest-user-search");
	const status = findByClass(rootNode, "contest-user-search-status");
	const selected = findByClass(rootNode, "contest-selected-members");
	assert.equal(input.getAttribute("role"), "combobox");
	assert.equal(input.getAttribute("aria-controls"), "contest-user-suggestions");
	assert.equal(findByClass(rootNode, "contest-user-suggestions").getAttribute("role"), "listbox");
	assert.match(status.textContent, /Loading suggestions/);
	assert.equal(harness.suggestionCallbacks.length, 1);

	harness.suggestionCallbacks.shift()(null, {
		friends: [{ id: 3, last_username: "Friend" }],
		previousTeammates: [{ id: 4, last_username: "Former" }],
		recentlyActive: [{ id: 5, last_username: "Active" }]
	});
	assert.match(status.textContent, /Suggested teammates/);
	assert.equal(findAllByClass(rootNode, "contest-user-suggestion-group").length, 4);
	let options = findAllByClass(rootNode, "contest-user-suggestion");
	assert.equal(options.length, 4);
	assert.match(options[0].textContent, /Roomie/);
	assert.match(options[0].textContent, /#2/);
	assert.equal(findByClass(options[0], "contest-user-suggestion-id").textContent, "#2");

	// Selecting a contextual teammate excludes it from future suggestion groups.
	options[0].dispatchEvent("click", fakeDom.createEvent());
	assert.match(selected.textContent, /Roomie \(#2\)/);
	assert.equal(findAllByClass(rootNode, "contest-user-suggestion").length, 3);

	// Search is debounced, then filtered to the latest query and latest response.
	input.value = "ali";
	input.dispatchEvent("input", fakeDom.createEvent());
	assert.match(status.textContent, /Searching users/);
	assert.equal(harness.searchCalls.length, 0);
	harness.flushTimers();
	assert.equal(harness.searchCalls.length, 1);
	assert.deepEqual(plain(harness.searchCalls[0].options), { limit: 10, offset: 0 });
	const staleCallback = harness.searchCalls[0].callback;

	input.value = "bo";
	input.dispatchEvent("input", fakeDom.createEvent());
	harness.flushTimers();
	assert.equal(harness.searchCalls.length, 2);
	assert.equal(harness.searchCalls[1].query, "bo");
	staleCallback(null, { users: [{ id: 9, last_username: "Alice" }], hasMore: false });
	assert.equal(rootNode.textContent.indexOf("Alice"), -1, "stale search response must be ignored");

	harness.searchCalls[1].callback(null, {
		users: [
			{ id: 10, last_username: "Bob" },
			{ id: 1, last_username: "Owner" },
			{ id: 2, last_username: "Roomie" }
		],
		hasMore: true
	});
	options = findAllByClass(rootNode, "contest-user-suggestion");
	assert.equal(options.length, 1);
	assert.match(options[0].textContent, /Bob/);
	assert.match(options[0].textContent, /#10/);
	const loadMore = findByClass(rootNode, "contest-user-load-more");
	assert.ok(loadMore);

	loadMore.dispatchEvent("click", fakeDom.createEvent());
	assert.equal(harness.searchCalls.length, 3);
	assert.equal(harness.searchCalls[2].query, "bo");
	assert.deepEqual(plain(harness.searchCalls[2].options), { limit: 10, offset: 3 });
	harness.searchCalls[2].callback(null, {
		users: [{ id: 11, last_username: "Bobby" }],
		hasMore: false
	});
	assert.equal(findAllByClass(rootNode, "contest-user-suggestion").length, 2);
	assert.equal(findByClass(rootNode, "contest-user-load-more"), null);

	// Arrow navigation + Enter selects a result.
	input.dispatchEvent("keydown", fakeDom.createEvent({ key: "ArrowDown" }));
	options = findAllByClass(rootNode, "contest-user-suggestion");
	assert.equal(options[0].classList.contains("active"), true);
	assert.equal(options[0].getAttribute("aria-selected"), "true");
	assert.equal(input.getAttribute("aria-activedescendant"), options[0].id);
	input.dispatchEvent("keydown", fakeDom.createEvent({ key: "Enter" }));
	assert.match(selected.textContent, /Bob \(#10\)/);
	assert.equal(input.value, "");

	// Numeric ID queries bypass the minimum name length.
	input.value = "#42";
	input.dispatchEvent("input", fakeDom.createEvent());
	harness.flushTimers();
	assert.equal(harness.searchCalls[3].query, "#42");
	harness.searchCalls[3].callback(null, {
		users: [{ id: 42, last_username: "Answer" }],
		hasMore: false
	});
	assert.match(findByClass(rootNode, "contest-user-suggestion").textContent, /#42/);
});

test("contest search errors, short queries and empty results show clear status text", function () {
	const harness = createContestHarness();
	const rootNode = harness.root;
	const input = findByClass(rootNode, "contest-user-search");
	const status = findByClass(rootNode, "contest-user-search-status");
	harness.suggestionCallbacks.shift()(null, {});

	input.value = "a";
	input.dispatchEvent("input", fakeDom.createEvent());
	assert.match(status.textContent, /at least 2 characters or an account ID/);

	input.value = "zz";
	input.dispatchEvent("input", fakeDom.createEvent());
	harness.flushTimers();
	harness.searchCalls[0].callback("Too many user search requests.");
	assert.equal(status.classList.contains("error"), true);
	assert.match(status.textContent, /Too many user search requests/);

	input.value = "none";
	input.dispatchEvent("input", fakeDom.createEvent());
	harness.flushTimers();
	harness.searchCalls[1].callback(null, { users: [], hasMore: false });
	assert.equal(status.classList.contains("error"), false);
	assert.match(status.textContent, /No users matched your search/);
});

test("search routes are rate-limited, paginated and suggestions require authentication", function () {
	const server = fs.readFileSync(playerserverPath, "utf8");
	assert.match(server, /var userSearchLimiter = new RateLimiter/);
	assert.match(server, /pathname == "\/searchusers"[\s\S]*?enforceRateLimit\(req, res, userSearchLimiter/);
	assert.match(server, /pathname == "\/searchusers"[\s\S]*?getUserSearchResult\(searchUserId/);
	assert.match(server, /pathname == "\/searchusers"[\s\S]*?searchUsersPage\(searchQuery, searchLimit, searchOffset/);
	assert.match(server, /pathname == "\/teammatesuggestions"[\s\S]*?sessions\.getUser\("uKey", parsedUrl\.query\.uKey\)/);
	assert.match(server, /pathname == "\/teammatesuggestions"[\s\S]*?getTeammateSuggestions\(suggestionUser\.id/);

	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "gui.css"), "utf8");
	assert.match(css, /\.contestwindow \.contest-user-suggestion \{[\s\S]*?display:flex/);
	assert.match(css, /\.contestwindow \.contest-user-suggestion-group \{/);
	assert.match(css, /\.contestwindow \.contest-user-search-status\.error \{/);
});

