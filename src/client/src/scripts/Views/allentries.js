Anondraw.prototype.createAllEntriesPage = function createAllEntriesPage (params) {
	var self = this;
	var container = document.createElement("div");
	
	container.appendChild(this.createTopBar());
	
	var content = container.appendChild(document.createElement("div"));

	function loadEntries () {
		while (content.firstChild) content.removeChild(content.firstChild);
		var messages = content.appendChild(document.createElement("div"));
		messages.className = "card contest-status-card";
		messages.setAttribute("role", "status");
		messages.setAttribute("aria-busy", "true");
		var loading = messages.appendChild(document.createElement("span"));
		loading.className = "loading-state";
		loading.textContent = "Loading contest entries...";
		
		self.account.getAllEntries(params, function (err, data) {
			while (content.firstChild) content.removeChild(content.firstChild);
			self.view.allentries.createContestEntries.call(self, content, params, err, data, loadEntries);
		});
	}

	loadEntries();
	return container;
};

Anondraw.prototype.view.allentries = {};

/*
	Needs to be bound to anondraw before calling
*/
Anondraw.prototype.view.allentries.createContestEntries = function createContestEntries (container, params, err, data, retry) {
	var info = container.appendChild(document.createElement("div"));
	info.className = "card contest-status-card";

	if (err || !data || !Array.isArray(data.entries)) {
		info.classList.add("error-state");
		info.setAttribute("role", "alert");
		var errorText = info.appendChild(document.createElement("p"));
		errorText.textContent = err || "Could not load contest entries.";
		if (typeof retry === "function") {
			var actions = info.appendChild(document.createElement("div"));
			actions.className = "state-actions";
			var retryButton = actions.appendChild(document.createElement("button"));
			retryButton.type = "button";
			retryButton.className = "button";
			retryButton.textContent = "Try again";
			retryButton.addEventListener("click", retry);
		}
		return;
	}
	
	var months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
	var monthName = months[params.month - 1] || params.month;
	info.appendChild(document.createTextNode("These were all the entries for " + monthName + " " + params.year));

	if (typeof Seo !== "undefined" && Seo && typeof Seo.setPath === "function" && typeof location !== "undefined") {
		Seo.setPath(location.pathname);
	}

	if (typeof ShareLinks !== "undefined" && ShareLinks && typeof ShareLinks.createRow === "function") {
		info.appendChild(ShareLinks.createRow({
			url: ShareLinks.absoluteUrl("/allentries/" + encodeURIComponent(params.month) + "/" + encodeURIComponent(params.year)),
			text: "Check out the " + monthName + " " + params.year + " AnonDraw drawing contest entries",
			className: "allentries-share",
			shareEvent: "contest"
		}));
	}
	
	var entriesDom = container.appendChild(document.createElement("div"));
	entriesDom.classList.add("entries");

	if (!data.entries.length) {
		var empty = entriesDom.appendChild(document.createElement("div"));
		empty.className = "empty-state contest-status-card";
		empty.textContent = "No contest entries were submitted for " + monthName + " " + params.year + ".";
		return;
	}
	
	for (var k = 0; k < data.entries.length; k++) {
		entriesDom.appendChild(this.view.allentries.createEntry.call(this, data.entries[k]));
	}
};

/*
	Needs to be bound to anondraw before calling
*/
Anondraw.prototype.view.allentries.createEntry = function createEntry (entry) {
	var story = document.createElement("div");
	story.className = "story entry";
	
	var imageContainer = story.appendChild(document.createElement("div"));
	imageContainer.className = "imagecontainer";
	
	var a = imageContainer.appendChild(document.createElement("a"));
	a.href = this.getUserImageUrl(entry.image);
	a.target = "_blank";
	a.rel = "noopener noreferrer";
	
	var entryMembers = entry.members || [];
	var memberNames = [];
	for (var m = 0; m < entryMembers.length; m++) {
		if (entryMembers[m] && entryMembers[m].name) memberNames.push(entryMembers[m].name);
	}
	var image = a.appendChild(document.createElement("img"));
	image.src = this.getUserImageUrl(entry.image);
	var entryLabel = entry.name || memberNames.join(", ");
	image.alt = entryLabel ? "Contest entry: " + entryLabel : "Contest entry";
	image.loading = "lazy";
	
	var members = story.appendChild(document.createElement("span"));
	if (entry.rank) members.appendChild(document.createTextNode("#" + entry.rank + " "));
	
	for (var k = 0; k < entryMembers.length; k++) {
		var member = entryMembers[k] || {};
		var last = k == (entryMembers.length - 1);
		var memberText = (member.name || (member.userId ? "User " + member.userId : "Unnamed artist")) + (last ? "" : ", ");
		var memberNode;
		if (member.userId) {
			memberNode = members.appendChild(document.createElement("a"));
			memberNode.href = "/profile/" + encodeURIComponent(member.userId);
			memberNode.setAttribute("data-navigo", "");
			memberNode.className = "member";
			memberNode.appendChild(document.createTextNode(memberText));
		} else if (member.social && /^https?:\/\//i.test(member.social)) {
			memberNode = members.appendChild(document.createElement("a"));
			memberNode.href = member.social;
			memberNode.target = "_blank";
			memberNode.rel = "noopener noreferrer";
			memberNode.className = "member";
			memberNode.appendChild(document.createTextNode(memberText));
		} else {
			memberNode = members.appendChild(document.createElement("span"));
			memberNode.className = "member";
			memberNode.appendChild(document.createTextNode(memberText));
		}
	}
	
	return story;
};
