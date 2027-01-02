"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const scriptsRoot = path.join(root, "src", "client", "src", "scripts");
const McpServer = require(path.join(root, "src", "server", "playerServer", "scripts", "McpServer.js"));

function loadClient(extra) {
	const sandbox = Object.assign({ console: console }, extra || {});
	vm.createContext(sandbox);
	for (const file of ["ReputationBenefits.js", "SeoContent.js", "Seo.js", "LlmsContent.js"]) {
		const filePath = path.join(scriptsRoot, file);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return sandbox;
}

function loadSeoContent() {
	const sandbox = { console: console };
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(path.join(scriptsRoot, "SeoContent.js"), "utf8"), sandbox, {
		filename: path.join(scriptsRoot, "SeoContent.js")
	});
	return sandbox.SeoContent;
}

class FakeElement {
	constructor(tagName) {
		this.tagName = String(tagName).toUpperCase();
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
	return {
		title: "",
		head: head,
		createElement: function (tagName) {
			return new FakeElement(tagName);
		}
	};
}

function callServerCard(server, options) {
	return new Promise(function (resolve) {
		const res = {
			statusCode: 200,
			headers: {},
			body: "",
			setHeader: function (name, value) {
				this.headers[String(name).toLowerCase()] = String(value);
			},
			end: function (chunk) {
				this.body = chunk === undefined || chunk === null ? "" : String(chunk);
				resolve({
					statusCode: this.statusCode,
					headers: this.headers,
					body: this.body
				});
			}
		};
		server.handleServerCardRequest({
			method: options.method || "GET",
			headers: options.headers || {}
		}, res);
	});
}

function callRpc(server, message) {
	return new Promise(function (resolve) {
		server.handleRpcMessage(message, {}, resolve);
	});
}

test("llms.txt index, facts and markdown twins cover public content", function () {
	const { LlmsContent } = loadClient();
	const index = LlmsContent.renderIndex("https://www.anondraw.com");
	assert.ok(index.startsWith("# AnonDraw\n"));
	assert.match(index, /^> /m);
	assert.match(index, /^Base URL: https:\/\/www\.anondraw\.com\/$/m);
	assert.match(index, /## Start here/);
	assert.match(index, /## Guides/);
	assert.match(index, /## Assistant and developer integration/);
	assert.ok(index.includes("https://www.anondraw.com/llms-full.txt"));
	assert.ok(index.includes("https://www.anondraw.com/llms-facts.txt"));
	assert.ok(index.includes("https://www.anondraw.com/mcp/server-card"));
	assert.ok(index.includes("https://www.anondraw.com/.well-known/ai-catalog.json"));
	assert.ok(index.includes("https://www.anondraw.com/faq.md"));
	assert.ok(index.includes("https://www.anondraw.com/guides/how-to-animate-and-export-drawings.md"));
	assert.match(index, /free browser-based multiplayer drawing canvas/);
	assert.doesNotMatch(index, /\/messages/);
	assert.doesNotMatch(index, /\/settings/);

	const facts = LlmsContent.renderFacts();
	assert.match(facts, /^# AnonDraw facts/m);
	assert.match(facts, /free browser-based multiplayer drawing canvas/);
	assert.match(facts, /MCP server/);
	assert.ok(facts.split("\n").filter(function (line) { return line.startsWith("- "); }).length >= 8);

	const paths = LlmsContent.getIndexablePaths();
	for (const expected of ["/", "/faq", "/draw-online", "/draw-with-friends", "/drawing-game", "/guides", "/guides/how-to-create-a-private-drawing-room", "/privacy", "/terms", "/rules"]) {
		assert.ok(paths.includes(expected), "missing indexable path " + expected);
	}
	assert.ok(!paths.includes("/vote"));
	assert.ok(!paths.includes("/search"));
	assert.equal(LlmsContent.markdownPathFor("/"), "/index.md");
	assert.equal(LlmsContent.markdownPathFor("/faq"), "/faq.md");
	assert.equal(LlmsContent.markdownPathFor("/vote"), null);
	assert.equal(LlmsContent.markdownPathFor("/messages"), null);

	for (const pagePath of paths) {
		const markdownPath = LlmsContent.markdownPathFor(pagePath);
		assert.ok(markdownPath, "missing markdown path for " + pagePath);
		const markdown = LlmsContent.renderPageMarkdown(pagePath);
		assert.ok(markdown && markdown.length > 200, "empty markdown for " + pagePath);
		assert.match(markdown, /^# /, "missing heading for " + pagePath);
		assert.ok(markdown.includes("Canonical URL: https://www.anondraw.com" + (pagePath === "/" ? "/" : pagePath)));
		assert.doesNotMatch(markdown, /<a\s[^>]*href=/i);
		assert.doesNotMatch(markdown, /<script/i);
		assert.doesNotMatch(markdown, /__REPUTATION_BENEFITS__/);
	}

	const faq = LlmsContent.renderPageMarkdown("/faq");
	assert.match(faq, /### What is anondraw\?/);
	assert.match(faq, /### Do I need an account to draw online\?/);
	assert.ok(faq.includes("https://www.youtube.com/watch?v=wZ47oOPqNAQ"));
	const animation = LlmsContent.renderPageMarkdown("/guides/how-to-animate-and-export-drawings");
	assert.match(animation, /## 1\. Lay out your animation frames/);
	assert.match(animation, /\[Anondraw animation tutorial\]\(https:\/\/www\.youtube\.com\/watch\?v=wZ47oOPqNAQ\)/);
	assert.ok(animation.includes("## Related links"));

	const full = LlmsContent.renderFull("https://www.anondraw.com");
	assert.ok(full.length > 15000);
	assert.ok(full.includes("# AnonDraw full public text"));
	assert.ok(full.includes("### How do I create a private drawing room?"));
	assert.ok(full.includes("# How to animate drawings and export a GIF or video"));
	assert.ok(full.includes("# Privacy policy"));
	assert.ok(!full.includes("__REPUTATION_BENEFITS__"));

	const catalog = LlmsContent.buildAiCatalog("https://www.anondraw.com");
	assert.equal(catalog.specVersion, "1.0");
	assert.equal(catalog.entries.length, 1);
	assert.equal(catalog.entries[0].type, "application/mcp-server-card+json");
	assert.equal(catalog.entries[0].url, "https://www.anondraw.com/mcp/server-card");
	assert.match(catalog.entries[0].identifier, /^urn:air:/);
});

test("build pipeline emits discovery assets and advertises markdown alternates", function () {
	const buildSource = fs.readFileSync(path.join(root, "src", "client", "build.js"), "utf8");
	for (const needle of [
		"LlmsContent.js",
		"writeDiscoveryAssets",
		"llms.txt",
		"llms-full.txt",
		"llms-facts.txt",
		".well-known/ai-catalog.json",
		"pageMarkdownUrl"
	]) {
		assert.ok(buildSource.includes(needle), "build.js missing " + needle);
	}

	const indexHtml = fs.readFileSync(path.join(root, "src", "client", "src", "index.html"), "utf8");
	assert.match(indexHtml, /<link rel="describedby" type="text\/markdown" href="\/llms\.txt" \/>/);
	assert.match(indexHtml, /rel="alternate" type="text\/markdown" id="seo-markdown-alternate"/);
	assert.match(indexHtml, /pageMarkdownUrl/);
	const ldMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
	assert.ok(ldMatch, "missing base JSON-LD");
	const renderedLd = ldMatch[1]
		.replace(/\{\{ &url \}\}/g, "https://www.anondraw.com/")
		.replace(/\{\{ name \}\}/g, "AnonDraw")
		.replace(/\{\{ description \}\}/g, "Draw online with friends.");
	const data = JSON.parse(renderedLd);
	const organization = data["@graph"].find(function (entry) { return entry["@type"] === "Organization"; });
	for (const profile of [
		"https://github.com/Squarific/anondraw",
		"https://www.producthunt.com/posts/anondraw",
		"https://www.indiehackers.com/product/anondraw",
		"https://alternativeto.net/software/anondraw/about/",
		"https://discord.gg/MD5x8qE"
	]) {
		assert.ok(organization.sameAs.includes(profile), "missing Organization.sameAs " + profile);
	}
	const app = data["@graph"].find(function (entry) { return entry["@type"] === "WebApplication"; });
	assert.equal(app.isAccessibleForFree, true);
	assert.ok(Array.isArray(app.featureList));
	assert.ok(app.featureList.some(function (feature) { return /multiplayer drawing canvas/i.test(feature); }));
	assert.ok(app.featureList.some(function (feature) { return /MCP server/i.test(feature); }));

	const seoPages = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "SeoPages.js"), "utf8");
	assert.ok(seoPages.includes("rel=\"describedby\""));
	assert.ok(seoPages.includes("/llms.txt"));

	const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
	assert.ok(gitignore.includes("**/dist/llms.txt"));
	assert.ok(gitignore.includes("**/dist/**/*.md"));
	assert.ok(gitignore.includes("**/dist/.well-known/"));
});

test("Seo.apply manages markdown alternate links and HowTo/CollectionPage schema", function () {
	const { Seo } = loadClient();
	const doc = createFakeDocument();
	Seo.apply(doc, Seo.getRouteMeta("/faq"));
	let alternate = doc.head.children.find(function (child) {
		return child.tagName === "LINK" && child.getAttribute("id") === "seo-markdown-alternate";
	});
	assert.ok(alternate, "markdown alternate link was not added");
	assert.equal(alternate.getAttribute("rel"), "alternate");
	assert.equal(alternate.getAttribute("type"), "text/markdown");
	assert.equal(alternate.getAttribute("href"), "https://www.anondraw.com/faq.md");

	Seo.apply(doc, Seo.getRouteMeta("/settings"));
	alternate = doc.head.children.find(function (child) {
		return child.tagName === "LINK" && child.getAttribute("id") === "seo-markdown-alternate";
	});
	assert.equal(alternate, undefined);
	assert.equal(Seo.getMarkdownPath("/"), "/index.md");
	assert.equal(Seo.getMarkdownPath("/vote"), null);

	const guideSchema = Seo.getStructuredDataForPath("/guides");
	const collection = guideSchema.find(function (entry) { return entry["@type"] === "CollectionPage"; });
	assert.ok(collection);
	assert.equal(collection.mainEntity["@type"], "ItemList");
	assert.ok(collection.mainEntity.itemListElement.length >= 7);

	const friendsSchema = Seo.getStructuredDataForPath("/guides/how-to-draw-with-friends-online");
	const howTo = friendsSchema.find(function (entry) { return entry["@type"] === "HowTo"; });
	assert.ok(howTo);
	assert.equal(howTo.step.length, 4);
	assert.equal(howTo.step[0].name, "Open the drawing canvas");

	const animationSchema = Seo.getStructuredDataForPath("/guides/how-to-animate-and-export-drawings");
	assert.ok(animationSchema.some(function (entry) { return entry["@type"] === "VideoObject"; }));
	const animationHowTo = animationSchema.find(function (entry) { return entry["@type"] === "HowTo"; });
	assert.ok(animationHowTo);
	assert.equal(animationHowTo.step.length, 4);
	assert.match(animationHowTo.step[3].name, /Export as GIF or WebM/);

	const faqSchema = Seo.getStructuredDataForPath("/faq");
	assert.ok(faqSchema.some(function (entry) { return entry["@type"] === "FAQPage"; }));
	assert.equal(Seo.getStructuredDataForPath("/").length, 0);
});

test("robots.txt explicitly welcomes search and AI crawlers", function () {
	const robots = fs.readFileSync(path.join(root, "src", "client", "src", "robots.txt"), "utf8");
	for (const agent of [
		"GPTBot",
		"OAI-SearchBot",
		"ChatGPT-User",
		"ClaudeBot",
		"Claude-Web",
		"anthropic-ai",
		"PerplexityBot",
		"Google-Extended",
		"Applebot-Extended",
		"CCBot",
		"Googlebot",
		"Bingbot"
	]) {
		assert.match(robots, new RegExp("User-agent: " + agent.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"), "i"), "missing crawler " + agent);
	}
	assert.match(robots, /Allow: \//);
	assert.match(robots, /Disallow: \/messages/);
	assert.match(robots, /Sitemap: https:\/\/www\.anondraw\.com\/sitemap\.xml/);
	assert.match(robots, /llms\.txt/);
});

test("MCP server card exposes metadata, CORS, caching and conditional requests", async function () {
	const server = new McpServer({ seoContent: null });
	const card = server.getServerCard();
	assert.equal(card.$schema, "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
	assert.match(card.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
	assert.equal(card.name, "com.anondraw/mcp");
	assert.equal(card.version, "1.0.0");
	assert.equal(card.title, "AnonDraw");
	assert.ok(card.description.length > 0 && card.description.length <= 100);
	assert.equal(card.websiteUrl, "https://www.anondraw.com");
	assert.equal(card.repository.source, "github");
	assert.equal(card.repository.url, "https://github.com/Squarific/anondraw");
	assert.equal(card.icons[0].src, "https://www.anondraw.com/images/promotional/logo-modern.png");
	assert.equal(card.remotes.length, 1);
	assert.equal(card.remotes[0].type, "streamable-http");
	assert.equal(card.remotes[0].url, "https://www.anondraw.com/mcp");
	assert.deepEqual(Array.from(card.remotes[0].supportedProtocolVersions), Array.from(McpServer.SUPPORTED_PROTOCOL_VERSIONS));

	const catalog = server.getAiCatalog();
	assert.equal(catalog.specVersion, "1.0");
	assert.equal(catalog.entries[0].identifier, McpServer.AI_CATALOG_IDENTIFIER);
	assert.equal(catalog.entries[0].type, "application/mcp-server-card+json");
	assert.equal(catalog.entries[0].url, "https://www.anondraw.com/mcp/server-card");

	const options = await callServerCard(server, { method: "OPTIONS" });
	assert.equal(options.statusCode, 204);
	assert.equal(options.headers["access-control-allow-origin"], "*");
	assert.match(options.headers["access-control-allow-methods"], /GET/);

	const get = await callServerCard(server, { method: "GET" });
	assert.equal(get.statusCode, 200);
	assert.equal(get.headers["content-type"], "application/mcp-server-card+json; charset=utf-8");
	assert.equal(get.headers["cache-control"], "public, max-age=3600");
	assert.equal(get.headers["access-control-allow-origin"], "*");
	assert.match(get.headers["access-control-allow-headers"], /If-None-Match/);
	assert.ok(get.headers.etag);
	assert.deepEqual(JSON.parse(get.body), card);

	const notModified = await callServerCard(server, {
		method: "GET",
		headers: { "if-none-match": get.headers.etag }
	});
	assert.equal(notModified.statusCode, 304);
	assert.equal(notModified.body, "");

	const head = await callServerCard(server, { method: "HEAD" });
	assert.equal(head.statusCode, 200);
	assert.equal(head.body, "");
	assert.equal(head.headers["content-type"], "application/mcp-server-card+json; charset=utf-8");

	const post = await callServerCard(server, { method: "POST" });
	assert.equal(post.statusCode, 405);
	assert.equal(post.headers.allow, "GET, HEAD, OPTIONS");
});

test("MCP discovery wiring, docs, nginx and tool metadata are connected", async function () {
	const playerSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "playerserver.js"), "utf8");
	assert.match(playerSource, /handleMcpServerCardRequest/);
	assert.match(playerSource, /pathname == "\/mcp\/server-card"/);
	assert.match(playerSource, /handleServerCardRequest/);

	const nginx = fs.readFileSync(path.join(root, "docker", "nginx.default.conf"), "utf8");
	assert.match(nginx, /location ~\* \\\.md\$/);
	assert.match(nginx, /default_type text\/markdown/);
	assert.match(nginx, /location ~ \^\/llms/);
	assert.match(nginx, /ai-catalog\.json/);
	assert.match(nginx, /application\/ai-catalog\+json/);
	assert.match(nginx, /rel="describedby"/);

	const mcpServerSource = fs.readFileSync(path.join(root, "src", "server", "playerServer", "scripts", "McpServer.js"), "utf8");
	assert.ok(mcpServerSource.includes("https://www.anondraw.com/llms.txt"));
	for (const word of ["multiplayer drawing canvas", "online pictionary", "whiteboard", "private room"]) {
		assert.ok(mcpServerSource.toLowerCase().includes(word.toLowerCase()), "MCP metadata missing " + word);
	}

	const seoContent = loadSeoContent();
	const server = new McpServer({ seoContent: seoContent });
	const linksResult = await callRpc(server, {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name: "get_canvas_links", arguments: {} }
	});
	const linksData = linksResult.body.result.structuredContent;
	assert.equal(linksData.mcpEndpoint, "https://www.anondraw.com/mcp");
	assert.equal(linksData.serverCardUrl, "https://www.anondraw.com/mcp/server-card");
	assert.equal(linksData.aiCatalogUrl, "https://www.anondraw.com/.well-known/ai-catalog.json");
	assert.equal(linksData.llmsTxtUrl, "https://www.anondraw.com/llms.txt");
	assert.equal(linksData.llmsFullTxtUrl, "https://www.anondraw.com/llms-full.txt");
	assert.ok(linksData.links.some(function (link) { return link.url === "https://www.anondraw.com/llms.txt"; }));
	assert.ok(linksData.links.some(function (link) { return link.url === "https://www.anondraw.com/mcp/server-card"; }));

	const guidesResult = await callRpc(server, {
		jsonrpc: "2.0",
		id: 2,
		method: "tools/call",
		params: { name: "get_guides", arguments: { query: "whiteboard" } }
	});
	const guide = guidesResult.body.result.structuredContent.guides[0];
	assert.equal(guide.markdownUrl, "https://www.anondraw.com/guides/online-whiteboard-for-teams.md");
	assert.ok(guide.sections.some(function (section) { return Array.isArray(section.bullets) && section.bullets.length > 0; }));
	assert.equal(guidesResult.body.result.structuredContent.markdownUrl, "https://www.anondraw.com/guides.md");

	const faqResult = await callRpc(server, {
		jsonrpc: "2.0",
		id: 3,
		method: "tools/call",
		params: { name: "get_faq", arguments: { query: "ink", limit: 2 } }
	});
	assert.equal(faqResult.body.result.structuredContent.markdownUrl, "https://www.anondraw.com/faq.md");

	const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
	assert.match(readme, /llms\.txt/);
	assert.match(readme, /server-card/);
	const protocols = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(protocols, /GET \/mcp\/server-card/);
	assert.match(protocols, /\.well-known\/ai-catalog\.json/);
	assert.match(protocols, /llms\.txt/);
});
