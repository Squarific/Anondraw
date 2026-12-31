var UserProfileLink = {
	url: function (userId) {
		return "/profile/" + encodeURIComponent(userId);
	},

	create: function (userId, displayName, router, className) {
		var profileUrl = this.url(userId);
		var link = document.createElement("a");
		link.className = className || "profile-link";
		link.href = profileUrl;
		link.title = "Open profile";
		link.setAttribute("aria-label", "Open profile for " + (displayName || ("User " + userId)));
		link.addEventListener("click", function (event) {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
			if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
			if (!router || typeof router.navigate !== "function") return;
			if (event && typeof event.preventDefault === "function") event.preventDefault();
			router.navigate(profileUrl);
		});
		return link;
	}
};
