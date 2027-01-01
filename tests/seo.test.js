"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const clientSourceRoot = path.join(root, "src", "client", "src");
const scriptsRoot = path.join(clientSourceRoot, "scripts");

function loadSeo(extraGlobals) {
	const sandbox = Object.assign({
		console: console
	}, extraGlobals || {});
	vm.createContext(sandbox);
	const seoPath = path.join(scriptsRoot, "Seo.js");
	vm.runInContext(fs.readFileSync(seoPath, "utf8"), sandbox, { filename: seoPath });
	return sandbox.Seo;
}

class FakeElement {
	constructor(tagName) {
		this.tagName = tagName.toUpperCase();
		this.attributes = {};
		this.children = [];
		this.parentNode = null;
	}
	setAttribute(name, value) {
		this.attributes[name] = String(value);
	}
	getAttribute(name) {
		return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
	}
	appendChild(child) {
		child.parentNode = this;
		this.children.push(child);
		return child;
	}
	removeChild(child) {
		const index = this.children.indexOf(child);
		if (index !== -1) this.children.splice(index, 1);
		child.parentNode = null;
		return child;
	}
}

function createFakeDocument() {
	const head = new FakeElement("head");
	const doc = {
		title: "",
		head: head,
		createElement: function (tagName) {
			return new FakeElement(tagName);
		}
	};
	function addMeta(attribute, key, content) {
		const element = new FakeElement("meta");
		element.setAttribute(attribute, key);
		element.setAttribute("content", content);
		head.appendChild(element);
	}
	addMeta("name", "description", "old description");
	addMeta("name", "robots", "index, follow");
	addMeta("property", "og:title", "old title");
	addMeta("property", "og:description", "old description");
	addMeta("property", "og:type", "website");
	addMeta("property", "og:url", "https://www.anondraw.com/");
	addMeta("name", "twitter:title", "old title");
	addMeta("name", "twitter:description", "old description");
	const canonical = new FakeElement("link");
	canonical.setAttribute("rel", "canonical");
	canonical.setAttribute("href", "https://www.anondraw.com/");
	head.appendChild(canonical);
	return doc;
}

function metaContent(doc, attribute, key) {
	const element = doc.head.children.find(function (child) {
		return child.tagName === "META" && child.getAttribute(attribute) === key;
	});
	return element ? element.getAttribute("content") : null;
}

function readClientSource(relativePath) {
	return fs.readFileSync(path.join(clientSourceRoot, relativePath), "utf8");
}

test("route metadata picks titles, descriptions and canonical URLs", function () {
	const Seo = loadSeo();
	assert.equal(Seo.normalizePath("/faq/?x=1#top"), "/faq");
	assert.equal(Seo.normalizePath("https://www.anondraw.com/collab/"), "/collab");
	assert.equal(Seo.absoluteUrl("/faq/"), "https://www.anondraw.com/faq");

	const home = Seo.getRouteMeta("/");
	assert.equal(home.title, Seo.DEFAULT_TITLE);
	assert.equal(home.canonical, "https://www.anondraw.com/");
	assert.equal(home.robots, "index, follow");

	const gal = Seo.getRouteMeta("/gallery/");
	assert.match(gal.title, /Public Drawing Gallery/);
	assert.match(gal.title, /AnonDraw/);
	assert.equal(gal.canonical, "https://www.anondraw.com/gallery");
	assert.equal(gal.robots, "index, follow");
	assert.ok(gal.description.length <= Seo.MAX_DESCRIPTION_LENGTH);

	const contestEntries = Seo.getRouteMeta("/allentries/3/2026");
	assert.match(contestEntries.title, /March 2026/);
	assert.equal(contestEntries.canonical, "https://www.anondraw.com/allentries/3/2026");

	const profile = Seo.getRouteMeta("/profile/123");
	assert.match(profile.title, /Artist Profile/);
	assert.equal(profile.canonical, "https://www.anondraw.com/profile/123");
	assert.equal(profile.robots, "index, follow");
});

test("private, auth and unknown routes are not indexable", function () {
	const Seo = loadSeo();
	const privateRoutes = ["/messages", "/messages/12/alice", "/settings", "/logout", "/reset"];
	for (const route of privateRoutes) {
		const meta = Seo.getRouteMeta(route);
		assert.match(meta.robots, /noindex/, route);
	}
	const login = Seo.getRouteMeta("/login");
	assert.equal(login.robots, "noindex, follow");
	assert.match(login.title, /Log in/);
	const register = Seo.getRouteMeta("/register");
	assert.equal(register.robots, "noindex, follow");
	const notFound = Seo.getRouteMeta("/this-route-does-not-exist");
	assert.equal(notFound.robots, "noindex, follow");
	assert.equal(notFound.canonical, null);
	assert.match(notFound.title, /Page Not Found/);
});

test("profile metadata uses display name and bio with safe truncation", function () {
	const Seo = loadSeo();
	const meta = Seo.setProfile("/profile/42", {
		id: 42,
		last_username: "Painter",
		bio: "Draws   landscapes\nand robots"
	});
	assert.equal(meta.title, "Painter - Artist Profile | AnonDraw");
	assert.equal(meta.description, "Painter on AnonDraw: Draws landscapes and robots");
	assert.equal(meta.canonical, "https://www.anondraw.com/profile/42");

	const fallback = Seo.getRouteMeta("/profile/42");
	const longBio = Seo.normalizeDescription("x".repeat(300));
	assert.ok(longBio.length <= Seo.MAX_DESCRIPTION_LENGTH);
	assert.ok(longBio.endsWith("..."));
	const unnamed = Seo.getRouteMeta("/profile/42");
	assert.ok(unnamed.title.length > 0);
	assert.equal(fallback.robots, "index, follow");
});

test("apply updates existing head tags, adds missing ones, and removes canonical for noindex pages", function () {
	const doc = createFakeDocument();
	const Seo = loadSeo({ document: doc });
	const faqMeta = Seo.setPath("/faq");
	assert.equal(doc.title, faqMeta.title);
	assert.equal(metaContent(doc, "name", "description"), faqMeta.description);
	assert.equal(metaContent(doc, "name", "robots"), "index, follow");
	assert.equal(metaContent(doc, "property", "og:title"), faqMeta.title);
	assert.equal(metaContent(doc, "property", "og:description"), faqMeta.description);
	assert.equal(metaContent(doc, "property", "og:url"), "https://www.anondraw.com/faq");
	assert.equal(metaContent(doc, "name", "twitter:title"), faqMeta.title);
	const canonical = doc.head.children.find(function (child) {
		return child.tagName === "LINK" && child.getAttribute("rel") === "canonical";
	});
	assert.equal(canonical.getAttribute("href"), "https://www.anondraw.com/faq");

	Seo.setPath("/does-not-exist");
	assert.equal(metaContent(doc, "name", "robots"), "noindex, follow");
	const canonicalAfter = doc.head.children.find(function (child) {
		return child.tagName === "LINK" && child.getAttribute("rel") === "canonical";
	});
	assert.equal(canonicalAfter, undefined);
});

test("index.html has canonical, social metadata, structured data and crawlable noscript content", function () {
	const html = readClientSource("index.html");
	assert.match(html, /\{\{#pageCanonical\}\}<link rel="canonical" href="\{\{ &pageCanonical \}\}" \/>\{\{\/pageCanonical\}\}/);
	assert.match(html, /<meta name="robots" content="\{\{ pageRobots \}\}">/);
	assert.match(html, /<title>\{\{ pageTitle \}\}<\/title>/);
	assert.match(html, /\{\{\{ pageJsonLd \}\}\}/);
	assert.match(html, /<!--seo-prerender-start-->\{\{\{ prerenderHtml \}\}\}<!--seo-prerender-end-->/);
	assert.match(html, /<meta property="og:image" content="https:\/\/www\.anondraw\.com\/images\/promotional\/og-card\.png" \/>/);
	assert.match(html, /<meta property="og:image:width" content="1200" \/>/);
	assert.match(html, /<meta property="og:image:height" content="630" \/>/);
	assert.match(html, /<meta property="og:locale" content="en_US" \/>/);
	assert.match(html, /<meta name="twitter:card" content="summary_large_image" \/>/);
	assert.match(html, /<meta name="twitter:title"/);
	assert.match(html, /<meta name="twitter:description"/);
	assert.match(html, /<meta name="twitter:image"/);

	const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
	assert.ok(ldMatch, "missing JSON-LD block");
	const renderedLd = ldMatch[1]
		.replace(/\{\{ &url \}\}/g, "https://www.anondraw.com/")
		.replace(/\{\{ name \}\}/g, "Anondraw")
		.replace(/\{\{ description \}\}/g, "Draw online with friends.");
	const data = JSON.parse(renderedLd);
	assert.equal(data["@context"], "https://schema.org");
	const types = data["@graph"].map(function (entry) { return entry["@type"]; });
	assert.deepEqual(types, ["WebSite", "Organization", "WebApplication"]);
	const website = data["@graph"].find(function (entry) { return entry["@type"] === "WebSite"; });
	assert.equal(website.potentialAction["@type"], "SearchAction");
	assert.match(website.potentialAction.target.urlTemplate, /\/search\?q=\{search_term_string\}$/);
	const organization = data["@graph"].find(function (entry) { return entry["@type"] === "Organization"; });
	assert.ok(organization.sameAs.includes("https://github.com/Squarific/anondraw"));

	assert.match(html, /<noscript>[\s\S]*<h1>AnonDraw - draw online on an infinite paint canvas<\/h1>/);
	assert.match(html, /<noscript>[\s\S]*href="\/collab"/);
	assert.match(html, /<noscript>[\s\S]*href="\/gallery"/);
	assert.match(html, /<noscript>[\s\S]*href="\/faq"/);

	const info = JSON.parse(fs.readFileSync(path.join(root, "src", "client", "info.json"), "utf8"));
	assert.match(info.description, /paint pad/);
	assert.doesNotMatch(info.description, /interactivly/);
	assert.ok(info.description.length <= 160);
});

test("robots.txt and sitemap.xml expose public pages and keep private routes out", function () {
	const robots = readClientSource("robots.txt");
	assert.match(robots, /^User-agent: \*/m);
	assert.match(robots, /^Allow: \/$/m);
	for (const privatePath of ["/messages", "/settings", "/logout"]) {
		assert.match(robots, new RegExp("^Disallow: " + privatePath + "$", "m"));
	}
	assert.match(robots, /^Sitemap: https:\/\/www\.anondraw\.com\/sitemap\.xml$/m);

	const sitemap = readClientSource("sitemap.xml");
	assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
	assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
	assert.match(sitemap, /<lastmod>\{\{ buildInfo\.builtAt \}\}<\/lastmod>/);
	const locs = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)).map(function (match) { return match[1]; });
	assert.deepEqual(locs, [
		"https://www.anondraw.com/",
		"https://www.anondraw.com/collab",
		"https://www.anondraw.com/gallery",
		"https://www.anondraw.com/feed",
		"https://www.anondraw.com/faq",
		"https://www.anondraw.com/contest",
		"https://www.anondraw.com/draw-online",
		"https://www.anondraw.com/draw-with-friends",
		"https://www.anondraw.com/drawing-game",
		"https://www.anondraw.com/guides",
		"https://www.anondraw.com/guides/how-to-draw-with-friends-online",
		"https://www.anondraw.com/guides/how-to-play-drawing-game-online",
		"https://www.anondraw.com/guides/online-whiteboard-for-teams",
		"https://www.anondraw.com/guides/drawing-games-for-virtual-team-building",
		"https://www.anondraw.com/guides/how-to-draw-on-a-tablet",
		"https://www.anondraw.com/guides/how-to-create-a-private-drawing-room",
		"https://www.anondraw.com/guides/how-to-animate-and-export-drawings",
		"https://www.anondraw.com/about",
		"https://www.anondraw.com/feedback",
		"https://www.anondraw.com/privacy",
		"https://www.anondraw.com/terms",
		"https://www.anondraw.com/rules"
	]);
	for (const loc of locs) {
		assert.match(loc, /^https:\/\/www\.anondraw\.com(?:\/|$)/);
		assert.doesNotMatch(loc, /login|register|messages|settings|logout/);
	}
});

test("router content updates route metadata and profile view updates it with profile data", function () {
	const seenPaths = [];
	const sandbox = {
		location: { pathname: "/faq" },
		Seo: {
			setPath: function (path) {
				seenPaths.push(path);
			}
		}
	};
	vm.createContext(sandbox);
	const anondrawPath = path.join(scriptsRoot, "Anondraw.js");
	vm.runInContext(fs.readFileSync(anondrawPath, "utf8"), sandbox, { filename: anondrawPath });
	const sideContent = {
		firstChild: null,
		children: [],
		appendChild: function (node) {
			this.firstChild = node;
			this.children.push(node);
		},
		removeChild: function () {
			this.firstChild = null;
			this.children = [];
		}
	};
	let activeUpdated = false;
	let linksUpdated = false;
	const fakeInstance = {
		sideMenu: {
			content: sideContent,
			updateActive: function () { activeUpdated = true; }
		},
		router: {
			updatePageLinks: function () { linksUpdated = true; }
		}
	};
	sandbox.Anondraw.prototype.setContent.call(fakeInstance, {});
	assert.deepEqual(seenPaths, ["/faq"]);
	assert.equal(activeUpdated, true);
	assert.equal(linksUpdated, true);

	const profileSource = fs.readFileSync(path.join(scriptsRoot, "Views", "profile.js"), "utf8");
	assert.match(profileSource, /Seo\.setProfile\(location\.pathname, data\)/);
});
