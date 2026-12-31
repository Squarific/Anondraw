Anondraw.prototype.createUserSearchPage = function createUserSearchPage () {
	var self = this;
	var container = document.createElement("div");
	container.className = "user-search-page-container";

	container.appendChild(this.createTopBar());

	var content = container.appendChild(document.createElement("div"));
	content.className = "user-search-page";

	var header = content.appendChild(document.createElement("div"));
	header.className = "user-search-header";

	var title = header.appendChild(document.createElement("h1"));
	title.textContent = "Search users";

	var lead = header.appendChild(document.createElement("p"));
	lead.textContent = "Find players by username, or browse the community sorted by reputation.";

	var form = content.appendChild(document.createElement("form"));
	form.className = "user-search-form";
	form.setAttribute("role", "search");

	var input = form.appendChild(document.createElement("input"));
	input.type = "search";
	input.className = "user-search-input";
	input.placeholder = "Search users by name...";
	input.setAttribute("aria-label", "Search users by name");
	input.autocomplete = "off";
	input.maxLength = 64;

	var button = form.appendChild(document.createElement("button"));
	button.type = "submit";
	button.className = "user-search-button";
	button.textContent = "Search";

	var status = content.appendChild(document.createElement("div"));
	status.className = "user-search-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var panel = content.appendChild(document.createElement("div"));
	panel.className = "user-search-panel";

	var resultsTitle = panel.appendChild(document.createElement("h2"));
	resultsTitle.className = "user-search-results-title";

	var resultsSubtitle = panel.appendChild(document.createElement("p"));
	resultsSubtitle.className = "user-search-results-subtitle";

	var list = panel.appendChild(document.createElement("ul"));
	list.className = "user-search-list";
	list.setAttribute("aria-label", "Users");

	var searchTimer = null;
	var requestId = 0;

	function setStatus (message, isError) {
		status.textContent = message || "";
		status.className = "user-search-status" + (isError ? " error" : "");
	}

	function clearList () {
		while (list.firstChild) list.removeChild(list.firstChild);
	}

	function renderUsers (users, query) {
		clearList();
		if (!users.length) {
			resultsSubtitle.textContent = query ? "No users matched your search." : "No users found.";
			return;
		}

		resultsSubtitle.textContent = query
			? users.length + " user" + (users.length === 1 ? "" : "s") + " found, sorted by relevance and reputation."
			: "Top " + users.length + " users, sorted from highest to lowest reputation.";

		for (var k = 0; k < users.length; k++) {
			var user = users[k];
			if (!user || user.id == null) continue;

			var item = list.appendChild(document.createElement("li"));
			item.className = "user-search-item";

			var rank = item.appendChild(document.createElement("span"));
			rank.className = "user-search-rank";
			rank.textContent = "#" + (k + 1);

			var avatar = item.appendChild(document.createElement("span"));
			avatar.className = "user-search-avatar fa fa-user";
			avatar.setAttribute("aria-hidden", "true");

			var link = item.appendChild(document.createElement("a"));
			link.className = "user-search-name";
			link.href = "/profile/" + encodeURIComponent(user.id);
			link.setAttribute("data-navigo", "");
			link.textContent = user.last_username || ("User " + user.id);

			var rep = item.appendChild(document.createElement("span"));
			rep.className = "user-search-reputation";
			var reputation = Number(user.reputation) || 0;
			rep.textContent = reputation.toLocaleString() + " R";
			rep.title = "Reputation";
		}

		if (self.router && self.router.updatePageLinks) self.router.updatePageLinks();
	}

	function runSearch (immediate) {
		clearTimeout(searchTimer);
		var query = input.value.trim();
		var id = ++requestId;

		if (query.length === 1) {
			clearList();
			resultsTitle.textContent = "Search users";
			resultsSubtitle.textContent = "Type at least 2 characters to search for a user by name.";
			setStatus("", false);
			return;
		}

		function execute () {
			if (id !== requestId) return;
			setStatus("Loading users...", false);
			if (query) {
				resultsTitle.textContent = "Search results";
			} else {
				resultsTitle.textContent = "Top users by reputation";
			}

			self.account.searchUsers(query, function (err, data) {
				if (id !== requestId) return;
				if (err || !data) {
					clearList();
					resultsSubtitle.textContent = "";
					setStatus(err || "Could not load users.", true);
					return;
				}

				setStatus("", false);
				renderUsers(Array.isArray(data.users) ? data.users : [], query);
			}, 25);
		}

		if (immediate || !query) {
			execute();
		} else {
			searchTimer = setTimeout(execute, 250);
		}
	}

	input.addEventListener("input", function () {
		runSearch(false);
	});
	form.addEventListener("submit", function (event) {
		event.preventDefault();
		runSearch(true);
	});

	runSearch(true);
	return container;
};
