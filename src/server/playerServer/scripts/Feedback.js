"use strict";

var https = require("https");

var MAX_TITLE_LENGTH = 120;
var MAX_BODY_LENGTH = 2000;
var CATEGORIES = ["general", "bug", "feature", "design", "community", "other"];
var DEFAULT_REPO = "Squarific/Anondraw";
var SITE_URL = "https://www.anondraw.com";

function normalizeCategory(value) {
	if (typeof value !== "string") return "general";
	var category = value.trim().toLowerCase();
	if (!category) return "general";
	return CATEGORIES.indexOf(category) !== -1 ? category : null;
}

function normalizeRepo(value) {
	if (typeof value !== "string") return DEFAULT_REPO;
	var repo = value.trim();
	if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return repo;
	return DEFAULT_REPO;
}

function validateFeedback(title, body, category) {
	if (title === undefined || title === null) title = "";
	if (body === undefined || body === null) body = "";
	title = String(title).replace(/\s+/g, " ").trim();
	body = String(body).replace(/\r\n/g, "\n").trim();
	if (!title) return { error: "Feedback title is required." };
	if (title.length > MAX_TITLE_LENGTH) return { error: "Feedback title is too long. Max " + MAX_TITLE_LENGTH + " chars." };
	if (!body) return { error: "Feedback message is required." };
	if (body.length > MAX_BODY_LENGTH) return { error: "Feedback message is too long. Max " + MAX_BODY_LENGTH + " chars." };
	var normalizedCategory = normalizeCategory(category);
	if (!normalizedCategory) return { error: "Unknown feedback category." };
	return { title: title, body: body, category: normalizedCategory };
}

function buildIssueTitle(entry) {
	entry = entry || {};
	return "[Feedback] " + String(entry.title || "").slice(0, MAX_TITLE_LENGTH);
}

function escapeMarkdownLinkText(value) {
	return String(value || "").replace(/[\\\[\]<>`]/g, "\\$&");
}

function fenceMarkdown(value) {
	var text = String(value || "");
	var fence = "```";
	while (text.indexOf(fence) !== -1) fence += "`";
	return fence + "\n" + text + "\n" + fence;
}

function buildIssueBody(entry) {
	entry = entry || {};
	var username = entry.username || ("User " + entry.userid);
	var created = entry.created ? new Date(entry.created) : null;
	var submitted = created && !isNaN(created.getTime()) ? created.toISOString() : "Unknown";
	return [
		"**Feedback from** [" + escapeMarkdownLinkText(username) + "](" + SITE_URL + "/profile/" + encodeURIComponent(String(entry.userid)) + ")",
		"",
		"- **Category:** " + (entry.category || "general"),
		"- **Submitted:** " + submitted,
		"- **Public feedback:** " + SITE_URL + "/feedback#feedback-" + String(entry.id || ""),
		"",
		"---",
		"",
		fenceMarkdown(entry.body || "")
	].join("\n");
}

function buildDraftIssueUrl(entry, repo) {
	repo = normalizeRepo(repo);
	return "https://github.com/" + repo + "/issues/new?title=" + encodeURIComponent(buildIssueTitle(entry)) +
		"&body=" + encodeURIComponent(buildIssueBody(entry));
}

function createGitHubIssue(options, callback) {
	options = options || {};
	if (!options.token) {
		callback(null, { skipped: true });
		return;
	}
	var repo = normalizeRepo(options.repo);
	var entry = options.entry || {};
	var payload = JSON.stringify({
		title: buildIssueTitle(entry),
		body: buildIssueBody(entry)
	});
	var requestFn = options.request || https.request;
	var finished = false;
	function finish(err, result) {
		if (finished) return;
		finished = true;
		callback(err, result);
	}

	var req;
	try {
		req = requestFn({
			hostname: "api.github.com",
			port: 443,
			path: "/repos/" + repo + "/issues",
			method: "POST",
			headers: {
				"User-Agent": "Anondraw-Feedback",
				"Authorization": "Bearer " + options.token,
				"Accept": "application/vnd.github+json",
				"Content-Type": "application/json",
				"Content-Length": Buffer.byteLength(payload)
			}
		}, function (res) {
			var responseBody = "";
			var statusCode = res.statusCode;
			res.on("data", function (chunk) {
				if (responseBody.length < 100000) responseBody += chunk;
			});
			res.on("end", function () {
				var data = null;
				try {
					data = JSON.parse(responseBody);
				} catch (e) {
					data = null;
				}
				if (statusCode >= 200 && statusCode < 300 && data && data.html_url) {
					finish(null, {
						url: data.html_url,
						number: data.number
					});
					return;
				}
				var detail = data && data.message ? " (" + data.message + ")" : "";
				finish("GitHub issue creation failed with status " + statusCode + detail + ".");
			});
			res.on("error", function (err) {
				finish(err && err.message ? err.message : "GitHub response error.");
			});
		});
	} catch (e) {
		finish(e && e.message ? e.message : "Could not create GitHub request.");
		return;
	}

	req.on("error", function (err) {
		finish(err && err.message ? err.message : "Could not reach GitHub.");
	});
	if (typeof req.setTimeout === "function") {
		req.setTimeout(10000, function () {
			if (typeof req.destroy === "function") req.destroy(new Error("GitHub request timed out."));
			finish("GitHub request timed out.");
		});
	}
	req.write(payload);
	req.end();
}

function formatEntry(entry, viewerId, viewerIsAdmin, repo) {
	entry = entry || {};
	var issueUrl = entry.githubIssueUrl || entry.github_issue_url || null;
	var issueNumber = entry.githubIssueNumber || entry.github_issue_number || null;
	var isOwner = !!viewerId && Number(entry.userid) === Number(viewerId);
	var formatted = {
		id: Number(entry.id),
		userid: Number(entry.userid),
		username: entry.username || entry.last_username || ("User " + entry.userid),
		title: entry.title || "",
		body: entry.body || "",
		category: entry.category || "general",
		created: entry.created || null,
		githubIssueUrl: issueUrl,
		githubIssueNumber: issueNumber ? Number(issueNumber) : null,
		githubIssueDraftUrl: issueUrl ? null : buildDraftIssueUrl(entry, repo),
		isOwner: isOwner,
		canDelete: isOwner || !!viewerIsAdmin
	};
	return formatted;
}

module.exports = {
	MAX_TITLE_LENGTH: MAX_TITLE_LENGTH,
	MAX_BODY_LENGTH: MAX_BODY_LENGTH,
	CATEGORIES: CATEGORIES,
	DEFAULT_REPO: DEFAULT_REPO,
	normalizeCategory: normalizeCategory,
	normalizeRepo: normalizeRepo,
	validateFeedback: validateFeedback,
	buildIssueTitle: buildIssueTitle,
	buildIssueBody: buildIssueBody,
	fenceMarkdown: fenceMarkdown,
	escapeMarkdownLinkText: escapeMarkdownLinkText,
	buildDraftIssueUrl: buildDraftIssueUrl,
	createGitHubIssue: createGitHubIssue,
	formatEntry: formatEntry
};
