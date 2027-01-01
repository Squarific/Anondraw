Anondraw.prototype.createLandingPage = function createLandingPage (path) {
	var container = document.createElement("div");
	container.className = "seo-page-container";
	if (typeof SeoMarkup !== "undefined") {
		container.innerHTML = SeoMarkup.renderPageContent(path);
	}
	return container;
};
