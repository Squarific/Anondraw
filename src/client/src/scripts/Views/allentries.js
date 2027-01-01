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
	
	var image = a.appendChild(document.createElement("img"));
	image.src = this.getUserImageUrl(entry.image);
	image.alt = entry.name ? "Contest entry: " + entry.name : "Contest entry";
	image.loading = "lazy";
	
	var members = story.appendChild(document.createElement("span"));
	if (entry.rank) members.appendChild(document.createTextNode("#" + entry.rank + " "));
	
	for (var k = 0; k < entry.members.length; k++) {
		var name = members.appendChild(document.createElement("a"));
		var last = k == (entry.members.length - 1);
		name.appendChild(document.createTextNode(entry.members[k].name + (last ? "" : ", ")));
		name.className = "member";
		
		if (entry.members[k].social && /^https?:\/\//i.test(entry.members[k].social)) {
			name.href = entry.members[k].social;
			name.target = "_blank";
			name.rel = "noopener noreferrer";
		}
	}
	
	return story;
};
