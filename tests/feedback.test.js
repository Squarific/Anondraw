"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const clientRoot = path.join(root, "src", "client");
const scriptsRoot = path.join(clientRoot, "src", "scripts");
const Feedback = require(path.join(root, "src", "server", "playerServer", "scripts", "Feedback.js"));
const SeoPages = require(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"));

function loadPlayerDatabase() {
	const sandbox = {
		console: console,
		Buffer: Buffer,
		module: { exports: {} },
		require: function (name) {
			if (name === "crypto-js/sha256") {
				return function () { return { toString: function () { return ""; } }; };
			}
			if (name === "crypto") {
				return {
					createHash: function () {
						return { update: function () { return this; }, digest: function () { return ""; } };
					},
					randomBytes: function () { return Buffer.alloc(16); }
				};
			}
			if (name === "./Analytics.js") return {};
			throw new Error("Unexpected require: " + name);
		}
	};
	vm.createContext(sandbox);
	const filePath = path.join(root, "src", "server", "playerServer", "scripts", "PlayerDatabase.js");
	vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	return sandbox.module.exports;
}

function createFakeDatabase(handler) {
	return {
		calls: [],
		query: function (sql, args, callback) {
			this.calls.push({ sql: sql, args: args });
			handler(sql, args || [], callback);
		}
	};
}

function loadClientSeo() {
	const sandbox = { console: console };
	vm.createContext(sandbox);
	for (const file of ["SeoContent.js", "Seo.js", "ShareLinks.js", "SeoMarkup.js"]) {
		const filePath = path.join(scriptsRoot, file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return sandbox;
}

function createMockGitHubRequest(statusCode, responseBody) {
	let captured = null;
	return {
		request: function (options, responseCallback) {
			captured = { options: options, payload: "" };
			const request = {
				on: function (event, callback) {
					if (event === "error") this.errorCallback = callback;
					return this;
				},
				setTimeout: function () { return this; },
				write: function (chunk) { captured.payload += String(chunk); },
				end: function () {
					const response = {
						statusCode: statusCode,
						on: function (event, callback) {
							if (event === "data") callback(responseBody);
							if (event === "end") callback();
							return this;
						}
					};
					responseCallback(response);
				},
				destroy: function () {}
			};
			return request;
		},
		getCaptured: function () { return captured; }
	};
}

test("feedback validation normalizes categories and enforces title/body limits", function () {
	assert.equal(Feedback.normalizeCategory(undefined), "general");
	assert.equal(Feedback.normalizeCategory("  BUG "), "bug");
	assert.equal(Feedback.normalizeCategory("feature"), "feature");
	assert.equal(Feedback.normalizeCategory("unknown"), null);
	assert.equal(Feedback.normalizeRepo(" owner/repo "), "owner/repo");
	assert.equal(Feedback.normalizeRepo("https://github.com/owner/repo"), Feedback.DEFAULT_REPO);
	assert.equal(Feedback.normalizeRepo(""), Feedback.DEFAULT_REPO);

	assert.match(Feedback.validateFeedback("", "details", "general").error, /title is required/i);
	assert.match(Feedback.validateFeedback("x".repeat(Feedback.MAX_TITLE_LENGTH + 1), "details", "general").error, /title is too long/i);
	assert.match(Feedback.validateFeedback("Title", "", "general").error, /message is required/i);
	assert.match(Feedback.validateFeedback("Title", "x".repeat(Feedback.MAX_BODY_LENGTH + 1), "general").error, /message is too long/i);
	assert.match(Feedback.validateFeedback("Title", "details", "nope").error, /Unknown feedback category/i);

	const validated = Feedback.validateFeedback("  My   title  ", "  line one\r\nline two  ", " Feature ");
	assert.deepEqual(validated, {
		title: "My title",
		body: "line one\nline two",
		category: "feature"
	});
});

test("feedback issue title, body, draft URL and entry formatting include public links and ownership", function () {
	const entry = {
		id: 12,
		userid: 3,
		username: "Alice",
		title: "Canvas bug",
		body: "The brush stopped drawing.",
		category: "bug",
		created: "2027-01-01T12:00:00.000Z"
	};
	assert.equal(Feedback.buildIssueTitle(entry), "[Feedback] Canvas bug");
	const body = Feedback.buildIssueBody(entry);
	assert.match(body, /\[Alice\]\(https:\/\/www\.anondraw\.com\/profile\/3\)/);
	assert.match(body, /https:\/\/www\.anondraw\.com\/feedback#feedback-12/);
	assert.match(body, /\*\*Category:\*\* bug/);
	assert.match(body, /2027-01-01T12:00:00\.000Z/);
	assert.match(body, /The brush stopped drawing\./);

	const draftUrl = new URL(Feedback.buildDraftIssueUrl(entry, "Squarific/Anondraw"));
	assert.equal(draftUrl.origin + draftUrl.pathname, "https://github.com/Squarific/Anondraw/issues/new");
	assert.equal(draftUrl.searchParams.get("title"), "[Feedback] Canvas bug");
	assert.match(draftUrl.searchParams.get("body"), /feedback#feedback-12/);

	const draftEntry = Feedback.formatEntry(entry, 3, false, "Squarific/Anondraw");
	assert.equal(draftEntry.username, "Alice");
	assert.equal(draftEntry.isOwner, true);
	assert.equal(draftEntry.canDelete, true);
	assert.equal(draftEntry.githubIssueUrl, null);
	assert.match(draftEntry.githubIssueDraftUrl, /^https:\/\/github\.com\/Squarific\/Anondraw\/issues\/new\?/);

	const linkedEntry = Feedback.formatEntry(Object.assign({}, entry, {
		github_issue_number: 42,
		github_issue_url: "https://github.com/Squarific/Anondraw/issues/42"
	}), 99, true, "Squarific/Anondraw");
	assert.equal(linkedEntry.githubIssueNumber, 42);
	assert.equal(linkedEntry.githubIssueUrl, "https://github.com/Squarific/Anondraw/issues/42");
	assert.equal(linkedEntry.githubIssueDraftUrl, null);
	assert.equal(linkedEntry.isOwner, false);
	assert.equal(linkedEntry.canDelete, true);
});

test("createGitHubIssue creates an issue with a token and reports API errors without throwing", function () {
	const success = createMockGitHubRequest(201, JSON.stringify({
		html_url: "https://github.com/Squarific/Anondraw/issues/77",
		number: 77
	}));
	let successResult = null;
	Feedback.createGitHubIssue({
		token: "secret-token",
		repo: "Squarific/Anondraw",
		entry: { id: 5, userid: 2, username: "Bob", title: "Idea", body: "Add a tool", category: "feature" },
		request: success.request
	}, function (err, result) {
		successResult = { err: err, result: result };
	});
	assert.ok(successResult);
	assert.equal(successResult.err, null);
	assert.deepEqual(successResult.result, {
		url: "https://github.com/Squarific/Anondraw/issues/77",
		number: 77
	});
	const captured = success.getCaptured();
	assert.equal(captured.options.hostname, "api.github.com");
	assert.equal(captured.options.path, "/repos/Squarific/Anondraw/issues");
	assert.equal(captured.options.headers.Authorization, "Bearer secret-token");
	const payload = JSON.parse(captured.payload);
	assert.equal(payload.title, "[Feedback] Idea");
	assert.match(payload.body, /Add a tool/);

	const failure = createMockGitHubRequest(422, JSON.stringify({ message: "Validation Failed" }));
	let failureError = null;
	Feedback.createGitHubIssue({
		token: "secret-token",
		entry: { id: 5, userid: 2, username: "Bob", title: "Idea", body: "Add a tool", category: "feature" },
		request: failure.request
	}, function (err) {
		failureError = err;
	});
	assert.match(failureError, /status 422.*Validation Failed/i);

	let skipped = null;
	Feedback.createGitHubIssue({ token: "", entry: {} }, function (err, result) {
		skipped = { err: err, result: result };
	});
	assert.equal(skipped.err, null);
	assert.equal(skipped.result.skipped, true);
});

test("PlayerDatabase stores, lists, updates and soft-deletes public feedback", function () {
	const PlayerDatabase = loadPlayerDatabase();
	assert.equal(typeof PlayerDatabase.prototype.createFeedback, "function");
	assert.equal(typeof PlayerDatabase.prototype.getFeedbackList, "function");
	assert.equal(typeof PlayerDatabase.prototype.getFeedbackById, "function");
	assert.equal(typeof PlayerDatabase.prototype.updateFeedbackGitHubIssue, "function");
	assert.equal(typeof PlayerDatabase.prototype.deleteFeedback, "function");

	const row = {
		id: 7,
		userid: 3,
		username: "Alice",
		title: "Bug",
		body: "Details",
		category: "bug",
		created: "2027-01-01T00:00:00.000Z",
		github_issue_number: null,
		github_issue_url: null
	};

	let createArgs = null;
	let createCallback = null;
	const createDb = createFakeDatabase(function (sql, args, callback) {
		assert.match(sql, /^INSERT INTO feedback_posts/);
		createArgs = args;
		callback(null, { insertId: 7 });
	});
	new PlayerDatabase(createDb).createFeedback(3, "Bug", "Details", "bug", function (err, id) {
		createCallback = { err: err, id: id };
	});
	assert.equal(createCallback.err, null);
	assert.equal(createCallback.id, 7);
	assert.equal(createArgs[0], 3);
	assert.equal(createArgs[1], "Bug");
	assert.equal(createArgs[2], "Details");
	assert.equal(createArgs[3], "bug");
	assert.equal(typeof createArgs[4].getTime, "function");

	let loaded = null;
	const loadDb = createFakeDatabase(function (sql, args, callback) {
		assert.match(sql, /WHERE f\.id = \? AND f\.deleted_at IS NULL/);
		assert.equal(args.length, 1);
		assert.equal(args[0], 7);
		callback(null, [row]);
	});
	new PlayerDatabase(loadDb).getFeedbackById(7, function (err, data) {
		loaded = { err: err, data: data };
	});
	assert.equal(loaded.err, null);
	assert.equal(loaded.data.title, "Bug");

	const listRows = [row, Object.assign({}, row, { id: 6 }), Object.assign({}, row, { id: 5 })];
	let listed = null;
	const listDb = createFakeDatabase(function (sql, args, callback) {
		assert.match(sql, /WHERE f\.deleted_at IS NULL ORDER BY f\.created DESC/);
		assert.equal(args.length, 0);
		callback(null, listRows);
	});
	new PlayerDatabase(listDb).getFeedbackList({ limit: 2, offset: 0 }, function (err, data) {
		listed = { err: err, data: data };
	});
	assert.equal(listed.err, null);
	assert.equal(listed.data.feedback.length, 2);
	assert.equal(listed.data.hasMore, true);
	assert.match(listDb.calls[0].sql, /LIMIT 3 OFFSET 0/);

	let issueUpdate = null;
	const updateDb = createFakeDatabase(function (sql, args, callback) {
		assert.match(sql, /^UPDATE feedback_posts SET github_issue_number/);
		issueUpdate = args;
		callback(null, { affectedRows: 1 });
	});
	new PlayerDatabase(updateDb).updateFeedbackGitHubIssue(7, 88, "https://github.com/Squarific/Anondraw/issues/88", function (err) {
		issueUpdate.push(err || null);
	});
	assert.deepEqual(Array.from(issueUpdate), [88, "https://github.com/Squarific/Anondraw/issues/88", 7, null]);

	let deleted = null;
	const deleteDb = createFakeDatabase(function (sql, args, callback) {
		assert.match(sql, /^UPDATE feedback_posts SET deleted_at = \?/);
		assert.equal(args[1], 7);
		assert.equal(args[2], 3);
		assert.equal(args[3], 0);
		callback(null, { affectedRows: 1 });
	});
	new PlayerDatabase(deleteDb).deleteFeedback(7, 3, false, function (err) {
		deleted = { err: err };
	});
	assert.equal(deleted.err, null);

	let missing = null;
	const missingDb = createFakeDatabase(function (sql, args, callback) {
		assert.equal(args[3], 1);
		callback(null, { affectedRows: 0 });
	});
	new PlayerDatabase(missingDb).deleteFeedback(7, 3, true, function (err) {
		missing = { err: err };
	});
	assert.match(missing.err, /not found or you cannot delete/i);
});

test("feedback route, client page, player endpoints, schema and docs are wired up", function () {
	const playerSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	for (const marker of [
		'require("./scripts/Feedback.js")',
		'parsedUrl.pathname == "/getfeedback"',
		'parsedUrl.pathname == "/createfeedback"',
		'parsedUrl.pathname == "/deletefeedback"',
		"feedbackSpamGuard",
		"Feedback.validateFeedback",
		"Feedback.formatEntry",
		"Feedback.createGitHubIssue",
		"ANONDRAW_FEEDBACK_GITHUB_TOKEN",
		"updateFeedbackGitHubIssue"
	]) {
		assert.ok(playerSource.includes(marker), "playerserver missing " + marker);
	}

	const migration = fs.readFileSync(path.join(root, "data", "migrations", "20270101_feedback_posts.sql"), "utf8");
	assert.match(migration, /CREATE TABLE IF NOT EXISTS feedback_posts/);
	const databaseSql = fs.readFileSync(path.join(root, "data", "start", "database.sql"), "utf8");
	assert.match(databaseSql, /CREATE TABLE IF NOT EXISTS feedback_posts/);

	const accountSource = fs.readFileSync(path.join(scriptsRoot, "Account.js"), "utf8");
	for (const method of ["getFeedback", "createFeedback", "deleteFeedback"]) {
		assert.match(accountSource, new RegExp("Account\\.prototype\\." + method + " = function"));
	}

	const feedbackView = fs.readFileSync(path.join(scriptsRoot, "Views", "feedback.js"), "utf8");
	for (const marker of ["createFeedbackPage", "createFeedbackList", "createFeedbackItemDom", "Open GitHub issue", "Feedback is public", "Post feedback"]) {
		assert.ok(feedbackView.includes(marker), "feedback view missing " + marker);
	}

	const anondrawSource = fs.readFileSync(path.join(scriptsRoot, "Anondraw.js"), "utf8");
	assert.match(anondrawSource, /\.on\('\/feedback'/);
	assert.match(anondrawSource, /href: "\/feedback"/);
	assert.doesNotMatch(anondrawSource, /MyOtziv|reformal/i);
	const feedbackRouteIndex = anondrawSource.indexOf(".on('/feedback'");
	const feedRouteIndex = anondrawSource.indexOf(".on('/feed*'");
	assert.ok(feedbackRouteIndex > 0 && feedRouteIndex > 0 && feedbackRouteIndex < feedRouteIndex, "/feedback route must be registered before /feed* because Navigo wildcard matches it as a feed route");

	const buildSource = fs.readFileSync(path.join(clientRoot, "build.js"), "utf8");
	assert.match(buildSource, /\{ route: "\/feedback", output: "feedback\.html" \}/);
	assert.ok(SeoPages.STATIC_PAGES.includes("/feedback"));
	const sitemap = fs.readFileSync(path.join(clientRoot, "src", "sitemap.xml"), "utf8");
	assert.ok(sitemap.includes("<loc>https://www.anondraw.com/feedback</loc>"));
	const pagesSitemap = SeoPages.renderPagesSitemap("2027-01-01T00:00:00.000Z");
	assert.ok(pagesSitemap.includes("<loc>https://www.anondraw.com/feedback</loc>"));

	const { SeoContent, Seo, SeoMarkup } = loadClientSeo();
	const page = SeoContent.getPage("/feedback");
	assert.ok(page);
	assert.ok(page.title.length > 0 && page.title.length <= 72);
	const description = Seo.normalizeDescription(page.description);
	assert.ok(description.length > 60 && description.length <= 160, "description length " + description.length);
	const meta = Seo.getRouteMeta("/feedback");
	assert.equal(meta.canonical, "https://www.anondraw.com/feedback");
	assert.equal(meta.robots, "index, follow");
	const html = SeoMarkup.renderRoute("/feedback");
	assert.match(html, /<h1>Feedback and bug reports<\/h1>/);
	assert.match(html, /Public feedback board/);
	assert.match(html, /href="\/feedback" data-navigo>Feedback<\/a>/);
	assert.ok(Seo.getStructuredDataForPath("/feedback").some(function (item) { return item["@type"] === "BreadcrumbList"; }));

	const readme = fs.readFileSync(path.join(root, "docs", "README.md"), "utf8");
	assert.match(readme, /feedback\.github\.token/);
	assert.match(readme, /feedback\.github\.repo/);
	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocols, /### Public feedback/);
	assert.match(protocols, /GET \/getfeedback/);
	assert.match(protocols, /POST \/createfeedback/);
	assert.match(protocols, /GET \/deletefeedback/);
	assert.match(protocols, /ANONDRAW_FEEDBACK_GITHUB_TOKEN/);
	const databaseDoc = fs.readFileSync(path.join(root, "docs", "database.md"), "utf8");
	assert.match(databaseDoc, /feedback_posts/);
});
