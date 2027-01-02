"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");

const root = path.resolve(__dirname, "..");
const controlsPath = path.join(root, "src", "client", "vendor", "paintjs", "depends", "Controls.js");

function loadControls() {
	const document = fakeDom.createDocument();
	const sandbox = {
		console: console,
		document: document,
		localStorage: { getItem: function () { return null; }, setItem: function () {} }
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(controlsPath, "utf8"), sandbox, { filename: controlsPath });
	return { Controls: sandbox.Controls, document: document };
}

test("integer controls give minus, plus and input descriptive accessible names", function () {
	const { Controls, document } = loadControls();
	const container = document.createElement("div");
	let value = 5;
	const controls = new Controls(container, [{
		name: "tool-size",
		type: "integer",
		text: "Tool size",
		title: "Change the size of the tool",
		min: 1,
		max: 10,
		value: 5,
		action: function (next) { value = next; }
	}]);
	const integer = fakeDom.findByClass(container, "control-integer");
	assert.ok(integer);
	const buttons = fakeDom.findAllByClass(integer, "control-button");
	assert.equal(buttons.length, 2);
	assert.equal(buttons[0].getAttribute("aria-label"), "Decrease Tool size");
	assert.equal(buttons[0].title, "Decrease Tool size");
	assert.equal(buttons[1].getAttribute("aria-label"), "Increase Tool size");
	assert.equal(buttons[1].title, "Increase Tool size");
	const input = controls.byName["tool-size"].input;
	assert.equal(input.getAttribute("aria-label"), "Change the size of the tool");
	assert.ok(value);
});

test("icon control buttons populate image alt text and button accessible names", function () {
	const { Controls, document } = loadControls();
	const container = document.createElement("div");
	new Controls(container, [{
		name: "zoom-in",
		type: "button",
		image: "images/icons/zoomin.png",
		title: "Zoom in",
		action: function () {}
	}, {
		name: "custom-alt",
		type: "button",
		image: "images/icons/zoomin.png",
		title: "Zoom in title",
		alt: "Custom zoom alt",
		action: function () {}
	}]);
	const images = fakeDom.findAllByClass(container, "control-button").map(function (button) {
		return button.children.filter(function (child) { return child.tagName === "IMG"; })[0];
	});
	assert.equal(images[0].alt, "Zoom in");
	assert.equal(images[0].parentNode.getAttribute("aria-label"), "Zoom in");
	assert.equal(images[1].alt, "Custom zoom alt");
	assert.equal(images[1].parentNode.getAttribute("aria-label"), "Custom zoom alt");
});
