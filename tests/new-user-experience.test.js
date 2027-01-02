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
	const baseCss = fs.readFileSync(path.join(root, "src", "client", "src", "css", "base.css"), "utf8");
	const menuCss = fs.readFileSync(path.join(root, "src", "client", "src", "css", "mainmenu.css"), "utf8");
	assert.match(baseCss, /:root\s*\{[^}]*--drawtogether-sidebar-width:\s*20rem/);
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

test("automatic guest names do not make a new user look like a returning user", function () {
	const { DrawTogether, localStorage } = loadDrawTogether({
		"drawtogether-name": "Guest123",
		"drawtogether-name-automatic": "1"
	});
	const dt = Object.create(DrawTogether.prototype);
	dt.ONBOARDING_STORAGE_KEY = "anondraw-onboarding-version";
	dt.ONBOARDING_VERSION = 1;
	dt.PREMIUM_WINDOW_EVERY = 1000;
	let welcomeCalls = 0;
	let premiumCalls = 0;
	dt.openWelcomeWindow = function () { welcomeCalls++; };
	dt.openPremiumBuyWindow = function () { premiumCalls++; };

	assert.equal(dt.hasPriorUserState(), false);
	dt.handleRoomEntryNotices();
	assert.equal(welcomeCalls, 1);
	assert.equal(premiumCalls, 0);
	assert.equal(localStorage.getItem("anondraw-onboarding-version"), null);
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
	for (const button of buttons) {
		const image = button.children.filter(function (child) { return child.tagName === "IMG"; })[0];
		assert.ok(image, "mode button should have an icon image");
		assert.ok(image.alt && image.alt.length > 0, "mode icon alt text should not be empty");
		assert.equal(image.getAttribute("aria-hidden"), null);
		const buttonLabel = button.getAttribute("aria-label");
		assert.ok(buttonLabel && buttonLabel.indexOf(image.alt) === 0);
	}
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
	assert.match(byName.brush.containerAppend.getAttribute("data-tooltip"), /Brush/);
	assert.match(fakeDom.findByClass(dt.paintContainer, "drawtogether-stamp-trigger").getAttribute("data-tooltip"), /stamp/i);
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

test("startup asks before loading enabled mods and supports starting without mods", function () {
	const loaded = loadDrawTogether();
	const { DrawTogether, document, sandbox } = loaded;
	const dt = Object.create(DrawTogether.prototype);
	dt.container = document.createElement("div");
	document.body.appendChild(dt.container);
	let loadCalls = 0;
	let lastQuestion = "";
	let lastOptions = null;
	let lastCallback = null;
	const messages = [];
	dt.gui = {
		prompt: function (question, options, callback) {
			lastQuestion = question;
			lastOptions = options;
			lastCallback = callback;
		}
	};
	dt.displayMessage = function (message) { messages.push(message); };
	sandbox.window.AnonMods = {
		getInstalled: function () {
			return [
				{ uuid: "mod-1", name: "Photoshop Look", kind: "mod", enabled: true },
				{ uuid: "mod-2", name: "Broken Mod", kind: "mod", enabled: true }
			];
		},
		loadEnabledMods: function () { loadCalls++; }
	};

	dt.setupModLoadPrompt();
	assert.match(lastQuestion, /Load 2 installed mods this session/);
	assert.match(lastQuestion, /Photoshop Look/);
	assert.match(lastQuestion, /Broken Mod/);
	assert.deepEqual(Array.from(lastOptions), ["Load mods", "Start without mods"]);
	assert.equal(loadCalls, 0);

	lastCallback("Start without mods");
	assert.equal(loadCalls, 0);
	assert.equal(dt.modsPausedForSession, true);
	assert.match(messages[0], /paused for this session/i);

	dt.setupModLoadPrompt();
	lastCallback("Load mods");
	assert.equal(loadCalls, 1);

	const noMods = loadDrawTogether();
	const dt2 = Object.create(noMods.DrawTogether.prototype);
	dt2.container = noMods.document.createElement("div");
	noMods.document.body.appendChild(dt2.container);
	let prompted = false;
	let autoLoadCalls = 0;
	dt2.gui = { prompt: function () { prompted = true; } };
	noMods.sandbox.window.AnonMods = {
		getInstalled: function () { return [{ uuid: "off", name: "Off", kind: "mod", enabled: false }]; },
		loadEnabledMods: function () { autoLoadCalls++; }
	};
	dt2.setupModLoadPrompt();
	assert.equal(prompted, false);
	assert.equal(autoLoadCalls, 1);
});

test("mod runtime can defer initial loading until the startup choice is confirmed", async function () {
	const document = fakeDom.createDocument();
	const localStorage = createStorage({
		"anondraw.installedMods.v1": JSON.stringify([{
			uuid: "mod-1", name: "One", version: "1.0.0", kind: "mod", enabled: true
		}])
	});
	const sandbox = {
		console: console,
		document: document,
		localStorage: localStorage,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		CustomEvent: function () {}
	};
	sandbox.window = sandbox;
	vm.createContext(sandbox);
	const anonModsPath = path.join(root, "src", "client", "src", "scripts", "AnonMods.js");
	vm.runInContext(fs.readFileSync(anonModsPath, "utf8"), sandbox, { filename: anonModsPath });
	const runtime = sandbox.window.AnonMods;
	let activations = 0;
	runtime.activate = function () { activations++; return Promise.resolve(); };
	runtime.init({ settings: {} }, { deferLoad: true, sourceBase: "https://mods.test/sources/" });
	await new Promise(function (resolve) { setTimeout(resolve, 15); });
	assert.equal(activations, 0);
	assert.equal(runtime.deferredLoad, true);
	await runtime.loadEnabledMods();
	assert.equal(activations, 1);
	assert.equal(runtime.deferredLoad, false);
});

test("uninstalling a modpack removes included mods unless another installed modpack still needs them", function () {
	const document = fakeDom.createDocument();
	const installed = [
		{ uuid: "pack-a", name: "Pack A", version: "1.0.0", kind: "modpack", enabled: true, dependencies: [{ uuid: "mod-x", version: "1.0.0" }, { uuid: "mod-y", version: "1.0.0" }] },
		{ uuid: "pack-b", name: "Pack B", version: "1.0.0", kind: "modpack", enabled: false, dependencies: [{ uuid: "mod-y", version: "1.0.0" }] },
		{ uuid: "mod-x", name: "Mod X", version: "1.0.0", kind: "mod", enabled: true, dependencies: [{ uuid: "mod-z", version: "1.0.0" }] },
		{ uuid: "mod-y", name: "Mod Y", version: "1.0.0", kind: "mod", enabled: true },
		{ uuid: "mod-z", name: "Mod Z", version: "1.0.0", kind: "mod", enabled: true },
		{ uuid: "mod-solo", name: "Solo", version: "1.0.0", kind: "mod", enabled: true }
	];
	const localStorage = createStorage({ "anondraw.installedMods.v1": JSON.stringify(installed) });
	const sandbox = {
		console: console,
		document: document,
		localStorage: localStorage,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		CustomEvent: function () {}
	};
	sandbox.window = sandbox;
	vm.createContext(sandbox);
	const anonModsPath = path.join(root, "src", "client", "src", "scripts", "AnonMods.js");
	vm.runInContext(fs.readFileSync(anonModsPath, "utf8"), sandbox, { filename: anonModsPath });
	const runtime = sandbox.window.AnonMods;
	const deactivated = [];
	runtime.deactivate = function (uuid) { deactivated.push(uuid); };
	const removed = runtime.uninstall("pack-a");
	assert.deepEqual(Array.from(removed).sort(), ["mod-x", "mod-z", "pack-a"]);
	assert.deepEqual(Array.from(deactivated).sort(), ["mod-x", "mod-z"]);
	const remaining = Array.from(runtime.getInstalled().map(function (item) { return item.uuid; })).sort();
	assert.deepEqual(remaining, ["mod-solo", "mod-y", "pack-b"]);
});

test("bottom canvas bar moves secondary actions into a labeled More menu", function () {
	const { DrawTogether, document } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	dt.container = document.createElement("div");
	document.body.appendChild(dt.container);
	const coordDiv = document.createElement("div");
	coordDiv.className = "mouse-coords";
	dt.paint = { coordDiv: coordDiv, container: dt.container };
	const selectors = [
		"random-button", "random-drawing-button", "history-back-button", "layers-button",
		"share-location-button", "spawn-button", "favorites-button", "history-button",
		"regions-button", "region-view-button", "public-list-button", "anim-manager-button",
		"edit-history-button", "tilesmap-button", "clickablearea-button"
	];
	selectors.forEach(function (className) {
		const button = document.createElement("button");
		button.className = "control-button " + className;
		button.title = className;
		coordDiv.appendChild(button);
	});
	const xInput = document.createElement("input");
	xInput.type = "number";
	const yInput = document.createElement("input");
	yInput.type = "number";
	coordDiv.appendChild(xInput);
	coordDiv.appendChild(yInput);
	dt.setupCanvasActionMenu();

	const menu = fakeDom.findByClass(dt.container, "drawtogether-canvas-menu");
	assert.ok(menu);
	assert.equal(menu.hidden, true);
	assert.equal(coordDiv.querySelector(".share-location-button"), null);
	assert.equal(fakeDom.findAllByClass(menu, "control-button").length, 11);
	assert.equal(fakeDom.findAllByClass(menu, "drawtogether-menu-label").length, 11);
	assert.ok(coordDiv.querySelector(".layers-button"));
	assert.ok(coordDiv.querySelector(".history-back-button"));
	const more = fakeDom.findByClass(coordDiv, "drawtogether-more-button");
	assert.ok(more);
	assert.match(more.textContent, /More/);
	assert.match(xInput.getAttribute("data-tooltip"), /X coordinate/);
	more.dispatchEvent("click", fakeDom.createEvent());
	assert.equal(menu.hidden, false);
	document.dispatchDocumentEvent("keydown", fakeDom.createEvent({ key: "Escape", keyCode: 27 }));
	assert.equal(menu.hidden, true);
});

test("fast in-app tooltips show immediately on focus and suppress native title tooltips", async function () {
	const { DrawTogether, document } = loadDrawTogether();
	const dt = Object.create(DrawTogether.prototype);
	const button = document.createElement("button");
	button.setAttribute("data-tooltip", "Clear tool description");
	button.setAttribute("title", "Native slow tooltip");
	document.body.appendChild(button);
	dt.setupTooltips();
	const tooltip = fakeDom.findByClass(document.body, "drawtogether-tooltip");
	assert.ok(tooltip);
	assert.equal(tooltip.hidden, true);
	document.dispatchDocumentEvent("focusin", { target: button });
	await new Promise(function (resolve) { setTimeout(resolve, 15); });
	assert.equal(tooltip.hidden, false);
	assert.equal(tooltip.textContent, "Clear tool description");
	assert.equal(button.getAttribute("title"), null);
	document.dispatchDocumentEvent("focusout", { target: button });
	assert.equal(tooltip.hidden, true);
	assert.equal(button.getAttribute("title"), "Native slow tooltip");
});
