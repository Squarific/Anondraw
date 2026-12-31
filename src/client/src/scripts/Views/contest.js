Anondraw.prototype.createContestFeed = function createContestFeed () {
	var self = this;
	var container = document.createElement("div");
	
	container.appendChild(this.createTopBar());

	var content = container.appendChild(document.createElement("div"));

	function clearContent () {
		while (content.firstChild) content.removeChild(content.firstChild);
	}

	function load () {
		clearContent();
		var loading = content.appendChild(document.createElement("div"));
		loading.className = "card contest-status-card";
		loading.setAttribute("role", "status");
		loading.appendChild(document.createTextNode("Loading contest..."));

		self.account.getContest(function (err, data) {
			clearContent();

			if (err || !data) {
				var errorCard = content.appendChild(document.createElement("div"));
				errorCard.className = "card contest-status-card error-state";
				errorCard.setAttribute("role", "alert");
				var errorText = errorCard.appendChild(document.createElement("p"));
				errorText.textContent = err || "Could not load the contest right now.";
				var actions = errorCard.appendChild(document.createElement("div"));
				actions.className = "state-actions";
				var retry = actions.appendChild(document.createElement("button"));
				retry.type = "button";
				retry.className = "button";
				retry.textContent = "Try again";
				retry.addEventListener("click", load);
				return;
			}

			content.appendChild(self.view.contest.createInfo.call(self, data.contest));

			var winners = data.winners || [];
			for (var k = 0; k < winners.length; k++) {
				content.appendChild(self.view.contest.createWinners.call(self, winners[k]));
			}
		});
	}

	load();
	return container;
};

Anondraw.prototype.view.contest = {};

Anondraw.prototype.view.contest.formatDate = function formatContestDate (value) {
	var months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
	var date = new Date(value);
	if (isNaN(date.getTime())) return "Unknown";
	return months[date.getUTCMonth()] + " " + date.getUTCDate() + ", " + date.getUTCFullYear();
};

Anondraw.prototype.view.contest.createTutorial = function createTutorial () {
	var steps = [{
		image: "tool.png",
		text: "Use the select tool."
	}, {
		image: "select.png",
		text: "Select drawing."
	}, {
		image: "options.png",
		text: "Click 'Enter the contest'"
	}, {
		image: "details.png",
		text: "Enter your teams details."
	}];
	
	var div = document.createElement("div");
	div.className = "contest-tutorial";

	for (var k = 0; k < steps.length; k++) {
		var p = div.appendChild(document.createElement("p"));
		p.className = "feature-text";
	
		var img = p.appendChild(document.createElement("img"));
		img.src = "images/contesttutorial/" + steps[k].image;
		img.alt = "";

		p.appendChild(document.createTextNode(steps[k].text));
	}
	
	return div;
};

Anondraw.prototype.view.contest.createInfo = function createContestInfo (contest) {
	var feature = document.createElement("div");
	feature.className = "feature-container contest-info";
	
	var div = feature.appendChild(document.createElement("div"));
	div.className = "feature-text-container";
	
	var h2 = div.appendChild(document.createElement("h2"));
	h2.appendChild(document.createTextNode("Monthly Collab Contest"));
	
	var p = div.appendChild(document.createElement("p"));
	p.className = "feature-text";
	p.appendChild(document.createTextNode("The first of each month we will announce a theme. Anyone can use the collab tool to create a drawing for the given theme, either solo or with registered teammates and external guests. On the 22nd of each month the voting period starts, and on the 28th the winners are announced."));
	
	var p = div.appendChild(document.createElement("p"));
	p.className = "feature-text";
	p.appendChild(document.createTextNode("All registered users will be able to vote, except on their own drawing, weighted with their reputation."));
	
	var h2 = div.appendChild(document.createElement("h2"));
	h2.appendChild(document.createTextNode("How to enter"));
	
	div.appendChild(this.view.contest.createTutorial.call(this));
	
	var h2 = div.appendChild(document.createElement("h2"));
	h2.appendChild(document.createTextNode("Current theme"));
	
	div.appendChild(document.createElement("br"));

	if (!contest) {
		var noContest = div.appendChild(document.createElement("p"));
		noContest.className = "feature-text";
		noContest.appendChild(document.createTextNode("No contest is available right now."));
		return feature;
	}

	var p = div.appendChild(document.createElement("p"));
	p.className = "feature-text";
	p.appendChild(document.createTextNode("This month's theme is: "));
	
	var strong = p.appendChild(document.createElement("strong"));
	strong.appendChild(document.createTextNode(contest.theme));
	
	p.appendChild(document.createElement("br"));
	
	var statusText = "";
	if (contest.phase === "entry") {
		statusText = "Submission period ends: " + this.view.contest.formatDate(contest.entryEnd) + " (UTC)";
	} else if (contest.phase === "voting") {
		statusText = "Voting is open until: " + this.view.contest.formatDate(contest.votingEnd) + " (UTC)";
	} else if (contest.phase === "finalized") {
		statusText = "Voting has ended. Winners are announced below.";
	} else if (contest.phase === "ended") {
		statusText = "Voting has ended. Winners will be announced shortly.";
	} else if (contest.phase === "between") {
		statusText = "Voting starts: " + this.view.contest.formatDate(contest.votingStart) + " (UTC)";
	} else {
		statusText = "Contest starts: " + this.view.contest.formatDate(contest.entryStart) + " (UTC)";
	}

	p.appendChild(document.createTextNode(statusText));

	if (contest.phase === "entry" || contest.phase === "voting") {
		var actions = div.appendChild(document.createElement("div"));
		actions.className = "contest-actions";

		if (contest.phase === "entry") {
			var joinButton = actions.appendChild(document.createElement("a"));
			joinButton.className = "button trybutton";
			joinButton.appendChild(document.createTextNode("Enter this month's contest in the collab tool"));
			joinButton.href = "/collab";
			joinButton.setAttribute("data-navigo", "");
		}

		if (contest.phase === "voting") {
			var voteButton = actions.appendChild(document.createElement("a"));
			voteButton.className = "button secondary";
			voteButton.appendChild(document.createTextNode("Vote for this month's entries"));
			voteButton.href = "/vote";
			voteButton.setAttribute("data-navigo", "");
		}
	}
	
	return feature;
};

Anondraw.prototype.view.contest.createWinners = function contestCreateWinners (winners) {
	var feature = document.createElement("div");
	feature.className = "feature-container";
	
	var div = feature.appendChild(document.createElement("div"));
	div.className = "feature-text-container winners-container";
	
	var months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
	var title = months[winners.month - 1] + " " + winners.year + " Winners";

	var h2 = div.appendChild(document.createElement("h2"));
	h2.appendChild(document.createTextNode(title));
	
	div.appendChild(this.view.contest.createPodium.call(this, winners.teams || []));
	
	var allButton = div.appendChild(document.createElement("a"));
	allButton.className = "button secondary";
	allButton.appendChild(document.createTextNode("See all entries for " + months[winners.month - 1] + " " + winners.year));
	allButton.href = "/allentries/" + winners.month + "/" + winners.year;
	allButton.setAttribute("data-navigo", "");
	
	return feature;
};


Anondraw.prototype.view.contest.createPodium = function createPodium (teams) {
	var podium = document.createElement("div");
	podium.className = "podium";
	
	for (var k = 0; k < teams.length; k++) {
		podium.appendChild(this.view.contest.createWinner.call(this, k + 1, teams[k]));
	}
	
	return podium;
};

Anondraw.prototype.view.contest.createWinner = function createWinner (place, team) {
	var container = document.createElement("div");
	container.className = "team";
	
	var classes = ["first", "second", "third"];
	var className = classes[Math.min(place, classes.length) - 1];
	
	var bigger = container.appendChild(document.createElement("a"));
	bigger.href = this.getUserImageUrl(team.image);
	bigger.target = "_blank";
	bigger.rel = "noopener noreferrer";

	var img = bigger.appendChild(document.createElement("img"));
	img.src = this.getUserImageUrl(team.image);
	img.alt = team.name ? team.name + " contest entry" : "Contest entry";
	img.className = className;
	
	var podiumPiece = container.appendChild(document.createElement("div"));
	podiumPiece.className = "piece " + className;
	podiumPiece.appendChild(document.createTextNode(place.toString()));
	
	var name = container.appendChild(document.createElement("span"));
	name.appendChild(document.createTextNode(team.name || ""));
	name.className = "name";
	
	var members = team.members || [];
	for (var k = 0; k < members.length; k++) {
		var name = container.appendChild(document.createElement("a"));
		var last = k == (members.length - 1);
		name.appendChild(document.createTextNode(members[k].name + (last ? "" : ", ")));
		name.className = "member";
		
		if (members[k].social && /^https?:\/\//i.test(members[k].social)) {
			name.href = members[k].social;
			name.target = "_blank";
			name.rel = "noopener noreferrer";
		}
	}
	
	return container;
};
