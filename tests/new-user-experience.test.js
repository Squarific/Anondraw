"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");

function createStorage(initial) {
	const data = Object.assign({}, initial || {});
	return {
		getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
		setItem: function (key, value) { data[key] = String(value); },
		removeItem: function (key) { delete data[key]; },
		key: function (index) { return Object.keys(data)[index] || null; },
		get length() { return Object.keys(data).length; },
		_data: data
	};
}

function loadDrawTogether(initialStorage) {
	const document = fakeDom.createDocument();
	document.documentElement = document.createElement("html");
	const location = {
		pathname: "/collab",
		search: "",
		hash: "",
		href: "https://example.test/collab",
		origin: "https://example.test",
		toString: function () { return this.href; }
	};
	const localStorage = createStorage(initialStorage);
	const sandbox = {
		console: console,
		document: document,
		window: { addEventListener: function () {}, location: location },
		location: location,
		localStorage: localStorage,
		sessionStorage: createStorage(),
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: function () { return 1; },
		clearInterval: function () {},
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		ga: function () {},
		module: { exports: {} },
		exports: {}
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	return {
		DrawTogether: sandbox.DrawTogether,
		sandbox: sandbox,
		document: document,
		localStorage: localStorage,
		location: location
	};
}

function createWorkspaceSettings() {
	const values = {
		"Show advanced tools": false,
		"Pro drawing layout": false
	};
	const controlNames = {
		"Show advanced tools": {},
		"Pro drawing layout": {}
	};
	return {
		values: values,
		userSettings: {
			_controls: controlNames,
			getBoolean: function (title) { return values[title]; },
			setBoolean: function (title, value) { values[title] = !!value; }
		}
	};
}

function findOne(rootNode, className) {
	const matches = fakeDom.findAllByClass(rootNode, className);
	assert.equal(matches.length, 1, "expected one ." + className + ", found " + matches.length);
	return matches[0];
}

test("first-run welcome offers workspace choices and marks onboarding after starting", function () {
	const { DrawTogether, document, localStorage } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.container = document.createElement("div");
	document.body.appendChild(dt.container);
	dt.ONBOARDING_STORAGE_KEY = "anondraw-onboarding-version";
	dt.ONBOARDING_VERSION = 1;
	dt.gui = {
		createWindow: function () {
			const win = document.createElement("div");
			win.className = "gui-window";
			dt.container.appendChild(win);
			return win;
		}
	};
	const workspace = createWorkspaceSettings();
	dt.userSettings = workspace.userSettings;
	const events = [];
	dt.setAdvancedToolsEnabled = function (enabled) {
		this.advancedToolsEnabled = enabled;
		events.push(["advanced", enabled]);
	};
	dt.setProLayoutEnabled = function (enabled) {
		this.proLayoutEnabled = enabled;
		events.push(["pro", enabled]);
	};
	dt.startTutorial = function () { events.push(["tour"]); };

	dt.openWelcomeWindow();

	const options = fakeDom.findAllByClass(dt.container, "welcome-workspace-option");
	assert.equal(options.length, 2);
	assert.match(options[0].textContent, /Show advanced tools/);
	assert.match(options[0].textContent, /Curve, pressure, blend/);
	assert.match(options[1].textContent, /Pro drawing layout/);
	assert.match(options[1].textContent, /narrower chat panel/);
	const checkboxes = fakeDom.findAllByClass(dt.container, "welcome-workspace-checkbox");
	assert.equal(checkboxes.length, 2);
	assert.equal(checkboxes[0].checked, false);
	assert.equal(checkboxes[1].checked, false);

	checkboxes[0].checked = true;
	checkboxes[0].dispatchEvent("change", fakeDom.createEvent());
	assert.deepEqual(events[events.length - 1], ["advanced", true]);
	assert.equal(workspace.values["Show advanced tools"], true);
	assert.equal(localStorage.getItem("quicksettings-Show advanced tools"), "true");

	checkboxes[1].checked = true;
	checkboxes[1].dispatchEvent("change", fakeDom.createEvent());
	assert.deepEqual(events[events.length - 1], ["pro", true]);
	assert.equal(workspace.values["Pro drawing layout"], true);
	assert.equal(localStorage.getItem("quicksettings-Pro drawing layout"), "true");

	assert.equal(localStorage.getItem("anondraw-onboarding-version"), null);
	findOne(dt.container, "welcome-start-button").dispatchEvent("click", fakeDom.createEvent());
	assert.equal(localStorage.getItem("anondraw-onboarding-version"), "1");
	assert.equal(dt.container.querySelector(".welcome-window"), null);
});

test("closing the welcome window permanently dismisses onboarding", function () {
	const { DrawTogether, document, localStorage } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.container = document.createElement("div");
	document.body.appendChild(dt.container);
	dt.ONBOARDING_STORAGE_KEY = "anondraw-onboarding-version";
	dt.ONBOARDING_VERSION = 1;
	dt.PREMIUM_WINDOW_EVERY = 1000;
	dt.userSettings = createWorkspaceSettings().userSettings;
	let createdOptions = null;
	dt.gui = {
		createWindow: function (options) {
			createdOptions = options;
			const win = document.createElement("div");
			win.className = "gui-window";
			dt.container.appendChild(win);
			return win;
		}
	};
	dt.hasPriorUserState = function () { return false; };
	let premiumCalls = 0;
	dt.openPremiumBuyWindow = function () { premiumCalls++; };

	dt.handleRoomEntryNotices();
	assert.equal(typeof createdOptions.onclose, "function");
	assert.equal(localStorage.getItem("anondraw-onboarding-version"), null);
	createdOptions.onclose();
	assert.equal(localStorage.getItem("anondraw-onboarding-version"), "1");

	let welcomeCalls = 0;
	dt.openWelcomeWindow = function () { welcomeCalls++; };
	dt.handleRoomEntryNotices();
	assert.equal(welcomeCalls, 0);
	assert.equal(premiumCalls, 0);
});

test("pro drawing layout uses compact canvas-first styling", function () {
	const drawCss = fs.readFileSync(path.join(root, "src", "client", "src", "css", "drawtogether.css"), "utf8");
	const menuCss = fs.readFileSync(path.join(root, "src", "client", "src", "css", "mainmenu.css"), "utf8");
	assert.match(drawCss, /:root\s*\{[^}]*--drawtogether-sidebar-width:\s*20rem/);
	assert.match(drawCss, /html\.anondraw-pro-layout\s*\{[\s\S]*?--drawtogether-sidebar-width:\s*16rem/);
	assert.match(drawCss, /html\.anondraw-pro-layout \.drawtogether-control-container\s*\{[\s\S]*?height:\s*2\.15rem/);
	assert.match(drawCss, /html\.anondraw-pro-layout \.drawtogether-control-container \[data-control-name="discord"\][\s\S]*?display:\s*none/);
	assert.match(drawCss, /html\.anondraw-pro-layout \.drawtogether-paint-container\s*\{[\s\S]*?top:\s*2\.15rem/);
	assert.match(drawCss, /html\.anondraw-pro-layout \.drawtogether-paint-container \.control-container\s*\{[\s\S]*?padding:\s*0\.25em 0\.35em/);
	assert.match(drawCss, /html\.anondraw-pro-layout \.drawtogether-info-container\s*\{[\s\S]*?bottom:\s*66%/);
	assert.match(drawCss, /html\.anondraw-pro-layout \.drawtogether-chat-container\s*\{[\s\S]*?top:\s*34%/);
	assert.match(menuCss, /html\.anondraw-pro-layout\s*\{[\s\S]*?--side-menu-width:\s*3\.1em/);
});

test("new users only mark onboarding as seen after starting or taking the tour", function () {
	const { DrawTogether, localStorage } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.ONBOARDING_STORAGE_KEY = "anondraw-onboarding-version";
	dt.ONBOARDING_VERSION = 1;
	dt.PREMIUM_WINDOW_EVERY = 1000;
	dt.hasPriorUserState = function () { return false; };
	let welcomeCalls = 0;
	let premiumCalls = 0;
	dt.openWelcomeWindow = function () { welcomeCalls++; };
	dt.openPremiumBuyWindow = function () { premiumCalls++; };

	dt.handleRoomEntryNotices();
	assert.equal(welcomeCalls, 1);
	assert.equal(premiumCalls, 0);
	assert.equal(localStorage.getItem("anondraw-onboarding-version"), null);
	assert.ok(localStorage.getItem("premium_window"));

	dt.markOnboardingSeen();
	assert.equal(localStorage.getItem("anondraw-onboarding-version"), "1");
	dt.handleRoomEntryNotices();
	assert.equal(welcomeCalls, 1);
	assert.equal(premiumCalls, 0);
});

test("mode selector highlights quick start and explains the All tools toggle", function () {
	const { DrawTogether, document } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.container = document.createElement("div");
	document.body.appendChild(dt.container);
	dt.changeRoom = function () {};
	dt.createModeSelector();

	const buttons = fakeDom.findAllByClass(dt.container, "drawtogether-modeselect-button");
	assert.equal(buttons.length, 3);
	assert.equal(buttons[0].classList.contains("drawtogether-modeselect-primary"), true);
	assert.equal(buttons[1].classList.contains("drawtogether-modeselect-primary"), false);
	const badges = fakeDom.findAllByClass(dt.container, "drawtogether-modeselect-badge");
	assert.equal(badges.length, 1);
	assert.equal(badges[0].textContent, "Quick start");
	assert.match(fakeDom.findByClass(dt.container, "drawtogether-selectwindow-spawn-note").textContent, /All tools/);
});

test("top-bar All tools button toggles and persists the simplified workspace", function () {
	const { DrawTogether, document, localStorage } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.container = document.createElement("div");
	document.body.appendChild(dt.container);
	dt.advancedToolsEnabled = false;
	const workspace = createWorkspaceSettings();
	dt.userSettings = workspace.userSettings;
	dt.paint = {
		current_tool: "brush",
		setControlVisible: function () {}
	};
	dt.controls = {
		byName: {
			"workspace-mode": { input: document.createElement("div") }
		}
	};
	dt.mods = { openStore: function () {} };

	const definitions = dt.createControlArray();
	const workspaceDefinition = definitions.filter(function (entry) { return entry.name === "workspace-mode"; })[0];
	assert.ok(workspaceDefinition);
	assert.equal(workspaceDefinition.text, "All tools");
	workspaceDefinition.action();
	assert.equal(dt.advancedToolsEnabled, true);
	assert.equal(workspace.values["Show advanced tools"], true);
	assert.equal(localStorage.getItem("quicksettings-Show advanced tools"), "true");
	const button = dt.controls.byName["workspace-mode"].input;
	assert.equal(button.textContent, "Simple tools");
	assert.equal(button.getAttribute("aria-pressed"), "true");
	assert.match(button.getAttribute("aria-label"), /simpler drawing tools/i);
	assert.equal(dt.container.classList.contains("drawtogether-simple-tools"), false);

	workspaceDefinition.action();
	assert.equal(dt.advancedToolsEnabled, false);
	assert.equal(workspace.values["Show advanced tools"], false);
	assert.equal(localStorage.getItem("quicksettings-Show advanced tools"), "false");
	assert.equal(button.textContent, "All tools");
	assert.equal(button.getAttribute("aria-pressed"), "false");
	assert.equal(dt.container.classList.contains("drawtogether-simple-tools"), true);
});

test("desktop paint tools use a left rail and stamps share one flyout button", function () {
	const { DrawTogether, document } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.paintContainer = document.createElement("div");
	dt.paintContainer.className = "drawtogether-paint-container";
	document.body.appendChild(dt.paintContainer);
	const controlContainer = dt.paintContainer.appendChild(document.createElement("div"));
	controlContainer.className = "control-container";

	const stampIcons = { stamp_ok: "\u2705", stamp_up: "\uD83D\uDC4D", stamp_down: "\uD83D\uDC4E", stamp_smile: "\uD83D\uDE42" };
	const byName = {};
	dt.paintToolbarOrder.forEach(function (name) {
		const element = document.createElement("div");
		element.className = "control-button" + (stampIcons[name] ? " stamp-button" : "");
		element.setAttribute("data-control-name", name);
		element.title = name;
		if (stampIcons[name]) element.textContent = stampIcons[name];
		controlContainer.appendChild(element);
		byName[name] = { input: element, containerAppend: element };
	});
	dt.paint = {
		controlContainer: controlContainer,
		controls: { byName: byName },
		current_tool: "brush",
		addEventListener: function (type, handler) { this.cursorHandler = handler; },
		setControlVisible: function () {},
		changeTool: function (tool) { this.current_tool = tool; }
	};
	dt._paintToolRailMediaQuery = { matches: true };
	dt.setupPaintToolbarOrder();

	const rail = fakeDom.findByClass(dt.paintContainer, "drawtogether-tool-rail");
	assert.ok(rail);
	dt.paintToolRailOrder.forEach(function (name) {
		assert.equal(byName[name].containerAppend.parentNode, rail, name + " should be in the left rail");
	});
	assert.equal(byName["tool-size"].containerAppend.parentNode, controlContainer);
	assert.equal(byName["undo"].containerAppend.parentNode, controlContainer);
	const picker = fakeDom.findByClass(dt.paintContainer, "drawtogether-stamp-picker");
	const menu = fakeDom.findByClass(dt.paintContainer, "drawtogether-stamp-menu");
	const trigger = fakeDom.findByClass(dt.paintContainer, "drawtogether-stamp-trigger");
	assert.ok(picker);
	assert.ok(menu);
	assert.ok(trigger);
	assert.equal(menu.hidden, true);
	assert.equal(trigger.textContent, stampIcons.stamp_ok);
	dt.paintStampToolNames.forEach(function (name) {
		assert.equal(byName[name].containerAppend.parentNode, menu);
	});
	trigger.dispatchEvent("click", fakeDom.createEvent());
	assert.equal(menu.hidden, false);
	document.dispatchDocumentEvent("keydown", fakeDom.createEvent({ key: "Escape", keyCode: 27 }));
	assert.equal(menu.hidden, true);

	dt.container = document.createElement("div");
	dt.paint.current_tool = "stamp_up";
	dt.paint.changeTool = function (tool) { this.current_tool = tool; };
	dt.setAdvancedToolsEnabled(false);
	assert.equal(dt.paint.current_tool, "brush");

	dt._paintToolRailMediaQuery.matches = false;
	dt.setupPaintToolbarOrder();
	assert.equal(fakeDom.findByClass(dt.paintContainer, "drawtogether-tool-rail"), null);
	dt.paintStampToolNames.forEach(function (name) {
		assert.equal(byName[name].containerAppend.parentNode, controlContainer);
	});
	dt.paintToolRailOrder.forEach(function (name) {
		assert.equal(byName[name].containerAppend.parentNode, controlContainer);
	});

	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "drawtogether.css"), "utf8");
	assert.match(css, /\.drawtogether-tool-rail\s*\{/);
	assert.match(css, /\.drawtogether-stamp-menu\s*\{/);
	assert.doesNotMatch(css, /\.drawtogether-simple-tools \.drawtogether-control-container \[data-control-name="mods"\]/);
});
