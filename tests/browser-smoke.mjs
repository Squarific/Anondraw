import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const BASE_URL = (process.env.ANONDRAW_BASE_URL || "http://127.0.0.1:4300").replace(/\/+$/, "");
const FULL_STACK = process.env.ANONDRAW_SMOKE_FULL === "1";
const NAVIGATION_TIMEOUT = 15000;

const STATIC_ROUTES = [
	{ path: "/", h1: true, main: true },
	{ path: "/faq", h1: true, main: true, includes: ["drawsomething", "pictionairy"] },
	{ path: "/guides", h1: true, main: true },
	{ path: "/about", h1: true, main: true },
	{ path: "/draw-online", h1: true, main: true },
	{ path: "/draw-with-friends", h1: true, main: true },
	{ path: "/drawing-game", h1: true, main: true },
	{ path: "/gallery", h1: true, main: true },
	{ path: "/rules", h1: true, main: true, includes: ["Community rules"] },
	{ path: "/appeal", h1: true, main: false, includes: ["Appeal a ban"] },
	{ path: "/feedback", h1: true, main: true, includes: ["Feedback"] }
];

const FULL_STACK_ROUTES = [
	{ path: "/search", h1: true, main: true },
	{ path: "/collab#main", h1: false, main: false, collab: true }
];

function findChrome() {
	const candidates = [
		process.env.CHROME_BIN,
		process.env.CHROME_PATH,
		process.platform === "win32" && "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
		process.platform === "win32" && "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
		process.platform === "win32" && path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
		process.platform === "darwin" && "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		"/usr/bin/google-chrome",
		"/usr/bin/google-chrome-stable",
		"/usr/bin/chromium",
		"/usr/bin/chromium-browser",
		"/snap/bin/chromium"
	].filter(Boolean);
	for (const candidate of candidates) {
		if (fs.existsSync(candidate)) return candidate;
	}
	throw new Error("Chrome/Chromium not found. Set CHROME_BIN to the browser executable.");
}

function getFreePort() {
	return new Promise(function (resolve, reject) {
		const server = net.createServer();
		server.on("error", reject);
		server.listen(0, "127.0.0.1", function () {
			const port = server.address().port;
			server.close(function () { resolve(port); });
		});
	});
}

function sleep(ms) {
	return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function waitForPageTarget(port) {
	const deadline = Date.now() + 20000;
	while (Date.now() < deadline) {
		try {
			const response = await fetch("http://127.0.0.1:" + port + "/json/list");
			if (response.ok) {
				const targets = await response.json();
				const page = targets.find(function (target) { return target.type === "page" && target.webSocketDebuggerUrl; });
				if (page) return page.webSocketDebuggerUrl;
			}
		} catch (err) {
			// Chrome is still starting.
		}
		await sleep(100);
	}
	throw new Error("Chrome DevTools endpoint did not become ready.");
}

class CDP {
	constructor(wsUrl) {
		this.wsUrl = wsUrl;
		this.ws = null;
		this.nextId = 1;
		this.pending = new Map();
		this.listeners = [];
	}

	connect() {
		return new Promise((resolve, reject) => {
			this.ws = new WebSocket(this.wsUrl);
			this.ws.addEventListener("open", () => resolve());
			this.ws.addEventListener("error", (event) => reject(new Error("CDP WebSocket error: " + (event.message || "connection failed"))));
			this.ws.addEventListener("message", (event) => {
				const raw = typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8");
				const message = JSON.parse(raw);
				if (message.id) {
					const pending = this.pending.get(message.id);
					if (!pending) return;
					this.pending.delete(message.id);
					if (message.error) pending.reject(new Error(message.error.message || JSON.stringify(message.error)));
					else pending.resolve(message.result || {});
					return;
				}
				for (const listener of this.listeners) listener(message);
			});
		});
	}

	send(method, params) {
		return new Promise((resolve, reject) => {
			const id = this.nextId++;
			const timeout = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error("CDP timeout: " + method));
			}, 30000);
			this.pending.set(id, {
				resolve: function (value) { clearTimeout(timeout); resolve(value); },
				reject: function (err) { clearTimeout(timeout); reject(err); }
			});
			this.ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
		});
	}

	onMessage(listener) {
		this.listeners.push(listener);
	}

	close() {
		if (this.ws) {
			try { this.ws.close(); } catch (err) {}
		}
	}
}

async function main() {
	const chromePath = findChrome();
	const port = await getFreePort();
	const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-browser-smoke-"));
	const chromeArgs = [
		"--headless=new",
		"--disable-gpu",
		"--no-sandbox",
		"--disable-dev-shm-usage",
		"--no-first-run",
		"--no-default-browser-check",
		"--ignore-certificate-errors",
		"--hide-scrollbars",
		"--window-size=1280,900",
		"--remote-debugging-port=" + port,
		"--user-data-dir=" + profileDir
	];
	if (process.env.ANONDRAW_SMOKE_OFFLINE === "1") {
		// Simulate the static CI environment where no localhost API servers exist.
		chromeArgs.push("--host-resolver-rules=MAP localhost 127.0.0.2");
	}
	chromeArgs.push("about:blank");
	const chrome = spawn(chromePath, chromeArgs, { stdio: ["ignore", "ignore", "pipe"] });
	let chromeStderr = "";
	chrome.stderr.on("data", function (chunk) { chromeStderr += chunk.toString(); });

	let cdp = null;
	const failures = [];
	try {
		const wsUrl = await waitForPageTarget(port);
		cdp = new CDP(wsUrl);
		await cdp.connect();

		let runtimeErrors = [];
		cdp.onMessage(function (message) {
			if (message.method === "Runtime.exceptionThrown") {
				const details = message.params && message.params.exceptionDetails;
				const text = details && (details.exception && details.exception.description || details.text) || "Uncaught exception";
				runtimeErrors.push(text);
			}
			if (message.method === "Log.entryAdded") {
				const entry = message.params && message.params.entry;
				if (entry && entry.level === "error" && (entry.source === "javascript" || entry.source === "console-api")) {
					runtimeErrors.push(entry.text || "Console error");
				}
			}
		});

		async function evaluate(expression) {
			const result = await cdp.send("Runtime.evaluate", { expression: expression, returnByValue: true, awaitPromise: true });
			if (result.exceptionDetails) {
				throw new Error("Evaluation failed: " + JSON.stringify(result.exceptionDetails).slice(0, 300));
			}
			return result.result ? result.result.value : undefined;
		}

		await cdp.send("Page.enable");
		await cdp.send("Runtime.enable");
		await cdp.send("Log.enable");

		async function waitForReady() {
			const deadline = Date.now() + NAVIGATION_TIMEOUT;
			while (Date.now() < deadline) {
				try {
					const ready = await evaluate("document.readyState === 'complete' && location.origin === " + JSON.stringify(new URL(BASE_URL).origin));
					if (ready) return;
				} catch (err) {}
				await sleep(100);
			}
			throw new Error("Page did not finish loading within " + NAVIGATION_TIMEOUT + "ms");
		}

		const auditExpression = `(function () {
			function visible(el) {
				if (!el || !el.isConnected) return false;
				if (el.hidden) return false;
				const style = window.getComputedStyle(el);
				if (style.display === "none" || style.visibility === "hidden") return false;
				return el.getClientRects().length > 0;
			}
			function accessibleName(el) {
				const aria = (el.getAttribute("aria-label") || "").trim();
				if (aria) return aria;
				const labelledBy = el.getAttribute("aria-labelledby");
				if (labelledBy) {
					const text = labelledBy.split(/\\s+/).map(function (id) {
						const target = document.getElementById(id);
						return target ? target.textContent.trim() : "";
					}).join(" ").trim();
					if (text) return text;
				}
				const title = (el.getAttribute("title") || "").trim();
				if (title) return title;
				const text = (el.textContent || "").trim();
				if (text) return text;
				if (el.tagName === "IMG") {
					const alt = (el.getAttribute("alt") || "").trim();
					if (alt) return alt;
				}
				const labelledImage = el.querySelector && el.querySelector("img[alt]");
				if (labelledImage && (labelledImage.getAttribute("alt") || "").trim()) return labelledImage.getAttribute("alt").trim();
				return "";
			}
			const ids = Object.create(null);
			const duplicateIds = [];
			for (const element of document.querySelectorAll("[id]")) {
				if (ids[element.id]) duplicateIds.push(element.id);
				ids[element.id] = true;
			}
			const visibleImages = Array.from(document.images).filter(visible);
			const missingAlt = visibleImages.filter(function (img) { return !img.hasAttribute("alt"); }).map(function (img) { return img.src || "img"; });
			const unnamedButtons = Array.from(document.querySelectorAll("button")).filter(function (button) {
				return visible(button) && !accessibleName(button);
			}).map(function (button) { return button.className || button.id || "button"; });
			const unnamedLinks = Array.from(document.querySelectorAll("a[href]")).filter(function (link) {
				return visible(link) && !accessibleName(link);
			}).map(function (link) { return link.getAttribute("href"); });
			const visibleH1 = Array.from(document.querySelectorAll("h1")).filter(visible);
			const mainCount = Array.from(document.querySelectorAll("main")).filter(visible).length;
			const bodyText = document.body ? document.body.textContent || "" : "";
			return {
				title: document.title || "",
				overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
				scrollWidth: document.documentElement.scrollWidth,
				innerWidth: window.innerWidth,
				h1Count: visibleH1.length,
				mainCount: mainCount,
				missingAlt: missingAlt,
				unnamedButtons: unnamedButtons,
				unnamedLinks: unnamedLinks,
				duplicateIds: duplicateIds,
				bodyText: bodyText,
				chatSendTag: document.querySelector(".drawtogether-chat-container .button-small") ? document.querySelector(".drawtogether-chat-container .button-small").tagName : null,
				chatLogRole: document.querySelector(".messagecontainer") ? document.querySelector(".messagecontainer").getAttribute("role") : null
			};
		})()`;

		const routes = STATIC_ROUTES.concat(FULL_STACK ? FULL_STACK_ROUTES : []);
		const viewports = [
			{ name: "desktop", width: 1280, height: 900, mobile: false },
			{ name: "mobile", width: 375, height: 800, mobile: true }
		];

		for (const viewport of viewports) {
			await cdp.send("Emulation.setDeviceMetricsOverride", {
				width: viewport.width,
				height: viewport.height,
				deviceScaleFactor: 1,
				mobile: viewport.mobile
			});
			for (const route of routes) {
				runtimeErrors = [];
				const url = BASE_URL + route.path;
				await cdp.send("Page.navigate", { url: url });
				try {
					await waitForReady();
					await sleep(route.path.indexOf("/collab") === 0 ? 1800 : 450);
					const audit = await evaluate(auditExpression);
					const problems = [];
					if (!audit.title || audit.title === "Old title") problems.push("bad title");
					if (audit.overflow) problems.push("horizontal overflow (" + audit.scrollWidth + ">" + audit.innerWidth + ")");
					if (route.h1 && audit.h1Count !== 1) problems.push("visible h1 count=" + audit.h1Count);
					if (route.main && audit.mainCount < 1) problems.push("missing visible main");
					if (audit.missingAlt.length) problems.push("img missing alt: " + audit.missingAlt.slice(0, 3).join(", "));
					if (audit.unnamedButtons.length) problems.push("unnamed buttons: " + audit.unnamedButtons.slice(0, 3).join(", "));
					if (audit.unnamedLinks.length) problems.push("unnamed links: " + audit.unnamedLinks.slice(0, 3).join(", "));
					if (audit.duplicateIds.length) problems.push("duplicate ids: " + audit.duplicateIds.slice(0, 3).join(", "));
					for (const text of route.includes || []) {
						if (audit.bodyText.indexOf(text) === -1) problems.push("missing text: " + text);
					}
					if (route.collab) {
						if (audit.chatSendTag !== "BUTTON") problems.push("collab send control is not a button: " + audit.chatSendTag);
						if (audit.chatLogRole !== "log") problems.push("collab message log role=" + audit.chatLogRole);
					}
					if (runtimeErrors.length) problems.push("runtime errors: " + runtimeErrors.slice(0, 2).join(" | "));
					if (problems.length) {
						failures.push(viewport.name + " " + route.path + ": " + problems.join("; "));
						console.error("FAIL " + viewport.name + " " + route.path + " -> " + problems.join("; "));
					} else {
						console.log("PASS " + viewport.name + " " + route.path);
					}
				} catch (err) {
					failures.push(viewport.name + " " + route.path + ": " + (err.message || err));
					console.error("FAIL " + viewport.name + " " + route.path + " -> " + (err.message || err));
				}
			}
		}
	} finally {
		if (cdp) cdp.close();
		try { chrome.kill(); } catch (err) {}
		await sleep(300);
		try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (err) {}
	}

	if (failures.length) {
		if (chromeStderr && process.env.ANONDRAW_SMOKE_DEBUG === "1") console.error(chromeStderr.slice(-2000));
		console.error("\nBrowser smoke failed with " + failures.length + " issue(s).");
		process.exitCode = 1;
	} else {
		console.log("\nBrowser smoke passed.");
	}
}

main().catch(function (err) {
	console.error(err && err.stack || err);
	process.exitCode = 1;
});
