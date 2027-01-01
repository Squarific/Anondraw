"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");

function createStorage() {
	const store = {};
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
	const window = {
		location: location,
		addEventListener: function () {},
		matchMedia: function () { return { matches: false }; }
	};
	const sandbox = Object.assign({
		console: console,
		document: document,
		window: window,
		location: location,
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
		ga: function () {}
	}, extraGlobals || {});
	vm.createContext(sandbox);
	for (const relativePath of relativePaths) {
		const filePath = path.join(scriptsRoot, relativePath);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return { sandbox: sandbox, document: document };
}

function findByClass(rootNode, className) {
	return fakeDom.findByClass(rootNode, className);
}

function findAllByClass(rootNode, className) {
	return fakeDom.findAllByClass(rootNode, className);
}

function makeEvent(overrides) {
	return fakeDom.createEvent(overrides || {});
}

function createAnondraw(loaded, messages) {
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.router = { navigate: function () {}, updatePageLinks: function () {} };
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	anondraw.account = { isLoggedIn: function (callback) { callback(null, true); } };
	anondraw.messages = messages;
	return anondraw;
}

function dayMs(dayOffset, hour) {
	const date = new Date(2027, 0, 1, hour || 12, 0, 0);
	date.setDate(date.getDate() + (dayOffset || 0));
	return date.getTime();
}

test("messages page exposes a main heading and loads older pages without losing position", function () {
	const loaded = loadScripts(["ProfileLink.js", "Views/messages.js"], { Anondraw: function Anondraw() {} });
	const calls = [];
	let olderCallback = null;
	const anondraw = createAnondraw(loaded, {
		getMessageList: function (callback) {
			callback(null, {
				list: [{ partner: 7, last_username: "Bob", lastMessage: "Newest", isRead: 0, lastSend: dayMs(0, 11) }]
			});
		},
		getMessages: function (partner, before, callback) {
			calls.push({ partner: partner, before: before });
			if (before === undefined) {
				callback(null, {
					messages: [
						{ id: 20, fromId: 7, message: "new20", send: dayMs(0, 11) },
						{ id: 21, fromId: 1, message: "new21", send: dayMs(0, 12) }
					],
					hasMore: true
				});
			} else {
				olderCallback = callback;
			}
		},
		sendMessage: function () {}
	});
	const page = anondraw.createMessagePage();
	const card = findByClass(page, "messagecard");
	assert.equal(card.tagName, "MAIN");
	assert.equal(findByClass(page, "messages-title").textContent, "Messages");
	assert.equal(calls.length, 1);
	assert.equal(calls[0].before, undefined);

	const messageContainer = findByClass(page, "messageContainer");
	const historyButton = findByClass(page, "message-history-load-button");
	const historyEnd = findByClass(page, "message-history-end");
	assert.equal(findByClass(page, "message-history-loader").style.display, "");
	assert.equal(historyButton.textContent, "Load earlier messages");
	assert.equal(findAllByClass(messageContainer, "message").length, 2);
	assert.equal(findAllByClass(messageContainer, "message-day-separator").length, 1);

	messageContainer.scrollHeight = 500;
	messageContainer.scrollTop = 100;
	historyButton.dispatchEvent("click", makeEvent());
	assert.equal(calls.length, 2);
	assert.equal(calls[1].before, 20);
	assert.equal(historyButton.disabled, true);
	assert.equal(historyButton.textContent, "Loading earlier messages...");

	messageContainer.scrollHeight = 800;
	olderCallback(null, {
		messages: [
			{ id: 18, fromId: 1, message: "old18", send: dayMs(-1, 10) },
			{ id: 19, fromId: 7, message: "old19", send: dayMs(-1, 11) }
		],
		hasMore: false
	});
	assert.equal(messageContainer.scrollTop, 400);
	assert.equal(findAllByClass(messageContainer, "message").length, 4);
	assert.equal(findAllByClass(messageContainer, "message-day-separator").length, 2);
	const texts = findAllByClass(messageContainer, "message-text").map(function (node) { return node.textContent; });
	assert.deepEqual(texts, ["old18", "old19", "new20", "new21"]);
	assert.equal(historyButton.style.display, "none");
	assert.equal(historyEnd.style.display, "");
	assert.equal(historyEnd.textContent, "Beginning of conversation");
});

test("messages page shows shared online presence for conversation partners", function () {
	const loaded = loadScripts(["ProfileLink.js", "Views/messages.js"], { Anondraw: function Anondraw() {} });
	const anondraw = createAnondraw(loaded, {
		getMessageList: function (callback) {
			callback(null, {
				list: [
					{ partner: 7, last_username: "Bob", lastMessage: "Hi", isRead: true, lastSend: dayMs(0, 11), online: true },
					{ partner: 8, last_username: "Carol", lastMessage: "Yo", isRead: true, lastSend: dayMs(0, 10), online: false }
				]
			});
		},
		getMessages: function (partner, before, callback) {
			callback(null, { messages: [{ id: 1, fromId: partner, message: "Hi", send: dayMs(0, 11) }], hasMore: false });
		},
		sendMessage: function () {}
	});
	const page = anondraw.createMessagePage();
	const items = findAllByClass(page, "conversation-item");
	const indicators = findAllByClass(page, "conversation-presence");
	assert.equal(indicators.length, 2);
	assert.equal(indicators[0].textContent, "Online");
	assert.equal(indicators[0].style.display, "");
	assert.equal(indicators[1].textContent, "Offline");
	assert.equal(indicators[1].style.display, "none");
	items[0].dispatchEvent("click", makeEvent());
	assert.equal(findByClass(page, "conversation-online-status").textContent, "Online");
});

test("messages page infinite-scrolls to older pages and preserves a failed-page retry", function () {
	const loaded = loadScripts(["ProfileLink.js", "Views/messages.js"], { Anondraw: function Anondraw() {} });
	const calls = [];
	let failuresLeft = 1;
	const anondraw = createAnondraw(loaded, {
		getMessageList: function (callback) {
			callback(null, {
				list: [{ partner: 7, last_username: "Bob", lastMessage: "Ten", isRead: true }]
			});
		},
		getMessages: function (partner, before, callback) {
			calls.push({ partner: partner, before: before });
			if (before === undefined) {
				callback(null, {
					messages: [{ id: 10, fromId: 7, message: "Ten", send: dayMs(0, 10) }],
					hasMore: true
				});
				return;
			}
			if (failuresLeft > 0) {
				failuresLeft--;
				callback("Network unavailable");
				return;
			}
			callback(null, {
				messages: [{ id: 9, fromId: 1, message: "Nine", send: dayMs(-1, 10) }],
				hasMore: false
			});
		},
		sendMessage: function () {}
	});
	const page = anondraw.createMessagePage();
	const messageContainer = findByClass(page, "messageContainer");
	const historyButton = findByClass(page, "message-history-load-button");

	messageContainer.scrollHeight = 1000;
	messageContainer.clientHeight = 100;
	messageContainer.scrollTop = 0;
	messageContainer.dispatchEvent("scroll", makeEvent());
	assert.equal(calls.length, 2);
	assert.equal(calls[1].before, 10);
	assert.equal(findAllByClass(messageContainer, "message").length, 1);
	assert.equal(historyButton.textContent, "Could not load earlier messages - retry");
	assert.equal(historyButton.disabled, false);
	assert.equal(findByClass(page, "message-history-loader").style.display, "");

	historyButton.dispatchEvent("click", makeEvent());
	assert.equal(calls.length, 3);
	assert.equal(calls[2].before, 10);
	assert.equal(findAllByClass(messageContainer, "message").length, 2);
	assert.equal(historyButton.style.display, "none");
});

test("messages page marks all conversations read with status feedback", function () {
	const loaded = loadScripts(["ProfileLink.js", "Views/messages.js"], { Anondraw: function Anondraw() {} });
	let markCalls = 0;
	const anondraw = createAnondraw(loaded, {
		getMessageList: function (callback) {
			callback(null, {
				list: [
					{ partner: 7, last_username: "Bob", lastMessage: "Hello", isRead: 0 },
					{ partner: 8, last_username: "Carol", lastMessage: "Drawing?", isRead: 0 }
				]
			});
		},
		getMessages: function (partner, before, callback) {
			callback(null, { messages: [], hasMore: false });
		},
		markAllMessagesRead: function (callback) {
			markCalls++;
			callback(null, { marked: 1 });
		},
		sendMessage: function () {}
	});
	const page = anondraw.createMessagePage();
	const items = findAllByClass(page, "conversation-item");
	const markAll = findByClass(page, "messages-mark-read-button");
	assert.equal(items[0].classList.contains("unread"), false, "the opened conversation is marked read immediately");
	assert.equal(items[1].classList.contains("unread"), true);
	assert.equal(markAll.style.display, "");

	markAll.dispatchEvent("click", makeEvent());
	assert.equal(markCalls, 1);
	assert.equal(items[1].classList.contains("unread"), false);
	assert.equal(items[1].getAttribute("aria-label").indexOf("(unread)"), -1);
	assert.equal(markAll.style.display, "none");
	const status = findByClass(page, "messages-status");
	assert.equal(status.textContent, "All messages marked as read.");
	assert.equal(status.style.display, "");
});

test("messages page ignores a stale conversation response after switching partners", function () {
	const loaded = loadScripts(["ProfileLink.js", "Views/messages.js"], { Anondraw: function Anondraw() {} });
	let pendingSeven = null;
	const anondraw = createAnondraw(loaded, {
		getMessageList: function (callback) {
			callback(null, {
				list: [
					{ partner: 7, last_username: "Bob", lastMessage: "Hi", isRead: true },
					{ partner: 8, last_username: "Carol", lastMessage: "Yo", isRead: true }
				]
			});
		},
		getMessages: function (partner, before, callback) {
			if (partner === 7 && before === undefined) {
				pendingSeven = callback;
				return;
			}
			callback(null, {
				messages: [{ id: 30, fromId: partner, message: "From eight", send: dayMs(0, 12) }],
				hasMore: false
			});
		},
		sendMessage: function () {}
	});
	const page = anondraw.createMessagePage();
	const items = findAllByClass(page, "conversation-item");
	items[1].dispatchEvent("click", makeEvent());
	let messageContainer = findByClass(page, "messageContainer");
	assert.equal(messageContainer.textContent.indexOf("From eight") !== -1, true);

	pendingSeven(null, {
		messages: [{ id: 29, fromId: 7, message: "From seven", send: dayMs(0, 11) }],
		hasMore: false
	});
	messageContainer = findByClass(page, "messageContainer");
	assert.equal(messageContainer.textContent.indexOf("From eight") !== -1, true);
	assert.equal(messageContainer.textContent.indexOf("From seven"), -1);
});
