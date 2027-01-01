"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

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
