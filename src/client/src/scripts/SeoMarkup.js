var SeoMarkup = {
	escapeHtml: function (value) {
		return String(value === undefined || value === null ? "" : value)
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;")
			.replace(/'/g, "&#39;");
	},

	renderTopbar: function () {
		return [
			'<header class="seo-page-topbar">',
			'<a class="logo" href="/" data-navigo>Anondraw</a>',
			'<nav class="seo-page-nav" aria-label="Site links">',
			'<a href="/collab" data-navigo>Draw now</a>',
			'<a href="/draw-online" data-navigo>Draw online</a>',
			'<a href="/guides" data-navigo>Guides</a>',
			'<a href="/gallery" data-navigo>Gallery</a>',
			'<a href="/faq" data-navigo>FAQ</a>',
			'<a class="button signup" href="/register" data-navigo>Sign up</a>',
			'</nav>',
			'</header>'
		].join("");
	},

	renderShareLinks: function (url, text) {
		var entries = [];
		if (typeof ShareLinks !== "undefined" && ShareLinks && typeof ShareLinks.build === "function") {
			entries = ShareLinks.build(url, text);
		}
		if (!entries.length) return "";
		var html = ['<div class="share-row share-row-static">', '<span class="share-label">Share:</span>', '<div class="share-links">'];
		for (var k = 0; k < entries.length; k++) {
			html.push('<a class="share-link share-link-' + this.escapeHtml(entries[k].id) + '" href="' + this.escapeHtml(entries[k].href) +
				'" target="_blank" rel="noopener noreferrer" aria-label="' + this.escapeHtml(entries[k].label) + '">' +
				this.escapeHtml(entries[k].shortLabel || entries[k].label) + "</a>");
		}
		html.push("</div></div>");
		return html.join("");
	},

	renderShellContent: function (path) {
		if (typeof SeoContent === "undefined") return "";
		var normalized = SeoContent.normalizePath(path);
		var shell = SeoContent.SHELL_PAGES && SeoContent.SHELL_PAGES[normalized];
		if (!shell) return "";
		var links = shell.links || [
			{ href: "/", label: "Go to home", description: "Start drawing online with AnonDraw." },
			{ href: "/collab", label: "Open the drawing canvas", description: "Draw with others on the shared infinite canvas." },
			{ href: "/faq", label: "Read the FAQ", description: "Answers about tools, rooms, accounts and ink." }
		];
		var html = ['<div class="seo-page seo-shell-page">'];
		html.push(this.renderTopbar());
		html.push('<main class="seo-main">');
		html.push('<section class="seo-hero seo-hero-compact">');
		html.push('<span class="seo-eyebrow">AnonDraw</span>');
		html.push("<h1>" + this.escapeHtml(shell.heading || shell.title) + "</h1>");
		html.push('<p class="seo-lead">' + this.escapeHtml(shell.body || shell.description) + "</p>");
		html.push("</section>");
		html.push(this.renderRelated(links, "Continue to AnonDraw"));
		html.push("</main>");
		html.push(this.renderFooter());
		html.push("</div>");
		return html.join("");
	},

	renderFooter: function () {
		return [
			'<footer class="seo-page-footer">',
			'<p><strong>AnonDraw</strong> - free multiplayer drawing on an infinite canvas.</p>',
			'<nav aria-label="Footer links">',
			'<a href="/collab" data-navigo>Draw online</a>',
			'<a href="/draw-with-friends" data-navigo>Draw with friends</a>',
			'<a href="/drawing-game" data-navigo>Drawing game</a>',
			'<a href="/gallery" data-navigo>Gallery</a>',
			'<a href="/feed" data-navigo>Feed</a>',
			'<a href="/guides" data-navigo>Guides</a>',
			'<a href="/faq" data-navigo>FAQ</a>',
			'<a href="/feedback" data-navigo>Feedback</a>',
			'<a href="/about" data-navigo>About</a>',
			'<a href="/privacy" data-navigo>Privacy</a>',
			'<a href="/terms" data-navigo>Terms</a>',
			'<a href="/rules" data-navigo>Rules</a>',
			'<a href="https://github.com/Squarific/anondraw" rel="noopener noreferrer">GitHub</a>',
			'</nav>',
			'</footer>'
		].join("");
	},

	renderBreadcrumbs: function (path) {
		if (typeof SeoContent === "undefined") return "";
		var normalized = SeoContent.normalizePath(path);
		var crumbs = [{ href: "/", label: "Home" }];
		var page = SeoContent.getPage(normalized);
		if (normalized === "/guides") {
			crumbs.push({ label: "Guides" });
		} else if (normalized.indexOf("/guides/") === 0) {
			crumbs.push({ href: "/guides", label: "Guides" });
			crumbs.push({ label: page ? page.heading : "Guide" });
		} else if (normalized === "/faq") {
			crumbs.push({ label: "FAQ" });
		} else {
			crumbs.push({ label: page ? page.heading : normalized });
		}
		var html = ['<nav class="seo-breadcrumbs" aria-label="Breadcrumb"><ol>'];
		for (var k = 0; k < crumbs.length; k++) {
			var crumb = crumbs[k];
			var last = k === crumbs.length - 1;
			html.push("<li>");
			if (last) {
				html.push('<span aria-current="page">' + this.escapeHtml(crumb.label) + "</span>");
			} else {
				html.push('<a href="' + this.escapeHtml(crumb.href) + '" data-navigo>' + this.escapeHtml(crumb.label) + "</a>");
			}
			html.push("</li>");
		}
		html.push("</ol></nav>");
		return html.join("");
	},

	renderVideoSection: function (video) {
		if (!video || !video.youtubeId) return "";
		var watchUrl = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.youtubeId);
		var videoTitle = video.name || "Video tutorial";
		var html = ['<section class="seo-video-section">'];
		html.push("<h2>" + this.escapeHtml(video.heading || "Watch the video tutorial") + "</h2>");
		html.push('<div class="seo-video-frame">');
		html.push('<a class="seo-video-facade" href="' + this.escapeHtml(watchUrl) + '" target="_blank" rel="noopener noreferrer" data-youtube-id="' + this.escapeHtml(video.youtubeId) + '" data-video-title="' + this.escapeHtml(videoTitle) + '" aria-label="Play video: ' + this.escapeHtml(videoTitle) + '">');
		html.push('<span class="seo-video-play" aria-hidden="true">&#9654;</span>');
		html.push('<span class="seo-video-facade-text"><strong>' + this.escapeHtml(videoTitle) + '</strong><span>Watch on YouTube</span></span>');
		html.push("</a>");
		html.push("</div>");
		if (video.caption) {
			html.push('<p class="seo-video-caption">' + this.escapeHtml(video.caption) +
				' <a href="' + this.escapeHtml(watchUrl) + '" target="_blank" rel="noopener noreferrer">Watch on YouTube</a>.</p>');
		}
		html.push("</section>");
		return html.join("");
	},

	renderSections: function (sections) {
		var html = [];
		sections = sections || [];
		for (var s = 0; s < sections.length; s++) {
			var section = sections[s];
			html.push('<section class="seo-content-section">');
			if (section.heading) html.push("<h2>" + this.escapeHtml(section.heading) + "</h2>");
			var paragraphs = section.paragraphs || [];
			for (var p = 0; p < paragraphs.length; p++) {
				html.push("<p>" + this.escapeHtml(paragraphs[p]) + "</p>");
			}
			if (section.bullets && section.bullets.length) {
				html.push("<ul>");
				for (var b = 0; b < section.bullets.length; b++) {
					html.push("<li>" + this.escapeHtml(section.bullets[b]) + "</li>");
				}
				html.push("</ul>");
			}
			html.push("</section>");
		}
		return html.join("");
	},

	renderRelated: function (items, heading) {
		items = items || [];
		if (!items.length) return "";
		var html = ['<section class="seo-related">'];
		html.push("<h2>" + this.escapeHtml(heading || "Explore more") + "</h2>");
		html.push('<ul class="seo-related-list">');
		for (var k = 0; k < items.length; k++) {
			var item = items[k];
			var external = /^https?:\/\//i.test(item.href);
			html.push('<li><a href="' + this.escapeHtml(item.href) + '"' +
				(external ? ' target="_blank" rel="noopener noreferrer"' : ' data-navigo') + '><strong>' +
				this.escapeHtml(item.label) + "</strong>" +
				(item.description ? "<span>" + this.escapeHtml(item.description) + "</span>" : "") +
				"</a></li>");
		}
		html.push("</ul></section>");
		return html.join("");
	},

	renderCta: function (heading, text) {
		return [
			'<section class="seo-cta">',
			"<h2>" + this.escapeHtml(heading || "Ready to start drawing?") + "</h2>",
			"<p>" + this.escapeHtml(text || "Open the shared canvas and start drawing online for free - no download or registration required.") + "</p>",
			'<div class="seo-actions">',
			'<a class="button trybutton home-button" href="/collab" data-navigo>Start drawing free</a>',
			'<a class="button home-button home-button-secondary" href="/register" data-navigo>Create a free account</a>',
			"</div>",
			"</section>"
		].join("");
	},

	renderPageContent: function (path) {
		if (typeof SeoContent === "undefined") return "";
		var page = SeoContent.getPage(path);
		if (!page) return "";
		var html = ['<div class="seo-page">'];
		html.push(this.renderTopbar());
		html.push('<main class="seo-main">');
		html.push(this.renderBreadcrumbs(page.path));
		html.push('<section class="seo-hero">');
		html.push('<span class="seo-eyebrow">' + this.escapeHtml(page.eyebrow) + "</span>");
		html.push("<h1>" + this.escapeHtml(page.heading) + "</h1>");
		html.push('<p class="seo-lead">' + this.escapeHtml(page.lead) + "</p>");
		html.push('<div class="seo-actions">');
		html.push('<a class="button trybutton home-button" href="/collab" data-navigo>Start drawing free</a>');
		html.push('<a class="button home-button home-button-secondary" href="/register" data-navigo>Create an account</a>');
		html.push("</div>");
		if (page.highlights && page.highlights.length) {
			html.push('<ul class="seo-highlights">');
			for (var h = 0; h < page.highlights.length; h++) {
				html.push("<li>" + this.escapeHtml(page.highlights[h]) + "</li>");
			}
			html.push("</ul>");
		}
		html.push("</section>");
		if (page.video) html.push(this.renderVideoSection(page.video));
		html.push(this.renderSections(page.sections));
		html.push(this.renderRelated(page.related, "Explore more drawing tools"));
		html.push(this.renderCta());
		html.push(this.renderShareLinks(SeoContent.SITE_URL + page.path, page.title));
		html.push("</main>");
		html.push(this.renderFooter());
		html.push("</div>");
		return html.join("");
	},

	renderFaqContent: function () {
		if (typeof SeoContent === "undefined") return "";
		var questions = SeoContent.getFaqQuestions();
		var categories = (typeof SeoContent.getFaqCategories === "function")
			? SeoContent.getFaqCategories()
			: [];
		var html = ['<div class="seo-page faq-page">'];
		html.push(this.renderTopbar());
		html.push('<main class="seo-main faq-main">');
		html.push(this.renderBreadcrumbs("/faq"));
		html.push('<section class="faq-hero">');
		html.push('<span class="seo-eyebrow">Help center</span>');
		html.push("<h1>AnonDraw FAQ</h1>");
		html.push('<p class="seo-lead">Answers about drawing online, multiplayer rooms, the drawing game, ink, reputation and accounts.</p>');
		html.push('<label class="faq-search">');
		html.push('<span class="faq-search-icon" aria-hidden="true"></span>');
		html.push('<input type="search" class="faq-search-input" placeholder="Search the FAQ..." aria-label="Search frequently asked questions" autocomplete="off">');
		html.push('</label>');
		html.push('<ul class="faq-hero-meta">');
		html.push('<li><strong>' + questions.length + '</strong> answers</li>');
		html.push('<li><strong>' + categories.length + '</strong> topics</li>');
		html.push('<li>Free to use, no account needed</li>');
		html.push('</ul>');
		html.push('</section>');
		html.push('<div class="faq-toolbar">');
		html.push('<div class="faq-filter-row" role="group" aria-label="Filter questions by topic">');
		html.push('<button type="button" class="faq-chip is-active" data-category="" aria-pressed="true">All <span class="faq-chip-count">' + questions.length + '</span></button>');
		for (var c = 0; c < categories.length; c++) {
			html.push('<button type="button" class="faq-chip" data-category="' + this.escapeHtml(categories[c].name) + '" aria-pressed="false">' +
				this.escapeHtml(categories[c].name) + ' <span class="faq-chip-count">' + categories[c].count + '</span></button>');
		}
		html.push('</div>');
		html.push('<div class="faq-list-controls">');
		html.push('<span class="faq-results" role="status" aria-live="polite">' + questions.length + (questions.length === 1 ? ' answer' : ' answers') + '</span>');
		html.push('<button type="button" class="faq-toggle-all" data-action="expand">Expand all</button>');
		html.push('<button type="button" class="faq-toggle-all" data-action="collapse">Collapse all</button>');
		html.push('</div></div>');
		html.push('<div class="faq-empty" hidden>No answers match your search. Try a different keyword or browse another topic.</div>');
		html.push('<div class="faqcard faq-list">');
		for (var qKey = 0; qKey < questions.length; qKey++) {
			var item = questions[qKey];
			var category = item.category || "General";
			html.push('<details class="question-container" data-category="' + this.escapeHtml(category) + '"' + (qKey === 0 ? ' open' : '') + '>');
			html.push('<summary class="faq-question">');
			html.push('<span class="faq-question-main">');
			html.push('<span class="faq-question-category">' + this.escapeHtml(category) + '</span>');
			html.push('<h2 class="question">' + this.escapeHtml(item.question) + '</h2>');
			html.push('</span>');
			html.push('<span class="faq-toggle-icon" aria-hidden="true"></span>');
			html.push('</summary>');
			html.push('<div class="answer">');
			var answerLines = String(item.answer || "").split("\n");
			for (var k = 0; k < answerLines.length; k++) {
				html.push("<div>" + answerLines[k] + "</div>");
			}
			html.push('</div></details>');
		}
		html.push('</div>');
		html.push('<section class="faq-help">');
		html.push('<div class="faq-help-copy">');
		html.push('<h2>Still need a hand?</h2>');
		html.push('<p>Jump into the canvas to ask the community, browse step-by-step guides, or tell us what is missing from the FAQ.</p>');
		html.push('</div>');
		html.push('<div class="faq-help-actions">');
		html.push('<a class="faq-button faq-button-primary" href="/collab" data-navigo>Open the canvas</a>');
		html.push('<a class="faq-button faq-button-secondary" href="/guides" data-navigo>Browse guides</a>');
		html.push('<a class="faq-button faq-button-secondary" href="/feedback" data-navigo>Send feedback</a>');
		html.push('</div></section>');
		html.push(this.renderRelated([
			{ href: "/draw-online", label: "Draw online free", description: "Open the browser-based multiplayer paint pad." },
			{ href: "/draw-with-friends", label: "Draw with friends", description: "Create a private drawing room and invite friends." },
			{ href: "/drawing-game", label: "Play the drawing game", description: "Draw a word while other players guess." },
			{ href: "/collab", label: "Open the canvas", description: "Start drawing together in the public or private rooms." }
		], "Start drawing"));
		html.push(this.renderShareLinks(SeoContent.SITE_URL + "/faq", "AnonDraw FAQ - drawing online, rooms, game and accounts"));
		html.push("</main>");
		html.push(this.renderFooter());
		html.push("</div>");
		return html.join("");
	},

	renderHomeContent: function () {
		if (typeof SeoContent === "undefined") return "";
		var home = SeoContent.HOME;
		var html = ['<div class="seo-page home-page">'];
		html.push(this.renderTopbar());
		html.push('<main class="home-main">');
		html.push('<section class="home-hero" aria-labelledby="home-hero-title">');
		html.push('<div class="home-hero-content">');
		html.push('<span class="home-eyebrow">' + this.escapeHtml(home.eyebrow) + "</span>");
		html.push('<h1 id="home-hero-title">' + this.escapeHtml(home.heading) + "</h1>");
		html.push('<p class="home-hero-lead">' + this.escapeHtml(home.lead) + "</p>");
		html.push('<div class="home-hero-actions">');
		html.push('<a class="button trybutton home-button" href="/collab" data-navigo>Start drawing free</a>');
		html.push('<a class="button home-button home-button-secondary" href="/register" data-navigo>Create an account</a>');
		html.push("</div>");
		html.push('<ul class="home-hero-meta">');
		for (var m = 0; m < home.meta.length; m++) {
			html.push("<li>" + this.escapeHtml(home.meta[m]) + "</li>");
		}
		html.push("</ul></div>");
		if (typeof ResponsiveImages !== "undefined") {
			html.push('<figure class="home-hero-gallery">' + ResponsiveImages.renderHeroHtml() + "</figure>");
		} else {
			html.push('<figure class="home-hero-gallery"><img src="images/header.png" alt="A collage of colourful drawings created by the Anondraw community"></figure>');
		}
		html.push("</section>");

		html.push('<section class="home-section" aria-labelledby="home-features-title">');
		html.push('<div class="home-section-head"><h2 id="home-features-title">Everything you need to create together</h2>');
		html.push("<p>Anondraw is a shared canvas built for collaboration, feedback and showing off your work.</p></div>");
		html.push('<div class="home-feature-grid">');
		for (var f = 0; f < home.features.length; f++) {
			var feature = home.features[f];
			html.push('<article class="home-feature-card">');
			if (typeof ResponsiveImages !== "undefined") {
				html.push(ResponsiveImages.renderFeatureHtml(feature));
			} else {
				html.push('<img src="' + this.escapeHtml(feature.image) + '" alt="' + this.escapeHtml(feature.alt) + '" loading="lazy">');
			}
			html.push("<h3>" + this.escapeHtml(feature.title) + "</h3>");
			html.push("<p>" + this.escapeHtml(feature.text) + "</p>");
			html.push('<a class="home-feature-link" href="' + this.escapeHtml(feature.linkHref) + '" data-navigo>' + this.escapeHtml(feature.linkText) + "</a>");
			html.push("</article>");
		}
		html.push("</div></section>");

		html.push('<section class="home-highlights" aria-label="Ways to use Anondraw">');
		for (var h = 0; h < home.highlights.length; h++) {
			var highlight = home.highlights[h];
			html.push('<a class="home-highlight" href="' + this.escapeHtml(highlight.href) + '" data-navigo>');
			html.push('<span class="home-highlight-icon"><i class="fa ' + this.escapeHtml(highlight.icon) + '" aria-hidden="true"></i></span>');
			html.push('<span class="home-highlight-body"><strong>' + this.escapeHtml(highlight.title) + "</strong><span>" + this.escapeHtml(highlight.text) + "</span></span>");
			html.push("</a>");
		}
		html.push("</section>");

		if (SeoContent.HOME_SECTIONS && SeoContent.HOME_SECTIONS.length) {
			html.push('<section class="home-section home-info-sections">');
			for (var s = 0; s < SeoContent.HOME_SECTIONS.length; s++) {
				var section = SeoContent.HOME_SECTIONS[s];
				html.push('<article class="home-info-section">');
				html.push("<h2>" + this.escapeHtml(section.heading) + "</h2>");
				var paragraphs = section.paragraphs || [];
				for (var p = 0; p < paragraphs.length; p++) {
					html.push("<p>" + this.escapeHtml(paragraphs[p]) + "</p>");
				}
				if (section.bullets && section.bullets.length) {
					html.push("<ul>");
					for (var b = 0; b < section.bullets.length; b++) {
						html.push("<li>" + this.escapeHtml(section.bullets[b]) + "</li>");
					}
					html.push("</ul>");
				}
				html.push("</article>");
			}
			html.push("</section>");
		}

		html.push(this.renderRelated([
			{ href: "/draw-online", label: "Draw online free", description: "Use the browser-based online drawing pad." },
			{ href: "/draw-with-friends", label: "Draw with friends", description: "Create a private drawing room and share the invite link." },
			{ href: "/drawing-game", label: "Play the drawing game", description: "Take turns drawing prompts while others guess." },
			{ href: "/guides", label: "Drawing guides", description: "Step-by-step guides for drawing online with friends." },
			{ href: "/faq", label: "Read the FAQ", description: "Learn about tools, rooms, ink and reputation." }
		], "Explore AnonDraw"));

		html.push('<section class="home-cta" aria-labelledby="home-cta-title">');
		html.push('<h2 id="home-cta-title">Ready to make something together?</h2>');
		html.push("<p>Jump onto the shared canvas and see what everyone is making right now.</p>");
		html.push('<div class="home-cta-actions">');
		html.push('<a class="button trybutton home-button" href="/collab" data-navigo>Start drawing</a>');
		html.push('<a class="button home-button home-button-secondary" href="/faq" data-navigo>Read the FAQ</a>');
		html.push("</div></section>");
		html.push(this.renderShareLinks(SeoContent.SITE_URL + "/", "AnonDraw - Draw online on an infinite multiplayer canvas"));
		html.push("</main>");
		html.push(this.renderFooter());
		html.push("</div>");
		return html.join("");
	},

	renderRoute: function (path) {
		var normalized = typeof SeoContent !== "undefined" ? SeoContent.normalizePath(path) : String(path || "/");
		var content;
		if (normalized === "/") content = this.renderHomeContent();
		else if (normalized === "/faq") content = this.renderFaqContent();
		else {
			content = this.renderPageContent(normalized);
			if (!content) content = this.renderShellContent(normalized);
		}
		if (!content && typeof SeoContent !== "undefined") content = this.renderShellContent("/404");
		return '<div class="seo-prerender-root">' + content + "</div>";
	}
};
