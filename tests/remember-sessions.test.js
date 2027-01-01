"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
	return fs.readFileSync(path.join(root, relativePath), "utf8");
}

test("remember-me login forms pass the 30-day option and clients store only opaque tokens", function () {
	const account = read("src/client/src/scripts/Account.js");
	const forms = read("src/client/src/scripts/Views/accountForms.js");
	const drawTogether = read("src/client/src/scripts/DrawTogether.js");

	assert.match(account, /drawtogether-remember-token/);
	assert.match(account, /postJSON\("\/remember", \{ rememberToken: rememberToken \}/);
	assert.match(account, /tryRememberLogin/);
	assert.match(account, /this\.tryRememberLogin/);
	assert.match(account, /rememberMe: !!rememberMe/);
	assert.match(account, /localStorage\.removeItem\("drawtogether-remember-token"\)/);
	assert.doesNotMatch(account, /localStorage\.setItem\("drawtogether-pass"/);
	assert.match(account, /function login\(email, unhashedPass, callback, rememberMe\)/);
	assert.match(account, /function register\(email, pass, callback, rememberMe\)/);
	assert.match(account, /function \(code, unhashedPass, callback, rememberMe\)/);
	assert.match(account, /storedKey && storedKey !== requestKey/);

	assert.match(forms, /createRememberMeField/);
	assert.match(forms, /login-remember/);
	assert.match(forms, /register-remember/);
	assert.match(forms, /reset-remember/);
	assert.match(forms, /Remember me for 30 days/);
	assert.match(forms, /\.bind\(this\), rememberInput\.checked\)/);

	assert.match(drawTogether, /account-remember-me/);
	assert.match(drawTogether, /Remember me for 30 days/);
	assert.match(drawTogether, /var rememberMe = !!\(this\.rememberInput && this\.rememberInput\.checked\)/);
	assert.match(drawTogether, /\.bind\(this\), rememberMe\)/);
});

test("session management window and endpoints are wired up", function () {
	const account = read("src/client/src/scripts/Account.js");
	const drawTogether = read("src/client/src/scripts/DrawTogether.js");
	const server = read("src/server/playerServer/playerserver.js");
	const componentsCss = read("src/client/src/css/components.css");
	const css = read("src/client/src/css/drawtogether.css");
	const docs = read("docs/protocols.md");
	const databaseDocs = read("docs/database.md");
	const testsReadme = read("tests/README.md");

	assert.match(account, /Account\.prototype\.getSessions/);
	assert.match(account, /this\.request\("\/getsessions", \{ uKey: this\.uKey \}/);
	assert.match(account, /Account\.prototype\.revokeSession/);
	assert.match(account, /Account\.prototype\.revokeOtherSessions/);
	assert.match(account, /postJSON\("\/revokesession\?uKey=/);
	assert.match(account, /postJSON\("\/revokeothersessions\?uKey=/);

	assert.match(drawTogether, /openSessionsWindow/);
	assert.match(drawTogether, /describeSessionUserAgent/);
	assert.match(drawTogether, /Active sessions/);
	assert.match(drawTogether, /Log out other sessions/);
	assert.match(drawTogether, /sessions-revoke/);
	assert.match(drawTogether, /sessions-badge-current/);
	assert.match(drawTogether, /sessions-window/);

	assert.match(server, /pathname == "\/getsessions"/);
	assert.match(server, /pathname == "\/revokesession"/);
	assert.match(server, /pathname == "\/revokeothersessions"/);
	assert.match(server, /pathname == "\/remember"/);
	assert.match(server, /sessions\.listUserSessions/);
	assert.match(server, /sessions\.revokeSession/);
	assert.match(server, /sessions\.revokeOtherSessions/);
	assert.match(server, /sessions\.remember/);
	assert.match(server, /Cache-Control", "no-store"/);

	assert.match(componentsCss, /\.account-remember-row/);
	assert.match(css, /\.drawtogether-remember-row/);
	assert.match(css, /\.sessions-row/);
	assert.match(css, /\.sessions-current/);
	assert.match(css, /\.sessions-badge-remembered/);

	assert.match(docs, /POST \/remember/);
	assert.match(docs, /GET \/getsessions/);
	assert.match(docs, /POST \/revokesession/);
	assert.match(docs, /POST \/revokeothersessions/);
	assert.match(docs, /rememberToken/);
	assert.match(databaseDocs, /remember_token_hash/);
	assert.match(databaseDocs, /session_id/);
	assert.match(testsReadme, /remember-sessions\.test\.js/);
});

test("checkLogin adopts a session restored by another tab instead of deleting it", function () {
	const store = { "drawtogether-uKey": "newer-key" };
	const localStorage = {
		getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
		setItem: function (key, value) { store[key] = String(value); },
		removeItem: function (key) { delete store[key]; }
	};
	const requestedUrls = [];
	function FakeXHR() {
		this.listeners = {};
	}
	FakeXHR.prototype.addEventListener = function (type, listener) {
		this.listeners[type] = this.listeners[type] || [];
		this.listeners[type].push(listener);
	};
	FakeXHR.prototype.open = function (method, url) {
		this.method = method;
		this.url = url;
		requestedUrls.push(url);
	};
	FakeXHR.prototype.send = function () {
		var self = this;
		if (this.url.indexOf("uKey=newer-key") !== -1) {
			this.status = 200;
			this.responseText = JSON.stringify({ success: "Logged in", id: 7, role: "user" });
		} else {
			this.status = 200;
			this.responseText = JSON.stringify({ error: "Not logged in." });
		}
		this.readyState = 4;
		(this.listeners.readystatechange || []).forEach(function (listener) {
			listener.call(self, {});
		});
	};

	const sandbox = {
		console: console,
		localStorage: localStorage,
		XMLHttpRequest: FakeXHR,
		setTimeout: function (callback) { callback(); return 0; },
		clearTimeout: function () {},
		Date: Date,
		Math: Math,
		JSON: JSON
	};
	vm.createContext(sandbox);
	vm.runInContext(read("src/client/src/scripts/Account.js"), sandbox, { filename: "Account.js" });
	const account = Object.create(sandbox.Account.prototype);
	account.uKey = "old-key";
	account.server = "https://example.test";

	let result = null;
	account.checkLogin(function (err, loggedIn) {
		result = [err, loggedIn];
	});
	assert.deepEqual(JSON.parse(JSON.stringify(result)), [null, true]);
	assert.equal(account.uKey, "newer-key");
	assert.equal(localStorage.getItem("drawtogether-uKey"), "newer-key");
	assert.equal(requestedUrls.length, 2);
	assert.match(requestedUrls[0], /uKey=old-key$/);
	assert.match(requestedUrls[1], /uKey=newer-key$/);
});

test("logout uses the tab-shared current key and failed remember restore keeps a newer token", function () {
	const store = {
		"drawtogether-uKey": "current-key",
		"drawtogether-remember-token": "new-token"
	};
	const localStorage = {
		getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
		setItem: function (key, value) { store[key] = String(value); },
		removeItem: function (key) { delete store[key]; }
	};
	const requests = [];
	let onSend = null;
	function FakeXHR() { this.listeners = {}; }
	FakeXHR.prototype.addEventListener = function (type, listener) {
		this.listeners[type] = this.listeners[type] || [];
		this.listeners[type].push(listener);
	};
	FakeXHR.prototype.open = function (method, url) {
		this.method = method;
		this.url = url;
		requests.push({ method: method, url: url });
	};
	FakeXHR.prototype.setRequestHeader = function () {};
	FakeXHR.prototype.send = function (body) {
		var self = this;
		if (onSend) onSend(this, body);
		this.status = 200;
		this.readyState = 4;
		(this.listeners.readystatechange || []).forEach(function (listener) {
			listener.call(self, {});
		});
	};
	const sandbox = {
		console: console,
		localStorage: localStorage,
		XMLHttpRequest: FakeXHR,
		setTimeout: function (callback) { callback(); return 0; },
		clearTimeout: function () {},
		Date: Date,
		Math: Math,
		JSON: JSON
	};
	vm.createContext(sandbox);
	vm.runInContext(read("src/client/src/scripts/Account.js"), sandbox, { filename: "Account.js" });
	const account = Object.create(sandbox.Account.prototype);
	account.server = "https://example.test";
	account.uKey = "stale-key";

	// A failed restore must not remove a token that another tab just stored.
	onSend = function (xhr) {
		if (xhr.url.indexOf("/remember") !== -1) {
			store["drawtogether-remember-token"] = "newer-token";
			xhr.responseText = JSON.stringify({ error: "Remember me token is invalid or expired." });
		}
	};
	store["drawtogether-remember-token"] = "stale-token";
	let restoreResult = null;
	account.tryRememberLogin(function (err, restored) {
		restoreResult = [err, restored];
	});
	assert.deepEqual(JSON.parse(JSON.stringify(restoreResult)), [null, false]);
	assert.equal(localStorage.getItem("drawtogether-remember-token"), "newer-token");

	// Logout should revoke the current shared key rather than a stale tab copy.
	onSend = function (xhr) {
		if (xhr.url.indexOf("/logout") !== -1) {
			xhr.responseText = JSON.stringify({ success: "You have been logged out." });
		}
	};
	let logoutResult = null;
	account.logout(function (err, ok) {
		logoutResult = [err, ok];
	});
	assert.deepEqual(JSON.parse(JSON.stringify(logoutResult)), [null, true]);
	const logoutRequest = requests.filter(function (request) { return request.url.indexOf("/logout") !== -1; })[0];
	assert.match(logoutRequest.url, /uKey=current-key$/);
	assert.equal(localStorage.getItem("drawtogether-uKey"), null);
});
