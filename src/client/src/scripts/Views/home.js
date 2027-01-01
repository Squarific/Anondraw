Anondraw.prototype.createHome = function createHome () {
	var homeData = (typeof SeoContent !== "undefined" && SeoContent.HOME) ? SeoContent.HOME : null;
	var container = document.createElement("div");
	container.className = "home-page";

	container.appendChild(this.createTopBar());

	var main = container.appendChild(document.createElement("main"));
	main.className = "home-main";

	/*
		Hero
	*/
	var hero = main.appendChild(document.createElement("section"));
	hero.className = "home-hero";
	hero.setAttribute("aria-labelledby", "home-hero-title");

	var heroContent = hero.appendChild(document.createElement("div"));
	heroContent.className = "home-hero-content";

	var eyebrow = heroContent.appendChild(document.createElement("span"));
	eyebrow.className = "home-eyebrow";
	eyebrow.textContent = homeData ? homeData.eyebrow : "Free multiplayer drawing";

	var title = heroContent.appendChild(document.createElement("h1"));
	title.id = "home-hero-title";
	title.textContent = homeData ? homeData.heading : "Draw together on an infinite canvas";

	var lead = heroContent.appendChild(document.createElement("p"));
	lead.className = "home-hero-lead";
	lead.textContent = homeData ? homeData.lead : "Sketch with friends, join a public room full of strangers, or play a quick drawing game. No registration needed to start.";

	var heroActions = heroContent.appendChild(document.createElement("div"));
	heroActions.className = "home-hero-actions";

	var startButton = heroActions.appendChild(document.createElement("a"));
	startButton.className = "button trybutton home-button";
	startButton.appendChild(document.createTextNode("Start drawing free"));
	startButton.href = "/collab";
	startButton.setAttribute("data-navigo", "");

	var registerButton = heroActions.appendChild(document.createElement("a"));
	registerButton.className = "button home-button home-button-secondary";
	registerButton.appendChild(document.createTextNode("Create an account"));
	registerButton.href = "/register";
	registerButton.setAttribute("data-navigo", "");

	var meta = heroContent.appendChild(document.createElement("ul"));
	meta.className = "home-hero-meta";
	var metaItems = homeData ? homeData.meta : [
		"No registration required",
		"Public and private rooms",
		"Desktop, tablet and mobile"
	];
	for (var m = 0; m < metaItems.length; m++) {
		var metaItem = meta.appendChild(document.createElement("li"));
		metaItem.textContent = metaItems[m];
	}

	var gallery = hero.appendChild(document.createElement("figure"));
	gallery.className = "home-hero-gallery";

	if (typeof ResponsiveImages !== "undefined") {
		ResponsiveImages.appendHero(document, gallery);
	} else {
		var headerImage = gallery.appendChild(document.createElement("img"));
		headerImage.src = "images/header.png";
		headerImage.alt = "A collage of colourful drawings created by the Anondraw community";
		headerImage.loading = "eager";
	}

	/*
		Features
	*/
	var featuresSection = main.appendChild(document.createElement("section"));
	featuresSection.className = "home-section";
	featuresSection.setAttribute("aria-labelledby", "home-features-title");

	var featuresHead = featuresSection.appendChild(document.createElement("div"));
	featuresHead.className = "home-section-head";

	var featuresTitle = featuresHead.appendChild(document.createElement("h2"));
	featuresTitle.id = "home-features-title";
	featuresTitle.textContent = "Everything you need to create together";

	var featuresLead = featuresHead.appendChild(document.createElement("p"));
	featuresLead.textContent = "Anondraw is a shared canvas built for collaboration, feedback and showing off your work.";

	var featureGrid = featuresSection.appendChild(document.createElement("div"));
	featureGrid.className = "home-feature-grid";

	var profiles = [1, 15981, 16684, 18070, 17603, 12575, 5866, 87, 14344, 18145, 16973, 7833, 3753, 11290, 18041, 4734, 5036, 17988, 15503, 17966, 12238, 17901, 17940, 25918];

	var featureData = homeData ? homeData.features : [{
		image: "images/features/collaborate.png",
		alt: "The Anondraw collaboration canvas with drawing tools and a shared artwork",
		title: "Collaboration without limits",
		text: "Create stunning imagery together. Claim your spot on an infinite public canvas or open a private room for you and your team.",
		linkText: "Open the canvas",
		linkHref: "/collab"
	}, {
		image: "images/features/social.png",
		alt: "Sharing drawings and updates with the Anondraw community",
		title: "Socialize and share",
		text: "Share your art and status updates with your network, or post a drawing directly from the collaboration canvas.",
		linkText: "Join the community",
		linkHref: "/register"
	}, {
		image: "images/features/profile.png",
		alt: "An artist portfolio page showcasing drawings",
		title: "Build your portfolio",
		text: "Show everyone what you can make. Your profile collects your drawings over time, so your portfolio grows as you create.",
		linkText: "Visit a random portfolio",
		linkHref: "/profile/" + profiles[Math.floor(Math.random() * profiles.length)]
	}];

	for (var f = 0; f < featureData.length; f++) {
		var feature = featureData[f];
		var card = featureGrid.appendChild(document.createElement("article"));
		card.className = "home-feature-card";

		if (typeof ResponsiveImages !== "undefined") {
			ResponsiveImages.appendFeature(document, card, feature);
		} else {
			var featureImage = card.appendChild(document.createElement("img"));
			featureImage.src = feature.image;
			featureImage.alt = feature.alt;
			featureImage.loading = "lazy";
		}

		var featureTitle = card.appendChild(document.createElement("h3"));
		featureTitle.textContent = feature.title;

		var featureText = card.appendChild(document.createElement("p"));
		featureText.textContent = feature.text;

		var featureLink = card.appendChild(document.createElement("a"));
		featureLink.className = "home-feature-link";
		featureLink.textContent = feature.linkText;
		featureLink.href = feature.linkHref;
		featureLink.setAttribute("data-navigo", "");
	}

	/*
		Highlights
	*/
	var highlights = main.appendChild(document.createElement("section"));
	highlights.className = "home-highlights";
	highlights.setAttribute("aria-label", "Ways to use Anondraw");

	var highlightData = homeData ? homeData.highlights : [{
		icon: "fa-globe",
		title: "Public canvas",
		text: "Jump into a public room and add your mark to the shared infinite canvas.",
		href: "/collab"
	}, {
		icon: "fa-gamepad",
		title: "Drawing game",
		text: "Take turns drawing prompts while everyone else tries to guess the word.",
		href: "/drawing-game"
	}, {
		icon: "fa-picture-o",
		title: "Community gallery",
		text: "Browse finished drawings, artist updates and contest entries.",
		href: "/gallery"
	}];

	for (var h = 0; h < highlightData.length; h++) {
		var highlight = highlightData[h];
		var highlightLink = highlights.appendChild(document.createElement("a"));
		highlightLink.className = "home-highlight";
		highlightLink.href = highlight.href;
		highlightLink.setAttribute("data-navigo", "");

		var highlightIcon = highlightLink.appendChild(document.createElement("span"));
		highlightIcon.className = "home-highlight-icon";
		var icon = highlightIcon.appendChild(document.createElement("i"));
		icon.className = "fa " + highlight.icon;
		icon.setAttribute("aria-hidden", "true");

		var highlightBody = highlightLink.appendChild(document.createElement("span"));
		highlightBody.className = "home-highlight-body";

		var highlightTitle = highlightBody.appendChild(document.createElement("strong"));
		highlightTitle.textContent = highlight.title;

		var highlightText = highlightBody.appendChild(document.createElement("span"));
		highlightText.textContent = highlight.text;
	}

	/*
		Expanded SEO content and related links
	*/
	if (typeof SeoContent !== "undefined" && SeoContent.HOME_SECTIONS && SeoContent.HOME_SECTIONS.length) {
		var info = main.appendChild(document.createElement("section"));
		info.className = "home-section home-info-sections";
		for (var s = 0; s < SeoContent.HOME_SECTIONS.length; s++) {
			var infoData = SeoContent.HOME_SECTIONS[s];
			var infoCard = info.appendChild(document.createElement("article"));
			infoCard.className = "home-info-section";
			var infoTitle = infoCard.appendChild(document.createElement("h2"));
			infoTitle.textContent = infoData.heading;
			var infoParagraphs = infoData.paragraphs || [];
			for (var ip = 0; ip < infoParagraphs.length; ip++) {
				var infoParagraph = infoCard.appendChild(document.createElement("p"));
				infoParagraph.textContent = infoParagraphs[ip];
			}
			if (infoData.bullets && infoData.bullets.length) {
				var infoList = infoCard.appendChild(document.createElement("ul"));
				for (var ib = 0; ib < infoData.bullets.length; ib++) {
					var infoItem = infoList.appendChild(document.createElement("li"));
					infoItem.textContent = infoData.bullets[ib];
				}
			}
		}
	}

	if (typeof SeoMarkup !== "undefined") {
		var relatedWrap = document.createElement("div");
		relatedWrap.innerHTML = SeoMarkup.renderRelated([
			{ href: "/draw-online", label: "Draw online free", description: "Use the browser-based online drawing pad." },
			{ href: "/draw-with-friends", label: "Draw with friends", description: "Create a private drawing room and share the invite link." },
			{ href: "/drawing-game", label: "Play the drawing game", description: "Take turns drawing prompts while others guess." },
			{ href: "/guides", label: "Drawing guides", description: "Step-by-step guides for drawing online with friends." },
			{ href: "/faq", label: "Read the FAQ", description: "Learn about tools, rooms, ink and reputation." }
		], "Explore AnonDraw");
		while (relatedWrap.firstChild) main.appendChild(relatedWrap.firstChild);
	}

	/*
		Bottom call to action
	*/
	var cta = main.appendChild(document.createElement("section"));
	cta.className = "home-cta";
	cta.setAttribute("aria-labelledby", "home-cta-title");

	var ctaTitle = cta.appendChild(document.createElement("h2"));
	ctaTitle.id = "home-cta-title";
	ctaTitle.textContent = "Ready to make something together?";

	var ctaText = cta.appendChild(document.createElement("p"));
	ctaText.textContent = "Jump onto the shared canvas and see what everyone is making right now.";

	var ctaActions = cta.appendChild(document.createElement("div"));
	ctaActions.className = "home-cta-actions";

	var ctaStart = ctaActions.appendChild(document.createElement("a"));
	ctaStart.className = "button trybutton home-button";
	ctaStart.appendChild(document.createTextNode("Start drawing"));
	ctaStart.href = "/collab";
	ctaStart.setAttribute("data-navigo", "");

	var ctaFaq = ctaActions.appendChild(document.createElement("a"));
	ctaFaq.className = "button home-button home-button-secondary";
	ctaFaq.appendChild(document.createTextNode("Read the FAQ"));
	ctaFaq.href = "/faq";
	ctaFaq.setAttribute("data-navigo", "");

	if (typeof ShareLinks !== "undefined" && ShareLinks && typeof ShareLinks.createRow === "function") {
		main.appendChild(ShareLinks.createRow({
			url: ShareLinks.absoluteUrl("/"),
			text: "AnonDraw - Draw online on an infinite multiplayer canvas",
			className: "home-share",
			shareEvent: "home"
		}));
	}

	if (typeof SeoMarkup !== "undefined" && SeoMarkup && typeof SeoMarkup.renderFooter === "function") {
		var footerHost = document.createElement("div");
		footerHost.innerHTML = SeoMarkup.renderFooter();
		while (footerHost.firstChild) container.appendChild(footerHost.firstChild);
	}

	return container;
};
