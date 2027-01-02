Anondraw.prototype.confirmAction = function confirmAction (message, actionLabel, callback) {
	if (this.gui && typeof this.gui.prompt === "function") {
		this.gui.prompt(message, [actionLabel, "Cancel"], function (answer) {
			if (answer === actionLabel) callback();
		});
		return;
	}
	if (typeof window.confirm === "function" && window.confirm(message)) callback();
};

Anondraw.prototype.appendFeedText = function appendFeedText (container, text) {
	var lines = String(text || "").split("\n");
	for (var k = 0; k < lines.length; k++) {
		var line = lines[k];
		var pattern = /@([A-Za-z0-9_][A-Za-z0-9_.-]{0,31})/g;
		var cursor = 0;
		var match;
		while ((match = pattern.exec(line))) {
			if (match.index > cursor) container.appendChild(document.createTextNode(line.slice(cursor, match.index)));
			var raw = match[1];
			var username = raw.replace(/\.+$/, "");
			if (username.length >= 2) {
				var mention = container.appendChild(document.createElement("a"));
				mention.className = "feed-mention";
				mention.href = "/search?q=" + encodeURIComponent(username);
				mention.setAttribute("data-navigo", "");
				mention.textContent = "@" + username;
				cursor = match.index + 1 + username.length;
			} else {
				container.appendChild(document.createTextNode("@" + raw));
				cursor = match.index + 1 + raw.length;
			}
		}
		if (cursor < line.length) container.appendChild(document.createTextNode(line.slice(cursor)));
		if (k < lines.length - 1) container.appendChild(document.createElement("br"));
	}
};

Anondraw.prototype.createPublicFeed = function createPublicFeed () {
	return this.createFeedPage({
		title: "Public gallery",
		initialScope: "public"
	});
};

Anondraw.prototype.createFeed = function createFeed () {
	return this.createFeedPage({
		title: "Feed",
		initialScope: this.account.uKey ? "friends" : "public"
	});
};

Anondraw.prototype.createFeedPage = function createFeedPage (options) {
	options = options || {};
	var self = this;
	var container = document.createElement("div");
	container.className = "feedpagecontainer";

	container.appendChild(this.createTopBar());

	var content = container.appendChild(document.createElement("main"));
	content.className = "feedpage";

	var header = content.appendChild(document.createElement("div"));
	header.className = "feedpage-header";

	var title = header.appendChild(document.createElement("h1"));
	title.appendChild(document.createTextNode(options.title || "Feed"));

	var loggedIn = !!this.account.uKey;
	var state = {
		scope: options.initialScope || (loggedIn ? "friends" : "public")
	};
	if (state.scope == "friends" && !loggedIn) state.scope = "public";

	var tabs = header.appendChild(document.createElement("div"));
	tabs.className = "feed-tabs";
	tabs.setAttribute("role", "group");
	tabs.setAttribute("aria-label", "Feed source");
	var tabButtons = {};

	var scopes = [
		{ id: "public", label: "Public" },
		{ id: "friends", label: "Friends" }
	];
	for (var k = 0; k < scopes.length; k++) {
		var scopeButton = tabs.appendChild(document.createElement("button"));
		scopeButton.type = "button";
		scopeButton.className = "feed-tab";
		scopeButton.setAttribute("aria-pressed", scopes[k].id == state.scope ? "true" : "false");
		scopeButton.appendChild(document.createTextNode(scopes[k].label));
		if (scopes[k].id == "friends" && !loggedIn) {
			scopeButton.disabled = true;
			scopeButton.title = "Log in to see your friends feed.";
		}
		tabButtons[scopes[k].id] = scopeButton;
	}

	function updateTabs () {
		for (var key in tabButtons) {
			tabButtons[key].classList.toggle("active", key == state.scope);
			tabButtons[key].setAttribute("aria-pressed", key == state.scope ? "true" : "false");
		}
	}
	updateTabs();

	var composer = null;
	if (loggedIn) {
		composer = content.appendChild(document.createElement("div"));
		composer.className = "feed-composer";

		var composerTextarea = composer.appendChild(document.createElement("textarea"));
		composerTextarea.maxLength = 4096;
		composerTextarea.placeholder = "Share something...";
		composerTextarea.setAttribute("aria-label", "Write a post");

		var composerActions = composer.appendChild(document.createElement("div"));
		composerActions.className = "feed-composer-actions";

		var composerButton = composerActions.appendChild(document.createElement("button"));
		composerButton.type = "button";
		composerButton.className = "button feed-composer-button";
		composerButton.appendChild(document.createTextNode("Post"));

		var composerCount = composerActions.appendChild(document.createElement("span"));
		composerCount.className = "feed-char-count";

		var composerStatus = composerActions.appendChild(document.createElement("span"));
		composerStatus.className = "feed-status";
		composerStatus.setAttribute("role", "status");
		composerStatus.setAttribute("aria-live", "polite");

		var composerBusy = false;
		function setComposerStatus (message, isError) {
			composerStatus.textContent = message || "";
			composerStatus.className = "feed-status" + (isError ? " error" : "");
		}

		function updateComposerState () {
			composerCount.textContent = composerTextarea.value.length + " / 4096";
			composerButton.disabled = composerBusy || !composerTextarea.value.trim();
		}

		function submitComposer () {
			if (composerBusy) return;
			var text = composerTextarea.value.trim();
			if (!text) {
				setComposerStatus("Write something first.", true);
				return;
			}

			composerBusy = true;
			updateComposerState();
			composerTextarea.disabled = true;
			setComposerStatus("Posting...", false);

			self.account.createPost(text, function (err, data) {
				composerBusy = false;
				composerTextarea.disabled = false;

				if (err || !data || data.error) {
					updateComposerState();
					setComposerStatus(err || (data && data.error) || "Could not create post.", true);
					return;
				}

				composerTextarea.value = "";
				updateComposerState();
				setComposerStatus("Posted!", false);
				feedList.reload();
			});
		}

		composerTextarea.addEventListener("input", updateComposerState);
		composerTextarea.addEventListener("keydown", function (event) {
			if ((event.ctrlKey || event.metaKey) && (event.keyCode === 13 || event.key === "Enter")) {
				event.preventDefault();
				submitComposer();
			}
		});
		composerButton.addEventListener("click", submitComposer);
		updateComposerState();
	}

	if (loggedIn && typeof this.account.getFriendSuggestions === "function") {
		var suggestionsHost = content.appendChild(document.createElement("section"));
		suggestionsHost.className = "friend-suggestions";
		suggestionsHost.style.display = "none";
		this.createFriendSuggestions(suggestionsHost);
	}

	var listHost = content.appendChild(document.createElement("div"));
	var feedList = this.createFeedList(listHost, {
		scope: state.scope,
		limit: 10
	});

	for (var scopeKey in tabButtons) {
		(function (scope) {
			tabButtons[scope].addEventListener("click", function () {
				if (state.scope == scope) return;
				state.scope = scope;
				updateTabs();
				feedList.setScope(scope);
			});
		})(scopeKey);
	}

	return container;
};

Anondraw.prototype.createFeedList = function createFeedList (container, options) {
	options = options || {};
	var self = this;
	var currentScope = options.scope || "public";
	var userid = options.userid;
	var limit = options.limit || 10;
	var offset = 0;
	var loading = false;
	var loadToken = 0;
	var hasMore = true;

	var list = container.appendChild(document.createElement("div"));
	list.className = "feed-list";

	var footer = container.appendChild(document.createElement("div"));
	footer.className = "feed-list-footer";

	var status = footer.appendChild(document.createElement("div"));
	status.className = "feed-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var loadMore = footer.appendChild(document.createElement("button"));
	loadMore.type = "button";
	loadMore.className = "feed-load-more";
	loadMore.appendChild(document.createTextNode("Load more"));
	loadMore.style.display = "none";

	function setStatus (message, isError) {
		status.textContent = message || "";
		status.className = "feed-status" + (isError ? " error" : "");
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
		setStatus("Loading...", false);
		var token = ++loadToken;
		var requestScope = currentScope;
		var requestOffset = offset;

		self.account.getFeed({
			scope: requestScope,
			userid: userid,
			offset: requestOffset,
			limit: limit
		}, function (err, data) {
			if (token !== loadToken) return;
			loading = false;
			loadMore.disabled = false;

			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load the feed.", true);
				return;
			}

			var posts = data.posts || [];
			for (var k = 0; k < posts.length; k++) {
				list.appendChild(self.createFeedPostDom(posts[k], postDeleted));
			}

			offset = requestOffset + posts.length;
			hasMore = !!data.hasMore;
			setStatus(offset === 0 ? "No posts yet." : "", false);
			loadMore.style.display = hasMore ? "inline-block" : "none";
		});
	}

	loadMore.addEventListener("click", function () {
		load(false);
	});

	function postDeleted () {
		offset = Math.max(0, offset - 1);
		if (!list.firstChild) setStatus("No posts yet.", false);
	}

	var feed = {};
	feed.reload = function () {
		load(true);
	};
	feed.setScope = function (scope) {
		currentScope = scope;
		load(true);
	};

	load(true);
	return feed;
};

Anondraw.prototype.createFeedPostDom = function createFeedPostDom (post, onDelete) {
	var self = this;
	var article = document.createElement("article");
	article.className = "feed-post";
	article.setAttribute("data-post-id", post.id);

	var header = article.appendChild(document.createElement("div"));
	header.className = "feed-post-header";

	var author = header.appendChild(document.createElement("a"));
	author.className = "feed-post-author";
	author.href = "profile/" + post.userid;
	author.setAttribute("data-navigo", "");
	author.appendChild(document.createTextNode(post.last_username));

	var time = header.appendChild(document.createElement("span"));
	time.className = "feed-post-time";
	time.appendChild(document.createTextNode(new Date(post.created).toLocaleString()));

	var edited = header.appendChild(document.createElement("span"));
	edited.className = "feed-post-edited";
	edited.appendChild(document.createTextNode("(edited)"));
	if (!post.edited) edited.style.display = "none";

	var body = article.appendChild(document.createElement("div"));
	body.className = "feed-post-content";

	var textNode = body.appendChild(document.createElement("div"));
	textNode.className = "feed-post-text";
	if (post.story) this.appendFeedText(textNode, post.story);
	else textNode.style.display = "none";

	var imageWrap = null;
	if (post.image) {
		imageWrap = body.appendChild(document.createElement("div"));
		imageWrap.className = "feed-post-image";

		var postUrl = "/post/" + encodeURIComponent(post.id);
		var imageLink = imageWrap.appendChild(document.createElement("a"));
		imageLink.href = postUrl;
		imageLink.setAttribute("data-navigo", "");
		imageLink.addEventListener("click", function (event) {
			if (!self.router || typeof self.router.navigate !== "function") return;
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			event.preventDefault();
			self.router.navigate(postUrl);
		});

		var image = imageLink.appendChild(document.createElement("img"));
		image.src = this.getUserImageUrl(post.image);
		image.alt = "Drawing by " + post.last_username;
	}

	var actions = article.appendChild(document.createElement("div"));
	actions.className = "feed-post-actions";

	var permalink = actions.appendChild(document.createElement("a"));
	permalink.className = "feed-action feed-post-permalink";
	permalink.href = "/post/" + encodeURIComponent(post.id);
	permalink.setAttribute("data-navigo", "");
	permalink.appendChild(document.createTextNode("Permalink"));
	permalink.addEventListener("click", function (event) {
		if (!self.router || typeof self.router.navigate !== "function") return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		self.router.navigate("/post/" + encodeURIComponent(post.id));
	});

	var likeButton = actions.appendChild(document.createElement("button"));
	likeButton.type = "button";
	likeButton.className = "feed-action feed-like-button";

	var commentsButton = actions.appendChild(document.createElement("button"));
	commentsButton.type = "button";
	commentsButton.className = "feed-action feed-comments-button";

	var editButton = null;
	var deleteButton = null;
	if (post.isOwner) {
		editButton = actions.appendChild(document.createElement("button"));
		editButton.type = "button";
		editButton.className = "feed-action";
		editButton.appendChild(document.createTextNode("Edit"));

		deleteButton = actions.appendChild(document.createElement("button"));
		deleteButton.type = "button";
		deleteButton.className = "feed-action feed-action-danger";
		deleteButton.appendChild(document.createTextNode("Delete"));
	}

	var postStatus = article.appendChild(document.createElement("div"));
	postStatus.className = "feed-post-status";
	postStatus.setAttribute("role", "status");
	postStatus.setAttribute("aria-live", "polite");

	function setPostStatus (message, isError) {
		postStatus.textContent = message || "";
		postStatus.className = "feed-post-status" + (isError ? " error" : "");
	}

	function updateLikeButton () {
		likeButton.textContent = (post.liked ? "Liked" : "Like") + " (" + (post.likeCount || 0) + ")";
		likeButton.classList.toggle("liked", !!post.liked);
		likeButton.setAttribute("aria-pressed", post.liked ? "true" : "false");
	}
	function updateCommentsButton () {
		commentsButton.textContent = "Comments (" + (post.commentCount || 0) + ")";
	}
	updateLikeButton();
	updateCommentsButton();

	likeButton.addEventListener("click", function () {
		if (!self.account.uKey) {
			setPostStatus("Log in to like posts.", true);
			return;
		}
		likeButton.disabled = true;
		self.account.togglePostLike(post.id, function (err, data) {
			likeButton.disabled = false;
			if (err || !data || data.error) {
				setPostStatus(err || (data && data.error) || "Could not update like.", true);
				return;
			}
			post.liked = !!data.liked;
			post.likeCount = data.likeCount;
			updateLikeButton();
			setPostStatus("", false);
		});
	});

	function updatePostText (value) {
		while (textNode.firstChild) textNode.removeChild(textNode.firstChild);
		if (value) {
			self.appendFeedText(textNode, value);
			textNode.style.display = "";
		} else {
			textNode.style.display = "none";
		}
	}

	var editForm = null;
	var editTextarea = null;
	if (post.isOwner) {
		editForm = article.appendChild(document.createElement("div"));
		editForm.className = "feed-post-edit";
		editForm.style.display = "none";

		editTextarea = editForm.appendChild(document.createElement("textarea"));
		editTextarea.maxLength = 4096;
		editTextarea.value = post.story || "";
		editTextarea.setAttribute("aria-label", "Edit post");

		var editActions = editForm.appendChild(document.createElement("div"));
		editActions.className = "feed-post-edit-actions";

		var saveEditButton = editActions.appendChild(document.createElement("button"));
		saveEditButton.type = "button";
		saveEditButton.className = "feed-action";
		saveEditButton.appendChild(document.createTextNode("Save"));

		var cancelEditButton = editActions.appendChild(document.createElement("button"));
		cancelEditButton.type = "button";
		cancelEditButton.className = "feed-action";
		cancelEditButton.appendChild(document.createTextNode("Cancel"));

		editButton.addEventListener("click", function () {
			setPostStatus("", false);
			editTextarea.value = post.story || "";
			editForm.style.display = "block";
			editTextarea.focus();
		});

		function closePostEdit () {
			editForm.style.display = "none";
			setPostStatus("", false);
			if (editButton.focus) editButton.focus();
		}

		function savePostEdit () {
			var newStory = editTextarea.value.trim();
			if (!newStory && !post.image) {
				setPostStatus("Post text cannot be empty.", true);
				return;
			}
			if (newStory === (post.story || "")) {
				closePostEdit();
				return;
			}

			saveEditButton.disabled = true;
			self.account.editPost(post.id, newStory, function (err, data) {
				saveEditButton.disabled = false;
				if (err || !data || data.error) {
					setPostStatus(err || (data && data.error) || "Could not update post.", true);
					return;
				}

				post.story = newStory;
				post.edited = true;
				edited.style.display = "";
				updatePostText(newStory);
				editForm.style.display = "none";
				setPostStatus("Post updated.", false);
				if (editButton.focus) editButton.focus();
			});
		}

		cancelEditButton.addEventListener("click", closePostEdit);
		saveEditButton.addEventListener("click", savePostEdit);
		editTextarea.addEventListener("keydown", function (event) {
			if (event.keyCode === 27 || event.key === "Escape") {
				event.preventDefault();
				closePostEdit();
			} else if ((event.ctrlKey || event.metaKey) && (event.keyCode === 13 || event.key === "Enter")) {
				event.preventDefault();
				savePostEdit();
			}
		});

		deleteButton.addEventListener("click", function () {
			self.confirmAction("Delete this post? It will be hidden for everyone and retained for moderation.", "Delete", function () {
				deleteButton.disabled = true;
				setPostStatus("Deleting...", false);
				self.account.deletePost(post.id, function (err, data) {
					if (err || !data || data.error) {
						deleteButton.disabled = false;
						setPostStatus(err || (data && data.error) || "Could not delete post.", true);
						return;
					}

					if (article.parentNode) article.parentNode.removeChild(article);
					if (onDelete) onDelete(post);
				});
			});
		});
	}

	var commentsPanel = article.appendChild(document.createElement("div"));
	commentsPanel.className = "feed-post-comments";
	commentsPanel.id = "feed-post-comments-" + post.id;
	commentsPanel.setAttribute("role", "region");
	commentsPanel.setAttribute("aria-label", "Comments");
	commentsPanel.style.display = "none";
	commentsButton.setAttribute("aria-expanded", "false");
	commentsButton.setAttribute("aria-controls", commentsPanel.id);

	var commentsList = commentsPanel.appendChild(document.createElement("div"));
	commentsList.className = "feed-comments-list";

	var commentsFooter = commentsPanel.appendChild(document.createElement("div"));
	commentsFooter.className = "feed-comments-footer";

	var loadMoreComments = commentsFooter.appendChild(document.createElement("button"));
	loadMoreComments.type = "button";
	loadMoreComments.className = "feed-action";
	loadMoreComments.appendChild(document.createTextNode("Load more comments"));
	loadMoreComments.style.display = "none";

	var commentsStatus = commentsPanel.appendChild(document.createElement("div"));
	commentsStatus.className = "feed-post-status";
	commentsStatus.setAttribute("role", "status");
	commentsStatus.setAttribute("aria-live", "polite");

	var commentsOffset = 0;
	var commentsHasMore = false;
	var commentsLoaded = false;
	var commentsLoading = false;
	var onReplyComment = null;

	function setCommentsStatus (message, isError) {
		commentsStatus.textContent = message || "";
		commentsStatus.className = "feed-post-status" + (isError ? " error" : "");
	}

	function commentDeleted () {
		post.commentCount = Math.max(0, (post.commentCount || 0) - 1);
		updateCommentsButton();
		commentsOffset = Math.max(0, commentsOffset - 1);
		if (!commentsList.firstChild && !commentsHasMore) setCommentsStatus("No comments yet.", false);
	}

	function loadComments (reset) {
		if (commentsLoading) return;
		if (reset) {
			commentsOffset = 0;
			commentsHasMore = false;
			commentsLoaded = false;
			while (commentsList.firstChild) commentsList.removeChild(commentsList.firstChild);
			loadMoreComments.style.display = "none";
		}

		commentsLoading = true;
		loadMoreComments.disabled = true;
		setCommentsStatus("Loading comments...", false);

		self.account.getPostComments(post.id, commentsOffset, 10, function (err, data) {
			commentsLoading = false;
			loadMoreComments.disabled = false;

			if (err || !data || data.error) {
				setCommentsStatus(err || (data && data.error) || "Could not load comments.", true);
				return;
			}

			var comments = data.comments || [];
			var commentOptions = self.account.uKey ? {
				onReply: function (target) {
					if (onReplyComment) onReplyComment(target);
				}
			} : null;
			for (var k = 0; k < comments.length; k++) {
				commentsList.appendChild(self.createFeedCommentDom(comments[k], commentDeleted, commentOptions));
			}

			commentsOffset += comments.length;
			commentsHasMore = !!data.hasMore;
			commentsLoaded = true;
			loadMoreComments.style.display = commentsHasMore ? "inline-block" : "none";
			setCommentsStatus(commentsOffset === 0 ? "No comments yet." : "", false);
		});
	}

	loadMoreComments.addEventListener("click", function () {
		loadComments(false);
	});

	commentsButton.addEventListener("click", function () {
		var isHidden = commentsPanel.style.display == "none";
		commentsPanel.style.display = isHidden ? "block" : "none";
		commentsButton.setAttribute("aria-expanded", isHidden ? "true" : "false");
		if (isHidden && !commentsLoaded) loadComments(true);
	});

	if (self.account.uKey) {
		var composer = commentsPanel.appendChild(document.createElement("div"));
		composer.className = "feed-comment-composer";

		var replyParentId = 0;
		var replyNotice = composer.appendChild(document.createElement("div"));
		replyNotice.className = "feed-comment-reply-notice";
		replyNotice.style.display = "none";
		var replyNoticeText = replyNotice.appendChild(document.createElement("span"));
		var cancelReplyButton = replyNotice.appendChild(document.createElement("button"));
		cancelReplyButton.type = "button";
		cancelReplyButton.className = "feed-action";
		cancelReplyButton.textContent = "Cancel reply";

		var commentTextarea = composer.appendChild(document.createElement("textarea"));
		commentTextarea.maxLength = 2000;
		commentTextarea.placeholder = "Write a comment...";
		commentTextarea.setAttribute("aria-label", "Write a comment");

		var addCommentButton = composer.appendChild(document.createElement("button"));
		addCommentButton.type = "button";
		addCommentButton.className = "feed-action";
		addCommentButton.appendChild(document.createTextNode("Comment"));
		addCommentButton.disabled = true;
		var commentBusy = false;

		function clearReply () {
			replyParentId = 0;
			replyNotice.style.display = "none";
			replyNoticeText.textContent = "";
		}
		cancelReplyButton.addEventListener("click", clearReply);

		onReplyComment = function (target) {
			if (!target) return;
			replyParentId = target.id;
			replyNoticeText.textContent = "Replying to " + (target.last_username || ("User " + target.userid));
			replyNotice.style.display = "flex";
			if (commentTextarea.focus) commentTextarea.focus();
		};

		function updateCommentState () {
			addCommentButton.disabled = commentBusy || !commentTextarea.value.trim();
		}

		function submitComment () {
			if (commentBusy) return;
			var text = commentTextarea.value.trim();
			if (!text) {
				setCommentsStatus("Write a comment first.", true);
				return;
			}

			commentBusy = true;
			updateCommentState();
			var submitParentId = replyParentId;
			var onAdded = function (err, data) {
				commentBusy = false;
				if (err || !data || data.error) {
					updateCommentState();
					setCommentsStatus(err || (data && data.error) || "Could not add comment.", true);
					return;
				}

				commentTextarea.value = "";
				clearReply();
				updateCommentState();
				post.commentCount = (post.commentCount || 0) + 1;
				updateCommentsButton();
				if (data.comment) {
					var commentOptions = { onReply: function (target) { if (onReplyComment) onReplyComment(target); } };
					var commentNode = self.createFeedCommentDom(data.comment, commentDeleted, commentOptions);
					commentsList.insertBefore(commentNode, commentsList.firstChild);
					commentsOffset++;
				}
				commentsLoaded = true;
				setCommentsStatus("", false);
				if (self.router && typeof self.router.updatePageLinks === "function") self.router.updatePageLinks();
			};
			if (submitParentId) self.account.addComment(post.id, text, { parentid: submitParentId }, onAdded);
			else self.account.addComment(post.id, text, onAdded);
		}

		commentTextarea.addEventListener("input", updateCommentState);
		commentTextarea.addEventListener("keydown", function (event) {
			if ((event.ctrlKey || event.metaKey) && (event.keyCode === 13 || event.key === "Enter")) {
				event.preventDefault();
				submitComment();
			}
		});
		addCommentButton.addEventListener("click", submitComment);
		updateCommentState();
	} else {
		var loginNote = commentsPanel.appendChild(document.createElement("div"));
		loginNote.className = "feed-login-note";
		loginNote.appendChild(document.createTextNode("Log in to comment."));
	}

	this.router.updatePageLinks();
	return article;
};

Anondraw.prototype.createFeedCommentDom = function createFeedCommentDom (comment, onDelete, options) {
	var self = this;
	var commentNode = document.createElement("div");
	commentNode.className = "feed-comment" + (comment.parentid ? " feed-comment-reply" : "");
	commentNode.setAttribute("data-comment-id", comment.id);

	var header = commentNode.appendChild(document.createElement("div"));
	header.className = "feed-comment-header";

	var author = header.appendChild(document.createElement("a"));
	author.className = "feed-comment-author";
	author.href = "profile/" + comment.userid;
	author.setAttribute("data-navigo", "");
	author.appendChild(document.createTextNode(comment.last_username));

	var time = header.appendChild(document.createElement("span"));
	time.className = "feed-comment-time";
	time.appendChild(document.createTextNode(new Date(comment.created).toLocaleString()));

	var edited = header.appendChild(document.createElement("span"));
	edited.className = "feed-comment-edited";
	edited.appendChild(document.createTextNode("(edited)"));
	if (!comment.edited) edited.style.display = "none";

	if (comment.parentid) {
		var replyRef = commentNode.appendChild(document.createElement("div"));
		replyRef.className = "feed-comment-reply-ref";
		replyRef.textContent = comment.parent_username ? "Replying to @" + comment.parent_username : "Reply";
	}

	var textNode = commentNode.appendChild(document.createElement("div"));
	textNode.className = "feed-comment-text";
	this.appendFeedText(textNode, comment.story);

	var commentStatus = commentNode.appendChild(document.createElement("div"));
	commentStatus.className = "feed-post-status";
	commentStatus.setAttribute("role", "status");
	commentStatus.setAttribute("aria-live", "polite");

	function setCommentStatus (message, isError) {
		commentStatus.textContent = message || "";
		commentStatus.className = "feed-post-status" + (isError ? " error" : "");
	}

	var footer = commentNode.appendChild(document.createElement("div"));
	footer.className = "feed-comment-footer";

	var likeButton = footer.appendChild(document.createElement("button"));
	likeButton.type = "button";
	likeButton.className = "feed-comment-like feed-action";
	likeButton.setAttribute("aria-pressed", comment.liked ? "true" : "false");

	function updateCommentLikeButton () {
		likeButton.textContent = (comment.liked ? "Liked" : "Like") + " (" + (Number(comment.likeCount) || 0) + ")";
		likeButton.classList.toggle("liked", !!comment.liked);
		likeButton.setAttribute("aria-pressed", comment.liked ? "true" : "false");
	}
	updateCommentLikeButton();

	likeButton.addEventListener("click", function () {
		if (!self.account.uKey) {
			setCommentStatus("Log in to like comments.", true);
			return;
		}
		if (typeof self.account.toggleCommentLike !== "function") {
			setCommentStatus("Liking comments is not available right now.", true);
			return;
		}
		likeButton.disabled = true;
		self.account.toggleCommentLike(comment.id, function (err, data) {
			likeButton.disabled = false;
			if (err || !data || data.error) {
				setCommentStatus(err || (data && data.error) || "Could not update comment like.", true);
				return;
			}
			comment.liked = !!data.liked;
			comment.likeCount = data.likeCount;
			updateCommentLikeButton();
			setCommentStatus("", false);
		});
	});

	if (options && typeof options.onReply === "function") {
		var replyButton = footer.appendChild(document.createElement("button"));
		replyButton.type = "button";
		replyButton.className = "feed-comment-reply-button feed-action";
		replyButton.textContent = "Reply";
		replyButton.addEventListener("click", function () {
			options.onReply(comment);
		});
	}

	if (comment.isOwner) {
		var actions = header.appendChild(document.createElement("span"));
		actions.className = "feed-comment-actions";

		var editButton = actions.appendChild(document.createElement("button"));
		editButton.type = "button";
		editButton.className = "feed-comment-action";
		editButton.appendChild(document.createTextNode("Edit"));

		var deleteButton = actions.appendChild(document.createElement("button"));
		deleteButton.type = "button";
		deleteButton.className = "feed-comment-action";
		deleteButton.appendChild(document.createTextNode("Delete"));

		var editForm = commentNode.appendChild(document.createElement("div"));
		editForm.className = "feed-comment-edit";
		editForm.style.display = "none";

		var editTextarea = editForm.appendChild(document.createElement("textarea"));
		editTextarea.maxLength = 2000;
		editTextarea.value = comment.story;
		editTextarea.setAttribute("aria-label", "Edit comment");

		var editActions = editForm.appendChild(document.createElement("div"));
		editActions.className = "feed-post-edit-actions";

		var saveEditButton = editActions.appendChild(document.createElement("button"));
		saveEditButton.type = "button";
		saveEditButton.className = "feed-action";
		saveEditButton.appendChild(document.createTextNode("Save"));

		var cancelEditButton = editActions.appendChild(document.createElement("button"));
		cancelEditButton.type = "button";
		cancelEditButton.className = "feed-action";
		cancelEditButton.appendChild(document.createTextNode("Cancel"));

		editButton.addEventListener("click", function () {
			setCommentStatus("", false);
			editTextarea.value = comment.story;
			editForm.style.display = "block";
			editTextarea.focus();
		});

		function closeCommentEdit () {
			editForm.style.display = "none";
			setCommentStatus("", false);
			if (editButton.focus) editButton.focus();
		}

		function saveCommentEdit () {
			var newStory = editTextarea.value.trim();
			if (!newStory) {
				setCommentStatus("Comment cannot be empty.", true);
				return;
			}
			if (newStory === comment.story) {
				closeCommentEdit();
				return;
			}

			saveEditButton.disabled = true;
			self.account.editComment(comment.id, newStory, function (err, data) {
				saveEditButton.disabled = false;
				if (err || !data || data.error) {
					setCommentStatus(err || (data && data.error) || "Could not update comment.", true);
					return;
				}

				comment.story = newStory;
				comment.edited = true;
				edited.style.display = "";
				while (textNode.firstChild) textNode.removeChild(textNode.firstChild);
				self.appendFeedText(textNode, newStory);
				editForm.style.display = "none";
				setCommentStatus("Comment updated.", false);
				if (self.router && typeof self.router.updatePageLinks === "function") self.router.updatePageLinks();
				if (editButton.focus) editButton.focus();
			});
		}

		cancelEditButton.addEventListener("click", closeCommentEdit);
		saveEditButton.addEventListener("click", saveCommentEdit);
		editTextarea.addEventListener("keydown", function (event) {
			if (event.keyCode === 27 || event.key === "Escape") {
				event.preventDefault();
				closeCommentEdit();
			} else if ((event.ctrlKey || event.metaKey) && (event.keyCode === 13 || event.key === "Enter")) {
				event.preventDefault();
				saveCommentEdit();
			}
		});

		deleteButton.addEventListener("click", function () {
			self.confirmAction("Delete this comment? It will be hidden for everyone and retained for moderation.", "Delete", function () {
				deleteButton.disabled = true;
				self.account.deleteComment(comment.id, function (err, data) {
					if (err || !data || data.error) {
						deleteButton.disabled = false;
						setCommentStatus(err || (data && data.error) || "Could not delete comment.", true);
						return;
					}

					if (commentNode.parentNode) commentNode.parentNode.removeChild(commentNode);
					if (onDelete) onDelete(comment);
				});
			});
		});
	}

	this.router.updatePageLinks();
	return commentNode;
};

Anondraw.prototype.createFriendSuggestions = function createFriendSuggestions (container) {
	var self = this;
	if (!this.account || typeof this.account.getFriendSuggestions !== "function") return;
	this.account.getFriendSuggestions(6, function (err, result) {
		if (err || !result || !result.users || !result.users.length) {
			if (container && container.parentNode) container.parentNode.removeChild(container);
			return;
		}
		var heading = container.appendChild(document.createElement("h2"));
		heading.className = "friend-suggestions-title";
		heading.textContent = "People you may know";
		var list = container.appendChild(document.createElement("div"));
		list.className = "friend-suggestions-list";
		var users = result.users.slice(0, 6);
		for (var k = 0; k < users.length; k++) {
			(function (user) {
				var row = list.appendChild(document.createElement("div"));
				row.className = "friend-suggestion";
				var link = row.appendChild(document.createElement("a"));
				link.className = "friend-suggestion-name";
				link.href = "/profile/" + encodeURIComponent(user.id);
				link.setAttribute("data-navigo", "");
				link.textContent = user.last_username || ("User " + user.id);
				var meta = row.appendChild(document.createElement("span"));
				meta.className = "friend-suggestion-meta";
				if (user.online) meta.textContent = "Online now";
				else if (user.mutualFriendCount > 0) meta.textContent = user.mutualFriendCount + " mutual friend" + (user.mutualFriendCount === 1 ? "" : "s");
				else meta.textContent = "Recently active";
				var addButton = row.appendChild(document.createElement("button"));
				addButton.type = "button";
				addButton.className = "button friend-suggestion-add";
				addButton.textContent = "Add friend";
				addButton.addEventListener("click", function () {
					if (addButton.disabled) return;
					if (typeof self.account.addFriend !== "function") {
						meta.textContent = "Friend requests are not available right now.";
						return;
					}
					addButton.disabled = true;
					addButton.textContent = "Sending...";
					self.account.addFriend(user.id, function (addErr, response) {
						if (addErr || !response || response.error) {
							addButton.disabled = false;
							addButton.textContent = "Add friend";
							meta.textContent = addErr || (response && response.error) || "Could not send friend request.";
							return;
						}
						addButton.textContent = response.status === "friends" ? "Friends" : "Request sent";
						addButton.disabled = true;
					});
				});
			})(users[k]);
		}
		container.style.display = "";
		if (self.router && typeof self.router.updatePageLinks === "function") self.router.updatePageLinks();
	});
};
