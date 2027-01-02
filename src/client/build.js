const _ = require("lodash");
const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");
const mustache = require("mustache");
const vm = require("vm");
const environment = require("./environment.js")
const scriptBundles = require("./script-bundles.js");
const styleBundles = require("./style-bundles.js");
// const chokidar = require('chokidar');

// @node-minify v10+ is ESM-only, so load it dynamically from this CommonJS build script.
let minify;
let terser;
let cleanCSS;

function readCommit () {
	if (process.env.ANONDRAW_COMMIT) return String(process.env.ANONDRAW_COMMIT).trim();
	try {
		return childProcess.execFileSync("git", ["rev-parse", "--short", "HEAD"], {
			cwd: path.resolve(__dirname, "../.."),
			stdio: ["ignore", "pipe", "ignore"]
		}).toString().trim();
	} catch (e) {
		return "";
	}
}

function createBuildInfo () {
	const commit = readCommit();
	const builtAt = new Date();
	const version = (commit || "dev") + "-" + builtAt.getTime().toString(36);
	const buildInfo = {
		version: version,
		commit: commit,
		builtAt: builtAt.toISOString()
	};
	buildInfo.json = JSON.stringify(buildInfo).replace(/</g, "\\u003c");
	return buildInfo;
}

var imagefolder = './dist/images/emotes';

let emojiList = [];

var emojifiles = fs.readdirSync(imagefolder);

emojifiles.forEach(function (filename) {
	var filePath = path.join(imagefolder, filename);
	var stats = fs.statSync(filePath);
	if (stats.isFile()) {
		emojiList.push({ "name": filename.slice(0, -4), "path": 'images/emotes/' + filename });
		//console.log('Name:', filename.slice(0, -4), 'directory:', 'images/emotes/' + filename);
	}
});
if (emojiList.length > 0)
	emojiList[emojiList.length - 1].last = 1;

console.log("Read emojis");

let baseConfig = _.merge(
	require("./info.json"),
	require(environment.config),
	{
		"emojiList": emojiList,
		"emojiName": function () {
			return this.name;
		},
		"emojiPath": function () {
			return this.path;
		}
	}
);

function createSeoRuntime () {
	var sandbox = {};
	vm.createContext(sandbox);
	var scriptNames = ["ResponsiveImages.js", "ReputationBenefits.js", "SeoContent.js", "Seo.js", "ShareLinks.js", "LlmsContent.js", "SeoMarkup.js"];
	for (var i = 0; i < scriptNames.length; i++) {
		var scriptPath = path.join(__dirname, "src", "scripts", scriptNames[i]);
		vm.runInContext(fs.readFileSync(scriptPath, "utf8"), sandbox, { filename: scriptPath });
	}
	return sandbox;
}

var seoRuntime = createSeoRuntime();

var prerenderRoutes = [
	{ route: "/", output: "index.html" },
	{ route: "/faq", output: "faq.html" },
	{ route: "/draw-online", output: "draw-online.html" },
	{ route: "/draw-with-friends", output: "draw-with-friends.html" },
	{ route: "/drawing-game", output: "drawing-game.html" },
	{ route: "/collab", output: "collab.html" },
	{ route: "/gallery", output: "gallery.html" },
	{ route: "/feed", output: "feed.html" },
	{ route: "/contest", output: "contest.html" },
	{ route: "/vote", output: "vote.html" },
	{ route: "/search", output: "search.html" },
	{ route: "/appeal", output: "appeal.html" },
	{ route: "/login", output: "login.html" },
	{ route: "/register", output: "register.html" },
	{ route: "/forgot", output: "forgot.html" },
	{ route: "/reset", output: "reset.html" },
	{ route: "/logout", output: "logout.html" },
	{ route: "/settings", output: "settings.html" },
	{ route: "/messages", output: "messages.html" },
	{ route: "/notifications", output: "notifications.html" },
	{ route: "/profile", output: "profile.html" },
	{ route: "/new", output: "new.html" },
	{ route: "/allentries", output: "allentries.html" },
	{ route: "/404", output: "404.html" },
	{ route: "/guides", output: "guides.html" },
	{ route: "/guides/how-to-draw-with-friends-online", output: "guides/how-to-draw-with-friends-online.html" },
	{ route: "/guides/how-to-play-drawing-game-online", output: "guides/how-to-play-drawing-game-online.html" },
	{ route: "/guides/online-whiteboard-for-teams", output: "guides/online-whiteboard-for-teams.html" },
	{ route: "/guides/drawing-games-for-virtual-team-building", output: "guides/drawing-games-for-virtual-team-building.html" },
	{ route: "/guides/how-to-draw-on-a-tablet", output: "guides/how-to-draw-on-a-tablet.html" },
	{ route: "/guides/how-to-create-a-private-drawing-room", output: "guides/how-to-create-a-private-drawing-room.html" },
	{ route: "/guides/how-to-animate-and-export-drawings", output: "guides/how-to-animate-and-export-drawings.html" },
	{ route: "/about", output: "about.html" },
	{ route: "/feedback", output: "feedback.html" },
	{ route: "/privacy", output: "privacy.html" },
	{ route: "/terms", output: "terms.html" },
	{ route: "/rules", output: "rules.html" }
];

var PUBLIC_STYLE_ROUTES = Object.freeze([
	"/",
	"/faq",
	"/draw-online",
	"/draw-with-friends",
	"/drawing-game",
	"/guides",
	"/about",
	"/privacy",
	"/terms",
	"/rules"
]);

function isPublicStyleRoute (route) {
	if (PUBLIC_STYLE_ROUTES.indexOf(route) !== -1) return true;
	return typeof route === "string" && route.indexOf("/guides/") === 0;
}

function createPageConfig (route, config) {
	var meta = seoRuntime.Seo.getRouteMeta(route);
	var structured = seoRuntime.Seo.getStructuredDataForPath(route);
	var jsonLd = "";
	if (structured && structured.length) {
		jsonLd = '<script type="application/ld+json">' +
			JSON.stringify(structured).replace(/</g, "\\u003c") +
			"</script>";
	}
	var markdownPath = seoRuntime.Seo.getMarkdownPath(route);
	return Object.assign({}, config, {
		pageTitle: meta.title,
		pageDescription: seoRuntime.Seo.normalizeDescription(meta.description),
		pageCanonical: meta.canonical || "",
		pageUrl: meta.canonical || seoRuntime.Seo.absoluteUrl("/"),
		pageRobots: meta.robots || "index, follow",
		pageType: meta.type || "website",
		pageJsonLd: jsonLd,
		pageMarkdownUrl: markdownPath ? seoRuntime.Seo.absoluteUrl(markdownPath) : "",
		prerenderHtml: seoRuntime.SeoMarkup.renderRoute(route),
		pageHeroPreload: route === "/" ? seoRuntime.ResponsiveImages.renderHomePreload() : "",
		preloadEditor: route === "/collab" || route === "/new",
		usePublicStyles: isPublicStyleRoute(route)
	});
}

function writeDiscoveryAssets() {
	var LlmsContent = seoRuntime.LlmsContent;
	if (!LlmsContent) return;
	var siteUrl = seoRuntime.Seo.SITE_URL;
	var files = [
		{ path: "llms.txt", content: LlmsContent.renderIndex(siteUrl) },
		{ path: "llms-full.txt", content: LlmsContent.renderFull(siteUrl) },
		{ path: "llms-facts.txt", content: LlmsContent.renderFacts(siteUrl) },
		{ path: ".well-known/ai-catalog.json", content: JSON.stringify(LlmsContent.buildAiCatalog(siteUrl), null, 2) + "\n" }
	];
	var paths = LlmsContent.getIndexablePaths();
	for (var i = 0; i < paths.length; i++) {
		var markdownPath = LlmsContent.markdownPathFor(paths[i]);
		if (!markdownPath) continue;
		var markdown = LlmsContent.renderPageMarkdown(paths[i], siteUrl);
		if (!markdown) continue;
		files.push({
			path: markdownPath.replace(/^\//, ""),
			content: markdown
		});
	}
	for (var k = 0; k < files.length; k++) {
		var outputPath = path.join(__dirname, "dist", files[k].path);
		fs.mkdirSync(path.dirname(outputPath), { recursive: true });
		fs.writeFileSync(outputPath, files[k].content, { encoding: "utf8" });
	}
	console.log("Generated LLM discovery assets: " + files.length + " files (llms.txt, llms-full.txt, llms-facts.txt, markdown twins, AI catalog).");
}

// Rebuild the Paint.js bundle from the upstream submodule in vendor/paintjs.
// Editing the generated Paint.min.js by hand is never required.
function buildVendoredPaint () {
	var vendorDir = path.join(__dirname, "vendor", "paintjs");
	var paintSource = path.join(vendorDir, "Paint.js");
	if (!fs.existsSync(paintSource)) {
		throw new Error("Missing Paint.js submodule at " + vendorDir + ". Run git submodule update --init --recursive first.");
	}
	var dependsOrder = [
		"Controls.js",
		"GradientCreator.js",
		"intro.js",
		"quicksettings.js",
		"spectrum.js",
		"TiledCanvas.js"
	];
	var output = "";
	for (var k = 0; k < dependsOrder.length; k++) {
		var dependsPath = path.join(vendorDir, "depends", dependsOrder[k]);
		if (!fs.existsSync(dependsPath)) {
			throw new Error("Missing vendored Paint.js dependency: " + dependsPath);
		}
		output += fs.readFileSync(dependsPath, { encoding: "utf8" });
	}
	output += fs.readFileSync(paintSource, { encoding: "utf8" });
	output = output.replace(/\s+$/, "") + "\n";
	var bundlePath = path.join(__dirname, "src", "scripts", "libraries", "Paint.min.js");
	fs.writeFileSync(bundlePath, output, { encoding: "utf8" });
	console.log("Generated Paint.min.js from Paint.js submodule source.");
}

var lastBuild = Date.now();
var building = 0;

async function start() {
	const [core, terserModule, css] = await Promise.all([
		import("@node-minify/core"),
		import("@node-minify/terser"),
		import("@node-minify/clean-css")
	]);
	minify = core.minify;
	terser = terserModule.terser;
	cleanCSS = css.cleanCss;

	if (process.argv[2] == "repeat") {
		setInterval(function () {
			if (Date.now() - lastBuild > 2000) {
				build().catch(function (err) {
					console.log("[ERROR] Build failed", err);
				});
			}
		}, 10000);
	}

	await build();
}

start().catch(function (err) {
	console.log("[ERROR] Build failed", err);
	process.exitCode = 1;
});

function copyVendorAssets() {
	var vendorJquery = path.join(__dirname, "vendor", "jquery-3.7.1.min.js");
	if (!fs.existsSync(vendorJquery)) {
		throw new Error("Missing vendored jQuery asset: " + vendorJquery);
	}
	fs.mkdirSync(path.join(__dirname, "dist"), { recursive: true });
	fs.copyFileSync(vendorJquery, path.join(__dirname, "dist", "jquery-3.7.1.min.js"));
}

async function build() {
	lastBuild = Date.now();
	if (building !== 0) return console.log("ALREADY BUILDING", building);
	copyVendorAssets();
	buildVendoredPaint();

	const bundles = scriptBundles.getScriptBundles(path.join(__dirname, "src", "scripts"));
	const styles = styleBundles.getStyleBundles(path.join(__dirname, "src", "css"));
	console.log("=== Starting a build ===");
	building = bundles.length + styles.length + 1;

	const buildInfo = createBuildInfo();
	const config = createPageConfig("/", _.merge({}, baseConfig, {
		version: buildInfo.version,
		buildInfo: buildInfo,
		buildJson: buildInfo.json
	}));
	console.log("Build version:", buildInfo.version, buildInfo.commit ? "(commit " + buildInfo.commit + ")" : "(no git commit available)");

	return (async function () {
		const scriptJobs = bundles.map(function (bundle) {
			return minify({
				compressor: terser,
				input: bundle.files.map(function (file) { return "src/scripts/" + file; }),
				output: "dist/" + bundle.name,
				options: {
					mangle: true, // pass false to skip mangling names.
					compress: true // pass false to skip compressing entirely. Pass an object to specify custom compressor options.
				}
			}).then(function () {
				console.log("Scripts rebuilt:", bundle.name);
			}).catch(function (err) {
				console.log("[ERROR] Rebuilding scripts failed", bundle.name, err);
			}).finally(function () {
				building--;
			});
		});

		console.log("Submitted script rebuilding jobs");

		const styleJobs = styles.map(function (bundle) {
			return minify({
				compressor: cleanCSS,
				input: bundle.files.map(function (file) { return "src/css/" + file; }),
				output: "dist/" + bundle.name
			}).then(function () {
				console.log("Styles rebuilt:", bundle.name);
			}).catch(function (err) {
				console.log("[ERROR] Rebuilding styles failed", bundle.name, err);
			}).finally(function () {
				building--;
			});
		});

		console.log("Submitted style rebuilding jobs");

		const templateJob = fs.promises.readdir("src").then(function (files) {
			for (let i = 0; i < files.length; i++) {
				let file = path.join("src", files[i]);
				if (fs.statSync(file).isFile()) {
					let content = fs.readFileSync(file, { encoding: "utf8" });
					fs.writeFileSync(
						path.join("dist", files[i]),
						mustache.render(content, config));
				}
			}

			var indexTemplate = fs.readFileSync(path.join("src", "index.html"), { encoding: "utf8" });
			for (let r = 0; r < prerenderRoutes.length; r++) {
				let prerender = prerenderRoutes[r];
				if (prerender.route === "/") continue;
				let routeConfig = createPageConfig(prerender.route, config);
				let outputPath = path.join("dist", prerender.output);
				fs.mkdirSync(path.dirname(outputPath), { recursive: true });
				fs.writeFileSync(
					outputPath,
					mustache.render(indexTemplate, routeConfig));
			}
			writeDiscoveryAssets();
			console.log("Templates rebuilt and " + prerenderRoutes.length + " routes prerendered.");
		}).catch(function (err) {
			console.log("[ERROR] Reading directory", err);
		}).finally(function () {
			building--;
		});

		console.log("Submitted templates rebuilding job");

		await Promise.all(scriptJobs.concat(styleJobs, [templateJob]));
		building = 0;
	})();
}
