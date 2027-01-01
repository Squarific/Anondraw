"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");

function loadClient() {
	const sandbox = { console: console };
	vm.createContext(sandbox);
	for (const file of ["SeoContent.js", "Seo.js", "ShareLinks.js", "SeoMarkup.js"]) {
		const filePath = path.join(scriptsRoot, file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return sandbox;
}

function wordCount(text) {
	return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

const guideRoutes = [
	"/guides",
	"/guides/how-to-draw-with-friends-online",
	"/guides/how-to-play-drawing-game-online",
	"/guides/online-whiteboard-for-teams",
	"/guides/drawing-games-for-virtual-team-building",
	"/guides/how-to-draw-on-a-tablet"
];

test("guide and about pages have unique SEO metadata and useful copy", function () {
	const { SeoContent, Seo, SeoMarkup } = loadClient();
	const routes = guideRoutes.concat(["/about"]);
	const titles = new Set();
	const descriptions = new Set();
	for (const route of routes) {
		const page = SeoContent.getPage(route);
		assert.ok(page, "missing page " + route);
		assert.ok(page.title.length > 0 && page.title.length <= 72, route + " title length " + page.title.length);
		const description = Seo.normalizeDescription(page.description);
		assert.ok(description.length > 40 && description.length <= 160, route + " description length " + description.length);
		assert.ok(!titles.has(page.title), "duplicate title " + page.title);
		assert.ok(!descriptions.has(description), "duplicate description " + route);
		titles.add(page.title);
		descriptions.add(description);
		const meta = Seo.getRouteMeta(route);
		assert.equal(meta.title, page.title);
		assert.equal(meta.canonical, "https://www.anondraw.com" + route);
		assert.equal(meta.robots, "index, follow");

		const parts = [page.heading, page.lead].concat(page.highlights || []);
		for (const section of page.sections) {
			parts.push(section.heading);
			parts.push.apply(parts, section.paragraphs || []);
			parts.push.apply(parts, section.bullets || []);
		}
		assert.ok(wordCount(parts.join(" ")) >= 150, route + " copy is too thin");

		const html = SeoMarkup.renderRoute(route);
		assert.match(html, /<h1>/);
		assert.match(html, /class="seo-page"/);
		assert.match(html, /share-row share-row-static/);
		assert.match(html, /seo-content-section/);
		assert.ok(html.includes(page.heading.replace(/&/g, "&amp;")));
		const schema = Seo.getStructuredDataForPath(route);
		assert.ok(schema.some(function (item) { return item["@type"] === "BreadcrumbList"; }));
	}
});

test("guides index links to every guide and footer includes guides and about", function () {
	const { SeoContent, SeoMarkup } = loadClient();
	const indexHtml = SeoMarkup.renderRoute("/guides");
	for (const route of guideRoutes.slice(1)) {
		assert.ok(indexHtml.includes('href="' + route + '"'), "guides index missing " + route);
	}
	assert.match(indexHtml, /href="\/guides" data-navigo>Guides<\/a>/);
	assert.match(indexHtml, /href="\/about" data-navigo>About<\/a>/);
	const aboutHtml = SeoMarkup.renderRoute("/about");
	assert.match(aboutHtml, /href="https:\/\/github\.com\/Squarific\/anondraw" target="_blank" rel="noopener noreferrer"/);
	assert.doesNotMatch(aboutHtml, /href="https:\/\/github\.com\/Squarific\/anondraw" data-navigo/);
	assert.ok(SeoContent.PAGES["/guides"]);
});

test("guide routes, prerender outputs and sitemap entries are wired up", function () {
	const buildSource = fs.readFileSync(path.join(root, "src", "client", "build.js"), "utf8");
	assert.match(buildSource, /"guides\.html"/);
	for (const route of guideRoutes.slice(1)) {
		const output = route.replace(/^\//, "") + ".html";
		assert.ok(buildSource.includes('"' + output + '"'), "missing build output " + output);
	}
	assert.ok(buildSource.includes('"about.html"'));
	const anondrawSource = fs.readFileSync(path.join(scriptsRoot, "Anondraw.js"), "utf8");
	assert.match(anondrawSource, /\.on\('\/guides'/);
	assert.match(anondrawSource, /\.on\('\/guides\/:slug'/);
	assert.match(anondrawSource, /\.on\('\/about'/);
	const sitemap = fs.readFileSync(path.join(root, "src", "client", "src", "sitemap.xml"), "utf8");
	for (const route of guideRoutes.concat(["/about"])) {
		assert.ok(sitemap.includes("<loc>https://www.anondraw.com" + route + "</loc>"), "sitemap missing " + route);
	}
	const homeSource = fs.readFileSync(path.join(scriptsRoot, "Views", "home.js"), "utf8");
	assert.match(homeSource, /href: "\/guides"/);
});
