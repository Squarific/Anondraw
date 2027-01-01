"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");

function loadClient(extra) {
	const sandbox = Object.assign({ console: console }, extra || {});
	vm.createContext(sandbox);
	for (const file of ["SeoContent.js", "Seo.js", "ShareLinks.js", "SeoMarkup.js"]) {
		const filePath = path.join(scriptsRoot, file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return sandbox;
}

test("remaining public routes have route-specific prerender metadata and content", function () {
	const { SeoContent, Seo, SeoMarkup } = loadClient();
	const routes = ["/collab", "/gallery", "/feed", "/contest", "/vote", "/search"];
	const titles = new Set();
	for (const route of routes) {
		const page = SeoContent.getPage(route);
		assert.ok(page, "missing page " + route);
		assert.ok(page.heading.length > 0);
		assert.ok(page.sections && page.sections.length > 0);
		assert.ok(!titles.has(page.title), "duplicate title " + page.title);
		titles.add(page.title);
		const meta = Seo.getRouteMeta(route);
		assert.equal(meta.title, page.title);
		assert.equal(meta.canonical, "https://www.anondraw.com" + route);
		if (route === "/vote" || route === "/search") assert.match(meta.robots, /noindex/);
		else assert.equal(meta.robots, "index, follow");
		const html = SeoMarkup.renderRoute(route);
		assert.match(html, /<h1>/);
		assert.match(html, /class="seo-page/);
		assert.ok(html.includes(page.heading.replace(/&/g, "&amp;")));
	}
});

test("auth, private, archive and not-found routes have static shell metadata", function () {
	const { SeoContent, Seo, SeoMarkup } = loadClient();
	const noindexRoutes = ["/appeal", "/login", "/register", "/forgot", "/reset", "/logout", "/settings", "/messages", "/profile", "/new", "/404"];
	for (const route of noindexRoutes) {
		const shell = SeoContent.SHELL_PAGES[route];
		assert.ok(shell, "missing shell " + route);
		const meta = Seo.getRouteMeta(route);
		assert.equal(meta.title, shell.title);
		assert.equal(meta.description, shell.description);
		assert.match(meta.robots, /noindex/);
		const html = SeoMarkup.renderRoute(route);
		assert.match(html, /class="seo-page seo-shell-page"/);
		assert.ok(html.includes(shell.heading));
		assert.match(html, /href="\/collab"/);
	}
	const allEntries = Seo.getRouteMeta("/allentries");
	assert.equal(allEntries.title, "Drawing Contest Entries | AnonDraw");
	assert.equal(allEntries.robots, "index, follow");
	assert.equal(allEntries.canonical, null);
	const notFound = Seo.getRouteMeta("/404");
	assert.equal(notFound.canonical, null);
	assert.match(notFound.robots, /noindex/);
});

test("prerender build covers all route shells and local nginx handles routes and 404", function () {
	const buildSource = fs.readFileSync(path.join(root, "src", "client", "build.js"), "utf8");
	const outputs = [
		"index.html", "faq.html", "draw-online.html", "draw-with-friends.html", "drawing-game.html",
		"collab.html", "gallery.html", "feed.html", "contest.html", "vote.html", "search.html",
		"appeal.html", "login.html", "register.html", "forgot.html", "reset.html", "logout.html", "settings.html",
		"messages.html", "profile.html", "new.html", "allentries.html", "404.html"
	];
	for (const output of outputs) {
		assert.ok(buildSource.includes('"' + output + '"'), "missing prerender output " + output);
	}
	const nginx = fs.readFileSync(path.join(root, "docker", "nginx.default.conf"), "utf8");
	assert.match(nginx, /try_files \$uri \$uri\.html \$uri\/ =404;/);
	assert.match(nginx, /error_page 404 \/404\.html;/);
	assert.match(nginx, /location ~ \^\/messages\/\[\^\/\]\+\/\[\^\/\]\+\$/);
	assert.match(nginx, /location ~ \^\/allentries\/\[0-9\]\+\/\[0-9\]\+\$/);
});

test("share links build social URLs and copy controls", function () {
	const { ShareLinks } = loadClient();
	assert.equal(ShareLinks.absoluteUrl("/gallery"), "https://www.anondraw.com/gallery");
	assert.equal(ShareLinks.absoluteUrl("https://example.test/x"), "https://example.test/x");
	assert.equal(ShareLinks.profileUrl(42), "https://www.anondraw.com/profile/42");
	assert.equal(ShareLinks.roomUrl("private_abc"), "https://www.anondraw.com/invite/private_abc");
	const entries = ShareLinks.build("https://www.anondraw.com/profile/42", "Check out Painter & friends");
	assert.deepEqual(Array.from(entries, function (entry) { return entry.id; }), ["x", "reddit", "facebook", "whatsapp", "discord"]);
	const x = entries[0];
	assert.match(x.href, /^https:\/\/twitter\.com\/intent\/tweet\?text=Check%20out%20Painter%20%26%20friends&url=https%3A%2F%2Fwww\.anondraw\.com%2Fprofile%2F42$/);
	assert.match(entries[1].href, /^https:\/\/www\.reddit\.com\/submit\?title=/);
	assert.match(entries[2].href, /^https:\/\/www\.facebook\.com\/sharer\/sharer\.php\?u=/);
	assert.match(entries[3].href, /^https:\/\/wa\.me\/\?text=/);
	assert.equal(entries[4].href, "https://discord.com/channels/@me");
	assert.equal(entries[4].copyText(), "[Check out Painter & friends](https://www.anondraw.com/profile/42)");

	let copied = null;
	const calls = [];
	const fakeDocument = {
		body: {
			appendChild: function () {},
			removeChild: function () {}
		},
		createElement: function (tag) {
			var element = {
				tagName: String(tag).toUpperCase(),
				attributes: {},
				className: "",
				children: [],
				listeners: {},
				textContent: "",
				style: {},
				setAttribute: function (name, value) { this.attributes[name] = value; },
				appendChild: function (child) { this.children.push(child); return child; },
				addEventListener: function (name, fn) { this.listeners[name] = fn; },
				select: function () {},
				click: function () { if (this.listeners.click) this.listeners.click(); }
			};
			return element;
		},
		execCommand: function (command) {
			copied = command === "copy";
			return copied;
		}
	};
	const dom = loadClient({
		document: fakeDocument,
		location: { href: "https://www.anondraw.com/profile/42" },
		navigator: {}
	});
	const row = dom.ShareLinks.createRow({ url: "https://www.anondraw.com/profile/42", text: "Draw with me" });
	assert.equal(row.className, "share-row");
	const links = row.children[1].children;
	assert.equal(links.length, 6);
	assert.equal(links[0].attributes["aria-label"], "Share on X");
	assert.equal(links[4].attributes["aria-label"], "Share on Discord");
	assert.equal(links[5].className, "share-link share-copy-button");
	links[4].click();
	assert.equal(copied, true);
	assert.equal(links[5].textContent, "Copy link");
	links[5].click();
	assert.equal(copied, true);
	assert.equal(links[5].textContent, "Copied!");
	assert.ok(calls.length === 0);
});

test("static pages expose share rows and OG card metadata", function () {
	const { SeoMarkup, SeoContent } = loadClient();
	const html = SeoMarkup.renderRoute("/draw-online");
	assert.match(html, /class="share-row share-row-static"/);
	assert.match(html, /share-link-x/);
	assert.match(html, /share-link-reddit/);
	assert.match(html, /share-link-facebook/);
	assert.match(html, /share-link-whatsapp/);
	assert.match(html, /share-link-discord/);
	assert.match(html, /https:\/\/twitter\.com\/intent\/tweet\?/);
	assert.ok(fs.existsSync(path.join(root, "src", "client", "dist", "images", "promotional", "og-card.png")));
	assert.ok(SeoContent.PAGES["/gallery"].path === "/gallery");
});

test("profile client and room invite integrate share controls", function () {
	const profileSource = fs.readFileSync(path.join(scriptsRoot, "Views", "profile.js"), "utf8");
	assert.match(profileSource, /ShareLinks\.createRow/);
	assert.match(profileSource, /ShareLinks\.profileUrl\(data\.id\)/);
	const homeSource = fs.readFileSync(path.join(scriptsRoot, "Views", "home.js"), "utf8");
	assert.match(homeSource, /ShareLinks\.createRow/);
	const drawTogetherSource = fs.readFileSync(path.join(scriptsRoot, "DrawTogether.js"), "utf8");
	assert.match(drawTogetherSource, /refreshRoomShareLinks/);
	assert.match(drawTogetherSource, /ShareLinks\.roomUrl\(room\)/);
});
