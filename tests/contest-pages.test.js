"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const SeoPages = require(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"));
const ContestManager = require(path.join(root, "src", "server", "playerServer", "scripts", "ContestManager.js"));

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

function contestData(overrides) {
	return Object.assign({
		contest: {
			id: 12,
			year: 2022,
			month: 4,
			theme: "Robots",
			finalizedAt: "2022-04-28T00:00:00.000Z",
			entryStart: "2022-04-01T00:00:00.000Z",
			entryEnd: "2022-04-21T23:59:59.000Z",
			votingStart: "2022-04-22T00:00:00.000Z",
			votingEnd: "2022-04-27T23:59:59.000Z"
		},
		entries: [
			{
				teamId: 1,
				image: "a".repeat(48),
				rank: 1,
				score: 150,
				voteCount: 12,
				members: [
					{ userId: 7, name: "Painter <script>", social: "" },
					{ userId: null, name: "Guest", social: "https://example.test/guest?x=1&y=2" }
				]
			},
			{
				teamId: 2,
				image: "b".repeat(48),
				rank: 2,
				score: 90,
				voteCount: 1,
				members: [{ userId: 8, name: "Bob", social: "" }]
			},
			{
				teamId: 3,
				image: "c".repeat(48),
				rank: 4,
				score: 10,
				voteCount: 0,
				members: [{ userId: null, name: "Unlinked artist", social: "" }]
			}
		]
	}, overrides || {});
}

test("contest archive page renders indexable winners, entries, artist links and share preview", function () {
	const html = SeoPages.renderContestPage(4, 2022, contestData(), template);
	assert.match(html, /<title>April 2022 Drawing Contest Winners &amp; Entries \| AnonDraw<\/title>/);
	assert.match(html, /<link rel="canonical" href="https:\/\/www\.anondraw\.com\/allentries\/4\/2022" \/>/);
	assert.match(html, /<meta name="robots" content="index, follow">/);
	assert.match(html, /<meta property="og:type" content="website">/);
	assert.match(html, /<meta property="og:url" content="https:\/\/www\.anondraw\.com\/allentries\/4\/2022" \/>/);
	assert.ok(html.includes('<meta property="og:image" content="https://direct.anondraw.com:4552/userimage?id=' + "a".repeat(48) + '">'));
	assert.doesNotMatch(html, /<meta property="og:image:width"/);
	assert.doesNotMatch(html, /<meta property="og:image:height"/);
	assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
	assert.ok(html.includes('<meta name="twitter:image" content="https://direct.anondraw.com:4552/userimage?id=' + "a".repeat(48) + '">'));
	assert.doesNotMatch(html, /old home/);
	assert.match(html, /<div class="seo-page contest-seo-page">/);
	assert.match(html, /<h1>April 2022 Drawing Contest Winners &amp; Entries<\/h1>/);
	assert.match(html, /Theme: <strong>Robots<\/strong>/);
	assert.match(html, /3 entries/);
	assert.match(html, /Finalized <time datetime="2022-04-28T00:00:00\.000Z">2022-04-28<\/time>/);
	assert.match(html, /class="share-row share-row-static"/);
	assert.match(html, /share-link-x/);
	assert.match(html, /Winner #1/);
	assert.match(html, /Winner #2/);
	assert.match(html, /#4/);
	assert.match(html, /href="\/profile\/7" data-navigo>Painter &lt;script&gt;<\/a>/);
	assert.match(html, /href="https:\/\/example\.test\/guest\?x=1&amp;y=2" target="_blank" rel="noopener noreferrer nofollow">Guest<\/a>/);
	assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
	assert.match(html, /12 votes/);
	assert.match(html, /1 vote/);
	assert.ok(html.includes('<img src="https://direct.anondraw.com:4552/userimage?id=' + "a".repeat(48) + '" alt="Contest entry by Painter &lt;script&gt;, Guest for the April 2022 AnonDraw drawing contest" loading="lazy">'));
	assert.match(html, /Contest entry by <span>Unlinked artist<\/span>/);
	assert.match(html, /href="\/contest" data-navigo/);

	const scripts = Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g));
	assert.ok(scripts.length >= 1);
	const schema = JSON.parse(scripts[scripts.length - 1][1]);
	assert.equal(schema["@type"], "CollectionPage");
	assert.equal(schema.url, "https://www.anondraw.com/allentries/4/2022");
	assert.equal(schema.mainEntity["@type"], "ItemList");
	assert.equal(schema.mainEntity.numberOfItems, 3);
	assert.equal(schema.mainEntity.itemListElement.length, 3);
	assert.equal(schema.mainEntity.itemListElement[0].position, 1);
	assert.equal(schema.mainEntity.itemListElement[0].item["@type"], "VisualArtwork");
	assert.equal(schema.mainEntity.itemListElement[0].item.name, "Contest entry by Painter <script>, Guest");
	assert.equal(schema.mainEntity.itemListElement[0].item.image, "https://direct.anondraw.com:4552/userimage?id=" + "a".repeat(48));
	assert.equal(schema.mainEntity.itemListElement[0].item.creator.url, "https://www.anondraw.com/profile/7");
	assert.equal(schema.mainEntity.itemListElement[0].item.url, "https://www.anondraw.com/allentries/4/2022#entry-1");
});

test("empty or live contest archives avoid thin indexing and missing pages return noindex 404 content", function () {
	const empty = contestData({ entries: [] });
	const emptyHtml = SeoPages.renderContestPage(12, 2026, empty, template);
	assert.match(emptyHtml, /<title>December 2026 Drawing Contest Entries \| AnonDraw<\/title>/);
	assert.match(emptyHtml, /<meta name="robots" content="noindex, follow">/);
	assert.match(emptyHtml, /<meta property="og:image" content="https:\/\/www\.anondraw\.com\/images\/promotional\/og-card\.png">/);
	assert.match(emptyHtml, /<meta property="og:image:width" content="1200">/);
	assert.match(emptyHtml, /No entries were submitted for December 2026\./);
	assert.doesNotMatch(emptyHtml, /Winner #/);

	const live = contestData({
		contest: {
			id: 13,
			year: 2027,
			month: 1,
			theme: "medieval",
			finalizedAt: null,
			phase: "voting"
		}
	});
	const liveHtml = SeoPages.renderContestPage(1, 2027, live, template);
	assert.match(liveHtml, /<title>January 2027 Drawing Contest Entries \| AnonDraw<\/title>/);
	assert.match(liveHtml, /<meta name="robots" content="index, follow">/);
	assert.doesNotMatch(liveHtml, /Winner #1/);
	assert.match(liveHtml, /#1/);

	const notFound = SeoPages.renderContestNotFound(4, 2022, template);
	assert.match(notFound, /<title>Contest Entries Not Found \| AnonDraw<\/title>/);
	assert.match(notFound, /<meta name="robots" content="noindex, follow">/);
	assert.doesNotMatch(notFound, /rel="canonical"/);
	assert.match(notFound, /<h1>Contest entries not found<\/h1>/);
	assert.match(notFound, /href="\/contest"/);
	assert.match(notFound, /href="\/gallery"/);
});

test("contest manager loads page data and finalized sitemap pages", function () {
	const contestRow = {
		id: 12,
		year: 2022,
		month: 4,
		theme: "Robots",
		entry_start: "2022-04-01 00:00:00",
		entry_end: "2022-04-21 23:59:59",
		voting_start: "2022-04-22 00:00:00",
		voting_end: "2022-04-27 23:59:59",
		finalized_at: "2022-04-28 00:00:00"
	};
	const calls = [];
	const db = {
		query: function (sql, args, callback) {
			calls.push(sql);
			if (sql.indexOf("FROM contests WHERE year = ? AND month = ?") !== -1) {
				callback(null, [contestRow]);
			} else if (sql.indexOf("FROM contest_results WHERE contestId = ?") !== -1) {
				callback(null, [
					{ teamId: 1, image: "a".repeat(48), rank: 1, score: 150, voteCount: 12 },
					{ teamId: 2, image: "b".repeat(48), rank: 2, score: 90, voteCount: 1 }
				]);
			} else if (sql.indexOf("FROM members WHERE teamid IN") !== -1) {
				callback(null, [
					{ teamid: 1, userId: 7, name: "Alice", social: "" },
					{ teamid: 2, userId: 8, name: "Bob", social: "" }
				]);
			} else {
				callback(new Error("unexpected sql: " + sql));
			}
		}
	};
	const manager = new ContestManager(db);
	let pageData = null;
	let pageErr = "unset";
	manager.getContestPageData(4, 2022, function (err, data) {
		pageErr = err;
		pageData = data;
	});
	assert.equal(pageErr, null);
	assert.equal(pageData.contest.theme, "Robots");
	assert.equal(pageData.contest.phase, "finalized");
	assert.equal(pageData.contest.finalizedAt.toISOString(), "2022-04-28T00:00:00.000Z");
	assert.equal(pageData.entries.length, 2);
	assert.equal(pageData.entries[0].members[0].name, "Alice");
	assert.equal(pageData.entries[1].members[0].name, "Bob");
	assert.ok(calls.some(function (sql) { return sql.indexOf("FROM contest_results") !== -1; }));

	// mysql returns DATETIME fields as local Date objects; months interpreted as
	// UTC must still serialize to the intended UTC calendar instant.
	const localDateDb = {
		query: function (sql, args, callback) {
			if (sql.indexOf("FROM contests WHERE year = ? AND month = ?") !== -1) {
				callback(null, [{
					id: 14,
					year: 2027,
					month: 1,
					theme: "Cats",
					entry_start: new Date(2027, 0, 1, 0, 0, 0),
					entry_end: new Date(2027, 0, 21, 23, 59, 59),
					voting_start: new Date(2027, 0, 22, 0, 0, 0),
					voting_end: new Date(2027, 0, 27, 23, 59, 59),
					finalized_at: new Date(2027, 0, 28, 0, 0, 0)
				}]);
			} else if (sql.indexOf("FROM contest_results WHERE contestId = ?") !== -1) {
				callback(null, []);
			} else {
				callback(new Error("unexpected sql: " + sql));
			}
		}
	};
	const localDateManager = new ContestManager(localDateDb);
	let localDateData = null;
	localDateManager.getContestPageData(1, 2027, function (err, data) {
		assert.equal(err, null);
		localDateData = data;
	});
	assert.equal(localDateData.contest.entryStart.toISOString(), "2027-01-01T00:00:00.000Z");
	assert.equal(localDateData.contest.entryEnd.toISOString(), "2027-01-21T23:59:59.000Z");
	assert.equal(localDateData.contest.votingStart.toISOString(), "2027-01-22T00:00:00.000Z");

	const missingDb = {
		query: function (sql, args, callback) { callback(null, []); }
	};
	const missingManager = new ContestManager(missingDb);
	let missing = "unset";
	missingManager.getContestPageData(1, 2010, function (err, data) { missing = { err: err, data: data }; });
	assert.equal(missing.err, null);
	assert.equal(missing.data, null);

	const sitemapCalls = [];
	const sitemapDb = {
		query: function (sql, args, callback) {
			sitemapCalls.push(sql);
			callback(null, [
				{ year: 2022, month: 4, finalized_at: "2022-04-28 00:00:00" },
				{ year: 2021, month: 13, finalized_at: "2022-01-01 00:00:00" },
				{ year: 2021, month: 12, finalized_at: null }
			]);
		}
	};
	const sitemapManager = new ContestManager(sitemapDb);
	let sitemapPages = null;
	let sitemapErr = "unset";
	sitemapManager.getContestSitemapPages(function (err, pages) {
		sitemapErr = err;
		sitemapPages = pages;
	});
	assert.equal(sitemapErr, null);
	assert.match(sitemapCalls[0], /EXISTS \(SELECT 1 FROM contest_results r WHERE r\.contestId = c\.id\)/);
	assert.equal(sitemapPages.length, 2);
	assert.deepEqual(sitemapPages[0], { month: 4, year: 2022, finalized_at: "2022-04-28 00:00:00" });
	assert.deepEqual(sitemapPages[1], { month: 12, year: 2021, finalized_at: null });
});

test("pages sitemap adds finalized contest archive URLs", function () {
	const xml = SeoPages.renderPagesSitemap("2027-01-01T00:00:00.000Z", [
		{ year: 2022, month: 4, finalized_at: "2022-04-28T00:00:00.000Z" },
		{ year: 2021, month: 12, finalized_at: null },
		{ year: 2021, month: 13, finalized_at: "2022-01-01T00:00:00.000Z" },
		{ year: 2020, month: 1 }
	]);
	assert.match(xml, /<loc>https:\/\/www\.anondraw\.com\/allentries\/4\/2022<\/loc><lastmod>2022-04-28T00:00:00\.000Z<\/lastmod>/);
	assert.match(xml, /<loc>https:\/\/www\.anondraw\.com\/allentries\/12\/2021<\/loc><\/url>/);
	assert.match(xml, /<loc>https:\/\/www\.anondraw\.com\/allentries\/1\/2020<\/loc><\/url>/);
	assert.doesNotMatch(xml, /allentries\/13\/2021/);
	assert.equal((xml.match(/<loc>/g) || []).length, SeoPages.STATIC_PAGES.length + 3);
});

test("contest SEO routes, client metadata, share links and docs are wired up", function () {
	const playerserver = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.ok(playerserver.includes("\\/seo\\/allentries\\/"));
	assert.ok(playerserver.includes("SeoPages.renderContestPage"));
	assert.ok(playerserver.includes("SeoPages.renderContestNotFound"));
	assert.ok(playerserver.includes("getContestSitemapPages"));
	assert.ok(playerserver.includes("renderPagesSitemap(getClientBuildTime(), contests)"));

	const manager = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "ContestManager.js"), "utf8");
	assert.ok(manager.includes("ContestManager.prototype.getContestPageData ="));
	assert.ok(manager.includes("ContestManager.prototype.getContestSitemapPages ="));

	const allEntries = fs.readFileSync(path.join(root, "src", "client", "src", "scripts", "Views", "allentries.js"), "utf8");
	assert.match(allEntries, /ShareLinks\.createRow/);
	assert.match(allEntries, /Seo\.setPath\(location\.pathname\)/);
	assert.match(allEntries, /\/profile\//);
	assert.match(allEntries, /allentries-share/);

	const sandbox = { console: console };
	vm.createContext(sandbox);
	for (const file of ["SeoContent.js", "Seo.js"]) {
		const filePath = path.join(root, "src", "client", "src", "scripts", file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	const meta = sandbox.Seo.getRouteMeta("/allentries/4/2022");
	assert.equal(meta.title, "April 2022 Drawing Contest Entries | AnonDraw");
	assert.equal(meta.canonical, "https://www.anondraw.com/allentries/4/2022");
	assert.equal(meta.robots, "index, follow");

	const seoCss = fs.readFileSync(path.join(root, "src", "client", "src", "css", "seo.css"), "utf8");
	assert.match(seoCss, /\.seo-contest-entry-list/);
	assert.match(seoCss, /\.seo-contest-entry-winner/);
	assert.match(seoCss, /\.allentries-share/);

	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.ok(protocols.includes("/seo/allentries/:month/:year"));
	assert.ok(protocols.includes("CollectionPage"));
});
