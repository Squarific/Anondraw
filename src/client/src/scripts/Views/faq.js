Anondraw.prototype.bindFaqPage = function bindFaqPage (root) {
	if (!root || typeof root.querySelector !== "function") return root;
	var searchInput = root.querySelector(".faq-search-input");
	var results = root.querySelector(".faq-results");
	var empty = root.querySelector(".faq-empty");
	var chipNodes = typeof root.querySelectorAll === "function" ? Array.prototype.slice.call(root.querySelectorAll(".faq-chip")) : [];
	var questionNodes = typeof root.querySelectorAll === "function" ? Array.prototype.slice.call(root.querySelectorAll(".question-container")) : [];
	var toggleButtons = typeof root.querySelectorAll === "function" ? Array.prototype.slice.call(root.querySelectorAll(".faq-toggle-all")) : [];
	var expandAll = null;
	var collapseAll = null;
	for (var tb = 0; tb < toggleButtons.length; tb++) {
		var action = toggleButtons[tb].getAttribute("data-action");
		if (action === "expand") expandAll = toggleButtons[tb];
		else if (action === "collapse") collapseAll = toggleButtons[tb];
	}
	if (!expandAll) expandAll = toggleButtons[0] || null;
	if (!collapseAll) collapseAll = toggleButtons[1] || null;
	var entries = questionNodes.map(function (element) {
		var category = element.getAttribute("data-category") || "General";
		var question = element.querySelector ? element.querySelector(".question") : null;
		var answer = element.querySelector ? element.querySelector(".answer") : null;
		return {
			element: element,
			category: category,
			haystack: ((question ? question.textContent : "") + " " + (answer ? answer.textContent : "")).toLowerCase()
		};
	});
	var activeCategory = "";
	var totalLabel = entries.length + (entries.length === 1 ? " answer" : " answers");

	function updateResults (visible, filtered) {
		if (!results) return;
		results.textContent = filtered ? "Showing " + visible + " of " + totalLabel : totalLabel;
	}

	function applyFilters () {
		var query = String(searchInput && searchInput.value || "").replace(/^\s+|\s+$/g, "").toLowerCase();
		var terms = query ? query.split(/\s+/) : [];
		var visible = 0;
		for (var e = 0; e < entries.length; e++) {
			var entry = entries[e];
			var matchesCategory = !activeCategory || entry.category === activeCategory;
			var matchesQuery = true;
			for (var t = 0; t < terms.length; t++) {
				if (entry.haystack.indexOf(terms[t]) === -1) {
					matchesQuery = false;
					break;
				}
			}
			var show = matchesCategory && matchesQuery;
			entry.element.hidden = !show;
			if (entry.element.style) entry.element.style.display = show ? "" : "none";
			if (show) {
				visible++;
				if (terms.length) entry.element.open = true;
			} else {
				entry.element.open = false;
			}
		}
		var filtered = terms.length > 0 || activeCategory !== "";
		updateResults(visible, filtered);
		if (empty) empty.hidden = visible !== 0;
	}

	for (var ch = 0; ch < chipNodes.length; ch++) {
		(function (chip) {
			chip.addEventListener("click", function () {
				activeCategory = chip.getAttribute("data-category") || "";
				for (var c = 0; c < chipNodes.length; c++) {
					var isActive = (chipNodes[c].getAttribute("data-category") || "") === activeCategory;
					chipNodes[c].classList.toggle("is-active", isActive);
					chipNodes[c].setAttribute("aria-pressed", isActive ? "true" : "false");
				}
				applyFilters();
			});
		})(chipNodes[ch]);
	}

	if (searchInput) {
		searchInput.addEventListener("input", applyFilters);
		searchInput.addEventListener("search", applyFilters);
	}
	if (expandAll) {
		expandAll.addEventListener("click", function () {
			for (var e = 0; e < entries.length; e++) {
				if (!entries[e].element.hidden) entries[e].element.open = true;
			}
		});
	}
	if (collapseAll) {
		collapseAll.addEventListener("click", function () {
			for (var e = 0; e < entries.length; e++) {
				entries[e].element.open = false;
			}
		});
	}
	updateResults(entries.length, false);
	if (empty) empty.hidden = true;
	return root;
};

Anondraw.prototype.createFaqPage = function createFaqPage () {
	if (typeof this.tryAdoptPrerenderedPage === "function") {
		var adopted = this.tryAdoptPrerenderedPage("/faq");
		if (adopted) {
			var adoptedContainer = document.createElement("div");
			adoptedContainer.className = "seo-page-container";
			adoptedContainer.appendChild(adopted);
			this.bindFaqPage(adoptedContainer);
			return adoptedContainer;
		}
	}
	var container = document.createElement("div");
	container.className = "seo-page-container";

	var page = container.appendChild(document.createElement("div"));
	page.className = "seo-page faq-page";

	function createLink (href, label, className) {
		var link = document.createElement("a");
		link.setAttribute("href", href);
		link.setAttribute("data-navigo", "");
		link.setAttribute("rel", "noopener");
		if (className) link.className = className;
		link.textContent = label;
		return link;
	}

	var topbar = page.appendChild(document.createElement("header"));
	topbar.className = "seo-page-topbar";
	topbar.appendChild(createLink("/", "Anondraw", "logo"));

	var nav = topbar.appendChild(document.createElement("nav"));
	nav.className = "seo-page-nav";
	nav.setAttribute("aria-label", "Site links");
	var navLinks = [
		{ href: "/collab", label: "Draw now" },
		{ href: "/draw-online", label: "Draw online" },
		{ href: "/guides", label: "Guides" },
		{ href: "/gallery", label: "Gallery" },
		{ href: "/faq", label: "FAQ" },
		{ href: "/register", label: "Sign up", className: "button signup" }
	];
	for (var n = 0; n < navLinks.length; n++) {
		nav.appendChild(createLink(navLinks[n].href, navLinks[n].label, navLinks[n].className));
	}

	var main = page.appendChild(document.createElement("main"));
	main.className = "seo-main faq-main";

	var questions = (typeof SeoContent !== "undefined" && SeoContent.getFaqQuestions)
		? SeoContent.getFaqQuestions()
		: [];
	var categories = (typeof SeoContent !== "undefined" && typeof SeoContent.getFaqCategories === "function")
		? SeoContent.getFaqCategories()
		: [];

	var hero = main.appendChild(document.createElement("section"));
	hero.className = "faq-hero";

	var eyebrow = hero.appendChild(document.createElement("span"));
	eyebrow.className = "seo-eyebrow";
	eyebrow.textContent = "Help center";

	var heading = hero.appendChild(document.createElement("h1"));
	heading.textContent = "AnonDraw FAQ";

	var intro = hero.appendChild(document.createElement("p"));
	intro.className = "seo-lead";
	intro.textContent = "Answers about drawing online, multiplayer rooms, the drawing game, ink, reputation and accounts.";

	var search = hero.appendChild(document.createElement("label"));
	search.className = "faq-search";
	var searchIcon = search.appendChild(document.createElement("span"));
	searchIcon.className = "faq-search-icon";
	searchIcon.setAttribute("aria-hidden", "true");
	var searchInput = search.appendChild(document.createElement("input"));
	searchInput.type = "search";
	searchInput.className = "faq-search-input";
	searchInput.setAttribute("placeholder", "Search the FAQ...");
	searchInput.setAttribute("aria-label", "Search frequently asked questions");
	searchInput.setAttribute("autocomplete", "off");

	var heroMeta = hero.appendChild(document.createElement("ul"));
	heroMeta.className = "faq-hero-meta";
	function appendHeroMeta (value, label) {
		var item = heroMeta.appendChild(document.createElement("li"));
		if (value) {
			var strong = item.appendChild(document.createElement("strong"));
			strong.textContent = value;
		}
		item.appendChild(document.createTextNode(label));
	}
	appendHeroMeta(String(questions.length), " answers");
	appendHeroMeta(String(categories.length), " topics");
	appendHeroMeta("", "Free to use, no account needed");

	var toolbar = main.appendChild(document.createElement("div"));
	toolbar.className = "faq-toolbar";

	var chipRow = toolbar.appendChild(document.createElement("div"));
	chipRow.className = "faq-filter-row";
	chipRow.setAttribute("role", "group");
	chipRow.setAttribute("aria-label", "Filter questions by topic");

	function addChip (label, value, active, count) {
		var chip = document.createElement("button");
		chip.type = "button";
		chip.className = "faq-chip" + (active ? " is-active" : "");
		chip.setAttribute("data-category", value);
		chip.setAttribute("aria-pressed", active ? "true" : "false");
		chip.appendChild(document.createTextNode(label + " "));
		var countNode = chip.appendChild(document.createElement("span"));
		countNode.className = "faq-chip-count";
		countNode.textContent = String(count);
		chipRow.appendChild(chip);
		return chip;
	}

	addChip("All", "", true, questions.length);
	for (var c = 0; c < categories.length; c++) {
		addChip(categories[c].name, categories[c].name, false, categories[c].count);
	}

	var controls = toolbar.appendChild(document.createElement("div"));
	controls.className = "faq-list-controls";
	var results = controls.appendChild(document.createElement("span"));
	results.className = "faq-results";
	results.setAttribute("role", "status");
	results.setAttribute("aria-live", "polite");

	var expandAll = controls.appendChild(document.createElement("button"));
	expandAll.type = "button";
	expandAll.className = "faq-toggle-all";
	expandAll.textContent = "Expand all";

	var collapseAll = controls.appendChild(document.createElement("button"));
	collapseAll.type = "button";
	collapseAll.className = "faq-toggle-all";
	collapseAll.textContent = "Collapse all";

	var empty = main.appendChild(document.createElement("div"));
	empty.className = "faq-empty";
	empty.hidden = true;
	empty.textContent = "No answers match your search. Try a different keyword or browse another topic.";

	var faq = main.appendChild(document.createElement("div"));
	faq.className = "faqcard faq-list";

	for (var qKey = 0; qKey < questions.length; qKey++) {
		var item = questions[qKey];
		var category = item.category || "General";

		var question = faq.appendChild(document.createElement("details"));
		question.className = "question-container";
		question.setAttribute("data-category", category);
		if (qKey === 0) question.open = true;

		var summary = question.appendChild(document.createElement("summary"));
		summary.className = "faq-question";

		var summaryMain = summary.appendChild(document.createElement("span"));
		summaryMain.className = "faq-question-main";

		var categoryTag = summaryMain.appendChild(document.createElement("span"));
		categoryTag.className = "faq-question-category";
		categoryTag.textContent = category;

		var qhead = summaryMain.appendChild(document.createElement("h2"));
		qhead.className = "question";
		qhead.textContent = item.question;

		var toggleIcon = summary.appendChild(document.createElement("span"));
		toggleIcon.className = "faq-toggle-icon";
		toggleIcon.setAttribute("aria-hidden", "true");

		var qText = question.appendChild(document.createElement("div"));
		qText.className = "answer";

		var answerLines = String(item.answer || "").split("\n");
		for (var k = 0; k < answerLines.length; k++) {
			var answerLine = qText.appendChild(document.createElement("div"));
			answerLine.innerHTML = answerLines[k];
		}
	}

	var help = main.appendChild(document.createElement("section"));
	help.className = "faq-help";
	var helpCopy = help.appendChild(document.createElement("div"));
	helpCopy.className = "faq-help-copy";
	var helpHeading = helpCopy.appendChild(document.createElement("h2"));
	helpHeading.textContent = "Still need a hand?";
	var helpText = helpCopy.appendChild(document.createElement("p"));
	helpText.textContent = "Jump into the canvas to ask the community, browse step-by-step guides, or tell us what is missing from the FAQ.";
	var helpActions = help.appendChild(document.createElement("div"));
	helpActions.className = "faq-help-actions";
	helpActions.appendChild(createLink("/collab", "Open the canvas", "faq-button faq-button-primary"));
	helpActions.appendChild(createLink("/guides", "Browse guides", "faq-button faq-button-secondary"));
	helpActions.appendChild(createLink("/feedback", "Send feedback", "faq-button faq-button-secondary"));

	if (typeof SeoMarkup !== "undefined") {
		if (typeof SeoMarkup.renderRelated === "function") {
			var related = document.createElement("div");
			related.innerHTML = SeoMarkup.renderRelated([
				{ href: "/draw-online", label: "Draw online free", description: "Open the browser-based multiplayer paint pad." },
				{ href: "/draw-with-friends", label: "Draw with friends", description: "Create a private drawing room and invite friends." },
				{ href: "/drawing-game", label: "Play the drawing game", description: "Draw a word while other players guess." },
				{ href: "/collab", label: "Open the canvas", description: "Start drawing together in the public or private rooms." }
			], "Start drawing");
			while (related.firstChild) main.appendChild(related.firstChild);
		}

		if (typeof SeoMarkup.renderShareLinks === "function") {
			var share = document.createElement("div");
			share.innerHTML = SeoMarkup.renderShareLinks("https://www.anondraw.com/faq", "AnonDraw FAQ - drawing online, rooms, game and accounts");
			while (share.firstChild) main.appendChild(share.firstChild);
		}

		if (typeof SeoMarkup.renderFooter === "function") {
			var footer = document.createElement("div");
			footer.innerHTML = SeoMarkup.renderFooter();
			while (footer.firstChild) page.appendChild(footer.firstChild);
		}
	}

	this.bindFaqPage(container);
	return container;
};
