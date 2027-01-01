Anondraw.prototype.createPostPage = function createPostPage (postId) {
	var self = this;
	var container = document.createElement("div");
	container.className = "post-page-container";

	container.appendChild(this.createTopBar());

	var main = container.appendChild(document.createElement("main"));
	main.className = "seo-main post-main";

	var loading = main.appendChild(document.createElement("div"));
	loading.className = "card post-status";
	loading.textContent = "Loading artwork...";

	function setPostDocumentMeta (post, robotsOverride) {
		if (typeof Seo === "undefined" || typeof location === "undefined") return;
		var name = post && post.last_username ? post.last_username : ("User " + (post && post.userid ? post.userid : ""));
		var caption = post && post.story ? String(post.story).replace(/\s+/g, " ").trim() : "";
		var titleBase = caption
			? (post.image ? "Drawing by " : "Post by ") + name + ": " + caption
			: (post && post.image ? "Drawing" : "Post") + " by " + name;
		if (titleBase.length > 58) titleBase = titleBase.slice(0, 55).replace(/\s+\S*$/, "") + "...";
		var description = caption
			? "View " + (post.image ? "this drawing" : "this post") + " by " + name + " on AnonDraw: " + caption
			: "View " + (post.image ? "artwork" : "posts") + " shared by " + name + " on AnonDraw, the free multiplayer drawing canvas.";
		var indexable = post && post.search_indexable !== false && !post.nsfw;
		Seo.setPath(location.pathname, {
			title: titleBase + " | " + (Seo.SITE_NAME || "AnonDraw"),
			description: description,
			robots: robotsOverride || (indexable ? "index, follow" : "noindex, nofollow"),
			type: "article"
		});
	}

	function renderNotFound () {
		while (main.firstChild) main.removeChild(main.firstChild);
		if (typeof Seo !== "undefined" && typeof location !== "undefined") {
			Seo.setPath(location.pathname, {
				title: "Post Not Found | " + (Seo.SITE_NAME || "AnonDraw"),
				description: "This AnonDraw post could not be found or has been removed.",
				robots: "noindex, follow"
			});
		}
		var card = main.appendChild(document.createElement("div"));
		card.className = "card post-status error";
		var heading = card.appendChild(document.createElement("h1"));
		heading.textContent = "Post not found";
		var message = card.appendChild(document.createElement("p"));
		message.textContent = "This post could not be found or has been removed.";
		var actions = card.appendChild(document.createElement("div"));
		actions.className = "seo-actions";
		var galleryLink = actions.appendChild(document.createElement("a"));
		galleryLink.className = "button trybutton home-button";
		galleryLink.href = "/gallery";
		galleryLink.setAttribute("data-navigo", "");
		galleryLink.textContent = "Browse gallery";
		var canvasLink = actions.appendChild(document.createElement("a"));
		canvasLink.className = "button home-button home-button-secondary";
		canvasLink.href = "/collab";
		canvasLink.setAttribute("data-navigo", "");
		canvasLink.textContent = "Open the canvas";
		if (self.router && typeof self.router.updatePageLinks === "function") self.router.updatePageLinks();
	}

	this.account.getPost(postId, function (err, data) {
		if (err || !data || data.error || !data.post) {
			renderNotFound();
			return;
		}

		var post = data.post;
		setPostDocumentMeta(post);
		while (main.firstChild) main.removeChild(main.firstChild);

		var name = post.last_username || ("User " + post.userid);
		var caption = post.story ? String(post.story).trim() : "";
		var article = main.appendChild(document.createElement("article"));
		article.className = "post-article";

		var header = article.appendChild(document.createElement("header"));
		header.className = "post-header";

		var eyebrow = header.appendChild(document.createElement("span"));
		eyebrow.className = "seo-eyebrow";
		eyebrow.textContent = "AnonDraw artwork";

		var title = header.appendChild(document.createElement("h1"));
		title.textContent = (post.image ? "Drawing by " : "Post by ") + name;

		var meta = header.appendChild(document.createElement("p"));
		meta.className = "post-meta";
		meta.appendChild(document.createTextNode("Shared by "));
		var authorLink = meta.appendChild(document.createElement("a"));
		authorLink.href = "/profile/" + encodeURIComponent(post.userid);
		authorLink.setAttribute("data-navigo", "");
		authorLink.textContent = name;
		var created = new Date(post.created);
		if (!isNaN(created.getTime())) {
			var time = meta.appendChild(document.createElement("time"));
			time.dateTime = created.toISOString();
			time.textContent = " on " + created.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
		}

		var counts = [];
		if (typeof post.likeCount !== "undefined") counts.push(post.likeCount + " likes");
		if (typeof post.commentCount !== "undefined") counts.push(post.commentCount + " comments");
		if (counts.length) {
			var countsNode = header.appendChild(document.createElement("p"));
			countsNode.className = "post-counts";
			countsNode.textContent = counts.join(" \u00b7 ");
		}

		if (caption) {
			var captionNode = article.appendChild(document.createElement("div"));
			captionNode.className = "post-caption";
			if (typeof self.appendFeedText === "function") {
				self.appendFeedText(captionNode, caption);
			} else {
				captionNode.textContent = caption;
			}
		}

		if (post.image) {
			var figure = article.appendChild(document.createElement("figure"));
			figure.className = "post-image";
			var image = figure.appendChild(document.createElement("img"));
			image.src = self.getUserImageUrl(post.image);
			image.alt = caption ? caption.slice(0, 160) : "Drawing by " + name;
		}

		var actions = article.appendChild(document.createElement("div"));
		actions.className = "seo-actions post-actions";
		var profileLink = actions.appendChild(document.createElement("a"));
		profileLink.className = "button trybutton home-button";
		profileLink.href = "/profile/" + encodeURIComponent(post.userid);
		profileLink.setAttribute("data-navigo", "");
		profileLink.textContent = "Visit " + name + "'s profile";
		var galleryLink = actions.appendChild(document.createElement("a"));
		galleryLink.className = "button home-button home-button-secondary";
		galleryLink.href = "/gallery";
		galleryLink.setAttribute("data-navigo", "");
		galleryLink.textContent = "Browse gallery";

		if (typeof ShareLinks !== "undefined" && ShareLinks && typeof ShareLinks.createRow === "function") {
			var share = ShareLinks.createRow({
				url: ShareLinks.absoluteUrl("/post/" + encodeURIComponent(post.id)),
				text: caption ? caption.slice(0, 120) : "Artwork by " + name + " on AnonDraw",
				className: "post-share",
				shareEvent: "post"
			});
			article.appendChild(share);
		}

		var reportWrap = article.appendChild(document.createElement("div"));
		reportWrap.className = "post-report";

		var reportButton = reportWrap.appendChild(document.createElement("button"));
		reportButton.type = "button";
		reportButton.className = "button post-report-button";
		reportButton.textContent = "Report post";

		var reportStatus = reportWrap.appendChild(document.createElement("div"));
		reportStatus.className = "post-report-status";
		reportStatus.setAttribute("role", "status");
		reportStatus.setAttribute("aria-live", "polite");

		var reportForm = reportWrap.appendChild(document.createElement("div"));
		reportForm.className = "post-report-form";
		reportForm.style.display = "none";

		var reportInput = reportForm.appendChild(document.createElement("input"));
		reportInput.type = "text";
		reportInput.maxLength = 255;
		reportInput.className = "post-report-reason";
		reportInput.placeholder = "Optional reason (max 255 characters)";
		reportInput.setAttribute("aria-label", "Reason for reporting this post");

		var reportSubmit = reportForm.appendChild(document.createElement("button"));
		reportSubmit.type = "button";
		reportSubmit.className = "button trybutton home-button post-report-submit";
		reportSubmit.textContent = "Send report";

		var reportCancel = reportForm.appendChild(document.createElement("button"));
		reportCancel.type = "button";
		reportCancel.className = "button post-report-cancel";
		reportCancel.textContent = "Cancel";

		function setReportStatus(message, isError) {
			reportStatus.textContent = message || "";
			reportStatus.className = "post-report-status" + (isError ? " error" : "");
		}

		reportButton.addEventListener("click", function () {
			if (!self.account.uKey) {
				setReportStatus("Log in to report posts.", true);
				return;
			}
			setReportStatus("", false);
			reportForm.style.display = "block";
			reportButton.style.display = "none";
			if (reportInput.focus) reportInput.focus();
		});

		reportCancel.addEventListener("click", function () {
			reportForm.style.display = "none";
			reportButton.style.display = "";
			setReportStatus("", false);
		});

		reportSubmit.addEventListener("click", function () {
			if (!self.account.uKey) {
				setReportStatus("Log in to report posts.", true);
				return;
			}
			reportSubmit.disabled = true;
			setReportStatus("Sending report...", false);
			self.account.reportPost(post.id, reportInput.value.trim(), function (err, data) {
				reportSubmit.disabled = false;
				if (err || !data || data.error) {
					setReportStatus(err || (data && data.error) || "Could not send report.", true);
					return;
				}
				reportForm.style.display = "none";
				reportButton.textContent = "Reported";
				reportButton.disabled = true;
				reportButton.style.display = "";
				setReportStatus("Thanks. This post has been hidden from search pending review.", false);
				setPostDocumentMeta(post, "noindex, nofollow");
			});
		});

		var related = article.appendChild(document.createElement("div"));
		related.className = "post-related";
		var relatedTitle = related.appendChild(document.createElement("h2"));
		relatedTitle.textContent = "More from AnonDraw";
		var relatedText = related.appendChild(document.createElement("p"));
		relatedText.textContent = "Explore more drawings shared by the AnonDraw community or open the free multiplayer canvas to create your own artwork.";
		var relatedLinks = related.appendChild(document.createElement("ul"));
		var links = [
			{ href: "/gallery", label: "Browse the public drawing gallery" },
			{ href: "/draw-online", label: "Draw online free in your browser" },
			{ href: "/draw-with-friends", label: "Draw with friends in a private room" },
			{ href: "/guides", label: "Drawing guides" }
		];
		for (var k = 0; k < links.length; k++) {
			var item = relatedLinks.appendChild(document.createElement("li"));
			var link = item.appendChild(document.createElement("a"));
			link.href = links[k].href;
			link.setAttribute("data-navigo", "");
			link.textContent = links[k].label;
		}

		if (self.router && typeof self.router.updatePageLinks === "function") self.router.updatePageLinks();
	});

	return container;
};
