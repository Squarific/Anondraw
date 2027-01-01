"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const clientRoot = path.join(root, "src", "client");

test("jQuery is self-hosted from the repository instead of a third-party CDN", function () {
	const vendorPath = path.join(clientRoot, "vendor", "jquery-3.7.1.min.js");
	assert.ok(fs.existsSync(vendorPath), "vendored jQuery asset is missing");
	const jquery = fs.readFileSync(vendorPath, "utf8");
	assert.match(jquery, /^\/\*! jQuery v3\.7\.1/);
	assert.ok(jquery.length > 50000);

	const index = fs.readFileSync(path.join(clientRoot, "src", "index.html"), "utf8");
	assert.ok(index.includes('src="jquery-3.7.1.min.js?v={{ version }}"'));
	assert.ok(index.includes('src="anondraw.min.js?v={{ version }}"'));
	assert.ok(index.indexOf("jquery-3.7.1.min.js") < index.indexOf("anondraw.min.js"));
	assert.doesNotMatch(index, /ajax\.googleapis\.com\/ajax\/libs\/jquery/);
	assert.doesNotMatch(index, /code\.jquery\.com/);

	const drawTogether = fs.readFileSync(path.join(clientRoot, "src", "scripts", "DrawTogether.js"), "utf8");
	assert.doesNotMatch(drawTogether, /code\.jquery\.com|ajax\.googleapis\.com\/ajax\/libs\/jquery/);

	const buildSource = fs.readFileSync(path.join(clientRoot, "build.js"), "utf8");
	assert.match(buildSource, /function copyVendorAssets/);
	assert.match(buildSource, /vendor", "jquery-3\.7\.1\.min\.js"/);
	assert.match(buildSource, /dist", "jquery-3\.7\.1\.min\.js"/);
	assert.match(buildSource, /copyVendorAssets\(\);/);
});

test("third-party embed audit and documentation reflect completed jQuery, feedback and ads changes", function () {
	const acknowledgements = fs.readFileSync(path.join(root, "ACKNOWLEDGEMENTS.md"), "utf8");
	assert.match(acknowledgements, /jQuery 3\.7\.1 \(self-hosted client asset/);
	assert.match(acknowledgements, /docs\/third-party-embeds\.md/);
	assert.match(acknowledgements, /GitHub Issues API/);
	assert.match(acknowledgements, /no longer loads the Idea Informer/);
	assert.match(acknowledgements, /Google Ads conversion/);

	const audit = fs.readFileSync(path.join(root, "docs", "third-party-embeds.md"), "utf8");
	for (const item of ["jQuery 3.7.1", "Google Fonts", "Native public feedback", "GitHub Issues API", "Google Ads conversion tracking", "Discord widget", "Discord OAuth", "PayPal", "First-party analytics"]) {
		assert.ok(audit.includes(item), "audit missing " + item);
	}
	assert.match(audit, /Replaced/);
	assert.match(audit, /Removed/);
	assert.match(audit, /No new third-party service/);

	const privacy = fs.readFileSync(path.join(clientRoot, "src", "scripts", "SeoContent.js"), "utf8");
	assert.match(privacy, /jQuery is self-hosted from this site/);
	assert.doesNotMatch(privacy, /Google's jQuery CDN/);
	assert.doesNotMatch(privacy, /Idea Informer/i);
	assert.doesNotMatch(privacy, /Google Ads/i);
	assert.match(privacy, /native AnonDraw feature/i);

	const index = fs.readFileSync(path.join(clientRoot, "src", "index.html"), "utf8");
	assert.doesNotMatch(index, /idea\.informer\.com|reformal_wdg|MyOtziv/i);
	assert.doesNotMatch(index, /googleadservices\.com|google_conversion|google_trackConversion|goog_report_/i);
	assert.doesNotMatch(index, /googleads\.g\.doubleclick\.net|googletagservices/i);

	const drawTogether = fs.readFileSync(path.join(clientRoot, "src", "scripts", "DrawTogether.js"), "utf8");
	const accountForms = fs.readFileSync(path.join(clientRoot, "src", "scripts", "Views", "accountForms.js"), "utf8");
	for (const source of [drawTogether, accountForms]) {
		assert.doesNotMatch(source, /goog_report_|google_trackConversion|google_conversion_/);
	}
	assert.match(drawTogether, /ga\("send", "event", "conversion", "buypremium"\)/);
	assert.match(drawTogether, /ga\("send", "event", "conversion", "register"\)/);

	const config = JSON.parse(fs.readFileSync(path.join(root, "src", "common", "configs", "config.json"), "utf8"));
	assert.equal(config.feedback.github.repo, "Squarific/Anondraw");
	assert.equal(config.feedback.github.token, "");

	const nginx = fs.readFileSync(path.join(root, "docker", "nginx.default.conf"), "utf8");
	assert.match(nginx, /jquery-3\\\.7\\\.1\\\.min\\\.js/);
});
