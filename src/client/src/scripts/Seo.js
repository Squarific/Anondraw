var Seo = {
	SITE_URL: "https://www.anondraw.com",
	SITE_NAME: "AnonDraw",
	DEFAULT_TITLE: "AnonDraw - Draw online on an infinite paint canvas",
	DEFAULT_DESCRIPTION: "Draw online with friends or strangers on a free multiplayer paint pad. Join a public or private canvas, sketch together in real time, and share your art.",
	MAX_DESCRIPTION_LENGTH: 160,

	normalizePath: function (path) {
		path = String(path || "/");
		path = path.replace(/^[a-z][a-z0-9+.-]*:\/\/[^\/]*/i, "");
		path = path.split("#")[0].split("?")[0];
		path = path.replace(/\/+/g, "/");
		if (path.charAt(0) !== "/") path = "/" + path;
		if (path.length > 1) path = path.replace(/\/+$/, "");
		return path || "/";
	},

	absoluteUrl: function (path) {
		return this.SITE_URL + this.normalizePath(path);
	},

	normalizeDescription: function (description) {
		var text = String(description || "").replace(/\s+/g, " ").trim();
		var max = this.MAX_DESCRIPTION_LENGTH;
		if (text.length <= max) return text;
		text = text.slice(0, max - 3).replace(/\s+\S*$/, "");
		return text.replace(/[,.;:!?-]+$/, "") + "...";
	},

	getRouteMeta: function (path) {
		path = this.normalizePath(path);
		var meta = {
			path: path,
			title: this.DEFAULT_TITLE,
			description: this.DEFAULT_DESCRIPTION,
			robots: "index, follow",
			type: "website",
			canonical: this.absoluteUrl(path)
		};

		function setMeta (target, title, description) {
			target.title = title;
			target.description = description;
		}

		if (path === "/") {
			return meta;
		}

		var contentPage = (typeof SeoContent !== "undefined" && SeoContent && typeof SeoContent.getPage === "function")
			? SeoContent.getPage(path)
			: null;
		if (contentPage) {
			setMeta(meta, contentPage.title, contentPage.description);
			if (contentPage.robots) meta.robots = contentPage.robots;
			if (contentPage.canonical === null) meta.canonical = null;
			return meta;
		}

		var shellPage = (typeof SeoContent !== "undefined" && SeoContent && SeoContent.SHELL_PAGES)
			? SeoContent.SHELL_PAGES[path]
			: null;
		if (shellPage) {
			setMeta(meta, shellPage.title, shellPage.description);
			if (shellPage.robots) meta.robots = shellPage.robots;
			if (Object.prototype.hasOwnProperty.call(shellPage, "canonical")) {
				meta.canonical = shellPage.canonical === null ? null : this.absoluteUrl(shellPage.canonical || path);
			}
			return meta;
		}

		if (path === "/collab" || path.indexOf("/collab/") === 0) {
			setMeta(meta, "Collaborative Drawing Canvas - Draw Online with Friends | AnonDraw", "Jump into AnonDraw's free multiplayer drawing canvas. Sketch with friends in a private room or add your art to the shared public paint pad in real time.");
			return meta;
		}

		if (path === "/gallery") {
			setMeta(meta, "Public Drawing Gallery - Community Art | AnonDraw", "Browse the AnonDraw public gallery to see drawings, paintings and creative artwork made by the online drawing community.");
			return meta;
		}

		if (path === "/feed") {
			setMeta(meta, "Community Feed - Latest Drawings & Updates | AnonDraw", "See the latest drawings, artwork and updates shared by the AnonDraw community on the public feed.");
			return meta;
		}

		if (path === "/faq") {
			setMeta(meta, "Drawing Online FAQ - How AnonDraw Works | AnonDraw", "Answers to common questions about AnonDraw: how to draw online, multiplayer rooms, drawing games, ink, reputation and more.");
			return meta;
		}

		if (path === "/contest") {
			setMeta(meta, "Drawing Contest - Winners & Entries | AnonDraw", "View AnonDraw drawing contest winners, entries and announcements. Join the monthly online art contest and show off your creativity.");
			return meta;
		}

		if (path === "/vote") {
			setMeta(meta, "Vote on Drawing Contest Entries | AnonDraw", "Vote on AnonDraw drawing contest entries and help choose the best community artwork.");
			return meta;
		}

		var allEntries = path.match(/^\/allentries\/(\d+)\/(\d+)$/);
		if (allEntries) {
			var contestMonths = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
			var contestMonth = parseInt(allEntries[1], 10);
			var contestYear = parseInt(allEntries[2], 10);
			if (contestMonth >= 1 && contestMonth <= 12) {
				setMeta(meta, contestMonths[contestMonth - 1] + " " + contestYear + " Drawing Contest Entries | AnonDraw", "Browse all entries from the " + contestMonths[contestMonth - 1] + " " + contestYear + " AnonDraw drawing contest, including winners and participating artists.");
			} else {
				setMeta(meta, "Drawing Contest Entries | AnonDraw", "Browse entries from the AnonDraw drawing contest and discover community artists.");
			}
			return meta;
		}

		if (path === "/search") {
			setMeta(meta, "Search Players - Find Artists | AnonDraw", "Search AnonDraw players by username and browse artists ranked by reputation.");
			return meta;
		}

		if (path === "/profile") {
			setMeta(meta, "My Profile | AnonDraw", "Manage your AnonDraw profile, drawings and account settings.");
			meta.robots = "noindex, follow";
			return meta;
		}

		var profile = path.match(/^\/profile\/[^/]+$/);
		if (profile) {
			setMeta(meta, "Artist Profile | AnonDraw", "View drawings, activity and friends of an AnonDraw artist on their profile page.");
			return meta;
		}

		var roomInvite = path.match(/^\/invite\/[a-z0-9_]+$/i);
		if (roomInvite) {
			setMeta(meta, "Drawing Room Invite | AnonDraw", "You're invited to draw on AnonDraw. Join the shared canvas and sketch with friends in real time.");
			meta.robots = "noindex, nofollow";
			meta.canonical = null;
			return meta;
		}

		var post = path.match(/^\/post\/\d+$/);
		if (post) {
			setMeta(meta, "Artwork on AnonDraw | AnonDraw", "View drawings, posts and artwork shared by the AnonDraw community.");
			return meta;
		}

		if (path === "/post") {
			setMeta(meta, "Artwork on AnonDraw | AnonDraw", "View drawings, posts and artwork shared by the AnonDraw community.");
			meta.robots = "noindex, follow";
			return meta;
		}

		if (path === "/appeal") {
			setMeta(meta, "Appeal a ban | AnonDraw", "Submit an appeal for an AnonDraw account or IP ban using the appeal code from the ban message.");
			meta.robots = "noindex, nofollow";
			return meta;
		}

		if (path === "/login") {
			setMeta(meta, "Log in | AnonDraw", "Log in to your AnonDraw account to access your profile, friends, messages and drawing canvas.");
			meta.robots = "noindex, follow";
			return meta;
		}

		if (path === "/register") {
			setMeta(meta, "Sign up - Create a Free Account | AnonDraw", "Create a free AnonDraw account to save your drawings, build a portfolio and draw with friends.");
			meta.robots = "noindex, follow";
			return meta;
		}

		if (path === "/forgot") {
			setMeta(meta, "Forgot Password | AnonDraw", "Recover access to your AnonDraw account.");
			meta.robots = "noindex, follow";
			return meta;
		}

		if (path === "/messages" || path.indexOf("/messages/") === 0) {
			setMeta(meta, "Private Messages | AnonDraw", "Private messages on AnonDraw.");
			meta.robots = "noindex, nofollow";
			return meta;
		}

		if (path === "/reset" || path === "/logout" || path === "/settings" || path === "/new") {
			setMeta(meta, "Account | AnonDraw", "Manage your AnonDraw account.");
			meta.robots = "noindex, nofollow";
			return meta;
		}

		// Unknown client-side paths render the not-found page.
		meta.title = "Page Not Found | AnonDraw";
		meta.description = "The page you requested does not exist on AnonDraw. Return to the home page to start drawing online.";
		meta.robots = "noindex, follow";
		meta.canonical = null;
		return meta;
	},

	setProfile: function (path, profile) {
		if (!profile) return this.setPath(path);
		var name = profile.last_username || ("User " + profile.id);
		var bio = profile.bio ? String(profile.bio).replace(/\s+/g, " ").trim() : "";
		var description = bio
			? name + " on AnonDraw: " + bio
			: "View drawings, activity and friends of " + name + " on AnonDraw, the free multiplayer drawing canvas.";
		return this.setPath(path, {
			title: name + " - Artist Profile | " + this.SITE_NAME,
			description: description
		});
	},

	getMarkdownPath: function (path) {
		path = this.normalizePath(path);
		if (typeof SeoContent === "undefined" || !SeoContent) return null;
		if (path === "/") return "/index.md";
		if (path === "/faq") return "/faq.md";
		if (typeof SeoContent.getPage !== "function") return null;
		var page = SeoContent.getPage(path);
		if (!page) return null;
		if (page.robots && /noindex/i.test(page.robots)) return null;
		return path + ".md";
	},

	plainText: function (value) {
		return String(value === undefined || value === null ? "" : value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
	},

	getStructuredDataForPath: function (path) {
		path = this.normalizePath(path);
		var data = [];
		var contentPage = (typeof SeoContent !== "undefined" && SeoContent && typeof SeoContent.getPage === "function")
			? SeoContent.getPage(path)
			: null;
		if (path === "/faq" && typeof SeoContent !== "undefined" && SeoContent && typeof SeoContent.getFaqQuestions === "function") {
			var questions = SeoContent.getFaqQuestions();
			var entities = [];
			for (var q = 0; q < questions.length; q++) {
				entities.push({
					"@type": "Question",
					"name": SeoContent.stripHtml(questions[q].question),
					"acceptedAnswer": {
						"@type": "Answer",
						"text": SeoContent.stripHtml(questions[q].answer)
					}
				});
			}
			data.push({
				"@context": "https://schema.org",
				"@type": "FAQPage",
				"mainEntity": entities
			});
		}
		if (path === "/faq" || contentPage) {
			var breadcrumbItems = [{
				"@type": "ListItem",
				"position": 1,
				"name": "Home",
				"item": this.SITE_URL + "/"
			}];
			if (path === "/guides") {
				breadcrumbItems.push({
					"@type": "ListItem",
					"position": 2,
					"name": "Guides",
					"item": this.SITE_URL + "/guides"
				});
			} else if (path.indexOf("/guides/") === 0 && contentPage) {
				breadcrumbItems.push({
					"@type": "ListItem",
					"position": 2,
					"name": "Guides",
					"item": this.SITE_URL + "/guides"
				});
				breadcrumbItems.push({
					"@type": "ListItem",
					"position": 3,
					"name": contentPage.heading,
					"item": this.absoluteUrl(path)
				});
			} else {
				breadcrumbItems.push({
					"@type": "ListItem",
					"position": 2,
					"name": contentPage ? contentPage.heading : "FAQ",
					"item": this.absoluteUrl(path)
				});
			}
			data.push({
				"@context": "https://schema.org",
				"@type": "BreadcrumbList",
				"itemListElement": breadcrumbItems
			});
		}
		if (contentPage && contentPage.video) {
			var video = contentPage.video;
			var embedBase = video.embedBase || "https://www.youtube.com/embed/";
			var watchBase = video.watchBase || "https://www.youtube.com/watch?v=";
			data.push({
				"@context": "https://schema.org",
				"@type": "VideoObject",
				"name": video.name,
				"description": video.description,
				"thumbnailUrl": video.thumbnailUrl,
				"uploadDate": video.uploadDate,
				"duration": video.duration,
				"embedUrl": embedBase + video.youtubeId,
				"contentUrl": watchBase + video.youtubeId,
				"publisher": {
					"@type": "Organization",
					"name": this.SITE_NAME,
					"url": this.SITE_URL
				}
			});
		}
		if (path === "/guides" && typeof SeoContent !== "undefined" && SeoContent && SeoContent.PAGES) {
			var guideItems = [];
			var guidePosition = 0;
			for (var guidePath in SeoContent.PAGES) {
				if (!Object.prototype.hasOwnProperty.call(SeoContent.PAGES, guidePath)) continue;
				if (guidePath.indexOf("/guides/") !== 0) continue;
				var guidePage = SeoContent.PAGES[guidePath] || {};
				guidePosition++;
				guideItems.push({
					"@type": "ListItem",
					"position": guidePosition,
					"name": this.plainText(guidePage.heading || guidePage.title || guidePath),
					"url": this.absoluteUrl(guidePath)
				});
			}
			if (guideItems.length) {
				data.push({
					"@context": "https://schema.org",
					"@type": "CollectionPage",
					"name": "AnonDraw drawing guides",
					"description": "Step-by-step guides for drawing online with friends, private rooms, online whiteboards, team building, tablets and animation.",
					"url": this.absoluteUrl("/guides"),
					"mainEntity": {
						"@type": "ItemList",
						"numberOfItems": guideItems.length,
						"itemListElement": guideItems
					}
				});
			}
		}
		if (contentPage && path.indexOf("/guides/") === 0) {
			var howToSteps = [];
			var guideSections = contentPage.sections || [];
			for (var gs = 0; gs < guideSections.length; gs++) {
				var guideSection = guideSections[gs] || {};
				var stepMatch = /^\s*(\d+)[.)]\s+(.+)$/.exec(guideSection.heading || "");
				if (!stepMatch) continue;
				var stepParts = [];
				var stepParagraphs = guideSection.paragraphs || [];
				for (var sp = 0; sp < stepParagraphs.length; sp++) {
					stepParts.push(this.plainText(stepParagraphs[sp]));
				}
				var stepBullets = guideSection.bullets || [];
				for (var sb = 0; sb < stepBullets.length; sb++) {
					stepParts.push(this.plainText(stepBullets[sb]));
				}
				var stepText = stepParts.filter(function (part) { return !!part; }).join(" ");
				if (!stepText) continue;
				howToSteps.push({
					"@type": "HowToStep",
					"position": howToSteps.length + 1,
					"name": this.plainText(stepMatch[2]),
					"text": stepText
				});
			}
			if (howToSteps.length >= 2) {
				data.push({
					"@context": "https://schema.org",
					"@type": "HowTo",
					"name": this.plainText(contentPage.heading || contentPage.title || "AnonDraw guide"),
					"description": this.plainText(contentPage.description || contentPage.lead || ""),
					"url": this.absoluteUrl(path),
					"tool": [{ "@type": "HowToTool", "name": "AnonDraw" }],
					"step": howToSteps
				});
			}
		}
		return data;
	},

	applyRouteJsonLd: function (doc, meta) {
		var head = this.getHead(doc);
		if (!head || !meta) return;
		var structuredData = this.getStructuredDataForPath(meta.path || "/");
		var script = this.findElement(head, "script", "id", "seo-route-jsonld");
		if (structuredData.length) {
			if (!script && typeof doc.createElement === "function") {
				script = doc.createElement("script");
				script.setAttribute("type", "application/ld+json");
				script.setAttribute("id", "seo-route-jsonld");
				head.appendChild(script);
			}
			if (script) {
				script.textContent = JSON.stringify(structuredData).replace(/</g, "\\u003c");
			}
		} else if (script && script.parentNode) {
			script.parentNode.removeChild(script);
		}
	},

	setPath: function (path, options) {
		var meta = this.getRouteMeta(path);
		if (options) {
			if (options.title) meta.title = options.title;
			if (options.description) meta.description = options.description;
			if (options.robots) meta.robots = options.robots;
			if (options.type) meta.type = options.type;
		}
		meta.description = this.normalizeDescription(meta.description);
		if (typeof document !== "undefined" && document) {
			this.apply(document, meta);
		}
		return meta;
	},

	getHead: function (doc) {
		if (doc.head) return doc.head;
		if (typeof doc.getElementsByTagName === "function") {
			return doc.getElementsByTagName("head")[0] || null;
		}
		return null;
	},

	findElement: function (head, tagName, attrName, attrValue) {
		if (!head) return null;
		var elements = [];
		if (typeof head.querySelectorAll === "function") {
			elements = Array.prototype.slice.call(head.querySelectorAll(tagName));
		} else if (head.children) {
			elements = Array.prototype.slice.call(head.children);
		} else if (head.childNodes) {
			elements = Array.prototype.slice.call(head.childNodes);
		}
		for (var i = 0; i < elements.length; i++) {
			var element = elements[i];
			if (!element || !element.tagName || String(element.tagName).toLowerCase() !== tagName.toLowerCase()) continue;
			var value = typeof element.getAttribute === "function" ? element.getAttribute(attrName) : null;
			if (value === attrValue) return element;
		}
		return null;
	},

	setHeadTag: function (doc, tagName, attrName, attrValue, contentAttr, content) {
		var head = this.getHead(doc);
		if (!head || typeof doc.createElement !== "function") return null;
		var element = this.findElement(head, tagName, attrName, attrValue);
		if (!element) {
			element = doc.createElement(tagName);
			element.setAttribute(attrName, attrValue);
			head.appendChild(element);
		}
		element.setAttribute(contentAttr, content);
		return element;
	},

	apply: function (doc, meta) {
		if (!doc || !meta) return;
		doc.title = meta.title;
		this.setHeadTag(doc, "meta", "name", "description", "content", meta.description);
		this.setHeadTag(doc, "meta", "name", "robots", "content", meta.robots);
		this.setHeadTag(doc, "meta", "property", "og:title", "content", meta.title);
		this.setHeadTag(doc, "meta", "property", "og:description", "content", meta.description);
		this.setHeadTag(doc, "meta", "property", "og:type", "content", meta.type || "website");
		this.setHeadTag(doc, "meta", "property", "og:url", "content", meta.canonical || this.absoluteUrl(meta.path));
		this.setHeadTag(doc, "meta", "name", "twitter:title", "content", meta.title);
		this.setHeadTag(doc, "meta", "name", "twitter:description", "content", meta.description);

		var head = this.getHead(doc);
		if (!head) return;
		var canonical = this.findElement(head, "link", "rel", "canonical");
		if (meta.canonical) {
			if (!canonical && typeof doc.createElement === "function") {
				canonical = doc.createElement("link");
				canonical.setAttribute("rel", "canonical");
				head.appendChild(canonical);
			}
			if (canonical) canonical.setAttribute("href", meta.canonical);
		} else if (canonical && canonical.parentNode) {
			canonical.parentNode.removeChild(canonical);
		}
		this.applyRouteJsonLd(doc, meta);
		var markdownPath = this.getMarkdownPath(meta.path || "/");
		var markdownAlternate = this.findElement(head, "link", "id", "seo-markdown-alternate");
		if (markdownPath) {
			if (!markdownAlternate && typeof doc.createElement === "function") {
				markdownAlternate = doc.createElement("link");
				markdownAlternate.setAttribute("id", "seo-markdown-alternate");
				head.appendChild(markdownAlternate);
			}
			if (markdownAlternate) {
				markdownAlternate.setAttribute("rel", "alternate");
				markdownAlternate.setAttribute("type", "text/markdown");
				markdownAlternate.setAttribute("href", this.absoluteUrl(markdownPath));
			}
		} else if (markdownAlternate && markdownAlternate.parentNode) {
			markdownAlternate.parentNode.removeChild(markdownAlternate);
		}
	}
};
