"use strict";

var SITE_URL = "https://www.anondraw.com";
var SITE_NAME = "AnonDraw";
var DEFAULT_IMAGE = SITE_URL + "/images/promotional/og-card.png";
var DEFAULT_IMAGE_WIDTH = 1200;
var DEFAULT_IMAGE_HEIGHT = 630;
var MAX_DESCRIPTION_LENGTH = 160;
var PROFILE_CHUNK_SIZE = 5000;
var POST_CHUNK_SIZE = 5000;
var CONTEST_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// Contest entry images are stored on the player server and served from its
// public /userimage endpoint (the same origin the game client uses).
var CONTEST_IMAGE_BASE = "https://direct.anondraw.com:4552";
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
	"/guides/how-to-create-a-private-drawing-room",
	"/guides/how-to-animate-and-export-drawings",
	"/about",
	"/feedback",
	"/privacy",
	"/terms",
	"/rules"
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
	'<link rel="describedby" type="text/markdown" href="/llms.txt" />',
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

function removeMeta(html, attribute, key) {
	var escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	var pattern = new RegExp('<meta\\s+' + attribute + '="' + escapedKey + '"[^>]*>\\s*', "i");
	return html.replace(pattern, "");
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
		'<a class="share-link share-link-discord" href="https://discord.com/channels/@me" target="_blank" rel="noopener noreferrer" aria-label="Share on Discord">Discord</a>',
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

function useFullClientStyles(html) {
	return String(html || "").replace(/<link\b[^>]*\bhref="[^"]*anondraw-public\.min\.css[^"]*"[^>]*>/i, function (tag) {
		return tag.replace(/anondraw-public\.min\.css/g, "anondraw.min.css").replace(/\sdata-anondraw-public-style(?:="[^"]*")?/g, "");
	});
}

function applyCommonMeta(html, options) {
	html = useFullClientStyles(html);
	html = html.replace(/\s*<!--seo-home-preload-start-->[\s\S]*?<!--seo-home-preload-end-->/g, "");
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
	if (!/rel="describedby"/i.test(html)) {
		html = html.replace("</head>", '<link rel="describedby" type="text/markdown" href="/llms.txt" />\n</head>');
	}
	if (options.removeImageDimensions) {
		html = removeMeta(html, "property", "og:image:width");
		html = removeMeta(html, "property", "og:image:height");
	} else {
		if (options.imageWidth) html = replaceMeta(html, "property", "og:image:width", String(options.imageWidth));
		if (options.imageHeight) html = replaceMeta(html, "property", "og:image:height", String(options.imageHeight));
	}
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

function getPostName(post) {
	var name = post && post.last_username ? String(post.last_username).trim() : "";
	return name || ("User " + (post && post.userid ? post.userid : ""));
}

function getPostCaption(post) {
	if (!post || !post.story) return "";
	return String(post.story).replace(/\r\n/g, "\n").trim();
}

function getPostImageUrl(post) {
	if (post && typeof post.image === "string" && /^[a-z0-9]{48}$/.test(post.image)) {
		return SITE_URL + "/userimages/" + post.image + ".png";
	}
	return "";
}

function truncateText(text, maxLength) {
	text = String(text || "").replace(/\s+/g, " ").trim();
	if (text.length <= maxLength) return text;
	text = text.slice(0, maxLength - 3).replace(/\s+\S*$/, "");
	return text.replace(/[,.;:!?-]+$/, "") + "...";
}

function isPostIndexable(post) {
	return !!(post && post.search_indexable !== false && !post.nsfw);
}

function buildPostMetadata(post) {
	var name = getPostName(post);
	var caption = getPostCaption(post).replace(/\s+/g, " ");
	var prefix = post && post.image ? "Drawing by " : "Post by ";
	var baseTitle = caption
		? prefix + name + ": " + caption
		: prefix + name;
	var title = truncateText(baseTitle, 58) + " | " + SITE_NAME;
	var description;
	if (caption) {
		description = "View " + (post && post.image ? "this drawing" : "this post") + " by " + name + " on AnonDraw: " + caption;
	} else {
		description = "View " + (post && post.image ? "artwork" : "posts") + " shared by " + name + " on AnonDraw, the free multiplayer drawing canvas.";
	}
	return {
		name: name,
		title: title,
		description: normalizeDescription(description),
		canonical: SITE_URL + "/post/" + post.id
	};
}

function renderPostFallback(id, post) {
	var meta = buildPostMetadata(post);
	var caption = getPostCaption(post);
	var imageUrl = getPostImageUrl(post);
	var imageHtml = "";
	var imageAlt = caption ? caption.replace(/\s+/g, " ").slice(0, 160) : "Drawing by " + meta.name;
	if (imageUrl) {
		imageHtml = '<figure class="seo-post-image"><img src="' + escapeHtml(imageUrl) + '" alt="' + escapeHtml(imageAlt) + '"></figure>';
	}
	var captionHtml = "";
	if (caption) {
		captionHtml = '<div class="seo-post-caption">';
		var lines = caption.split("\n");
		for (var k = 0; k < lines.length; k++) {
			if (!lines[k].trim()) continue;
			captionHtml += "<p>" + escapeHtml(lines[k]) + "</p>";
		}
		captionHtml += "</div>";
	}
	var created = parseDate(post.created);
	var dateHtml = created ? ' on <time datetime="' + escapeHtml(created.toISOString()) + '">' + escapeHtml(created.toISOString().slice(0, 10)) + "</time>" : "";
	var counts = [];
	if (typeof post.likeCount !== "undefined") counts.push(Number(post.likeCount) + " likes");
	if (typeof post.commentCount !== "undefined") counts.push(Number(post.commentCount) + " comments");
	var countsHtml = counts.length ? '<p class="seo-post-counts">' + escapeHtml(counts.join(" · ")) + "</p>" : "";
	var heading = (imageUrl ? "Drawing by " : "Post by ") + meta.name;
	var actions = [
		'<div class="seo-actions">',
		'<a class="button trybutton home-button" href="/collab" data-navigo>Draw on the canvas</a>',
		'<a class="button home-button home-button-secondary" href="/gallery" data-navigo>Browse gallery</a>',
		"</div>",
		renderShareRow(meta.canonical, caption ? truncateText(caption, 120) : "Artwork by " + meta.name + " on AnonDraw")
	].join("");
	var content = [
		'<div class="seo-page post-seo-page">',
		'<header class="seo-page-topbar">',
		'<a class="logo" href="/" data-navigo>Anondraw</a>',
		'<nav class="seo-page-nav" aria-label="Site links">',
		'<a href="/collab" data-navigo>Draw now</a>',
		'<a href="/draw-online" data-navigo>Draw online</a>',
		'<a href="/gallery" data-navigo>Gallery</a>',
		'<a href="/guides" data-navigo>Guides</a>',
		'<a href="/faq" data-navigo>FAQ</a>',
		'<a class="button signup" href="/register" data-navigo>Sign up</a>',
		"</nav>",
		"</header>",
		'<main class="seo-main">',
		'<article class="seo-post-article">',
		'<header class="seo-post-header">',
		'<span class="seo-eyebrow">AnonDraw artwork</span>',
		"<h1>" + escapeHtml(heading) + "</h1>",
		'<p class="seo-post-meta">Shared by <a href="/profile/' + encodeURIComponent(String(post.userid)) + '" data-navigo>' + escapeHtml(meta.name) + "</a>" + dateHtml + "</p>",
		'<p class="seo-lead seo-post-description">' + escapeHtml(meta.description) + "</p>",
		countsHtml,
		"</header>",
		imageHtml,
		captionHtml,
		actions,
		"</article>",
		'<section class="seo-content-section">',
		"<h2>More from AnonDraw</h2>",
		"<p>Discover more drawings shared by the AnonDraw community or open the free multiplayer canvas to create your own artwork.</p>",
		'<ul>',
		'<li><a href="/gallery" data-navigo>Browse the public drawing gallery</a></li>',
		'<li><a href="/profile/' + encodeURIComponent(String(post.userid)) + '" data-navigo>Visit ' + escapeHtml(meta.name) + "'s profile</a></li>",
		'<li><a href="/draw-online" data-navigo>Draw online free in your browser</a></li>',
		'<li><a href="/draw-with-friends" data-navigo>Draw with friends in a private room</a></li>',
		"</ul>",
		"</section>",
		"</main>",
		"</div>"
	].join("");
	return {
		html: content,
		title: meta.title,
		description: meta.description,
		canonical: meta.canonical,
		imageUrl: imageUrl,
		imageAlt: imageAlt,
		name: meta.name,
		caption: caption
	};
}

function renderPostPage(id, post, template) {
	var base = template || FALLBACK_TEMPLATE;
	var fallback = renderPostFallback(id, post);
	var canonical = fallback.canonical;
	var indexable = isPostIndexable(post);
	var hasCustomImage = !!fallback.imageUrl && indexable;
	var shareImage = hasCustomImage ? fallback.imageUrl : DEFAULT_IMAGE;
	var created = parseDate(post.created);
	var contentType = fallback.imageUrl ? "VisualArtwork" : "SocialMediaPosting";
	var schema = {
		"@context": "https://schema.org",
		"@type": contentType,
		"url": canonical,
		"name": fallback.title,
		"headline": fallback.title,
		"description": fallback.description,
		"creator": {
			"@type": "Person",
			"name": fallback.name,
			"url": SITE_URL + "/profile/" + encodeURIComponent(String(post.userid))
		},
		"author": {
			"@type": "Person",
			"name": fallback.name,
			"url": SITE_URL + "/profile/" + encodeURIComponent(String(post.userid))
		}
	};
	if (created) schema.datePublished = created.toISOString();
	if (fallback.caption) schema.articleBody = fallback.caption;
	if (hasCustomImage) {
		schema.image = {
			"@type": "ImageObject",
			"url": fallback.imageUrl,
			"contentUrl": fallback.imageUrl
		};
		schema.artform = "Digital drawing";
		schema.artMedium = "Digital";
	}
	var extraHead = '<script type="application/ld+json">' +
		JSON.stringify(schema).replace(/</g, "\\u003c") +
		"</script>";
	return applyCommonMeta(base, {
		title: fallback.title,
		description: fallback.description,
		robots: indexable ? "index, follow" : "noindex, nofollow",
		type: "article",
		url: canonical,
		canonical: canonical,
		imageUrl: shareImage,
		imageAlt: hasCustomImage ? fallback.imageAlt : SITE_NAME + " - free multiplayer drawing canvas",
		removeImageDimensions: hasCustomImage,
		imageWidth: DEFAULT_IMAGE_WIDTH,
		imageHeight: DEFAULT_IMAGE_HEIGHT,
		twitterCard: "summary_large_image",
		extraHead: extraHead,
		contentHtml: fallback.html
	});
}

function renderPostNotFound(id, template) {
	var base = template || FALLBACK_TEMPLATE;
	var title = "Post Not Found | " + SITE_NAME;
	var description = "This AnonDraw post could not be found or has been removed. Browse the public gallery to discover more community artwork.";
	var content = [
		'<div class="seo-page post-seo-page">',
		'<header class="seo-page-topbar">',
		'<a class="logo" href="/" data-navigo>Anondraw</a>',
		'<nav class="seo-page-nav" aria-label="Site links">',
		'<a href="/collab" data-navigo>Draw now</a>',
		'<a href="/gallery" data-navigo>Gallery</a>',
		'<a href="/faq" data-navigo>FAQ</a>',
		"</nav>",
		"</header>",
		'<main class="seo-main">',
		'<section class="seo-hero seo-hero-compact">',
		'<span class="seo-eyebrow">AnonDraw</span>',
		"<h1>Post not found</h1>",
		'<p class="seo-lead">' + escapeHtml(description) + "</p>",
		'<div class="seo-actions">',
		'<a class="button trybutton home-button" href="/gallery" data-navigo>Browse the gallery</a>',
		'<a class="button home-button home-button-secondary" href="/collab" data-navigo>Open the canvas</a>',
		"</div>",
		"</section>",
		"</main>",
		"</div>"
	].join("");
	return applyCommonMeta(base, {
		title: title,
		description: description,
		robots: "noindex, follow",
		type: "website",
		url: SITE_URL + "/gallery",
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

function getContestMonthName(month) {
	var index = parseInt(month, 10) - 1;
	return CONTEST_MONTHS[index] || String(month);
}

function getContestImageUrl(entry) {
	if (entry && typeof entry.image === "string" && /^[a-z0-9]{48}$/.test(entry.image)) {
		return CONTEST_IMAGE_BASE + "/userimage?id=" + encodeURIComponent(entry.image);
	}
	return "";
}

function getContestEntryNames(entry) {
	var members = (entry && entry.members) || [];
	var names = [];
	for (var k = 0; k < members.length; k++) {
		if (members[k] && members[k].name) names.push(String(members[k].name).trim());
	}
	return names.filter(Boolean).join(", ") || "Anonymous artist";
}

function renderContestArtists(entry) {
	var members = (entry && entry.members) || [];
	if (!members.length) return "Anonymous artist";
	var parts = [];
	for (var k = 0; k < members.length; k++) {
		var member = members[k] || {};
		var name = member.name ? String(member.name).trim() : "";
		if (!name) name = member.userId ? "User " + member.userId : "Unnamed artist";
		var html;
		if (member.userId) {
			html = '<a href="/profile/' + encodeURIComponent(String(member.userId)) + '" data-navigo>' + escapeHtml(name) + "</a>";
		} else if (member.social && /^https?:\/\//i.test(member.social)) {
			html = '<a href="' + escapeHtml(member.social) + '" target="_blank" rel="noopener noreferrer nofollow">' + escapeHtml(name) + "</a>";
		} else {
			html = "<span>" + escapeHtml(name) + "</span>";
		}
		parts.push(html);
	}
	return parts.join(", ");
}

function buildContestMetadata(month, year, data) {
	var monthName = getContestMonthName(month);
	var contest = (data && data.contest) || {};
	var entries = (data && data.entries) || [];
	var finalized = !!(contest.finalizedAt || contest.finalized_at);
	var baseTitle = finalized && entries.length
		? monthName + " " + year + " Drawing Contest Winners & Entries"
		: monthName + " " + year + " Drawing Contest Entries";
	var description = entries.length
		? "Browse all " + entries.length + " entries from the " + monthName + " " + year + " AnonDraw drawing contest, including winners and participating artists."
		: "View the " + monthName + " " + year + " AnonDraw drawing contest archive. No entries were submitted for this contest.";
	return {
		monthName: monthName,
		title: baseTitle + " | " + SITE_NAME,
		description: normalizeDescription(description),
		canonical: SITE_URL + "/allentries/" + parseInt(month, 10) + "/" + parseInt(year, 10)
	};
}

function renderContestPage(month, year, data, template) {
	var base = template || FALLBACK_TEMPLATE;
	if (!data || !data.contest) return renderContestNotFound(month, year, base);
	var contest = data.contest;
	var entries = (data.entries || []).slice();
	var meta = buildContestMetadata(month, year, data);
	var finalized = !!(contest.finalizedAt || contest.finalized_at);
	var indexable = entries.length > 0;

	var metaParts = [];
	if (contest.theme && !/^archived contest$/i.test(String(contest.theme))) {
		metaParts.push("Theme: <strong>" + escapeHtml(contest.theme) + "</strong>");
	}
	metaParts.push(entries.length + (entries.length === 1 ? " entry" : " entries"));
	var finalizedDate = parseDate(contest.finalizedAt || contest.finalized_at);
	if (finalizedDate) {
		metaParts.push('Finalized <time datetime="' + escapeHtml(finalizedDate.toISOString()) + '">' + escapeHtml(finalizedDate.toISOString().slice(0, 10)) + "</time>");
	}
	var metaHtml = '<p class="seo-contest-meta">' + metaParts.join(" \u00b7 ") + "</p>";

	var topImageUrl = "";
	var topImageAlt = "";
	var listItems = [];
	var entriesHtml = ['<div class="seo-contest-entry-list">'];
	for (var k = 0; k < entries.length; k++) {
		var entry = entries[k] || {};
		var rank = parseInt(entry.rank, 10) || (k + 1);
		var isWinner = finalized && rank <= 3;
		var names = getContestEntryNames(entry);
		var imageUrl = getContestImageUrl(entry);
		var alt = "Contest entry by " + names + " for the " + meta.monthName + " " + year + " AnonDraw drawing contest";
		if (!topImageUrl && imageUrl) {
			topImageUrl = imageUrl;
			topImageAlt = alt;
		}
		var imageHtml = imageUrl
			? '<a class="seo-contest-image" href="' + escapeHtml(imageUrl) + '"><img src="' + escapeHtml(imageUrl) + '" alt="' + escapeHtml(alt) + '" loading="lazy"></a>'
			: "";
		var statParts = [];
		if (typeof entry.voteCount !== "undefined") statParts.push(Number(entry.voteCount) + (Number(entry.voteCount) === 1 ? " vote" : " votes"));
		var statsHtml = statParts.length
			? '<p class="seo-contest-entry-meta">' + escapeHtml(statParts.join(" \u00b7 ")) + "</p>"
			: "";
		entriesHtml.push(
			'<article class="seo-contest-entry' + (isWinner ? " seo-contest-entry-winner" : "") + '" id="entry-' + rank + '">' +
			imageHtml +
			'<div class="seo-contest-entry-body">' +
			'<p class="seo-contest-rank">' + escapeHtml(isWinner ? "Winner #" + rank : "#" + rank) + "</p>" +
			'<h3 class="seo-contest-entry-title">Contest entry by ' + renderContestArtists(entry) + "</h3>" +
			statsHtml +
			"</div></article>"
		);

		var creator = null;
		var members = entry.members || [];
		for (var m = 0; m < members.length; m++) {
			if (members[m] && members[m].userId) {
				creator = {
					"@type": "Person",
					"name": members[m].name || ("User " + members[m].userId),
					"url": SITE_URL + "/profile/" + encodeURIComponent(String(members[m].userId))
				};
				break;
			}
		}
		var listItem = {
			"@type": "ListItem",
			"position": rank,
			"item": {
				"@type": "VisualArtwork",
				"name": "Contest entry by " + names,
				"url": meta.canonical + "#entry-" + rank
			}
		};
		if (creator) listItem.item.creator = creator;
		if (imageUrl) listItem.item.image = imageUrl;
		listItems.push(listItem);
	}
	entriesHtml.push("</div>");
	var entriesListHtml = entries.length
		? entriesHtml.join("")
		: '<div class="seo-contest-empty"><p>No entries were submitted for ' + escapeHtml(meta.monthName + " " + year) + ".</p></div>";

	var actions = [
		'<div class="seo-actions">',
		'<a class="button trybutton home-button" href="/contest" data-navigo>View the drawing contest</a>',
		'<a class="button home-button home-button-secondary" href="/gallery" data-navigo>Browse the gallery</a>',
		"</div>",
		renderShareRow(meta.canonical, "Check out the " + meta.monthName + " " + year + " AnonDraw drawing contest entries")
	].join("");

	var content = [
		'<div class="seo-page contest-seo-page">',
		'<header class="seo-page-topbar">',
		'<a class="logo" href="/" data-navigo>Anondraw</a>',
		'<nav class="seo-page-nav" aria-label="Site links">',
		'<a href="/collab" data-navigo>Draw now</a>',
		'<a href="/contest" data-navigo>Contest</a>',
		'<a href="/gallery" data-navigo>Gallery</a>',
		'<a href="/faq" data-navigo>FAQ</a>',
		'<a class="button signup" href="/register" data-navigo>Sign up</a>',
		"</nav>",
		"</header>",
		'<main class="seo-main">',
		'<section class="seo-hero seo-hero-compact">',
		'<span class="seo-eyebrow">AnonDraw drawing contest</span>',
		"<h1>" + escapeHtml(meta.monthName + " " + year + (finalized && entries.length ? " Drawing Contest Winners & Entries" : " Drawing Contest Entries")) + "</h1>",
		'<p class="seo-lead">' + escapeHtml(meta.description) + "</p>",
		metaHtml,
		actions,
		"</section>",
		'<section class="seo-content-section seo-contest-entries-section">',
		"<h2>" + escapeHtml(finalized && entries.length ? "Contest winners and entries" : "Contest entries") + "</h2>",
		entriesListHtml,
		"</section>",
		'<section class="seo-content-section">',
		"<h2>About the " + escapeHtml(meta.monthName + " " + year) + " AnonDraw drawing contest</h2>",
		"<p>AnonDraw runs a monthly community drawing contest on the shared canvas. Artists enter original drawings for the month's theme, the community votes, and the highest-ranked entries are featured as contest winners.</p>",
		"<p>Browse the entries above, follow the linked artist profiles to see more of their work, or open the collab canvas to create your own contest entry.</p>",
		'<ul>',
		'<li><a href="/contest" data-navigo>See the current contest theme and winners</a></li>',
		'<li><a href="/collab" data-navigo>Open the drawing canvas</a></li>',
		'<li><a href="/gallery" data-navigo>Browse the public drawing gallery</a></li>',
		'<li><a href="/draw-online" data-navigo>Draw online free in your browser</a></li>',
		"</ul>",
		"</section>",
		"</main>",
		"</div>"
	].join("");

	var schema = {
		"@context": "https://schema.org",
		"@type": "CollectionPage",
		"name": meta.title,
		"description": meta.description,
		"url": meta.canonical,
		"mainEntity": {
			"@type": "ItemList",
			"numberOfItems": entries.length,
			"itemListElement": listItems
		}
	};
	var extraHead = '<script type="application/ld+json">' +
		JSON.stringify(schema).replace(/</g, "\\u003c") +
		"</script>";
	return applyCommonMeta(base, {
		title: meta.title,
		description: meta.description,
		robots: indexable ? "index, follow" : "noindex, follow",
		type: "website",
		url: meta.canonical,
		canonical: meta.canonical,
		imageUrl: topImageUrl || DEFAULT_IMAGE,
		imageAlt: topImageUrl ? topImageAlt : SITE_NAME + " - free multiplayer drawing canvas",
		removeImageDimensions: !!topImageUrl,
		imageWidth: DEFAULT_IMAGE_WIDTH,
		imageHeight: DEFAULT_IMAGE_HEIGHT,
		twitterCard: "summary_large_image",
		extraHead: extraHead,
		contentHtml: content
	});
}

function renderContestNotFound(month, year, template) {
	var base = template || FALLBACK_TEMPLATE;
	var title = "Contest Entries Not Found | " + SITE_NAME;
	var description = "This AnonDraw drawing contest page could not be found. Browse the contest archive, current contest or public gallery for more community artwork.";
	var content = [
		'<div class="seo-page contest-seo-page">',
		'<header class="seo-page-topbar">',
		'<a class="logo" href="/" data-navigo>Anondraw</a>',
		'<nav class="seo-page-nav" aria-label="Site links">',
		'<a href="/collab" data-navigo>Draw now</a>',
		'<a href="/contest" data-navigo>Contest</a>',
		'<a href="/gallery" data-navigo>Gallery</a>',
		'<a href="/faq" data-navigo>FAQ</a>',
		"</nav>",
		"</header>",
		'<main class="seo-main">',
		'<section class="seo-hero seo-hero-compact">',
		'<span class="seo-eyebrow">AnonDraw drawing contest</span>',
		"<h1>Contest entries not found</h1>",
		'<p class="seo-lead">' + escapeHtml(description) + "</p>",
		'<div class="seo-actions">',
		'<a class="button trybutton home-button" href="/contest" data-navigo>View the drawing contest</a>',
		'<a class="button home-button home-button-secondary" href="/gallery" data-navigo>Browse the gallery</a>',
		"</div>",
		"</section>",
		"</main>",
		"</div>"
	].join("");
	return applyCommonMeta(base, {
		title: title,
		description: description,
		robots: "noindex, follow",
		type: "website",
		url: SITE_URL + "/contest",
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

function getRoomInviteType(room) {
	var value = String(room || "").toLowerCase();
	if (value.indexOf("private_game_") === 0 || value.indexOf("game_") === 0) return "game";
	if (value.indexOf("private_") === 0) return "private";
	if (value === "main") return "main";
	return "room";
}

function getRoomInviteMeta(room) {
	room = String(room || "");
	var type = getRoomInviteType(room);
	var roomLabel = room.replace(/_+/g, " ").trim() || "drawing room";
	var url = SITE_URL + "/invite/" + encodeURIComponent(room);
	if (type === "game") {
		return {
			type: type,
			url: url,
			title: "Join the drawing game | " + SITE_NAME,
			description: normalizeDescription("Draw with me on AnonDraw! Click to join this online drawing game and play in real time with friends."),
			heading: "Join the drawing game",
			eyebrow: "AnonDraw drawing game invite",
			actionLabel: "Join the drawing game",
			shareTitle: "Let's play the AnonDraw drawing game",
			shareSubtitle: "Click to join the online drawing game and play in real time",
			shareText: "Let's play the AnonDraw drawing game"
		};
	}
	if (type === "private") {
		return {
			type: type,
			url: url,
			title: "You're invited to a private drawing room | " + SITE_NAME,
			description: normalizeDescription("Draw with me on AnonDraw! Click to join this private drawing room and sketch together in real time on a shared canvas."),
			heading: "You're invited to draw",
			eyebrow: "AnonDraw private room invite",
			actionLabel: "Join the private drawing room",
			shareTitle: "Draw with me on AnonDraw",
			shareSubtitle: "You're invited to a private drawing room - click to join",
			shareText: "Draw with me on AnonDraw"
		};
	}
	if (type === "main") {
		return {
			type: type,
			url: url,
			title: "Join the public drawing canvas | " + SITE_NAME,
			description: normalizeDescription("Draw with me on AnonDraw! Click to join the free multiplayer canvas and add your art in real time."),
			heading: "Join the public canvas",
			eyebrow: "AnonDraw room invite",
			actionLabel: "Join the public canvas",
			shareTitle: "Draw with me on AnonDraw",
			shareSubtitle: "Join the free multiplayer drawing canvas and sketch in real time",
			shareText: "Draw with me on AnonDraw"
		};
	}
	return {
		type: type,
		url: url,
		title: "Join " + roomLabel + " on " + SITE_NAME,
		description: normalizeDescription("Draw with me on AnonDraw! Click to join " + roomLabel + " and sketch together in real time on a shared canvas."),
		heading: "Join " + roomLabel,
		eyebrow: "AnonDraw room invite",
		actionLabel: "Join " + roomLabel,
		shareTitle: "Join " + roomLabel + " on " + SITE_NAME,
		shareSubtitle: "Draw with me on AnonDraw in " + roomLabel + " - click to join",
		shareText: "Draw with me on AnonDraw in " + roomLabel
	};
}

function buildRoomSocialCardUrl(room) {
	var meta = getRoomInviteMeta(room);
	return SITE_URL + "/social-card?" + [
		"kind=room",
		"title=" + encodeURIComponent(meta.shareTitle),
		"subtitle=" + encodeURIComponent(meta.shareSubtitle)
	].join("&");
}

function renderRoomInvitePage(room, template) {
	var base = template || FALLBACK_TEMPLATE;
	var meta = getRoomInviteMeta(room);
	var cardUrl = buildRoomSocialCardUrl(room);
	var roomTarget = "/collab#" + encodeURIComponent(String(room));
	var content = [
		'<div class="seo-page room-invite-seo-page">',
		'<header class="seo-page-topbar">',
		'<a class="logo" href="/" data-navigo>Anondraw</a>',
		'<nav class="seo-page-nav" aria-label="Site links">',
		'<a href="/collab" data-navigo>Draw now</a>',
		'<a href="/draw-with-friends" data-navigo>Draw with friends</a>',
		'<a href="/gallery" data-navigo>Gallery</a>',
		'<a class="button signup" href="/register" data-navigo>Sign up</a>',
		"</nav>",
		"</header>",
		'<main class="seo-main">',
		'<section class="seo-hero seo-hero-compact">',
		'<span class="seo-eyebrow">' + escapeHtml(meta.eyebrow) + "</span>",
		"<h1>" + escapeHtml(meta.heading) + "</h1>",
		'<p class="seo-lead">' + escapeHtml(meta.description) + "</p>",
		'<div class="seo-actions">',
		'<a class="button trybutton home-button" href="' + escapeHtml(roomTarget) + '" data-navigo>' + escapeHtml(meta.actionLabel) + "</a>",
		'<a class="button home-button home-button-secondary" href="/draw-with-friends" data-navigo>How private rooms work</a>',
		"</div>",
		renderShareRow(meta.url, meta.shareText),
		"</section>",
		'<section class="seo-content-section">',
		"<h2>Draw together in real time</h2>",
		"<p>AnonDraw is a free multiplayer drawing canvas. Open the room link to sketch with friends, brainstorm on a shared whiteboard or just doodle together in your browser.</p>",
		"<p>Invite links open the room directly in the canvas. There is nothing to install, and room invite pages stay out of search results.</p>",
		'<ul>',
		'<li><a href="/draw-with-friends" data-navigo>Learn how private drawing rooms work</a></li>',
		'<li><a href="/draw-online" data-navigo>Draw online free in your browser</a></li>',
		'<li><a href="/" data-navigo>Explore AnonDraw</a></li>',
		"</ul>",
		"</section>",
		"</main>",
		"</div>"
	].join("");
	return applyCommonMeta(base, {
		title: meta.title,
		description: meta.description,
		robots: "noindex, nofollow",
		type: "website",
		url: meta.url,
		canonical: null,
		imageUrl: cardUrl,
		imageAlt: meta.shareTitle + " - join on " + SITE_NAME,
		imageWidth: DEFAULT_IMAGE_WIDTH,
		imageHeight: DEFAULT_IMAGE_HEIGHT,
		twitterCard: "summary_large_image",
		extraHead: "",
		contentHtml: content
	});
}

function renderRoomInviteNotFound(room, template) {
	var base = template || FALLBACK_TEMPLATE;
	var title = "Room Invite Not Found | " + SITE_NAME;
	var description = "This AnonDraw room invite link could not be found. Open the drawing canvas or learn how to start a private drawing room.";
	var content = [
		'<div class="seo-page room-invite-seo-page">',
		'<header class="seo-page-topbar">',
		'<a class="logo" href="/" data-navigo>Anondraw</a>',
		'<nav class="seo-page-nav" aria-label="Site links">',
		'<a href="/collab" data-navigo>Draw now</a>',
		'<a href="/draw-with-friends" data-navigo>Draw with friends</a>',
		'<a href="/gallery" data-navigo>Gallery</a>',
		"</nav>",
		"</header>",
		'<main class="seo-main">',
		'<section class="seo-hero seo-hero-compact">',
		'<span class="seo-eyebrow">AnonDraw room invite</span>',
		"<h1>Room invite not found</h1>",
		'<p class="seo-lead">' + escapeHtml(description) + "</p>",
		'<div class="seo-actions">',
		'<a class="button trybutton home-button" href="/collab" data-navigo>Open the drawing canvas</a>',
		'<a class="button home-button home-button-secondary" href="/draw-with-friends" data-navigo>How private rooms work</a>',
		"</div>",
		"</section>",
		"</main>",
		"</div>"
	].join("");
	return applyCommonMeta(base, {
		title: title,
		description: description,
		robots: "noindex, nofollow",
		type: "website",
		url: SITE_URL + "/draw-with-friends",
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

function renderPostsSitemap(posts) {
	var xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">'];
	posts = posts || [];
	for (var k = 0; k < posts.length; k++) {
		var post = posts[k];
		if (!post || !post.id) continue;
		var loc = SITE_URL + "/post/" + encodeURIComponent(String(post.id));
		var mod = formatLastmod(post.created);
		var urlXml = "<url><loc>" + escapeXml(loc) + "</loc>" +
			(mod ? "<lastmod>" + escapeXml(mod) + "</lastmod>" : "");
		var imageUrl = getPostImageUrl(post);
		if (imageUrl) {
			var caption = getPostCaption(post).replace(/\s+/g, " ");
			var imageTitle = caption ? truncateText(caption, 120) : "Drawing by " + getPostName(post);
			urlXml += "<image:image><image:loc>" + escapeXml(imageUrl) + "</image:loc>" +
				"<image:title>" + escapeXml(imageTitle) + "</image:title></image:image>";
		}
		urlXml += "</url>";
		xml.push(urlXml);
	}
	xml.push("</urlset>");
	return xml.join("\n");
}

function renderPagesSitemap(lastmod, contests) {
	var mod = formatLastmod(lastmod);
	var xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
	for (var k = 0; k < STATIC_PAGES.length; k++) {
		xml.push("<url><loc>" + escapeXml(SITE_URL + STATIC_PAGES[k]) + "</loc>" +
			(mod ? "<lastmod>" + escapeXml(mod) + "</lastmod>" : "") + "</url>");
	}
	contests = contests || [];
	for (var c = 0; c < contests.length; c++) {
		var contest = contests[c];
		if (!contest) continue;
		var month = parseInt(contest.month, 10);
		var year = parseInt(contest.year, 10);
		if (!month || month < 1 || month > 12 || !year || year < 2000) continue;
		var contestMod = formatLastmod(contest.finalized_at || contest.finalizedAt || contest.lastmod);
		xml.push("<url><loc>" + escapeXml(SITE_URL + "/allentries/" + month + "/" + year) + "</loc>" +
			(contestMod ? "<lastmod>" + escapeXml(contestMod) + "</lastmod>" : "") + "</url>");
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

function renderSitemapIndex(profileCount, chunkSize, lastmod, postCount, postChunkSize) {
	var chunk = parseInt(chunkSize, 10);
	if (!isFinite(chunk) || chunk < 1) chunk = PROFILE_CHUNK_SIZE;
	var count = parseInt(profileCount, 10);
	if (!isFinite(count) || count < 0) count = 0;
	var postChunk = parseInt(postChunkSize, 10);
	if (!isFinite(postChunk) || postChunk < 1) postChunk = POST_CHUNK_SIZE;
	var posts = parseInt(postCount, 10);
	if (!isFinite(posts) || posts < 0) posts = 0;
	var chunks = Math.ceil(count / chunk);
	var postChunks = Math.ceil(posts / postChunk);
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
	for (var p = 1; p <= postChunks; p++) {
		addSitemap(SITE_URL + "/sitemap-posts-" + p + ".xml");
	}
	xml.push("</sitemapindex>");
	return xml.join("\n");
}

module.exports = {
	SITE_URL: SITE_URL,
	SITE_NAME: SITE_NAME,
	DEFAULT_IMAGE: DEFAULT_IMAGE,
	PROFILE_CHUNK_SIZE: PROFILE_CHUNK_SIZE,
	POST_CHUNK_SIZE: POST_CHUNK_SIZE,
	STATIC_PAGES: STATIC_PAGES,
	FALLBACK_TEMPLATE: FALLBACK_TEMPLATE,
	escapeHtml: escapeHtml,
	escapeXml: escapeXml,
	normalizeDescription: normalizeDescription,
	buildProfileSocialCardUrl: buildProfileSocialCardUrl,
	renderProfilePage: renderProfilePage,
	renderProfileNotFound: renderProfileNotFound,
	renderPostPage: renderPostPage,
	renderPostNotFound: renderPostNotFound,
	getRoomInviteMeta: getRoomInviteMeta,
	buildRoomSocialCardUrl: buildRoomSocialCardUrl,
	renderRoomInvitePage: renderRoomInvitePage,
	renderRoomInviteNotFound: renderRoomInviteNotFound,
	renderContestPage: renderContestPage,
	renderContestNotFound: renderContestNotFound,
	renderPagesSitemap: renderPagesSitemap,
	renderPostsSitemap: renderPostsSitemap,
	renderProfilesSitemap: renderProfilesSitemap,
	renderSitemapIndex: renderSitemapIndex
};
