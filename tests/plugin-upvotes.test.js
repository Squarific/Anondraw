"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const brightfoxClientPath = path.join(root, "src", "client", "src", "scripts", "libraries", "Brightfox.min.js");
const upvoteRoutePath = path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "routes", "plugins", "upvote.js");
const writePolicy = require(path.join(root, "src", "server", "brightfoxServer", "libs", "Brightfox-server", "routes", "writePolicy.js"));

class FakeClassList {
	constructor() {
		this.tokens = new Set();
	}
	add() {
		for (const value of arguments) {
			for (const token of String(value).split(/\s+/).filter(Boolean)) this.tokens.add(token);
		}
	}
	toggle(token, force) {
		if (force === undefined) force = !this.tokens.has(token);
		if (force) this.tokens.add(token);
		else this.tokens.delete(token);
		return force;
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
		this.classList = new FakeClassList();
		this._className = "";
		this._textContent = "";
		this.disabled = false;
		this.title = "";
	}
	get className() { return this._className; }
	set className(value) {
		this._className = String(value || "");
		this.classList.tokens = new Set(this._className.split(/\s+/).filter(Boolean));
	}
	get textContent() {
		if (this.childNodes.length) return this.childNodes.map((node) => node.textContent || "").join("");
		return this._textContent;
	}
	set textContent(value) {
		this.childNodes = [];
		this._textContent = String(value === undefined || value === null ? "" : value);
	}
	appendChild(child) {
		child.parentNode = this;
		this.childNodes.push(child);
		return child;
	}
	setAttribute(name, value) {
		this.attributes[name] = String(value);
		if (name === "class") this.className = value;
	}
	getAttribute(name) {
		return this.attributes[name] === undefined ? null : this.attributes[name];
	}
	addEventListener(type, listener) {
		if (!this.listeners[type]) this.listeners[type] = [];
		this.listeners[type].push(listener);
	}
	async dispatchEvent(type, event) {
		const listeners = this.listeners[type] || [];
		for (const listener of listeners) await listener.call(this, event);
	}
}

function loadBrightfoxClient() {
	const sandbox = {
		console: console,
		window: {},
		document: {
			createElement: function (tagName) { return new FakeElement(tagName); }
		},
		JSON: JSON,
		Object: Object,
		Array: Array,
		Number: Number,
		String: String,
		Date: Date,
		Math: Math,
		isFinite: isFinite,
		isNaN: isNaN,
		encodeURIComponent: encodeURIComponent,
		parseInt: parseInt,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		atob: function (value) { return Buffer.from(String(value), "base64").toString("binary"); },
		decodeURIComponent: decodeURIComponent,
		fetch: async function () { throw new Error("fetch not stubbed"); }
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(brightfoxClientPath, "utf8"), sandbox, { filename: brightfoxClientPath });
	return sandbox;
}

test("Brightfox upvote button toggles vote state and disables for guests/owners", async function () {
	const sandbox = loadBrightfoxClient();
	let calls = [];
	const network = {
		useruuid: "voter-uuid",
		upvotePlugin: async function (uuid) {
			calls.push(uuid);
			return { upvoted: true, upvotes: 4 };
		}
	};
	const plugin = { uuid: "plugin-uuid", useruuid: "owner-uuid", upvotes: 3, upvoted: false };
	let updated = null;
	const button = sandbox.pluginCreateUpvoteButton(plugin, network, function (p, result) {
		updated = { plugin: p, result: result };
	});
	assert.equal(button.textContent, "\u25B2 Upvote (3)");
	assert.equal(button.disabled, false);
	const click = { stopped: false, prevented: false, stopPropagation: function () { this.stopped = true; }, preventDefault: function () { this.prevented = true; } };
	await button.dispatchEvent("click", click);
	assert.equal(click.stopped, true);
	assert.equal(click.prevented, true);
	assert.deepEqual(calls, ["plugin-uuid"]);
	assert.equal(plugin.upvotes, 4);
	assert.equal(plugin.upvoted, true);
	assert.equal(updated.plugin, plugin);
	assert.equal(button.textContent, "\u25B2 Upvoted (4)");
	assert.equal(button.classList.contains("active"), true);
	assert.equal(button.getAttribute("aria-pressed"), "true");

	const guestButton = sandbox.pluginCreateUpvoteButton({ uuid: "p", useruuid: "o", upvotes: 2 }, { useruuid: null }, null);
	assert.equal(guestButton.disabled, true);
	assert.equal(guestButton.title, "Log in to upvote mods");
	const ownerButton = sandbox.pluginCreateUpvoteButton({ uuid: "p", useruuid: "owner", upvotes: 2 }, { useruuid: "owner" }, null);
	assert.equal(ownerButton.disabled, true);
	assert.equal(ownerButton.title, "You cannot upvote your own mod");
});

test("Brightfox network sends auth for list and upvote requests", async function () {
	const sandbox = loadBrightfoxClient();
	const calls = [];
	sandbox.fetch = async function (url, options) {
		calls.push({ url: url, options: options });
		return {
			ok: true,
			text: async function () {
				if (url.endsWith("/plugins/list")) return JSON.stringify({ plugins: [{ uuid: "p1" }] });
				return JSON.stringify({ upvoted: true, upvotes: 1 });
			}
		};
	};
	const network = new sandbox.BrightfoxNetwork("https://mods.test/");
	network._JWT = "jwt-token";
	network.useruuid = "user-uuid";
	const plugins = await network.fetchPluginList();
	assert.equal(plugins.length, 1);
	assert.equal(calls[0].url, "https://mods.test/plugins/list");
	assert.equal(calls[0].options.headers.Authorization, "Bearer jwt-token");

	const result = await network.upvotePlugin("plugin-uuid");
	assert.equal(result.upvoted, true);
	assert.equal(result.upvotes, 1);
	assert.equal(calls[1].url, "https://mods.test/plugins/upvote/plugin-uuid");
	assert.equal(calls[1].options.method, "POST");
	assert.deepEqual(JSON.parse(calls[1].options.body), { bearer: "jwt-token" });
});

function loadUpvoteRoute() {
	let postHandler = null;
	const router = {
		post: function (pathValue, middleware, handler) {
			postHandler = handler;
		}
	};
	const sandbox = {
		console: console,
		module: { exports: {} },
		exports: {},
		__dirname: path.dirname(upvoteRoutePath),
		require: function (id) {
			if (id === "express") return { Router: function () { return router; } };
			if (id === "express-validator") {
				function createValidator() {
					return {
						isLength: function () { return this; },
						isString: function () { return this; }
					};
				}
				return {
					param: createValidator,
					body: createValidator,
					validationResult: function () { return { isEmpty: function () { return true; }, array: function () { return []; } }; }
				};
			}
			if (id === "fs") return { readFileSync: function () { return "test-key"; } };
			if (id === "path") return path;
			if (id === "jsonwebtoken") {
				return {
					verify: function (token) {
						if (token === "voter-jwt") return { uuid: "voter-uuid" };
						throw new Error("invalid token");
					}
				};
			}
			if (id === "crypto") return crypto;
			if (id === "../writePolicy") return writePolicy;
			throw new Error("Unexpected require: " + id);
		}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(upvoteRoutePath, "utf8"), sandbox, { filename: upvoteRoutePath });
	return { create: sandbox.module.exports, handler: function () { return postHandler; } };
}

function createResponse() {
	return {
		statusCode: 200,
		body: null,
		status: function (code) { this.statusCode = code; return this; },
		json: function (body) { this.body = body; return this; }
	};
}

test("plugin upvote route toggles one vote per account and rejects owners", async function () {
	const route = loadUpvoteRoute();
	const votes = new Set();
	const plugins = {
		"plugin-uuid": "owner-uuid",
		"own-plugin": "voter-uuid"
	};
	const database = {
		query: function (sql, args, cb) {
			if (sql.indexOf("SELECT CAST(BIN_TO_UUID(useruuid)") === 0) {
				cb(null, plugins[args[0]] ? [{ useruuid: plugins[args[0]] }] : []);
			} else if (sql.indexOf("SELECT 1 FROM `plugin_upvotes`") === 0) {
				cb(null, votes.has(args[0] + ":" + args[1]) ? [{ 1: 1 }] : []);
			} else if (sql.indexOf("INSERT INTO `plugin_upvotes`") === 0) {
				votes.add(args[0] + ":" + args[1]);
				cb(null, { affectedRows: 1 });
			} else if (sql.indexOf("DELETE FROM `plugin_upvotes`") === 0) {
				votes.delete(args[0] + ":" + args[1]);
				cb(null, { affectedRows: 1 });
			} else if (sql.indexOf("SELECT COUNT(*) AS upvotes") === 0) {
				let count = 0;
				for (const key of votes) if (key.indexOf(args[0] + ":") === 0) count++;
				cb(null, [{ upvotes: count }]);
			} else {
				cb(new Error("Unexpected query: " + sql));
			}
		}
	};
	route.create(database);
	const handler = route.handler();

	let res = createResponse();
	handler({ params: { uuid: "plugin-uuid" }, body: { bearer: "voter-jwt" } }, res);
	await new Promise(setImmediate);
	assert.equal(res.statusCode, 200);
	assert.equal(res.body.upvoted, true);
	assert.equal(res.body.upvotes, 1);

	res = createResponse();
	handler({ params: { uuid: "plugin-uuid" }, body: { bearer: "voter-jwt" } }, res);
	await new Promise(setImmediate);
	assert.equal(res.statusCode, 200);
	assert.equal(res.body.upvoted, false);
	assert.equal(res.body.upvotes, 0);

	res = createResponse();
	handler({ params: { uuid: "own-plugin" }, body: { bearer: "voter-jwt" } }, res);
	assert.equal(res.statusCode, 400);
	assert.match(res.body.errors[0].msg, /own mod/);

	res = createResponse();
	handler({ params: { uuid: "missing" }, body: { bearer: "voter-jwt" } }, res);
	assert.equal(res.statusCode, 404);

	res = createResponse();
	handler({ params: { uuid: "plugin-uuid" }, body: { bearer: "bad" } }, res);
	assert.equal(res.statusCode, 401);
});
