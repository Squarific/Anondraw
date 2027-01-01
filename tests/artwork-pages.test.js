"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const SeoPages = require(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"));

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
	"<meta property=\"og:image:width\" content=\"1200\">",
	"<meta property=\"og:image:height\" content=\"630\">",
	"<meta property=\"og:image:alt\" content=\"old\">",
	"<meta name=\"twitter:card\" content=\"summary_large_image\">",
	"<meta name=\"twitter:title\" content=\"old\">",
	"<meta name=\"twitter:description\" content=\"old\">",
	"<meta name=\"twitter:image\" content=\"old\">",
	"<meta name=\"twitter:image:alt\" content=\"old\">",
	"</head><body><div id=\"fullscreen\"><!--seo-prerender-start-->old home<!--seo-prerender-end--></div>",
	"<script src=\"anondraw.min.js\"></script></body></html>"
].join("\n");

function basePost(overrides) {
	return Object.assign({
		id: 123,
		userid: 7,
		last_username: "Painter <script>",
		image: "a".repeat(48),
		story: "Robots & landscapes\nSecond line",
		created: "2027-01-01T12:00:00.000Z",
		nsfw: false,
		search_indexable: true,
		likeCount: 2,
		commentCount: 3
	}, overrides || {});
}

test("artwork page renders indexable meta, image, caption, share links and schema", function () {
	const post = basePost();
	const html = SeoPages.renderPostPage(123, post, template);
	assert.match(html, /<title>Drawing by Painter &lt;script&gt;: Robots &amp; landscapes[^<]* \| AnonDraw<\/title>/);
	assert.match(html, /<link rel="canonical" href="https:\/\/www\.anondraw\.com\/post\/123" \/>/);
	assert.match(html, /<meta name="robots" content="index, follow">/);
	assert.match(html, /<meta property="og:type" content="article">/);
	assert.match(html, /<meta property="og:url" content="https:\/\/www\.anondraw\.com\/post\/123" \/>/);
	assert.ok(html.includes('<meta property="og:image" content="https://www.anondraw.com/userimages/' + "a".repeat(48) + '.png">'));
	assert.doesNotMatch(html, /<meta property="og:image:width"/);
	assert.doesNotMatch(html, /<meta property="og:image:height"/);
	assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
	assert.doesNotMatch(html, /old home/);
	assert.match(html, /<div class="seo-page post-seo-page">/);
	assert.match(html, /<h1>Drawing by Painter &lt;script&gt;<\/h1>/);
	assert.match(html, /href="\/profile\/7"/);
	assert.match(html, /Robots &amp; landscapes/);
	assert.match(html, /Second line/);
	assert.match(html, /<figure class="seo-post-image"><img src="https:\/\/www\.anondraw\.com\/userimages\/a{48}\.png"/);
	assert.match(html, /class="share-row share-row-static"/);
	assert.match(html, /class="seo-post-counts">2 likes · 3 comments/);
	assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);

	const scripts = Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g));
	assert.ok(scripts.length >= 1);
	const schema = JSON.parse(scripts[scripts.length - 1][1]);
	assert.equal(schema["@type"], "VisualArtwork");
	assert.equal(schema.url, "https://www.anondraw.com/post/123");
	assert.equal(schema.creator.name, "Painter <script>");
	assert.equal(schema.creator.url, "https://www.anondraw.com/profile/7");
	assert.equal(schema.image.url, "https://www.anondraw.com/userimages/" + "a".repeat(48) + ".png");
	assert.equal(schema.datePublished, "2027-01-01T12:00:00.000Z");
	assert.match(schema.articleBody, /Robots & landscapes/);
});

test("NSFW or non-indexable posts are noindex and use the generic social card", function () {
	const nsfwHtml = SeoPages.renderPostPage(123, basePost({ nsfw: true }), template);
	assert.match(nsfwHtml, /<meta name="robots" content="noindex, nofollow">/);
	assert.match(nsfwHtml, /<meta property="og:image" content="https:\/\/www\.anondraw\.com\/images\/promotional\/og-card\.png">/);
	assert.match(nsfwHtml, /<meta property="og:image:width" content="1200">/);
	assert.match(nsfwHtml, /<meta property="og:image:height" content="630">/);
	assert.doesNotMatch(nsfwHtml, /userimages\/a{48}\.png"\)/);

	const privateHtml = SeoPages.renderPostPage(123, basePost({ search_indexable: false }), template);
	assert.match(privateHtml, /<meta name="robots" content="noindex, nofollow">/);
});

test("text-only posts use SocialMediaPosting and default OG card", function () {
	const html = SeoPages.renderPostPage(44, basePost({
		id: 44,
		image: null,
		story: "A text update from the canvas"
	}), template);
	assert.match(html, /<title>Post by Painter &lt;script&gt;: A text update from the canvas \| AnonDraw<\/title>/);
	assert.match(html, /<meta property="og:image" content="https:\/\/www\.anondraw\.com\/images\/promotional\/og-card\.png">/);
	assert.match(html, /<meta property="og:image:width" content="1200">/);
	assert.doesNotMatch(html, /<figure class="seo-post-image">/);
	const scripts = Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g));
	const schema = JSON.parse(scripts[scripts.length - 1][1]);
	assert.equal(schema["@type"], "SocialMediaPosting");
	assert.equal(schema.articleBody, "A text update from the canvas");
});

test("missing posts render noindex 404-style content without canonical", function () {
	const html = SeoPages.renderPostNotFound(999, template);
	assert.match(html, /<title>Post Not Found \| AnonDraw<\/title>/);
	assert.match(html, /<meta name="robots" content="noindex, follow">/);
	assert.doesNotMatch(html, /rel="canonical"/);
	assert.match(html, /<h1>Post not found<\/h1>/);
	assert.match(html, /href="\/gallery"/);
});

test("posts sitemap includes image metadata and sitemap index adds post chunks", function () {
	const xml = SeoPages.renderPostsSitemap([
		{ id: 1, image: "b".repeat(48), story: "My <drawing> & caption", created: "2027-01-01T00:00:00.000Z" },
		{ id: 2, image: null, story: "Text post", created: null }
	]);
	assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
	assert.match(xml, /xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1"/);
	assert.match(xml, /<loc>https:\/\/www\.anondraw\.com\/post\/1<\/loc>/);
	assert.match(xml, /<loc>https:\/\/www\.anondraw\.com\/post\/2<\/loc>/);
	assert.match(xml, /<image:loc>https:\/\/www\.anondraw\.com\/userimages\/b{48}\.png<\/image:loc>/);
	assert.match(xml, /<image:title>My &lt;drawing&gt; &amp; caption<\/image:title>/);
	assert.equal((xml.match(/<image:image>/g) || []).length, 1);
	assert.match(xml, /<lastmod>2027-01-01T00:00:00\.000Z<\/lastmod>/);

	const index = SeoPages.renderSitemapIndex(12000, 5000, "2027-01-01T00:00:00.000Z", 11000, 5000);
	const locs = Array.from(index.matchAll(/<loc>([^<]+)<\/loc>/g)).map(function (match) { return match[1]; });
	assert.deepEqual(locs, [
		"https://www.anondraw.com/sitemap-pages.xml",
		"https://www.anondraw.com/sitemap-profiles-1.xml",
		"https://www.anondraw.com/sitemap-profiles-2.xml",
		"https://www.anondraw.com/sitemap-profiles-3.xml",
		"https://www.anondraw.com/sitemap-posts-1.xml",
		"https://www.anondraw.com/sitemap-posts-2.xml",
		"https://www.anondraw.com/sitemap-posts-3.xml"
	]);
	const withoutPosts = SeoPages.renderSitemapIndex(0, 5000, null);
	assert.doesNotMatch(withoutPosts, /sitemap-posts-/);
});

test("artwork pages, API routes, feed links and schema migration are wired up", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.ok(playerserver.includes('parsedUrl.pathname == "/getpost"'));
	assert.ok(playerserver.includes('parsedUrl.pathname == "/setpostvisibility"'));
	assert.ok(playerserver.includes("\\/seo\\/post\\/"));
	assert.ok(playerserver.includes("\\/seo\\/sitemap-posts-"));
	const database = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js"), "utf8");
	assert.ok(database.includes("PlayerDatabase.prototype.getImagePost ="));
	assert.ok(database.includes("PlayerDatabase.prototype.countPublicPosts ="));
	assert.ok(database.includes("PlayerDatabase.prototype.getPublicPostsForSitemap ="));
	assert.ok(database.includes("PlayerDatabase.prototype.setPostVisibility ="));
	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_imagepost_search_visibility.sql"), "utf8");
	assert.ok(migration.includes("ADD COLUMN nsfw TINYINT(1) NOT NULL DEFAULT 0"));
	assert.ok(migration.includes("ADD COLUMN search_indexable TINYINT(1) NOT NULL DEFAULT 1"));
	const schema = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.ok(schema.includes("nsfw TINYINT(1) NOT NULL DEFAULT 0"));
	assert.ok(schema.includes("search_indexable TINYINT(1) NOT NULL DEFAULT 1"));

	const seo = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Seo.js"), "utf8");
	assert.ok(seo.includes("/^\\/post\\/\\d+$/"));
	const router = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Anondraw.js"), "utf8");
	assert.ok(router.includes(".on('/post/:id'"));
	const account = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Account.js"), "utf8");
	assert.match(account, /Account\.prototype\.getPost =/);
	const feed = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "publicfeed.js"), "utf8");
	assert.match(feed, /\/post\/" \+ encodeURIComponent\(post\.id\)/);
	assert.match(feed, /feed-post-permalink/);
	const postView = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "post.js"), "utf8");
	assert.match(postView, /createPostPage/);
	assert.match(postView, /ShareLinks\.createRow/);
	const nginx = fs.readFileSync(path.join(root, "docker", "nginx.default.conf"), "utf8");
	assert.match(nginx, /location ~ \^\/post\/\[0-9\]\+\$/);

	const sandbox = { console: console };
	vm.createContext(sandbox);
	for (const file of ["SeoContent.js", "Seo.js"]) {
		const filePath = path.join(root, "src", "client", "src", "scripts", file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	const meta = sandbox.Seo.getRouteMeta("/post/123");
	assert.equal(meta.canonical, "https://www.anondraw.com/post/123");
	assert.equal(meta.robots, "index, follow");
	assert.match(meta.title, /Artwork/);
});
