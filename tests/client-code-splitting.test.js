"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");
const bundles = require("../src/client/script-bundles.js");

const root = path.resolve(__dirname, "..");
const clientRoot = path.join(root, "src", "client");
const scriptsRoot = path.join(clientRoot, "src", "scripts");

function loadScripts(relativePaths, extraGlobals) {
	const document = fakeDom.createDocument();
	const location = {
		pathname: "/collab",
		search: "",
		hash: "",
		href: "https://example.test/collab",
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
		localStorage: {
			getItem: function () { return null; },
			setItem: function () {},
			removeItem: function () {}
		},
		encodeURIComponent: encodeURIComponent,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		Promise: Promise,
		ga: function () {}
	}, extraGlobals || {});
	vm.createContext(sandbox);
	for (const relativePath of relativePaths) {
		const filePath = path.join(scriptsRoot, relativePath);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return { sandbox: sandbox, document: document, location: location };
}

function findScript(document, srcPart) {
	for (const child of document.body.children) {
		if (child.tagName === "SCRIPT" && String(child.src || "").indexOf(srcPart) !== -1) return child;
	}
	return null;
}

function findEditorStyleLink(document) {
	for (const child of document.body.children) {
		if (child.tagName === "LINK" && child.getAttribute("data-anondraw-editor-style") !== null) return child;
	}
	return null;
}

async function flushPromises() {
	for (let i = 0; i < 12; i++) await Promise.resolve();
}

test("client bundles split editor and capture code out of the main entry", function () {
	const list = bundles.getScriptBundles(scriptsRoot);
	const byName = {};
	for (const bundle of list) byName[bundle.name] = bundle;

	assert.ok(byName["anondraw.min.js"], "main bundle missing");
	assert.ok(byName["anondraw-editor.min.js"], "editor bundle missing");
	assert.ok(byName["anondraw-capture.min.js"], "capture bundle missing");

	const main = byName["anondraw.min.js"].files;
	const editor = byName["anondraw-editor.min.js"].files;
	const capture = byName["anondraw-capture.min.js"].files;

	for (const lazyFile of editor.concat(capture)) {
		assert.equal(main.indexOf(lazyFile), -1, lazyFile + " should not be in the main bundle");
	}
	assert.ok(main.indexOf("Anondraw.js") !== -1);
	assert.ok(main.indexOf("ReputationBenefits.js") !== -1);
	assert.ok(main.indexOf("SeoContent.js") !== -1);
	assert.ok(main.indexOf("Views/home.js") !== -1);
	assert.ok(main.indexOf("Views/feedback.js") !== -1);
	assert.ok(main.indexOf("Views/profile.js") !== -1);

	for (const editorFile of [
		"libraries/Paint.min.js",
		"libraries/Brightfox.min.js",
		"libraries/socket.io.js",
		"PrivateChats.js",
		"DrawTogether.js",
		"Chat.js",
		"Network.js",
		"RecentDrawings.js",
		"RoomTileCanvas.js",
		"StatusWindow.js",
		"UndoHistory.js",
		"AnonMods.js"
	]) {
		assert.ok(editor.indexOf(editorFile) !== -1, editorFile + " should be in the editor bundle");
	}
	assert.deepEqual(capture, ["libraries/CCapture.all.min.js"]);
	assert.ok(editor.indexOf("DrawTogether.js") < editor.indexOf("StatusWindow.js"));
	assert.ok(editor.indexOf("DrawTogether.js") < editor.indexOf("UndoHistory.js"));

	const allAssigned = main.concat(editor, capture).sort();
	const allScripts = bundles.listScriptFiles(scriptsRoot);
	assert.deepEqual(allAssigned, allScripts, "every client script must belong to exactly one bundle");
	assert.equal(new Set(allAssigned).size, allAssigned.length, "a script should not be bundled twice");
});

test("index template loads only the main bundle eagerly and preloads the editor only for editor routes", function () {
	const index = fs.readFileSync(path.join(clientRoot, "src", "index.html"), "utf8");
	assert.ok(index.includes('<script defer src="jquery-3.7.1.min.js?v={{ version }}"></script>'));
	assert.ok(index.includes('<script defer src="anondraw.min.js?v={{ version }}"></script>'));
	assert.ok(index.includes('document.addEventListener("DOMContentLoaded", function () {'));
	assert.ok(index.includes('window.clientBuildInfo = clientBuildInfo;'));
	assert.doesNotMatch(index, /<script[^>]+src="anondraw-editor\.min\.js/);
	assert.doesNotMatch(index, /<script[^>]+src="anondraw-capture\.min\.js/);
	assert.ok(index.includes('{{#preloadEditor}}<link rel="stylesheet" href="anondraw-editor.min.css?v={{ version }}" data-anondraw-editor-style><link rel="preload" as="script" href="anondraw-editor.min.js?v={{ version }}" />{{/preloadEditor}}'));
	assert.doesNotMatch(index.split("{{#preloadEditor}}")[0], /anondraw-editor\.min\.css/);

	const build = fs.readFileSync(path.join(clientRoot, "build.js"), "utf8");
	assert.match(build, /getScriptBundles\(path\.join\(__dirname, "src", "scripts"\)\)/);
	assert.match(build, /output: "dist\/" \+ bundle\.name/);
	assert.match(build, /input: bundle\.files\.map/);
	assert.match(build, /preloadEditor: route === "\/collab" \|\| route === "\/new"/);

	const nginx = fs.readFileSync(path.join(root, "docker", "nginx.default.conf"), "utf8");
	assert.match(nginx, /anondraw\(\?:-\[a-z0-9-\]\+\)\?\\\.min\\\.\(\?:js\|css\)/);
});

test("Anondraw lazily loads the editor bundle once and creates private chats only for the editor", async function () {
	const loaded = loadScripts(["Anondraw.js"], {
		Account: function Account() {},
		Messages: function Messages() {},
		Gui: function Gui() {},
		SideMenu: function SideMenu() {},
		Navigo: function Navigo() {}
	});
	const Anondraw = loaded.sandbox.Anondraw;
	const anondraw = Object.create(Anondraw.prototype);
	anondraw.settings = { buildInfo: { version: "abc123-xyz" }, privateChatServer: "https://chat.test" };
	anondraw.pmContainer = loaded.document.createElement("div");
	anondraw.account = {};
	anondraw.messages = {};
	anondraw.router = { navigate: function () {} };
	anondraw.privateChats = null;
	anondraw.editorLoadPromise = null;
	anondraw.editorStylePromise = null;
	anondraw.editorAssetsReady = false;
	anondraw.collabRouteLoading = false;
	let started = 0;
	let lastContent = null;
	anondraw.setContent = function (content) { lastContent = content; };
	anondraw.createLoadingState = function (message) {
		const node = loaded.document.createElement("div");
		node.textContent = message;
		return node;
	};
	anondraw.startCollabRoute = function () { started++; };

	anondraw.openCollabRoute();
	const script = findScript(loaded.document, "anondraw-editor.min.js?v=abc123-xyz");
	const editorLink = findEditorStyleLink(loaded.document);
	assert.ok(script, "expected editor script to be appended");
	assert.equal(script.async, true);
	assert.ok(editorLink, "expected editor stylesheet link to be appended");
	assert.equal(editorLink.getAttribute("rel"), "stylesheet");
	assert.equal(editorLink.getAttribute("href"), "anondraw-editor.min.css?v=abc123-xyz");
	assert.equal(lastContent.textContent, "Loading drawing canvas...");
	assert.equal(anondraw.collabRouteLoading, true);

	anondraw.openCollabRoute();
	assert.equal(loaded.document.body.children.filter(function (node) { return node.tagName === "SCRIPT"; }).length, 1, "should not append the editor script twice");
	assert.equal(loaded.document.body.children.filter(function (node) { return node.tagName === "LINK" && node.getAttribute("data-anondraw-editor-style") !== null; }).length, 1, "should not append the editor stylesheet twice");

	const PrivateChats = function PrivateChats(container, server, account, messages) {
		this.container = container;
		this.server = server;
		this.account = account;
		this.messages = messages;
		this.router = null;
	};
	loaded.sandbox.PrivateChats = PrivateChats;
	loaded.sandbox.DrawTogether = function DrawTogether() {};
	script.onload();
	await flushPromises();
	assert.equal(started, 0, "editor should also wait for its stylesheet");
	editorLink.onload();
	await flushPromises();
	assert.equal(started, 1);
	assert.equal(anondraw.collabRouteLoading, false);
	const chats = anondraw.ensurePrivateChats();
	assert.ok(chats);
	assert.equal(anondraw.privateChats.router, anondraw.router);
});

test("Anondraw ignores a completed editor load after navigating away and shows a retryable error on failure", async function () {
	function makeLoaded() {
		const loaded = loadScripts(["Anondraw.js"], {
			Account: function Account() {},
			Messages: function Messages() {},
			Gui: function Gui() {},
			SideMenu: function SideMenu() {},
			Navigo: function Navigo() {}
		});
		const Anondraw = loaded.sandbox.Anondraw;
		const anondraw = Object.create(Anondraw.prototype);
		anondraw.settings = { buildInfo: { version: "v1" } };
		anondraw.editorLoadPromise = null;
		anondraw.editorStylePromise = null;
		anondraw.editorAssetsReady = false;
		anondraw.collabRouteLoading = false;
		anondraw.started = 0;
		anondraw.lastContent = null;
		anondraw.setContent = function (content) { this.lastContent = content; };
		anondraw.createLoadingState = function (message) {
			const node = loaded.document.createElement("div");
			node.textContent = message;
			return node;
		};
		anondraw.startCollabRoute = function () { this.started++; };
		return { loaded: loaded, anondraw: anondraw };
	}

	const away = makeLoaded();
	away.anondraw.openCollabRoute();
	const awayScript = findScript(away.loaded.document, "anondraw-editor.min.js?v=v1");
	const awayLink = findEditorStyleLink(away.loaded.document);
	assert.ok(awayScript);
	assert.ok(awayLink);
	away.loaded.location.pathname = "/";
	away.loaded.sandbox.DrawTogether = function DrawTogether() {};
	awayScript.onload();
	awayLink.onload();
	await flushPromises();
	assert.equal(away.anondraw.started, 0, "navigation away should cancel the pending collab transition");

	const failed = makeLoaded();
	failed.anondraw.openCollabRoute();
	const failedScript = findScript(failed.loaded.document, "anondraw-editor.min.js?v=v1");
	assert.ok(failedScript);
	failedScript.onerror();
	await flushPromises();
	assert.equal(failed.anondraw.started, 0);
	assert.equal(failed.anondraw.collabRouteLoading, false);
	assert.equal(failed.anondraw.lastContent.getAttribute("role"), "alert");
	let retryButton = null;
	for (const child of failed.anondraw.lastContent.children) {
		if (child.tagName === "BUTTON") retryButton = child;
	}
	assert.ok(retryButton);
	assert.equal(retryButton.textContent, "Try again");
	assert.equal(failed.anondraw.editorLoadPromise, null, "failed loads should be retryable");
	assert.equal(findScript(failed.loaded.document, "anondraw-editor.min.js"), null, "failed script tag should be removed");

	failed.anondraw.openCollabRoute();
	const retryScripts = failed.loaded.document.body.children.filter(function (node) {
		return node.tagName === "SCRIPT" && String(node.src || "").indexOf("anondraw-editor.min.js") !== -1;
	});
	assert.equal(retryScripts.length, 1, "retry should append a fresh editor script");
	assert.ok(failed.anondraw.editorLoadPromise);
});

test("DrawTogether loads the capture bundle on demand for video exports", async function () {
	const loaded = loadScripts(["DrawTogether.js"], {
		setInterval: function () { return 1; },
		clearInterval: function () {}
	});
	const DrawTogether = loaded.sandbox.DrawTogether;
	const dt = Object.create(DrawTogether.prototype);
	dt.settings = { buildInfo: { version: "v2" } };
	dt.captureLoadPromise = null;

	const first = dt.loadCaptureLibrary();
	const firstScript = findScript(loaded.document, "anondraw-capture.min.js?v=v2");
	assert.ok(firstScript);
	const second = dt.loadCaptureLibrary();
	assert.equal(second, first);
	assert.equal(loaded.document.body.children.filter(function (node) { return node.tagName === "SCRIPT"; }).length, 1);
	loaded.sandbox.CCapture = function CCapture() {};
	firstScript.onload();
	await first;
	assert.equal(typeof loaded.sandbox.CCapture, "function");
	await dt.loadCaptureLibrary();
});

test("shared reputation benefits copy stays in sync with the editor helper", function () {
	const loaded = loadScripts(["ReputationBenefits.js", "DrawTogether.js"], {
		setInterval: function () { return 1; },
		clearInterval: function () {}
	});
	assert.equal(typeof loaded.sandbox.ReputationBenefits.getText, "function");
	assert.equal(typeof loaded.sandbox.DrawTogether.getReputationBenefitsText, "function");
	assert.equal(loaded.sandbox.ReputationBenefits.getText(), loaded.sandbox.DrawTogether.getReputationBenefitsText());
	assert.match(loaded.sandbox.ReputationBenefits.getText(), /At 2 reputation, you can draw while zoomed out\./);
});

test("FAQ uses shared reputation benefits copy without loading the editor", function () {
	const loaded = loadScripts(["ReputationBenefits.js", "SeoContent.js"]);
	const questions = loaded.sandbox.SeoContent.getFaqQuestions();
	const answer = questions.map(function (item) { return item.answer; }).join(" ");
	assert.match(answer, /At 2 reputation, you can draw while zoomed out\./);
	assert.doesNotMatch(answer, /__REPUTATION_BENEFITS__/);
});
