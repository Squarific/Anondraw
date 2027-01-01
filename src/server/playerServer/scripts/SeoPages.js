"use strict";

var SITE_URL = "https://www.anondraw.com";
var SITE_NAME = "AnonDraw";
var DEFAULT_IMAGE = SITE_URL + "/images/promotional/og-card.png";
var DEFAULT_IMAGE_WIDTH = 1200;
var DEFAULT_IMAGE_HEIGHT = 630;
var MAX_DESCRIPTION_LENGTH = 160;
var PROFILE_CHUNK_SIZE = 5000;
var STATIC_PAGES = [
	"/",
	"/collab",
	"/gallery",
	"/feed",
	"/faq",
	"/contest",
	"/draw-online",
	"/draw-with-friends",
	"/drawing-game",
	"/guides",
	"/guides/how-to-draw-with-friends-online",
	"/guides/how-to-play-drawing-game-online",
	"/guides/online-whiteboard-for-teams",
	"/guides/drawing-games-for-virtual-team-building",
	"/guides/how-to-draw-on-a-tablet",
	"/about"
];

var FALLBACK_TEMPLATE = [
	"<!DOCTYPE html>",
	'<html lang="en">',
	"<head>",
	'<meta charset="utf-8">',
	'<meta name="viewport" content="width=device-width, initial-scale=1">',
	'<base href="/" />',
	'<meta name="description" content="">',
	'<meta name="robots" content="index, follow">',
	"<title>AnonDraw</title>",
	'<link rel="canonical" href="' + SITE_URL + '/" />',
	'<meta property="og:type" content="website" />',
	'<meta property="og:title" content="AnonDraw">',
	'<meta property="og:description" content="">',
	'<meta property="og:url" content="' + SITE_URL + '/" />',
	'<meta property="og:image" content="' + DEFAULT_IMAGE + '">',
	'<meta property="og:image:width" content="' + DEFAULT_IMAGE_WIDTH + '">',
	'<meta property="og:image:height" content="' + DEFAULT_IMAGE_HEIGHT + '">',
	'<meta property="og:image:alt" content="AnonDraw - free multiplayer drawing canvas">',
	'<meta name="twitter:card" content="summary_large_image">',
	'<meta name="twitter:title" content="AnonDraw">',
	'<meta name="twitter:description" content="">',
	'<meta name="twitter:image" content="' + DEFAULT_IMAGE + '">',
	'<meta name="twitter:image:alt" content="AnonDraw logo">',
	'<link rel="icon" type="image/x-icon" href="favicon.ico">',
	'<link rel="stylesheet" href="anondraw.min.css">',
	"</head>",
	"<body>",
	'<div id="fullscreen"><!--seo-prerender-start--><!--seo-prerender-end--></div>',
	'<script src="anondraw.min.js"></script>',
	"</body>",
	"</html>"
].join("\n");

function escapeHtml(value) {
	return String(value === undefined || value === null ? "" : value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function escapeXml(value) {
	return escapeHtml(value).replace(/&#39;/g, "&apos;");
}

function normalizeDescription(text) {
	text = String(text || "").replace(/\s+/g, " ").trim();
	if (text.length <= MAX_DESCRIPTION_LENGTH) return text;
	text = text.slice(0, MAX_DESCRIPTION_LENGTH - 3).replace(/\s+\S*$/, "");
	return text.replace(/[,.;:!?-]+$/, "") + "...";
}

function getProfileName(profile, id) {
	var name = profile && profile.last_username ? String(profile.last_username).trim() : "";
	return name || ("User " + id);
}

function getProfileBio(profile) {
	if (!profile || !profile.bio) return "";
	return String(profile.bio).replace(/\r\n/g, "\n").trim();
}

function getProfileImageUrl(profile) {
	if (profile && typeof profile.profileImage === "string" && /^[a-z0-9]{48}$/.test(profile.profileImage)) {
		return SITE_URL + "/userimages/" + profile.profileImage + ".png";
	}
	return DEFAULT_IMAGE;
}

function parseDate(value) {
	if (!value) return null;
	var date = new Date(value);
	if (isNaN(date.getTime())) return null;
	return date;
}

function formatLastmod(value) {
	var date = parseDate(value);
	return date ? date.toISOString() : null;
}

function replaceTag(html, pattern, replacement) {
	if (pattern.test(html)) {
		return html.replace(pattern, function () { return replacement; });
	}
	return html;
}

function replaceMeta(html, attribute, key, content) {
	var escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	var pattern = new RegExp('(<meta\\s+' + attribute + '="' + escapedKey + '"\\s+content=")[^"]*("[^>]*>)', "i");
	var tag = '<meta ' + attribute + '="' + escapeHtml(key) + '" content="' + escapeHtml(content) + '">';
	if (pattern.test(html)) {
		return html.replace(pattern, function (match, start, end) {
			return start + escapeHtml(content) + end;
		});
	}
	return html.replace("</head>", tag + "\n</head>");
}

function replaceCanonical(html, canonical) {
	if (canonical) {
		var link = '<link rel="canonical" href="' + escapeHtml(canonical) + '" />';
		if (/<link\s+rel="canonical"[^>]*>/i.test(html)) {
			return html.replace(/<link\s+rel="canonical"[^>]*>/i, link);
		}
		return html.replace("</head>", link + "\n</head>");
	}
	return html.replace(/<link\s+rel="canonical"[^>]*>\s*/i, "");
}

function renderFallbackContent(title, description, bodyHtml) {
	return [
		'<div class="seo-page profile-seo-page">',
		'<header class="seo-page-topbar">',
		'<a class="logo" href="/" data-navigo>Anondraw</a>',
		'<nav class="seo-page-nav" aria-label="Site links">',
		'<a href="/collab" data-navigo>Draw now</a>',
		'<a href="/draw-online" data-navigo>Draw online</a>',
		'<a href="/gallery" data-navigo>Gallery</a>',
		'<a href="/faq" data-navigo>FAQ</a>',
		'<a class="button signup" href="/register" data-navigo>Sign up</a>',
		"</nav>",
		"</header>",
		'<main class="seo-main">',
		'<section class="seo-hero seo-hero-compact">',
		'<span class="seo-eyebrow">AnonDraw artist profile</span>',
		"<h1>" + escapeHtml(title) + "</h1>",
		'<p class="seo-lead">' + escapeHtml(description) + "</p>",
		bodyHtml || "",
		"</section>",
		'<section class="seo-content-section">',
		'<h2>Draw with ' + escapeHtml(title) + " on AnonDraw</h2>",
		"<p>AnonDraw is a free multiplayer drawing site with an infinite canvas. Open the public canvas, create a private room to draw with friends, or play the online drawing game.</p>",
		'<ul>',
		'<li><a href="/collab" data-navigo>Open the shared drawing canvas</a></li>',
		'<li><a href="/draw-online" data-navigo>Draw online free in your browser</a></li>',
		'<li><a href="/draw-with-friends" data-navigo>Draw with friends in a private room</a></li>',
		'<li><a href="/drawing-game" data-navigo>Play the online drawing game</a></li>',
		"</ul>",
		"</section>",
		"</main>",
		"</div>"
	].join("");
}

function renderShareRow(url, text) {
	var encodedUrl = encodeURIComponent(url);
	var encodedText = encodeURIComponent(text);
	return [
		'<div class="share-row share-row-static">',
		'<span class="share-label">Share:</span>',
		'<div class="share-links">',
		'<a class="share-link share-link-x" href="https://twitter.com/intent/tweet?text=' + encodedText + '&amp;url=' + encodedUrl + '" target="_blank" rel="noopener noreferrer" aria-label="Share on X">X</a>',
		'<a class="share-link share-link-reddit" href="https://www.reddit.com/submit?title=' + encodedText + '&amp;url=' + encodedUrl + '" target="_blank" rel="noopener noreferrer" aria-label="Share on Reddit">Reddit</a>',
		'<a class="share-link share-link-facebook" href="https://www.facebook.com/sharer/sharer.php?u=' + encodedUrl + '" target="_blank" rel="noopener noreferrer" aria-label="Share on Facebook">Facebook</a>',
		'<a class="share-link share-link-whatsapp" href="https://wa.me/?text=' + encodeURIComponent(text + " " + url) + '" target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp">WhatsApp</a>',
		"</div>",
		"</div>"
	].join("");
}

function buildProfileSocialCardUrl(name, bio, profile) {
	var subtitle = bio ? bio.replace(/\s+/g, " ").trim() : "Draws and shares art on AnonDraw";
	if (subtitle.length > 120) subtitle = subtitle.slice(0, 117).replace(/\s+\S*$/, "") + "...";
	var params = [
		"title=" + encodeURIComponent(name),
		"subtitle=" + encodeURIComponent(subtitle)
	];
	if (profile && typeof profile.profileImage === "string" && /^[a-z0-9]{48}$/.test(profile.profileImage)) {
		params.push("avatar=" + profile.profileImage);
	}
	return SITE_URL + "/social-card?" + params.join("&");
}

function renderProfileFallback(id, profile) {
	var name = getProfileName(profile, id);
	var bio = getProfileBio(profile);
	var imageUrl = getProfileImageUrl(profile);
	var avatar = "";
	if (profile && profile.profileImage && imageUrl !== DEFAULT_IMAGE) {
		avatar = '<img class="seo-profile-avatar" src="/userimages/' + escapeHtml(profile.profileImage) + '.png" alt="' + escapeHtml(name) + ' profile picture" width="96" height="96">';
	}
	var bioHtml = "";
	if (bio) {
		bioHtml = '<div class="seo-profile-bio">';
		var bioLines = bio.split("\n");
		for (var b = 0; b < bioLines.length; b++) {
			if (!bioLines[b].trim()) continue;
			bioHtml += "<p>" + escapeHtml(bioLines[b]) + "</p>";
		}
		bioHtml += "</div>";
	}
	var description = bio
		? normalizeDescription(name + " on AnonDraw: " + bio.replace(/\s+/g, " "))
		: "View drawings, activity and friends of " + name + " on AnonDraw, the free multiplayer drawing canvas.";
	var actions = [
		'<div class="seo-actions">',
		'<a class="button trybutton home-button" href="/collab" data-navigo>Draw on the canvas</a>',
		'<a class="button home-button home-button-secondary" href="/gallery" data-navigo>Browse gallery</a>',
		"</div>",
		renderShareRow(SITE_URL + "/profile/" + id, "Check out " + name + "'s drawings on AnonDraw")
	].join("");
	var content = [
		'<div class="seo-page profile-seo-page">',
		'<header class="seo-page-topbar">',
		'<a class="logo" href="/" data-navigo>Anondraw</a>',
		'<nav class="seo-page-nav" aria-label="Site links">',
		'<a href="/collab" data-navigo>Draw now</a>',
		'<a href="/draw-online" data-navigo>Draw online</a>',
		'<a href="/gallery" data-navigo>Gallery</a>',
		'<a href="/faq" data-navigo>FAQ</a>',
		'<a class="button signup" href="/register" data-navigo>Sign up</a>',
		"</nav>",
		"</header>",
		'<main class="seo-main">',
		'<section class="seo-hero seo-hero-compact seo-profile-hero">',
		avatar,
		'<span class="seo-eyebrow">AnonDraw artist profile</span>',
		"<h1>" + escapeHtml(name) + "</h1>",
		'<p class="seo-lead">' + escapeHtml(description) + "</p>",
		bioHtml,
		actions,
		"</section>",
		'<section class="seo-content-section">',
		"<h2>About " + escapeHtml(name) + "</h2>",
		"<p>" + escapeHtml(name) + " draws and shares artwork on AnonDraw, the free multiplayer drawing canvas. Create an account to follow artists, share drawings and build your own portfolio.</p>",
		'<ul>',
		'<li><a href="/draw-online" data-navigo>Draw online free in your browser</a></li>',
		'<li><a href="/draw-with-friends" data-navigo>Draw with friends in a private room</a></li>',
		'<li><a href="/drawing-game" data-navigo>Play the online drawing game</a></li>',
		'<li><a href="/gallery" data-navigo>Browse the public drawing gallery</a></li>',
		"</ul>",
		"</section>",
		"</main>",
		"</div>"
	].join("");
	return { html: content, title: name + " - Artist Profile | " + SITE_NAME, description: description, imageUrl: imageUrl, alt: name + " profile picture" };
}

function replacePrerender(html, contentHtml) {
	var pattern = /<!--seo-prerender-start-->[\s\S]*?<!--seo-prerender-end-->/;
	if (pattern.test(html)) {
		return html.replace(pattern, function () {
			return "<!--seo-prerender-start-->" + contentHtml + "<!--seo-prerender-end-->";
		});
	}
	return html.replace(/<div id="fullscreen">\s*<\/div>/, '<div id="fullscreen"><!--seo-prerender-start-->' + contentHtml + "<!--seo-prerender-end--></div>");
}

function applyCommonMeta(html, options) {
	html = replaceTag(html, /<title>[\s\S]*?<\/title>/i, "<title>" + escapeHtml(options.title) + "</title>");
	html = replaceMeta(html, "name", "description", options.description);
	html = replaceMeta(html, "name", "robots", options.robots);
	html = replaceMeta(html, "property", "og:title", options.title);
	html = replaceMeta(html, "property", "og:description", options.description);
	html = replaceMeta(html, "property", "og:type", options.type || "website");
	html = replaceMeta(html, "property", "og:url", options.url);
	html = replaceMeta(html, "property", "og:image", options.imageUrl || DEFAULT_IMAGE);
	html = replaceMeta(html, "property", "og:image:alt", options.imageAlt || SITE_NAME + " logo - free multiplayer drawing canvas");
	html = replaceMeta(html, "name", "twitter:title", options.title);
	html = replaceMeta(html, "name", "twitter:description", options.description);
	html = replaceMeta(html, "name", "twitter:image", options.imageUrl || DEFAULT_IMAGE);
	html = replaceMeta(html, "name", "twitter:image:alt", options.imageAlt || SITE_NAME + " - free multiplayer drawing canvas");
	html = replaceMeta(html, "name", "twitter:card", options.twitterCard || "summary_large_image");
	html = replaceCanonical(html, options.canonical);
	if (options.imageWidth) html = replaceMeta(html, "property", "og:image:width", String(options.imageWidth));
	if (options.imageHeight) html = replaceMeta(html, "property", "og:image:height", String(options.imageHeight));
	if (options.extraHead) {
		html = html.replace("</head>", options.extraHead + "\n</head>");
	}
	html = replacePrerender(html, options.contentHtml || "");
	return html;
}

function renderProfilePage(id, profile, template) {
	var base = template || FALLBACK_TEMPLATE;
	var fallback = renderProfileFallback(id, profile);
	var canonical = SITE_URL + "/profile/" + id;
	var name = getProfileName(profile, id);
	var bio = getProfileBio(profile);
	var imageUrl = buildProfileSocialCardUrl(name, bio, profile);
	var person = {
		"@type": "Person",
		"name": name,
		"url": canonical,
		"image": imageUrl
	};
	if (bio) person.description = bio;
	var jsonLd = {
		"@context": "https://schema.org",
		"@type": "ProfilePage",
		"mainEntity": person
	};
	var extraHead = '<script type="application/ld+json">' +
		JSON.stringify(jsonLd).replace(/</g, "\\u003c") +
		"</script>";
	return applyCommonMeta(base, {
		title: fallback.title,
		description: fallback.description,
		robots: "index, follow",
		type: "profile",
		url: canonical,
		canonical: canonical,
		imageUrl: imageUrl,
		imageAlt: name + " - AnonDraw artist profile",
		imageWidth: DEFAULT_IMAGE_WIDTH,
		imageHeight: DEFAULT_IMAGE_HEIGHT,
		twitterCard: "summary_large_image",
		extraHead: extraHead,
		contentHtml: fallback.html
	});
}

function renderProfileNotFound(id, template) {
	var base = template || FALLBACK_TEMPLATE;
	var title = "Profile Not Found | " + SITE_NAME;
	var description = "This AnonDraw profile could not be found. Browse the public gallery or open the drawing canvas to meet artists.";
	var content = renderFallbackContent("Profile not found", description, [
		'<div class="seo-actions">',
		'<a class="button trybutton home-button" href="/collab" data-navigo>Open the drawing canvas</a>',
		'<a class="button home-button home-button-secondary" href="/gallery" data-navigo>Browse gallery</a>',
		"</div>"
	].join(""));
	return applyCommonMeta(base, {
		title: title,
		description: description,
		robots: "noindex, follow",
		type: "website",
		url: SITE_URL + "/",
		canonical: null,
		imageUrl: DEFAULT_IMAGE,
		imageAlt: SITE_NAME + " - free multiplayer drawing canvas",
		imageWidth: DEFAULT_IMAGE_WIDTH,
		imageHeight: DEFAULT_IMAGE_HEIGHT,
		twitterCard: "summary_large_image",
		extraHead: "",
		contentHtml: content
	});
}

function renderPagesSitemap(lastmod) {
	var mod = formatLastmod(lastmod);
	var xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
	for (var k = 0; k < STATIC_PAGES.length; k++) {
		xml.push("<url><loc>" + escapeXml(SITE_URL + STATIC_PAGES[k]) + "</loc>" +
			(mod ? "<lastmod>" + escapeXml(mod) + "</lastmod>" : "") + "</url>");
	}
	xml.push("</urlset>");
	return xml.join("\n");
}

function renderProfilesSitemap(profiles) {
	var xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
	profiles = profiles || [];
	for (var k = 0; k < profiles.length; k++) {
		var profile = profiles[k];
		if (!profile || !profile.id) continue;
		var loc = SITE_URL + "/profile/" + encodeURIComponent(String(profile.id));
		var mod = formatLastmod(profile.last_online);
		xml.push("<url><loc>" + escapeXml(loc) + "</loc>" +
			(mod ? "<lastmod>" + escapeXml(mod) + "</lastmod>" : "") + "</url>");
	}
	xml.push("</urlset>");
	return xml.join("\n");
}

function renderSitemapIndex(profileCount, chunkSize, lastmod) {
	var chunk = parseInt(chunkSize, 10);
	if (!isFinite(chunk) || chunk < 1) chunk = PROFILE_CHUNK_SIZE;
	var count = parseInt(profileCount, 10);
	if (!isFinite(count) || count < 0) count = 0;
	var chunks = Math.ceil(count / chunk);
	var mod = formatLastmod(lastmod);
	var xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
	function addSitemap(loc) {
		xml.push("<sitemap><loc>" + escapeXml(loc) + "</loc>" +
			(mod ? "<lastmod>" + escapeXml(mod) + "</lastmod>" : "") + "</sitemap>");
	}
	addSitemap(SITE_URL + "/sitemap-pages.xml");
	for (var k = 1; k <= chunks; k++) {
		addSitemap(SITE_URL + "/sitemap-profiles-" + k + ".xml");
	}
	xml.push("</sitemapindex>");
	return xml.join("\n");
}

module.exports = {
	SITE_URL: SITE_URL,
	SITE_NAME: SITE_NAME,
	DEFAULT_IMAGE: DEFAULT_IMAGE,
	PROFILE_CHUNK_SIZE: PROFILE_CHUNK_SIZE,
	STATIC_PAGES: STATIC_PAGES,
	FALLBACK_TEMPLATE: FALLBACK_TEMPLATE,
	escapeHtml: escapeHtml,
	escapeXml: escapeXml,
	normalizeDescription: normalizeDescription,
	buildProfileSocialCardUrl: buildProfileSocialCardUrl,
	renderProfilePage: renderProfilePage,
	renderProfileNotFound: renderProfileNotFound,
	renderPagesSitemap: renderPagesSitemap,
	renderProfilesSitemap: renderProfilesSitemap,
	renderSitemapIndex: renderSitemapIndex
};
