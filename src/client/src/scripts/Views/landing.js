Anondraw.prototype.createLandingPage = function createLandingPage (path) {
	var container = document.createElement("div");
	container.className = "seo-page-container";
	if (typeof this.tryAdoptPrerenderedPage === "function") {
		var adopted = this.tryAdoptPrerenderedPage(path);
		if (adopted) {
			container.appendChild(adopted);
			return container;
		}
	}
	if (typeof SeoMarkup !== "undefined") {
		container.innerHTML = SeoMarkup.renderPageContent(path);
	}
	return container;
};
