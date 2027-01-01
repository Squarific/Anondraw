"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");

function createStorage(initial) {
	const store = Object.assign({}, initial || {});
	return {
		getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
		setItem: function (key, value) { store[key] = String(value); },
		removeItem: function (key) { delete store[key]; }
	};
}

function loadScripts(relativePaths, extraGlobals) {
	const document = fakeDom.createDocument();
	const location = {
		pathname: "/",
		search: "",
		hash: "",
		href: "https://example.test/",
		origin: "https://example.test"
	};
	const historyCalls = [];
	const history = {
		replaceState: function (state, title, url) {
			historyCalls.push(url);
			if (typeof url === "string") {
				location.href = "https://example.test" + url;
				const hashIndex = url.indexOf("#");
				const queryIndex = url.indexOf("?");
				location.search = queryIndex === -1 ? "" : url.slice(queryIndex, hashIndex === -1 ? undefined : hashIndex);
				location.hash = hashIndex === -1 ? "" : url.slice(hashIndex);
				const pathEnd = queryIndex === -1 ? (hashIndex === -1 ? url.length : hashIndex) : queryIndex;
				location.pathname = url.slice(0, pathEnd) || "/";
			}
		}
	};
	const window = {
		location: location,
		history: history,
		addEventListener: function () {},
		confirm: function () { return true; },
		matchMedia: function () { return { matches: false }; }
	};
	const sandbox = Object.assign({
		console: console,
		document: document,
		window: window,
		location: location,
		history: history,
		localStorage: createStorage(),
		sessionStorage: createStorage(),
		URLSearchParams: URLSearchParams,
		encodeURIComponent: encodeURIComponent,
		decodeURIComponent: decodeURIComponent,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: function () { return 1; },
		clearInterval: function () {},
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
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		Audio: function () { this.play = function () {}; },
		ga: function () {}
	}, extraGlobals || {});
	vm.createContext(sandbox);
	for (const relativePath of relativePaths) {
		const filePath = path.join(scriptsRoot, relativePath);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return { sandbox: sandbox, document: document, window: window, location: location, historyCalls: historyCalls };
}

function findByClass(rootNode, className) {
	return fakeDom.findByClass(rootNode, className);
}

function textIncludes(rootNode, text) {
	if (String(rootNode.textContent || "").indexOf(text) !== -1) return true;
	return (rootNode.children || []).some(function (child) { return textIncludes(child, text); });
}

function makeClickEvent() {
	return fakeDom.createEvent();
}

test("top bar renders the cached logged-in state immediately and swaps after login check", function () {
	const loaded = loadScripts(["Views/topBar.js"], { Anondraw: function Anondraw() {} });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	let loginCallback = null;
	let pageLinkUpdates = 0;
	anondraw.account = {
		uKey: "cached-session",
		isLoggedIn: function (callback) { loginCallback = callback; }
	};
	anondraw.router = { updatePageLinks: function () { pageLinkUpdates++; } };

	const bar = anondraw.createTopBar();
	assert.equal(textIncludes(bar, "Open Collab App"), true);
	assert.equal(textIncludes(bar, "Sign up"), false, "authenticated top bar should not flash Sign up");
	assert.equal(textIncludes(bar, "Log in"), false, "authenticated top bar should not flash Log in");
	assert.equal(pageLinkUpdates, 1);

	loginCallback(null, false);
	assert.equal(textIncludes(bar, "Open Collab App"), false);
	assert.equal(textIncludes(bar, "Sign up"), true);
	assert.equal(textIncludes(bar, "Log in"), true);
	assert.equal(pageLinkUpdates, 2);

	// A matching callback must not rebuild the actions DOM again.
	const actions = bar.querySelector(".topbar-actions");
	const firstChild = actions.firstChild;
	loginCallback(null, false);
	assert.equal(actions.firstChild, firstChild);
});

test("user search syncs ?q=, clears the query, and renders avatar initials", function () {
	const loaded = loadScripts(["Views/search.js"], { Anondraw: function Anondraw() {} });
	loaded.location.pathname = "/search";
	loaded.location.search = "?q=ali";
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	const calls = [];
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	anondraw.router = { updatePageLinks: function () {} };
	anondraw.account = {
		searchUsers: function (query, callback, limit) {
			calls.push({ query: query, limit: limit });
			callback(null, {
				users: [
					{ id: 1, last_username: "Alice", reputation: 42 },
					{ id: 2, last_username: "bob", reputation: 3 }
				]
			});
		}
	};

	const page = anondraw.createUserSearchPage();
	assert.equal(findByClass(page, "user-search-page").tagName, "MAIN");
	const input = findByClass(page, "user-search-input");
	const clear = findByClass(page, "user-search-clear");
	const items = fakeDom.findAllByClass(page, "user-search-item");
	assert.equal(input.value, "ali");
	assert.equal(clear.style.display, "");
	assert.equal(items.length, 2);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].query, "ali");
	assert.equal(calls[0].limit, 25);
	assert.equal(findByClass(items[0], "user-search-avatar").textContent, "A");
	assert.equal(findByClass(items[1], "user-search-avatar").textContent, "B");

	input.value = "bob";
	input.dispatchEvent("input", fakeDom.createEvent());
	clear.dispatchEvent("click", makeClickEvent());
	assert.equal(input.value, "");
	assert.equal(loaded.historyCalls[loaded.historyCalls.length - 1], "/search");
	assert.equal(loaded.document.activeElement, input);
	assert.equal(clear.style.display, "none");
});

function createAnondrawStub() {
	function Anondraw() {}
	Anondraw.prototype.view = {};
	return Anondraw;
}

test("forgot-password confirmation uses corrected copy", function () {
	const loaded = loadScripts(["Views/accountForms.js"], { Anondraw: function Anondraw() {} });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	anondraw.account = { forgot: function (email, callback) { callback(null, {}); } };
	const page = anondraw.createForgotPage();
	const form = page.querySelector("form");
	form.querySelector("input").value = "painter@example.org";
	form.dispatchEvent("submit", fakeDom.createEvent());
	assert.equal(textIncludes(page, "An email has been sent."), true);
	assert.equal(textIncludes(page, "has been send"), false);
});

test("contest page retries errors and shows only phase-appropriate calls to action", function () {
	const loaded = loadScripts(["Views/contest.js"], { Anondraw: createAnondrawStub() });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.view = loaded.sandbox.Anondraw.prototype.view;
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	let attempts = 0;
	anondraw.account = {
		getContest: function (callback) {
			attempts++;
			if (attempts === 1) {
				callback("Could not load contest.");
				return;
			}
			callback(null, {
				contest: {
					theme: "Robots",
					phase: "entry",
					entryStart: "2026-12-01T00:00:00Z",
					entryEnd: "2026-12-21T23:59:59Z",
					votingStart: "2026-12-22T00:00:00Z",
					votingEnd: "2026-12-27T23:59:59Z"
				},
				winners: []
			});
		}
	};

	const page = anondraw.createContestFeed();
	const errorCard = findByClass(page, "error-state");
	assert.ok(errorCard);
	assert.equal(textIncludes(errorCard, "Could not load contest."), true);
	const retry = errorCard.querySelector("button");
	assert.ok(retry);
	retry.dispatchEvent("click", makeClickEvent());
	assert.equal(attempts, 2);
	assert.equal(textIncludes(page, "Enter this month's contest in the collab tool"), true);
	assert.equal(textIncludes(page, "Vote for this month's entries"), false);

	const voting = anondraw.view.contest.createInfo.call(anondraw, {
		theme: "Robots",
		phase: "voting",
		entryStart: "2026-12-01T00:00:00Z",
		entryEnd: "2026-12-21T23:59:59Z",
		votingStart: "2026-12-22T00:00:00Z",
		votingEnd: "2026-12-27T23:59:59Z"
	});
	assert.equal(textIncludes(voting, "Enter this month's contest"), false);
	assert.equal(textIncludes(voting, "Vote for this month's entries"), true);

	const finalized = anondraw.view.contest.createInfo.call(anondraw, {
		theme: "Robots",
		phase: "finalized",
		entryStart: "2026-12-01T00:00:00Z",
		entryEnd: "2026-12-21T23:59:59Z",
		votingStart: "2026-12-22T00:00:00Z",
		votingEnd: "2026-12-27T23:59:59Z"
	});
	assert.equal(textIncludes(finalized, "Enter this month's contest"), false);
	assert.equal(textIncludes(finalized, "Vote for this month's entries"), false);
	assert.equal(textIncludes(finalized, "Winners are announced below."), true);
});

test("vote page uses real buttons, handles errors, and shows empty/completion states", function () {
	const loaded = loadScripts(["Views/vote.js"], { Anondraw: createAnondrawStub() });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.view = loaded.sandbox.Anondraw.prototype.view;
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	anondraw.router = { navigate: function () {} };
	anondraw.getUserImageUrl = function (image) { return "https://images.test/" + image; };
	const voted = [];
	anondraw.account = {
		getContestEntries: function (callback) {
			callback(null, {
				entries: [
					{ image: "sunset.png", name: "Sunset" },
					{ image: "robot.png", name: "Robot" }
				]
			});
		},
		vote: function (image, callback) {
			voted.push(image);
			if (image === "robot.png") {
				callback("Already voted");
				return;
			}
			callback(null, {});
		}
	};

	const page = anondraw.createVotePage();
	const entries = fakeDom.findAllByClass(page, "entry");
	assert.equal(entries.length, 2);
	const button = entries[0].querySelector("button");
	assert.equal(button.tagName, "BUTTON");
	assert.equal(button.type, "button");
	assert.equal(entries[0].querySelector("img").alt, "Contest entry: Sunset");

	button.dispatchEvent("click", makeClickEvent());
	assert.deepEqual(voted, ["sunset.png"]);
	assert.equal(fakeDom.findAllByClass(page, "entry").length, 1);
	assert.equal(textIncludes(page, "Your vote was recorded."), true);

	const secondButton = fakeDom.findAllByClass(page, "entry")[0].querySelector("button");
	secondButton.dispatchEvent("click", makeClickEvent());
	assert.equal(textIncludes(page, "Already voted"), true);
	assert.equal(fakeDom.findAllByClass(page, "entry").length, 1);
	assert.equal(secondButton.disabled, false);

	// Empty and error responses both get friendly, accessible states.
	const emptyLoaded = loadScripts(["Views/vote.js"], { Anondraw: createAnondrawStub() });
	const emptyAnondraw = Object.create(emptyLoaded.sandbox.Anondraw.prototype);
	emptyAnondraw.view = emptyLoaded.sandbox.Anondraw.prototype.view;
	emptyAnondraw.createTopBar = function () { return emptyLoaded.document.createElement("div"); };
	emptyAnondraw.getUserImageUrl = function (image) { return "https://images.test/" + image; };
	emptyAnondraw.account = { getContestEntries: function (callback) { callback(null, { entries: [] }); } };
	const emptyPage = emptyAnondraw.createVotePage();
	assert.equal(textIncludes(emptyPage, "No entries are waiting for your vote right now."), true);

	const errorAnondraw = Object.create(emptyLoaded.sandbox.Anondraw.prototype);
	errorAnondraw.view = emptyLoaded.sandbox.Anondraw.prototype.view;
	errorAnondraw.createTopBar = function () { return emptyLoaded.document.createElement("div"); };
	errorAnondraw.router = { navigate: function () {} };
	errorAnondraw.getUserImageUrl = function (image) { return "https://images.test/" + image; };
	errorAnondraw.account = { getContestEntries: function (callback) { callback("Server unavailable"); } };
	const errorPage = errorAnondraw.createVotePage();
	assert.equal(textIncludes(errorPage, "Server unavailable"), true);
	assert.ok(findByClass(errorPage, "error-state"));
});

test("FAQ preserves intentional keyword copy and external links are safe", function () {
	const loaded = loadScripts(["SeoContent.js", "Views/faq.js"], {
		Anondraw: function Anondraw() {},
		DrawTogether: { getReputationBenefitsText: function () { return "Reputation benefits."; } }
	});
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	const page = anondraw.createFaqPage();
	assert.equal(textIncludes(page, "anondraw"), true);
	assert.equal(textIncludes(page, "drawsomething"), true);
	assert.equal(textIncludes(page, "pictionairy"), true);
	assert.equal(textIncludes(page, "peoples"), true);
	assert.equal(textIncludes(page, "3d party"), true);
	assert.equal(textIncludes(page, "basicly"), true);
	assert.equal(textIncludes(page, "reaosn"), true);
	const links = page.querySelectorAll("a");
	assert.ok(links.length >= 2);
	for (const link of links) {
		assert.match(link.getAttribute("rel") || link.rel || "", /noopener/, "external links should include noopener");
	}
});

test("messages page replaces internal diagnostics with retryable friendly states", function () {
	const loaded = loadScripts(["ProfileLink.js", "Views/messages.js"], { Anondraw: function Anondraw() {} });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.router = { navigate: function () {}, updatePageLinks: function () {} };
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	anondraw.account = { isLoggedIn: function (callback) { callback(null, true); } };
	let listAttempts = 0;
	anondraw.messages = {
		getMessageList: function (callback) {
			listAttempts++;
			if (listAttempts === 1) {
				callback(null, null);
				return;
			}
			callback(null, {
				list: [{ partner: 7, last_username: "Bob", lastMessage: "Hello", isRead: true }]
			});
		},
		getMessages: function (partner, before, callback) {
			callback(null, { messages: [{ fromId: 7, message: "Hello", send: Date.now() }] });
		},
		sendMessage: function (partner, text, callback) {
			callback(null, {});
		}
	};

	const page = anondraw.createMessagePage();
	assert.equal(textIncludes(page, "An unexpected error occured"), false);
	assert.equal(textIncludes(page, "NO DATA OR DATA CONTAINED"), false);
	const error = findByClass(page, "error-state");
	assert.ok(error);
	assert.equal(textIncludes(error, "Could not load your conversations"), true);
	error.querySelector("button").dispatchEvent("click", makeClickEvent());
	assert.equal(listAttempts, 2);
	assert.ok(findByClass(page, "conversation-item"));

	findByClass(page, "conversation-item").dispatchEvent("click", makeClickEvent());
	const messageContainer = findByClass(page, "messageContainer");
	assert.ok(messageContainer);
	assert.equal(findByClass(messageContainer, "message-time") !== null, true);
	const sendButton = findByClass(page, "conversation-send-button");
	assert.equal(sendButton.tagName, "BUTTON");
	assert.equal(sendButton.type, "button");
	const input = findByClass(page, "conversation-input-row").querySelector("input");
	input.value = "Hi Bob";
	sendButton.dispatchEvent("click", makeClickEvent());
	assert.equal(textIncludes(messageContainer, "Hi Bob"), true);
});

test("profile errors are friendly and profile refreshes in place without a /404 detour", function () {
	const loaded = loadScripts(["Views/profile.js"], { Anondraw: function Anondraw() {} });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.router = { navigate: function () {}, updatePageLinks: function () {} };
	anondraw.account = {
		getProfileData: function (userid, callback) { callback("Profile unavailable"); }
	};
	let done = false;
	const content = loaded.document.createElement("div");
	content.className = "profile";
	anondraw.createProfile("42", content, function () { done = true; });
	assert.equal(done, true);
	assert.ok(findByClass(content, "error-state"));
	assert.equal(textIncludes(content, "Profile unavailable"), true);
	assert.equal(content.querySelectorAll("a").length, 2);

	const refreshHost = loaded.document.createElement("div");
	const profileContent = refreshHost.appendChild(loaded.document.createElement("div"));
	profileContent.className = "profile";
	profileContent.appendChild(loaded.document.createElement("div"));
	refreshHost.scrollTop = 240;
	const refreshCalls = [];
	anondraw.sideMenu = { content: refreshHost };
	anondraw.createProfile = function (userid, container, callback) {
		refreshCalls.push({ userid: userid, container: container });
		container.appendChild(loaded.document.createElement("div"));
		callback();
	};
	anondraw.refreshProfileView("42");
	assert.equal(refreshCalls.length, 1);
	assert.equal(refreshCalls[0].userid, "42");
	assert.equal(refreshHost.scrollTop, 240);
	const profileSource = fs.readFileSync(path.join(scriptsRoot, "Views", "profile.js"), "utf8");
	assert.equal(profileSource.indexOf('router.navigate("/404")'), -1);
});

test("Gui windows restore focus and only the top window closes on Escape", function () {
	const loaded = loadScripts(["Gui.js"]);
	const container = loaded.document.createElement("div");
	loaded.document.body.appendChild(container);
	const previousFocus = loaded.document.body.appendChild(loaded.document.createElement("button"));
	previousFocus.focus();
	assert.equal(loaded.document.activeElement, previousFocus);
	const gui = new loaded.sandbox.Gui(container);
	const first = gui.createWindow({ title: "First" });
	assert.equal(loaded.document.activeElement, first, "opening a dialog should move focus into it");
	const second = gui.createWindow({ title: "Second" });
	assert.equal(first.getAttribute("role"), "dialog");
	assert.equal(first.getAttribute("aria-label"), "First");
	assert.equal(second.getAttribute("role"), "dialog");
	assert.equal(loaded.document.activeElement, second);

	const escape = fakeDom.createEvent({ keyCode: 27, key: "Escape" });
	loaded.document.dispatchDocumentEvent("keydown", escape);
	assert.equal(second.parentNode, null);
	assert.equal(first.parentNode, container);
	assert.equal(loaded.document.activeElement, first);

	const escapeAgain = fakeDom.createEvent({ keyCode: 27, key: "Escape" });
	loaded.document.dispatchDocumentEvent("keydown", escapeAgain);
	assert.equal(first.parentNode, null);
	assert.equal(loaded.document.activeElement, previousFocus);

	let modalCloseCount = 0;
	const modal = gui.createWindow({
		title: "Modal",
		isModal: true,
		onclose: function (ctx) {
			modalCloseCount++;
			ctx.hidden = true;
		}
	});
	assert.equal(modal.getAttribute("aria-modal"), "true");
	const modalClose = findByClass(modal, "close");
	modalClose.dispatchEvent("click", makeClickEvent());
	assert.equal(modalCloseCount, 1);
	assert.equal(modal.hidden, true);
	modal.hidden = false;
	modalClose.dispatchEvent("click", makeClickEvent());
	assert.equal(modalCloseCount, 2, "modal windows should be closable again after reopening");

	const source = fs.readFileSync(path.join(scriptsRoot, "Gui.js"), "utf8");
	assert.equal(source.indexOf('addEventListener("keydown"') !== -1, true);
});

test("chat uses a button send control, keyboard emote navigation, and jump-to-latest", function () {
	const loaded = loadScripts(["Chat.js"]);
	const container = loaded.document.createElement("div");
	const chat = new loaded.sandbox.Chat(container, function () {}, {
		getBoolean: function () { return false; }
	}, { smile: "smile.png" });

	const sendButton = findByClass(chat.inputContainerDom, "button-small");
	assert.equal(sendButton.tagName, "BUTTON");
	assert.equal(sendButton.type, "button");
	assert.equal(chat.messagesDom.getAttribute("role"), "log");

	chat.openEmotePicker();
	assert.equal(chat.isEmotePickerOpen(), true);
	const searchEscape = fakeDom.createEvent({ keyCode: 27, key: "Escape" });
	chat.emoteSearchInput.dispatchEvent("keydown", searchEscape);
	assert.equal(chat.isEmotePickerOpen(), false);
	assert.equal(loaded.document.activeElement, chat.input);

	chat.openEmotePicker();
	const firstOption = chat.getEmoteOptionButtons()[0];
	assert.ok(firstOption);
	const arrowDown = fakeDom.createEvent({ keyCode: 40, key: "ArrowDown" });
	chat.emoteSearchInput.dispatchEvent("keydown", arrowDown);
	assert.equal(loaded.document.activeElement, firstOption);
	assert.equal(firstOption.getAttribute("aria-selected"), "true");
	const optionEscape = fakeDom.createEvent({ keyCode: 27, key: "Escape" });
	chat.emotePickerList.dispatchEvent("keydown", optionEscape);
	assert.equal(chat.isEmotePickerOpen(), false);
	assert.equal(loaded.document.activeElement, chat.input);

	chat.messagesDom.scrollHeight = 1000;
	chat.messagesDom.clientHeight = 100;
	chat.messagesDom.scrollTop = 0;
	assert.equal(chat.isChatNearBottom(), false);
	chat.showJumpToLatest();
	assert.equal(chat.jumpButton.style.display, "");
	chat.scrollChat();
	assert.equal(chat.jumpButton.style.display, "none");
	chat.messagesDom.scrollTop = 0;
	chat.addMessage("SERVER", "A new message", undefined, undefined, true);
	assert.equal(chat.jumpButton.style.display, "");
});

test("private chat windows expose a send button and timestamps", function () {
	const loaded = loadScripts(["ProfileLink.js", "PrivateChats.js"]);
	const chats = Object.create(loaded.sandbox.PrivateChats.prototype);
	const win = loaded.document.createElement("div");
	loaded.document.body.appendChild(win);
	win.messageContainer = win.appendChild(loaded.document.createElement("div"));
	chats.windows = { 7: win };
	let sent = null;
	chats.messages = {
		sendMessage: function (userId, text, callback) {
			sent = { userId: userId, text: text };
			callback(null, {});
		}
	};
	loaded.sandbox.PrivateChats.prototype.setupInput.call(chats, 7);
	const input = findByClass(win, "pm-input-row").querySelector("input");
	const button = findByClass(win, "pm-send-button");
	assert.equal(button.tagName, "BUTTON");
	input.value = "Hello";
	button.dispatchEvent("click", makeClickEvent());
	assert.deepEqual(sent, { userId: 7, text: "Hello" });
	assert.equal(findByClass(win.messageContainer, "message-time") !== null, true);
	assert.equal(button.disabled, false);
});

test("player list actions are labelled buttons instead of bare icon spans", function () {
	const loaded = loadScripts(["ProfileLink.js", "DrawTogether.js"]);
	const dt = Object.create(loaded.sandbox.DrawTogether.prototype);
	dt.router = { navigate: function () {} };
	dt.reputation = 500;
	dt.account = { isAdmin: function () { return true; } };
	dt._forceFollow = null;
	dt.moveQueue = [];
	dt.pms = { createChatWindow: function () {} };
	dt.getDisplayName = function (player) { return player.name; };
	dt.formatClientVersion = function () { return "Not reported"; };
	dt.upvotePlayer = function () {};
	dt.kickban = function () {};
	dt.moveScreenTo = function () {};
	dt.updatePlayerList = function () {};
	dt.recentDrawings = null;

	const row = dt.createPlayerDom({ id: "socket-1", userid: 42, name: "Alice" });
	const follow = findByClass(row, "drawtogether-follow-button");
	const upvote = findByClass(row, "drawtogether-upvote-button");
	const kickban = findByClass(row, "drawtogether-kickban-button");
	const profile = findByClass(row, "drawtogether-profile-button");
	for (const element of [follow, upvote, kickban, profile]) {
		assert.ok(element);
		assert.equal(element.getAttribute("aria-label").length > 0, true);
	}
	assert.equal(follow.tagName, "BUTTON");
	assert.equal(follow.type, "button");
	assert.equal(upvote.tagName, "BUTTON");
	assert.equal(kickban.tagName, "BUTTON");
	assert.match(upvote.getAttribute("aria-label"), /Upvote Alice/);
	assert.match(kickban.getAttribute("aria-label"), /Ban Alice/);
	assert.equal(profile.tagName, "A");
	assert.match(profile.getAttribute("aria-label"), /Open profile for Alice/);
});

test("Brightfox plugin cards use a real details button and handle broken cover images", function () {
	const loaded = loadScripts(["libraries/Brightfox.min.js"]);
	const container = loaded.document.createElement("div");
	let opened = null;
	const card = loaded.sandbox.pluginAppendCard(container, {
		uuid: "plugin-uuid",
		useruuid: "owner-uuid",
		name: "Test Mod",
		description: "A helpful test mod.",
		kind: "mod",
		category: "drawing",
		tags: ["test"],
		image: "/plugin-images/test-mod.png",
		upvotes: 2,
		upvoted: false
	}, function (plugin) { opened = plugin; }, { url: "https://mods.test", useruuid: "viewer-uuid" });
	const openButton = findByClass(card, "plugin-card-open");
	assert.equal(openButton.tagName, "BUTTON");
	assert.equal(openButton.type, "button");
	openButton.dispatchEvent("click", makeClickEvent());
	assert.equal(opened.uuid, "plugin-uuid");

	const image = fakeDom.findAllByClass(card, "plugin-card-image").filter(function (node) { return node.tagName === "IMG"; })[0];
	const fallback = findByClass(card, "plugin-card-image-fallback");
	assert.ok(image);
	assert.ok(fallback);
	assert.equal(fallback.style.display, "none");
	image.dispatchEvent("error", fakeDom.createEvent());
	assert.equal(image.style.display, "none");
	assert.equal(fallback.style.display, "");
});

test("feed destructive confirmations use the in-app prompt when available", function () {
	const loaded = loadScripts(["Views/publicfeed.js"], { Anondraw: function Anondraw() {} });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	const prompts = [];
	anondraw.gui = {
		prompt: function (message, options, callback) {
			prompts.push({ message: message, options: options });
			callback("Cancel");
			callback("Delete");
		}
	};
	let calls = 0;
	anondraw.confirmAction("Delete this post?", "Delete", function () { calls++; });
	assert.equal(prompts.length, 1);
	assert.equal(Array.from(prompts[0].options).join(","), "Delete,Cancel");
	assert.equal(calls, 1);
});

test("all-entries page has friendly loading/error/empty states and safe entry images", function () {
	const loaded = loadScripts(["Views/allentries.js"], { Anondraw: createAnondrawStub() });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.view = loaded.sandbox.Anondraw.prototype.view;
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	anondraw.getUserImageUrl = function (image) { return "https://images.test/" + image; };
	let attempts = 0;
	anondraw.account = {
		getAllEntries: function (params, callback) {
			attempts++;
			if (attempts === 1) {
				callback("Could not load entries.");
				return;
			}
			callback(null, {
				entries: [{
					image: "entry.png",
					name: "Robots",
					rank: 1,
					members: [
						{ name: "Alice", social: "https://example.test/alice" },
						{ name: "Bob" }
					]
				}]
			});
		}
	};
	const page = anondraw.createAllEntriesPage({ month: 1, year: 2026 });
	assert.equal(attempts, 1);
	const error = findByClass(page, "error-state");
	assert.ok(error);
	assert.equal(textIncludes(error, "Could not load entries."), true);
	error.querySelector("button").dispatchEvent("click", makeClickEvent());
	assert.equal(attempts, 2);
	assert.equal(textIncludes(page, "January 2026"), true);
	const image = page.querySelector("img");
	assert.equal(image.alt, "Contest entry: Robots");
	assert.equal(image.loading, "lazy");
	const links = page.querySelectorAll("a");
	assert.ok(links.length >= 2);
	assert.equal(links[0].rel || links[0].getAttribute("rel"), "noopener noreferrer");
	assert.equal(links[1].rel || links[1].getAttribute("rel"), "noopener noreferrer");

	const emptyHost = loaded.document.createElement("div");
	anondraw.view.allentries.createContestEntries.call(anondraw, emptyHost, { month: 2, year: 2026 }, null, { entries: [] }, null);
	assert.equal(textIncludes(emptyHost, "No contest entries were submitted for February 2026."), true);
	assert.ok(findByClass(emptyHost, "empty-state"));
});

test("feed composer and comment controls support keyboard submit and empty-state disabling", function () {
	const loaded = loadScripts(["Views/publicfeed.js"], { Anondraw: createAnondrawStub() });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	anondraw.router = { updatePageLinks: function () {} };
	const created = [];
	let feedLoads = 0;
	anondraw.account = {
		uKey: "session",
		getFeed: function (options, callback) {
			feedLoads++;
			callback(null, { posts: [], hasMore: false });
		},
		createPost: function (text, callback) {
			created.push(text);
			callback(null, {});
		}
	};
	const page = anondraw.createFeedPage({ title: "Feed", initialScope: "public" });
	assert.equal(findByClass(page, "feedpage").tagName, "MAIN");
	const composer = findByClass(page, "feed-composer");
	const textarea = composer.querySelector("textarea");
	const postButton = findByClass(composer, "feed-composer-button");
	assert.equal(postButton.disabled, true);
	textarea.value = "Hello world";
	textarea.dispatchEvent("input", fakeDom.createEvent());
	assert.equal(postButton.disabled, false);
	assert.equal(findByClass(composer, "feed-char-count").textContent, "11 / 4096");
	const ctrlEnter = fakeDom.createEvent({ ctrlKey: true, keyCode: 13, key: "Enter" });
	textarea.dispatchEvent("keydown", ctrlEnter);
	assert.equal(ctrlEnter.defaultPrevented, true);
	assert.deepEqual(Array.from(created), ["Hello world"]);
	assert.equal(textarea.value, "");
	assert.equal(postButton.disabled, true);
	assert.ok(feedLoads >= 2);

	const added = [];
	anondraw.account.getPostComments = function (postid, offset, limit, callback) {
		callback(null, { comments: [], hasMore: false });
	};
	anondraw.account.addComment = function (postid, text, callback) {
		added.push({ postid: postid, text: text });
		callback(null, { comment: { id: 1, userid: 42, last_username: "Alice", created: Date.now(), story: text } });
	};
	const article = anondraw.createFeedPostDom({
		id: 9,
		userid: 42,
		last_username: "Alice",
		created: Date.now(),
		story: "A post",
		liked: false,
		likeCount: 0,
		commentCount: 0,
		isOwner: false
	}, function () {});
	const commentsButton = findByClass(article, "feed-comments-button");
	commentsButton.dispatchEvent("click", makeClickEvent());
	const commentsPanel = findByClass(article, "feed-post-comments");
	const commentTextarea = commentsPanel.querySelector("textarea");
	const actionButtons = fakeDom.findAllByClass(commentsPanel, "feed-action");
	const commentButton = actionButtons.filter(function (button) { return button.textContent === "Comment"; })[0];
	assert.equal(commentButton.disabled, true);
	commentTextarea.value = "Nice!";
	commentTextarea.dispatchEvent("input", fakeDom.createEvent());
	assert.equal(commentButton.disabled, false);
	const commentEnter = fakeDom.createEvent({ metaKey: true, keyCode: 13, key: "Enter" });
	commentTextarea.dispatchEvent("keydown", commentEnter);
	assert.equal(commentEnter.defaultPrevented, true);
	assert.deepEqual(Array.from(added), [{ postid: 9, text: "Nice!" }]);
	assert.equal(commentTextarea.value, "");
	assert.equal(commentButton.disabled, true);
});

test("profile friend removal asks for confirmation before calling the API", function () {
	const loaded = loadScripts(["Views/profile.js"], { Anondraw: function Anondraw() {} });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.router = { updatePageLinks: function () {} };
	let removedId = null;
	anondraw.account = {
		uKey: "session",
		id: 1,
		getFriendList: function (callback) {
			callback(null, { friendlist: [{ id: 2, last_username: "Bob" }] });
		},
		removeFriend: function (friendId, callback) {
			removedId = friendId;
			callback(null, {});
		}
	};
	const pendingConfirmations = [];
	anondraw.confirmAction = function (message, label, callback) {
		pendingConfirmations.push({ message: message, label: label, callback: callback });
	};
	const host = loaded.document.createElement("div");
	anondraw.createProfileFriends({ isSelf: true, id: 1 }, host);
	const removeButton = findByClass(host, "profile-friend-remove");
	removeButton.dispatchEvent("click", makeClickEvent());
	assert.equal(pendingConfirmations.length, 1);
	assert.match(pendingConfirmations[0].message, /Bob/);
	assert.equal(removedId, null);
	pendingConfirmations[0].callback();
	assert.equal(removedId, 2);
});

test("collab layers, moderator rules link and tile map errors use accessible controls", function () {
	const loaded = loadScripts(["DrawTogether.js", "RoomTileCanvas.js"]);
	const dt = Object.create(loaded.sandbox.DrawTogether.prototype);
	const dialogButton = dt.createDialogActionButton("Login", "drawtogether-button");
	assert.equal(dialogButton.tagName, "BUTTON");
	assert.equal(dialogButton.type, "button");
	let activeLayer = null;
	const visibility = { current: true };
	dt.paint = {
		activeLayerId: "layer-1",
		isLayerVisible: function () { return visibility.current; },
		setLayerVisible: function (id, visible) { visibility.current = visible; }
	};
	dt.setActiveLayer = function (id) { activeLayer = id; };
	dt.updateLayersWindow = function () {};
	const row = dt.buildLayerRow({ name: "Base" }, "layer-1");
	assert.equal(row.getAttribute("role"), "button");
	assert.equal(row.getAttribute("tabindex"), "0");
	const visButton = findByClass(row, "layer-visibility-button");
	assert.equal(visButton.tagName, "BUTTON");
	assert.match(visButton.getAttribute("aria-label"), /Hide Base layer/);
	visButton.dispatchEvent("click", makeClickEvent());
	assert.equal(visibility.current, false);
	const keyEvent = fakeDom.createEvent({ keyCode: 13, key: "Enter", target: row });
	row.dispatchEvent("keydown", keyEvent);
	assert.equal(activeLayer, "layer-1");

	const errorHost = loaded.document.createElement("div");
	const tileCanvas = Object.create(loaded.sandbox.RoomTileCanvas.prototype);
	tileCanvas.errorDiv = errorHost;
	tileCanvas.displayError("Could not load tile map. Are you connected to the internet?");
	assert.ok(findByClass(errorHost, "status-message"));
	assert.ok(findByClass(errorHost, "error"));
});

test("route loading placeholders use shared loading state", function () {
	const loaded = loadScripts(["Anondraw.js"], {
		Account: function Account() {}, Messages: function Messages() {}, PrivateChats: function PrivateChats() {},
		SideMenu: function SideMenu() {}, Gui: function Gui() {}, Navigo: function Navigo() {},
		DrawTogether: function DrawTogether() {}
	});
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	const loading = anondraw.createLoadingState("Loading profile...");
	assert.equal(loading.classList.contains("loading-card"), true);
	assert.equal(loading.getAttribute("role"), "status");
	assert.equal(loading.getAttribute("aria-busy"), "true");
	const text = findByClass(loading, "loading-state");
	assert.equal(text.textContent, "Loading profile...");
});

test("messages search filters conversations and messages show day separators", function () {
	const loaded = loadScripts(["ProfileLink.js", "Views/messages.js"], { Anondraw: function Anondraw() {} });
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.router = { navigate: function () {}, updatePageLinks: function () {} };
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	anondraw.account = { isLoggedIn: function (callback) { callback(null, true); } };
	anondraw.messages = {
		getMessageList: function (callback) {
			callback(null, {
				list: [
					{ partner: 7, last_username: "Bob", lastMessage: "Hello", isRead: true },
					{ partner: 8, last_username: "Carol", lastMessage: "Drawing?", isRead: true }
				]
			});
		},
		getMessages: function (partner, before, callback) {
			var yesterday = Date.now() - 24 * 60 * 60 * 1000;
			callback(null, { messages: [
				{ fromId: partner, message: "Old", send: yesterday },
				{ fromId: 1, message: "Today", send: Date.now() }
			] });
		},
		sendMessage: function () {}
	};
	const page = anondraw.createMessagePage();
	const search = findByClass(page, "conversation-search");
	const items = fakeDom.findAllByClass(page, "conversation-item");
	assert.equal(items.length, 2);
	search.value = "carol";
	search.dispatchEvent("input", fakeDom.createEvent());
	assert.equal(items[0].style.display, "none");
	assert.equal(items[1].style.display, "");
	search.value = "nobody";
	search.dispatchEvent("input", fakeDom.createEvent());
	assert.equal(findByClass(page, "conversation-filter-empty").style.display, "");
	search.value = "";
	search.dispatchEvent("input", fakeDom.createEvent());
	items[0].dispatchEvent("click", makeClickEvent());
	const container = findByClass(page, "messageContainer");
	assert.equal(fakeDom.findAllByClass(container, "message-day-separator").length, 2);
	assert.equal(fakeDom.findAllByClass(container, "message").length, 2);
});

test("private chat messages include day separators", function () {
	const loaded = loadScripts(["ProfileLink.js", "PrivateChats.js"]);
	const chats = Object.create(loaded.sandbox.PrivateChats.prototype);
	const win = loaded.document.createElement("div");
	loaded.document.body.appendChild(win);
	win.messageContainer = win.appendChild(loaded.document.createElement("div"));
	chats.windows = { 7: win };
	chats.messages = { sendMessage: function () {} };
	const yesterday = Date.now() - 24 * 60 * 60 * 1000;
	chats.addMessage(7, true, yesterday, "Yesterday");
	chats.addMessage(7, false, Date.now(), "Today");
	assert.equal(fakeDom.findAllByClass(win.messageContainer, "message-day-separator").length, 2);
	assert.equal(fakeDom.findAllByClass(win.messageContainer, "message").length, 2);
});

test("control bar and dialog buttons have fast hover and press feedback", function () {
	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "menus.css"), "utf8");
	assert.match(css, /\.drawtogether-control-container \.control-button \{[^}]*touch-action: manipulation;[^}]*transition: background-color 0\.06s ease/);
	assert.match(css, /\.drawtogether-control-container \.control-button:hover \{[^}]*transform: translateY\(-1px\)/);
	assert.match(css, /\.drawtogether-control-container \.control-button:active \{[^}]*transform: translateY\(1px\)/);
	assert.match(css, /\.drawtogether-button \{[^}]*touch-action: manipulation;[^}]*transition: background-color 0\.08s ease/);
	assert.match(css, /\.drawtogether-button:active \{[^}]*transform: translateY\(1px\)/);
});

test("menus use elevated cards, a two-column settings layout and a branded account dialog", function () {
	const menus = fs.readFileSync(path.join(root, "src", "client", "src", "css", "menus.css"), "utf8");
	assert.match(menus, /\.drawtogether-control-container \{[^}]*background: linear-gradient\(180deg, #ffffff 0%, #eef4f9 100%\)/);
	assert.match(menus, /\.drawtogether-window \{[^}]*background: radial-gradient\(/);
	assert.match(menus, /\.drawtogether-settingswindow-container \{[^}]*display: inline-grid;[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
	assert.match(menus, /\.drawtogether-settingswindow-container > \.drawtogether-button,[\s\S]*?background: #edf4f9;/);
	assert.match(menus, /\.drawtogether-dialog-heading \{[^}]*font-size: 1\.22em/);
	assert.match(menus, /\.drawtogether-account-formcontainer \.drawtogether-login-button \{[^}]*background: var\(--ui-brand\)/);
	assert.match(menus, /\.drawtogether-login-success \{[^}]*background: #e8f5ee/);
	assert.match(menus, /@media \(max-width: 750px\)[\s\S]*?\.drawtogether-settingswindow-container \{[^}]*grid-template-columns: 1fr;/);

	const quick = fs.readFileSync(path.join(root, "src", "client", "src", "css", "quicksettings.css"), "utf8");
	assert.match(quick, /\.msettings_range::-webkit-slider-thumb \{[^}]*border-radius: 50%/);
	assert.match(quick, /\.msettings_button:active \{[^}]*transform: translateY\(1px\)/);

	const drawTogether = fs.readFileSync(path.join(scriptsRoot, "DrawTogether.js"), "utf8");
	assert.match(drawTogether, /dialogHeading\.className = "drawtogether-dialog-heading"/);
	assert.match(drawTogether, /this\.loginMessage\.className = "drawtogether-login-message"/);
});

test("mod store submissions and dependency rows expose loading, retry and linked details", async function () {
	const loaded = loadScripts(["libraries/Brightfox.min.js"]);
	const store = Object.create(loaded.sandbox.BrightfoxStore.prototype);
	const content = loaded.document.createElement("div");
	store._createWindow = function () { return { window: loaded.document.createElement("div"), content: content }; };
	let submissionAttempts = 0;
	store._network = {
		useruuid: "owner-uuid",
		fetchMyPlugins: async function () {
			submissionAttempts++;
			if (submissionAttempts === 1) throw new Error("offline");
			return [];
		}
	};
	store.openMyPluginsWindow();
	assert.ok(findByClass(content, "plugin-loading"));
	await new Promise(function (resolve) { setTimeout(resolve, 0); });
	assert.equal(textIncludes(content, "Could not load submissions: offline"), true);
	const retry = findByClass(content, "plugin-retry-button");
	assert.ok(retry);
	retry.dispatchEvent("click", makeClickEvent());
	await new Promise(function (resolve) { setTimeout(resolve, 0); });
	assert.equal(textIncludes(content, "You have not submitted any mods yet."), true);
	assert.equal(submissionAttempts, 2);

	const dependencyStore = Object.create(loaded.sandbox.BrightfoxStore.prototype);
	dependencyStore.pluginCache = [{ uuid: "dep-uuid", name: "Dependency Mod", kind: "mod" }];
	dependencyStore.pluginMap = { "dep-uuid": dependencyStore.pluginCache[0] };
	dependencyStore._network = {};
	const labels = await dependencyStore._dependencyLabels(JSON.stringify([{ uuid: "dep-uuid", version: "1.2.3" }]));
	assert.equal(labels.length, 1);
	assert.equal(labels[0].name, "Dependency Mod");
	assert.equal(labels[0].plugin, dependencyStore.pluginCache[0]);
	assert.equal(labels[0].version, "1.2.3");
});
