var FEEDBACK_CATEGORY_OPTIONS = [
	{ id: "general", label: "General" },
	{ id: "bug", label: "Bug" },
	{ id: "feature", label: "Feature idea" },
	{ id: "design", label: "Design / artwork" },
	{ id: "community", label: "Community" },
	{ id: "other", label: "Other" }
];

function getFeedbackCategoryLabel (category) {
	for (var k = 0; k < FEEDBACK_CATEGORY_OPTIONS.length; k++) {
		if (FEEDBACK_CATEGORY_OPTIONS[k].id === category) return FEEDBACK_CATEGORY_OPTIONS[k].label;
	}
	return "General";
}

Anondraw.prototype.createFeedbackPage = function createFeedbackPage () {
	var self = this;
	var container = document.createElement("div");
	container.className = "feedbackpagecontainer";

	container.appendChild(this.createTopBar());

	var content = container.appendChild(document.createElement("main"));
	content.className = "feedpage feedbackpage";
	content.setAttribute("aria-labelledby", "feedback-title");

	var header = content.appendChild(document.createElement("div"));
	header.className = "feedpage-header feedback-header";

	var headingWrap = header.appendChild(document.createElement("div"));
	headingWrap.className = "feedback-heading";

	var title = headingWrap.appendChild(document.createElement("h1"));
	title.id = "feedback-title";
	title.appendChild(document.createTextNode("Feedback"));

	var intro = headingWrap.appendChild(document.createElement("p"));
	intro.className = "feedback-intro";
	intro.appendChild(document.createTextNode("Share bugs, feature ideas and other feedback publicly. Logged-in accounts can post; everyone can read. Public feedback may be linked to a GitHub issue."));

	var githubLink = header.appendChild(document.createElement("a"));
	githubLink.className = "button feedback-github-link";
	githubLink.href = "https://github.com/Squarific/Anondraw/issues";
	githubLink.target = "_blank";
	githubLink.rel = "noopener noreferrer";
	githubLink.appendChild(document.createTextNode("GitHub issues"));

	if (this.account.uKey) {
		var composer = content.appendChild(document.createElement("form"));
		composer.className = "feed-composer feedback-composer";
		composer.noValidate = true;

		var titleLabel = composer.appendChild(document.createElement("label"));
		titleLabel.className = "feedback-label";
		titleLabel.htmlFor = "feedback-title-input";
		titleLabel.appendChild(document.createTextNode("Title"));

		var titleInput = composer.appendChild(document.createElement("input"));
		titleInput.type = "text";
		titleInput.id = "feedback-title-input";
		titleInput.className = "feedback-title-input";
		titleInput.maxLength = 120;
		titleInput.placeholder = "Short summary of your feedback";
		titleInput.setAttribute("aria-label", "Feedback title");

		var row = composer.appendChild(document.createElement("div"));
		row.className = "feedback-row";

		var categoryField = row.appendChild(document.createElement("div"));
		categoryField.className = "feedback-category-field";

		var categoryLabel = categoryField.appendChild(document.createElement("label"));
		categoryLabel.className = "feedback-label";
		categoryLabel.htmlFor = "feedback-category";
		categoryLabel.appendChild(document.createTextNode("Category"));

		var categorySelect = categoryField.appendChild(document.createElement("select"));
		categorySelect.id = "feedback-category";
		categorySelect.className = "feedback-category-select";
		categorySelect.setAttribute("aria-label", "Feedback category");
		for (var c = 0; c < FEEDBACK_CATEGORY_OPTIONS.length; c++) {
			var option = categorySelect.appendChild(document.createElement("option"));
			option.value = FEEDBACK_CATEGORY_OPTIONS[c].id;
			option.appendChild(document.createTextNode(FEEDBACK_CATEGORY_OPTIONS[c].label));
		}

		var bodyField = row.appendChild(document.createElement("div"));
		bodyField.className = "feedback-body-field";

		var bodyLabel = bodyField.appendChild(document.createElement("label"));
		bodyLabel.className = "feedback-label";
		bodyLabel.htmlFor = "feedback-body-input";
		bodyLabel.appendChild(document.createTextNode("Details"));

		var bodyInput = bodyField.appendChild(document.createElement("textarea"));
		bodyInput.id = "feedback-body-input";
		bodyInput.maxLength = 2000;
		bodyInput.placeholder = "What happened, what would you like to see, or how can we improve AnonDraw?";
		bodyInput.setAttribute("aria-label", "Feedback details");

		var actions = composer.appendChild(document.createElement("div"));
		actions.className = "feed-composer-actions";

		var submitButton = actions.appendChild(document.createElement("button"));
		submitButton.type = "submit";
		submitButton.className = "button feed-composer-button feedback-submit-button";
		submitButton.appendChild(document.createTextNode("Post feedback"));

		var count = actions.appendChild(document.createElement("span"));
		count.className = "feed-char-count";

		var status = actions.appendChild(document.createElement("span"));
		status.className = "feed-status";
		status.setAttribute("role", "status");
		status.setAttribute("aria-live", "polite");

		var publicNote = composer.appendChild(document.createElement("p"));
		publicNote.className = "feedback-public-note";
		publicNote.appendChild(document.createTextNode("Feedback is public. Do not include passwords, email addresses, private messages or other personal information."));

		var busy = false;
		function setStatus (message, isError) {
			status.textContent = message || "";
			status.className = "feed-status" + (isError ? " error" : "");
		}
		function updateState () {
			count.textContent = bodyInput.value.length + " / 2000";
			submitButton.disabled = busy || !titleInput.value.trim() || !bodyInput.value.trim();
		}

		function submitFeedback () {
			if (busy) return;
			var feedbackTitle = titleInput.value.trim();
			var feedbackBody = bodyInput.value.trim();
			if (!feedbackTitle) {
				setStatus("Add a title first.", true);
				return;
			}
			if (!feedbackBody) {
				setStatus("Add some details first.", true);
				return;
			}

			busy = true;
			titleInput.disabled = true;
			categorySelect.disabled = true;
			bodyInput.disabled = true;
			setStatus("Posting...", false);
			updateState();

			self.account.createFeedback({
				title: feedbackTitle,
				body: feedbackBody,
				category: categorySelect.value
			}, function (err, data) {
				busy = false;
				titleInput.disabled = false;
				categorySelect.disabled = false;
				bodyInput.disabled = false;
				updateState();

				if (err || !data || data.error) {
					setStatus(err || (data && data.error) || "Could not post feedback.", true);
					return;
				}

				titleInput.value = "";
				bodyInput.value = "";
				updateState();
				if (data.githubIssueError) {
					setStatus("Posted publicly. " + data.githubIssueError, false);
				} else if (data.feedback && data.feedback.githubIssueUrl) {
					setStatus("Posted and linked to GitHub issue #" + data.feedback.githubIssueNumber + ".", false);
				} else {
					setStatus("Posted publicly. You can open a GitHub issue from your post below.", false);
				}
				if (typeof ga === "function") ga("send", "event", "feedback", "submit");
				feedbackList.reload();
			});
		}

		titleInput.addEventListener("input", updateState);
		bodyInput.addEventListener("input", updateState);
		composer.addEventListener("submit", function (event) {
			event.preventDefault();
			submitFeedback();
		});
		updateState();
	} else {
		var loginNote = content.appendChild(document.createElement("div"));
		loginNote.className = "feedback-login-note";

		var loginText = loginNote.appendChild(document.createElement("span"));
		loginText.appendChild(document.createTextNode("Log in to post public feedback."));

		var loginLink = loginNote.appendChild(document.createElement("a"));
		loginLink.className = "button secondary";
		loginLink.href = "/login";
		loginLink.setAttribute("data-navigo", "");
		loginLink.appendChild(document.createTextNode("Log in"));
	}

	var listHost = content.appendChild(document.createElement("div"));
	var feedbackList = this.createFeedbackList(listHost, { limit: 20 });
	return container;
};

Anondraw.prototype.createFeedbackList = function createFeedbackList (container, options) {
	options = options || {};
	var self = this;
	var limit = options.limit || 20;
	var offset = 0;
	var loading = false;
	var loadToken = 0;
	var hasMore = true;
	var scrolledToHash = false;

	var list = container.appendChild(document.createElement("div"));
	list.className = "feed-list feedback-list";

	var footer = container.appendChild(document.createElement("div"));
	footer.className = "feed-list-footer";

	var status = footer.appendChild(document.createElement("div"));
	status.className = "feed-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var loadMore = footer.appendChild(document.createElement("button"));
	loadMore.type = "button";
	loadMore.className = "feed-load-more";
	loadMore.appendChild(document.createTextNode("Load more feedback"));
	loadMore.style.display = "none";

	function setStatus (message, isError) {
		status.textContent = message || "";
		status.className = "feed-status" + (isError ? " error" : "");
	}

	function scrollToHash () {
		if (scrolledToHash || typeof window === "undefined" || !window.location || !window.location.hash) return;
		var targetId = window.location.hash.slice(1);
		if (!/^feedback-\d+$/.test(targetId)) return;
		var target = document.getElementById(targetId);
		if (!target) return;
		scrolledToHash = true;
		if (typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "start" });
	}

	function load (reset) {
		if (loading && !reset) return;
		if (reset) {
			offset = 0;
			hasMore = true;
			while (list.firstChild) list.removeChild(list.firstChild);
			loadMore.style.display = "none";
		}

		loading = true;
		loadMore.disabled = true;
		setStatus("Loading feedback...", false);
		var token = ++loadToken;
		var requestOffset = offset;

		self.account.getFeedback({ offset: requestOffset, limit: limit }, function (err, data) {
			if (token !== loadToken) return;
			loading = false;
			loadMore.disabled = false;

			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load feedback.", true);
				return;
			}

			var entries = data.feedback || [];
			for (var k = 0; k < entries.length; k++) {
				list.appendChild(self.createFeedbackItemDom(entries[k], itemDeleted));
			}

			offset = requestOffset + entries.length;
			hasMore = !!data.hasMore;
			setStatus(offset === 0 ? "No feedback yet. Be the first to share something." : "", false);
			loadMore.style.display = hasMore ? "inline-block" : "none";
			scrollToHash();
		});
	}

	loadMore.addEventListener("click", function () {
		load(false);
	});

	function itemDeleted (feedback) {
		offset = Math.max(0, offset - 1);
		if (!list.firstChild) setStatus("No feedback yet. Be the first to share something.", false);
		if (feedback && feedback.id) {
			ga("send", "event", "feedback", "delete");
		}
	}

	var feedbackList = {};
	feedbackList.reload = function () {
		load(true);
	};

	load(true);
	return feedbackList;
};

Anondraw.prototype.createFeedbackItemDom = function createFeedbackItemDom (feedback, onDelete) {
	var self = this;
	var article = document.createElement("article");
	article.className = "feed-post feedback-item";
	article.id = "feedback-" + feedback.id;
	article.setAttribute("data-feedback-id", feedback.id);

	var header = article.appendChild(document.createElement("div"));
	header.className = "feed-post-header feedback-item-header";

	var author = header.appendChild(document.createElement("a"));
	author.className = "feed-post-author";
	author.href = "/profile/" + encodeURIComponent(feedback.userid);
	author.setAttribute("data-navigo", "");
	author.appendChild(document.createTextNode(feedback.username || ("User " + feedback.userid)));

	var category = header.appendChild(document.createElement("span"));
	category.className = "feedback-category";
	category.appendChild(document.createTextNode(getFeedbackCategoryLabel(feedback.category)));

	var time = header.appendChild(document.createElement("span"));
	time.className = "feed-post-time";
	var createdDate = feedback.created ? new Date(feedback.created) : null;
	time.appendChild(document.createTextNode(createdDate && !isNaN(createdDate.getTime()) ? createdDate.toLocaleString() : ""));

	var title = article.appendChild(document.createElement("h2"));
	title.className = "feedback-item-title";
	title.appendChild(document.createTextNode(feedback.title || ""));

	var body = article.appendChild(document.createElement("div"));
	body.className = "feed-post-text feedback-item-body";
	this.appendFeedText(body, feedback.body || "");

	var actions = article.appendChild(document.createElement("div"));
	actions.className = "feed-post-actions feedback-item-actions";

	if (feedback.githubIssueUrl) {
		var issueLink = actions.appendChild(document.createElement("a"));
		issueLink.className = "feed-action feedback-issue-link";
		issueLink.href = feedback.githubIssueUrl;
		issueLink.target = "_blank";
		issueLink.rel = "noopener noreferrer";
		issueLink.appendChild(document.createTextNode(feedback.githubIssueNumber ? "GitHub issue #" + feedback.githubIssueNumber : "View GitHub issue"));
	} else if (feedback.githubIssueDraftUrl) {
		var draftLink = actions.appendChild(document.createElement("a"));
		draftLink.className = "feed-action feedback-issue-link";
		draftLink.href = feedback.githubIssueDraftUrl;
		draftLink.target = "_blank";
		draftLink.rel = "noopener noreferrer";
		draftLink.title = "Open a prefilled GitHub issue for this feedback";
		draftLink.appendChild(document.createTextNode("Open GitHub issue"));
		draftLink.addEventListener("click", function () {
			if (typeof ga === "function") ga("send", "event", "feedback", "github");
		});
	}

	var status = article.appendChild(document.createElement("div"));
	status.className = "feed-post-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	function setStatus (message, isError) {
		status.textContent = message || "";
		status.className = "feed-post-status" + (isError ? " error" : "");
	}

	if (feedback.canDelete) {
		var deleteButton = actions.appendChild(document.createElement("button"));
		deleteButton.type = "button";
		deleteButton.className = "feed-action feed-action-danger";
		deleteButton.appendChild(document.createTextNode("Delete"));

		deleteButton.addEventListener("click", function () {
			self.confirmAction("Delete this feedback? It will be hidden publicly and retained for moderation.", "Delete", function () {
				deleteButton.disabled = true;
				setStatus("Deleting...", false);
				self.account.deleteFeedback(feedback.id, function (err, data) {
					if (err || !data || data.error) {
						deleteButton.disabled = false;
						setStatus(err || (data && data.error) || "Could not delete feedback.", true);
						return;
					}
					if (article.parentNode) article.parentNode.removeChild(article);
					if (onDelete) onDelete(feedback);
				});
			});
		});
	}

	return article;
};
