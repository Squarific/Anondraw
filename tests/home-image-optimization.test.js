"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const fakeDom = require("./helpers/fake-dom.js");
const SeoPages = require("../src/server/playerServer/scripts/SeoPages.js");

const root = path.resolve(__dirname, "..");
const clientRoot = path.join(root, "src", "client");
const scriptsRoot = path.join(clientRoot, "src", "scripts");
const imagesRoot = path.join(clientRoot, "dist", "images");

function loadClientScripts(relativePaths, extraGlobals) {
	const document = fakeDom.createDocument();
	const location = {
		pathname: "/",
		search: "",
		hash: "",
		href: "https://www.anondraw.com/",
		origin: "https://www.anondraw.com"
	};
	const window = {
		location: location,
		addEventListener: function () {},
		matchMedia: function () { return { matches: false }; }
	};
	const sandbox = Object.assign({
		console: console,
		document: document,
		window: window,
		location: location,
		localStorage: {
			getItem: function () { return null; },
			setItem: function () {},
			removeItem: function () {}
		},
		encodeURIComponent: encodeURIComponent,
		decodeURIComponent: decodeURIComponent,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout,
		setInterval: function () { return 1; },
		clearInterval: function () {},
		Date: Date,
		Math: Math,
		Object: Object,
		Array: Array,
		String: String,
		Number: Number,
		Boolean: Boolean,
		JSON: JSON,
		ga: function () {}
	}, extraGlobals || {});
	vm.createContext(sandbox);
	for (const relativePath of relativePaths) {
		const filePath = path.join(scriptsRoot, relativePath);
		vm.runInContext(fs.readFileSync(filePath, "utf8"), sandbox, { filename: filePath });
	}
	return { sandbox: sandbox, document: document };
}

test("home markup uses responsive AVIF and WebP hero and feature images with dimensions and LCP priority", function () {
	const loaded = loadClientScripts(["ResponsiveImages.js", "SeoContent.js", "Seo.js", "ShareLinks.js", "SeoMarkup.js"]);
	const html = loaded.sandbox.SeoMarkup.renderHomeContent();

	assert.equal((html.match(/<picture>/g) || []).length, 4);
	assert.match(html, /<source type="image\/avif" srcset="images\/header-480\.avif 480w, images\/header-720\.avif 720w, images\/header-960\.avif 960w, images\/header-1200\.avif 1200w, images\/header-1600\.avif 1600w, images\/header-2000\.avif 2000w" sizes="\(max-width: 750px\) calc\(100vw - 2rem\), \(max-width: 1230px\) calc\(100vw - 3rem\), 1120px">/);
	assert.match(html, /<source type="image\/webp" srcset="images\/header-480\.webp 480w,/);
	assert.match(html, /<img src="images\/header\.png" alt="A collage of colourful drawings created by the Anondraw community" width="3000" height="500" decoding="async" loading="eager" fetchpriority="high">/);
	assert.match(html, /<source type="image\/avif" srcset="images\/features\/collaborate-256\.avif 256w, images\/features\/collaborate-384\.avif 384w, images\/features\/collaborate-512\.avif 512w" sizes="\(max-width: 900px\) calc\(100vw - 3rem\), 330px">/);
	assert.match(html, /<img src="images\/features\/collaborate\.png" alt="The AnonDraw collaboration canvas with drawing tools and a shared artwork" width="512" height="512" decoding="async" loading="lazy">/);
	assert.doesNotMatch(html, /loading="lazy" fetchpriority="high"/);

	const referenced = Array.from(new Set(html.match(/images\/[A-Za-z0-9\/._-]+\.(?:png|avif|webp)/g) || []));
	assert.ok(referenced.length >= 12);
	for (const relativePath of referenced) {
		const filePath = path.join(imagesRoot, relativePath.replace(/^images\//, ""));
		assert.ok(fs.existsSync(filePath), "missing generated image: " + relativePath);
		assert.ok(fs.statSync(filePath).size > 0, "empty generated image: " + relativePath);
	}
});

test("home image preload matches the responsive hero candidate and is limited to the home route", function () {
	const loaded = loadClientScripts(["ResponsiveImages.js"]);
	const preload = loaded.sandbox.ResponsiveImages.renderHomePreload();
	assert.match(preload, /^<link rel="preload" as="image" type="image\/avif" href="images\/header-1200\.avif" imagesrcset="images\/header-480\.avif 480w, /);
	assert.match(preload, /imagesizes="\(max-width: 750px\) calc\(100vw - 2rem\), \(max-width: 1230px\) calc\(100vw - 3rem\), 1120px" fetchpriority="high">$/);

	const build = fs.readFileSync(path.join(clientRoot, "build.js"), "utf8");
	assert.ok(build.includes('"ResponsiveImages.js"'));
	assert.ok(build.includes('pageHeroPreload: route === "/" ? seoRuntime.ResponsiveImages.renderHomePreload() : ""'));

	const index = fs.readFileSync(path.join(clientRoot, "src", "index.html"), "utf8");
	assert.ok(index.includes("{{#pageHeroPreload}}<!--seo-home-preload-start-->{{{ pageHeroPreload }}}<!--seo-home-preload-end-->{{/pageHeroPreload}}"));

	const css = fs.readFileSync(path.join(clientRoot, "src", "css", "home.css"), "utf8");
	assert.match(css, /\.home-hero-gallery picture,\s*\.home-feature-card picture \{\s*display: contents;/);
	assert.match(css, /\.home-hero-gallery img \{[^}]*height: auto;[^}]*aspect-ratio: 6 \/ 1;/);

	const nginx = fs.readFileSync(path.join(root, "docker", "nginx.default.conf"), "utf8");
	assert.match(nginx, /location ~\* \\\.\(\?:avif\|png\|jpe\?g\|gif\|webp\|svg\|ico\|woff2\?\|ttf\|eot\|mp3\|wav\|ogg\)\$ \{/);
});

test("client-rendered home page uses the same responsive picture markup", function () {
	const loaded = loadClientScripts(["ResponsiveImages.js", "SeoContent.js", "Views/home.js"], {
		Anondraw: function Anondraw() {}
	});
	const anondraw = Object.create(loaded.sandbox.Anondraw.prototype);
	anondraw.createTopBar = function () { return loaded.document.createElement("div"); };
	const page = anondraw.createHome();
	const pictures = page.querySelectorAll("picture");
	assert.equal(pictures.length, 4);
	assert.equal(pictures[0].children.length, 3);
	assert.equal(pictures[0].children[0].tagName, "SOURCE");
	assert.equal(pictures[0].children[0].getAttribute("type"), "image/avif");
	assert.match(pictures[0].children[0].getAttribute("srcset"), /images\/header-2000\.avif 2000w$/);
	assert.equal(pictures[0].children[2].tagName, "IMG");
	assert.equal(pictures[0].children[2].getAttribute("src"), "images/header.png");
	assert.equal(pictures[0].children[2].getAttribute("width"), "3000");
	assert.equal(pictures[0].children[2].getAttribute("height"), "500");
	assert.equal(pictures[0].children[2].getAttribute("loading"), "eager");
	assert.equal(pictures[0].children[2].getAttribute("fetchpriority"), "high");
	assert.equal(pictures[1].children[2].getAttribute("src"), "images/features/collaborate.png");
	assert.equal(pictures[1].children[2].getAttribute("loading"), "lazy");
});

test("server-rendered profile and post templates omit the home hero preload", function () {
	const template = '<!DOCTYPE html><html><head><title>old</title>' +
		'<!--seo-home-preload-start--><link rel="preload" as="image" type="image/avif" href="images/header-1200.avif" imagesrcset="images/header-1200.avif 1200w"><!--seo-home-preload-end-->' +
		'</head><body><div id="fullscreen"><!--seo-prerender-start-->old<!--seo-prerender-end--></div></body></html>';
	const html = SeoPages.renderProfilePage(42, { last_username: "Alice", reputation: 1 }, template);
	assert.doesNotMatch(html, /seo-home-preload/);
	assert.doesNotMatch(html, /images\/header-1200\.avif/);
});
