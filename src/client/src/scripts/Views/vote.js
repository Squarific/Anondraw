Anondraw.prototype.createVotePage = function createVotePage () {
	var container = document.createElement("div");
	
	container.appendChild(this.createTopBar());
	
	var content = container.appendChild(document.createElement("div"));
	
	var messages = content.appendChild(document.createElement("div"));
	messages.className = "card contest-status-card";
	messages.setAttribute("role", "status");
	messages.setAttribute("aria-busy", "true");
	var loading = messages.appendChild(document.createElement("span"));
	loading.className = "loading-state";
	loading.textContent = "Loading contest entries...";
	
	this.account.getContestEntries(this.view.createContestEntries.bind(this, content));
	
	return container;
};

/*
	Needs to be bound to anondraw before calling
*/
Anondraw.prototype.view.createContestEntries = function createContestEntries (container, err, data) {
	while (container.firstChild) container.removeChild(container.firstChild);
	
	var info = container.appendChild(document.createElement("div"));
	info.className = "card contest-status-card";

	if (err || !data || !Array.isArray(data.entries)) {
		info.classList.add("error-state");
		info.setAttribute("role", "alert");
		var errorText = info.appendChild(document.createElement("p"));
		errorText.textContent = err || "Could not load contest entries.";
		if (this.router && typeof this.router.navigate === "function") {
			var retryActions = info.appendChild(document.createElement("div"));
			retryActions.className = "state-actions";
			var retry = retryActions.appendChild(document.createElement("button"));
			retry.type = "button";
			retry.className = "button";
			retry.textContent = "Try again";
			var router = this.router;
			retry.addEventListener("click", function () { router.navigate("/vote"); });
		}
		return;
	}
	
	info.appendChild(document.createTextNode("These are the images you have not yet voted for. You can upvote as many images as you'd like. You can only upvote every image once. Your vote will be weighted with your reputation."));

	var status = container.appendChild(document.createElement("div"));
	status.className = "status-message";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var entriesDom = container.appendChild(document.createElement("div"));
	entriesDom.classList.add("entries");

	if (!data.entries.length) {
		var empty = entriesDom.appendChild(document.createElement("div"));
		empty.className = "empty-state contest-status-card";
		empty.textContent = "No entries are waiting for your vote right now.";
		return;
	}

	var self = this;
	for (var k = 0; k < data.entries.length; k++) {
		entriesDom.appendChild(this.view.createEntry.call(this, data.entries[k], function () {
			status.className = "status-message success";
			status.textContent = "Your vote was recorded.";
			if (!entriesDom.querySelector || !entriesDom.querySelector(".story")) {
				while (entriesDom.firstChild) entriesDom.removeChild(entriesDom.firstChild);
				var emptyAfter = entriesDom.appendChild(document.createElement("div"));
				emptyAfter.className = "empty-state contest-status-card";
				emptyAfter.textContent = "You have voted on every available entry.";
			}
		}));
	}
};

/*
	Needs to be bound to anondraw before calling
*/
Anondraw.prototype.view.createEntry = function createEntry (entry, onVoted) {
	var story = document.createElement("div");
	story.className = "story entry";
	
	var error = story.appendChild(document.createElement("div"));
	error.classList.add("status");
	error.setAttribute("role", "alert");
	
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
	
	var voteButton = story.appendChild(document.createElement("button"));
	voteButton.type = "button";
	voteButton.className = "button secondary vote";
	voteButton.appendChild(document.createTextNode("Vote for this image"));
	voteButton.addEventListener("click", function () {
		if (voteButton.disabled) return;
		while (error.firstChild) error.removeChild(error.firstChild);
		story.classList.add("disabled");
		voteButton.disabled = true;
		voteButton.textContent = "Voting...";

		this.account.vote(entry.image, function (err) {
			if (err) {
				story.classList.remove("disabled");
				voteButton.disabled = false;
				voteButton.textContent = "Vote for this image";
				error.appendChild(document.createTextNode(err || "Could not record your vote. Please try again."));
				return;
			}
			
			if (story.parentNode) story.parentNode.removeChild(story);
			if (typeof onVoted === "function") onVoted();
		});
	}.bind(this));
	
	return story;
};
