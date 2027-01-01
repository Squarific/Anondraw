"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");

function classTokens(element) {
	return String(element.className || "").split(/\s+/).filter(Boolean);
}

class FakeText {
	constructor(text) {
		this.textContent = String(text);
		this.parentNode = null;
	}
}

class FakeClassList {
	constructor(element) {
		this.element = element;
		this.tokens = new Set();
	}
	syncFromString(value) {
		this.tokens = new Set(String(value || "").split(/\s+/).filter(Boolean));
	}
	add() {
		for (const value of arguments) {
			for (const token of String(value).split(/\s+/).filter(Boolean)) this.tokens.add(token);
		}
		this.element._className = Array.from(this.tokens).join(" ");
	}
	remove() {
		for (const value of arguments) {
			for (const token of String(value).split(/\s+/).filter(Boolean)) this.tokens.delete(token);
		}
		this.element._className = Array.from(this.tokens).join(" ");
	}
	contains(token) {
		return this.tokens.has(token);
	}
}

class FakeElement {
	constructor(tagName) {
		this.tagName = String(tagName).toUpperCase();
		this.childNodes = [];
		this.parentNode = null;
		this.listeners = {};
		this.attributes = {};
		this.style = {};
		this.dataset = {};
		this._className = "";
		this.classList = new FakeClassList(this);
		this.value = "";
		this.scrollTop = 0;
		this.scrollHeight = 0;
	}
	get children() {
		return this.childNodes.filter(function (node) { return typeof node.tagName === "string"; });
	}
	get firstChild() {
		return this.childNodes[0] || null;
	}
	get className() {
		return this._className;
	}
	set className(value) {
		this._className = String(value || "");
		this.classList.syncFromString(this._className);
	}
	get textContent() {
		return this.childNodes.map(function (node) { return node.textContent || ""; }).join("");
	}
	set textContent(value) {
		this.childNodes = [];
		if (value !== "" && value !== null && typeof value !== "undefined") {
			this.appendChild(new FakeText(value));
		}
	}
	appendChild(child) {
		if (child.parentNode && typeof child.parentNode.removeChild === "function") {
			child.parentNode.removeChild(child);
		}
		child.parentNode = this;
		this.childNodes.push(child);
		return child;
	}
	removeChild(child) {
		const index = this.childNodes.indexOf(child);
		if (index !== -1) this.childNodes.splice(index, 1);
		child.parentNode = null;
		return child;
	}
	setAttribute(name, value) {
		this.attributes[name] = String(value);
		if (name === "class") this.className = value;
		if (name === "href") this.href = String(value);
	}
	getAttribute(name) {
		if (name === "href") return this.href || null;
		if (name in this.attributes) return this.attributes[name];
		return null;
	}
	addEventListener(type, listener) {
		if (!this.listeners[type]) this.listeners[type] = [];
		this.listeners[type].push(listener);
	}
	dispatchEvent(type, event) {
		const listeners = this.listeners[type] || [];
		for (const listener of listeners) listener.call(this, event);
	}
	querySelector(selector) {
		for (const child of this.children) {
			if (selector.charAt(0) === "." && child.classList.contains(selector.slice(1))) return child;
			if (selector.charAt(0) !== "." && child.tagName === selector.toUpperCase()) return child;
			const nested = child.querySelector(selector);
			if (nested) return nested;
		}
		return null;
	}
	focus() {}
	getBoundingClientRect() {
		return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
	}
}

function createDocument() {
	return {
		createElement: function (tagName) { return new FakeElement(tagName); },
		createTextNode: function (text) { return new FakeText(text); }
	};
}

function loadScripts(relativePaths, extraGlobals) {
	const document = createDocument();
	const sandbox = Object.assign({
		console: console,
		document: document,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
		sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: setInterval,
		clearInterval: clearInterval,
		encodeURIComponent: encodeURIComponent,
		JSON: JSON,
		Array: Array,
		Object: Object,
		String: String,
		Number: Number,
		Date: Date,
		Math: Math
	}, extraGlobals || {});
	vm.createContext(sandbox);
	for (const relativePath of relativePaths) {
		const filePath = path.join(scriptsRoot, relativePath);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return sandbox;
}

function createEvent(overrides) {
	const event = {
		defaultPrevented: false,
		propagationStopped: false,
		metaKey: false,
		ctrlKey: false,
		shiftKey: false,
		altKey: false,
		preventDefault: function () { this.defaultPrevented = true; },
		stopPropagation: function () { this.propagationStopped = true; }
	};
	return Object.assign(event, overrides || {});
}

function findByClass(rootNode, className) {
	if (rootNode.classList && rootNode.classList.contains(className)) return rootNode;
	const children = rootNode.children || [];
	for (const child of children) {
		const found = findByClass(child, className);
		if (found) return found;
	}
	return null;
}

test("UserProfileLink builds encoded profile links and navigates with the router", function () {
	const sandbox = loadScripts(["ProfileLink.js"]);
	const navigated = [];
	const router = { navigate: function (url) { navigated.push(url); } };
	const link = sandbox.UserProfileLink.create(42, "Alice", router, "custom fa fa-user");
	assert.equal(link.tagName, "A");
	assert.equal(link.href, "/profile/42");
	assert.equal(link.className, "custom fa fa-user");
	assert.equal(link.title, "Open profile");
	assert.equal(link.getAttribute("aria-label"), "Open profile for Alice");

	const plainClick = createEvent();
	link.dispatchEvent("click", plainClick);
	assert.equal(plainClick.defaultPrevented, true);
	assert.equal(plainClick.propagationStopped, true);
	assert.deepEqual(navigated, ["/profile/42"]);

	const modifierClick = createEvent({ ctrlKey: true });
	link.dispatchEvent("click", modifierClick);
	assert.equal(modifierClick.defaultPrevented, false);
	assert.equal(modifierClick.propagationStopped, true);
	assert.deepEqual(navigated, ["/profile/42"]);

	const encoded = sandbox.UserProfileLink.create("user/name", undefined, null);
	assert.equal(encoded.href, "/profile/user%2Fname");
	assert.equal(encoded.getAttribute("aria-label"), "Open profile for User user/name");
	const fallbackClick = createEvent();
	encoded.dispatchEvent("click", fallbackClick);
	assert.equal(fallbackClick.defaultPrevented, false);
});

test("player list rows include a profile link for logged-in players", function () {
	const sandbox = loadScripts(["ProfileLink.js", "DrawTogether.js"]);
	const dt = Object.create(sandbox.DrawTogether.prototype);
	const navigated = [];
	dt.router = { navigate: function (url) { navigated.push(url); } };
	dt.reputation = 0;
	dt._forceFollow = null;
	dt.moveQueue = [];
	dt.pms = { createChatWindow: function () {} };
	dt.getDisplayName = function (player) { return player.name; };
	dt.formatClientVersion = function () { return "Not reported"; };
	dt.upvotePlayer = function () {};
	dt.moveScreenTo = function () {};
	dt.updatePlayerList = function () {};

	const playerDom = dt.createPlayerDom({ id: "socket-1", userid: 42, name: "Alice" });
	const profileLink = findByClass(playerDom, "drawtogether-profile-button");
	assert.ok(profileLink, "expected a profile link in the player list row");
	assert.equal(profileLink.href, "/profile/42");
	assert.equal(profileLink.getAttribute("aria-label"), "Open profile for Alice");
	const click = createEvent();
	profileLink.dispatchEvent("click", click);
	assert.equal(click.defaultPrevented, true);
	assert.equal(click.propagationStopped, true);
	assert.deepEqual(navigated, ["/profile/42"]);

	const anonymousDom = dt.createPlayerDom({ id: "socket-2", name: "Anonymous" });
	assert.equal(findByClass(anonymousDom, "drawtogether-profile-button"), null);
});

test("private chat windows include a profile link and update it when the name loads", function () {
	const sandbox = loadScripts(["ProfileLink.js", "PrivateChats.js"]);
	const chats = Object.create(sandbox.PrivateChats.prototype);
	const navigated = [];
	chats.router = { navigate: function (url) { navigated.push(url); } };
	chats.windows = {};
	chats.gui = {
		createWindow: function (settings) {
			const win = sandbox.document.createElement("div");
			win.className = "gui-window";
			const titleContainer = win.appendChild(sandbox.document.createElement("div"));
			titleContainer.className = "titlecontainer";
			const title = titleContainer.appendChild(sandbox.document.createElement("span"));
			title.className = "title";
			title.textContent = settings.title;
			chats.gui.container = chats.gui.container || sandbox.document.createElement("div");
			chats.gui.container.appendChild(win);
			return win;
		}
	};
	chats.setupChatWindow = function () {};
	let pendingNameCallback = null;
	chats.messages = {
		getName: function (userId, callback) { pendingNameCallback = callback; }
	};

	chats.createChatWindow(7, "Bob");
	const bobWindow = chats.windows[7];
	assert.ok(bobWindow.profileLink);
	assert.equal(bobWindow.profileLink.href, "/profile/7");
	assert.equal(bobWindow.profileLink.getAttribute("aria-label"), "Open profile for Bob");
	assert.equal(bobWindow.children[0].children.indexOf(bobWindow.profileLink) !== -1, true);
	const click = createEvent();
	bobWindow.profileLink.dispatchEvent("click", click);
	assert.equal(click.defaultPrevented, true);
	assert.deepEqual(navigated, ["/profile/7"]);

	chats.createChatWindow(8);
	const unnamedWindow = chats.windows[8];
	assert.equal(unnamedWindow.profileLink.getAttribute("aria-label"), "Open profile for User 8");
	pendingNameCallback(null, { name: "Carol" });
	assert.equal(unnamedWindow.profileLink.getAttribute("aria-label"), "Open profile for Carol");
});

test("message page conversation header links to the partner's profile", function () {
	const sandbox = loadScripts(["ProfileLink.js", "Views/messages.js"], {
		Anondraw: function Anondraw() {}
	});
	const anondraw = Object.create(sandbox.Anondraw.prototype);
	const navigated = [];
	anondraw.router = { navigate: function (url) { navigated.push(url); } };
	anondraw.createTopBar = function () { return sandbox.document.createElement("div"); };
	anondraw.account = {
		isLoggedIn: function (callback) { callback(null, true); }
	};
	anondraw.messages = {
		getMessageList: function (callback) {
			callback(null, {
				list: [{
					partner: 7,
					last_username: "Bob",
					lastMessage: "Hello",
					isRead: true
				}]
			});
		},
		getMessages: function (partner, before, callback) {
			callback(null, { messages: [{ fromId: 7, message: "Hello", send: Date.now() }] });
		},
		sendMessage: function () {}
	};

	const page = anondraw.createMessagePage();
	const conversationContainer = findByClass(page, "conversationContainer");
	assert.ok(conversationContainer);
	const profileLink = findByClass(conversationContainer, "conversation-profile-link");
	assert.ok(profileLink, "expected a profile link in the conversation header");
	assert.equal(profileLink.href, "/profile/7");
	assert.equal(profileLink.textContent, " Bob");
	const click = createEvent();
	profileLink.dispatchEvent("click", click);
	assert.equal(click.defaultPrevented, true);
	assert.deepEqual(navigated, ["/profile/7"]);
});

test("Anondraw passes its router to private chat windows", function () {
	const sandbox = loadScripts(["Anondraw.js"], {
		Account: function Account() { this.isLoggedIn = function () {}; },
		Messages: function Messages() {},
		PrivateChats: function PrivateChats() { this.router = null; },
		Gui: function Gui() {}
	});
	sandbox.Anondraw.prototype.createSideMenu = function () {};
	sandbox.Anondraw.prototype.createRouter = function () { this.router = { navigate: function () {} }; };
	const container = sandbox.document.createElement("div");
	const anondraw = new sandbox.Anondraw(container, {
		accountServer: "https://account.test",
		messageServer: "https://messages.test",
		privateChatServer: "https://chat.test"
	});
	assert.equal(anondraw.privateChats, null, "private chats should not connect before the editor is opened");
	const chats = anondraw.ensurePrivateChats();
	assert.ok(chats, "expected private chats to be created on demand");
	assert.equal(anondraw.privateChats, chats);
	assert.equal(anondraw.privateChats.router, anondraw.router);
});
