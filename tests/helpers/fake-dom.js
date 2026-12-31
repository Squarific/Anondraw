"use strict";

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
	toggle(token, force) {
		const shouldHave = typeof force === "boolean" ? force : !this.tokens.has(token);
		if (shouldHave) this.tokens.add(token);
		else this.tokens.delete(token);
		this.element._className = Array.from(this.tokens).join(" ");
		return shouldHave;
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

function findAllByClass(rootNode, className, results) {
	results = results || [];
	if (rootNode.classList && rootNode.classList.contains(className)) results.push(rootNode);
	const children = rootNode.children || [];
	for (const child of children) findAllByClass(child, className, results);
	return results;
}

module.exports = {
	classTokens: classTokens,
	FakeText: FakeText,
	FakeElement: FakeElement,
	createDocument: createDocument,
	createEvent: createEvent,
	findByClass: findByClass,
	findAllByClass: findAllByClass
};
