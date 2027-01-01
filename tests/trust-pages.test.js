"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");
const SeoPages = require(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"));

function loadClient() {
	const sandbox = { console: console };
	vm.createContext(sandbox);
	for (const file of ["SeoContent.js", "Seo.js", "ShareLinks.js", "SeoMarkup.js"]) {
		const filePath = path.join(scriptsRoot, file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return sandbox;
}

function pageText(page) {
	const parts = [page.heading, page.lead].concat(page.highlights || []);
	for (const section of page.sections || []) {
		parts.push(section.heading);
		parts.push.apply(parts, section.paragraphs || []);
		parts.push.apply(parts, section.bullets || []);
	}
	return parts.join(" ");
}

function wordCount(text) {
	return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

test("trust pages have unique metadata, substantial copy and crawlable structure", function () {
	const { SeoContent, Seo, SeoMarkup } = loadClient();
	const routes = ["/privacy", "/terms", "/rules"];
	const titles = new Set();
	const descriptions = new Set();
	for (const route of routes) {
		const page = SeoContent.getPage(route);
		assert.ok(page, "missing page " + route);
		assert.ok(page.title.length > 0 && page.title.length <= 72, route + " title length " + page.title.length);
		const description = Seo.normalizeDescription(page.description);
		assert.ok(description.length > 60 && description.length <= 160, route + " description length " + description.length);
		assert.ok(!titles.has(page.title), "duplicate title " + page.title);
		assert.ok(!descriptions.has(description), "duplicate description " + route);
		titles.add(page.title);
		descriptions.add(description);

		const meta = Seo.getRouteMeta(route);
		assert.equal(meta.title, page.title);
		assert.equal(meta.description, page.description);
		assert.equal(meta.canonical, "https://www.anondraw.com" + route);
		assert.equal(meta.robots, "index, follow");
		assert.ok(page.sections.length >= 4, route + " needs policy sections");
		assert.ok((page.related || []).length >= 2, route + " needs related links");
		assert.ok(wordCount(pageText(page)) >= 250, route + " copy is too thin");

		const html = SeoMarkup.renderRoute(route);
		assert.match(html, /<h1>/);
		assert.match(html, /class="seo-page"/);
		assert.match(html, /class="seo-content-section"/);
		assert.match(html, /class="share-row share-row-static"/);
		assert.ok(html.includes(page.heading.replace(/&/g, "&amp;")));
		assert.match(html, /href="\/privacy" data-navigo>Privacy<\/a>/);
		assert.match(html, /href="\/terms" data-navigo>Terms<\/a>/);
		assert.match(html, /href="\/rules" data-navigo>Rules<\/a>/);
		const schema = Seo.getStructuredDataForPath(route);
		assert.ok(schema.some(function (item) { return item["@type"] === "BreadcrumbList"; }));
	}
});

test("privacy policy covers accounts, messages, analytics, third parties and choices", function () {
	const { SeoContent } = loadClient();
	const text = pageText(SeoContent.getPage("/privacy"));
	assert.match(text, /email address/i);
	assert.match(text, /hashed password/i);
	assert.match(text, /private messages/i);
	assert.match(text, /local storage/i);
	assert.match(text, /Do Not Track/i);
	assert.match(text, /Global Privacy Control/i);
	assert.match(text, /daily aggregate counts/i);
	assert.match(text, /IP addresses/i);
	assert.match(text, /Google Fonts/i);
	assert.doesNotMatch(text, /Idea Informer/i);
	assert.doesNotMatch(text, /Google Ads/i);
	assert.match(text, /public feedback/i);
	assert.match(text, /Discord/i);
	assert.match(text, /PayPal/i);
	assert.match(text, /GitHub/i);
	assert.match(text, /delete/i);
});

test("terms cover acceptable use, content licence, contests, Premium and liability", function () {
	const { SeoContent } = loadClient();
	const text = pageText(SeoContent.getPage("/terms"));
	assert.match(text, /keep ownership/i);
	assert.match(text, /non-exclusive/i);
	assert.match(text, /Creative Commons/i);
	assert.match(text, /NSFW/i);
	assert.match(text, /10 years/i);
	assert.match(text, /weighted by reputation/i);
	assert.match(text, /Premium/i);
	assert.match(text, /PayPal/i);
	assert.match(text, /as-is/i);
	assert.match(text, /not liable/i);
});

test("community rules cover respect, griefing, reports, contests and enforcement", function () {
	const { SeoContent } = loadClient();
	const text = pageText(SeoContent.getPage("/rules"));
	assert.match(text, /griefing/i);
	assert.match(text, /harassment/i);
	assert.match(text, /Report post/i);
	assert.match(text, /NSFW/i);
	assert.match(text, /private rooms/i);
	assert.match(text, /Contest entries/i);
	assert.match(text, /alt accounts/i);
	assert.match(text, /ban accounts for up to 10 years/i);
	assert.match(text, /GitHub/i);
});

test("trust page routes, prerender outputs, footers, sitemaps and static SEO list are wired up", function () {
	const routes = ["/privacy", "/terms", "/rules"];
	const buildSource = fs.readFileSync(path.join(root, "src", "client", "build.js"), "utf8");
	const anondrawSource = fs.readFileSync(path.join(scriptsRoot, "Anondraw.js"), "utf8");
	const sitemap = fs.readFileSync(path.join(root, "src", "client", "src", "sitemap.xml"), "utf8");
	for (const route of routes) {
		const output = route.slice(1) + ".html";
		assert.ok(buildSource.includes('"' + output + '"'), "missing prerender output " + output);
		assert.match(anondrawSource, new RegExp("\\.on\\('" + route + "'"));
		assert.ok(sitemap.includes("<loc>https://www.anondraw.com" + route + "</loc>"), "sitemap missing " + route);
		assert.ok(SeoPages.STATIC_PAGES.includes(route), "SeoPages.STATIC_PAGES missing " + route);
	}
	const pagesSitemap = SeoPages.renderPagesSitemap("2027-01-01T00:00:00.000Z");
	for (const route of routes) {
		assert.ok(pagesSitemap.includes("<loc>https://www.anondraw.com" + route + "</loc>"), "server pages sitemap missing " + route);
	}
	const footer = fs.readFileSync(path.join(scriptsRoot, "SeoMarkup.js"), "utf8");
	for (const route of routes) {
		assert.ok(footer.includes('href="' + route + '" data-navigo>'), "footer missing " + route);
	}
	const homeView = fs.readFileSync(path.join(scriptsRoot, "Views", "home.js"), "utf8");
	assert.match(homeView, /SeoMarkup\.renderFooter\(\)/);
});
