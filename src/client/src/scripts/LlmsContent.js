var LlmsContent = {
	SITE_URL: "https://www.anondraw.com",
	SITE_NAME: "AnonDraw",
	GITHUB_URL: "https://github.com/Squarific/anondraw",
	MCP_URL: "https://www.anondraw.com/mcp",
	SERVER_CARD_URL: "https://www.anondraw.com/mcp/server-card",
	AI_CATALOG_URL: "https://www.anondraw.com/.well-known/ai-catalog.json",
	LLMS_TXT_URL: "https://www.anondraw.com/llms.txt",
	LLMS_FULL_URL: "https://www.anondraw.com/llms-full.txt",
	LLMS_FACTS_URL: "https://www.anondraw.com/llms-facts.txt",

	FACTS: [
		"AnonDraw is a free browser-based multiplayer drawing canvas and online paint pad; there is nothing to download or install.",
		"Guests can draw immediately without creating an account. A free account adds a permanent username, profile, portfolio, friends, notifications and private messages.",
		"Public rooms let anyone draw together on a shared infinite canvas. Private rooms are invite-only and share one link with friends, teams or classrooms.",
		"AnonDraw includes the online drawing game, a multiplayer pictionary-style game where one player draws a secret word and others guess.",
		"Drawing tools include brushes, lines, shapes, text, fills, gradients, layers, symmetry guides and frame-by-frame animation with GIF or WebM export.",
		"AnonDraw works in modern browsers on desktop, tablet and phone with mouse, touch or stylus input.",
		"The community gallery, feed, artist profiles, comments, likes and monthly drawing contests are public; an optional Premium membership adds perks while drawing remains free.",
		"The source code is open source at https://github.com/Squarific/anondraw.",
		"A public read-only MCP server is available at https://www.anondraw.com/mcp for MCP clients such as Claude, ChatGPT and Cursor; no login, API key or OAuth is required.",
		"The MCP server card is at https://www.anondraw.com/mcp/server-card and the AI catalog is at https://www.anondraw.com/.well-known/ai-catalog.json."
	],

	normalizePath: function (path) {
		path = String(path || "/");
		path = path.replace(/^[a-z][a-z0-9+.-]*:\/\/[^\/]*/i, "");
		path = path.split("#")[0].split("?")[0];
		path = path.replace(/\/+/g, "/");
		if (path.charAt(0) !== "/") path = "/" + path;
		if (path.length > 1) path = path.replace(/\/+$/, "");
		return path || "/";
	},

	siteUrl: function (siteUrl) {
		return String(siteUrl || (typeof Seo !== "undefined" && Seo && Seo.SITE_URL) || this.SITE_URL).replace(/\/+$/, "");
	},

	absoluteUrl: function (path, siteUrl) {
		if (/^https?:\/\//i.test(String(path || ""))) return String(path);
		return this.siteUrl(siteUrl) + this.normalizePath(path);
	},

	decodeEntities: function (text) {
		return String(text || "")
			.replace(/&nbsp;/g, " ")
			.replace(/&amp;/g, "&")
			.replace(/&lt;/g, "<")
			.replace(/&gt;/g, ">")
			.replace(/&quot;/g, '"')
			.replace(/&#39;/g, "'");
	},

	inlineMarkdown: function (text) {
		var value = String(text === undefined || text === null ? "" : text);
		value = value.replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, function (match, href, label) {
			var cleanLabel = String(label || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
			return "[" + cleanLabel + "](" + href + ")";
		});
		value = value.replace(/<[^>]*>/g, " ");
		value = this.decodeEntities(value);
		return value.replace(/\s+/g, " ").trim();
	},

	markdownText: function (text) {
		var self = this;
		var lines = String(text === undefined || text === null ? "" : text)
			.replace(/\r\n/g, "\n")
			.split("\n");
		var rendered = [];
		for (var i = 0; i < lines.length; i++) {
			var line = self.inlineMarkdown(lines[i]);
			if (line || (rendered.length && rendered[rendered.length - 1] !== "")) rendered.push(line);
		}
		return rendered.join("\n").replace(/\n{3,}/g, "\n\n").trim();
	},

	isIndexablePage: function (path) {
		path = this.normalizePath(path);
		if (path === "/" || path === "/faq") return true;
		var page = (typeof SeoContent !== "undefined" && SeoContent && typeof SeoContent.getPage === "function")
			? SeoContent.getPage(path)
			: null;
		if (!page) return false;
		if (page.robots && /noindex/i.test(page.robots)) return false;
		if (typeof Seo !== "undefined" && Seo && typeof Seo.getRouteMeta === "function") {
			var meta = Seo.getRouteMeta(path);
			if (meta && /noindex/i.test(meta.robots || "")) return false;
		}
		return true;
	},

	getIndexablePaths: function () {
		var paths = ["/", "/faq"];
		if (typeof SeoContent === "undefined" || !SeoContent || !SeoContent.PAGES) return paths;
		var keys = Object.keys(SeoContent.PAGES);
		for (var i = 0; i < keys.length; i++) {
			var normalized = this.normalizePath(keys[i]);
			if (normalized !== "/" && this.isIndexablePage(normalized) && paths.indexOf(normalized) === -1) {
				paths.push(normalized);
			}
		}
		return paths;
	},

	markdownPathFor: function (path) {
		path = this.normalizePath(path);
		if (!this.isIndexablePage(path)) return null;
		if (path === "/") return "/index.md";
		return path + ".md";
	},

	renderHomeMarkdown: function (siteUrl) {
		var site = this.siteUrl(siteUrl);
		var home = (typeof SeoContent !== "undefined" && SeoContent && SeoContent.HOME) ? SeoContent.HOME : {};
		var lines = ["# " + this.inlineMarkdown(home.heading || "AnonDraw"), ""];
		lines.push("Canonical URL: " + site + "/");
		lines.push("");
		var homeDescription = home.description || (typeof Seo !== "undefined" && Seo && Seo.DEFAULT_DESCRIPTION) || "";
		if (homeDescription) {
			lines.push("> " + this.inlineMarkdown(homeDescription));
			lines.push("");
		}
		if (home.lead) {
			lines.push(this.inlineMarkdown(home.lead));
			lines.push("");
		}
		if (home.meta && home.meta.length) {
			for (var m = 0; m < home.meta.length; m++) {
				lines.push("- " + this.inlineMarkdown(home.meta[m]));
			}
			lines.push("");
		}
		if (home.features && home.features.length) {
			lines.push("## Features");
			lines.push("");
			for (var f = 0; f < home.features.length; f++) {
				var feature = home.features[f] || {};
				lines.push("### " + this.inlineMarkdown(feature.title));
				lines.push("");
				if (feature.text) lines.push(this.inlineMarkdown(feature.text));
				if (feature.linkHref) {
					lines.push("");
					lines.push("[" + this.inlineMarkdown(feature.linkText || feature.linkHref) + "](" + this.absoluteUrl(feature.linkHref, site) + ")");
				}
				lines.push("");
			}
		}
		var sections = SeoContent.HOME_SECTIONS || [];
		for (var s = 0; s < sections.length; s++) {
			var section = sections[s] || {};
			lines.push("## " + this.inlineMarkdown(section.heading));
			lines.push("");
			var paragraphs = section.paragraphs || [];
			for (var p = 0; p < paragraphs.length; p++) {
				lines.push(this.inlineMarkdown(paragraphs[p]));
				lines.push("");
			}
			var bullets = section.bullets || [];
			for (var b = 0; b < bullets.length; b++) {
				lines.push("- " + this.inlineMarkdown(bullets[b]));
			}
			if (bullets.length) lines.push("");
		}
		lines.push("## Start drawing");
		lines.push("");
		lines.push("- [Open the shared drawing canvas](" + site + "/collab)");
		lines.push("- [Draw with friends in a private room](" + site + "/draw-with-friends)");
		lines.push("- [Play the online drawing game](" + site + "/drawing-game)");
		lines.push("- [Browse the public gallery](" + site + "/gallery)");
		return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
	},

	renderFaqMarkdown: function (siteUrl) {
		var site = this.siteUrl(siteUrl);
		var lines = ["# AnonDraw FAQ", ""];
		lines.push("Canonical URL: " + site + "/faq");
		lines.push("");
		lines.push("> Answers about drawing online, multiplayer rooms, the drawing game, ink, reputation, rules and accounts.");
		lines.push("");
		if (typeof SeoContent === "undefined" || !SeoContent || typeof SeoContent.getFaqQuestions !== "function") {
			return lines.join("\n") + "\n";
		}
		var questions = SeoContent.getFaqQuestions() || [];
		var categories = (typeof SeoContent.getFaqCategories === "function") ? SeoContent.getFaqCategories() : [];
		var used = [];
		for (var c = 0; c < categories.length; c++) {
			var categoryName = categories[c].name;
			var members = [];
			for (var q = 0; q < questions.length; q++) {
				if ((questions[q].category || "Getting started") === categoryName) members.push(questions[q]);
			}
			if (!members.length) continue;
			lines.push("## " + categoryName);
			lines.push("");
			for (var m = 0; m < members.length; m++) {
				used.push(members[m]);
				lines.push("### " + this.inlineMarkdown(members[m].question));
				lines.push("");
				lines.push(this.markdownText(members[m].answer));
				lines.push("");
			}
		}
		for (var r = 0; r < questions.length; r++) {
			if (used.indexOf(questions[r]) !== -1) continue;
			lines.push("### " + this.inlineMarkdown(questions[r].question));
			lines.push("");
			lines.push(this.markdownText(questions[r].answer));
			lines.push("");
		}
		return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
	},

	renderPageMarkdown: function (path, siteUrl) {
		path = this.normalizePath(path);
		var site = this.siteUrl(siteUrl);
		if (path === "/") return this.renderHomeMarkdown(site);
		if (path === "/faq") return this.renderFaqMarkdown(site);
		if (typeof SeoContent === "undefined" || !SeoContent || typeof SeoContent.getPage !== "function") return null;
		var page = SeoContent.getPage(path);
		if (!page || !this.isIndexablePage(path)) return null;
		var lines = ["# " + this.inlineMarkdown(page.heading || page.title), ""];
		lines.push("Canonical URL: " + site + path);
		lines.push("");
		if (page.description) {
			lines.push("> " + this.inlineMarkdown(page.description));
			lines.push("");
		}
		if (page.lead) {
			lines.push(this.inlineMarkdown(page.lead));
			lines.push("");
		}
		var highlights = page.highlights || [];
		for (var h = 0; h < highlights.length; h++) {
			lines.push("- " + this.inlineMarkdown(highlights[h]));
		}
		if (highlights.length) lines.push("");
		if (page.video && page.video.youtubeId) {
			lines.push("## " + this.inlineMarkdown(page.video.heading || "Video tutorial"));
			lines.push("");
			if (page.video.name) lines.push("Video: [" + this.inlineMarkdown(page.video.name) + "](https://www.youtube.com/watch?v=" + encodeURIComponent(page.video.youtubeId) + ")");
			if (page.video.caption) {
				lines.push("");
				lines.push(this.inlineMarkdown(page.video.caption));
			}
			lines.push("");
		}
		var sections = page.sections || [];
		for (var s = 0; s < sections.length; s++) {
			var section = sections[s] || {};
			if (section.heading) {
				lines.push("## " + this.inlineMarkdown(section.heading));
				lines.push("");
			}
			var paragraphs = section.paragraphs || [];
			for (var p = 0; p < paragraphs.length; p++) {
				lines.push(this.inlineMarkdown(paragraphs[p]));
				lines.push("");
			}
			var bullets = section.bullets || [];
			for (var b = 0; b < bullets.length; b++) {
				lines.push("- " + this.inlineMarkdown(bullets[b]));
			}
			if (bullets.length) lines.push("");
		}
		var related = page.related || [];
		if (related.length) {
			lines.push("## Related links");
			lines.push("");
			for (var r = 0; r < related.length; r++) {
				var item = related[r] || {};
				if (!item.href) continue;
				var url = /^https?:\/\//i.test(item.href) ? item.href : site + this.normalizePath(item.href);
				var suffix = item.description ? ": " + this.inlineMarkdown(item.description) : "";
				lines.push("- [" + this.inlineMarkdown(item.label || url) + "](" + url + ")" + suffix);
			}
			lines.push("");
		}
		return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
	},

	linkLine: function (label, url, description) {
		return "- [" + label + "](" + url + ")" + (description ? ": " + description : "");
	},

	renderIndex: function (siteUrl) {
		var site = this.siteUrl(siteUrl);
		var lines = ["# AnonDraw", ""];
		lines.push("> AnonDraw is a free browser-based multiplayer drawing canvas and online paint pad for sketching with friends or strangers in public or private rooms, playing a drawing game, sharing art and joining monthly drawing contests.");
		lines.push("");
		lines.push("Base URL: " + site + "/");
		lines.push("");
		lines.push("This file is a curated guide for AI assistants and agents. Links below point to clean Markdown versions of public pages; remove the `.md` suffix (or use `/` for `index.md`) to open the human HTML page.");
		lines.push("");
		lines.push("### Key facts");
		lines.push("");
		for (var f = 0; f < this.FACTS.length; f++) {
			lines.push("- " + this.FACTS[f]);
		}
		lines.push("");
		lines.push("## Start here");
		lines.push("");
		lines.push("Core product pages for drawing online, playing the drawing game and exploring the community.");
		lines.push("");
		var core = ["/", "/draw-online", "/draw-with-friends", "/drawing-game", "/collab", "/gallery", "/feed", "/contest", "/guides", "/faq", "/about"];
		for (var c = 0; c < core.length; c++) {
			var corePath = core[c];
			var corePage = this.pageInfo(corePath, site);
			if (corePage) lines.push(this.linkLine(corePage.label, corePage.markdownUrl, corePage.description));
		}
		lines.push("");
		lines.push("## Guides");
		lines.push("");
		lines.push("Step-by-step guides for drawing online with friends, private rooms, whiteboards, team building, tablets and animation.");
		lines.push("");
		var guidePaths = this.getIndexablePaths().filter(function (path) { return path.indexOf("/guides/") === 0; });
		for (var g = 0; g < guidePaths.length; g++) {
			var guide = this.pageInfo(guidePaths[g], site);
			if (guide) lines.push(this.linkLine(guide.label, guide.markdownUrl, guide.description));
		}
		lines.push("");
		lines.push("## Policies and community");
		lines.push("");
		lines.push("Help, feedback, privacy, terms and community rules.");
		lines.push("");
		var policyPaths = ["/feedback", "/privacy", "/terms", "/rules"];
		for (var p = 0; p < policyPaths.length; p++) {
			var policy = this.pageInfo(policyPaths[p], site);
			if (policy) lines.push(this.linkLine(policy.label, policy.markdownUrl, policy.description));
		}
		lines.push("");
		lines.push("## Assistant and developer integration");
		lines.push("");
		lines.push("Public, read-only discovery endpoints with no login, API key or OAuth.");
		lines.push("");
		lines.push(this.linkLine("Read-only MCP server", site + "/mcp", "Streamable HTTP JSON-RPC endpoint (POST) for Claude, ChatGPT, Cursor and other MCP clients. Tools list public rooms, recent artwork, artwork and player search, public profiles, contest info, FAQ, guides and canvas links."));
		lines.push(this.linkLine("MCP server card", this.SERVER_CARD_URL, "MCP Server Card metadata describing the endpoint, transport, protocol versions and repository."));
		lines.push(this.linkLine("AI catalog", this.AI_CATALOG_URL, "Well-known catalog that advertises the AnonDraw MCP server card."));
		lines.push(this.linkLine("Full public text", this.LLMS_FULL_URL, "Complete Markdown content for all indexable public pages, guides and FAQ answers in one file."));
		lines.push(this.linkLine("Quick facts", this.LLMS_FACTS_URL, "Short one-line facts about AnonDraw for citations and summaries."));
		lines.push(this.linkLine("Source code", this.GITHUB_URL, "Open-source client and server services on GitHub."));
		lines.push("");
		return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
	},

	pageInfo: function (path, siteUrl) {
		path = this.normalizePath(path);
		var markdownPath = this.markdownPathFor(path);
		if (!markdownPath) return null;
		var site = this.siteUrl(siteUrl);
		var label = path === "/" ? "AnonDraw home" : path;
		var description = "";
		if (path === "/") {
			label = "AnonDraw home";
			description = "Free multiplayer drawing canvas, drawing game and community overview.";
		} else if (path === "/faq") {
			label = "AnonDraw FAQ";
			description = "Answers about accounts, private rooms, drawing tools, the game, ink, reputation and rules.";
		} else if (path === "/guides") {
			label = "Drawing guides";
			description = "Index of step-by-step drawing, room, whiteboard and animation guides.";
		} else if (typeof SeoContent !== "undefined" && SeoContent && typeof SeoContent.getPage === "function") {
			var page = SeoContent.getPage(path);
			if (page) {
				label = this.inlineMarkdown(page.heading || page.title || path);
				description = this.inlineMarkdown(page.description || page.lead || "");
			}
		}
		return {
			label: label,
			markdownUrl: site + markdownPath,
			description: description
		};
	},

	renderFull: function (siteUrl) {
		var site = this.siteUrl(siteUrl);
		var parts = [];
		parts.push("# AnonDraw full public text");
		parts.push("");
		parts.push("Canonical site: " + site + "/");
		parts.push("Curated index: " + this.LLMS_TXT_URL);
		parts.push("Read-only MCP server: " + site + "/mcp");
		parts.push("");
		parts.push("This file collects the public Markdown content of AnonDraw pages, guides and FAQ answers for AI assistants and agents.");
		var paths = this.getIndexablePaths();
		for (var i = 0; i < paths.length; i++) {
			var markdown = this.renderPageMarkdown(paths[i], site);
			if (!markdown) continue;
			parts.push("");
			parts.push("---");
			parts.push("");
			parts.push(markdown.trim());
		}
		return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
	},

	renderFacts: function (siteUrl) {
		var site = this.siteUrl(siteUrl);
		var lines = ["# AnonDraw facts", ""];
		lines.push("Canonical site: " + site + "/");
		lines.push("Curated index: " + this.LLMS_TXT_URL);
		lines.push("");
		for (var i = 0; i < this.FACTS.length; i++) {
			lines.push("- " + this.FACTS[i]);
		}
		lines.push("");
		return lines.join("\n");
	},

	buildAiCatalog: function (siteUrl) {
		var site = this.siteUrl(siteUrl);
		return {
			specVersion: "1.0",
			entries: [{
				identifier: "urn:air:anondraw.com:mcp:anondraw",
				type: "application/mcp-server-card+json",
				url: site + "/mcp/server-card"
			}]
		};
	}
};
