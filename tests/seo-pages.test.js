"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const clientSourceRoot = path.join(root, "src", "client", "src");
const scriptsRoot = path.join(clientSourceRoot, "scripts");
const SeoPages = require(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"));

function loadClientSeo(extra) {
	const sandbox = Object.assign({ console: console }, extra || {});
	vm.createContext(sandbox);
	const files = ["ReputationBenefits.js", "SeoContent.js", "Seo.js", "ShareLinks.js", "SeoMarkup.js"];
	for (const file of files) {
		const filePath = path.join(scriptsRoot, file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return sandbox;
}

function plain(value) {
	return JSON.parse(JSON.stringify(value));
}

function wordCount(text) {
	return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

test("landing pages contain unique keyword-focused metadata and substantial copy", function () {
	const { SeoContent, Seo } = loadClientSeo();
	const expectations = {
		"/draw-online": /draw online/i,
		"/draw-with-friends": /draw with friends/i,
		"/drawing-game": /drawing game/i
	};
	const titles = new Set();
	const descriptions = new Set();
	for (const route of Object.keys(expectations)) {
		const page = SeoContent.getPage(route);
		assert.ok(page, "missing page " + route);
		assert.match(page.title, expectations[route]);
		assert.match(page.description, expectations[route]);
		assert.ok(page.title.length <= 70, route + " title too long: " + page.title.length);
		assert.ok(page.description.length <= 160, route + " description too long");
		assert.ok(page.heading.length > 0);
		assert.ok(page.sections.length >= 3);
		assert.ok(page.related.length >= 3);
		titles.add(page.title);
		descriptions.add(page.description);

		const textParts = [page.heading, page.lead].concat(page.highlights || []);
		for (const section of page.sections) {
			textParts.push(section.heading);
			textParts.push.apply(textParts, section.paragraphs || []);
			textParts.push.apply(textParts, section.bullets || []);
		}
		assert.ok(wordCount(textParts.join(" ")) >= 220, route + " copy is too thin");

		const meta = Seo.getRouteMeta(route);
		assert.equal(meta.title, page.title);
		assert.equal(meta.description, page.description);
		assert.equal(meta.canonical, "https://www.anondraw.com" + route);
		assert.equal(meta.robots, "index, follow");
	}
	assert.equal(titles.size, 3);
	assert.equal(descriptions.size, 3);
	assert.equal(SeoContent.getPage("/draw-online/").path, "/draw-online");
});

test("home and FAQ content is expanded and shared between client and prerender", function () {
	const { SeoContent, SeoMarkup, Seo } = loadClientSeo();
	assert.ok(SeoContent.HOME_SECTIONS.length >= 3);
	const homeWords = wordCount(SeoContent.HOME_SECTIONS.map(function (section) {
		return [section.heading].concat(section.paragraphs || [], section.bullets || []).join(" ");
	}).join(" "));
	assert.ok(homeWords >= 180, "home info copy too thin");

	const questions = SeoContent.getFaqQuestions();
	assert.ok(questions.length >= 24);
	const questionText = questions.map(function (item) { return item.question; }).join(" | ");
	assert.match(questionText, /Do I need an account to draw online\?/);
	assert.match(questionText, /Can I draw on a tablet or phone\?/);
	assert.match(questionText, /How do I create a private drawing room\?/);
	assert.match(questionText, /Is AnonDraw free to use\?/);
	const answerText = questions.map(function (item) { return item.answer; }).join(" ");
	assert.doesNotMatch(answerText, /__REPUTATION_BENEFITS__/);
	assert.match(answerText, /At 2 reputation, you can draw while zoomed out\./);

	const faqHtml = SeoMarkup.renderRoute("/faq");
	assert.match(faqHtml, /<h1>AnonDraw FAQ<\/h1>/);
	assert.match(faqHtml, /class="question-container"/);
	assert.match(faqHtml, /How do I create a private drawing room\?/);
	assert.match(faqHtml, /data-navigo/);

	const homeHtml = SeoMarkup.renderRoute("/");
	assert.match(homeHtml, /What is AnonDraw\?/);
	assert.match(homeHtml, /Ways to use AnonDraw/);
	assert.match(homeHtml, /href="\/draw-online"/);
	assert.match(homeHtml, /href="\/draw-with-friends"/);
	assert.match(homeHtml, /href="\/drawing-game"/);

	const structuredFaq = Seo.getStructuredDataForPath("/faq");
	const faqSchema = structuredFaq.find(function (item) { return item["@type"] === "FAQPage"; });
	assert.ok(faqSchema);
	assert.equal(faqSchema.mainEntity.length, questions.length);
	assert.doesNotMatch(faqSchema.mainEntity[0].acceptedAnswer.text, /<a /);
	assert.ok(structuredFaq.some(function (item) { return item["@type"] === "BreadcrumbList"; }));

	const landingSchema = Seo.getStructuredDataForPath("/drawing-game");
	assert.ok(landingSchema.some(function (item) { return item["@type"] === "BreadcrumbList"; }));
	assert.equal(Seo.getStructuredDataForPath("/").length, 0);
});

test("build script prerenders home, FAQ and landing pages and routes serve them", function () {
	const buildSource = fs.readFileSync(path.join(root, "src", "client", "build.js"), "utf8");
	for (const output of ["index.html", "faq.html", "draw-online.html", "draw-with-friends.html", "drawing-game.html"]) {
		assert.match(buildSource, new RegExp('"' + output.replace(".", "\\.") + '"'));
	}
	const anondrawSource = fs.readFileSync(path.join(scriptsRoot, "Anondraw.js"), "utf8");
	assert.match(anondrawSource, /while \(container\.firstChild\) container\.removeChild\(container\.firstChild\);/);
	for (const route of ["/draw-online", "/draw-with-friends", "/drawing-game"]) {
		assert.match(anondrawSource, new RegExp("on\\('" + route + "'"));
	}
	const landingSource = fs.readFileSync(path.join(scriptsRoot, "Views", "landing.js"), "utf8");
	assert.match(landingSource, /SeoMarkup\.renderPageContent/);
});

test("server SEO pages render profile meta, OG tags, JSON-LD and static fallback", function () {
	const template = [
		"<!DOCTYPE html><html lang=\"en\"><head>",
		"<title>Old title</title>",
		"<meta name=\"description\" content=\"old description\">",
		"<meta name=\"robots\" content=\"index, follow\">",
		"<link rel=\"canonical\" href=\"https://www.anondraw.com/\" />",
		"<meta property=\"og:type\" content=\"website\">",
		"<meta property=\"og:title\" content=\"old\">",
		"<meta property=\"og:description\" content=\"old\">",
		"<meta property=\"og:url\" content=\"https://www.anondraw.com/\" />",
		"<meta property=\"og:image\" content=\"https://www.anondraw.com/logo.png\">",
		"<meta property=\"og:image:width\" content=\"580\">",
		"<meta property=\"og:image:height\" content=\"580\">",
		"<meta property=\"og:image:alt\" content=\"old\">",
		"<meta name=\"twitter:title\" content=\"old\">",
		"<meta name=\"twitter:description\" content=\"old\">",
		"<meta name=\"twitter:image\" content=\"old\">",
		"<meta name=\"twitter:image:alt\" content=\"old\">",
		"</head><body><div id=\"fullscreen\"><!--seo-prerender-start-->old home<!--seo-prerender-end--></div>",
		"<script src=\"anondraw.min.js\"></script></body></html>"
	].join("\n");
	const profileImage = "a".repeat(48);
	const profile = {
		last_username: "Painter <script>alert(1)</script>",
		bio: "Draws robots & landscapes\nSecond line",
		profileImage: profileImage,
		reputation: 12
	};
	const html = SeoPages.renderProfilePage(42, profile, template);
	assert.match(html, /<title>Painter &lt;script&gt;alert\(1\)&lt;\/script&gt; - Artist Profile \| AnonDraw<\/title>/);
	assert.match(html, /<link rel="canonical" href="https:\/\/www\.anondraw\.com\/profile\/42" \/>/);
	assert.match(html, /<meta name="description" content="Painter &lt;script&gt;alert\(1\)&lt;\/script&gt; on AnonDraw: Draws robots &amp; landscapes Second line">/);
	assert.match(html, /<meta property="og:type" content="profile">/);
	assert.match(html, /<meta property="og:url" content="https:\/\/www\.anondraw\.com\/profile\/42" \/>/);
	const expectedCard = "https://www.anondraw.com/social-card?title=Painter%20%3Cscript%3Ealert(1)%3C%2Fscript%3E&amp;subtitle=Draws%20robots%20%26%20landscapes%20Second%20line&amp;avatar=" + profileImage;
	assert.ok(html.includes('<meta property="og:image" content="' + expectedCard + '">'), "dynamic social card OG image missing");
	assert.match(html, /<meta property="og:image:width" content="1200">/);
	assert.match(html, /<meta property="og:image:height" content="630">/);
	assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
	assert.match(html, /<meta name="twitter:title" content="Painter/);
	assert.match(html, /<meta name="robots" content="index, follow">/);
	assert.doesNotMatch(html, /old home/);
	assert.match(html, /<div class="seo-page profile-seo-page">/);
	assert.match(html, /Painter &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
	assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
	assert.match(html, /<!--seo-prerender-start--><div class="seo-page profile-seo-page">/);

	const jsonLdMatches = Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g));
	assert.ok(jsonLdMatches.length >= 1);
	const profileSchema = JSON.parse(jsonLdMatches[jsonLdMatches.length - 1][1]);
	assert.equal(profileSchema["@type"], "ProfilePage");
	assert.equal(profileSchema.mainEntity["@type"], "Person");
	assert.equal(profileSchema.mainEntity.name, "Painter <script>alert(1)</script>");
	assert.equal(profileSchema.mainEntity.image, "https://www.anondraw.com/social-card?title=Painter%20%3Cscript%3Ealert(1)%3C%2Fscript%3E&subtitle=Draws%20robots%20%26%20landscapes%20Second%20line&avatar=" + profileImage);

	const plainProfile = SeoPages.renderProfilePage(7, { last_username: "Bob" }, template);
	assert.match(plainProfile, /<title>Bob - Artist Profile \| AnonDraw<\/title>/);
	assert.ok(plainProfile.includes('og:image" content="https://www.anondraw.com/social-card?title=Bob&amp;subtitle=Draws%20and%20shares%20art%20on%20AnonDraw"'));
	assert.match(plainProfile, /<meta property="og:image:width" content="1200">/);
	assert.match(plainProfile, /<meta property="og:image:height" content="630">/);
	assert.match(plainProfile, /<meta name="twitter:card" content="summary_large_image">/);
	assert.match(plainProfile, /class="share-row share-row-static"/);
	assert.doesNotMatch(plainProfile, /seo-profile-avatar/);

	const missing = SeoPages.renderProfileNotFound(999, template);
	assert.match(missing, /<title>Profile Not Found \| AnonDraw<\/title>/);
	assert.match(missing, /<meta name="robots" content="noindex, follow">/);
	assert.doesNotMatch(missing, /rel="canonical"/);
	assert.match(missing, /Open the drawing canvas/);

	const publicTemplate = template.replace(
		"</head>",
		'<link rel="stylesheet" href="anondraw-public.min.css?v=test" data-anondraw-public-style>\n</head>'
	);
	const dynamicHtml = SeoPages.renderProfilePage(42, profile, publicTemplate);
	assert.match(dynamicHtml, /href="anondraw\.min\.css\?v=test"/);
	assert.doesNotMatch(dynamicHtml, /anondraw-public\.min\.css|data-anondraw-public-style/);
});

test("server sitemap generation includes static pages, profile chunks and valid lastmod", function () {
	const index = SeoPages.renderSitemapIndex(12000, 5000, "2027-01-01T00:00:00.000Z");
	assert.match(index, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
	assert.match(index, /<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
	const locs = Array.from(index.matchAll(/<loc>([^<]+)<\/loc>/g)).map(function (match) { return match[1]; });
	assert.deepEqual(locs, [
		"https://www.anondraw.com/sitemap-pages.xml",
		"https://www.anondraw.com/sitemap-profiles-1.xml",
		"https://www.anondraw.com/sitemap-profiles-2.xml",
		"https://www.anondraw.com/sitemap-profiles-3.xml"
	]);
	assert.match(index, /<lastmod>2027-01-01T00:00:00\.000Z<\/lastmod>/);

	const pages = SeoPages.renderPagesSitemap("2027-01-01T00:00:00.000Z");
	for (const route of ["/", "/collab", "/gallery", "/feed", "/faq", "/contest", "/draw-online", "/draw-with-friends", "/drawing-game", "/guides", "/guides/how-to-draw-with-friends-online", "/guides/how-to-play-drawing-game-online", "/guides/online-whiteboard-for-teams", "/guides/drawing-games-for-virtual-team-building", "/guides/how-to-draw-on-a-tablet", "/guides/how-to-create-a-private-drawing-room", "/guides/how-to-animate-and-export-drawings", "/about", "/feedback", "/privacy", "/terms", "/rules"]) {
		assert.ok(pages.includes("<loc>https://www.anondraw.com" + route + "</loc>"), route);
	}
	assert.equal((pages.match(/<loc>/g) || []).length, SeoPages.STATIC_PAGES.length);

	const profiles = SeoPages.renderProfilesSitemap([
		{ id: 1, last_online: "2027-01-01T00:00:00.000Z" },
		{ id: 42, last_online: null }
	]);
	assert.match(profiles, /<loc>https:\/\/www\.anondraw\.com\/profile\/1<\/loc>/);
	assert.match(profiles, /<loc>https:\/\/www\.anondraw\.com\/profile\/42<\/loc>/);
	assert.equal((profiles.match(/<lastmod>/g) || []).length, 1);

	const noProfiles = SeoPages.renderSitemapIndex(0, 5000, null);
	assert.doesNotMatch(noProfiles, /sitemap-profiles-/);
	assert.doesNotMatch(noProfiles, /lastmod/);
});
