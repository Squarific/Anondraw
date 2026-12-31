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
	constructor(tagName, ownerDocument) {
		this.tagName = String(tagName).toUpperCase();
		this.ownerDocument = ownerDocument || null;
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
		this.clientHeight = 0;
		this.clientWidth = 0;
		this.disabled = false;
		this.type = "";
		this.title = "";
		this.hidden = false;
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
	set innerHTML(value) {
		this.childNodes = [];
		const html = String(value || "");
		const anchorPattern = /<a\s+([^>]*)>([\s\S]*?)<\/a>/gi;
		let lastIndex = 0;
		let match;
		while ((match = anchorPattern.exec(html))) {
			if (match.index > lastIndex) {
				this.appendChild(new FakeText(html.slice(lastIndex, match.index).replace(/<[^>]*>/g, "")));
			}
			const anchor = new FakeElement("a", this.ownerDocument);
			const attrs = match[1] || "";
			const attrPattern = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
			let attrMatch;
			while ((attrMatch = attrPattern.exec(attrs))) {
				anchor.setAttribute(attrMatch[1], attrMatch[2]);
			}
			anchor.appendChild(new FakeText(match[2].replace(/<[^>]*>/g, "")));
			this.appendChild(anchor);
			lastIndex = anchorPattern.lastIndex;
		}
		if (lastIndex < html.length) {
			this.appendChild(new FakeText(html.slice(lastIndex).replace(/<[^>]*>/g, "")));
		}
	}
	appendChild(child) {
		if (child && child.tagName === "DOCUMENT-FRAGMENT") {
			const moved = child.childNodes.slice();
			for (const node of moved) this.appendChild(node);
			return child;
		}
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
	insertBefore(child, referenceNode) {
		if (child.parentNode && typeof child.parentNode.removeChild === "function") {
			child.parentNode.removeChild(child);
		}
		const index = this.childNodes.indexOf(referenceNode);
		if (index === -1) return this.appendChild(child);
		child.parentNode = this;
		this.childNodes.splice(index, 0, child);
		return child;
	}
	remove() {
		if (this.parentNode && typeof this.parentNode.removeChild === "function") {
			this.parentNode.removeChild(this);
		}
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
	removeAttribute(name) {
		delete this.attributes[name];
	}
	addEventListener(type, listener) {
		if (!this.listeners[type]) this.listeners[type] = [];
		this.listeners[type].push(listener);
	}
	removeEventListener(type, listener) {
		const listeners = this.listeners[type];
		if (!listeners) return;
		const index = listeners.indexOf(listener);
		if (index !== -1) listeners.splice(index, 1);
	}
	dispatchEvent(type, event) {
		const listeners = this.listeners[type] || [];
		for (const listener of listeners) listener.call(this, event);
	}
	matches(selector) {
		return String(selector || "").split(",").some(function (part) {
			part = part.trim();
			if (!part) return false;
			if (part.charAt(0) === ".") return this.classList.contains(part.slice(1));
			if (part.charAt(0) === "#") return this.id === part.slice(1);
			const attrMatch = /^([a-zA-Z0-9_-]+)?\[([a-zA-Z0-9_-]+)\]$/.exec(part);
			if (attrMatch) {
				if (attrMatch[1] && this.tagName !== attrMatch[1].toUpperCase()) return false;
				return this.getAttribute(attrMatch[2]) !== null;
			}
			return this.tagName === part.toUpperCase();
		}, this);
	}
	querySelectorAll(selector) {
		const results = [];
		const self = this;
		function walk(node) {
			for (const child of node.children || []) {
				if (typeof child.matches === "function" && child.matches(selector)) results.push(child);
				walk(child);
			}
		}
		walk(self);
		return results;
	}
	querySelector(selector) {
		return this.querySelectorAll(selector)[0] || null;
	}
	focus() {
		if (this.ownerDocument) this.ownerDocument.activeElement = this;
		this.dispatchEvent("focus", { target: this });
	}
	getBoundingClientRect() {
		return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
	}
}

function createDocument() {
	const listeners = {};
	const doc = {
		activeElement: null,
		body: null,
		createElement: function (tagName) { return new FakeElement(tagName, doc); },
		createTextNode: function (text) { return new FakeText(text); },
		createDocumentFragment: function () { return new FakeElement("document-fragment", doc); },
		querySelector: function (selector) { return doc.body.querySelector(selector); },
		addEventListener: function (type, listener) {
			if (!listeners[type]) listeners[type] = [];
			listeners[type].push(listener);
		},
		removeEventListener: function (type, listener) {
			const entries = listeners[type];
			if (!entries) return;
			const index = entries.indexOf(listener);
			if (index !== -1) entries.splice(index, 1);
		},
		dispatchDocumentEvent: function (type, event) {
			const entries = listeners[type] || [];
			for (const listener of entries.slice()) listener.call(doc, event);
		}
	};
	doc.body = new FakeElement("body", doc);
	doc.activeElement = doc.body;
	return doc;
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
