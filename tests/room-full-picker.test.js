"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const drawTogetherPath = path.join(root, "src", "client", "src", "scripts", "DrawTogether.js");

function createFakeDocument() {
	class FakeTextNode {
		constructor(text) {
			this.textContent = String(text);
			this.parentNode = null;
		}
	}
	class FakeElement {
		constructor(tagName) {
			this.tagName = tagName;
			this.children = [];
			this.parentNode = null;
			this.listeners = {};
			this.attributes = {};
			this.className = "";
			this.textContent = "";
			this.hidden = false;
			this.disabled = false;
			this.id = "";
			this.title = "";
			this.type = "";
			this.tabIndex = -1;
		}
		get firstChild() {
			return this.children.length ? this.children[0] : null;
		}
		appendChild(child) {
			child.parentNode = this;
			this.children.push(child);
			return child;
		}
		removeChild(child) {
			const index = this.children.indexOf(child);
			if (index !== -1) {
				this.children.splice(index, 1);
				child.parentNode = null;
			}
			return child;
		}
		setAttribute(name, value) {
			this.attributes[name] = String(value);
		}
		getAttribute(name) {
			return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
		}
		addEventListener(type, handler) {
			if (!this.listeners[type]) this.listeners[type] = [];
			this.listeners[type].push(handler);
		}
		removeEventListener(type, handler) {
			const list = this.listeners[type];
			if (!list) return;
			const index = list.indexOf(handler);
			if (index !== -1) list.splice(index, 1);
		}
		dispatch(type, event) {
			const list = (this.listeners[type] || []).slice();
			for (const handler of list) handler.call(this, event || {});
		}
		focus() {
			doc.activeElement = this;
		}
	}
	const doc = {
		activeElement: null,
		listeners: {},
		createElement: function (tagName) { return new FakeElement(tagName); },
		createTextNode: function (text) { return new FakeTextNode(text); },
		addEventListener: function (type, handler) {
			if (!doc.listeners[type]) doc.listeners[type] = [];
			doc.listeners[type].push(handler);
		},
		removeEventListener: function (type, handler) {
			const list = doc.listeners[type];
			if (!list) return;
			const index = list.indexOf(handler);
			if (index !== -1) list.splice(index, 1);
		},
		dispatch: function (type, event) {
			const list = (doc.listeners[type] || []).slice();
			for (const handler of list) handler(event || {});
		}
	};
	return doc;
}

function loadDrawTogether() {
	const document = createFakeDocument();
	const timers = [];
	const sandbox = {
		console: console,
		window: { addEventListener: function () {}, location: { href: "https://example.test/" } },
		document: document,
		localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
		sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		setTimeout: function (fn, delay) {
			const timer = { id: timers.length + 1, fn: fn, delay: delay };
			timers.push(timer);
			return timer.id;
		},
		clearTimeout: function (id) {
			const index = timers.findIndex(function (timer) { return timer.id === id; });
			if (index !== -1) timers.splice(index, 1);
		},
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
		encodeURIComponent: encodeURIComponent
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(drawTogetherPath, "utf8"), sandbox, { filename: drawTogetherPath });
	return { sandbox: sandbox, document: document, timers: timers, DrawTogether: sandbox.DrawTogether };
}

test("room-full picker sorts main rooms and labels availability", function () {
	const loaded = loadDrawTogether();
	const rooms = loaded.sandbox.getRoomFullPickerRooms(
		["main", "main1", "main2"],
		{ main: 25, main1: 24, main2: 10, main10: 4, main3: 30, other: 9 }
	);
	assert.deepEqual(JSON.parse(JSON.stringify(rooms)), [
		{ name: "main", count: 25 },
		{ name: "main1", count: 24 },
		{ name: "main2", count: 10 },
		{ name: "main3", count: 30 },
		{ name: "main10", count: 4 }
	]);
	const unknown = loaded.sandbox.getRoomFullPickerRooms(["main4"], {});
	assert.deepEqual(JSON.parse(JSON.stringify(unknown)), [{ name: "main4", count: null }]);
});

test("openRoomFullDialog renders availability and wires keep-looking, stop, browse, private and close actions", function () {
	const loaded = loadDrawTogether();
	const dt = Object.create(loaded.DrawTogether.prototype);
	dt.container = loaded.document.createElement("div");
	dt.gui = {};
	const roomCounts = { main: 25, main1: 24, main2: 10, main7: 5 };
	let getRoomsCalls = 0;
	dt.network = {
		getRooms: function (callback) {
			getRoomsCalls++;
			callback(null, roomCounts);
		}
	};
	const calls = {
		keep: 0,
		stop: 0,
		browse: 0,
		private: 0,
		close: 0
	};
	const options = {
		attemptedRooms: ["main", "main1", "main2"],
		onKeepLooking: function () { calls.keep++; },
		onStopLooking: function () { calls.stop++; },
		onBrowseRooms: function () { calls.browse++; },
		onCreatePrivate: function () { calls.private++; },
		onClose: function () { calls.close++; }
	};

	assert.equal(dt.openRoomFullDialog(options), true);
	let state = dt.roomFullDialog;
	assert.ok(state);
	assert.equal(dt.container.children.length, 1);
	assert.equal(state.backdrop.className, "room-full-backdrop");
	assert.equal(state.dialog.getAttribute("role"), "dialog");
	assert.equal(state.dialog.getAttribute("aria-modal"), "true");
	assert.equal(state.dialog.getAttribute("aria-labelledby"), "roomFullDialogTitle");
	assert.match(state.description.textContent, /main through main2/);
	assert.equal(getRoomsCalls, 1);

	const chips = state.roomGrid.children;
	assert.equal(chips.length, 4);
	const chipByRoom = {};
	for (const chip of chips) {
		const name = chip.children[0].textContent;
		chipByRoom[name] = {
			className: chip.className,
			label: chip.children[1].textContent
		};
	}
	assert.equal(chipByRoom.main.className, "room-full-chip full");
	assert.match(chipByRoom.main.label, /25\/25 .*full/);
	assert.equal(chipByRoom.main1.className, "room-full-chip open");
	assert.match(chipByRoom.main1.label, /24\/25 open/);
	assert.equal(chipByRoom.main7.className, "room-full-chip open");
	assert.equal(state.stopButton.hidden, true);

	// Keep looking starts the searching state and requests a refresh.
	state.primaryButton.dispatch("click", {});
	assert.equal(state.searching, true);
	assert.equal(state.primaryButton.disabled, true);
	assert.equal(state.primaryButton.textContent, "Looking for an open room...");
	assert.equal(state.stopButton.hidden, false);
	assert.match(state.status.textContent, /Checking public rooms/);
	assert.equal(calls.keep, 1);
	assert.equal(getRoomsCalls, 2);

	// Stop looking returns the picker to its idle state.
	state.stopButton.dispatch("click", {});
	assert.equal(state.searching, false);
	assert.equal(state.primaryButton.disabled, false);
	assert.equal(state.primaryButton.textContent, "Keep looking for an open room");
	assert.equal(state.stopButton.hidden, true);
	assert.match(state.status.textContent, /Stopped looking/);
	assert.equal(calls.stop, 1);

	// Escape closes and invokes onClose; keydown listener is removed.
	state.primaryButton.dispatch("click", {});
	assert.equal(calls.keep, 2);
	let prevented = false;
	loaded.document.dispatch("keydown", {
		key: "Escape",
		preventDefault: function () { prevented = true; },
		stopPropagation: function () {}
	});
	assert.equal(prevented, true);
	assert.equal(dt.roomFullDialog, null);
	assert.equal(dt.container.children.length, 0);
	assert.equal(calls.close, 1);
	assert.equal((loaded.document.listeners.keydown || []).length, 0);

	// Browse and create-private close the picker without the generic onClose path.
	dt.openRoomFullDialog(options);
	state = dt.roomFullDialog;
	state.browseButton.dispatch("click", {});
	assert.equal(calls.browse, 1);
	assert.equal(calls.close, 1);
	assert.equal(dt.roomFullDialog, null);
	assert.equal(dt.container.children.length, 0);

	dt.openRoomFullDialog(options);
	state = dt.roomFullDialog;
	state.privateButton.dispatch("click", {});
	assert.equal(calls.private, 1);
	assert.equal(calls.close, 1);
	assert.equal(dt.roomFullDialog, null);

	// Clicking the backdrop also closes through onClose.
	dt.openRoomFullDialog(options);
	state = dt.roomFullDialog;
	state.backdrop.dispatch("click", { target: state.backdrop });
	assert.equal(calls.close, 2);
	assert.equal(dt.roomFullDialog, null);
});

test("room-full picker styles and copy are included in the client bundle sources", function () {
	const css = fs.readFileSync(path.join(root, "src", "client", "src", "css", "room-full.css"), "utf8");
	assert.match(css, /\.room-full-backdrop/);
	assert.match(css, /\.room-full-dialog/);
	assert.match(css, /\.room-full-grid/);
	assert.match(css, /\.room-full-button-primary/);
	assert.match(css, /@media \(max-width: 560px\)/);
	const source = fs.readFileSync(drawTogetherPath, "utf8");
	assert.match(source, /openRoomFullDialog/);
	assert.match(source, /ROOM_FULL_PICKER_AFTER/);
	assert.match(source, /Keep looking for an open room/);
	assert.match(source, /Browse public rooms/);
	assert.match(source, /Create private room/);
});
