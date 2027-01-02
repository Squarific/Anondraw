"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const styleBundles = require("../src/client/style-bundles.js");

const root = path.resolve(__dirname, "..");
const clientRoot = path.join(root, "src", "client");
const cssRoot = path.join(clientRoot, "src", "css");
const distFontsRoot = path.join(clientRoot, "dist", "fonts");

test("stylesheet bundles keep editor-only CSS out of the public stylesheet", function () {
	const bundles = styleBundles.getStyleBundles(cssRoot);
	const byName = {};
	for (const bundle of bundles) byName[bundle.name] = bundle;

	assert.ok(byName["anondraw.min.css"], "main stylesheet missing");
	assert.ok(byName["anondraw-public.min.css"], "public stylesheet missing");
	assert.ok(byName["anondraw-editor.min.css"], "editor stylesheet missing");
	const main = byName["anondraw.min.css"].files;
	const publicStyles = byName["anondraw-public.min.css"].files;
	const editor = byName["anondraw-editor.min.css"].files;

	for (const file of ["animationmanager.css", "introjs.css", "mods.css", "paint.css", "quicksettings.css", "siteplugins.css", "spectrum.css"]) {
		assert.ok(editor.indexOf(file) !== -1, file + " should be in the editor stylesheet");
		assert.equal(main.indexOf(file), -1, file + " should not be in the main stylesheet");
		assert.equal(publicStyles.indexOf(file), -1, file + " should not be in the public stylesheet");
	}
	for (const file of ["components.css", "base.css", "drawtogether.css", "fonts.css", "gui.css", "home.css", "menus.css", "profile.css", "seo.css", "ui.css"]) {
		assert.ok(main.indexOf(file) !== -1, file + " should stay in the main stylesheet");
	}
	for (const file of ["components.css", "base.css", "font-awesome.min.css", "fonts.css", "home.css", "mainmenu.css", "seo.css", "share.css", "ui.css"]) {
		assert.ok(publicStyles.indexOf(file) !== -1, file + " should be in the public stylesheet");
	}
	for (const file of ["drawtogether.css", "feed.css", "feedback.css", "gui.css", "menus.css", "profile.css", "search.css"]) {
		assert.equal(publicStyles.indexOf(file), -1, file + " should not block the public page load");
	}

	const assigned = main.concat(editor).sort();
	const allStyles = styleBundles.listStyleFiles(cssRoot);
	assert.deepEqual(assigned, allStyles, "every stylesheet must belong to exactly one main/editor bundle");
	assert.equal(new Set(assigned).size, assigned.length, "no stylesheet should be bundled twice in main/editor");
});

test("build emits main and editor stylesheets and the template preloads editor CSS only for editor routes", function () {
	const build = fs.readFileSync(path.join(clientRoot, "build.js"), "utf8");
	assert.ok(build.includes('require("./style-bundles.js")'));
	assert.match(build, /getStyleBundles\(path\.join\(__dirname, "src", "css"\)\)/);
	assert.match(build, /input: bundle\.files\.map/);
	assert.match(build, /output: "dist\/" \+ bundle\.name/);

	const index = fs.readFileSync(path.join(clientRoot, "src", "index.html"), "utf8");
	assert.ok(index.includes('<link rel="stylesheet" href="anondraw.min.css?v={{ version }}">'));
	assert.ok(index.includes('<link rel="stylesheet" href="anondraw-public.min.css?v={{ version }}" data-anondraw-public-style>'));
	assert.ok(build.includes("usePublicStyles: isPublicStyleRoute(route)"));
	assert.match(build, /"\/guides\/how-to-animate-and-export-drawings"/);
	assert.ok(index.includes('{{#preloadEditor}}<link rel="stylesheet" href="anondraw-editor.min.css?v={{ version }}" data-anondraw-editor-style><link rel="preload" as="script" href="anondraw-editor.min.js?v={{ version }}" />{{/preloadEditor}}'));
	assert.doesNotMatch(index.split("{{#preloadEditor}}")[0], /anondraw-editor\.min\.css/);

	const nginx = fs.readFileSync(path.join(root, "docker", "nginx.default.conf"), "utf8");
	assert.match(nginx, /anondraw\(\?:-\[a-z0-9-\]\+\)\?\\\.min\\\.\(\?:js\|css\)/);
});

test("Noto Sans is self-hosted with local preload and no Google Fonts request", function () {
	const fontsCss = fs.readFileSync(path.join(cssRoot, "fonts.css"), "utf8");
	assert.match(fontsCss, /@font-face\s*\{/);
	assert.match(fontsCss, /font-family:\s*'Noto Sans'/);
	assert.match(fontsCss, /font-weight:\s*400 700/);
	assert.match(fontsCss, /font-display:\s*swap/);
	assert.match(fontsCss, /url\('\.\.\/fonts\/noto-sans-latin\.woff2'\)\s*format\('woff2'\)/);
	assert.match(fontsCss, /url\('\.\.\/fonts\/noto-sans-latin-ext\.woff2'\)\s*format\('woff2'\)/);
	assert.doesNotMatch(fontsCss, /fonts\.googleapis|fonts\.gstatic/);

	for (const fontFile of ["noto-sans-latin.woff2", "noto-sans-latin-ext.woff2"]) {
		const filePath = path.join(distFontsRoot, fontFile);
		assert.ok(fs.existsSync(filePath), "missing self-hosted font: " + fontFile);
		assert.ok(fs.statSync(filePath).size > 1000, "self-hosted font is unexpectedly small: " + fontFile);
		const header = fs.readFileSync(filePath).subarray(0, 4).toString("ascii");
		assert.equal(header, "wOF2", "font should be WOFF2: " + fontFile);
	}

	const index = fs.readFileSync(path.join(clientRoot, "src", "index.html"), "utf8");
	assert.ok(index.includes('<link rel="preload" as="font" type="font/woff2" href="fonts/noto-sans-latin.woff2" crossorigin>'));
	assert.doesNotMatch(index, /fonts\.googleapis\.com|fonts\.gstatic\.com|preconnect/);

	const acknowledgements = fs.readFileSync(path.join(root, "ACKNOWLEDGEMENTS.md"), "utf8");
	assert.match(acknowledgements, /Noto Sans \(self-hosted WOFF2/);
	assert.doesNotMatch(acknowledgements, /- Google Fonts \(/);

	const audit = fs.readFileSync(path.join(root, "docs", "third-party-embeds.md"), "utf8");
	assert.match(audit, /Google Fonts[\s\S]*\*\*Replaced:\*\* self-hosted Noto Sans/);

	const seo = fs.readFileSync(path.join(clientRoot, "src", "scripts", "SeoContent.js"), "utf8");
	assert.match(seo, /does not load Google Fonts or a third-party jQuery CDN: jQuery is self-hosted from this site and Noto Sans is self-hosted/);
});
